"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/ui/native-select";

/** The stretches a household actually thinks in. Anything longer belongs in an export, not a page. */
export const statisticsRanges = [7, 14, 30] as const;

/**
 * The two filters that scope everything on the Statistics page: which PC, and how far back. Both
 * live in the address, so a view can be bookmarked and the back button undoes a change; the
 * server page reads them and draws every number from the same slice.
 */
export function StatisticsFilters({
  devices,
  deviceId,
  days,
}: {
  devices: { id: string; name: string }[];
  deviceId: string;
  days: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className={cn("flex flex-wrap items-center gap-2 transition-opacity", pending && "opacity-60")} aria-busy={pending}>
      {devices.length > 1 && (
        <NativeSelect
          value={deviceId}
          onChange={event => startTransition(() => router.push(`/statistics?device=${event.target.value}&range=${days}`))}
          aria-label="PC"
          className="w-auto min-w-40"
        >
          {devices.map(device => (
            <option key={device.id} value={device.id}>
              {device.name}
            </option>
          ))}
        </NativeSelect>
      )}
      <nav aria-label="Period" className="inline-flex gap-1 rounded-xl bg-muted p-1">
        {statisticsRanges.map(value => (
          <Link
            key={value}
            href={`/statistics?device=${deviceId}&range=${value}`}
            aria-current={value === days ? "true" : undefined}
            className={cn(
              "tabular inline-flex h-8 items-center rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value === days ? "bg-white text-ink shadow-card" : "text-ink-muted hover:text-ink"
            )}
          >
            {value} days
          </Link>
        ))}
      </nav>
    </div>
  );
}
