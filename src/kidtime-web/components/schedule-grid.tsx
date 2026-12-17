"use client";

import { useMemo, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import {
  SLOTS_PER_DAY,
  SLOT_MINUTES,
  coverageGrid,
  dayWindows,
  formatMinutes,
  paint,
  rectBetween,
  weekdays,
  type PaintMode,
  type WeekDraft,
} from "@/lib/schedule-model";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type Cell = { day: number; slot: number };
type Drag = { anchor: Cell; current: Cell; mode: PaintMode };

const hourLabels = [0, 3, 6, 9, 12, 15, 18, 21, 24];

/**
 * The week as a grid: seven rows of forty-eight half-hour cells. Press on a cell and drag to paint
 * a block of allowed time - across several days at once, if the drag leaves the row - or start on
 * a filled cell to erase. The block is only applied when the pointer is released, and until then
 * the grid shows what it would become.
 *
 * Painting works on the week's minute line (see `lib/schedule-model.ts`), so ranges typed to the
 * minute elsewhere survive a nearby paint exactly: only the cells under the drag change. A cell a
 * typed range covers only partly is drawn in the lighter blue.
 *
 * A grid is a pointer tool, so every day also has an Edit times button that opens the precise
 * dialog - which is the keyboard and screen-reader way to the same schedule.
 */
export function ScheduleGrid({
  draft,
  onChange,
  onEditDay,
  disabled = false,
}: {
  draft: WeekDraft;
  onChange: (draft: WeekDraft) => void;
  onEditDay?: (day: number) => void;
  disabled?: boolean;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const rect = drag ? rectBetween(drag.anchor, drag.current) : null;
  const shown = useMemo(() => (drag && rect ? paint(draft, rect, drag.mode) : draft), [draft, drag, rect]);
  const coverage = useMemo(() => coverageGrid(shown), [shown]);
  const baseCoverage = useMemo(() => (drag ? coverageGrid(draft) : coverage), [draft, drag, coverage]);

  function cellAt(event: React.PointerEvent): Cell | null {
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-cell]");
    if (!element || !rootRef.current?.contains(element)) return null;
    return { day: Number(element.dataset.day), slot: Number(element.dataset.slot) };
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    const cell = cellAt(event);
    if (!cell) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    // Starting on a fully open cell erases; starting anywhere else paints.
    const mode: PaintMode = baseCoverage[cell.day][cell.slot] >= SLOT_MINUTES ? "remove" : "add";
    setDrag({ anchor: cell, current: cell, mode });
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!drag) return;
    const cell = cellAt(event);
    if (cell && (cell.day !== drag.current.day || cell.slot !== drag.current.slot)) setDrag({ ...drag, current: cell });
  }

  function finish(commit: boolean) {
    if (drag && commit && rect) onChange(paint(draft, rect, drag.mode));
    setDrag(null);
  }

  const caption = drag && rect
    ? `${drag.mode === "add" ? "Allowing" : "Closing"} ${
        rect.dayFrom === rect.dayTo ? weekdays[rect.dayFrom] : `${weekdays[rect.dayFrom].slice(0, 3)}–${weekdays[rect.dayTo].slice(0, 3)}`
      }, ${formatMinutes(rect.slotFrom * SLOT_MINUTES)}–${formatMinutes((rect.slotTo + 1) * SLOT_MINUTES)}`
    : null;

  return (
    <div className="overflow-x-auto">
      <div
        ref={rootRef}
        role="group"
        aria-label="Weekly schedule. Drag across the grid to allow or close time; use Edit times on a day for exact minutes."
        className={cn("min-w-[640px] select-none", disabled && "opacity-60")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => finish(true)}
        onPointerCancel={() => finish(false)}
      >
        <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_7.5rem] gap-x-2 md:grid-cols-[2.75rem_minmax(0,1fr)_11rem]">
          <span />
          <div className="tabular relative mb-1 h-4 text-[10px] text-ink-muted" aria-hidden="true">
            {hourLabels.map(hour => (
              <span
                key={hour}
                className={cn("absolute top-0", hour === 0 ? "" : hour === 24 ? "-translate-x-full" : "-translate-x-1/2")}
                style={{ left: `${(hour / 24) * 100}%` }}
              >
                {String(hour).padStart(2, "0")}
              </span>
            ))}
          </div>
          <span />

          {weekdays.map((day, dayIndex) => {
            const windows = dayWindows(shown, dayIndex);
            return (
              <div key={day} className="contents">
                <span className="flex h-8 items-center text-sm font-medium text-ink">{day.slice(0, 3)}</span>
                <div
                  className="relative my-px grid h-8 touch-none gap-px overflow-hidden rounded-md border border-border bg-border"
                  style={{ gridTemplateColumns: `repeat(${SLOTS_PER_DAY}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: SLOTS_PER_DAY }, (_, slot) => {
                    const covered = coverage[dayIndex][slot];
                    const inDrag = rect && dayIndex >= rect.dayFrom && dayIndex <= rect.dayTo && slot >= rect.slotFrom && slot <= rect.slotTo;
                    return (
                      <span
                        key={slot}
                        data-cell=""
                        data-day={dayIndex}
                        data-slot={slot}
                        className={cn(
                          "block",
                          disabled ? "cursor-not-allowed" : "cursor-pointer",
                          covered >= SLOT_MINUTES ? "bg-primary" : covered > 0 ? "bg-[#93c5fd]" : "bg-white",
                          inDrag && (drag?.mode === "add" ? "ring-2 ring-primary-hover ring-inset" : "ring-2 ring-bad ring-inset")
                        )}
                      />
                    );
                  })}
                  {/* Quarter-day guides, over the cells, so the eye can find 06:00 / 12:00 / 18:00. */}
                  {[25, 50, 75].map(left => (
                    <span key={left} aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-input" style={{ left: `${left}%` }} />
                  ))}
                </div>
                <div className="flex h-8 items-center justify-between gap-1">
                  <span className={cn("tabular hidden min-w-0 truncate text-xs md:block", windows.length ? "text-ink-secondary" : "text-ink-muted")}>
                    {windows.length ? windows.join(", ") : "Closed"}
                  </span>
                  {onEditDay && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="ml-auto shrink-0"
                      aria-label={`Edit ${day} times`}
                      disabled={disabled}
                      onClick={() => onEditDay(dayIndex)}
                    >
                      <Pencil />
                      <span className="hidden sm:inline">Edit times</span>
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-[3px] bg-primary" aria-hidden="true" />
              Allowed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-[3px] border border-border bg-white" aria-hidden="true" />
              Closed
            </span>
          </div>
          <span aria-live="off" className="tabular font-medium text-ink-secondary">
            {caption ?? "Drag to paint · start on a blue cell to erase"}
          </span>
        </div>
      </div>
    </div>
  );
}
