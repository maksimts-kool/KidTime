using System.Runtime.InteropServices;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Threading;
using KidTime.Domain.Contracts;

namespace KidTime.SessionAgent;

/// <summary>
/// Owns the live countdown cards - at most one per warning key, so a blocked application and a
/// pending sign-out can be on screen together without fighting for the same corner.
///
/// Since the card became the final warning the child actually reads, <see cref="Show"/> reports
/// whether one is really on screen: the caller falls back to the native urgent toast when it is
/// not, so a failure here costs the child a nicer warning, never the warning itself.
///
/// Every card is on a hard leash. One shared one-second timer repaints the visible cards and
/// closes any whose deadline has passed, and the timer stops as soon as the last card is gone,
/// so an idle agent costs nothing. Enforcement never consults this class: the service holds the
/// monotonic deadline and signs out or closes the application whether a card was drawn or not.
/// </summary>
internal sealed class CountdownCard : IDisposable
{
    // Device-independent pixels; the screen's work area is in physical ones, so every distance
    // is multiplied by the card's own scale before it is used.
    private const double CardWidth = 396;
    private const double CardMargin = 16;
    private const double CardGap = 10;
    private const double EstimatedCardHeight = 190;

    private const uint MessageBeepExclamation = 0x00000030;

    private readonly Dictionary<string, CountdownCardWindow> _cards = new(StringComparer.Ordinal);
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(1) };
    private readonly Action _openExtraTimeRequest;
    private bool _disposed;

    public CountdownCard(Action openExtraTimeRequest)
    {
        _openExtraTimeRequest = openExtraTimeRequest;
        _timer.Tick += OnTick;
    }

    /// <summary>Returns true only when a card is genuinely on screen for this warning.</summary>
    public bool Show(string warningKey, string title, string message, int countdownSeconds, bool canAskForExtraTime)
    {
        if (_disposed) return false;
        try
        {
            // A repeated warning for the same key restarts the clock, so a second blocked launch
            // in the same episode gets its own shorter grace instead of inheriting the first one.
            Dismiss(warningKey);
            var card = new CountdownCardWindow();
            card.ExtraTimeRequested += OnExtraTimeRequested;
            card.SetContent(title, message, countdownSeconds, canAskForExtraTime);
            // The corner is only known once the window exists, so it is placed in the first
            // instant it is open; the card is invisible until then, because one that appears at
            // the desktop origin and then jumps is exactly the flicker an urgent warning
            // cannot afford.
            card.Opacity = 0;
            card.Opened += OnCardOpened;
            // The final height is only known once the window has laid out, and it moves with the
            // language and with how far the message wraps, so the card re-anchors itself instead
            // of trusting an estimate.
            card.SizeChanged += OnCardSizeChanged;
            _cards[warningKey] = card;
            card.Show();
            if (!card.IsVisible)
            {
                // Nothing threw, yet no window is on screen. The caller has a toast to fall back
                // on, and that is worth more than a card nobody can see.
                Dismiss(warningKey);
                return false;
            }

            Reposition();
            card.Opacity = 1;
            if (!_timer.IsEnabled) _timer.Start();
            PlayWarningSound();
            return true;
        }
        catch (Exception exception)
        {
            // The service still enforces the deadline either way, and the caller now raises the
            // native toast instead, so this is a degraded warning rather than a lost one.
            Dismiss(warningKey);
            SessionLogger.ReportFault(
                DiagnosticSeverities.Warning,
                "The KidTime countdown card could not be shown; the native warning was used instead.",
                exception);
            return false;
        }
    }

    /// <summary>
    /// The card replaced a toast that carried the reminder sound, and a silent warning is easy to
    /// miss with headphones on a game. Focus Assist silences notifications, not an application's
    /// own audio, so this still reaches the child - and a machine set to No Sounds simply stays
    /// quiet, which is why the countdown never depends on it.
    /// </summary>
    private static void PlayWarningSound()
    {
        try
        {
            if (OperatingSystem.IsWindows()) MessageBeep(MessageBeepExclamation);
        }
        catch (Exception exception) when (exception is EntryPointNotFoundException or DllNotFoundException)
        {
            SessionLogger.Information("The countdown warning sound could not be played.", exception);
        }
    }

    public void Dismiss(string warningKey)
    {
        if (!_cards.Remove(warningKey, out var card)) return;
        CloseCard(card);
        Reposition();
        if (_cards.Count == 0) _timer.Stop();
    }

    private void OnCardOpened(object? sender, EventArgs e) => Reposition();

    private void OnCardSizeChanged(object? sender, SizeChangedEventArgs e) => Reposition();

    private void OnExtraTimeRequested(object? sender, EventArgs e) => _openExtraTimeRequest();

    private void OnTick(object? sender, EventArgs e)
    {
        var expired = new List<string>();
        foreach (var (key, card) in _cards)
        {
            if (card.RemainingSeconds <= 0) expired.Add(key);
            else card.Tick();
        }

        foreach (var key in expired) Dismiss(key);
    }

    /// <summary>
    /// Stacks the cards up from the bottom-right of the primary screen's work area, above the
    /// taskbar, where a Windows toast would be. Reading the work area keeps it off a taskbar on
    /// any edge.
    ///
    /// Everything is measured from the size the card actually took, never from
    /// <see cref="CardWidth"/>, and converted through the card's own display scale: the work area
    /// is in physical pixels and the card in device-independent ones, so on a 150 percent display
    /// an unscaled margin and height would put the card a third of the way off the screen.
    /// Clamping to the work area keeps every card fully visible even when they no longer all fit
    /// stacked.
    /// </summary>
    private void Reposition()
    {
        var offset = 0d;
        foreach (var card in _cards.Values)
        {
            if (!card.IsVisible) continue;
            var work = card.Screens.Primary?.WorkingArea;
            if (work is not { } area) continue;

            var scale = card.RenderScaling;
            var width = (card.Bounds.Width > 0 ? card.Bounds.Width : CardWidth) * scale;
            var height = (card.Bounds.Height > 0 ? card.Bounds.Height : EstimatedCardHeight) * scale;
            var margin = CardMargin * scale;
            var x = Math.Max(area.X, area.Right - (int)Math.Ceiling(width) - (int)Math.Ceiling(margin));
            var y = Math.Max(area.Y, area.Bottom - (int)Math.Ceiling(margin + offset + height));
            var position = new PixelPoint(x, y);
            if (card.Position != position) card.Position = position;
            offset += height + CardGap * scale;
        }
    }

    private void CloseCard(CountdownCardWindow card)
    {
        card.SizeChanged -= OnCardSizeChanged;
        card.Opened -= OnCardOpened;
        card.ExtraTimeRequested -= OnExtraTimeRequested;
        try { card.CloseForExit(); }
        catch (Exception exception) when (exception is InvalidOperationException)
        {
            SessionLogger.Information("A KidTime countdown card was already gone.", exception);
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _timer.Stop();
        _timer.Tick -= OnTick;
        foreach (var card in _cards.Values) CloseCard(card);
        _cards.Clear();
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool MessageBeep(uint type);
}
