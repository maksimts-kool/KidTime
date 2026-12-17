import type { WeeklySchedule } from "@/lib/types";

/**
 * The model behind the visual schedule editor: a week of allowed ranges that can be painted on a
 * grid of half-hour cells *and* typed to the minute, without either losing the other's precision.
 *
 * A range is `{ start, end }` in minutes from the PC's midnight, belonging to the day it starts
 * on. `end <= start` runs past midnight (`end === start` is a whole 24 hours), which is exactly
 * how `ScheduleValidator` and `RuleEvaluator` read the "HH:mm:ss" pair the API carries.
 *
 * Painting works on the week as one continuous line of minutes (Monday 00:00 = 0 … Sunday 24:00 =
 * 10080, wrapping), so an evening that runs past midnight is one stretch to the painter and is
 * written back as one overnight range rather than two halves. Nothing here converts a timezone:
 * every time is the PC's own wall clock.
 */

export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Weekday = (typeof weekdays)[number];

export const MINUTES_PER_DAY = 1440;
export const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
/** One painted cell is half an hour. */
export const SLOT_MINUTES = 30;
export const SLOTS_PER_DAY = MINUTES_PER_DAY / SLOT_MINUTES;

export type Range = { start: number; end: number };
/** Seven lists of ranges, Monday first. */
export type WeekDraft = Range[][];

type Interval = { from: number; to: number };

export const emptyDraft = (): WeekDraft => weekdays.map(() => []);

export function formatMinutes(minutes: number) {
  const value = minutes === MINUTES_PER_DAY ? MINUTES_PER_DAY : ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

/** "15:00" or "15:00:00" as minutes from midnight; null when it is not a time of day. */
export function parseClock(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? null : hours * 60 + minutes;
}

/** "15:00–20:00", as the panel writes a range; an overnight range reads "20:00–01:00". */
export function describeRange(range: Range) {
  return `${formatMinutes(range.start)}–${formatMinutes(range.end)}`;
}

function byStart(left: Range, right: Range) {
  return left.start - right.start || left.end - right.end;
}

export function scheduleToDraft(schedule: WeeklySchedule): WeekDraft {
  return weekdays.map(day => {
    const windows = schedule.days.find(item => item.day === day)?.windows ?? [];
    return windows
      .flatMap(window => {
        const start = parseClock(window.start);
        const end = parseClock(window.end);
        return start === null || end === null ? [] : [{ start, end }];
      })
      .sort(byStart);
  });
}

/** The body `PUT .../schedule` takes: only days that have a range, times as "HH:mm:00". */
export function draftToSchedule(draft: WeekDraft): WeeklySchedule {
  return {
    days: weekdays.flatMap((day, index) => {
      const ranges = [...draft[index]].sort(byStart);
      return ranges.length === 0
        ? []
        : [{ day, windows: ranges.map(range => ({ start: `${formatMinutes(range.start)}:00`, end: `${formatMinutes(range.end)}:00` })) }];
    }),
  };
}

/** Two drafts that say the same thing, for "has anything changed". */
export function draftSignature(draft: WeekDraft) {
  return JSON.stringify(draft.map(ranges => [...ranges].sort(byStart).map(range => [range.start, range.end])));
}

export const hasAnyRange = (draft: WeekDraft) => draft.some(ranges => ranges.length > 0);

/** Every range as stretches of the week's minute line, split where one runs off the end of Sunday. */
function toIntervals(draft: WeekDraft): Interval[] {
  const intervals: Interval[] = [];
  draft.forEach((ranges, day) => {
    for (const range of ranges) {
      const from = day * MINUTES_PER_DAY + range.start;
      const to = range.end === range.start
        ? from + MINUTES_PER_DAY
        : day * MINUTES_PER_DAY + range.end + (range.start > range.end ? MINUTES_PER_DAY : 0);
      if (to <= MINUTES_PER_WEEK) intervals.push({ from, to });
      else {
        intervals.push({ from, to: MINUTES_PER_WEEK });
        intervals.push({ from: 0, to: to - MINUTES_PER_WEEK });
      }
    }
  });
  return intervals;
}

function merge(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((left, right) => left.from - right.from);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last && interval.from <= last.to) last.to = Math.max(last.to, interval.to);
    else merged.push({ ...interval });
  }
  return merged;
}

