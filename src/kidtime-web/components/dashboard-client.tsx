"use client";

import { useState } from "react";
import Link from "next/link";
import { AppWindow, ArrowRight, CalendarRange, Check, Clock3, HandHelping, MonitorCog, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { api, describeApiError } from "@/lib/api-client";
import { changeAgainst } from "@/lib/chart";
import { formatDuration } from "@/lib/format";
import { autoRefreshOptions, usePreferences, type AutoRefreshSeconds } from "@/lib/preferences";
import { describeApplicationRules, describeOpenNow, describeSchedule, describeTodayWindows } from "@/lib/schedule";
import { deviceNowState } from "@/lib/status";
import type { ApplicationSummary, DeviceStatistics, DeviceSummary, ExtraTimeTarget, TimeExtensionRequest } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useRefresh } from "@/lib/use-refresh";
import { ApplicationIcon } from "@/components/application-icon";
import { DailyUsageChart } from "@/components/charts/daily-usage-chart";
import { GiveExtraTime } from "@/components/give-extra-time";
import { PageHeader } from "@/components/page-header";
import { QuickBlock } from "@/components/quick-block";
import { ScheduleStrip } from "@/components/schedule-strip";
import { StatCard } from "@/components/stat-card";
import { NowBadge, OnlineBadge } from "@/components/status-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { SwitchField } from "@/components/ui/switch";

export type DashboardRequest = TimeExtensionRequest & { ago: string };

// The same stops the child's slider has, so an approval is always an amount they could have asked for.
const MINIMUM_MINUTES = 5;
const MAXIMUM_MINUTES = 30;
const STEP_MINUTES = 5;
const clampToStep = (minutes: number) =>
  Math.min(MAXIMUM_MINUTES, Math.max(MINIMUM_MINUTES, Math.round(minutes / STEP_MINUTES) * STEP_MINUTES));

const refreshLabel = (seconds: AutoRefreshSeconds) => (seconds === 0 ? "Off" : `${seconds}s`);

/**
 * The page a parent keeps open. Today's facts for one PC - what it is doing, how much is spent,
 * who is waiting on an answer - with the week behind them. Which of the optional widgets show is
 * the parent's own choice, kept in this browser (`lib/preferences.ts`) and changing nothing a PC
 * enforces.
 */
