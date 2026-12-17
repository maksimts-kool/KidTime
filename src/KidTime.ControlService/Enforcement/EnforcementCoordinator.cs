using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using KidTime.ControlService.Infrastructure;
using KidTime.ControlService.Server;
using KidTime.Domain.Applications;
using KidTime.Domain.Contracts;
using KidTime.Domain.Localization;
using KidTime.Domain.Rules;
using Microsoft.Data.Sqlite;

namespace KidTime.ControlService.Enforcement;

/// <summary>
/// The PC as the rules see it right now. <c>Pending</c> is what it is heading into, so the final
/// warning can be shown in the minute before screen time ends rather than the minute after; it is
/// null when nothing in the rules names a deadline the service could count down to.
/// </summary>
public sealed record PcEnforcementStatus(
    RuleDecision Decision,
    int TodayActiveSeconds,
    int? DailyLimitSeconds,
    PendingRestriction? Pending);

public sealed record ApplicationEnforcementStatus(
    string IdentityKey,
    string DisplayName,
    RuleDecision Decision,
    string EpisodeKey);

public sealed class EnforcementCoordinator(
    LocalStore store,
    TrustedClock clock,
    TimeExtensionService extensions,
    AgentRuntimeStatus runtimeStatus,
    ILogger<EnforcementCoordinator> logger)
{
    private static readonly int[] WarningThresholdSeconds = [15 * 60, 5 * 60, 2 * 60];

    /// <summary>
    /// How long an accepted sample keeps the daily limit counting down. Samples arrive every two
    /// seconds, so this tolerates a hiccup while still knowing within a few seconds that the child
    /// has stopped spending the allowance - which is what makes a limit a deadline or not.
    /// </summary>
    private static readonly TimeSpan ActiveTimeFreshness = TimeSpan.FromSeconds(15);

    /// <summary>Matches the agent's own bound on one sample.</summary>
    private const int MaximumAudibleApplications = 16;

    private static readonly TimeSpan UsageFlushInterval = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan ApplicationRefreshInterval = TimeSpan.FromMinutes(10);
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly ApplicationCopies _copies = new(store, logger);
    private DeviceRuleSnapshot _rules = new();
    private long _lastSequence;
    private long _lastMonotonicMilliseconds;
    private long _millisecondRemainder;
    private string? _foregroundName;
    private string? _foregroundIdentity;
    private string? _loggedForegroundIdentity;
    private bool _lastPcBlocked;
    private readonly ConcurrentQueue<PendingNotification> _notifications = new();
    private readonly ConcurrentDictionary<string, UserNotification> _pendingApplicationLimitChanges = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _restrictionRemaining = new(StringComparer.Ordinal);
    private readonly Dictionary<string, DateTimeOffset> _applicationOpenedNotifications = new(StringComparer.Ordinal);
    private DateOnly? _notificationDate;
    private long _notificationRuleRevision = -1;

    /// <summary>
    /// Set when a sign-in has earned the child's window being opened, and spent by the very next
    /// exchange. It is an int rather than a bool so it can be taken atomically: the supervisor
    /// loop sets it and the pipe's sample handler takes it, and an exchange that read it twice
    /// would open two windows.
    /// </summary>
    private int _showWindowPending;

    /// <summary>
    /// The browser error page the last sample saw, so the explanation is queued when the child
    /// arrives on one rather than once every two seconds while they sit there reading it.
    /// </summary>
    private BrowserPageError _lastBrowserPage = BrowserPageError.None;

    private DateTimeOffset _lastWebFilterNotice = DateTimeOffset.MinValue;

    /// <summary>
    /// How long one explanation stands for. A child who has understood why a site will not open
    /// does not need telling again on the next attempt, and a browser retrying in the background
    /// must not be able to turn an explanation into a stream of them.
    /// </summary>
    private static readonly TimeSpan WebFilterNoticeInterval = TimeSpan.FromMinutes(10);

    // This service is the only writer of the local usage table, so it can hold the running
    // totals in memory. Every evaluation - one per second from the lockout service, one per
    // running application from the process monitor, one per sample from the agent - used to
    // open a SQLite connection; now they read memory and the accumulated seconds are written
    // back in one batch. A crash can lose at most UsageFlushInterval of counted time.
    private readonly Dictionary<UsageKey, int> _usageTotals = [];
    private readonly Dictionary<UsageKey, int> _unflushedUsage = [];
    private readonly Dictionary<string, DateTimeOffset> _applicationRefreshed = new(StringComparer.Ordinal);
    private long _lastUsageFlushTimestamp = Stopwatch.GetTimestamp();
    private long _lastCountedUsageTimestamp;
    private bool _usageWriteFailing;

    /// <summary>
    /// When the PC's own schedule window closes, kept rather than worked out again.
    /// <see cref="RuleEvaluator.FindCurrentAllowanceEndUtc"/> walks the week a minute at a time,
    /// and the lockout loop now asks for it every second so it can warn the child before screen
    /// time ends rather than after. The answer is an absolute instant: it changes when the rules
    /// change, and when the window it names has passed. Nothing else can move it, so a kept one is
    /// exact rather than merely fresh.
    /// </summary>
    private (long Revision, DateTimeOffset ComputedAtUtc, DateTimeOffset? End)? _deviceAllowanceEnd;

    /// <summary>How long a "the schedule never closes" answer is trusted before being re-checked.</summary>
    private static readonly TimeSpan AllowanceEndRecheckInterval = TimeSpan.FromMinutes(1);

    public DeviceRuleSnapshot Rules => _rules;

    /// <summary>Fingerprints the executables of the applications the rules name; see <see cref="ApplicationCopies"/>.</summary>
    public Task RefreshApplicationCopiesAsync(CancellationToken cancellationToken) =>
        _copies.RefreshAsync(_rules, cancellationToken);

    /// <summary>
    /// The identity a running executable is enforced under: its own, or that of the controlled
    /// application it is a byte-for-byte copy of. Every path that turns a process into an identity
    /// for counting or closing goes through here, or a renamed copy is counted under one identity
    /// and closed under another.
    /// </summary>
    public string ResolveApplicationCopy(string identityKey, string executablePath) =>
        _copies.FindOriginal(_rules, identityKey, executablePath) ?? identityKey;

    /// <summary>
    /// The household's DNS filtering, as the server last described it. It is held here only so
    /// the status snapshot can carry it to the child's window: nothing in this class reads it,
    /// and <see cref="RuleEvaluator"/> never sees it. KidTime does not filter the web and does
    /// not pretend to - the DNS server does, for every device on the network at once, and this
    /// is a description of what it is doing.
    /// </summary>
    private volatile DnsFilteringSnapshot? _dnsFiltering;

    /// <summary>Wording for the language the parent chose for this PC.</summary>
    private AgentStrings Text => AgentStrings.For(_rules.Language);

    /// <summary>
    /// A queued message. A final warning also carries the monotonic instant the service will act
    /// on and the wording that goes with a number of seconds, because both the title and the
    /// countdown have to state the time left when the message reaches the child, not when the
    /// service decided to send it.
    /// </summary>
    private readonly record struct PendingNotification(
        UserNotification Notification,
        long? DeadlineTimestamp,
        Func<int, UserNotification>? Rewrite);

    private void Enqueue(UserNotification notification) =>
        _notifications.Enqueue(new PendingNotification(notification, null, null));

    /// <summary>
    /// Queues a final warning against the deadline the caller has just started. The caller owns
    /// that deadline; this is only what the child is told about it.
    /// </summary>
    private void EnqueueCountdown(Func<int, UserNotification> build, int countdownSeconds) =>
        _notifications.Enqueue(new PendingNotification(
            build(countdownSeconds),
            Stopwatch.GetTimestamp() + (long)(countdownSeconds * (double)Stopwatch.Frequency),
            build));

    /// <summary>
    /// Hands the agent everything that is waiting, restating each final warning in the seconds
    /// that are actually left. A warning used to arrive carrying the number it was born with, so
    /// the card counted that number down from whenever it appeared while the service counted from
    /// when it was queued - which is how a child watched five seconds remaining as the application
    /// closed. A warning whose deadline has already passed is dropped rather than drawn at zero;
    /// enforcement never depended on it being delivered.
    /// </summary>
    private List<UserNotification> DrainNotifications()
    {
        var delivered = new List<UserNotification>();
        while (_notifications.TryDequeue(out var pending))
        {
            if (pending.DeadlineTimestamp is not { } deadline || pending.Rewrite is not { } rewrite)
            {
                delivered.Add(pending.Notification);
                continue;
            }

            var remaining = Stopwatch.GetElapsedTime(Stopwatch.GetTimestamp(), deadline);
            if (remaining <= TimeSpan.Zero)
            {
                logger.LogWarning("A final warning expired before it could be shown to the user.");
                continue;
            }

            delivered.Add(rewrite((int)Math.Ceiling(remaining.TotalSeconds)));
        }

        return delivered;
    }

    public string? ForegroundName => _foregroundName;
    public string? ForegroundIdentity => _foregroundIdentity;

    /// <summary>
    /// Takes the DNS picture the sync brought back. It is not a rule and bumps no revision: it
    /// changes nothing that is enforced, so a change in it is not something the child is told
    /// about - it is something they can look up.
    /// </summary>
    public void UpdateDnsFiltering(DnsFilteringSnapshot? snapshot) => _dnsFiltering = snapshot;

    /// <summary>
    /// Tells the child why a page did not open, when the household's DNS filter is the plausible
    /// reason. It is the one place the filtering snapshot is read for anything other than handing
    /// it to the window - and it still decides nothing: no rule is evaluated, nothing is blocked
    /// or allowed, and the only outcome is a sentence.
    ///
    /// Three things have to hold before it says anything, because a wrong explanation is worse
    /// than none. The page must have <em>just</em> failed, so an explanation follows the child
    /// arriving on the error page rather than repeating while they sit on it. The service must be
    /// reaching the KidTime server, because a home network that is simply down produces the same
    /// error page and blaming the filter for it would be a lie the child cannot check. And the
    /// filtering has to be configured and on, which is what <see cref="DnsFilterPolicy.ExplainRefusal"/>
    /// answers - with nothing to describe, silence is the honest reply.
    ///
    /// What it cannot do is name the site, and it deliberately does not try: the address is the
    /// one thing the privacy boundary keeps out of KidTime, so the message describes the rules the
    /// household set and lets the child draw the connection.
    /// </summary>
    private void QueueWebFilterExplanation(
        SessionUsageSample sample,
        DeviceRuleSnapshot rules,
        DateTimeOffset utcNow)
    {
        var previous = _lastBrowserPage;
        _lastBrowserPage = sample.BrowserPage;
        if (sample.BrowserPage == BrowserPageError.None || previous != BrowserPageError.None) return;
        if (utcNow - _lastWebFilterNotice < WebFilterNoticeInterval) return;
        if (!runtimeStatus.Snapshot.IsConnected) return;
        if (DnsFilterPolicy.ExplainRefusal(_dnsFiltering, utcNow) is not { } refusal) return;

        _lastWebFilterNotice = utcNow;
        var reopens = refusal.ReopensAtUtc is { } instant
            ? RuleEvaluator.ToLocalTime(instant, rules.TimeZoneId).ToString("HH:mm", CultureInfo.InvariantCulture)
            : null;
        // An ordinary toast: nothing is closing and nothing is counting down, so this is news and
        // not a warning. The key means a second explanation replaces the first rather than
        // stacking beside it.
        Enqueue(new UserNotification(
            Text.WebFilterBlockedTitle,
            Text.WebFilterBlockedMessage(sample.BrowserPage, refusal.Categories, refusal.ClosedSiteGroup, reopens),
            PersistentNotificationKey: "web-filter"));
        logger.LogInformation(
            "Explained the home network's web filtering after a {PageError} page in the browser.",
            sample.BrowserPage);
    }

    /// <summary>
    /// A tray agent has just been launched into a Windows session. If the parent asked for the
    /// screen-time window to open when the child signs in, and this sign-in has not had it yet,
    /// the next exchange with that agent carries the request.
    ///
    /// The decision is the service's rather than the agent's because the agent cannot tell a
    /// sign-in from its own relaunch: the supervisor starts it again within two seconds of it
    /// dying, and a window that reopened every time would be the most visible possible symptom of
    /// a crash loop the child can do nothing about. Here it is one window per sign-in, whatever
    /// happens to the agent afterwards.
    /// </summary>
    public async Task NoteAgentLaunchedAsync(uint sessionId, CancellationToken cancellationToken)
    {
        if (!_rules.OpenWindowAtSignIn) return;
        try
        {
            if (await store.TryConsumeSignInWindowOpeningAsync(SignInKey(sessionId), cancellationToken))
                Interlocked.Exchange(ref _showWindowPending, 1);
        }
        catch (Exception exception)
        {
            // Opening a window is a courtesy, and nothing about enforcement depends on it. A
            // failure here is worth a line and nothing more.
            logger.LogWarning(exception, "Could not decide whether to open the screen-time window for this sign-in.");
        }
    }

    /// <summary>
    /// Names one sign-in: the Windows session, and the boot it belongs to. Session ids are handed
    /// out again after a restart, so the id alone would suppress the opening on exactly the
    /// occasion it is most wanted. Boot time is computed from monotonic uptime and rounded to the
    /// minute, so every start of this service within one boot names the same one.
    ///
    /// Windows' uptime excludes sleep, so a PC that has slept computes a later boot than it had.
    /// That only ever mints a key that has not been used before, never collides with one that
    /// has, and it is read only when an agent is launched - which a resume does not do, since the
    /// agent goes on running across one. The cost is at most one extra window, on a PC whose
    /// agent or service restarted after waking.
    /// </summary>
    private static string SignInKey(uint sessionId)
    {
        var bootUtc = DateTimeOffset.UtcNow - TimeSpan.FromMilliseconds(Environment.TickCount64);
        var rounded = new DateTimeOffset(
            bootUtc.Year, bootUtc.Month, bootUtc.Day, bootUtc.Hour, bootUtc.Minute, 0, TimeSpan.Zero);
        return $"{rounded:yyyyMMddHHmm}/{sessionId}";
    }

    public void UpdateRules(DeviceRuleSnapshot rules)
    {
        var previous = Interlocked.Exchange(ref _rules, rules);
        if (previous.DeviceId != Guid.Empty && rules.Revision != previous.Revision)
            QueueRuleChangeNotifications(previous, rules);
        logger.LogInformation("Rules updated to revision {Revision}.", rules.Revision);
    }

    public async Task<EnforcementState> HandleSampleAsync(SessionUsageSample sample, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var rules = _rules;
            var utcNow = clock.GetUtcNow();
            var localDate = RuleEvaluator.GetLocalDate(utcNow, rules.TimeZoneId);
            if (_notificationDate != localDate)
            {
                _applicationOpenedNotifications.Clear();
                _usageTotals.Clear();
                _applicationRefreshed.Clear();
            }
            if (_notificationDate != localDate || _notificationRuleRevision != rules.Revision)
            {
                _restrictionRemaining.Clear();
                _notificationDate = localDate;
                _notificationRuleRevision = rules.Revision;
            }
            string? identity = null;
            ApplicationDescriptor? foregroundApplication = null;
            if (sample.ForegroundApplication is not null
                && ApplicationCatalogPolicy.IsUserManageable(sample.ForegroundApplication))
            {
                foregroundApplication = ApplicationCatalogPolicy.NormalizeForCatalog(sample.ForegroundApplication);
                identity = ApplicationIdentity.CreateKey(foregroundApplication);
                _foregroundName = foregroundApplication.DisplayName;
                var original = ResolveApplicationCopy(identity, foregroundApplication.ExecutablePath);
                if (original != identity)
                {
                    // A copy is the application it copies, and it gets no card of its own.
                    identity = original;
                    foregroundApplication = null;
                    _foregroundName = rules.Applications.FirstOrDefault(x => x.IdentityKey == identity)?.DisplayName
                                      ?? _foregroundName;
                }
                _foregroundIdentity = identity;
            }
            else
            {
                _foregroundName = null;
                _foregroundIdentity = null;
            }

            QueueWebFilterExplanation(sample, rules, utcNow);

            var foregroundChanged = !string.Equals(identity, _loggedForegroundIdentity, StringComparison.Ordinal);
            if (foregroundChanged)
            {
                logger.LogInformation("Foreground application changed to {Application} ({IdentityKey}).",
                    _foregroundName ?? "none", identity ?? "none");
                _loggedForegroundIdentity = identity;
            }

            // The descriptor only changes when the application is updated or moved, so writing it
            // on every two-second sample was pure disk traffic on the controlled PC.
            if (identity is not null && foregroundApplication is not null
                && (foregroundChanged
                    || !_applicationRefreshed.TryGetValue(identity, out var refreshed)
                    || utcNow - refreshed >= ApplicationRefreshInterval))
            {
                await store.UpsertApplicationAsync(identity, foregroundApplication, cancellationToken);
                _applicationRefreshed[identity] = utcNow;
            }

            var deltaMilliseconds = sample.Sequence > _lastSequence && sample.MonotonicElapsedMilliseconds >= _lastMonotonicMilliseconds
                ? Math.Min(30_000, sample.MonotonicElapsedMilliseconds - _lastMonotonicMilliseconds)
                : 0;
            _lastSequence = sample.Sequence;
            _lastMonotonicMilliseconds = sample.MonotonicElapsedMilliseconds;
            var isIdle = sample.IdleSeconds >= rules.IdleThresholdSeconds;
            var countsPc = !isIdle && sample.ProcessId > 0;
            var countedApplications = new HashSet<string>(StringComparer.Ordinal);
            if (countsPc && identity is not null) countedApplications.Add(identity);
            var audible = ResolveAudibleApplications(sample.AudibleApplications, isIdle)
                .Select(pair => (Identity: ResolveApplicationCopy(pair.Key, pair.Value.ExecutablePath), Application: pair.Value))
                .DistinctBy(pair => pair.Identity, StringComparer.Ordinal)
                .ToDictionary(pair => pair.Identity, pair => pair.Application, StringComparer.Ordinal);
            countedApplications.UnionWith(audible.Keys);
            if (deltaMilliseconds > 0 && (countsPc || countedApplications.Count > 0))
            {
                if (countsPc) _lastCountedUsageTimestamp = Stopwatch.GetTimestamp();
                _millisecondRemainder += deltaMilliseconds;
                var seconds = (int)(_millisecondRemainder / 1000);
                _millisecondRemainder %= 1000;
                if (seconds > 0)
                {
                    // PC time keeps its input-based idle rule; only an application's own time is
                    // extended to what it is doing out of sight. Each application counts once per
                    // sample however many ways it was seen.
                    if (countsPc) await AddUsageAsync(localDate, null, seconds, cancellationToken);
                    foreach (var counted in countedApplications)
                        await AddUsageAsync(localDate, counted, seconds, cancellationToken);
                }
            }

            if (Stopwatch.GetElapsedTime(_lastUsageFlushTimestamp) >= UsageFlushInterval)
                await TryFlushUsageAsync(cancellationToken);

            var pcUsage = await ReadUsageAsync(localDate, null, cancellationToken);
            // Extra time a parent granted today is part of the limit from here on. Reading the
            // parent's raw number anywhere below would close the child down at the old limit
            // while the window told them they had been given more.
            var pcLimit = RuleEvaluator.EffectiveDailyLimitSeconds(rules.DailyLimitSeconds, rules.Schedule, rules.Bonus, localDate);
            var pcDecision = RuleEvaluator.EvaluateDevice(rules, utcNow, pcUsage);
            if (!pcDecision.IsAllowed && !_lastPcBlocked)
                logger.LogWarning("PC blocked; reason {Reason}.", pcDecision.Reason);
            else if (pcDecision.IsAllowed && _lastPcBlocked)
                logger.LogInformation("PC unblocked.");
            _lastPcBlocked = !pcDecision.IsAllowed;
            var offers = new List<TimeExtensionOffer>(2);
            if (pcDecision.IsAllowed && BuildRestriction(
                    pcLimit, pcUsage, CurrentDeviceAllowanceEnd(rules, utcNow), utcNow, localDate) is { } pcRestriction)
            {
                // The display name reaches only the application wording and the log line, so the
                // PC path keeps the stable English label.
                QueueThresholdWarnings("pc", "PC", pcRestriction, signsOut: true);
            }

            // Deliberately outside the branch above: that one only runs while the PC is still
            // allowed, and the moment a child most wants to ask is the moment the time ran out
            // and the sign-out card appeared. The offer survives every block, including the two
            // a grant now lifts from the moment it is given.
            if (await BuildOfferAsync(localDate, null, Text.PcScopeName, pcLimit, pcUsage, pcDecision,
                    rules.Schedule, utcNow, rules.TimeZoneId, cancellationToken) is { } pcOffer)
                offers.Add(pcOffer);

            RuleDecision? appDecision = null;
            if (identity is not null && rules.Applications.FirstOrDefault(x => x.IdentityKey == identity) is { } appRule)
            {
                var appUsage = await ReadUsageAsync(localDate, identity, cancellationToken);
                var appLimit = RuleEvaluator.EffectiveDailyLimitSeconds(
                    appRule.DailyLimitSeconds, appRule.Schedule, appRule.Bonus, localDate);
                appDecision = RuleEvaluator.EvaluateApplication(appRule, utcNow, rules.TimeZoneId, appUsage, rules.Language);
                if (appDecision.IsAllowed && BuildRestriction(
                             appLimit, appUsage,
                             RuleEvaluator.FindCurrentAllowanceEndUtc(appRule.Schedule, utcNow, rules.TimeZoneId),
                             utcNow, localDate) is { } appRestriction)
                {
                    var scope = $"app:{identity}";
                    if (foregroundChanged
                        && (!_applicationOpenedNotifications.TryGetValue(identity, out var lastShown)
                            || utcNow - lastShown >= TimeSpan.FromMinutes(5)))
                    {
                        Enqueue(BuildApplicationOpenedNotification(Text, appRule.DisplayName, appRestriction));
                        _applicationOpenedNotifications[identity] = utcNow;
                        _restrictionRemaining[$"{scope}|{appRestriction.Key}"] = appRestriction.RemainingSeconds;
                    }
                    QueueThresholdWarnings(scope, appRule.DisplayName, appRestriction, signsOut: false);
                }

                // Only the application in the foreground is offered extra time here - a child
                // asks about what is closing on them, they do not shop through a list - and the
                // offer outlives the block for the same reason the PC's does.
                if (await BuildOfferAsync(localDate, identity, appRule.DisplayName, appLimit, appUsage, appDecision,
                        appRule.Schedule, utcNow, rules.TimeZoneId, cancellationToken) is { } appOffer)
                    offers.Add(appOffer);
                if (appDecision.IsAllowed
                    && _pendingApplicationLimitChanges.TryRemove(identity, out var changedNotification))
                    Enqueue(changedNotification);
            }

            // An application running down out of sight gets the same 15-, 5-, and 2-minute
            // reminders: a child in a call behind a game is exactly the child who would otherwise
            // learn about the limit from the call being closed.
            foreach (var (audibleIdentity, _) in audible)
            {
                if (audibleIdentity == identity
                    || rules.Applications.FirstOrDefault(x => x.IdentityKey == audibleIdentity) is not { } audibleRule)
                    continue;
                var audibleUsage = await ReadUsageAsync(localDate, audibleIdentity, cancellationToken);
                var audibleDecision = RuleEvaluator.EvaluateApplication(
                    audibleRule, utcNow, rules.TimeZoneId, audibleUsage, rules.Language);
                if (audibleDecision.IsAllowed && BuildRestriction(
                        RuleEvaluator.EffectiveDailyLimitSeconds(audibleRule.DailyLimitSeconds, audibleRule.Schedule, audibleRule.Bonus, localDate),
                        audibleUsage,
                        RuleEvaluator.FindCurrentAllowanceEndUtc(audibleRule.Schedule, utcNow, rules.TimeZoneId),
                        utcNow, localDate) is { } audibleRestriction)
                    QueueThresholdWarnings($"app:{audibleIdentity}", audibleRule.DisplayName, audibleRestriction, signsOut: false);
            }

            var remaining = pcLimit is int limit ? Math.Max(0, limit - pcUsage) : -1;
            return new EnforcementState(!pcDecision.IsAllowed, pcDecision, appDecision, pcUsage,
                pcLimit, remaining, DrainNotifications(), Language: rules.Language,
                ExtensionOffers: offers,
                ShowWindow: Interlocked.Exchange(ref _showWindowPending, 0) == 1);
        }
        finally { _gate.Release(); }
    }

    /// <summary>
    /// The applications a sample heard, keyed by identity, that count as in use this sample. The
    /// agent is unelevated, so everything it names is re-checked here exactly as the foreground
    /// application is. Holding the microphone is a call and counts even while nobody touches the
    /// keyboard; merely playing sound counts only while somebody is at the PC, so a game left
    /// humming in a menu does not spend its limit on an empty room.
    /// </summary>
    private static Dictionary<string, ApplicationDescriptor> ResolveAudibleApplications(
        IReadOnlyList<AudibleApplication>? reported,
        bool isIdle)
    {
        var resolved = new Dictionary<string, ApplicationDescriptor>(StringComparer.Ordinal);
        if (reported is null) return resolved;
        foreach (var audible in reported.Take(MaximumAudibleApplications))
        {
            if (audible?.Application is null || (isIdle && !audible.IsCapturing)) continue;
            if (!ApplicationCatalogPolicy.IsUserManageable(audible.Application)) continue;
            var descriptor = ApplicationCatalogPolicy.NormalizeForCatalog(audible.Application);
            resolved.TryAdd(ApplicationIdentity.CreateKey(descriptor), descriptor);
        }
        return resolved;
    }

    public async Task<PcEnforcementStatus> GetPcStatusAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var rules = _rules;
            var utcNow = clock.GetUtcNow();
            var localDate = RuleEvaluator.GetLocalDate(utcNow, rules.TimeZoneId);
            var usage = await ReadUsageAsync(localDate, null, cancellationToken);
            return new PcEnforcementStatus(
                RuleEvaluator.EvaluateDevice(rules, utcNow, usage),
                usage,
                RuleEvaluator.EffectiveDailyLimitSeconds(rules.DailyLimitSeconds, rules.Schedule, rules.Bonus, localDate),
                RuleEvaluator.FindPendingDeviceRestriction(
                    rules, utcNow, usage, IsSpendingActiveTime, CurrentDeviceAllowanceEnd(rules, utcNow)));
        }
        finally { _gate.Release(); }
    }

    /// <summary>Caller holds the gate.</summary>
    private DateTimeOffset? CurrentDeviceAllowanceEnd(DeviceRuleSnapshot rules, DateTimeOffset utcNow)
    {
        if (_deviceAllowanceEnd is { } kept
            && kept.Revision == rules.Revision
            && (kept.End is { } end
                ? end > utcNow
                : utcNow - kept.ComputedAtUtc < AllowanceEndRecheckInterval))
            return kept.End;

        var computed = RuleEvaluator.FindCurrentAllowanceEndUtc(rules.Schedule, utcNow, rules.TimeZoneId);
        _deviceAllowanceEnd = (rules.Revision, utcNow, computed);
        return computed;
    }

    /// <summary>
    /// Whether the child is spending the daily allowance right now. A limit only counts down while
    /// accepted foreground samples are arriving, so it is a deadline while they are and no
    /// deadline at all while the PC sits idle.
    /// </summary>
    private bool IsSpendingActiveTime =>
        _lastCountedUsageTimestamp != 0
        && Stopwatch.GetElapsedTime(_lastCountedUsageTimestamp) < ActiveTimeFreshness;

    public async Task<SessionStatusSnapshot> GetUserStatusAsync(
        ServerConnectionStatus server,
        CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var rules = _rules;
            var now = clock.GetUtcNow();
            var localDate = RuleEvaluator.GetLocalDate(now, rules.TimeZoneId);
            var pcUsage = await ReadUsageAsync(localDate, null, cancellationToken);
            var pcDecision = RuleEvaluator.EvaluateDevice(rules, now, pcUsage);
            var screenTime = BuildAllowanceStatus(
                pcDecision,
                pcUsage,
                rules.DailyLimitSeconds,
                rules.Bonus,
                rules.Schedule,
                now,
                localDate,
                rules.TimeZoneId);

            var applications = new List<ApplicationTimeStatus>();
            foreach (var rule in rules.Applications
                         .Where(item => item.ManuallyBlocked
                                        || item.DailyLimitSeconds is not null
                                        || item.Schedule.IsConfigured)
                         .OrderBy(item => item.DisplayName, StringComparer.CurrentCultureIgnoreCase))
            {
                var usage = await ReadUsageAsync(localDate, rule.IdentityKey, cancellationToken);
                var decision = RuleEvaluator.EvaluateApplication(rule, now, rules.TimeZoneId, usage, rules.Language);
                // Every limited application is offered extra time on its own card, not just the
                // one in the foreground: a child looking at the Apps tab is looking at exactly the
                // list of things they might need more time for. This is the snapshot the window
                // asks for while it is open, so the extra work is bounded by that.
                var limit = RuleEvaluator.EffectiveDailyLimitSeconds(rule.DailyLimitSeconds, rule.Schedule, rule.Bonus, localDate);
                applications.Add(new ApplicationTimeStatus(
                    rule.IdentityKey,
                    rule.DisplayName,
                    rule.ManuallyBlocked,
                    BuildAllowanceStatus(
                        decision,
                        usage,
                        rule.DailyLimitSeconds,
                        rule.Bonus,
                        rule.Schedule,
                        now,
                        localDate,
                        rules.TimeZoneId),
                    await BuildOfferAsync(localDate, rule.IdentityKey, rule.DisplayName, limit, usage, decision,
                        rule.Schedule, now, rules.TimeZoneId, cancellationToken)));
            }

            return new SessionStatusSnapshot(
                now,
                rules.ControlledUserName,
                rules.Revision,
                server,
                screenTime,
                applications,
                _dnsFiltering);
        }
        finally { _gate.Release(); }
    }

    /// <summary>
    /// Writes buffered active seconds to the local database. The sync loop calls this on every
    /// pass and once more while shutting down, so counted time survives a service restart.
    /// </summary>
    public async Task FlushUsageAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try { await FlushUsageCoreAsync(cancellationToken); }
        finally { _gate.Release(); }
    }

    /// <summary>
    /// The periodic flush on the sample path. Enforcement reads the totals held in memory, so a
    /// database that cannot be written - a disk filled by a game download - costs nothing but
    /// durability until it can be again. Letting the exception out here once stopped the whole
    /// service, which is the one outcome worse than losing a few seconds of usage: the seconds
    /// stay buffered and the write is retried on the next interval.
    /// </summary>
    private async Task TryFlushUsageAsync(CancellationToken cancellationToken)
    {
        try
        {
            await FlushUsageCoreAsync(cancellationToken);
            if (!_usageWriteFailing) return;
            _usageWriteFailing = false;
            logger.LogInformation("Buffered usage was written to the local database again.");
        }
        catch (SqliteException exception)
        {
            if (_usageWriteFailing) return;
            _usageWriteFailing = true;
            logger.LogError(exception,
                "Usage could not be written to the local database; enforcement continues from the totals held in memory and the write is retried.");
        }
    }

    private async Task FlushUsageCoreAsync(CancellationToken cancellationToken)
    {
        _lastUsageFlushTimestamp = Stopwatch.GetTimestamp();
        if (_unflushedUsage.Count == 0) return;
        var pending = _unflushedUsage.ToList();
        _unflushedUsage.Clear();
        try
        {
            foreach (var (key, seconds) in pending)
                await store.AddUsageAsync(key.LocalDate, key.IdentityKey, seconds, cancellationToken);
        }
        catch
        {
            // Keep the seconds buffered so a transient database failure does not lose usage.
            foreach (var (key, seconds) in pending)
                _unflushedUsage[key] = _unflushedUsage.GetValueOrDefault(key) + seconds;
            throw;
        }
    }

    private async Task<int> ReadUsageAsync(DateOnly localDate, string? identityKey, CancellationToken cancellationToken)
    {
        var key = new UsageKey(localDate, identityKey);
        if (_usageTotals.TryGetValue(key, out var total)) return total;
        total = await store.GetUsageAsync(localDate, identityKey, cancellationToken);
        _usageTotals[key] = total;
        return total;
    }

    private async Task AddUsageAsync(
        DateOnly localDate,
        string? identityKey,
        int seconds,
        CancellationToken cancellationToken)
    {
        var key = new UsageKey(localDate, identityKey);
        _usageTotals[key] = await ReadUsageAsync(localDate, identityKey, cancellationToken) + seconds;
        _unflushedUsage[key] = _unflushedUsage.GetValueOrDefault(key) + seconds;
    }

    private readonly record struct UsageKey(DateOnly LocalDate, string? IdentityKey);

    public async Task<RuleDecision> EvaluateApplicationAsync(string identityKey, CancellationToken cancellationToken)
        => (await EvaluateApplicationStatusAsync(identityKey, cancellationToken))?.Decision ?? RuleDecision.Allowed;

    public async Task<ApplicationEnforcementStatus?> EvaluateApplicationStatusAsync(
        string identityKey,
        CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var rules = _rules;
            var appRule = rules.Applications.FirstOrDefault(x => x.IdentityKey == identityKey);
            if (appRule is null) return null;
            var now = clock.GetUtcNow();
            var date = RuleEvaluator.GetLocalDate(now, rules.TimeZoneId);
            var usage = await ReadUsageAsync(date, identityKey, cancellationToken);
            var decision = RuleEvaluator.EvaluateApplication(appRule, now, rules.TimeZoneId, usage, rules.Language);
            var episodeKey = $"{appRule.UpdatedAtUtc.UtcTicks}|{date:yyyy-MM-dd}|{decision.Reason}|{decision.AvailableAtUtc?.UtcTicks}";
            return new ApplicationEnforcementStatus(identityKey, appRule.DisplayName, decision, episodeKey);
        }
        finally { _gate.Release(); }
    }

    /// <summary>
    /// The urgent toast shown right before an application is closed. It stays on screen and
    /// interrupts, so it carries only what has to be acted on: what is closing, how long is
    /// left, and why. Detail belongs in the screen-time window, not in an interruption.
    /// </summary>
    public void NotifyApplicationClosing(
        string identityKey,
        string displayName,
        RuleDecision decision,
        int graceSeconds)
    {
        var text = Text;
        _pendingApplicationLimitChanges.TryRemove(identityKey, out _);
        EnqueueCountdown(
            seconds => new UserNotification(
                text.ApplicationClosingTitle(displayName, seconds),
                text.SaveYourWorkNow(ShortReason(text, decision)),
                seconds,
                ApplicationWarningKey(identityKey),
                IsUrgent: true),
            graceSeconds);
        logger.LogWarning("Application {Application} is blocked for {Reason}; {GraceSeconds}-second save period started.",
            displayName, decision.Reason, graceSeconds);
    }

    public void DismissApplicationClosing(string identityKey) =>
        Enqueue(new UserNotification(
            string.Empty,
            string.Empty,
            PersistentNotificationKey: ApplicationWarningKey(identityKey),
            DismissPersistentNotification: true));

    public void NotifyPcSignOut(RuleDecision decision, int countdownSeconds)
    {
        var text = Text;
        EnqueueCountdown(
            seconds => new UserNotification(
                text.SignOutCountdownTitle(seconds),
                text.SaveYourWorkNow(ShortReason(text, decision)),
                seconds,
                "pc-sign-out",
                IsUrgent: true),
            countdownSeconds);
    }

    public void DismissPcSignOut() =>
        Enqueue(new UserNotification(
            string.Empty,
            string.Empty,
            PersistentNotificationKey: "pc-sign-out",
            DismissPersistentNotification: true));

    public void NotifyPcAvailable(RuleDecision previousDecision)
    {
        var text = Text;
        Enqueue(new UserNotification(
            text.PcAvailableTitle,
            text.PcAvailableMessage(ShortReason(text, previousDecision))));
    }

    /// <summary>Announces a completed background update. Informational, never urgent.</summary>
    public void NotifyServicesUpdated(string version)
    {
        var text = Text;
        Enqueue(new UserNotification(text.UpdatedTitle, text.UpdatedMessage(version)));
    }

    private void QueueRuleChangeNotifications(DeviceRuleSnapshot previous, DeviceRuleSnapshot current)
    {
        // The change is described with the language the new rules carry, so switching language and
        // limits in one save still announces itself in the language the parent just chose.
        var text = AgentStrings.For(current.Language);
        if (LimitsDiffer(previous.DailyLimitSeconds, previous.Schedule, current.DailyLimitSeconds, current.Schedule))
        {
            Enqueue(new UserNotification(
                text.PcLimitChangedTitle,
                BuildLimitChangeMessage(text, text.PcScopeName, previous.DailyLimitSeconds, previous.Schedule,
                    current.DailyLimitSeconds, current.Schedule)));
        }

        var foregroundIdentity = _foregroundIdentity;
        if (foregroundIdentity is null) return;
        var oldApp = previous.Applications.FirstOrDefault(item => item.IdentityKey == foregroundIdentity);
        var newApp = current.Applications.FirstOrDefault(item => item.IdentityKey == foregroundIdentity);
        if (oldApp is null || newApp is null
            || !LimitsDiffer(oldApp.DailyLimitSeconds, oldApp.Schedule, newApp.DailyLimitSeconds, newApp.Schedule))
            return;
        _pendingApplicationLimitChanges[foregroundIdentity] = new UserNotification(
            text.ApplicationLimitChangedTitle(newApp.DisplayName),
            BuildLimitChangeMessage(text, newApp.DisplayName, oldApp.DailyLimitSeconds, oldApp.Schedule,
                newApp.DailyLimitSeconds, newApp.Schedule));
    }

    private static bool LimitsDiffer(
        int? oldDailyLimit,
        WeeklySchedule oldSchedule,
        int? newDailyLimit,
        WeeklySchedule newSchedule) =>
        oldDailyLimit != newDailyLimit || !SchedulesEqual(oldSchedule, newSchedule);

    /// <summary>
    /// Whether two schedules say the same thing, special periods included - a holiday the parent
    /// has just added is a schedule change the child should hear about like any other.
    /// </summary>
    private static bool SchedulesEqual(WeeklySchedule left, WeeklySchedule right)
    {
        if (!DaysEqual(left.Days, right.Days)) return false;
        if (left.Overrides.Count != right.Overrides.Count) return false;
        var leftPeriods = left.Overrides.OrderBy(period => period.StartDate).ToList();
        var rightPeriods = right.Overrides.OrderBy(period => period.StartDate).ToList();
        for (var index = 0; index < leftPeriods.Count; index++)
        {
            if (leftPeriods[index].StartDate != rightPeriods[index].StartDate
                || leftPeriods[index].EndDate != rightPeriods[index].EndDate
                || leftPeriods[index].DailyLimitSeconds != rightPeriods[index].DailyLimitSeconds
                || !DaysEqual(leftPeriods[index].Days, rightPeriods[index].Days))
                return false;
        }
        return true;
    }

    private static bool DaysEqual(List<DaySchedule> left, List<DaySchedule> right)
    {
        var leftDays = left.OrderBy(day => day.Day).ToList();
        var rightDays = right.OrderBy(day => day.Day).ToList();
        if (leftDays.Count != rightDays.Count) return false;
        for (var index = 0; index < leftDays.Count; index++)
        {
            if (leftDays[index].Day != rightDays[index].Day) return false;
            var leftWindows = leftDays[index].Windows.OrderBy(window => window.Start).ThenBy(window => window.End).ToList();
            var rightWindows = rightDays[index].Windows.OrderBy(window => window.Start).ThenBy(window => window.End).ToList();
            if (!leftWindows.SequenceEqual(rightWindows)) return false;
        }
        return true;
    }

    private static string BuildLimitChangeMessage(
        AgentStrings text,
        string scope,
        int? oldDailyLimit,
        WeeklySchedule oldSchedule,
        int? newDailyLimit,
        WeeklySchedule newSchedule) =>
        text.LimitChangeMessage(
            scope,
            newDailyLimit,
            oldDailyLimit != newDailyLimit,
            !SchedulesEqual(oldSchedule, newSchedule));

    private static string ApplicationWarningKey(string identityKey) => $"application:{identityKey}";

    /// <summary>One key per restriction, so its reminders replace one another instead of piling up.</summary>
    private static string ReminderKey(string scope) => $"reminder:{scope}";

    private static string ShortReason(AgentStrings text, RuleDecision decision) => decision.Reason switch
    {
        BlockReason.ManualBlock => text.ShortReasonManualBlock,
        BlockReason.DailyLimitReached => text.ShortReasonDailyLimit,
        BlockReason.OutsideAllowedSchedule => text.ShortReasonOutsideSchedule,
        _ => text.ShortReasonUnavailable
    };

    private void QueueThresholdWarnings(string scope, string displayName, TimeRestriction restriction, bool signsOut)
    {
        var key = $"{scope}|{restriction.Key}";
        if (!_restrictionRemaining.TryGetValue(key, out var previous))
        {
            _restrictionRemaining[key] = restriction.RemainingSeconds;
            return;
        }

        var text = Text;
        foreach (var threshold in WarningThresholdSeconds)
        {
            if (previous <= threshold || restriction.RemainingSeconds > threshold) continue;
            // Urgent, because a reminder a child playing a game never notices is the same as no
            // reminder: the urgent scenario keeps the toast on screen and gets it past Focus
            // Assist. Still only a toast - no countdown, no card - because there is nothing to
            // act on yet. The key is this restriction's own, so 5 minutes replaces 15 rather
            // than stacking a second banner that stays until somebody dismisses it.
            Enqueue(new UserNotification(
                signsOut
                    ? text.PcTimeLeftTitle(threshold)
                    : text.ApplicationTimeLeftTitle(displayName, threshold),
                signsOut
                    ? text.PcTimeLeftMessage
                    : text.ApplicationTimeLeftMessage(displayName),
                PersistentNotificationKey: ReminderKey(scope),
                IsUrgent: true));
            logger.LogInformation("{Scope} restriction warning queued with {Seconds} seconds remaining.",
                displayName, threshold);
        }

        _restrictionRemaining[key] = restriction.RemainingSeconds;
    }

    private static UserNotification BuildApplicationOpenedNotification(
        AgentStrings text,
        string displayName,
        TimeRestriction restriction)
    {
        var message = (restriction.ActiveSecondsRemaining, restriction.ScheduleEndUtc) switch
        {
            (int remaining, { } scheduleEnd) =>
                text.ApplicationRemainingUntil(text.DurationWords(remaining), text.Deadline(scheduleEnd)),
            (int remaining, null) => text.ApplicationRemainingToday(text.DurationWords(remaining)),
            (null, { } scheduleEnd) => text.ApplicationAvailableUntil(text.Deadline(scheduleEnd)),
            _ => text.ApplicationTimeLimited
        };
        return new UserNotification(text.ApplicationTimeTitle(displayName), message);
    }

    private static TimeRestriction? BuildRestriction(
        int? dailyLimitSeconds,
        int activeSeconds,
        DateTimeOffset? scheduleEnd,
        DateTimeOffset utcNow,
        DateOnly localDate)
    {
        int? activeRemaining = dailyLimitSeconds is int limit ? Math.Max(0, limit - activeSeconds) : null;
        int? scheduleRemaining = scheduleEnd is { } end
            ? Math.Max(0, (int)Math.Ceiling((end - utcNow).TotalSeconds))
            : null;
        if (activeRemaining is null && scheduleRemaining is null) return null;

        var dailyWins = activeRemaining is not null
                        && (scheduleRemaining is null || activeRemaining <= scheduleRemaining);
        var remaining = dailyWins ? activeRemaining!.Value : scheduleRemaining!.Value;
        var key = dailyWins
            ? $"daily:{localDate:yyyy-MM-dd}"
            : $"schedule:{scheduleEnd!.Value.UtcTicks}";
        return new TimeRestriction(remaining, key, activeRemaining, scheduleEnd);
    }

    private static TimeAllowanceStatus BuildAllowanceStatus(
        RuleDecision decision,
        int activeSeconds,
        int? dailyLimitSeconds,
        TimeBonus? bonus,
        WeeklySchedule schedule,
        DateTimeOffset utcNow,
        DateOnly localDate,
        string timeZoneId)
    {
        var bonusSeconds = TimeBonus.SecondsOn(bonus, localDate);
        var effectiveLimit = RuleEvaluator.EffectiveDailyLimitSeconds(dailyLimitSeconds, schedule, bonus, localDate);
        var isWithinSchedule = RuleEvaluator.IsWithinSchedule(schedule, utcNow, timeZoneId);
        var scheduleEnd = isWithinSchedule
            ? RuleEvaluator.FindCurrentAllowanceEndUtc(schedule, utcNow, timeZoneId)
            : null;
        var overview = RuleEvaluator.GetDayScheduleOverview(schedule, utcNow, timeZoneId);
        return new TimeAllowanceStatus(
            decision.IsAllowed,
            decision.Reason,
            decision.Message,
            activeSeconds,
            effectiveLimit,
            effectiveLimit is int limit ? Math.Max(0, limit - activeSeconds) : null,
            schedule.IsConfigured,
            isWithinSchedule,
            isWithinSchedule
                ? RuleEvaluator.FindCurrentAllowanceStartUtc(schedule, utcNow, timeZoneId)
                : null,
            scheduleEnd,
            !isWithinSchedule
                ? RuleEvaluator.FindNextAllowanceStartUtc(schedule, utcNow, timeZoneId)
                : null,
            bonusSeconds,
            overview.TodayWindows,
            overview.NowMinuteOfDay,
            overview.SpecialPeriodName);
    }

    /// <summary>
    /// The child asking for more time, arriving from the tray agent over the pipe. The scope is
    /// resolved and its remaining seconds measured here - the one place that knows both the
    /// buffered usage and the limit actually in force - and the request itself is only recorded.
    /// Nothing on this path can grant anything: the extra minutes come back from the parent,
    /// inside the rules, like every other change.
    /// </summary>
    public async Task<TimeExtensionSubmissionResult> RequestTimeExtensionAsync(
        TimeExtensionSubmission submission,
        CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var rules = _rules;
            var text = Text;
            var localDate = RuleEvaluator.GetLocalDate(clock.GetUtcNow(), rules.TimeZoneId);

            var utcNow = clock.GetUtcNow();
            if (submission.ApplicationIdentityKey is not { Length: > 0 } identityKey)
            {
                var usage = await ReadUsageAsync(localDate, null, cancellationToken);
                var limit = RuleEvaluator.EffectiveDailyLimitSeconds(rules.DailyLimitSeconds, rules.Schedule, rules.Bonus, localDate);
                // A scope that is shut right now has no seconds left to measure, and that is the
                // one moment the question is worth asking, so it is passed as its own fact rather
                // than inferred from a remaining count of zero.
                var isBlocked = !RuleEvaluator.EvaluateDevice(rules, utcNow, usage).IsAllowed;
                return await extensions.SubmitAsync(localDate, null, text.PcScopeName, submission.Minutes,
                    RemainingOrNull(limit, usage),
                    isBlocked,
                    RuleEvaluator.GetAllowancePeriodKey(rules.Schedule, utcNow, rules.TimeZoneId),
                    text, cancellationToken);
            }

            if (rules.Applications.FirstOrDefault(item => item.IdentityKey == identityKey) is not { } appRule)
                return new TimeExtensionSubmissionResult(false, text.ExtraTimeNotPossible);
            var appUsage = await ReadUsageAsync(localDate, identityKey, cancellationToken);
            var appLimit = RuleEvaluator.EffectiveDailyLimitSeconds(appRule.DailyLimitSeconds, appRule.Schedule, appRule.Bonus, localDate);
            var isAppBlocked = !RuleEvaluator
                .EvaluateApplication(appRule, utcNow, rules.TimeZoneId, appUsage, rules.Language).IsAllowed;
            return await extensions.SubmitAsync(localDate, identityKey, appRule.DisplayName, submission.Minutes,
                RemainingOrNull(appLimit, appUsage),
                isAppBlocked,
                RuleEvaluator.GetAllowancePeriodKey(appRule.Schedule, utcNow, rules.TimeZoneId),
                text, cancellationToken);
        }
        finally { _gate.Release(); }
    }

    /// <summary>Announces one answer the parent gave. Ordinary priority - nothing is closing.</summary>
    public void NotifyTimeExtensionDecision(LocalTimeExtension request)
    {
        var text = Text;
        Enqueue(request.Status == TimeExtensionStatus.Approved
            ? new UserNotification(
                text.ExtraTimeApprovedTitle,
                text.ExtraTimeApprovedMessage(ScopeName(text, request), request.GrantedMinutes))
            : new UserNotification(
                text.ExtraTimeDeniedTitle,
                text.ExtraTimeDeniedMessage(ScopeName(text, request))));
    }

    /// <summary>
    /// The PC is named in the language the child reads now. A grant the parent gave from the panel
    /// arrives with the server's English label, and a request asked before a language switch
    /// carries the old one.
    /// </summary>
    private static string ScopeName(AgentStrings text, LocalTimeExtension request) =>
        request.ApplicationIdentityKey is null ? text.PcScopeName : request.DisplayName;

    private static int? RemainingOrNull(int? limitSeconds, int activeSeconds) =>
        limitSeconds is int limit ? Math.Max(0, limit - activeSeconds) : null;

    /// <summary>
    /// The offer for one scope, or nothing when asking would be meaningless: an allowance with
    /// plenty of time still left, or none at all and nothing blocking it either.
    ///
    /// Anything that is actually shut - a spent daily limit, a manual block, a closed schedule
    /// window - can be asked about, because a grant now lifts all three: the minutes raise the
    /// limit, and a grant given while the scope was blocked outright runs from the moment the
    /// parent said yes. That a limit has already been reached is exactly the moment the sign-out
    /// card is on screen and the child has something to ask about. Caller holds the gate.
    /// </summary>
    private async Task<TimeExtensionOffer?> BuildOfferAsync(
        DateOnly localDate,
        string? identityKey,
        string displayName,
        int? limitSeconds,
        int activeSeconds,
        RuleDecision decision,
        WeeklySchedule schedule,
        DateTimeOffset utcNow,
        string timeZoneId,
        CancellationToken cancellationToken)
    {
        var remaining = RemainingOrNull(limitSeconds, activeSeconds);
        if (decision.IsAllowed
            && (remaining is not int left || left > TimeExtensionPolicy.RequestThresholdSeconds))
            return null;
        var periodKey = RuleEvaluator.GetAllowancePeriodKey(schedule, utcNow, timeZoneId);
        var (state, minutes) = await extensions.GetStateAsync(localDate, identityKey, periodKey, cancellationToken);
        return new TimeExtensionOffer(identityKey, displayName, state, minutes, remaining ?? 0);
    }

    private sealed record TimeRestriction(
        int RemainingSeconds,
        string Key,
        int? ActiveSecondsRemaining,
        DateTimeOffset? ScheduleEndUtc);
}
