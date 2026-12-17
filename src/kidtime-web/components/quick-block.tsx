"use client";

import { useState } from "react";
import { LockKeyhole, UnlockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { api, describeApiError } from "@/lib/api-client";
import { useRefresh } from "@/lib/use-refresh";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Duration = { id: string; label: string; minutes: number | null; hint: string };

/**
 * Blocks the PC now, or lets the child back in with one click. Blocking asks how long, because
 * "until I unblock" is the dangerous default: a block nobody remembers is the one a child is
 * still locked out by next week.
 *
 * "Until tomorrow" is measured from the PC's own clock (`nowMinuteOfDay`, which the server
 * works out in the device's timezone) - the panel never converts a timezone itself.
 */
export function QuickBlock({
  deviceId,
  blocked,
  nowMinuteOfDay,
  size = "md",
}: {
  deviceId: string;
  blocked: boolean;
  /** Where the PC's clock stands, in minutes from its midnight. Enables "Until tomorrow". */
  nowMinuteOfDay?: number | null;
  size?: "sm" | "md" | "lg";
}) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("indefinite");
  const [busy, setBusy] = useState(false);

  const durations: Duration[] = [
    { id: "indefinite", label: "Until I unblock", minutes: null, hint: "Stays blocked until you lift it" },
    { id: "30", label: "30 minutes", minutes: 30, hint: "Lifts itself" },
    { id: "60", label: "1 hour", minutes: 60, hint: "Lifts itself" },
    { id: "120", label: "2 hours", minutes: 120, hint: "Lifts itself" },
    ...(nowMinuteOfDay != null
      ? [{ id: "tomorrow", label: "Until tomorrow", minutes: Math.max(1, 1440 - nowMinuteOfDay), hint: "Until midnight on the PC's clock" }]
      : []),
  ];
  const selected = durations.find(item => item.id === choice) ?? durations[0];

  async function unblock() {
    setBusy(true);
    try {
      await api.post(`/devices/${deviceId}/unblock`, undefined, { fallback: "The PC could not be unblocked." });
      toast.success("PC unblocked", { description: "The child can use it again after the next sync." });
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function block() {
    setBusy(true);
    try {
      await api.post(`/devices/${deviceId}/block`, selected.minutes == null ? {} : { minutes: selected.minutes }, {
        fallback: "The PC could not be blocked.",
      });
      toast.success("PC blocked", { description: `${selected.label}. The child gets a countdown, then is signed out.` });
      setOpen(false);
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  if (blocked) {
    return (
      <Button variant="outline" size={size} onClick={unblock} disabled={busy}>
        <UnlockKeyhole />
        {busy ? "Unblocking…" : "Unblock PC"}
      </Button>
    );
  }

  return (
    <>
      <Button
        variant="soft-danger"
        size={size}
        onClick={() => {
          setChoice("indefinite");
          setOpen(true);
        }}
      >
        <LockKeyhole />
        Block PC
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Block this PC</DialogTitle>
            <DialogDescription>The child sees a countdown for up to a minute, then Windows signs them out.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div role="radiogroup" aria-label="How long to block" className="grid gap-2">
              {durations.map(item => {
                const active = item.id === selected.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setChoice(item.id)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "border-primary bg-primary-soft" : "border-border bg-white hover:bg-background"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-full border-2",
                        active ? "border-primary" : "border-input"
                      )}
                    >
                      {active && <span className="size-2 rounded-full bg-primary" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink">{item.label}</span>
                      <span className="block text-xs text-ink-muted">{item.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={block} disabled={busy}>
              <LockKeyhole />
              {busy ? "Blocking…" : "Block PC"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
