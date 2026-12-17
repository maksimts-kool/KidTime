import type { Metadata } from "next";
import { backendFetch } from "@/lib/backend";
import { formatSeen } from "@/lib/format";
import type { DeviceSummary, DiagnosticEvent } from "@/lib/types";
import { DiagnosticsActions, DiagnosticsDeviceFilter, DiagnosticsList } from "@/components/diagnostics-client";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Error log" };

/** A named locale with UTC spelled out, so the server's render and the browser's cannot disagree. */
function formatInstant(value: string) {
  return `${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value))} UTC`;
}

export default async function DiagnosticsPage({ searchParams }: { searchParams: Promise<{ deviceId?: string; resolved?: string }> }) {
  const { deviceId, resolved } = await searchParams;
  const includeResolved = resolved === "1";
  const query = new URLSearchParams();
  if (deviceId) query.set("deviceId", deviceId);
  if (includeResolved) query.set("includeResolved", "true");

  const [events, devices] = await Promise.all([
    backendFetch<DiagnosticEvent[]>(`/api/diagnostics${query.size ? `?${query}` : ""}`),
    backendFetch<DeviceSummary[]>("/api/devices"),
  ]);
  const unresolved = events.filter(event => !event.resolvedAtUtc).length;

  return (
    <>
      <PageHeader
        eyebrow="Diagnostics"
        title="Error log"
        description="Crashes and errors reported by the KidTime service and tray agent on enrolled PCs. Reports arrive with the next synchronization, so an offline PC delivers them when it reconnects."
        actions={<DiagnosticsActions deviceId={deviceId} includeResolved={includeResolved} unresolved={unresolved} />}
      />
      <DiagnosticsDeviceFilter
        devices={devices.map(device => ({ id: device.id, name: device.name }))}
        deviceId={deviceId}
        includeResolved={includeResolved}
      />
      <DiagnosticsList
        includeResolved={includeResolved}
        // Times are worked out here, once, so the server's render and the browser's agree.
        events={events.map(event => ({
          ...event,
          firstSeen: formatInstant(event.firstOccurredAtUtc),
          lastSeen: formatInstant(event.lastOccurredAtUtc),
          lastAgo: formatSeen(event.lastOccurredAtUtc),
        }))}
      />
    </>
  );
}
