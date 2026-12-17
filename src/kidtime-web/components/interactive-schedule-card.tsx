"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarRange, Hourglass, Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { ApiError, api, describeApiError } from "@/lib/api-client";
import { formatDuration } from "@/lib/format";
import {
  dayGroups,
  describeRange,
  draftSignature,
  draftToSchedule,
  formatMinutes,
  hasAnyRange,
  hasOverlap,
  parseClock,
  sameDay,
  scheduleToDraft,
  schedulePresets,
  weekdays,
  type Range,
  type WeekDraft,
} from "@/lib/schedule-model";
import type { SpecialPeriod, WeeklySchedule } from "@/lib/types";
import { useRefresh } from "@/lib/use-refresh";
import { cn } from "@/lib/utils";
import { ScheduleGrid } from "@/components/schedule-grid";
import { WeekView } from "@/components/week-view";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { SwitchField } from "@/components/ui/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { TimeInput, normalizeTime } from "@/components/ui/time-input";

const MIN_LIMIT_SECONDS = 60;
const MAX_LIMIT_SECONDS = 86_400;

/** "2026-12-24" as "24 Dec 2026", in the panel's own locale so it never depends on the browser's. */
function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`)
  );
}

/**
 * When the PC or one application may be used, and for how long. The weekly tab carries the daily
 * limit and the week as a grid you paint on - or type to the minute through a day's dialog - and
 * the second tab lists the special periods, which replace both on their dates.
 *
 * The limit saves the moment it is confirmed. The schedule is a draft until **Save schedule**:
 * painting is quick and easy to overshoot, so the grid changes nothing on the PC until the parent
 * says so. Neither endpoint carries the other's state, so neither can overwrite the other.
 *
 * `scheduleEndpoint` and `limitEndpoint` are API paths for `lib/api-client.ts`
 * (`/devices/{id}/schedule`, `/applications/{id}/limit`) - no `/api` or `/api/backend` prefix.
 */
export function InteractiveScheduleCard({
  scheduleEndpoint,
  limitEndpoint,
  schedule,
  periods,
  deviceId,
  deviceApplicationId = null,
  dailyLimitSeconds,
  scope,
  description,
}: {
  scheduleEndpoint: string;
  limitEndpoint: string;
  schedule: WeeklySchedule;
  periods: SpecialPeriod[];
  deviceId: string;
  deviceApplicationId?: string | null;
  dailyLimitSeconds: number | null;
  /** "the PC" or the application's name, for the sentences. */
  scope: string;
  description?: string;
}) {
  const refresh = useRefresh();
  const storedDraft = useMemo(() => scheduleToDraft(schedule), [schedule]);
  const storedSig = draftSignature(storedDraft);
  const [seenSig, setSeenSig] = useState(storedSig);
  const [baseSig, setBaseSig] = useState(storedSig);
  const [draft, setDraft] = useState<WeekDraft>(storedDraft);
  const [saving, setSaving] = useState(false);
  const [editingDay, setEditingDay] = useState<number | null>(null);
  const dirty = draftSignature(draft) !== baseSig;

  // The page refreshes itself on a timer. A schedule that changed underneath an untouched grid
  // replaces it; one that changed under a painting session leaves the draft alone. Comparing with
  // what was last *seen* from the server is what stops a save flashing the old week back.
  if (storedSig !== seenSig) {
    setSeenSig(storedSig);
    if (!dirty) {
      setDraft(storedDraft);
      setBaseSig(storedSig);
    }
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const activePeriod = periods.find(period => period.isActive);
  const configured = hasAnyRange(draft);
  const Scope = `${scope.charAt(0).toUpperCase()}${scope.slice(1)}`;

  async function saveSchedule() {
    if (hasOverlap(draft)) {
      toast.error("Time ranges cannot overlap, including overnight ranges that run into the next day.");
      return;
    }
    setSaving(true);
    try {
      await api.put(scheduleEndpoint, draftToSchedule(draft), { fallback: "The schedule could not be saved." });
      setBaseSig(draftSignature(draft));
      toast.success(configured ? "Schedule saved" : "Schedule cleared", {
        description: configured ? "It reaches the PC with the next sync." : `${Scope} can now be used at any time, within the daily limit.`,
      });
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setDraft(storedDraft);
    setBaseSig(storedSig);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Schedule and daily limit</CardTitle>
        <CardDescription>
          {description ?? `How long and when ${scope} may be used: every week, and differently on holidays or other dates you set.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="weekly">
          <TabsList>
            <TabsTab value="weekly">Weekly schedule</TabsTab>
            <TabsTab value="periods">
              Special periods
              {periods.length > 0 && (
                <span className="tabular rounded-full bg-primary-soft px-1.5 text-xs font-semibold text-primary">{periods.length}</span>
              )}
            </TabsTab>
          </TabsList>

          <TabsPanel value="weekly" className="grid gap-4">
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <Hourglass className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink-muted">Daily limit</p>
                  <p className="tabular text-base font-semibold text-ink">
                    {dailyLimitSeconds == null ? "No daily limit" : `${formatDuration(dailyLimitSeconds)} a day`}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {activePeriod ? `${activePeriod.name} is in force, so its own limit applies today.` : "Only active time counts; time spent idle does not."}
                  </p>
                </div>
              </div>
              <LimitDialog endpoint={limitEndpoint} dailyLimitSeconds={dailyLimitSeconds} scope={scope} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-pretty text-ink-secondary">
                {configured
                  ? `${Scope} can be used only inside the blue ranges. Drag on the grid to change them.`
                  : `No weekly schedule: ${scope} can be used at any time, within the daily limit. Drag on the grid or pick a starting point.`}
              </p>
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Schedule starting points">
              {schedulePresets.map(preset => (
                <Chip key={preset.id} title={preset.description} onClick={() => setDraft(preset.build())} disabled={saving}>
                  {preset.label}
                </Chip>
              ))}
            </div>

            <ScheduleGrid draft={draft} onChange={setDraft} onEditDay={setEditingDay} disabled={saving} />

            {dirty && (
              <div
                role="status"
                className={cn(
                  "flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between",
                  configured ? "border-primary-border bg-primary-soft" : "border-warn-border bg-warn-soft"
                )}
              >
                <p className="flex items-start gap-2 text-sm font-medium text-ink">
                  {!configured && <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />}
                  {configured
                    ? "You have unsaved schedule changes."
                    : `With every range removed there is no schedule at all: ${scope} will be usable at any time.`}
                </p>
                <div className="flex shrink-0 gap-2">
                  <Button variant="outline" onClick={discard} disabled={saving}>
                    Discard
                  </Button>
                  <Button onClick={saveSchedule} disabled={saving}>
                    {saving ? "Saving…" : "Save schedule"}
                  </Button>
                </div>
              </div>
            )}
          </TabsPanel>

          <TabsPanel value="periods">
            <SpecialPeriods
              deviceId={deviceId}
              deviceApplicationId={deviceApplicationId}
              periods={periods}
              schedule={storedDraft}
              dailyLimitSeconds={dailyLimitSeconds}
              scope={scope}
            />
          </TabsPanel>
        </Tabs>
      </CardContent>

      <DayDialog
        day={editingDay}
        draft={draft}
        onClose={() => setEditingDay(null)}
        onApply={next => {
          setDraft(next);
          setEditingDay(null);
        }}
      />
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// The precise dialog for one day

