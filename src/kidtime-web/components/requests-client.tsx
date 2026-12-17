"use client";

import { useState } from "react";
import Link from "next/link";
import { AppWindow, Check, CircleCheck, Clock, HandHelping, MonitorCog, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError, api, describeApiError } from "@/lib/api-client";
import { formatDuration } from "@/lib/format";
import { useRefresh } from "@/lib/use-refresh";
import type { TimeExtensionRequest } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Slider } from "@/components/ui/slider";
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

/** A request with its relative time already worked out on the server, so both renders agree. */
export type RequestRow = TimeExtensionRequest & { ago: string };

// The same stops the child's slider has, so an approval is always an amount they could have
// asked for and there is nothing between the marks to negotiate over.
const MINIMUM_MINUTES = 5;
const MAXIMUM_MINUTES = 30;
const STEP_MINUTES = 5;
const TICKS = Array.from({ length: (MAXIMUM_MINUTES - MINIMUM_MINUTES) / STEP_MINUTES + 1 }, (_, index) => MINIMUM_MINUTES + index * STEP_MINUTES);
const PRESETS = [10, 15, 30];

const clampToStep = (minutes: number) =>
  Math.min(MAXIMUM_MINUTES, Math.max(MINIMUM_MINUTES, Math.round(minutes / STEP_MINUTES) * STEP_MINUTES));

/** What the request is about, linked to where its rules live. */
function Scope({ request }: { request: RequestRow }) {
  const Icon = request.isPc ? MonitorCog : AppWindow;
  const href = request.isPc || !request.deviceApplicationId ? `/devices/${request.deviceId}` : `/applications/${request.deviceApplicationId}`;
  return (
    <Link
      href={href}
      className="inline-flex max-w-full items-center gap-1.5 rounded-md text-sm font-medium text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
      <span className="truncate">{request.isPc ? "PC screen time" : request.displayName}</span>
    </Link>
  );
}

/**
 * One question waiting on the parent. The slider starts on what the child asked for, so "yes, but
 * twenty minutes" is one drag and one click rather than a conversation.
 */
