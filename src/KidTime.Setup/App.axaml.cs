using System.Runtime.InteropServices;
using System.Text.Json;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Markup.Xaml;
using Avalonia.Threading;

namespace KidTime.Setup;

public partial class App : Application
{
    private const uint MessageBoxOk = 0x00000000;
    private const uint MessageBoxIconError = 0x00000010;

    private static readonly string LogFile = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "KidTime", "logs", "setup.ndjson");

    private IClassicDesktopStyleApplicationLifetime? _lifetime;

    public override void Initialize() => AvaloniaXamlLoader.Load(this);

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime lifetime)
        {
            _lifetime = lifetime;
            lifetime.ShutdownMode = ShutdownMode.OnMainWindowClose;
            Dispatcher.UIThread.UnhandledException += OnDispatcherUnhandledException;
            lifetime.MainWindow = new SetupWindow();
        }

        base.OnFrameworkInitializationCompleted();
    }

    private void OnDispatcherUnhandledException(object? sender, DispatcherUnhandledExceptionEventArgs e)
    {
        e.Handled = true;
        Report(e.Exception);
        if (_lifetime?.MainWindow is null) _lifetime?.Shutdown(1);
    }

    internal static void Report(Exception? exception)
    {
        var detail = exception?.ToString() ?? "No exception detail was available.";
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(LogFile)!);
            File.AppendAllText(LogFile, JsonSerializer.Serialize(new
            {
                timestampUtc = DateTimeOffset.UtcNow,
                level = "Error",
                message = exception?.Message ?? "KidTime Setup failed.",
                exception = detail
            }) + Environment.NewLine);
        }
        catch (Exception failure) when (failure is IOException or UnauthorizedAccessException)
        {
        }

        // Avalonia has no message box of its own, and a dialog built from Avalonia controls is
        // exactly what may be failing. The operating system's own is always there.
        if (!OperatingSystem.IsWindows()) return;
        MessageBox(
            IntPtr.Zero,
            $"KidTime Setup could not continue.\n\n{exception?.Message}\n\nDetails were written to:\n{LogFile}",
            "KidTime Setup",
            MessageBoxOk | MessageBoxIconError);
    }

    [DllImport("user32.dll", EntryPoint = "MessageBoxW", CharSet = CharSet.Unicode)]
    private static extern int MessageBox(IntPtr window, string text, string caption, uint type);
}
