using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using KidTime.Ui;

namespace KidTime.SessionAgent;

/// <summary>
/// The daily screen-time ring: a grey track with a rounded arc on it, starting at twelve o'clock
/// and sweeping clockwise. It draws nothing but the ring - the label lives in the markup, inside
/// the circle, which is why the ring is thick-stroked and the gauge is large: Russian labels such
/// as "23 ч 59 мин" and "дневной лимит не задан" are half again as wide as the English ones and
/// must never touch the arc.
/// </summary>
internal sealed class ArcGaugeControl : Control
{
    public static readonly StyledProperty<double> ProgressProperty =
        AvaloniaProperty.Register<ArcGaugeControl, double>(nameof(Progress), 0d);

    public static readonly StyledProperty<IBrush?> ArcBrushProperty =
        AvaloniaProperty.Register<ArcGaugeControl, IBrush?>(nameof(ArcBrush), Palette.Primary);

    public static readonly StyledProperty<IBrush?> TrackBrushProperty =
        AvaloniaProperty.Register<ArcGaugeControl, IBrush?>(nameof(TrackBrush), Palette.Track);

    public static readonly StyledProperty<double> ThicknessProperty =
        AvaloniaProperty.Register<ArcGaugeControl, double>(nameof(Thickness), 14d);

    static ArcGaugeControl()
    {
        AffectsRender<ArcGaugeControl>(ProgressProperty, ArcBrushProperty, TrackBrushProperty, ThicknessProperty);
    }

    /// <summary>Percent of the ring that is filled, 0 to 100.</summary>
    public double Progress
    {
        get => GetValue(ProgressProperty);
        set => SetValue(ProgressProperty, value);
    }

    public IBrush? ArcBrush
    {
        get => GetValue(ArcBrushProperty);
        set => SetValue(ArcBrushProperty, value);
    }

    public IBrush? TrackBrush
    {
        get => GetValue(TrackBrushProperty);
        set => SetValue(TrackBrushProperty, value);
    }

    public double Thickness
    {
        get => GetValue(ThicknessProperty);
        set => SetValue(ThicknessProperty, value);
    }

    public override void Render(DrawingContext context)
    {
        var size = Math.Min(Bounds.Width, Bounds.Height);
        var thickness = Math.Max(1, Thickness);
        var radius = size / 2 - thickness / 2;
        if (radius <= 0) return;

        var center = new Point(Bounds.Width / 2, Bounds.Height / 2);
        context.DrawEllipse(null, new Pen(TrackBrush, thickness), center, radius, radius);

        var fraction = Math.Clamp(Progress, 0, 100) / 100d;
        if (fraction <= 0 || ArcBrush is null) return;

        var pen = new Pen(ArcBrush, thickness, lineCap: PenLineCap.Round);
        if (fraction >= 0.9995)
        {
            // An arc cannot start and end on the same point, so a full ring is a circle.
            context.DrawEllipse(null, pen, center, radius, radius);
            return;
        }

        var start = new Point(center.X, center.Y - radius);
        var angle = fraction * 2 * Math.PI - Math.PI / 2;
        var end = new Point(center.X + radius * Math.Cos(angle), center.Y + radius * Math.Sin(angle));
        var geometry = new StreamGeometry();
        using (var path = geometry.Open())
        {
            path.BeginFigure(start, isFilled: false);
            path.ArcTo(
                end,
                new Size(radius, radius),
                rotationAngle: 0,
                isLargeArc: fraction > 0.5,
                SweepDirection.Clockwise);
            path.EndFigure(isClosed: false);
        }

        context.DrawGeometry(null, pen, geometry);
    }
}
