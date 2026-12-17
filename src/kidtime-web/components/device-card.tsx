import Link from "next/link";
import { Monitor, Settings2, TriangleAlert } from "lucide-react";
import { formatDuration, formatSeen } from "@/lib/format";
import { describeOpenNow, describeSchedule, describeTodayWindows } from "@/lib/schedule";
import { deviceNowState } from "@/lib/status";
import type { DeviceSummary } from "@/lib/types";
import { GiveExtraTime } from "@/components/give-extra-time";
import { QuickBlock } from "@/components/quick-block";
import { ScheduleStrip } from "@/components/schedule-strip";
import { AgentBadge, NowBadge, OnlineBadge } from "@/components/status-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

/**
 * One enrolled PC on the Devices page: who it is and whether it is reachable, what it is doing
 * right now, how much of today is spent, and the two things a parent does in a hurry. A server
 * component - everything that moves lives in the client buttons it renders.
 */
export function DeviceCard({ device }: { device: DeviceSummary }) {
  const state = deviceNowState(device);
  const schedule = describeSchedule(device);
  const todayWindows = describeTodayWindows(device);
  const openNow = describeOpenNow(device);
  const percent = device.dailyLimitSeconds ? Math.min(100, (device.todayActiveSeconds / device.dailyLimitSeconds) * 100) : 0;

  return (
    <Card>
      <CardContent className="grid gap-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Monitor className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold tracking-tight text-ink">
                <Link href={`/devices/${device.id}`} className="rounded-md outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">
                  {device.name}
                </Link>
              </h2>
              <p className="text-sm text-ink-muted">
                {device.windowsVersion} · {device.controlledUserName ?? "No child account chosen"} · {device.isOnline ? "Online now" : `Last seen ${formatSeen(device.lastSeenUtc)}`}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <OnlineBadge online={device.isOnline} />
                <NowBadge state={state} />
                {device.schedule.specialPeriod && <Badge variant="brand">{device.schedule.specialPeriod.name} in force</Badge>}
                <AgentBadge device={device} />
                {device.unresolvedFaults > 0 && (
                  <Link href={`/diagnostics?deviceId=${device.id}`} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Badge variant="bad">
                      <TriangleAlert />
                      {device.unresolvedFaults === 1 ? "1 error reported" : `${device.unresolvedFaults} errors reported`}
                    </Badge>
                  </Link>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <GiveExtraTime targets={[{ deviceId: device.id, deviceApplicationId: null, label: "PC screen time" }]} label="Extra time" />
            <QuickBlock deviceId={device.id} blocked={device.manuallyBlocked} nowMinuteOfDay={device.schedule.nowMinuteOfDay} />
            <Button variant="secondary" nativeButton={false} render={<Link href={`/devices/${device.id}`} />}>
              <Settings2 />
              Settings
            </Button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-end">
          <div>
            {device.dailyLimitSeconds ? (
              <>
                <div className="tabular mb-2 flex justify-between text-xs text-ink-muted">
                  <span>
                    Today <span className="font-semibold text-ink">{formatDuration(device.todayActiveSeconds)}</span> of {formatDuration(device.dailyLimitSeconds)}
                  </span>
                  <span>{formatDuration(device.remainingSeconds)} left</span>
                </div>
                <Progress
                  tone={percent >= 100 ? "bad" : percent >= 85 ? "warn" : "brand"}
                  value={percent}
                  aria-label={`${Math.round(percent)} percent of the daily PC limit used`}
                />
              </>
            ) : (
              <>
                <p className="text-xs font-medium text-ink-muted">Today</p>
                <p className="tabular mt-1 text-sm font-semibold text-ink">
                  {formatDuration(device.todayActiveSeconds)}
                  <span className="ml-2 font-normal text-ink-muted">no daily limit</span>
                </p>
              </>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-ink-muted">{schedule.label}</p>
            <p className="tabular mt-1 text-sm font-semibold text-ink">{schedule.value}</p>
          </div>
          {/* Nothing is in the foreground of a PC that is not reporting, so an offline card says so. */}
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Current application</p>
            <p className={device.isOnline ? "mt-1 truncate text-sm font-semibold text-ink" : "mt-1 truncate text-sm text-ink-muted"}>
              {device.isOnline ? (device.foregroundApplication ?? "None") : "Not reporting"}
            </p>
          </div>
        </div>

        {device.schedule.configured && (
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <p className="tabular text-xs text-ink-muted">{todayWindows}</p>
              <Badge variant={openNow.open ? "ok" : "idle"} dot>
                {openNow.label}
              </Badge>
            </div>
            <ScheduleStrip windows={device.schedule.todayWindows} nowMinute={device.schedule.nowMinuteOfDay} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
