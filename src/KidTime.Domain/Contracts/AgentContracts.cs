using KidTime.Domain.Applications;
using KidTime.Domain.Localization;
using KidTime.Domain.Rules;

namespace KidTime.Domain.Contracts;

public sealed record DeviceEnrollmentRequest(
    string EnrollmentToken,
    string DeviceName,
    string WindowsVersion,
    string TimeZoneId,
    WindowsUserAccount? ControlledWindowsUser = null);

public sealed record DeviceEnrollmentResponse(
    Guid DeviceId,
    string DeviceToken,
    DeviceRuleSnapshot Rules);

public sealed record DeviceHeartbeatRequest(
    string? LoggedInUser,
    string? ForegroundApplication,
    string? ForegroundIdentityKey,
    int TodayActiveSeconds,
    DateTimeOffset ClientUtcNow,
    long RuleRevision,
    IReadOnlyList<WindowsUserAccount>? WindowsUsers = null,
    string? AgentVersion = null,
    string? AgentUpdateStatus = null,
    string? AgentUpdateError = null,
    DateTimeOffset? AgentUpdateCheckedAtUtc = null);

public sealed record AgentUpdateManifest(
    string Version,
    string Sha256,
    long SizeBytes);

public sealed record WindowsUserAccount(
    string Sid,
    string AccountName,
    string DisplayName,
    bool IsEnabled,
    bool IsAdministrator);

public sealed record UsageDelta(
    DateOnly LocalDate,
    string? ApplicationIdentityKey,
    int ActiveSeconds);

public sealed record UsageBatchRequest(
    Guid BatchId,
    DateTimeOffset CreatedAtUtc,
    IReadOnlyList<UsageDelta> Deltas);

public sealed record DiscoveredApplicationRequest(
    string IdentityKey,
    ApplicationDescriptor Descriptor,
    DateTimeOffset FirstSeenUtc,
    DateTimeOffset LastSeenUtc);

/// <summary>
/// One synchronization's worth of everything the PC needs. <paramref name="DnsFiltering"/> rides
/// here beside the rules rather than inside them because it is not a rule: KidTime enforces none
/// of it, the parent changes it in the DNS server's own console, and a revision bump would be
/// claiming otherwise. It refreshes on each sync like the clock does.
/// </summary>
public sealed record AgentSyncResponse(
    DeviceRuleSnapshot Rules,
    IReadOnlyList<AgentCommand> Commands,
    DateTimeOffset ServerUtcNow,
    IReadOnlyList<TimeExtensionDecision>? TimeExtensions = null,
    DnsFilteringSnapshot? DnsFiltering = null);

/// <summary>
/// One child's request for more time, on its way to the parent. The agent mints the id, so an
/// upload retried after an uncertain response lands on the same row instead of asking twice.
/// <paramref name="ApplicationIdentityKey"/> is null when the request is for the PC's own screen
/// time rather than for one application that is running out.
/// </summary>
public sealed record TimeExtensionRequest(
    Guid RequestId,
    DateTimeOffset RequestedAtUtc,
    DateOnly LocalDate,
    int RequestedMinutes,
    string? ApplicationIdentityKey,
    string DisplayName);

public sealed record TimeExtensionBatch(IReadOnlyList<TimeExtensionRequest> Requests);

public enum TimeExtensionStatus
{
    Pending,
    Approved,
    Denied
}

/// <summary>
/// What the parent decided, on its way back. The granted minutes are already in the rule
/// snapshot by the time this arrives; this exists so the child can be told, once, what happened.
///
/// <paramref name="FromParent"/> marks time the parent gave from the panel without being asked.
/// The PC has no request of its own to match it to, so that one also says which scope and which
/// device-local date it was for, and the agent records it as an answered request to announce.
/// </summary>
public sealed record TimeExtensionDecision(
    Guid RequestId,
    TimeExtensionStatus Status,
    int GrantedMinutes,
    string DisplayName,
    DateTimeOffset? DecidedAtUtc,
    bool FromParent = false,
    string? ApplicationIdentityKey = null,
    DateOnly? LocalDate = null);

public sealed record AgentCommand(Guid Id, string Type, DateTimeOffset CreatedAtUtc);

