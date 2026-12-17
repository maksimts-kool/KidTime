"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type SortFn,
  type SortingState,
} from "@tanstack/react-table";
import { changeAgainst, otherSeriesColor, seriesColor, share } from "@/lib/chart";
import { formatDuration } from "@/lib/format";
import type { StatisticsApplication } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ApplicationIcon } from "@/components/application-icon";
import { TrendPill } from "@/components/stat-card";

type UsageRow = StatisticsApplication & {
  /** The position the server ranked it at, which is what its colour follows - sorting here must not recolour it. */
  rank: number;
  color: string;
  percent: number;
  change: number | null;
};

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });
const helper = createColumnHelper<typeof features, UsageRow>();

const compareText: SortFn<typeof features, UsageRow> = (a, b, columnId) =>
  String(a.getValue(columnId) ?? "").localeCompare(String(b.getValue(columnId) ?? ""), "en-GB", { sensitivity: "base" });

const compareNumber: SortFn<typeof features, UsageRow> = (a, b, columnId) =>
  Number(a.getValue(columnId) ?? 0) - Number(b.getValue(columnId) ?? 0);

function SortIcon({ direction }: { direction: false | "asc" | "desc" }) {
  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
  return <Icon aria-hidden="true" className={cn("size-3.5", direction ? "text-primary" : "text-ink-muted")} />;
}

const columns = helper.columns([
  helper.accessor(row => row.displayName, {
    id: "application",
    header: "Application",
    sortFn: compareText,
    cell: ({ row }) => {
      const application = row.original;
      return (
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: application.color }} />
          <ApplicationIcon
            applicationId={application.deviceApplicationId}
            displayName={application.displayName}
            hasIcon={application.hasIcon}
            size="sm"
          />
          <div className="min-w-0">
            <Link
              href={`/applications/${application.deviceApplicationId}`}
              className="block truncate rounded-sm text-sm font-semibold text-ink outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              {application.displayName}
            </Link>
            {application.publisher && <p className="truncate text-xs text-ink-muted">{application.publisher}</p>}
          </div>
        </div>
      );
    },
  }),
  helper.accessor(row => row.activeSeconds, {
    id: "time",
    header: "Active time",
    sortFn: compareNumber,
    cell: ({ row }) => <span className="tabular text-sm font-semibold text-ink">{formatDuration(row.original.activeSeconds)}</span>,
  }),
  helper.accessor(row => row.percent, {
    id: "share",
    header: "Share",
    sortFn: compareNumber,
    cell: ({ row }) => (
      <div className="flex min-w-32 items-center gap-3">
        <span className="h-2 flex-1 overflow-hidden rounded-full bg-[#e2e8f0]">
          <span
            className="block h-full rounded-full"
            style={{ width: `${Math.max(2, row.original.percent)}%`, background: row.original.color }}
          />
        </span>
        <span className="tabular w-9 shrink-0 text-right text-xs text-ink-secondary">{row.original.percent}%</span>
      </div>
    ),
  }),
  helper.accessor(row => row.change ?? Number.NEGATIVE_INFINITY, {
    id: "change",
    header: "Change",
    sortFn: compareNumber,
    cell: ({ row }) =>
      row.original.change != null ? <TrendPill change={row.original.change} /> : <span className="text-xs text-ink-muted">New</span>,
  }),
  helper.display({
    id: "open",
    header: () => <span className="sr-only">Open</span>,
    enableSorting: false,
    cell: ({ row }) => (
      <Link
        href={`/applications/${row.original.deviceApplicationId}`}
        aria-label={`Open ${row.original.displayName}`}
        className="flex size-8 items-center justify-center rounded-lg text-ink-muted outline-none hover:bg-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight aria-hidden="true" className="size-4" />
      </Link>
    ),
  }),
]);

/**
 * Every application in the period, sortable. It is also the chart's written breakdown: the
 * leading few carry the colour they have in the stack above - fixed by the rank the server gave
 * them, not by the sort here - so a band and a row are visibly the same application, and the
 * numbers are in writing for anyone the colours do not reach.
 */
export function ApplicationUsageTable({
  applications,
  totalActiveSeconds,
  charted = 6,
}: {
  applications: StatisticsApplication[];
  totalActiveSeconds: number;
  charted?: number;
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: "time", desc: true }]);
  const data = useMemo<UsageRow[]>(
    () =>
      applications.map((application, rank) => ({
        ...application,
        rank,
        color: rank < Math.min(charted, 6) ? seriesColor(rank) : otherSeriesColor,
        percent: share(application.activeSeconds, totalActiveSeconds),
        change: changeAgainst(application.activeSeconds, application.previousActiveSeconds),
      })),
    [applications, charted, totalActiveSeconds]
  );
  const table = useTable({ features, columns, data, state: { sorting }, onSortingChange: setSorting, getRowId: row => row.deviceApplicationId });

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-136 border-collapse text-left">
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
          {table.getRowModel().rows.map(row => (
            <tr key={row.id} className="border-b border-border transition-colors last:border-b-0 hover:bg-background">
              {row.getAllCells().map(cell => (
                <td key={cell.id} className={cn("px-4 py-3 align-middle", cell.column.id === "application" && "max-w-72")}>
                  <table.FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
