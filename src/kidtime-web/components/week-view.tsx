import type { ReactNode } from "react";
import type { WeeklySchedule } from "@/lib/types";
import { weekdays, windowsOf } from "@/lib/schedule-model";
import { ScheduleStrip } from "@/components/schedule-strip";
import { cn } from "@/lib/utils";

/**
 * A week read at a glance: one bar per day with the allowed ranges filled and the times written
 * beside it. It only shows - changes are made on the schedule grid or in a day's dialog - so a
 * list of special periods reads as rules in force rather than as forms half-way through.
 */
export function WeekView({
  schedule,
  dayAction,
  className,
}: {
  schedule: WeeklySchedule;
  /** A control at the end of each row, such as the button that edits that day. */
  dayAction?: (day: string) => ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-1", className)}>
      {weekdays.map(day => {
        const windows = windowsOf(schedule, day);
        return (
          <div
            key={day}
            className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 sm:grid-cols-[3rem_minmax(0,1fr)_9rem_auto]"
          >
            <span className="text-sm font-medium text-ink">{day.slice(0, 3)}</span>
            <ScheduleStrip
              windows={windows}
              showScale={false}
              label={windows.length ? `${day}: ${windows.join(", ")}` : `${day}: closed`}
              className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto"
            />
            <span className={cn("tabular text-right text-sm sm:text-left", windows.length ? "text-ink" : "text-ink-muted")}>
              {windows.length
                ? windows.map((window, index) => (
                    <span key={window} className="whitespace-nowrap">
                      {window}
                      {index < windows.length - 1 ? ", " : ""}
                    </span>
                  ))
                : "Closed"}
            </span>
            {dayAction && <span className="row-start-1 col-start-3 justify-self-end sm:col-start-4 sm:row-start-auto">{dayAction(day)}</span>}
          </div>
        );
      })}
      <div className="hidden grid-cols-[3rem_minmax(0,1fr)_9rem] gap-x-3 px-2 sm:grid">
        <span />
        <div className="tabular flex justify-between text-[10px] text-ink-muted">
          <span>00</span>
          <span>06</span>
          <span>12</span>
          <span>18</span>
          <span>24</span>
        </div>
      </div>
    </div>
  );
}
