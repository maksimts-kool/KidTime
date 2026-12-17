import type { Metadata } from "next";
import { backendFetch } from "@/lib/backend";
import type { ApplicationSummary, DeviceSummary } from "@/lib/types";
import { ApplicationsTable } from "@/components/applications-table";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Applications" };

export default async function ApplicationsPage() {
  const [applications, devices] = await Promise.all([
    backendFetch<ApplicationSummary[]>("/api/applications"),
    backendFetch<DeviceSummary[]>("/api/devices"),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="Control"
        title="Applications"
        description="Every application the PCs have reported. Block one, or open it to set a daily limit, a schedule or special periods."
      />
      <ApplicationsTable applications={applications} devices={devices.map(device => ({ id: device.id, name: device.name }))} />
    </>
  );
}
