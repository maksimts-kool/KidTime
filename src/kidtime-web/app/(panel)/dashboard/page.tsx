import type { Metadata } from "next";
import { backendFetch } from "@/lib/backend";
import { formatSeen } from "@/lib/format";
import type { ApplicationSummary, DeviceStatistics, DeviceSummary, TimeExtensionRequest } from "@/lib/types";
import { DashboardClient } from "@/components/dashboard-client";
import { EmptyDevices } from "@/components/empty-devices";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ device?: string }> }) {
  const { device: deviceParam } = await searchParams;
  const devices = await backendFetch<DeviceSummary[]>("/api/devices");
  if (devices.length === 0) {
    return (
      <>
        <PageHeader eyebrow="Overview" title="Dashboard" description="Today at a glance, and the week behind it." />
        <EmptyDevices />
      </>
    );
  }

  const device = devices.find(item => item.id === deviceParam) ?? devices[0];
  const [statistics, applications, requests] = await Promise.all([
    backendFetch<DeviceStatistics>(`/api/statistics/devices/${device.id}`),
    backendFetch<ApplicationSummary[]>(`/api/applications?deviceId=${device.id}`),
    backendFetch<TimeExtensionRequest[]>("/api/time-extensions"),
  ]);

  return (
    <DashboardClient
      devices={devices}
      device={device}
      statistics={statistics}
      applications={applications}
      // Relative times are worked out here, once, so the server's render and the browser's agree.
      requests={requests.map(request => ({ ...request, ago: formatSeen(request.requestedAtUtc) }))}
      lastSeen={formatSeen(device.lastSeenUtc)}
    />
  );
}
