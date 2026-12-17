using Avalonia.Media;
using Avalonia.Media.Immutable;

namespace KidTime.Ui;

/// <summary>
/// The design system in one place, shared by the tray agent's window and the installer: solid,
/// light, Cobalt Blue. There is no dark variant, no Mica and nothing translucent - the colours
/// below are the whole palette, and the same values are declared in each project's App.axaml for
/// markup that wants them as resources.
///
/// Source files in this folder are linked into both Avalonia projects rather than built as a
/// library of their own, so each executable stays self-contained and nothing needs publishing
/// besides it.
/// </summary>
internal static class Palette
{
    public static readonly IBrush Canvas = Brush("#F6F7F9");
    public static readonly IBrush Surface = Brush("#FFFFFF");
    public static readonly IBrush Line = Brush("#E5E7EB");
    public static readonly IBrush Track = Brush("#E2E8F0");
    public static readonly IBrush Tile = Brush("#F8FAFC");

    public static readonly IBrush Primary = Brush("#2563EB");
    public static readonly IBrush PrimaryHover = Brush("#1D4ED8");
    public static readonly IBrush PrimarySoft = Brush("#EFF6FF");
    public static readonly IBrush PrimarySoftLine = Brush("#BFDBFE");

    public static readonly IBrush Ink = Brush("#0F172A");
    public static readonly IBrush InkSecondary = Brush("#475569");
    public static readonly IBrush InkMuted = Brush("#64748B");

    public static readonly IBrush Emerald = Brush("#059669");
    public static readonly IBrush Amber = Brush("#D97706");
    public static readonly IBrush Rose = Brush("#E11D48");

    public static IBrush Brush(string hex) => new ImmutableSolidColorBrush(Color.Parse(hex));
}

/// <summary>
/// A status colour set: text, soft background, border. Every state a person can read - allowed,
/// running out, blocked, inactive - is one of these, so a state looks the same wherever it is drawn.
/// </summary>
internal sealed record Tone(IBrush Text, IBrush Background, IBrush Border)
{
    /// <summary>The brand colour: informational, selected, the thing to press.</summary>
    public static readonly Tone Cobalt = new(Palette.Primary, Palette.PrimarySoft, Palette.PrimarySoftLine);

    /// <summary>Allowed, online, done.</summary>
    public static readonly Tone Emerald = new(Palette.Emerald, Palette.Brush("#ECFDF5"), Palette.Brush("#A7F3D0"));

    /// <summary>Warning, extra time, offline.</summary>
    public static readonly Tone Amber = new(Palette.Amber, Palette.Brush("#FFFBEB"), Palette.Brush("#FDE68A"));

    /// <summary>Blocked, limit reached, danger.</summary>
    public static readonly Tone Rose = new(Palette.Rose, Palette.Brush("#FFF1F2"), Palette.Brush("#FECDD3"));

    /// <summary>Neutral, inactive, still connecting.</summary>
    public static readonly Tone Slate = new(Palette.InkSecondary, Palette.Brush("#F1F5F9"), Palette.Brush("#E2E8F0"));
}
