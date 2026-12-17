using System.Runtime.InteropServices;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Fonts.Inter;
using KidTime.Domain.Contracts;
using Microsoft.Toolkit.Uwp.Notifications;

namespace KidTime.SessionAgent;

internal static class Program
{
    private const uint FailCriticalErrors = 0x0001;
    private const uint NoGeneralProtectionFaultErrorBox = 0x0002;

    // Held for the life of the process. Local\ scopes the name to the Windows session, so each
    // signed-in user gets one agent.
    private static Mutex? _singleInstance;

    [STAThread]
    public static int Main(string[] args)
    {
        // The control service restarts this process every two seconds, so one unhandled
        // exception used to become an endless stack of Windows error dialogs on the child's
        // screen. Faults are suppressed here, recorded, and shown to the parent in the panel.
        SetErrorMode(FailCriticalErrors | NoGeneralProtectionFaultErrorBox);
        AppDomain.CurrentDomain.UnhandledException += OnUnhandledException;
        TaskScheduler.UnobservedTaskException += OnUnobservedTaskException;

        // Clicking a toast makes Windows launch this executable through its notification COM
        // server. That second process is not the one the service supervises, so it would sit
        // there with a dead tray icon; the toast itself is the whole interaction.
        if (WasStartedByToast()) return 0;

        // The Start menu and desktop shortcuts. They exist so the child can reach the window
        // without hunting for a tray icon, and they must never become the agent themselves - the
        // service supervises exactly one copy and the pipe accepts only that one. So this asks the
        // running agent to open its window and stops, whether or not anybody answered.
        if (AgentActivation.IsShowRequest(args))
        {
            if (!AgentActivation.RequestShow())
                SessionLogger.Information("A shortcut asked for the window, but no agent answered.");
            return 0;
        }

        if (!TryEnterSingleInstance())
        {
            SessionLogger.Information("Another SessionAgent already owns this session; exiting.");
            return 0;
        }

        try
        {
            return BuildAvaloniaApp().StartWithClassicDesktopLifetime(args, ShutdownMode.OnExplicitShutdown);
        }
        finally
        {
            _singleInstance?.Dispose();
            _singleInstance = null;
        }
    }

    /// <summary>
    /// The Avalonia configuration. Public and by this name because the XAML previewer and other
    /// tooling look for it; the agent itself only calls it from <see cref="Main"/>.
    /// </summary>
    public static AppBuilder BuildAvaloniaApp() =>
        AppBuilder.Configure<App>()
            .UsePlatformDetect()
            .WithInterFont()
            .LogToTrace();

    private static bool TryEnterSingleInstance()
    {
        _singleInstance = new Mutex(initiallyOwned: true, @"Local\KidTime.SessionAgent.v1", out var created);
        if (created) return true;
        _singleInstance.Dispose();
        _singleInstance = null;
        return false;
    }

    private static void OnUnhandledException(object sender, UnhandledExceptionEventArgs e) =>
        SessionLogger.ReportFault(
            DiagnosticSeverities.Fatal,
            "The KidTime tray agent stopped because of an unhandled error.",
            e.ExceptionObject as Exception);

    private static void OnUnobservedTaskException(object? sender, UnobservedTaskExceptionEventArgs e)
    {
        SessionLogger.ReportFault(
            DiagnosticSeverities.Error,
            "A KidTime tray agent background task failed.",
            e.Exception);
        e.SetObserved();
    }

    private static bool WasStartedByToast()
    {
        try { return ToastNotificationManagerCompat.WasCurrentProcessToastActivated(); }
        catch (Exception exception) when (exception is InvalidOperationException or COMException or IOException)
        {
            return false;
        }
    }

    [DllImport("kernel32.dll")]
    private static extern uint SetErrorMode(uint mode);
}
