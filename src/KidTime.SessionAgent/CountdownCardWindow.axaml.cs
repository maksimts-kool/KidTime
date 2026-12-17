using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Interactivity;
using Avalonia.Media;
using KidTime.Ui;

namespace KidTime.SessionAgent;

/// <summary>
/// The live countdown that accompanies - never replaces - the urgent Windows toast. A toast can
/// say "closes in 60 seconds" once; it cannot show the seconds draining, and it is easy to miss
/// while a child is heads-down in a game. This card shows the remaining time until the deadline
/// the service already owns.
///
/// It is deliberately not a blocker. It is small and corner-anchored, it never activates itself,
/// it cannot be resized or moved into the way, and dismissing it changes nothing about
/// enforcement. Nothing here can strand it on screen either: it lives in the supervised
/// SessionAgent process, which the service restarts within two seconds if it ever dies.
/// </summary>
public partial class CountdownCardWindow : Window
{
    private const int GwlExStyle = -20;
    private const long WsExNoActivate = 0x08000000L;
    private const long WsExToolWindow = 0x00000080L;
    private const uint SwpNoSize = 0x0001;
    private const uint SwpNoMove = 0x0002;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpFrameChanged = 0x0020;

    /// <summary>Below this the card turns from amber to rose: the deadline is close.</summary>
    private const int UrgentSeconds = 30;

    private readonly long _startedTimestamp = Stopwatch.GetTimestamp();
    private int _totalSeconds = 1;
    private bool _allowClose;

    /// <summary>Raised when the child asks for more time; the host opens the window.</summary>
    public event EventHandler? ExtraTimeRequested;

    public CountdownCardWindow()
    {
        InitializeComponent();
        // The bar eases between the once-a-second values instead of stepping.
        RemainingBar.Transitions =
        [
            new Avalonia.Animation.DoubleTransition
            {
                Property = ThinProgressBar.ValueProperty,
                Duration = TimeSpan.FromMilliseconds(950)
            }
        ];
        DismissButton.Click += DismissButton_Click;
        AskForTimeButton.Click += AskForTimeButton_Click;
        Opened += OnOpened;
        Closing += OnClosing;
    }

    /// <summary>Seconds still on the clock, floored at zero.</summary>
    public int RemainingSeconds => Math.Max(
        0,
        _totalSeconds - (int)Stopwatch.GetElapsedTime(_startedTimestamp).TotalSeconds);

    public void SetContent(string title, string message, int countdownSeconds, bool canAskForExtraTime)
    {
        var text = AgentUi.Text;
        _totalSeconds = Math.Max(1, countdownSeconds);
        TitleText.Text = title;
        MessageText.Text = message;
        CountdownCaption.Text = text.CountdownCardTimeLeft;
        DismissButton.Content = text.CountdownCardDismiss;
        AskForTimeText.Text = text.ExtraTimeAskButton;
        // Only offered when the service says asking is actually possible for what is closing. A
        // button that answered "you cannot ask for that" would be worse than no button at all.
        AskForTimeButton.IsVisible = canAskForExtraTime;
        Tick();
    }

    /// <summary>Repaints the clock. Called once a second by the owner while the card is up.</summary>
    public void Tick()
    {
        var remaining = RemainingSeconds;
        CountdownText.Text = string.Create(CultureInfo.InvariantCulture, $"{remaining / 60}:{remaining % 60:00}");
        RemainingBar.Value = Math.Clamp(remaining * 100d / _totalSeconds, 0, 100);

        var urgent = remaining <= UrgentSeconds;
        var accent = urgent ? Palette.Rose : Palette.Amber;
        AccentStripe.Background = accent;
        CountdownText.Foreground = accent;
        RemainingBar.Fill = accent;
    }

    public void CloseForExit()
    {
        _allowClose = true;
        Close();
    }

    private void DismissButton_Click(object? sender, RoutedEventArgs e) => Hide();

    private void AskForTimeButton_Click(object? sender, RoutedEventArgs e)
    {
        // The warning has been read, and the window is about to take over. Enforcement is
        // untouched either way - the service owns the deadline whether this card is up or not.
        Hide();
        ExtraTimeRequested?.Invoke(this, EventArgs.Empty);
    }

    private void OnClosing(object? sender, WindowClosingEventArgs e)
    {
        // Windows closes on the user's Alt+F4 as well; the owner is the only thing that should
        // destroy the card, so an unexpected close just hides it and is retried on the next tick.
        // A session ending is let through, or Windows would wait on a window that refuses.
        if (_allowClose || e.CloseReason != WindowCloseReason.WindowClosing) return;
        e.Cancel = true;
        Hide();
    }

    /// <summary>
    /// WS_EX_NOACTIVATE keeps the card from stealing focus - the message is "save your work now",
    /// so taking the keyboard away from the child would be exactly the wrong thing to do.
    /// WS_EX_TOOLWINDOW keeps it out of Alt+Tab.
    /// </summary>
    private void OnOpened(object? sender, EventArgs e)
    {
        try
        {
            if (!OperatingSystem.IsWindows()) return;
            var handle = TryGetPlatformHandle()?.Handle ?? IntPtr.Zero;
            if (handle == IntPtr.Zero) return;
            var style = GetWindowLongPtr(handle, GwlExStyle).ToInt64();
            SetWindowLongPtr(handle, GwlExStyle, new IntPtr(style | WsExNoActivate | WsExToolWindow));
            // The style is read when the frame is recalculated, and this window is already up.
            SetWindowPos(handle, IntPtr.Zero, 0, 0, 0, 0,
                SwpNoMove | SwpNoSize | SwpNoZOrder | SwpNoActivate | SwpFrameChanged);
        }
        catch (Exception exception) when (exception is EntryPointNotFoundException or DllNotFoundException)
        {
            SessionLogger.Information("The countdown card could not be marked non-activating.", exception);
        }
    }

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW", SetLastError = true)]
    private static extern IntPtr GetWindowLongPtr(IntPtr window, int index);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW", SetLastError = true)]
    private static extern IntPtr SetWindowLongPtr(IntPtr window, int index, IntPtr value);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(
        IntPtr window,
        IntPtr insertAfter,
        int x,
        int y,
        int width,
        int height,
        uint flags);
}