/** Whether two ranges claim the same minute - an overnight one running into the next day included. */
export function hasOverlap(draft: WeekDraft) {
  const sorted = toIntervals(draft).sort((left, right) => left.from - right.from);
  return sorted.some((interval, index) => index > 0 && interval.from < sorted[index - 1].to);
}

/** The minute line back into ranges: split at midnight, except a stretch that is one evening running past it. */
function fromIntervals(merged: Interval[]): WeekDraft {
  const draft = emptyDraft();
  if (merged.length === 0) return draft;
  const runs = merged.map(interval => ({ ...interval }));

  if (runs.length === 1 && runs[0].from === 0 && runs[0].to === MINUTES_PER_WEEK) {
    for (const ranges of draft) ranges.push({ start: 0, end: 0 });
    return draft;
  }
  // Sunday night running into Monday morning is one stretch around the end of the week.
  if (runs.length > 1 && runs[0].from === 0 && runs[runs.length - 1].to === MINUTES_PER_WEEK) {
    const first = runs.shift()!;
    runs[runs.length - 1].to = MINUTES_PER_WEEK + first.to;
  }

  for (const run of runs) {
    const firstDay = Math.floor(run.from / MINUTES_PER_DAY);
    const lastDay = Math.floor((run.to - 1) / MINUTES_PER_DAY);
    if (lastDay === firstDay + 1 && run.to - run.from <= MINUTES_PER_DAY) {
      draft[firstDay % 7].push({ start: run.from - firstDay * MINUTES_PER_DAY, end: run.to - lastDay * MINUTES_PER_DAY });
      continue;
    }
    let cursor = run.from;
    while (cursor < run.to) {
      const day = Math.floor(cursor / MINUTES_PER_DAY);
      const dayEnd = (day + 1) * MINUTES_PER_DAY;
      const stop = Math.min(run.to, dayEnd);
      draft[day % 7].push({ start: cursor - day * MINUTES_PER_DAY, end: stop === dayEnd ? 0 : stop - day * MINUTES_PER_DAY });
      cursor = stop;
    }
  }
  return draft.map(ranges => ranges.sort(byStart));
}

export type PaintMode = "add" | "remove";
export type CellRect = { dayFrom: number; dayTo: number; slotFrom: number; slotTo: number };

export function rectBetween(a: { day: number; slot: number }, b: { day: number; slot: number }): CellRect {
  return {
    dayFrom: Math.min(a.day, b.day),
    dayTo: Math.max(a.day, b.day),
    slotFrom: Math.min(a.slot, b.slot),
    slotTo: Math.max(a.slot, b.slot),
  };
}

/** Paints or erases a block of cells. Everything outside the block keeps its exact minutes. */
export function paint(draft: WeekDraft, rect: CellRect, mode: PaintMode): WeekDraft {
  let line = merge(toIntervals(draft));
  for (let day = rect.dayFrom; day <= rect.dayTo; day++) {
    const from = day * MINUTES_PER_DAY + rect.slotFrom * SLOT_MINUTES;
    const to = day * MINUTES_PER_DAY + (rect.slotTo + 1) * SLOT_MINUTES;
    if (mode === "add") line = merge([...line, { from, to }]);
    else {
      line = line.flatMap(interval => {
        if (interval.to <= from || interval.from >= to) return [interval];
        return [
          ...(interval.from < from ? [{ from: interval.from, to: from }] : []),
          ...(interval.to > to ? [{ from: to, to: interval.to }] : []),
        ];
      });
    }
  }
  return fromIntervals(line);
}

