"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AppWindow, ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, MonitorCog, Search, SearchX, X } from "lucide-react";
import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type SortFn,
  type SortingState,
} from "@tanstack/react-table";
import { formatDuration } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { describeApplicationRules } from "@/lib/schedule";
import { applicationNowState, type StatusTone } from "@/lib/status";
import type { ApplicationSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ApplicationBlock } from "@/components/application-block";
import { ApplicationIcon } from "@/components/application-icon";
import { NowBadge } from "@/components/status-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Progress, type ProgressTone } from "@/components/ui/progress";
import { SwitchOption } from "@/components/ui/switch";

type Device = { id: string; name: string };
type StatusFilter = "all" | "rules" | "blocked" | "limited" | "scheduled";

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });
const helper = createColumnHelper<typeof features, ApplicationSummary>();

const hasRule = (application: ApplicationSummary) =>
  application.manuallyBlocked || application.dailyLimitSeconds != null || application.scheduleConfigured;

const statusFilters: { value: StatusFilter; label: string; matches: (application: ApplicationSummary) => boolean }[] = [
  { value: "all", label: "All", matches: () => true },
  { value: "rules", label: "With rules", matches: hasRule },
  { value: "blocked", label: "Blocked", matches: application => application.manuallyBlocked },
  { value: "limited", label: "Limited", matches: application => application.dailyLimitSeconds != null },
  { value: "scheduled", label: "Scheduled", matches: application => application.scheduleConfigured },
];

/** What a parent most wants first when sorting by status: shut, then restricted, then everything else. */
const toneRank: Record<StatusTone, number> = { bad: 0, warn: 1, idle: 2, ok: 3 };

const compareText: SortFn<typeof features, ApplicationSummary> = (a, b, columnId) =>
  String(a.getValue(columnId) ?? "").localeCompare(String(b.getValue(columnId) ?? ""), "en-GB", { sensitivity: "base" });

const compareNumber: SortFn<typeof features, ApplicationSummary> = (a, b, columnId) =>
  Number(a.getValue(columnId) ?? 0) - Number(b.getValue(columnId) ?? 0);

const ruleCount = (application: ApplicationSummary) =>
  (application.manuallyBlocked ? 1 : 0) + (application.dailyLimitSeconds != null ? 1 : 0) + (application.scheduleConfigured ? 1 : 0);

const sortOptions: { value: string; label: string; sorting: SortingState }[] = [
  { value: "today:desc", label: "Most used today", sorting: [{ id: "today", desc: true }] },
  { value: "application:asc", label: "Name, A to Z", sorting: [{ id: "application", desc: false }] },
  { value: "application:desc", label: "Name, Z to A", sorting: [{ id: "application", desc: true }] },
  { value: "status:asc", label: "Most restricted first", sorting: [{ id: "status", desc: false }] },
  { value: "rules:desc", label: "Most rules first", sorting: [{ id: "rules", desc: true }] },
];

const progressTone = (percent: number): ProgressTone => (percent >= 100 ? "bad" : percent >= 85 ? "warn" : "brand");

/** Icon, name, and the line beneath it that says who published it; the device only where there is a choice of PCs. */
function Identity({ application, showDevice }: { application: ApplicationSummary; showDevice: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <ApplicationIcon applicationId={application.id} displayName={application.displayName} hasIcon={application.hasIcon} size="md" />
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href={`/applications/${application.id}`}
            className="truncate rounded-sm text-sm font-semibold text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
          >
            {application.displayName}
          </Link>
          {showDevice && (
            <Badge variant="outline" className="shrink-0">
              <MonitorCog aria-hidden="true" />
              {application.deviceName}
            </Badge>
          )}
        </div>
        <p className="truncate text-xs text-ink-muted">{application.publisher ?? application.executableName}</p>
      </div>
    </div>
  );
}

/** Today's time, with a bar against the limit only where there is one. */
function TodayUsage({ application }: { application: ApplicationSummary }) {
  const limit = application.dailyLimitSeconds;
  const percent = limit ? Math.min(100, (application.todayActiveSeconds / limit) * 100) : 0;
  return (
    <div className="grid min-w-28 gap-1.5">
      <p className="tabular text-sm font-medium text-ink">
        {application.todayActiveSeconds > 0 ? formatDuration(application.todayActiveSeconds) : <span className="text-ink-muted">0m</span>}
        {limit != null && <span className="font-normal text-ink-muted"> / {formatDuration(limit)}</span>}
      </p>
      {limit != null && (
        <Progress value={percent} tone={progressTone(percent)} aria-label={`${Math.round(percent)} percent of today's limit used`} />
      )}
    </div>
  );
}