export function DashboardClient({
  devices,
  device,
  statistics,
  applications,
  requests,
  lastSeen,
}: {
  devices: DeviceSummary[];
  device: DeviceSummary;
  statistics: DeviceStatistics;
  applications: ApplicationSummary[];
  requests: DashboardRequest[];
  lastSeen: string;
}) {
  const { preferences } = usePreferences();
  const widgets = preferences.dashboardWidgets;
  const [customizing, setCustomizing] = useState(false);

  // An application that carries a rule is never hidden, however it is published.
  const visible = applications.filter(
    application => preferences.showMicrosoftApps || !application.isMicrosoft || application.manuallyBlocked || application.dailyLimitSeconds != null || application.scheduleConfigured
  );
  const top = [...visible].filter(application => application.todayActiveSeconds > 0).sort((a, b) => b.todayActiveSeconds - a.todayActiveSeconds).slice(0, 5);
  const weekTrend = changeAgainst(statistics.totalActiveSeconds, statistics.previousTotalActiveSeconds);

  // The PC, then the applications on it that carry a rule: extra time means nothing to one with
  // no limit, block or schedule to lift.
  const targets: ExtraTimeTarget[] = [
    { deviceId: device.id, deviceApplicationId: null, label: "PC screen time" },
    ...applications
      .filter(application => application.manuallyBlocked || application.dailyLimitSeconds != null || application.scheduleConfigured)
      .map(application => ({ deviceId: device.id, deviceApplicationId: application.id, label: application.displayName })),
  ];

  const state = deviceNowState(device);
  const schedule = describeSchedule(device);
  const todayWindows = describeTodayWindows(device);
  const openNow = describeOpenNow(device);
  const percent = device.dailyLimitSeconds ? Math.min(100, (device.todayActiveSeconds / device.dailyLimitSeconds) * 100) : 0;

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Dashboard"
        description={devices.length > 1 ? "Today at a glance, and the week behind it." : `Today at a glance for ${device.name}, and the week behind it.`}
        actions={
          <Button variant="outline" onClick={() => setCustomizing(true)}>
            <SlidersHorizontal />
            Customize view
          </Button>
        }
      />

      {devices.length > 1 && <DeviceSwitcher devices={devices} activeId={device.id} />}

      {widgets.pendingBanner && requests.length > 0 && <PendingRequests requests={requests} />}

      <Card className="mb-4">
        <CardContent className="grid gap-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <MonitorCog className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-xl font-semibold tracking-tight text-ink">{device.name}</h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <OnlineBadge online={device.isOnline} />
                  <NowBadge state={state} />
                  {device.schedule.specialPeriod && <Badge variant="brand">{device.schedule.specialPeriod.name} in force</Badge>}
                </div>
                {/* An offline PC reports nothing, so its last foreground application is a stale fact rather than a current one. */}
                <p className="mt-2 text-sm text-ink-secondary">
                  {!device.isOnline ? (
                    `Last seen ${lastSeen}`
                  ) : device.foregroundApplication ? (
                    <>
                      Currently using <span className="font-semibold text-ink">{device.foregroundApplication}</span>
                    </>
                  ) : (
                    "No active application reported"
                  )}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <GiveExtraTime targets={targets} variant="outline" size="lg" />
              <QuickBlock deviceId={device.id} blocked={device.manuallyBlocked} nowMinuteOfDay={device.schedule.nowMinuteOfDay} size="lg" />
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
            <div>
              <p className="text-xs font-medium text-ink-muted">Screen time today</p>
              <p className="tabular mt-1 text-3xl font-semibold tracking-tight text-ink">{formatDuration(device.todayActiveSeconds)}</p>
              {device.dailyLimitSeconds ? (
                <>
                  <div className="tabular mt-3 mb-2 flex justify-between text-xs text-ink-muted">
                    <span>Daily limit {formatDuration(device.dailyLimitSeconds)}</span>
                    <span>{formatDuration(device.remainingSeconds)} left</span>
                  </div>
                  <Progress
                    tone={percent >= 100 ? "bad" : percent >= 85 ? "warn" : "brand"}
                    value={percent}
                    aria-label={`${Math.round(percent)} percent of today's PC limit used`}
                  />
                </>
              ) : (
                <p className="mt-2 text-xs text-ink-muted">No daily limit</p>
              )}
            </div>
            <div className="min-w-48 rounded-xl border border-border bg-background px-4 py-3 md:text-right">
              <p className="text-xs font-medium text-ink-muted">{schedule.label}</p>
              <p className="tabular mt-1 text-xl font-semibold text-ink">{schedule.value}</p>
            </div>
          </div>

          {widgets.scheduleStrip && device.schedule.configured && (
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

      {widgets.statsRow && (
        <section aria-label="Key numbers" className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="Today's active time" value={formatDuration(device.todayActiveSeconds)} detail="Idle time excluded" icon={Clock3} />
          <StatCard
            label="Last 7 days"
            value={formatDuration(statistics.totalActiveSeconds)}
            icon={CalendarRange}
            trend={weekTrend}
            trendLabel={weekTrend == null ? "Across this PC" : "vs the 7 days before"}
          />
          <StatCard
            label="Most used today"
            value={top[0]?.displayName ?? "Nothing yet"}
            detail={top[0] ? formatDuration(top[0].todayActiveSeconds) : "Usage will appear here"}
            icon={Sparkles}
          />
        </section>
      )}

      {(widgets.topApps || widgets.weeklyTrend) && (
        <section className={cn("grid gap-4", widgets.topApps && widgets.weeklyTrend && "xl:grid-cols-2")}>
          {widgets.topApps && (
            <Card>
              <CardHeader>
                <CardTitle>Top applications</CardTitle>
                <CardDescription>Foreground usage today</CardDescription>
                <CardAction>
                  <Button variant="ghost" size="sm" nativeButton={false} render={<Link href="/applications" />}>
                    View all
                    <ArrowRight />
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {top.length ? (
                  <ul className="grid gap-1">
                    {top.map(application => (
                      <li key={application.id}>
                        <Link
                          href={`/applications/${application.id}`}
                          className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ApplicationIcon applicationId={application.id} displayName={application.displayName} hasIcon={application.hasIcon} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-ink">{application.displayName}</p>
                            <p className="truncate text-xs text-ink-muted">
                              {describeApplicationRules(application) ?? application.publisher ?? application.executableName}
                            </p>
                          </div>
                          {application.manuallyBlocked && !application.extraTimeUntilLocal && <Badge variant="bad">Blocked</Badge>}
                          <span className="tabular text-sm font-semibold text-ink">{formatDuration(application.todayActiveSeconds)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-col items-center gap-2 py-10 text-center">
                    <span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary">
                      <AppWindow className="size-5" aria-hidden="true" />
                    </span>
                    <p className="max-w-xs text-sm text-ink-muted">Application usage appears after foreground activity is synchronized.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {widgets.weeklyTrend && (
            <Card>
              <CardHeader>
                <CardTitle>Daily active time</CardTitle>
                <CardDescription>Last 7 days, with the average and limit marked</CardDescription>
                <CardAction>
                  <Button variant="ghost" size="sm" nativeButton={false} render={<Link href="/statistics" />}>
                    Details
                    <ArrowRight />
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {statistics.daily.length ? (
                  <DailyUsageChart daily={statistics.daily} limitSeconds={device.dailyLimitSeconds} today={device.schedule.localDate} height={232} />
                ) : (
                  <p className="py-12 text-center text-sm text-ink-muted">No usage has been synchronized yet.</p>
                )}
              </CardContent>
            </Card>
          )}
        </section>
      )}

      <CustomizeSheet open={customizing} onOpenChange={setCustomizing} />
    </>
  );
}

/** One pill per PC, with its live state, switching by `?device=`. */
function DeviceSwitcher({ devices, activeId }: { devices: DeviceSummary[]; activeId: string }) {
  return (
    <nav aria-label="Devices" className="no-scrollbar -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1">
      {devices.map(item => {
        const active = item.id === activeId;
        return (
          <Link
            key={item.id}
            href={`/dashboard?device=${item.id}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-ink-secondary hover:bg-muted hover:text-ink"
            )}
          >
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-full", item.isOnline ? (active ? "bg-white" : "bg-ok") : active ? "bg-[#93c5fd]" : "bg-[#cbd5e1]")}
            />
            {item.name}
            <span className="sr-only">{item.isOnline ? ", online" : ", offline"}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Requests that are waiting, answerable where they appear. A child asks with minutes left on the
 * clock, so the question has to be on the page a parent already has open, not on one they might
 * navigate to. The slider starts on what was asked for, so "yes, but twenty" is a drag and a click.
 */
function PendingRequests({ requests }: { requests: DashboardRequest[] }) {
  return (
    <Card className="mb-4 border-primary-border bg-primary-soft">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-primary">
          <HandHelping className="size-5" aria-hidden="true" />
          {requests.length === 1 ? "A request is waiting" : `${requests.length} requests are waiting`}
        </CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" className="text-primary hover:bg-white" nativeButton={false} render={<Link href="/requests" />}>
            All requests
            <ArrowRight />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-3">
        {requests.map(request => (
          <PendingRequestRow key={request.id} request={request} />
        ))}
      </CardContent>
    </Card>
  );
}

function PendingRequestRow({ request }: { request: DashboardRequest }) {
  const refresh = useRefresh();
  const [minutes, setMinutes] = useState(clampToStep(request.requestedMinutes));
  const [busy, setBusy] = useState(false);

  async function decide(approved: boolean) {
    setBusy(true);
    try {
      await api.post(`/time-extensions/${request.id}/decision`, { approved, minutes: approved ? minutes : null }, {
        fallback: "The decision could not be saved.",
      });
      const scope = request.isPc ? "PC screen time" : request.displayName;
      toast.success(approved ? `Gave ${minutes} minutes of ${scope}` : "Request denied", {
        description: `${request.deviceName} is told on its next sync.`,
      });
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary-border bg-white p-3.5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          {request.isPc ? <MonitorCog className="size-[18px]" aria-hidden="true" /> : <AppWindow className="size-[18px]" aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {request.deviceName} asked for {request.requestedMinutes} more minutes
          </p>
          <p className="text-xs text-ink-muted">
            {request.isPc ? "PC screen time" : request.displayName} · {request.ago}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-52">
          <div className="mb-1 flex items-baseline justify-between">
            <span className="text-xs font-medium text-ink-muted">Grant</span>
            <span className="tabular text-sm font-semibold text-ink">{minutes} min</span>
          </div>
          <Slider
            min={MINIMUM_MINUTES}
            max={MAXIMUM_MINUTES}
            step={STEP_MINUTES}
            value={minutes}
            onValueChange={value => setMinutes(clampToStep(value))}
            disabled={busy}
            aria-label="Minutes to grant"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => decide(true)} disabled={busy}>
            <Check />
            Approve
          </Button>
          <Button variant="outline" onClick={() => decide(false)} disabled={busy}>
            <X />
            Deny
          </Button>
        </div>
      </div>
    </div>
  );
}

const widgetOptions = [
  { key: "pendingBanner", title: "Pending requests", description: "Answer the child's requests for more time right here." },
  { key: "scheduleStrip", title: "Today's schedule", description: "The day as a bar, with a marker where the PC's clock stands." },
  { key: "statsRow", title: "Quick stats", description: "Today, the last seven days and the most used application." },
  { key: "topApps", title: "Top applications", description: "The five applications used most today." },
  { key: "weeklyTrend", title: "7-day trend", description: "Daily active time as a chart." },
] as const;

/** What the dashboard shows. Stored in this browser only; changes nothing a PC enforces. */
function CustomizeSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { preferences, update, reset } = usePreferences();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Customize view</SheetTitle>
          <SheetDescription>Choose what the dashboard shows. This is kept in this browser and changes nothing on the PCs.</SheetDescription>
        </SheetHeader>
        <SheetBody className="grid content-start gap-6">
          <div className="grid gap-2">
            <p className="text-sm font-semibold text-ink">Widgets</p>
            {widgetOptions.map(option => (
              <SwitchField
                key={option.key}
                title={option.title}
                description={option.description}
                checked={preferences.dashboardWidgets[option.key]}
                onCheckedChange={checked => update({ dashboardWidgets: { [option.key]: checked } })}
              />
            ))}
          </div>
          <div className="grid gap-2">
            <p className="text-sm font-semibold text-ink">Layout</p>
            <SwitchField
              title="Compact density"
              description="Tighter cards and rows, so more fits on one screen."
              checked={preferences.density === "compact"}
              onCheckedChange={checked => update({ density: checked ? "compact" : "comfortable" })}
            />
          </div>
          <div className="grid gap-2">
            <p className="text-sm font-semibold text-ink">Auto-refresh</p>
            <p className="text-xs text-ink-muted">How often the panel reloads what is on screen while this tab is open.</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Auto-refresh interval">
              {autoRefreshOptions.map(seconds => (
                <Chip key={seconds} selected={preferences.autoRefreshSeconds === seconds} onClick={() => update({ autoRefreshSeconds: seconds })}>
                  {refreshLabel(seconds)}
                </Chip>
              ))}
            </div>
          </div>
          <Button variant="outline" className="w-fit" onClick={reset}>
            Reset to defaults
          </Button>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