/** How many of a cell's thirty minutes are allowed: 0 closed, 30 fully open, between for a typed range that ends mid-cell. */
export function cellCoverage(draft: WeekDraft, day: number, slot: number) {
  const from = day * MINUTES_PER_DAY + slot * SLOT_MINUTES;
  const to = from + SLOT_MINUTES;
  let covered = 0;
  for (const interval of merge(toIntervals(draft))) {
    covered += Math.max(0, Math.min(interval.to, to) - Math.max(interval.from, from));
  }
  return covered;
}

/** Coverage of every cell in one pass: `[day][slot]`. */
export function coverageGrid(draft: WeekDraft): number[][] {
  const merged = merge(toIntervals(draft));
  return weekdays.map((_, day) =>
    Array.from({ length: SLOTS_PER_DAY }, (__, slot) => {
      const from = day * MINUTES_PER_DAY + slot * SLOT_MINUTES;
      const to = from + SLOT_MINUTES;
      let covered = 0;
      for (const interval of merged) {
        if (interval.from >= to) break;
        covered += Math.max(0, Math.min(interval.to, to) - Math.max(interval.from, from));
      }
      return covered;
    }),
  );
}

/** The ranges of `day`, as the "HH:mm–HH:mm" strings the strips draw. */
export const dayWindows = (draft: WeekDraft, day: number) => [...draft[day]].sort(byStart).map(describeRange);

/** A schedule's windows for one weekday, as the strips take them. */
export function windowsOf(schedule: WeeklySchedule, day: string) {
  const index = weekdays.indexOf(day as Weekday);
  return index < 0 ? [] : dayWindows(scheduleToDraft(schedule), index);
}

export function sameDay(draft: WeekDraft, ranges: Range[], days: number[]): WeekDraft {
  const target = new Set(days);
  return draft.map((existing, index) => (target.has(index) ? [...ranges].sort(byStart) : existing));
}

const school = [0, 1, 2, 3, 4];
const weekend = [5, 6];

function filled(spec: { days: number[]; start: number; end: number }[]): WeekDraft {
  const draft = emptyDraft();
  for (const { days, start, end } of spec) for (const day of days) draft[day].push({ start, end });
  return draft;
}

export const dayGroups = {
  weekdays: school,
  weekend,
  everyDay: [0, 1, 2, 3, 4, 5, 6],
} as const;

/** One-click starting points. They only fill the draft; nothing is saved until the parent saves. */
export const schedulePresets: { id: string; label: string; description: string; build: () => WeekDraft }[] = [
  {
    id: "school",
    label: "School week",
    description: "Mon–Fri 15:00–20:00, Sat–Sun 09:00–21:00",
    build: () => filled([
      { days: school, start: 15 * 60, end: 20 * 60 },
      { days: weekend, start: 9 * 60, end: 21 * 60 },
    ]),
  },
  {
    id: "every-day",
    label: "Every day 08:00–21:00",
    description: "The same hours all week",
    build: () => filled([{ days: dayGroups.everyDay as unknown as number[], start: 8 * 60, end: 21 * 60 }]),
  },
  {
    id: "clear",
    label: "Clear schedule",
    description: "No schedule: allowed at any time",
    build: emptyDraft,
  },
];

/** The days a set of indexes names, short: "Mon–Fri", "Sat, Sun", "Every day". */
export function describeDays(days: number[]) {
  const sorted = [...days].sort((left, right) => left - right);
  if (sorted.length === 7) return "Every day";
  if (sorted.length === 0) return "No days";
  const short = sorted.map(day => weekdays[day].slice(0, 3));
  const consecutive = sorted.every((day, index) => index === 0 || day === sorted[index - 1] + 1);
  return consecutive && sorted.length > 2 ? `${short[0]}–${short.at(-1)}` : short.join(", ");
}
