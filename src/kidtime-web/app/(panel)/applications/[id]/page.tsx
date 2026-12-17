import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Clock3, Gauge } from "lucide-react";
import { backendFetch } from "@/lib/backend";
import { changeAgainst, formatDayLabel } from "@/lib/chart";
import { formatDuration } from "@/lib/format";
import { applicationNowState } from "@/lib/status";
import type { ApplicationSummary, DailyUsage, SpecialPeriod, WeeklySchedule } from "@/lib/types";
import { ApplicationBlock } from "@/components/application-block";
import { ApplicationIcon } from "@/components/application-icon";
import { DailyUsageChart } from "@/components/charts/daily-usage-chart";
import { GiveExtraTime } from "@/components/give-extra-time";
import { InteractiveScheduleCard } from "@/components/interactive-schedule-card";
import { StatCard } from "@/components/stat-card";
import { NowCard } from "@/components/status-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Application" };

type ApplicationDetail = {
  id: string;
  device: { id: string; name: string };
  application: {
    displayName: string;
    executableName: string;
    productName: string | null;
    company: string | null;
    signaturePublisher: string | null;
    originalFilename: string | null;
    packageFamilyName: string | null;
  };
  executablePath: string;
  fileVersion: string | null;
  sha256: string | null;
  firstSeenUtc: string;
  lastSeenUtc: string;
  hasIcon: boolean;
  rule: { manuallyBlocked: boolean; dailyLimitSeconds: number | null; schedule: WeeklySchedule };
  usage: DailyUsage[];
};

type ApplicationStatistics = {
  from: string;
  to: string;
  days: number;
  totalActiveSeconds: number;
  previousTotalActiveSeconds: number;
  dailyAverageSeconds: number;
  daily: DailyUsage[];
};

const days = 14;

