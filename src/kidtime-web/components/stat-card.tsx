import type { LucideIcon } from "lucide-react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * One headline number. A number alone is rarely actionable - six hours is a lot after a quiet
 * week and ordinary after a loud one - so a card can carry the change against the period before
 * it, and omits it entirely (rather than showing 0) when there is nothing to compare against.
 */
export function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  trend,
  trendLabel,
  lessIsBetter = true,
}: {
  label: string;
  value: string;
  detail?: string;
  icon?: LucideIcon;
  trend?: number | null;
  trendLabel?: string;
  /** True when more of this number is the thing a parent is trying to avoid. */
  lessIsBetter?: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-muted">{label}</p>
          <p className="tabular mt-1 truncate text-2xl font-semibold tracking-tight text-ink">{value}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {trend != null && <TrendPill change={trend} lessIsBetter={lessIsBetter} />}
            {(trendLabel ?? detail) && <p className="text-xs text-ink-muted">{trendLabel ?? detail}</p>}
          </div>
        </div>
        {Icon && (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Icon className="size-[18px]" aria-hidden="true" />
          </span>
        )}
      </CardContent>
    </Card>
  );
}

export function TrendPill({ change, lessIsBetter = true }: { change: number; lessIsBetter?: boolean }) {
  const flat = change === 0;
  const worse = lessIsBetter ? change > 0 : change < 0;
  const Icon = flat ? Minus : change > 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "tabular inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium",
        flat ? "border-idle-border bg-idle-soft text-idle" : worse ? "border-warn-border bg-warn-soft text-warn" : "border-ok-border bg-ok-soft text-ok"
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {change > 0 ? "+" : ""}
      {change}%
    </span>
  );
}
