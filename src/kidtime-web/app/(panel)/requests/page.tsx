import type { Metadata } from "next";
import { backendFetch } from "@/lib/backend";
import { formatSeen } from "@/lib/format";
import type { ApplicationSummary, DeviceSummary, ExtraTimeTarget, TimeExtensionRequest } from "@/lib/types";
import { GiveExtraTime } from "@/components/give-extra-time";
import { PageHeader } from "@/components/page-header";
import { RequestsClient } from "@/components/requests-client";

export const metadata: Metadata = { title: "Requests" };

export default async function RequestsPage() {
  const [requests, devices, applications] = await Promise.all([
    backendFetch<TimeExtensionRequest[]>("/api/time-extensions?includeDecided=true"),
    backendFetch<DeviceSummary[]>("/api/devices"),
    backendFetch<ApplicationSummary[]>("/api/applications"),
  ]);

  // Each PC, then the applications on it that carry a rule - extra time means nothing to an
  // application with no limit, block or schedule to lift.
  const multipleDevices = devices.length > 1;
  const targets: ExtraTimeTarget[] = devices.flatMap(device => [
    { deviceId: device.id, deviceApplicationId: null, label: multipleDevices ? `${device.name} · PC screen time` : "PC screen time" },
    ...applications
      .filter(
        application =>
          application.deviceId === device.id && (application.manuallyBlocked || application.dailyLimitSeconds != null || application.scheduleConfigured)
      )
      .map(application => ({
        deviceId: device.id,
        deviceApplicationId: application.id,
        label: multipleDevices ? `${device.name} · ${application.displayName}` : application.displayName,
      })),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="Extra time"
        title="Requests"
        description="A child can ask for more time when a PC or an app has five minutes or less left, or is already shut. Approved minutes count for that day only and end by themselves at midnight."
        actions={<GiveExtraTime targets={targets} variant="primary" />}
      />
      <RequestsClient
        // Relative times are worked out here, once, so the server's render and the browser's agree.
        requests={requests.map(request => ({ ...request, ago: formatSeen(request.decidedAtUtc ?? request.requestedAtUtc) }))}
      />
    </>
  );
}
