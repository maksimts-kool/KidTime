using Avalonia;
using Avalonia.Controls;
using Avalonia.Layout;
using Avalonia.Media;

namespace KidTime.Ui;

/// <summary>
/// An inline status banner: a tinted rounded strip with an icon, a bold title and an optional
/// line of detail. It starts hidden and is shown with <see cref="Show"/>, which is the only thing
/// the windows' code-behind needs to know about it.
/// </summary>
internal sealed class InfoBanner : Border
{
    private readonly PathIcon _icon = new()
    {
        Width = 18,
        Height = 18,
        Margin = new Thickness(0, 1, 12, 0),
        VerticalAlignment = VerticalAlignment.Top
    };

    private readonly TextBlock _title = new()
    {
        FontSize = 14,
        FontWeight = FontWeight.SemiBold,
        Foreground = Palette.Ink,
        TextWrapping = TextWrapping.Wrap
    };

    private readonly TextBlock _message = new()
    {
        FontSize = 13,
        Foreground = Palette.InkSecondary,
        TextWrapping = TextWrapping.Wrap,
        Margin = new Thickness(0, 2, 0, 0)
    };

    public InfoBanner()
    {
        CornerRadius = new CornerRadius(10);
        BorderThickness = new Thickness(1);
        Padding = new Thickness(14, 12);
        IsVisible = false;

        var text = new StackPanel { Children = { _title, _message } };
        var row = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*") };
        Grid.SetColumn(text, 1);
        row.Children.Add(_icon);
        row.Children.Add(text);
        Child = row;
    }

    public void Show(Tone tone, string title, string? message = null)
    {
        Background = tone.Background;
        BorderBrush = tone.Border;
        _icon.Foreground = tone.Text;
        _icon.Data = ReferenceEquals(tone, Tone.Emerald) ? Icons.Check
            : ReferenceEquals(tone, Tone.Cobalt) || ReferenceEquals(tone, Tone.Slate) ? Icons.Info
            : Icons.Warning;
        _title.Text = title;
        _title.IsVisible = title.Length > 0;
        _message.Text = message ?? string.Empty;
        _message.IsVisible = !string.IsNullOrEmpty(message);
        IsVisible = true;
    }

    public void Hide() => IsVisible = false;
}