public sealed record SessionUsageSample(
    long Sequence,
    long MonotonicElapsedMilliseconds,
    bool IsIdle,
    int IdleSeconds,
    int ProcessId,
    string? WindowTitle,
    ApplicationDescriptor? ForegroundApplication,
    bool StatusRequested = true,
    IReadOnlyList<AudibleApplication>? AudibleApplications = null,
    /// <summary>
    /// Whether the browser in front is showing its own "this did not load" page, which is what a
    /// site refused by the household's DNS filter looks like from inside the child's session.
    /// It is a classification and never an address: <see cref="BrowserPageErrorDetector"/> reads
    /// the window title in the session and only this value crosses, so the service can explain
    /// the filtering rule without either end learning where the child went.
    /// </summary>
    BrowserPageError BrowserPage = BrowserPageError.None);

/// <summary>
/// How a page failed to open, as much as can be known without reading the address. The failures
/// are told apart because they are the shapes a DNS filter's refusal takes, and a filter takes
/// whichever one it was configured for: a name that resolves to nothing, a name that resolves to
/// an address nothing answers on, and a name pointed at a block page that cannot present a
/// certificate for the site the child asked for.
/// </summary>
public enum BrowserPageError
{
    None,
    NameNotResolved,
    ConnectionFailed,

    /// <summary>
    /// The browser refused the connection on security grounds. A DNS server set to answer blocked
    /// names with an address of its own lands here rather than on
    /// <see cref="ConnectionFailed"/> - something does answer, and what it serves is not the site
    /// whose name was asked for. It is the one failure the child is shown a warning about, so the
    /// explanation for it says not to click past that warning.
    /// </summary>
    SecureConnectionFailed
}

/// <summary>
/// An application holding an active Windows audio session, whether or not it is in front. A
/// child in a Discord call while playing a game is using Discord the whole time, and the
/// foreground window alone would never see it. <paramref name="IsCapturing"/> means the
/// application holds the microphone open - which is what a call is, so it counts even while
/// nobody touches the keyboard. Only the fact of the session crosses the pipe: no audio is ever
/// read, which is the same thing Windows' own microphone-in-use indicator shows.
/// </summary>
public sealed record AudibleApplication(ApplicationDescriptor Application, bool IsCapturing);

/// <summary>
/// One agent-side fault worth showing the parent. Reports are diagnostics only: they never
/// carry credentials, window titles, or any other content outside the documented privacy scope.
/// </summary>
public sealed record DiagnosticReport(
    Guid ReportId,
    DateTimeOffset OccurredAtUtc,
    string Component,
    string Severity,
    string Message,
    string? ExceptionType = null,
    string? Detail = null,
    string? AgentVersion = null);

public sealed record DiagnosticReportBatch(IReadOnlyList<DiagnosticReport> Reports);

public static class DiagnosticComponents
{
    public const string ControlService = "ControlService";
    public const string SessionAgent = "SessionAgent";
}

/// <summary>
/// What a SessionAgent exit code tells the service that supervises it.
/// </summary>
public static class SessionAgentExitCodes
{
    /// <summary>
    /// Windows ended the session - the child signed out, restarted, or shut down. The session
    /// keeps existing for several seconds while it is torn down and kills anything started in it,
    /// so the service must not relaunch into it and read those deaths as a crash loop.
    /// </summary>
    public const int SessionEnded = 0x4B540001;
}

/// <summary>
/// What the service may put on the SessionAgent's command line, and what the agent reads back.
///
/// It lives here because both halves have to agree on it and neither project references the
/// other: the service writes the child's shortcuts and the agent decides what a shortcut launch
/// means. Getting it wrong is silent and expensive - an agent that does not recognize the
/// argument starts as a second copy, takes the single-instance mutex, is refused by the pipe
/// because it is not the process the supervisor launched, and leaves the child with no working
/// tray agent at all.
/// </summary>
public static class SessionAgentArguments
{
    /// <summary>
    /// Asks the agent that already owns the session to open its screen-time window, then exit.
    /// This is what the Start menu and desktop shortcuts pass.
    /// </summary>
    public const string Show = "--show";

