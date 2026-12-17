"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppWindow, Check, ChevronDown, CircleX, Cog, Copy, Eye, EyeOff, ShieldCheck, Trash2, TriangleAlert, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { api, describeApiError } from "@/lib/api-client";
import { useRefresh } from "@/lib/use-refresh";
import type { DiagnosticEvent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge, toneStyles } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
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

/** A report with its times already formatted on the server, so the server's render and the browser's agree. */
export type DiagnosticRow = DiagnosticEvent & { firstSeen: string; lastSeen: string; lastAgo: string };

const severities: Record<string, { icon: LucideIcon; tone: keyof typeof toneStyles }> = {
  Fatal: { icon: CircleX, tone: "bad" },
  Error: { icon: TriangleAlert, tone: "bad" },
  Warning: { icon: TriangleAlert, tone: "warn" },
};

const components: Record<string, LucideIcon> = {
  ControlService: Cog,
  SessionAgent: AppWindow,
};

function diagnosticsHref(deviceId: string | undefined, includeResolved: boolean) {
  const query = new URLSearchParams();
  if (deviceId) query.set("deviceId", deviceId);
  if (includeResolved) query.set("resolved", "1");
  return `/diagnostics${query.size ? `?${query}` : ""}`;
}

/** Show or hide what has been handled, and handle everything still open in one go. */
export function DiagnosticsActions({
  deviceId,
  includeResolved,
  unresolved,
}: {
  deviceId?: string;
  includeResolved: boolean;
  unresolved: number;
}) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);

  async function resolveAll() {
    setBusy(true);
    try {
      await api.post<{ resolved: number }>(`/diagnostics/resolve${deviceId ? `?deviceId=${deviceId}` : ""}`, undefined, {
        fallback: "The reports could not be marked handled.",
      });
      toast.success(`Marked ${unresolved} ${unresolved === 1 ? "report" : "reports"} handled`, {
        description: "A fault that happens again reopens its row and raises its count.",
      });
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" nativeButton={false} render={<Link href={diagnosticsHref(deviceId, !includeResolved)} />}>
        {includeResolved ? <EyeOff /> : <Eye />}
        {includeResolved ? "Hide handled" : "Show handled"}
      </Button>
      {unresolved > 0 && (
        <Button onClick={resolveAll} disabled={busy}>
          <Check />
          {busy ? "Marking…" : "Mark all handled"}
        </Button>
      )}
    </>
  );
}

/** One chip per PC, so a noisy machine can be looked at on its own. Only drawn where there is a choice. */
export function DiagnosticsDeviceFilter({
  devices,
  deviceId,
  includeResolved,
}: {
  devices: { id: string; name: string }[];
  deviceId?: string;
  includeResolved: boolean;
}) {
  const router = useRouter();
  if (devices.length < 2) return null;
  return (
    <div className="no-scrollbar -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter by PC">
      <Chip selected={!deviceId} onClick={() => router.push(diagnosticsHref(undefined, includeResolved))}>
        All PCs
      </Chip>
      {devices.map(device => (
        <Chip key={device.id} selected={deviceId === device.id} onClick={() => router.push(diagnosticsHref(device.id, includeResolved))}>
          {device.name}
        </Chip>
      ))}
    </div>
  );
}

function reportText(event: DiagnosticRow) {
  return [
    `${event.severity} · ${event.component} · ${event.deviceName}${event.agentVersion ? ` · v${event.agentVersion}` : ""}`,
    event.message,
    event.exceptionType,
    `Seen ${event.occurrenceCount} ${event.occurrenceCount === 1 ? "time" : "times"}, first ${event.firstSeen}, last ${event.lastSeen}`,
    event.detail,
  ]
    .filter(Boolean)
    .join("\n");
}

function DiagnosticCard({ event }: { event: DiagnosticRow }) {
  const refresh = useRefresh();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const severity = severities[event.severity] ?? severities.Error;
  const SeverityIcon = severity.icon;
  const ComponentIcon = components[event.component] ?? Cog;
  const handled = event.resolvedAtUtc != null;
  const panelId = `fault-${event.id}`;

  async function resolve() {
    setBusy(true);
    try {
      await api.post(`/diagnostics/${event.id}/resolve`, undefined, { fallback: "The report could not be marked handled." });
      toast.success("Marked as handled");
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/diagnostics/${event.id}`, { fallback: "The report could not be deleted." });
      toast.success("Report deleted");
      setConfirmDelete(false);
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(reportText(event));
      toast.success("Details copied");
    } catch {
      toast.error("The browser would not let this page copy. Select the text and copy it by hand.");
    }
  }

  return (
    <Card className={cn(handled && "bg-background")}>
      <CardContent className="grid gap-3">
        <div className="flex items-start gap-3">
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border", handled ? toneStyles.idle : toneStyles[severity.tone])}>
            <SeverityIcon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className={cn("text-sm font-semibold break-words text-ink", handled && "text-ink-secondary")}>{event.message}</p>
            {event.exceptionType && <p className="mt-0.5 font-mono text-xs break-all text-ink-muted">{event.exceptionType}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge variant={severity.tone} dot>
                {event.severity}
              </Badge>
              <Badge variant="outline">
                <ComponentIcon aria-hidden="true" />
                {event.component}
              </Badge>
              {event.occurrenceCount > 1 && (
                <Badge variant="outline" aria-label={`${event.occurrenceCount} times`}>
                  ×{event.occurrenceCount}
                </Badge>
              )}
              {event.agentVersion && <Badge variant="outline">v{event.agentVersion}</Badge>}
              {handled && (
                <Badge variant="ok">
                  <Check aria-hidden="true" />
                  Handled
                </Badge>
              )}
            </div>
            <p className="tabular mt-2 text-xs text-ink-muted">
              <Link href={`/devices/${event.deviceId}`} className="rounded-sm font-medium text-ink-secondary outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">
                {event.deviceName}
              </Link>
              {" · "}Last seen {event.lastAgo}
              {event.occurrenceCount > 1 && ` · first ${event.firstSeen}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {event.detail && (
            <Button variant="ghost" size="sm" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(value => !value)}>
              <ChevronDown className={cn("transition-transform", expanded && "rotate-180")} />
              {expanded ? "Hide details" : "Details"}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={copy}>
            <Copy />
            Copy details
          </Button>
          <span className="flex-1" />
          {!handled && (
            <Button variant="outline" size="sm" onClick={resolve} disabled={busy}>
              <Check />
              Mark handled
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Delete this report" onClick={() => setConfirmDelete(true)} disabled={busy}>
            <Trash2 />
          </Button>
        </div>

        {expanded && event.detail && (
          <pre
            id={panelId}
            tabIndex={0}
            className="max-h-96 overflow-auto rounded-xl border border-border bg-background p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink-secondary outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {event.detail}
          </pre>
        )}
      </CardContent>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this report?</AlertDialogTitle>
            <AlertDialogDescription>
              It is removed from the log for good. If the same fault happens again, it appears as a new report.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={remove}>
              {busy ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

export function DiagnosticsList({ events, includeResolved }: { events: DiagnosticRow[]; includeResolved: boolean }) {
  if (events.length === 0) {
    return (
      <EmptyState
        icon={<ShieldCheck />}
        title="No faults reported"
        description={
          includeResolved
            ? "No PC has reported an error yet."
            : "Nothing needs attention. Handled reports are hidden."
        }
      />
    );
  }
  return (
    <ul className="grid gap-3">
      {events.map(event => (
        <li key={event.id}>
          <DiagnosticCard event={event} />
        </li>
      ))}
    </ul>
  );
}
