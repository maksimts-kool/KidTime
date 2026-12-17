using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;

namespace KidTime.Ui;

/// <summary>
/// A slim rounded progress bar drawn directly. The stock ProgressBar's template carries its own
/// minimum height and corner radius, which is exactly what a 5-pixel countdown strip cannot have;
/// this one is as tall as the markup says and animates through an ordinary transition on
/// <see cref="Value"/>.
/// </summary>
internal sealed class ThinProgressBar : Control
{
    public static readonly StyledProperty<double> ValueProperty =
        AvaloniaProperty.Register<ThinProgressBar, double>(nameof(Value), 0d);

    public static readonly StyledProperty<IBrush?> FillProperty =
        AvaloniaProperty.Register<ThinProgressBar, IBrush?>(nameof(Fill), Palette.Primary);

    public static readonly StyledProperty<IBrush?> TrackProperty =
        AvaloniaProperty.Register<ThinProgressBar, IBrush?>(nameof(Track), Palette.Track);

    static ThinProgressBar()
    {
        AffectsRender<ThinProgressBar>(ValueProperty, FillProperty, TrackProperty);
    }

    public ThinProgressBar()
    {
        Height = 6;
        HorizontalAlignment = Avalonia.Layout.HorizontalAlignment.Stretch;
    }

    /// <summary>Percent filled, 0 to 100.</summary>
    public double Value
    {
        get => GetValue(ValueProperty);
        set => SetValue(ValueProperty, value);
    }

    public IBrush? Fill
    {
        get => GetValue(FillProperty);
        set => SetValue(FillProperty, value);
    }

    public IBrush? Track
    {
        get => GetValue(TrackProperty);
        set => SetValue(TrackProperty, value);
    }

    protected override Size MeasureOverride(Size availableSize) =>
        new(double.IsInfinity(availableSize.Width) ? 0 : availableSize.Width, Height);

    public override void Render(DrawingContext context)
    {
        var width = Bounds.Width;
        var height = Bounds.Height;
        if (width <= 0 || height <= 0) return;
        var radius = height / 2;
        context.DrawRectangle(Track, null, new RoundedRect(new Rect(0, 0, width, height), radius));

        var fraction = Math.Clamp(Value, 0, 100) / 100d;
        if (fraction <= 0) return;
        // Never narrower than a full cap, or a nearly empty bar draws as a sliver with square ends.
        var fillWidth = Math.Max(height, width * fraction);
        context.DrawRectangle(Fill, null, new RoundedRect(new Rect(0, 0, fillWidth, height), radius));
    }
}