    /// <summary>
    /// Whether this launch is a shortcut asking for the window rather than the service starting
    /// the copy it supervises.
    ///
    /// The reading lives beside the constant because getting it wrong in the permissive direction
    /// is the worst failure this feature can produce: an agent that answered true to the service's
    /// own argument-less launch would signal and exit every two seconds for ever, and the child
    /// would be left with no tray icon, no window and no notifications while enforcement carried
    /// on without them. No arguments therefore means the supervised agent, always.
    /// </summary>
    public static bool IsShowRequest(IReadOnlyList<string>? arguments) =>
        arguments is not null
        && arguments.Any(argument => string.Equals(argument, Show, StringComparison.OrdinalIgnoreCase));
}

public static class DiagnosticSeverities
{
    public const string Warning = "Warning";
    public const string Error = "Error";
    public const string Fatal = "Fatal";
}

public sealed record ParentRemovalRequest(string Email, string Password);

/// <summary>The outcome of a removal request; <paramref name="Message"/> is already localized.</summary>
public sealed record DeviceRemovalResult(bool Accepted, string Message);

/// <summary>
/// The child asking for more time, as it crosses the named pipe. It carries an amount and a
/// scope and nothing else: the unelevated agent cannot grant time, only ask for it, and the
/// LocalSystem service checks the amount, the scope, and how little is actually left before it
/// records anything. Widening this into something that could change a rule would hand the
/// controlled account the thing the whole boundary exists to keep from it.
/// </summary>
public sealed record TimeExtensionSubmission(int Minutes, string? ApplicationIdentityKey);

/// <summary>The answer to one submission; <paramref name="Message"/> is already localized.</summary>
public sealed record TimeExtensionSubmissionResult(bool Accepted, string Message);

public sealed record SessionAgentRequest(
    SessionUsageSample? UsageSample = null,
    ParentRemovalRequest? RemovalRequest = null,
    IReadOnlyList<DiagnosticReport>? Diagnostics = null,
    TimeExtensionSubmission? TimeExtension = null);

public sealed record SessionAgentResponse(
    EnforcementState? Enforcement = null,
    DeviceRemovalResult? Removal = null,
    TimeExtensionSubmissionResult? TimeExtension = null);

/// <summary>
/// A message for the controlled user. <paramref name="IsUrgent"/> selects the Windows "urgent"
/// toast scenario, which stays on screen and breaks through Focus Assist. It carries the final
/// warning before Windows signs the session out or closes an application, and the running-out
/// reminders - a child deep in a game does not see an ordinary toast fade, and a limit warning
/// nobody read is the same as no warning. Rule changes, availability, and completed updates stay
/// ordinary toasts.
///
/// <paramref name="CountdownSeconds"/> is whatever is left when the message is handed to the
/// agent, not when the service decided to send it, so the seconds on the child's card are the
/// seconds the service will actually act on.
/// </summary>
public sealed record UserNotification(
    string Title,
    string Message,
    int? CountdownSeconds = null,
    string? PersistentNotificationKey = null,
    bool DismissPersistentNotification = false,
    bool IsUrgent = false);

/// <summary>Why the agent is or is not talking to the server, as a code the UI renders itself.</summary>
public enum ServerConnectionState
{
    Connecting,
    NotEnrolled,
    Connected,
    Offline
}

/// <summary>
/// Connection state for the child's window. <paramref name="State"/> is a code rather than a
/// sentence so the unelevated agent can phrase it in the configured language;
/// <paramref name="LastSynchronizationError"/> stays raw because it is a technical detail.
/// </summary>
public sealed record ServerConnectionStatus(
    bool IsConnected,
    ServerConnectionState State,
    DateTimeOffset? LastSuccessfulContactUtc,
    DateTimeOffset? LastSuccessfulSynchronizationUtc,
    string? LastSynchronizationError);

/// <summary>
/// Whether the child may ask for more time right now, and how the last ask went. One offer is
/// produced for the PC and one for the application in the foreground, and only while that
/// allowance is nearly spent - which is exactly when the buttons are worth drawing.
/// </summary>
public enum TimeExtensionOfferState
{
    /// <summary>Nothing is running out; the child is not offered anything.</summary>
    Unavailable,

    /// <summary>Running out, nothing asked yet.</summary>
    Available,

    /// <summary>Asked, waiting on the parent.</summary>
    Pending,

