import { backendFetch } from "@/lib/backend";
import type { DeviceSummary } from "@/lib/types";
import { PanelShell } from "@/components/panel-shell";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const [user, devices, pending, diagnostics] = await Promise.all([
    backendFetch<{ email: string }>("/api/auth/me"),
    backendFetch<DeviceSummary[]>("/api/devices"),
    backendFetch<{ count: number }>("/api/time-extensions/pending/count"),
    // The header's badge must not take the whole panel down; the devices already carry a count to fall back on.
    backendFetch<{ unresolved: number }>("/api/diagnostics/summary").catch(() => null),
  ]);
  const unresolvedFaults = diagnostics?.unresolved ?? devices.reduce((sum, device) => sum + device.unresolvedFaults, 0);

  return (
    <PanelShell email={user.email} devices={devices} pendingCount={pending.count} unresolvedFaults={unresolvedFaults}>
      {children}
    </PanelShell>
  );
}
