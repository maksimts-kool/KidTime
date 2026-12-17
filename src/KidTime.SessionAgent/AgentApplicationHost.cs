using System.Diagnostics;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Platform;
using Avalonia.Threading;
using KidTime.Domain.Applications;
using KidTime.Domain.Contracts;
using KidTime.Domain.Localization;

namespace KidTime.SessionAgent;

internal sealed class AgentApplicationHost : IDisposable
{
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(2) };
    private readonly Stopwatch _stopwatch = Stopwatch.StartNew();
    private readonly PipeClient _client = new();
    private readonly NativeMenuItem _serverMenuItem = new() { IsEnabled = false };
    private readonly NativeMenuItem _syncMenuItem = new() { IsEnabled = false };
    private readonly NativeMenuItem _profileMenuItem = new() { IsEnabled = false };
    private readonly NativeMenuItem _openMenuItem;
    private readonly TrayIcon _trayIcon;
    private readonly StatusWindow _statusWindow;
    private readonly CountdownCard _countdownCard;

    // What the service offered on the last reply. The card and the toast button both need to know
    // whether asking is possible before they draw anything, and this is the only source of truth
    // for that - the agent never works it out for itself.
    private IReadOnlyList<TimeExtensionOffer> _extensionOffers = [];

    /// <summary>
    /// Waited on for as long as the agent runs, so the shortcuts on the child's Start menu and
    /// desktop open the same window the tray icon does. See <see cref="AgentActivation"/> for why
    /// a shortcut signals this rather than starting a second agent.
    /// </summary>
    private readonly EventWaitHandle _showRequested;

    private readonly RegisteredWaitHandle _showRegistration;
    private long _sequence;
    private bool _busy;
    private bool _disposed;

    public AgentApplicationHost(Application application)
    {
        _countdownCard = new CountdownCard(OpenExtraTimeRequest);
        // Created but not shown: the window only gets a handle when somebody opens it, which
        // costs nothing while the child is just playing.
        _statusWindow = new StatusWindow(RemoveKidTimeAsync, RequestExtraTimeAsync);

        _openMenuItem = new NativeMenuItem(AgentUi.Text.TrayOpen);
        _openMenuItem.Click += (_, _) => OpenStatusWindow();
        var trayMenu = new NativeMenu
        {
            _serverMenuItem,
            _syncMenuItem,
            _profileMenuItem,
            new NativeMenuItemSeparator(),
            _openMenuItem
        };

        using (var icon = AssetLoader.Open(new Uri("avares://KidTime.SessionAgent/KidTime.ico")))
        {
            _trayIcon = new TrayIcon
            {
                Icon = new WindowIcon(icon),
                Menu = trayMenu,
                ToolTipText = AgentUi.Text.TrayTooltipConnecting,
                IsVisible = true
            };
        }

        // Windows rebuilds the icon itself when Explorer restarts, so registering it once is
        // enough; a left click opens the window and the menu is on the right button.
        _trayIcon.Clicked += OnTrayClicked;
        TrayIcon.SetIcons(application, [_trayIcon]);
        SessionLogger.Information("Tray icon registered.");

        // The shortcuts reach the window through here. A thread-pool wait rather than a thread of
        // its own: this is idle for hours at a time on the household's weakest PC.
        _showRequested = AgentActivation.CreateListener();
        _showRegistration = ThreadPool.RegisterWaitForSingleObject(
            _showRequested,
            (_, _) => OnShowRequested(),
            state: null,
            Timeout.Infinite,
            executeOnlyOnce: false);

        NativeWindowsNotification.ExtraTimeRequested += OnToastExtraTimeRequested;
        UpdateTrayStatus(null);
        _timer.Tick += TimerTick;
        _timer.Start();
        _ = SendSampleAsync();
    }

    private async void TimerTick(object? sender, EventArgs e) => await SendSampleAsync();

    private void OnTrayClicked(object? sender, EventArgs e) => OpenStatusWindow();

    private async Task SendSampleAsync()
    {
        if (_busy || _disposed) return;
        _busy = true;
        var reports = SessionLogger.TakePendingReports();
        var delivered = false;
        try
        {
            var foreground = ForegroundDetector.GetForeground();
            var idleSeconds = ForegroundDetector.GetIdleSeconds();
            var sequence = Interlocked.Increment(ref _sequence);
            var sample = new SessionUsageSample(
                sequence,
                _stopwatch.ElapsedMilliseconds,
                idleSeconds >= 300,
                idleSeconds,
                foreground.ProcessId,
                foreground.WindowTitle,
                foreground.Application,
                ShouldRequestStatus(sequence),
                AudioSessionDetector.GetAudibleApplications(),
                // Read here and never sent: the title stays in this session and only the
                // classification crosses, so the service can explain the household's web
                // filtering without either end learning which site the child asked for.
                BrowserPageErrorDetector.Detect(foreground.Application, foreground.WindowTitle));
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(4));
            var state = await _client.ExchangeAsync(sample, reports, timeout.Token);
            delivered = true;
            if (state is not null) ApplyState(state);
        }
        catch (Exception exception) when (exception is IOException or TimeoutException or OperationCanceledException)
        {
            SessionLogger.Information("ControlService IPC unavailable; it will be retried.", exception);
        }
        catch (Exception exception)
        {
            // Anything else is a defect. Sampling continues on the next tick and the parent
            // sees the fault in the panel instead of the child seeing a crash.
            SessionLogger.ReportFault(
                DiagnosticSeverities.Error,
                "A KidTime usage sample could not be processed.",
                exception);
        }
        finally
        {
            if (!delivered && reports.Count > 0) SessionLogger.Requeue(reports);
            _busy = false;
        }
    }

    /// <summary>
    /// The full snapshot costs the service a rule evaluation per controlled application. The
    /// window needs it live; the tray tooltip is happy with a refresh every thirty seconds.
    /// </summary>
    private bool ShouldRequestStatus(long sequence) =>
        _statusWindow.IsVisible || sequence <= 1 || sequence % 15 == 0;

    private async Task<DeviceRemovalResult> RemoveKidTimeAsync(
        ParentRemovalRequest request,
        CancellationToken cancellationToken)
    {
        _timer.Stop();
        while (_busy)
            await Task.Delay(100, CancellationToken.None);
        _busy = true;
        var accepted = false;
        try
        {
            var result = await _client.RequestRemovalAsync(request, cancellationToken);
            accepted = result.Accepted;
            if (result.Accepted)
            {
                NativeWindowsNotification.Unregister();
            }
            return result;
        }
        catch (Exception exception) when (exception is IOException or TimeoutException or OperationCanceledException)
        {
            SessionLogger.Information("Parent-authorized removal IPC failed.", exception);
            return new DeviceRemovalResult(false, AgentUi.Text.RemovalServiceSilent);
        }
        finally
        {
            _busy = false;
            if (!accepted && !_disposed) _timer.Start();
        }
    }

    private void ApplyState(EnforcementState state)
    {
        if (AgentUi.TrySetLanguage(state.Language)) ApplyLanguage();

        // Read before the notifications below, so a final warning drawn on this same reply
        // already knows whether it may offer to ask for more time.
        _extensionOffers = state.ExtensionOffers ?? [];
        _statusWindow.UpdateExtraTime(_extensionOffers);

        if (state.Status is { } status)
        {
            UpdateTrayStatus(status);
            _statusWindow.UpdateStatus(status);
        }

        // Everything the service had waiting arrives together, so a final warning is never held
        // behind an earlier reminder while its deadline runs down.
        foreach (var notification in state.Notifications) Deliver(notification);

        // The child has just signed in and the parent asked for the window to be there. The
        // service spends this bit as it sends it, so a relaunched agent is not greeted again.
        // Last, so the window is painted from the status this same reply carried.
        if (state.ShowWindow) OpenStatusWindow();
    }

    private void Deliver(UserNotification notification)
    {
        if (notification.DismissPersistentNotification && notification.PersistentNotificationKey is { } dismissKey)
        {
            NativeWindowsNotification.DismissFinalWarning(dismissKey);
            _countdownCard.Dismiss(dismissKey);
        }
        else if (notification.CountdownSeconds is int countdownSeconds
                 && notification.PersistentNotificationKey is { } warningKey)
        {
            // The card is the final warning, because it shows the one thing a toast cannot - the
            // seconds actually draining away - and two warnings for one deadline only compete for
            // the same corner. The toast remains the fallback: the card is best-effort by design,
            // so a child must never be left with no warning because it failed to draw.
            var canAsk = CanAskForExtraTime();
            var shown = _countdownCard.Show(
                warningKey,
                notification.Title,
                notification.Message,
                countdownSeconds,
                canAsk);
            if (!shown)
                NativeWindowsNotification.ShowFinalWarning(
                    warningKey,
                    notification.Title,
                    notification.Message,
                    countdownSeconds,
                    canAsk ? AgentUi.Text.ExtraTimeAskButton : null);
        }
        else if (notification.IsUrgent && notification.PersistentNotificationKey is { } reminderKey)
        {
            // A running-out reminder: urgent, so it survives a full-screen game, but keyed so the
            // next one takes its place rather than adding a banner beside it. This is the one a
            // child absorbed in a game actually sees, so it carries the way to ask for more time.
            NativeWindowsNotification.ShowUrgentReminder(
                reminderKey,
                notification.Title,
                notification.Message,
                CanAskForExtraTime() ? AgentUi.Text.ExtraTimeAskButton : null);
        }
        else
        {
            NativeWindowsNotification.Show(notification.Title, notification.Message, notification.IsUrgent);
        }
    }

    /// <summary>
    /// Whether the service is currently offering extra time for anything, and the child is not
    /// already waiting on an answer. Only then is the button worth drawing: one that replied
    /// "you cannot ask for that" would be worse than no button at all.
    /// </summary>
    private bool CanAskForExtraTime() =>
        _extensionOffers.Any(offer => offer.State != TimeExtensionOfferState.Pending);

    /// <summary>
    /// Opens the request for whatever is actually running out - the application in the foreground
    /// when there is one, the PC otherwise. Nothing here asks for anything by itself; the child
    /// still chooses the amount in the popup that opens.
    /// </summary>
    private void OpenExtraTimeRequest()
    {
        try
        {
            var offer = _extensionOffers.FirstOrDefault(item => item.ApplicationIdentityKey is not null)
                        ?? _extensionOffers.FirstOrDefault();
            _statusWindow.ShowExtraTimeRequest(offer);
        }
        catch (Exception exception)
        {
            SessionLogger.ReportFault(
                DiagnosticSeverities.Error,
                "The KidTime screen-time window could not be opened for an extra-time request.",
                exception);
        }
    }

    /// <summary>
    /// The toast's own button. Windows raises this on a background thread through the
    /// notification COM server, so it has to be marshalled onto the UI thread before any window
    /// is touched.
    /// </summary>
    private void OnToastExtraTimeRequested(object? sender, EventArgs e)
    {
        if (_disposed) return;
        Dispatcher.UIThread.Post(OpenExtraTimeRequest);
    }

    private async Task<TimeExtensionSubmissionResult> RequestExtraTimeAsync(
        TimeExtensionSubmission submission,
        CancellationToken cancellationToken)
    {
        // The sampling exchange and this one share a single-instance pipe, so they must not
        // overlap. A press is rare and the sample is due again in two seconds either way.
        while (_busy) await Task.Delay(50, cancellationToken);
        _busy = true;
        try { return await _client.RequestTimeExtensionAsync(submission, cancellationToken); }
        finally { _busy = false; }
    }

    /// <summary>Repaints the parts of the tray chrome that carry fixed wording.</summary>
    private void ApplyLanguage()
    {
        _openMenuItem.Header = AgentUi.Text.TrayOpen;
        _statusWindow.ApplyLanguage();
        UpdateTrayStatus(null);
    }

    /// <summary>
    /// A shortcut asked for the window. The wait runs on a thread-pool thread, so the work has to
    /// be handed to the dispatcher; and the agent may be shutting down by the time it arrives,
    /// which is why the disposal flag is checked again there rather than only here.
    /// </summary>
    private void OnShowRequested()
    {
        if (_disposed) return;
        Dispatcher.UIThread.Post(() =>
        {
            if (_disposed) return;
            OpenStatusWindow();
        });
    }

    private void OpenStatusWindow()
    {
        _statusWindow.Show();
        if (_statusWindow.WindowState == WindowState.Minimized)
            _statusWindow.WindowState = WindowState.Normal;
        _statusWindow.Activate();
    }

    private void UpdateTrayStatus(SessionStatusSnapshot? status)
    {
        var text = AgentUi.Text;
        if (status is null)
        {
            _serverMenuItem.Header = text.TrayRow(text.TrayServerLabel, text.TrayConnectingToService);
            _syncMenuItem.Header = text.TrayRow(text.TraySyncLabel, text.TrayWaitingForService);
            _profileMenuItem.Header = text.TrayRow(text.TrayProfileLabel, text.TrayLoading);
            _trayIcon.ToolTipText = text.TrayTooltipConnecting;
            return;
        }

        _serverMenuItem.Header = text.TrayRow(text.TrayServerLabel, ConnectionMessage(text, status.Server.State));
        _syncMenuItem.Header = text.TrayRow(
            text.TraySyncLabel,
            status.Server.LastSynchronizationError is { Length: > 0 }
                ? text.TraySyncFailed(text.Relative(status.Server.LastSuccessfulSynchronizationUtc))
                : text.Relative(status.Server.LastSuccessfulSynchronizationUtc));
        _profileMenuItem.Header = text.TrayRow(
            text.TrayProfileLabel,
            status.ControlledUserName ?? text.NotSelected);
        var allowance = status.ScreenTime;
        _trayIcon.ToolTipText = allowance.IsAllowed && allowance.DailyRemainingSeconds is int remaining
            ? text.TrayTooltipRemaining(text.DurationLabel(remaining))
            : allowance.IsAllowed
                ? text.TrayTooltipAvailable
                : text.TrayTooltipUnavailable;
    }

    private static string ConnectionMessage(AgentStrings text, ServerConnectionState state) => state switch
    {
        ServerConnectionState.NotEnrolled => text.DeviceNotEnrolled,
        ServerConnectionState.Connected => text.Connected,
        ServerConnectionState.Offline => text.OfflineCachedRules,
        _ => text.ConnectingToServer
    };

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        try
        {
            _timer.Stop();
            _timer.Tick -= TimerTick;
            NativeWindowsNotification.ExtraTimeRequested -= OnToastExtraTimeRequested;
            _trayIcon.Clicked -= OnTrayClicked;
            _trayIcon.IsVisible = false;
            _trayIcon.Dispose();
            _showRegistration.Unregister(null);
            _showRequested.Dispose();
            _countdownCard.Dispose();
            _statusWindow.CloseForExit();
        }
        catch (Exception exception)
        {
            SessionLogger.Information("The KidTime tray agent did not shut down cleanly.", exception);
        }
    }
}