/** A named locale, and UTC spelled out: the reader's own would make the server's render and the browser's disagree. */
function formatInstant(value: string) {
  return `${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value))} UTC`;
}

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, statistics] = await Promise.all([
    backendFetch<ApplicationDetail>(`/api/applications/${id}`),
    backendFetch<ApplicationStatistics>(`/api/statistics/applications/${id}?days=${days}`),
  ]);
  const [periods, applications] = await Promise.all([
    backendFetch<SpecialPeriod[]>(`/api/special-periods?deviceId=${detail.device.id}&deviceApplicationId=${id}`),
    // The list is what knows whether the schedule is open right now and which limit is in force
    // today, a special period's included.
    backendFetch<ApplicationSummary[]>(`/api/applications?deviceId=${detail.device.id}`),
  ]);

  const summary = applications.find(application => application.id === id);
  const { application, rule } = detail;
  // The last day of the range is the PC's own today, the one the child is still adding to.
  const today = statistics.to;
  const todaySeconds = summary?.todayActiveSeconds ?? statistics.daily.find(item => item.date === today)?.activeSeconds ?? 0;
  const limitToday = summary ? summary.dailyLimitSeconds : rule.dailyLimitSeconds;
  const now = applicationNowState({
    manuallyBlocked: rule.manuallyBlocked,
    dailyLimitSeconds: limitToday,
    todayActiveSeconds: todaySeconds,
    scheduleConfigured: summary?.scheduleConfigured ?? rule.schedule.days.length > 0,
    withinSchedule: summary?.withinSchedule ?? true,
    localDate: summary?.localDate ?? today,
    extraTimeUntilLocal: summary?.extraTimeUntilLocal ?? null,
  });
  const activePeriod = periods.find(period => period.isActive);
  const trend = changeAgainst(statistics.totalActiveSeconds, statistics.previousTotalActiveSeconds);
  const range = `${formatDayLabel(statistics.from)} to ${formatDayLabel(statistics.to)}`;
  const subtitle = application.signaturePublisher ?? application.company ?? application.executableName;

  const identity: { label: string; value: string | null; mono?: boolean }[] = [
    { label: "Executable path", value: detail.executablePath, mono: true },
    { label: "Signed publisher", value: application.signaturePublisher ?? "Not signed" },
    { label: "Version", value: detail.fileVersion ?? "Unknown" },
    { label: "Original filename", value: application.originalFilename ?? application.executableName },
    { label: "Package family", value: application.packageFamilyName, mono: true },
    { label: "SHA-256", value: detail.sha256, mono: true },
    { label: "First seen", value: formatInstant(detail.firstSeenUtc) },
    { label: "Last seen", value: formatInstant(detail.lastSeenUtc) },
  ];

  return (
    <>
      <Button variant="ghost" size="sm" className="mb-3 -ml-2" nativeButton={false} render={<Link href="/applications" />}>
        <ArrowLeft />
        Applications
      </Button>

      <header className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <ApplicationIcon applicationId={id} displayName={application.displayName} hasIcon={detail.hasIcon} size="lg" />
          <div className="min-w-0">
            <p className="mb-1 text-xs font-semibold tracking-wide text-primary uppercase">{detail.device.name}</p>
            <h1 className="truncate text-2xl font-semibold tracking-tight text-ink">{application.displayName}</h1>
            <p className="truncate text-sm text-ink-muted">{subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <GiveExtraTime variant="outline" size="lg" targets={[{ deviceId: detail.device.id, deviceApplicationId: id, label: application.displayName }]} />
          <ApplicationBlock size="lg" applicationId={id} displayName={application.displayName} blocked={rule.manuallyBlocked} />
        </div>
      </header>

      <section aria-label="Status" className="mb-8 grid gap-4">
        <NowCard
          state={now}
          usedSeconds={todaySeconds}
          limitSeconds={limitToday}
          badges={activePeriod && <Badge variant="brand">{activePeriod.name} in force</Badge>}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <StatCard
            label={`Last ${days} days`}
            value={formatDuration(statistics.totalActiveSeconds)}
            icon={Clock3}
            trend={trend}
            trendLabel={trend == null ? range : `vs the previous ${days} days`}
          />
          <StatCard label="Daily average" value={formatDuration(statistics.dailyAverageSeconds)} icon={Gauge} detail={`Across ${statistics.days} days`} />
        </div>
      </section>

      <section aria-label="History" className="mb-8">
        <Card>
          <CardHeader>
            <CardTitle>Daily active time</CardTitle>
            <CardDescription>
              {range} · the dashed line is the average{limitToday != null ? ", the red one the daily limit" : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {statistics.totalActiveSeconds > 0 ? (
              <DailyUsageChart daily={statistics.daily} limitSeconds={rule.dailyLimitSeconds} today={today} height={260} />
            ) : (
              <EmptyState
                icon={<Clock3 />}
                title="Nothing recorded"
                description="No foreground time has been reported for this application in the last 14 days."
                className="border-0 py-10"
              />
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-label="Settings" className="grid gap-4">
        <InteractiveScheduleCard
          scheduleEndpoint={`/applications/${id}/schedule`}
          limitEndpoint={`/applications/${id}/limit`}
          schedule={rule.schedule}
          periods={periods}
          deviceId={detail.device.id}
          deviceApplicationId={id}
          dailyLimitSeconds={rule.dailyLimitSeconds}
          scope={application.displayName}
          description="How long and when the application may be used. It closes when its time or its current range runs out."
        />

        <Card>
          <CardHeader>
            <CardTitle>Technical identity</CardTitle>
            <CardDescription>What Windows reports about this application. Rules follow the identity, so updates and moves do not lose them.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-8 gap-y-4 md:grid-cols-2">
              {identity.map(item => (
                <Fact key={item.label} label={item.label} mono={item.mono} wide={item.label === "Executable path" || item.label === "SHA-256"}>
                  {item.value}
                </Fact>
              ))}
            </dl>
          </CardContent>
        </Card>
      </section>
    </>
  );
}

/** One line of the identity list; a fact Windows did not report is left out rather than shown empty. */
function Fact({ label, mono, wide, children }: { label: string; mono?: boolean; wide?: boolean; children: ReactNode }) {
  if (children == null || children === "") return null;
  return (
    <div className={wide ? "md:col-span-2" : undefined}>
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className={mono ? "mt-0.5 font-mono text-xs break-all text-ink" : "mt-0.5 text-sm font-medium break-words text-ink"}>{children}</dd>
    </div>
  );
}