function SortIcon({ direction }: { direction: false | "asc" | "desc" }) {
  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
  return <Icon aria-hidden="true" className={cn("size-3.5", direction ? "text-primary" : "text-ink-muted")} />;
}

/**
 * Every application the PCs have reported, one row each. Search, device, status and the
 * Microsoft switch narrow it on the spot; the table sorts what is left. The narrowing is done
 * ahead of the table - TanStack Table only sorts - so its data stays one stable array per change.
 *
 * Below `md` the same rows are drawn as stacked cards, because a five-column table on a phone is
 * a horizontal scroll nobody wants.
 */
export function ApplicationsTable({ applications, devices }: { applications: ApplicationSummary[]; devices: Device[] }) {
  const { preferences, update } = usePreferences();
  const [search, setSearch] = useState("");
  const [deviceId, setDeviceId] = useState("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([{ id: "today", desc: true }]);
  const showDevice = devices.length > 1;

  // An application that carries a rule is never hidden, however it is published: losing sight of
  // a limit you set is a worse failure than a long list.
  const isHiddenMicrosoft = (application: ApplicationSummary) => application.isMicrosoft && !hasRule(application);
  const hiddenMicrosoft = applications.filter(isHiddenMicrosoft).length;

  const scoped = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return applications.filter(application => {
      if (!preferences.showMicrosoftApps && application.isMicrosoft && !hasRule(application)) return false;
      if (deviceId !== "all" && application.deviceId !== deviceId) return false;
      if (!needle) return true;
      return [application.displayName, application.publisher, application.executableName, application.deviceName].some(value =>
        value?.toLowerCase().includes(needle)
      );
    });
  }, [applications, deviceId, preferences.showMicrosoftApps, search]);

  const data = useMemo(() => {
    const filter = statusFilters.find(item => item.value === status) ?? statusFilters[0];
    return scoped.filter(filter.matches);
  }, [scoped, status]);

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor(row => row.displayName, {
          id: "application",
          header: "Application",
          sortFn: compareText,
          cell: ({ row }) => <Identity application={row.original} showDevice={showDevice} />,
        }),
        helper.accessor(row => toneRank[applicationNowState(row).tone], {
          id: "status",
          header: "Status",
          sortFn: compareNumber,
          cell: ({ row }) => <NowBadge state={applicationNowState(row.original)} />,
        }),
        helper.accessor(row => row.todayActiveSeconds, {
          id: "today",
          header: "Today",
          sortFn: compareNumber,
          cell: ({ row }) => <TodayUsage application={row.original} />,
        }),
        helper.accessor(row => ruleCount(row), {
          id: "rules",
          header: "Rules",
          sortFn: compareNumber,
          cell: ({ row }) => {
            const rules = describeApplicationRules(row.original);
            return rules ? <span className="text-sm text-ink-secondary">{rules}</span> : <span className="text-ink-muted">—</span>;
          },
        }),
        helper.display({
          id: "actions",
          header: () => <span className="sr-only">Actions</span>,
          enableSorting: false,
          cell: ({ row }) => <RowActions application={row.original} />,
        }),
      ]),
    [showDevice]
  );

  const table = useTable({ features, columns, data, state: { sorting }, onSortingChange: setSorting, getRowId: row => row.id });
  const rows = table.getRowModel().rows;
  const filtering = search.trim() !== "" || deviceId !== "all" || status !== "all";
  const sortValue = sortOptions.find(option => option.sorting[0].id === sorting[0]?.id && option.sorting[0].desc === sorting[0]?.desc)?.value ?? "";

  function clearFilters() {
    setSearch("");
    setDeviceId("all");
    setStatus("all");
  }

  if (applications.length === 0) {
    return (
      <EmptyState
        icon={<AppWindow />}
        title="No applications yet"
        description="Applications appear here the first time the child opens them on an enrolled PC. Start one and check back in a minute."
      />
    );
  }

  return (
    <div className="grid gap-4">
      <Card>
        <div className="grid gap-4 p-(--pad-card)">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                type="search"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Search by name, publisher, executable or PC"
                aria-label="Search applications"
                className="pr-9 pl-9"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {showDevice && (
                <NativeSelect value={deviceId} onChange={event => setDeviceId(event.target.value)} aria-label="Filter by PC" className="md:w-48">
                  <option value="all">All PCs</option>
                  {devices.map(device => (
                    <option key={device.id} value={device.id}>
                      {device.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
              <NativeSelect
                value={sortValue}
                onChange={event => setSorting(sortOptions.find(option => option.value === event.target.value)?.sorting ?? sorting)}
                aria-label="Sort applications"
                className="md:hidden"
              >
                {sortValue === "" && <option value="">Custom order</option>}
                {sortOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:pb-0" role="group" aria-label="Filter by rules">
              {statusFilters.map(filter => (
                <Chip key={filter.value} selected={status === filter.value} onClick={() => setStatus(filter.value)}>
                  {filter.label}
                  <span className={cn("ml-2 text-xs", status === filter.value ? "text-primary-border" : "text-ink-muted")}>
                    {scoped.filter(filter.matches).length}
                  </span>
                </Chip>
              ))}
            </div>
            <SwitchOption
              size="sm"
              checked={preferences.showMicrosoftApps}
              onCheckedChange={checked => update({ showMicrosoftApps: checked })}
              className="lg:w-auto lg:min-w-72"
              label={
                <span>
                  Show Microsoft apps
                  {hiddenMicrosoft > 0 && !preferences.showMicrosoftApps && (
                    <span className="font-normal text-ink-muted"> · {hiddenMicrosoft} hidden</span>
                  )}
                </span>
              }
            />
          </div>
        </div>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title="No applications match"
          description={
            filtering
              ? "Nothing fits the search and filters you have set."
              : "Only Windows' own applications have been reported so far. Turn on Show Microsoft apps to see them."
          }
          action={
            filtering ? (
              <Button variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button variant="outline" onClick={() => update({ showMicrosoftApps: true })}>
                Show Microsoft apps
              </Button>
            )
          }
        />
      ) : (
        <>
          <p className="tabular text-xs text-ink-muted" aria-live="polite">
            {rows.length} {rows.length === 1 ? "application" : "applications"}
            {hiddenMicrosoft > 0 && !preferences.showMicrosoftApps && ` · ${hiddenMicrosoft} Microsoft ${hiddenMicrosoft === 1 ? "app" : "apps"} hidden`}
          </p>

          <Card className="hidden overflow-hidden md:flex">
            <div className="overflow-x-auto">
              <table className="w-full min-w-176 border-collapse text-left">
                <thead>
                  {table.getHeaderGroups().map(group => (
                    <tr key={group.id} className="border-b border-border bg-background">
                      {group.headers.map(header => {
                        const sortable = header.column.getCanSort();
                        const direction = header.column.getIsSorted();
                        return (
                          <th
                            key={header.id}
                            scope="col"
                            aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : sortable ? "none" : undefined}
                            className="px-4 py-2.5 text-xs font-semibold text-ink-muted"
                          >
                            {header.isPlaceholder ? null : sortable ? (
                              <button
                                type="button"
                                onClick={() => header.column.toggleSorting()}
                                className="-ml-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <table.FlexRender header={header} />
                                <SortIcon direction={direction} />
                              </button>
                            ) : (
                              <table.FlexRender header={header} />
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {rows.map(row => (
                    <tr key={row.id} className="border-b border-border transition-colors last:border-b-0 hover:bg-background">
                      {row.getAllCells().map(cell => (
                        <td key={cell.id} className={cn("px-4 py-3 align-middle", cell.column.id === "application" && "max-w-80")}>
                          <table.FlexRender cell={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <ul className="grid gap-3 md:hidden">
            {rows.map(row => {
              const application = row.original;
              const rules = describeApplicationRules(application);
              return (
                <li key={row.id}>
                  <Card>
                    <div className="grid gap-3 p-(--pad-card)">
                      <div className="flex items-start justify-between gap-3">
                        <Identity application={application} showDevice={showDevice} />
                        <NowBadge state={applicationNowState(application)} />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="mb-1 text-xs font-medium text-ink-muted">Today</p>
                          <TodayUsage application={application} />
                        </div>
                        <div>
                          <p className="mb-1 text-xs font-medium text-ink-muted">Rules</p>
                          <p className="text-sm text-ink-secondary">{rules ?? <span className="text-ink-muted">—</span>}</p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                        <ApplicationBlock
                          applicationId={application.id}
                          displayName={application.displayName}
                          blocked={application.manuallyBlocked}
                          size="sm"
                        />
                        <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={`/applications/${application.id}`} />}>
                          Open
                          <ChevronRight />
                        </Button>
                      </div>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** Block or unblock in place, and the way through to the application's own page. */
function RowActions({ application }: { application: ApplicationSummary }) {
  return (
    <div className="flex items-center justify-end gap-1.5">
      <ApplicationBlock
        applicationId={application.id}
        displayName={application.displayName}
        blocked={application.manuallyBlocked}
        size="sm"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Open ${application.displayName}`}
        nativeButton={false}
        render={<Link href={`/applications/${application.id}`} />}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}