function PendingRequest({ request }: { request: RequestRow }) {
  const refresh = useRefresh();
  const [minutes, setMinutes] = useState(clampToStep(request.requestedMinutes));
  const [busy, setBusy] = useState(false);

  async function decide(approved: boolean) {
    setBusy(true);
    try {
      await api.post(
        `/time-extensions/${request.id}/decision`,
        approved ? { approved: true, minutes } : { approved: false },
        { fallback: "The decision could not be saved." }
      );
      const what = request.isPc ? "PC screen time" : request.displayName;
      toast.success(approved ? `Gave ${formatDuration(minutes * 60)} for ${what}` : `Declined the request for ${what}`, {
        description: "The PC hears the answer with its next sync and the child is told once.",
      });
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-primary-border">
      <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-center lg:gap-8">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Clock aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-base font-semibold text-ink">
              Asks for <span className="tabular">{formatDuration(request.requestedMinutes * 60)}</span> more
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <Scope request={request} />
              <span aria-hidden="true" className="text-ink-muted">
                ·
              </span>
              <span className="text-sm text-ink-secondary">{request.deviceName}</span>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">{request.ago}</p>
          </div>
        </div>

        <div className="grid gap-3">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium text-ink-muted">Give</span>
            <span className="tabular text-lg font-semibold text-ink">{formatDuration(minutes * 60)}</span>
          </div>
          <Slider
            min={MINIMUM_MINUTES}
            max={MAXIMUM_MINUTES}
            step={STEP_MINUTES}
            ticks={TICKS}
            value={minutes}
            onValueChange={value => setMinutes(clampToStep(value))}
            disabled={busy}
            aria-label={`Minutes to give for ${request.isPc ? "PC screen time" : request.displayName}`}
          />
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick amounts">
            {PRESETS.map(preset => (
              <Chip key={preset} selected={minutes === preset} disabled={busy} onClick={() => setMinutes(preset)}>
                {preset}m
              </Chip>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => decide(true)} disabled={busy}>
              <Check />
              Approve {minutes}m
            </Button>
            <Button variant="outline" onClick={() => decide(false)} disabled={busy}>
              <X />
              Deny
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Takes back extra time that was given. The minutes come off today's limit and any block it held
 * open closes again with the next sync. Only a grant can be taken back: a refusal is remembered on
 * the PC itself, so removing one here would not let the child ask again.
 */
function RevokeGrant({ request }: { request: RequestRow }) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const scope = request.isPc ? "PC screen time" : request.displayName;

  async function revoke() {
    setBusy(true);
    try {
      await api.delete(`/time-extensions/${request.id}`, { fallback: "The extra time could not be taken back." });
      toast.success(`Took back ${formatDuration(request.grantedMinutes * 60)}`, {
        description: `${scope} loses it with the next sync.`,
      });
      setOpen(false);
      refresh();
    } catch (failure) {
      // Already gone - another tab, or the same click twice - is the outcome that was asked for.
      if (failure instanceof ApiError && failure.status === 404) {
        setOpen(false);
        refresh();
      } else {
        toast.error(describeApiError(failure));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} disabled={busy}>
        <Undo2 />
        Revoke
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Take back {formatDuration(request.grantedMinutes * 60)}?</AlertDialogTitle>
            <AlertDialogDescription>
              {scope} on {request.deviceName} loses the extra time with the next sync. If it was blocked or outside its schedule, it closes
              again with the usual warning.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={revoke}>
              {busy ? "Taking back…" : "Take back"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function OutcomeBadge({ request }: { request: RequestRow }) {
  if (request.status === "Denied") return <Badge variant="bad">Denied</Badge>;
  if (request.initiatedByParent) return <Badge variant="brand">Given by parent</Badge>;
  return <Badge variant="ok">Approved</Badge>;
}

function HistoryRow({ request }: { request: RequestRow }) {
  const approved = request.status === "Approved";
  return (
    <li className="grid gap-3 px-(--pad-card) py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Scope request={request} />
          <span aria-hidden="true" className="text-ink-muted">
            ·
          </span>
          <span className="text-sm text-ink-secondary">{request.deviceName}</span>
        </div>
        <p className="tabular mt-0.5 text-xs text-ink-muted">
          {request.initiatedByParent
            ? "Given without being asked"
            : `Asked for ${formatDuration(request.requestedMinutes * 60)}`}
          {" · "}
          {request.localDate}
          {" · "}
          {request.ago}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <OutcomeBadge request={request} />
        {approved && <span className="tabular text-sm font-semibold text-ink">+{formatDuration(request.grantedMinutes * 60)}</span>}
        {approved && <RevokeGrant request={request} />}
      </div>
    </li>
  );
}

/** Waiting for an answer first, then what has already been decided. */
export function RequestsClient({ requests }: { requests: RequestRow[] }) {
  const pending = requests.filter(request => request.status === "Pending");
  const decided = requests.filter(request => request.status !== "Pending");

  if (requests.length === 0) {
    return (
      <EmptyState
        icon={<Clock />}
        title="No requests yet"
        description="A request appears here as soon as a child asks for extra time on an enrolled PC. You can also give time without being asked."
      />
    );
  }

  return (
    <div className="grid gap-8">
      <section aria-labelledby="waiting-heading" className="grid gap-3">
        <div className="flex items-center gap-2">
          <h2 id="waiting-heading" className="text-base font-semibold text-ink">
            Waiting for your answer
          </h2>
          {pending.length > 0 && <Badge variant="brand">{pending.length}</Badge>}
        </div>
        {pending.length === 0 ? (
          <EmptyState
            icon={<CircleCheck />}
            title="All caught up"
            description="Nothing is waiting on you right now."
            className="py-8"
          />
        ) : (
          pending.map(request => <PendingRequest key={request.id} request={request} />)
        )}
      </section>

      {decided.length > 0 && (
        <section aria-labelledby="history-heading" className="grid gap-3">
          <div className="flex items-center gap-2">
            <h2 id="history-heading" className="text-base font-semibold text-ink">
              Recent history
            </h2>
            <HandHelping aria-hidden="true" className="size-4 text-ink-muted" />
          </div>
          <Card>
            <ul className="divide-y divide-border">
              {decided.map(request => (
                <HistoryRow key={request.id} request={request} />
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}
