import type { Metadata } from "next";
import { backendFetch } from "@/lib/backend";
import type { DeviceSummary } from "@/lib/types";
import { AddDevice } from "@/components/add-device";
import { DeviceCard } from "@/components/device-card";
import { EmptyDevices } from "@/components/empty-devices";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Devices" };

export default async function DevicesPage() {
  const devices = await backendFetch<DeviceSummary[]>("/api/devices");
  return (
    <>
      <PageHeader
        eyebrow="Control"
        title="Devices"
        description="Limits, sync state and current activity for your enrolled Windows PCs."
        actions={devices.length > 0 ? <AddDevice /> : undefined}
      />
      {devices.length === 0 ? (
        <EmptyDevices />
      ) : (
        <div className="grid gap-4">
          {devices.map(device => (
            <DeviceCard key={device.id} device={device} />
          ))}
        </div>
      )}
    </>
  );
}
