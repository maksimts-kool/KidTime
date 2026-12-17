using System.Globalization;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Documents;
using Avalonia.Media;
using KidTime.Ui;

namespace KidTime.SessionAgent;

/// <summary>
/// Today as a 24-hour bar: the day in grey, the allowed windows in cobalt, and a thin dark marker
/// where the PC's own clock stands. The windows arrive as "HH:mm–HH:mm" in the PC's wall clock,
/// exactly as the service reads them from the schedule, so nothing here converts a timezone.
///
/// Hour labels are digits only - 00, 06, 12, 18, 24 - so the strip carries no wording to
/// translate. An overnight window (ending at or before its start) is drawn as the two pieces it
/// is: the evening up to midnight and the morning after it.
/// </summary>
internal sealed class ScheduleStripControl : Control
{
    private const double BarHeight = 12;
    private const double MarkerOverhang = 5;
    private const double LabelGap = 8;
    private const double LabelSize = 11;
    private const int MinutesPerDay = 24 * 60;
    private static readonly int[] LabelHours = [0, 6, 12, 18, 24];
    private static readonly IBrush BarTrack = Palette.Brush("#F1F5F9");

    public static readonly StyledProperty<IReadOnlyList<string>?> WindowsProperty =
        AvaloniaProperty.Register<ScheduleStripControl, IReadOnlyList<string>?>(nameof(Windows));

    public static readonly StyledProperty<int?> NowMinuteProperty =
        AvaloniaProperty.Register<ScheduleStripControl, int?>(nameof(NowMinute));

    static ScheduleStripControl()
    {
        AffectsRender<ScheduleStripControl>(WindowsProperty, NowMinuteProperty);
        AffectsMeasure<ScheduleStripControl>(WindowsProperty);
    }

    /// <summary>Today's allowed windows, "HH:mm–HH:mm" each.</summary>
    public IReadOnlyList<string>? Windows
    {
        get => GetValue(WindowsProperty);
        set => SetValue(WindowsProperty, value);
    }

    /// <summary>The minute of the PC's local day the marker stands at; none draws no marker.</summary>
    public int? NowMinute
    {
        get => GetValue(NowMinuteProperty);
        set => SetValue(NowMinuteProperty, value);
    }

    protected override Size MeasureOverride(Size availableSize) =>
        new(
            double.IsInfinity(availableSize.Width) ? 0 : availableSize.Width,
            MarkerOverhang + BarHeight + MarkerOverhang + LabelGap + LabelSize + 4);

    public override void Render(DrawingContext context)
    {
        var width = Bounds.Width;
        if (width <= 0) return;

        var barTop = MarkerOverhang;
        var track = new RoundedRect(new Rect(0, barTop, width, BarHeight), BarHeight / 2);
        context.DrawRectangle(BarTrack, null, track);

        foreach (var (start, end) in ReadSegments(Windows))
        {
            var left = width * start / MinutesPerDay;
            var right = width * end / MinutesPerDay;
            // A window shorter than its own height would draw as a dot with a hole in it.
            if (right - left < BarHeight) right = Math.Min(width, left + BarHeight);
            context.DrawRectangle(
                Palette.Primary,
                null,
                new RoundedRect(new Rect(left, barTop, right - left, BarHeight), BarHeight / 2));
        }

        DrawLabels(context, width, barTop + BarHeight + MarkerOverhang + LabelGap - 4);

        if (NowMinute is int now)
        {
            var x = Math.Clamp(width * Math.Clamp(now, 0, MinutesPerDay) / MinutesPerDay, 1, width - 1);
            // A white halo keeps the marker readable where it crosses a cobalt window.
            context.DrawLine(new Pen(Brushes.White, 4, lineCap: PenLineCap.Round),
                new Point(x, barTop - MarkerOverhang + 1), new Point(x, barTop + BarHeight + MarkerOverhang - 1));
            context.DrawLine(new Pen(Palette.Ink, 2, lineCap: PenLineCap.Round),
                new Point(x, barTop - MarkerOverhang + 1), new Point(x, barTop + BarHeight + MarkerOverhang - 1));
        }
    }

    private void DrawLabels(DrawingContext context, double width, double top)
    {
        var typeface = new Typeface(GetValue(TextElement.FontFamilyProperty));
        foreach (var hour in LabelHours)
        {
            var label = new FormattedText(
                hour.ToString("00", CultureInfo.InvariantCulture),
                CultureInfo.InvariantCulture,
                FlowDirection.LeftToRight,
                typeface,
                LabelSize,
                Palette.InkMuted);
            // The ends are anchored to the bar's edges and the rest are centred on their hour.
            var x = width * hour * 60 / MinutesPerDay;
            var left = hour == 0 ? 0 : hour == 24 ? width - label.Width : x - label.Width / 2;
            context.DrawText(label, new Point(left, top));
        }
    }

    /// <summary>
    /// Turns "HH:mm–HH:mm" into minute ranges inside one day. A window that ends at or before its
    /// start runs through midnight and becomes two ranges. A line that does not parse is skipped:
    /// a strip with one window missing is better than no strip.
    /// </summary>
    internal static IEnumerable<(int Start, int End)> ReadSegments(IReadOnlyList<string>? windows)
    {
        if (windows is null) yield break;
        foreach (var window in windows)
        {
            var parts = window.Split(['–', '-', '—'], 2, StringSplitOptions.TrimEntries);
            if (parts.Length != 2 || !TryReadMinute(parts[0], out var start) || !TryReadMinute(parts[1], out var end))
                continue;

            if (end > start)
            {
                yield return (start, end);
                continue;
            }

            if (start < MinutesPerDay) yield return (start, MinutesPerDay);
            if (end > 0) yield return (0, end);
        }
    }

    private static bool TryReadMinute(string text, out int minute)
    {
        minute = 0;
        if (!TimeOnly.TryParseExact(text, "HH':'mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time))
            return false;
        minute = time.Hour * 60 + time.Minute;
        return true;
    }
}