    /// <summary>The parent granted it; the extra time is already in the limit.</summary>
    Granted,

    /// <summary>The parent said no. The child may ask again, up to the daily cap.</summary>
    Denied
}

public sealed record TimeExtensionOffer(
    string? ApplicationIdentityKey,
    string DisplayName,
    TimeExtensionOfferState State,
    int Minutes,
    int RemainingSeconds);

public sealed record TimeAllowanceStatus(
    bool IsAllowed,
    BlockReason Reason,
    string Message,
    int TodayActiveSeconds,
    int? DailyLimitSeconds,
    int? DailyRemainingSeconds,
    bool HasWeeklySchedule,
    bool IsWithinSchedule,
    DateTimeOffset? ScheduleAvailableSinceUtc,
    DateTimeOffset? ScheduleAvailableUntilUtc,
    DateTimeOffset? ScheduleAvailableAgainUtc,
    /// <summary>
    /// Extra time granted today, already counted inside <see cref="DailyLimitSeconds"/>. It is
    /// reported separately only so the child's window can say where the difference came from.
    /// </summary>
    int BonusSeconds = 0,
    /// <summary>
    /// Today's allowed windows as "HH:mm–HH:mm" in the PC's own wall clock, for the 24-hour strip.
    /// Null from an older service.
    /// </summary>
    IReadOnlyList<string>? TodayWindows = null,
    /// <summary>The minute of the PC's local day at the moment this status was built.</summary>
    int? NowMinuteOfDay = null,
    /// <summary>The name of the special period in force today, if any.</summary>
    string? ActiveSpecialPeriodName = null);

public sealed record ApplicationTimeStatus(
    string IdentityKey,
    string DisplayName,
    bool IsManuallyBlocked,
    TimeAllowanceStatus Allowance,
    /// <summary>
    /// Whether this application can be asked about right now. Present only while its own
    /// allowance is nearly spent, so the Apps tab draws a button beside the one running out
    /// rather than beside every application the parent has ever limited.
    /// </summary>
    TimeExtensionOffer? Extension = null);

public sealed record SessionStatusSnapshot(
    DateTimeOffset GeneratedAtUtc,
    string? ControlledUserName,
    long RuleRevision,
    ServerConnectionStatus Server,
    TimeAllowanceStatus ScreenTime,
    IReadOnlyList<ApplicationTimeStatus> Applications,
    /// <summary>
    /// What the household's DNS filter is doing, for the Internet tab to draw. It is the last
    /// answer the server gave, kept across restarts and shown with its age when the PC is
    /// offline, and it is never consulted by anything that decides an allow or a block.
    /// </summary>
    DnsFilteringSnapshot? DnsFiltering = null);

/// <summary>
/// The answer to one foreground sample. <paramref name="Language"/> rides on every exchange, not
/// only on the ones carrying a full status snapshot, so the tray agent knows which language to
/// paint its own chrome in from the very first reply.
///
/// <paramref name="Notifications"/> is everything the service has waiting, not one message per
/// exchange. Handing them out one at a time put every message behind a two-second sample, which
/// a final warning cannot afford: its countdown was drawn from the moment it arrived while the
/// service was already counting down from the moment it was queued.
///
/// <paramref name="ShowWindow"/> is the one thing here the agent acts on rather than displays,
/// and it is deliberately the smallest thing it could be: a single bit meaning "open the
/// screen-time window", spent by the service as it is sent. It says nothing about why and carries
/// no payload, so it widens what the service can ask of the unelevated agent by exactly the
/// vocabulary a tray click already has - see <c>AgentActivation</c>, which makes the same point
/// about the shortcut signalling in the other direction.
/// </summary>
public sealed record EnforcementState(
    bool IsPcBlocked,
    RuleDecision PcDecision,
    RuleDecision? ForegroundApplicationDecision,
    int TodayActiveSeconds,
    int? DailyLimitSeconds,
    int RemainingSeconds,
    IReadOnlyList<UserNotification> Notifications,
    SessionStatusSnapshot? Status = null,
    AgentLanguage Language = AgentLanguage.English,
    IReadOnlyList<TimeExtensionOffer>? ExtensionOffers = null,
    bool ShowWindow = false);
