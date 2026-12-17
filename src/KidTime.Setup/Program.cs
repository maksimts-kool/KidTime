using Avalonia;
using Avalonia.Controls;
using Avalonia.Fonts.Inter;

namespace KidTime.Setup;

internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        // Setup runs on the parent's screen before any device exists, so it has no way to send a
        // fault to the server. It says what went wrong and where the detail was written instead
        // of leaving Windows to show an unexplained "unknown software exception".
        AppDomain.CurrentDomain.UnhandledException += (_, e) => App.Report(e.ExceptionObject as Exception);
        return BuildAvaloniaApp().StartWithClassicDesktopLifetime(args, ShutdownMode.OnMainWindowClose);
    }

    public static AppBuilder BuildAvaloniaApp() =>
        AppBuilder.Configure<App>()
            .UsePlatformDetect()
            .WithInterFont()
            .LogToTrace();
}
