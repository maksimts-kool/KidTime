using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Markup.Xaml;
using Avalonia.Threading;
using KidTime.Domain.Contracts;
using Microsoft.Win32;

namespace KidTime.SessionAgent;

public partial class App : Application
{
    private const int FatalStartupExitCode = 1;

    private IClassicDesktopStyleApplicationLifetime? _lifetime;
    private AgentApplicationHost? _host;
    private int _sessionEnding;

    public override void Initialize() => AvaloniaXamlLoader.Load(this);

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is not IClassicDesktopStyleApplicationLifetime lifetime)
        {
            base.OnFrameworkInitializationCompleted();
            return;
        }

        _lifetime = lifetime;
        // No window owns the agent's life: the tray icon does, and only the service or Windows
        // ending the session ends it.
        lifetime.ShutdownMode = ShutdownMode.OnExplicitShutdown;
        lifetime.Exit += OnExit;

        // A failed window, timer, or notification must not take the agent down: while it is gone
        // the child gets no warnings and no usage is sampled. The fault is reported and the
        // dispatcher keeps running.
        Dispatcher.UIThread.UnhandledException += OnDispatcherUnhandledException;
        SystemEvents.SessionEnding += OnSessionEnding;
        SystemEvents.SessionEnded += OnSessionEnded;

        try
        {
            SessionLogger.Information($"SessionAgent {SessionLogger.Version} started.");
            _host = new AgentApplicationHost(this);
        }
        catch (Exception exception)
        {
            SessionLogger.ReportFault(
                DiagnosticSeverities.Fatal,
                "The KidTime tray agent could not start.",
                exception);
            FlushFaultsBeforeExit();
            lifetime.Shutdown(FatalStartupExitCode);
        }

        base.OnFrameworkInitializationCompleted();
    }

    /// <summary>
    /// Hands the spooled faults to the service before this process gives up.
    ///
    /// Ordinarily a fault rides the next foreground sample, but a startup failure never reaches
    /// the sampling loop: the service relaunches the agent every two seconds, each copy writes
    /// the same fault and dies before it can deliver anything, and the parent's error log stays
    /// empty while the child has no UI at all. This is the one path that closes that - a single
    /// best-effort exchange, bounded, on the way out.
    /// </summary>
    private static void FlushFaultsBeforeExit()
    {
        var reports = SessionLogger.TakePendingReports();
        if (reports.Count == 0) return;
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            new PipeClient().SendDiagnosticsAsync(reports, timeout.Token).GetAwaiter().GetResult();
            SessionLogger.Information($"Delivered {reports.Count} startup fault(s) to the service.");
        }
        catch (Exception exception)
        {
            // The spool keeps them, so a later instance that does start delivers them instead.
            SessionLogger.Requeue(reports);
            SessionLogger.Information("Startup faults could not be delivered to the service.", exception);
        }
    }

    private void OnExit(object? sender, ControlledApplicationLifetimeExitEventArgs e)
    {
        SystemEvents.SessionEnding -= OnSessionEnding;
        SystemEvents.SessionEnded -= OnSessionEnded;
        Dispatcher.UIThread.UnhandledException -= OnDispatcherUnhandledException;
        _host?.Dispose();
        _host = null;
        // Tells the supervising service this exit was the session ending, not a crash.
        if (Volatile.Read(ref _sessionEnding) != 0) e.ApplicationExitCode = SessionAgentExitCodes.SessionEnded;
    }

    private static void OnDispatcherUnhandledException(object? sender, DispatcherUnhandledExceptionEventArgs e)
    {
        SessionLogger.ReportFault(
            DiagnosticSeverities.Error,
            "The KidTime tray agent recovered from an unexpected error.",
            e.Exception);
        e.Handled = true;
    }

    // Both are raised on the system-events thread, so the shutdown itself is handed to the UI
    // thread. Windows only waits briefly for a session's applications, so the exit code is also
    // staged on the process now rather than only once the shutdown has run.
    private void OnSessionEnding(object? sender, SessionEndingEventArgs e) => NoteSessionEnding();

    private void OnSessionEnded(object? sender, SessionEndedEventArgs e) => NoteSessionEnding();

    private void NoteSessionEnding()
    {
        Interlocked.Exchange(ref _sessionEnding, 1);
        Environment.ExitCode = SessionAgentExitCodes.SessionEnded;
        Dispatcher.UIThread.Post(() => _lifetime?.Shutdown(SessionAgentExitCodes.SessionEnded));
    }
}
