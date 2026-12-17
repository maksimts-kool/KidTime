import type { Metadata } from "next";
import { AppWindow, BarChart3, Clock3, Flame, Gauge, Layers } from "lucide-react";
import { backendFetch } from "@/lib/backend";
import { busiestDay, changeAgainst, formatDayLabel, formatWeekday, statisticsRanges } from "@/lib/chart";
import { formatDuration } from "@/lib/format";
import type { DeviceStatistics, DeviceSummary } from "@/lib/types";
import { ApplicationUsageTable } from "@/components/application-usage-table";
import { ApplicationUsageChart } from "@/components/charts/application-usage-chart";
import { DailyUsageChart } from "@/components/charts/daily-usage-chart";
import { EmptyDevices } from "@/components/empty-devices";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatisticsFilters } from "@/components/statistics-filters";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Statistics" };

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<{ device?: string; range?: string }> }) {
  const parameters = await searchParams;
  const devices = await backendFetch<DeviceSummary[]>("/api/devices");
  const device = devices.find(item => item.id === parameters.device) ?? devices[0];
  const days = statisticsRanges.find(value => value === Number(parameters.range)) ?? 7;

  if (!device) {
    return (
      <>
        <PageHeader eyebrow="Active time only" title="Statistics" description="Foreground use with idle periods removed." />
        <EmptyDevices />
      </>
    );
  }

  const statistics = await backendFetch<DeviceStatistics>(`/api/statistics/devices/${device.id}?days=${days}`);
  const busiest = busiestDay(statistics.daily);
  const trend = changeAgainst(statistics.totalActiveSeconds, statistics.previousTotalActiveSeconds);
  const period = `${formatDayLabel(statistics.from)} to ${formatDayLabel(statistics.to)}`;
  const charted = statistics.chartedApplications;
  const named = statistics.applications.reduce((sum, item) => sum + item.activeSeconds, 0);

  return (
    <>
      {/* One filter row above everything it scopes: both charts and every number below read the same slice. */}
      <PageHeader
        eyebrow="Active time only"
        title="Statistics"
        description={`Foreground use with idle periods removed${devices.length > 1 ? `, for ${device.name}` : ""}.`}
        actions={<StatisticsFilters devices={devices.map(item => ({ id: item.id, name: item.name }))} deviceId={device.id} days={days} />}
      />

      <section aria-label="Totals" className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total active time"
          value={formatDuration(statistics.totalActiveSeconds)}
          icon={Clock3}
          trend={trend}
          trendLabel={trend == null ? period : `vs the previous ${days} days`}
        />
        <StatCard label="Daily average" value={formatDuration(statistics.dailyAverageSeconds)} icon={Gauge} detail={`Across ${statistics.days} days`} />
        <StatCard
          label="Busiest day"
          value={busiest ? formatDuration(busiest.activeSeconds) : "—"}
          icon={Flame}
          detail={busiest ? `${formatWeekday(busiest.date)}, ${formatDayLabel(busiest.date)}` : "Nothing recorded yet"}
        />
        <StatCard
          label="Applications used"
          value={statistics.applications.length.toString()}
          icon={AppWindow}
          detail={statistics.applications[0] ? `Most used: ${statistics.applications[0].displayName}` : "Nothing recorded yet"}
        />
      </section>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Daily active time</CardTitle>
          <CardDescription>
            {period} · the dashed line is this period&rsquo;s average{device.dailyLimitSeconds != null ? ", the red one the daily limit" : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {statistics.totalActiveSeconds > 0 ? (
            <DailyUsageChart daily={statistics.daily} limitSeconds={device.dailyLimitSeconds} today={device.schedule.localDate} height={280} />
          ) : (
            <EmptyState
              icon={<BarChart3 />}
              title="No active time yet"
              description="Nothing has been synchronized for these days."
              className="border-0 py-10"
            />
          )}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Where the time went</CardTitle>
          <CardDescription>The same days split by application. The leading {Math.min(charted, 6)} are named; everything else is one band.</CardDescription>
        </CardHeader>
        <CardContent>
          {named > 0 ? (
            <ApplicationUsageChart daily={statistics.daily} applications={statistics.applications} charted={charted} height={280} />
          ) : (
            <EmptyState
              icon={<Layers />}
              title="No application usage yet"
              description="It appears after foreground activity has been synchronized."
              className="border-0 py-10"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Applications breakdown</CardTitle>
          <CardDescription>
            Share of {formatDuration(statistics.totalActiveSeconds)} of PC time, and the change against the previous {days} days.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {statistics.applications.length > 0 ? (
            <ApplicationUsageTable applications={statistics.applications} totalActiveSeconds={statistics.totalActiveSeconds} charted={charted} />
          ) : (
            <div className="px-(--pad-card) pb-(--pad-card)">
              <EmptyState icon={<AppWindow />} title="No applications yet" description="No application usage has been received for these days." className="border-0 py-10" />
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