type TypedRange = { id: string; start: string; end: string };

/**
 * Every range of one day to the minute, with the option to copy them to other days at once. It
 * edits the draft, not the PC: closing it leaves **Save schedule** waiting on the card.
 */
function DayDialog({
  day,
  draft,
  onClose,
  onApply,
}: {
  day: number | null;
  draft: WeekDraft;
  onClose: () => void;
  onApply: (draft: WeekDraft) => void;
}) {
  return (
    <Dialog open={day !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent>
        {/* Keyed on the day, so every opening starts from the draft as it is now. */}
        {day !== null && <DayForm key={day} day={day} draft={draft} onClose={onClose} onApply={onApply} />}
      </DialogContent>
    </Dialog>
  );
}

function DayForm({ day, draft, onClose, onApply }: { day: number; draft: WeekDraft; onClose: () => void; onApply: (draft: WeekDraft) => void }) {
  const [ranges, setRanges] = useState<TypedRange[]>(() =>
    draft[day].map((range, index) => ({ id: `${day}-${index}`, start: formatMinutes(range.start), end: formatMinutes(range.end) }))
  );
  const [targets, setTargets] = useState<number[]>([day]);
  const [error, setError] = useState("");
  const [counter, setCounter] = useState(0);

  function update(id: string, patch: Partial<TypedRange>) {
    setRanges(current => current.map(range => (range.id === id ? { ...range, ...patch } : range)));
    setError("");
  }

  function toggleDay(index: number) {
    if (index === day) return;
    setTargets(current => (current.includes(index) ? current.filter(item => item !== index) : [...current, index]));
  }

  function chooseGroup(group: readonly number[]) {
    setTargets([...new Set([day, ...group])]);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed: Range[] = [];
    for (const range of ranges) {
      const start = normalizeTime(range.start);
      const end = normalizeTime(range.end);
      if (!start || !end) {
        setError("Enter a start and an end time, like 15:00, for every range.");
        return;
      }
      const startMinutes = parseClock(start)!;
      const endMinutes = parseClock(end)!;
      if (startMinutes === endMinutes && startMinutes !== 0) {
        setError("A range cannot start and end at the same time. For the whole day, use 00:00 to 00:00.");
        return;
      }
      parsed.push({ start: startMinutes, end: endMinutes });
    }
    const next = sameDay(draft, parsed, targets);
    if (hasOverlap(next)) {
      setError("Time ranges cannot overlap, including overnight ranges that run into the next day.");
      return;
    }
    onApply(next);
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{weekdays[day]}</DialogTitle>
        <DialogDescription>
          Allowed times to the minute. A range that ends earlier than it starts runs past midnight - 20:00 to 01:00 is one evening. With none, the day is closed.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="grid gap-2">
          {ranges.length === 0 && <p className="rounded-lg border border-dashed border-input px-3 py-4 text-center text-sm text-ink-muted">Closed all day.</p>}
          {ranges.map((range, index) => (
            <div key={range.id} className="flex items-center gap-2 text-sm text-ink-muted">
              <TimeInput className="w-24" aria-label={`Range ${index + 1} from`} value={range.start} onValueChange={value => update(range.id, { start: value })} />
              <span>to</span>
              <TimeInput className="w-24" aria-label={`Range ${index + 1} to`} value={range.end} onValueChange={value => update(range.id, { end: value })} />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove range ${index + 1}`}
                onClick={() => setRanges(current => current.filter(item => item.id !== range.id))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => {
              setCounter(value => value + 1);
              setRanges(current => [...current, { id: `new-${counter}`, start: current.at(-1)?.end ?? "15:00", end: "20:00" }]);
            }}
          >
            <Plus />
            Add range
          </Button>
        </div>

        <div className="grid gap-2 border-t border-border pt-4">
          <p className="text-sm font-medium text-ink">Apply to</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days to apply to">
            {weekdays.map((name, index) => (
              <Chip key={name} selected={targets.includes(index)} onClick={() => toggleDay(index)} className="h-8 px-3" aria-label={name}>
                {name.slice(0, 3)}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => chooseGroup(dayGroups.weekdays)}>
              Weekdays
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => chooseGroup(dayGroups.weekend)}>
              Weekend
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => chooseGroup(dayGroups.everyDay)}>
              Every day
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">{targets.length > 1 ? `Apply to ${targets.length} days` : "Apply"}</Button>
      </DialogFooter>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Daily limit

/** On/off, hours and minutes, with the common answers as chips. `seconds` is null while off. */
function useLimitFields(initialSeconds: number | null) {
  const fallback = initialSeconds ?? 7200;
  const [enabled, setEnabled] = useState(initialSeconds != null);
  const [hours, setHours] = useState(String(Math.floor(fallback / 3600)));
  const [minutes, setMinutes] = useState(String(Math.floor((fallback % 3600) / 60)));
  const total = Number(hours || 0) * 3600 + Number(minutes || 0) * 60;
  return {
    enabled,
    hours,
    minutes,
    seconds: enabled ? total : null,
    valid: !enabled || (total >= MIN_LIMIT_SECONDS && total <= MAX_LIMIT_SECONDS),
    setEnabled,
    setHours,
    setMinutes,
    set(seconds: number | null) {
      if (seconds == null) {
        setEnabled(false);
        return;
      }
      setEnabled(true);
      setHours(String(Math.floor(seconds / 3600)));
      setMinutes(String(Math.floor((seconds % 3600) / 60)));
    },
  };
}

const limitChips: { label: string; seconds: number | null }[] = [
  { label: "No limit", seconds: null },
  { label: "30m", seconds: 1800 },
  { label: "1h", seconds: 3600 },
  { label: "2h", seconds: 7200 },
  { label: "3h", seconds: 10800 },
  { label: "4h", seconds: 14400 },
];

function LimitFields({ fields, idPrefix }: { fields: ReturnType<typeof useLimitFields>; idPrefix: string }) {
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Common limits">
        {limitChips.map(chip => (
          <Chip key={chip.label} selected={chip.seconds === fields.seconds} onClick={() => fields.set(chip.seconds)}>
            {chip.label}
          </Chip>
        ))}
      </div>
      <div className="grid max-w-xs grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-hours`}>Hours</Label>
          <Input
            id={`${idPrefix}-hours`}
            type="number"
            inputMode="numeric"
            min={0}
            max={24}
            disabled={!fields.enabled}
            value={fields.hours}
            onChange={event => fields.setHours(event.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-minutes`}>Minutes</Label>
          <Input
            id={`${idPrefix}-minutes`}
            type="number"
            inputMode="numeric"
            min={0}
            max={59}
            disabled={!fields.enabled}
            value={fields.minutes}
            onChange={event => fields.setMinutes(event.target.value)}
          />
        </div>
      </div>
      {!fields.valid && <p className="text-sm text-bad">Set a limit between 1 minute and 24 hours.</p>}
    </div>
  );
}

/** The limit on its own: on or off, and how long. Saved through its own endpoint at once. */
function LimitDialog({ endpoint, dailyLimitSeconds, scope }: { endpoint: string; dailyLimitSeconds: number | null; scope: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" className="shrink-0" onClick={() => setOpen(true)}>
        <Pencil />
        Edit limit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {/* Mounted only while open, so every opening starts from the limit as it is now. */}
          {open && <LimitForm endpoint={endpoint} dailyLimitSeconds={dailyLimitSeconds} scope={scope} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function LimitForm({ endpoint, dailyLimitSeconds, scope, onDone }: { endpoint: string; dailyLimitSeconds: number | null; scope: string; onDone: () => void }) {
  const refresh = useRefresh();
  const fields = useLimitFields(dailyLimitSeconds);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!fields.valid) return;
    setBusy(true);
    try {
      await api.put(endpoint, { dailyLimitSeconds: fields.seconds }, { fallback: "The limit could not be saved." });
      toast.success(fields.seconds == null ? "Daily limit removed" : `Daily limit set to ${formatDuration(fields.seconds)}`);
      onDone();
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>Daily limit</DialogTitle>
        <DialogDescription>
          How much active time {scope} gets each day. When it runs out, {scope === "the PC" ? "Windows signs the child out" : "it closes"} after a warning.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <LimitFields fields={fields} idPrefix="limit" />
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !fields.valid}>
          {busy ? "Saving…" : "Save limit"}
        </Button>
      </DialogFooter>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Special periods

function describeWindows(schedule: WeeklySchedule) {
  const draft = scheduleToDraft(schedule);
  if (!hasAnyRange(draft)) return "Any time";
  const first = draft[0].map(describeRange).join(", ");
  const same = first !== "" && draft.every(ranges => ranges.map(describeRange).join(", ") === first);
  return same ? `Every day ${first}` : "Own hours each day";
}

function SpecialPeriods({
  deviceId,
  deviceApplicationId,
  periods,
  schedule,
  dailyLimitSeconds,
  scope,
}: {
  deviceId: string;
  deviceApplicationId: string | null;
  periods: SpecialPeriod[];
  /** The weekly schedule a new period starts from, so only the difference has to be entered. */
  schedule: WeekDraft;
  dailyLimitSeconds: number | null;
  scope: string;
}) {
  const [editing, setEditing] = useState<SpecialPeriod | "new" | null>(null);
  const [removing, setRemoving] = useState<SpecialPeriod | null>(null);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-pretty text-ink-secondary">
          Holidays, trips and other dates when {scope} follows a different schedule and daily limit. Afterwards the weekly rules come back on their own.
        </p>
        <Button onClick={() => setEditing("new")}>
          <Plus />
          Add special period
        </Button>
      </div>

      {periods.length === 0 && (
        <p className="rounded-xl border border-dashed border-input px-4 py-8 text-center text-sm text-ink-muted">No special periods coming up.</p>
      )}

      <ul className="grid gap-3">
        {periods.map(period => {
          const week = scheduleToDraft(period.schedule);
          const hasHours = hasAnyRange(week);
          return (
            <li key={period.id} className="rounded-xl border border-border bg-white p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <CalendarRange className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                      {period.name}
                      {period.isActive && (
                        <Badge variant="ok" dot>
                          Active now
                        </Badge>
                      )}
                    </p>
                    <p className="tabular text-sm text-ink-secondary">
                      {period.startDate === period.endDate ? formatDate(period.startDate) : `${formatDate(period.startDate)} – ${formatDate(period.endDate)}`}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">{describeWindows(period.schedule)}</Badge>
                      <Badge variant={period.dailyLimitSeconds == null ? "idle" : "brand"}>
                        {period.dailyLimitSeconds == null ? "No daily limit" : `${formatDuration(period.dailyLimitSeconds)} daily`}
                      </Badge>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${period.name}`} onClick={() => setEditing(period)}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${period.name}`} onClick={() => setRemoving(period)}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
              {/* A holiday whose days differ is easier to read as the week than as a sentence. */}
              {hasHours && describeWindows(period.schedule) === "Own hours each day" && (
                <WeekView schedule={period.schedule} className="mt-3 sm:pl-12" />
              )}
            </li>
          );
        })}
      </ul>

      <Dialog open={editing !== null} onOpenChange={open => !open && setEditing(null)}>
        <DialogContent size="lg">
          {editing !== null && (
            <PeriodForm
              key={editing === "new" ? "new" : editing.id}
              deviceId={deviceId}
              deviceApplicationId={deviceApplicationId}
              weekly={schedule}
              weeklyLimit={dailyLimitSeconds}
              period={editing === "new" ? undefined : editing}
              onDone={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <RemovePeriod period={removing} onClose={() => setRemoving(null)} />
    </div>
  );
}

function RemovePeriod({ period, onClose }: { period: SpecialPeriod | null; onClose: () => void }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!period) return;
    setBusy(true);
    try {
      await api.delete(`/special-periods/${period.id}`, { fallback: "The period could not be removed." });
      toast.success(`${period.name} removed`);
      refresh();
    } catch (failure) {
      // Already gone is what was asked for; the refresh takes the row away.
      if (failure instanceof ApiError && failure.status === 404) refresh();
      else toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={period !== null} onOpenChange={open => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {period?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {period?.isActive
              ? "It is in force now, so the weekly schedule and daily limit apply again from the next sync."
              : "Those dates will follow the weekly schedule and daily limit."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={remove}>
            Remove period
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Adds a period, or edits `period` when one is given. A new period starts from the weekly rules as
 * they are now, so only what differs has to be entered; an existing one opens on what it says.
 */
function PeriodForm({
  deviceId,
  deviceApplicationId,
  weekly,
  weeklyLimit,
  period,
  onDone,
}: {
  deviceId: string;
  deviceApplicationId: string | null;
  weekly: WeekDraft;
  weeklyLimit: number | null;
  period?: SpecialPeriod;
  onDone: () => void;
}) {
  const refresh = useRefresh();
  const [name, setName] = useState(period?.name ?? "");
  const [startDate, setStartDate] = useState(period?.startDate ?? "");
  const [endDate, setEndDate] = useState(period?.endDate ?? "");
  const [draft, setDraft] = useState<WeekDraft>(() => (period ? scheduleToDraft(period.schedule) : weekly));
  const fields = useLimitFields(period ? period.dailyLimitSeconds : weeklyLimit);
  const [sameFrom, setSameFrom] = useState("12:00");
  const [sameTo, setSameTo] = useState("15:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function applySameHours() {
    const from = normalizeTime(sameFrom);
    const to = normalizeTime(sameTo);
    if (!from || !to || from === to) {
      setError("Enter a start and an end time that differ, like 12:00 and 15:00.");
      return;
    }
    setError("");
    setDraft(sameDay(draft, [{ start: parseClock(from)!, end: parseClock(to)! }], [...dayGroups.everyDay]));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!name.trim()) return setError("Give the period a name.");
    if (!startDate || !endDate) return setError("Choose the first and last day of the period.");
    if (endDate < startDate) return setError("The period must end on or after the day it starts.");
    if (hasOverlap(draft)) return setError("Time ranges cannot overlap, including overnight ranges that run into the next day.");
    if (!fields.valid) return setError("Set a limit between 1 minute and 24 hours.");
    setBusy(true);
    try {
      const contents = {
        name: name.trim(),
        startDate,
        endDate,
        schedule: draftToSchedule(draft),
        dailyLimitSeconds: fields.seconds,
      };
      if (period) await api.put(`/special-periods/${period.id}`, contents, { fallback: "The period could not be saved." });
      else await api.post("/special-periods", { deviceId, deviceApplicationId, ...contents }, { fallback: "The period could not be saved." });
      toast.success(period ? `${contents.name} saved` : `${contents.name} added`, { description: "It reaches the PC with the next sync." });
      onDone();
      refresh();
    } catch (failure) {
      const message = describeApiError(failure);
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex min-h-0 flex-col">
      <DialogHeader>
        <DialogTitle>{period ? `Edit ${period.name}` : "Add a special period"}</DialogTitle>
        <DialogDescription>On these dates the schedule and daily limit below replace the weekly ones.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="grid gap-4">
          <div className="grid max-w-sm gap-1.5">
            <Label htmlFor="period-name">Name</Label>
            <Input id="period-name" maxLength={100} placeholder="Winter holidays" value={name} onChange={event => setName(event.target.value)} />
          </div>
          <div className="grid max-w-sm grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="period-start">First day</Label>
              <Input id="period-start" type="date" value={startDate} onChange={event => setStartDate(event.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="period-end">Last day</Label>
              <Input id="period-end" type="date" min={startDate || undefined} value={endDate} onChange={event => setEndDate(event.target.value)} />
            </div>
          </div>
        </div>

        <div className="grid gap-3">
          <div>
            <p className="text-sm font-medium text-ink">Schedule during the period</p>
            <p className="text-xs text-pretty text-ink-muted">
              {period ? "The hours this period follows." : "Starts from the weekly schedule."} Leave every day closed to allow any time.
            </p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Schedule starting points">
            {schedulePresets.map(preset => (
              <Chip key={preset.id} title={preset.description} onClick={() => setDraft(preset.build())}>
                {preset.label}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-background p-3">
            <div className="grid gap-1.5">
              <Label htmlFor="period-same-from">Same hours every day</Label>
              <div className="flex items-center gap-2 text-sm text-ink-muted">
                <TimeInput id="period-same-from" className="w-24" aria-label="From" value={sameFrom} onValueChange={setSameFrom} />
                <span>to</span>
                <TimeInput className="w-24" aria-label="To" value={sameTo} onValueChange={setSameTo} />
              </div>
            </div>
            <Button type="button" variant="outline" onClick={applySameHours}>
              Apply to every day
            </Button>
          </div>
          <ScheduleGrid draft={draft} onChange={setDraft} />
        </div>

        <div className="grid gap-3">
          <SwitchField
            title="Daily limit during the period"
            description="Replaces the regular daily limit on these dates. Turn it off for no limit at all."
            checked={fields.enabled}
            onCheckedChange={fields.setEnabled}
          />
          <LimitFields fields={fields} idPrefix="period-limit" />
          <p className="text-xs text-ink-muted">Extra time you give or approve on a day in the period is added on top, as usual.</p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : period ? "Save period" : "Add period"}
        </Button>
      </DialogFooter>
    </form>
  );
}
