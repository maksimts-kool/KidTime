import { cn } from "@/lib/utils";

/**
 * The day as a bar: allowed windows filled in cobalt, the rest left empty, and a dark marker
 * where the controlled PC's own clock stands right now.
 *
 * A weekly schedule is the rule a parent reasons about spatially - "evenings, and Saturday
 * afternoon" - and a list of "08:00–15:00" strings makes them translate it back into a shape they
 * already had in mind. A window that ends earlier than it starts runs past midnight and is drawn
 * as the two pieces it occupies in this one day.
 */
export function ScheduleStrip({
  windows,
  nowMinute,
  showScale = true,
  label,
  className,
}: {
  /** "HH:mm–HH:mm" strings. */
  windows: string[];
  /** Minutes from the PC's own midnight, as the server reported them. */
  nowMinute?: number | null;
  /** The 00–24 marks under the bar; a stack of days draws them once rather than on every row. */
  showScale?: boolean;
  /** The bar's accessible name, when it is not today's. */
  label?: string;
  className?: string;
}) {
  const segments = windows.flatMap(toSegments);
  return (
    <div className={cn("w-full", className)}>
      <div className="relative py-1">
        <div
          className="relative h-3 w-full overflow-hidden rounded-full border border-border bg-muted"
          role="img"
          aria-label={label ?? (segments.length ? `Allowed today: ${windows.join(", ")}` : "Nothing scheduled today")}
        >
          {segments.map(segment => (
            <span
              key={`${segment.from}-${segment.to}`}
              className="absolute inset-y-0 rounded-full bg-primary"
              style={{ left: `${percent(segment.from)}%`, width: `${percent(segment.to - segment.from)}%` }}
            />
          ))}
        </div>
        {nowMinute != null && (
          <span
            aria-hidden="true"
            title="Now"
            className="absolute inset-y-0 w-[3px] -translate-x-1/2 rounded-full bg-ink ring-2 ring-white"
            style={{ left: `${percent(nowMinute)}%` }}
          />
        )}
      </div>
      {showScale && (
        <div className="tabular mt-1 flex justify-between text-[10px] text-ink-muted">
          <span>00</span>
          <span>06</span>
          <span>12</span>
          <span>18</span>
          <span>24</span>
        </div>
      )}
    </div>
  );
}

const percent = (minutes: number) => (Math.min(1440, Math.max(0, minutes)) / 1440) * 100;

/** "08:00–15:00" as minutes from midnight; an overnight window becomes the two pieces it fills. */
function toSegments(window: string) {
  const [from, to] = window.split("–").map(minutesOf);
  if (from == null || to == null) return [];
  if (from === to) return [{ from: 0, to: 1440 }];
  return from < to ? [{ from, to }] : [{ from, to: 1440 }, ...(to > 0 ? [{ from: 0, to }] : [])];
}

function minutesOf(value: string) {
  const [hours, minutes] = value.trim().split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}
