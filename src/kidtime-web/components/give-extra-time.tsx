"use client";

import { useState } from "react";
import { TimerReset } from "lucide-react";
import { toast } from "sonner";
import { api, describeApiError } from "@/lib/api-client";
import { formatDuration } from "@/lib/format";
import { useRefresh } from "@/lib/use-refresh";
import type { ExtraTimeTarget } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Slider } from "@/components/ui/slider";

// Wider than the child's 5-30 slider: a parent giving time unasked is deciding, not answering a
// question, and an afternoon that ran long may want an hour or two. The server bounds it at four.
const MINIMUM_MINUTES = 5;
const MAXIMUM_MINUTES = 120;
const STEP_MINUTES = 5;
const DEFAULT_MINUTES = 15;
const presets = [
  { minutes: 15, label: "+15m" },
  { minutes: 30, label: "+30m" },
  { minutes: 45, label: "+45m" },
  { minutes: 60, label: "+60m" },
  { minutes: 120, label: "+2h" },
];

/**
 * Gives extra time without waiting to be asked. It lands exactly like an approved request: the
 * minutes are added to today's limit, a block or closed schedule opens for that long from now, and
 * the child is told once. With more than one target the dialog lets the parent pick which; with
 * one it simply says what the time is for.
 */
export function GiveExtraTime({
  targets,
  variant = "outline",
  size = "md",
  label = "Give extra time",
}: {
  targets: ExtraTimeTarget[];
  variant?: "outline" | "primary" | "secondary";
  size?: "sm" | "md" | "lg";
  label?: string;
}) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [targetIndex, setTargetIndex] = useState(0);
  const [minutes, setMinutes] = useState(DEFAULT_MINUTES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (targets.length === 0) return null;
  const target = targets[Math.min(targetIndex, targets.length - 1)];

  function changeOpen(next: boolean) {
    setOpen(next);
    if (next) {
      setMinutes(DEFAULT_MINUTES);
      setTargetIndex(0);
      setError(null);
    }
  }

  async function give() {
    setBusy(true);
    setError(null);
    try {
      await api.post("/time-extensions/grant", {
        deviceId: target.deviceId,
        deviceApplicationId: target.deviceApplicationId,
        minutes,
      }, { fallback: "The extra time could not be given." });
      toast.success(`Gave ${formatDuration(minutes * 60)} to ${target.label}`, {
        description: "The PC picks it up with its next sync and the child is told once.",
      });
      setOpen(false);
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
    <>
      <Button variant={variant} size={size} onClick={() => changeOpen(true)}>
        <TimerReset />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Give extra time</DialogTitle>
            <DialogDescription>
              Added to today&apos;s limit. If the PC or app is blocked or outside its schedule, it opens for this long from now. Ends at midnight.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {targets.length > 1 ? (
              <div className="grid gap-1.5">
                <Label htmlFor="extra-time-target">For</Label>
                <NativeSelect id="extra-time-target" value={targetIndex} onChange={event => setTargetIndex(Number(event.target.value))}>
                  {targets.map((item, index) => (
                    <option key={`${item.deviceId}-${item.deviceApplicationId ?? "pc"}`} value={index}>
                      {item.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : (
              <p className="rounded-lg border border-primary-border bg-primary-soft px-3 py-2 text-sm font-medium text-primary">{target.label}</p>
            )}

            <div className="flex flex-wrap gap-2" role="group" aria-label="Quick amounts">
              {presets.map(preset => (
                <Chip key={preset.minutes} selected={minutes === preset.minutes} disabled={busy} onClick={() => setMinutes(preset.minutes)}>
                  {preset.label}
                </Chip>
              ))}
            </div>

            <div>
              <div className="mb-1 flex items-baseline justify-between">
                <span className="text-xs font-medium text-ink-muted">Minutes</span>
                <span className="tabular text-lg font-semibold text-ink">{formatDuration(minutes * 60)}</span>
              </div>
              <Slider
                min={MINIMUM_MINUTES}
                max={MAXIMUM_MINUTES}
                step={STEP_MINUTES}
                value={minutes}
                onValueChange={value => setMinutes(value)}
                disabled={busy}
                aria-label="Minutes to give"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-bad">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={give} disabled={busy}>
              {busy ? "Sending…" : `Give ${formatDuration(minutes * 60)}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
