using Avalonia;
using Avalonia.Controls;
using Avalonia.Layout;
using Avalonia.Media;

namespace KidTime.Ui;

/// <summary>
/// A small rounded status label. <see cref="Text"/> and <see cref="Tone"/> are styled properties
/// so the same control sits in markup, in code and in a data template that binds both.
/// </summary>
internal sealed class Pill : Border
{
    public static readonly StyledProperty<string?> TextProperty =
        AvaloniaProperty.Register<Pill, string?>(nameof(Text));

    public static readonly StyledProperty<Tone?> ToneProperty =
        AvaloniaProperty.Register<Pill, Tone?>(nameof(Tone));

    private readonly TextBlock _label = new()
    {
        FontSize = 12,
        FontWeight = FontWeight.SemiBold,
        VerticalAlignment = VerticalAlignment.Center,
        TextWrapping = TextWrapping.NoWrap
    };

    static Pill()
    {
        TextProperty.Changed.AddClassHandler<Pill>((pill, _) => pill.Refresh());
        ToneProperty.Changed.AddClassHandler<Pill>((pill, _) => pill.Refresh());
    }

    public Pill()
    {
        CornerRadius = new CornerRadius(999);
        Padding = new Thickness(10, 4);
        BorderThickness = new Thickness(1);
        Child = _label;
        HorizontalAlignment = HorizontalAlignment.Left;
        Refresh();
    }

    public string? Text
    {
        get => GetValue(TextProperty);
        set => SetValue(TextProperty, value);
    }

    public Tone? Tone
    {
        get => GetValue(ToneProperty);
        set => SetValue(ToneProperty, value);
    }

    public void Set(Tone tone, string text)
    {
        Tone = tone;
        Text = text;
    }

    private void Refresh()
    {
        var tone = Tone ?? KidTime.Ui.Tone.Slate;
        Background = tone.Background;
        BorderBrush = tone.Border;
        _label.Foreground = tone.Text;
        _label.Text = Text ?? string.Empty;
    }
}
