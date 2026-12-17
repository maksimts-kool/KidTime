import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Ban, CalendarClock, CircleCheck, Hourglass, type LucideIcon } from "lucide-react";
import { formatDuration } from "@/lib/format";
import type { NowState, StatusTone } from "@/lib/status";
import { cn } from "@/lib/utils";
import { Badge, toneStyles } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Progress, type ProgressTone } from "@/components/ui/progress";

/** Online as a green dot, offline as a quiet slate one - an offline PC is ordinary, not an alarm. */
export function OnlineBadge({ online }: { online: boolean }) {
  return (
    <Badge variant={online ? "ok" : "idle"} dot>
      {online ? "Online" : "Offline"}
    </Badge>
  );
}

/** What the PC or an application is doing right now, from `lib/status.ts`, as one badge. */
export function NowBadge({ state }: { state: NowState }) {
  return (
    <Badge variant={state.tone} dot>
      {state.title}
    </Badge>
  );
}

const stateIcon: Record<StatusTone, LucideIcon> = {
  ok: CircleCheck,
  warn: CalendarClock,
  bad: Ban,
  idle: Hourglass,
};

/** Only the tones that ask for attention tint the whole card; an allowed PC stays plain white. */
const cardTone: Record<StatusTone, string> = {
  ok: "",
  warn: "border-warn-border bg-warn-soft",
  bad: "border-bad-border bg-bad-soft",
  idle: "",
};

const progressTone = (tone: StatusTone, percent: number): ProgressTone =>
  tone === "bad" || percent >= 100 ? "bad" : percent >= 85 ? "warn" : "brand";

/**
 * The one question a parent opens the page to answer - is it allowed right now? - as a banner:
 * a large icon, the state in a headline and a line of detail, and today's time against the limit
 * in force beneath it. The bar appears only when there is a limit to measure against.
 */
export function NowCard({
  state,
  usedSeconds,
  limitSeconds,
  badges,
  children,
  className,
}: {
  state: NowState;
  usedSeconds: number;
  /** The limit in force today, special periods included; null for none. */
  limitSeconds: number | null;
  badges?: ReactNode;
  /** Anything else about today, such as the schedule drawn as a bar. */
  children?: ReactNode;
  className?: string;
}) {
  const Icon = stateIcon[state.tone];
  const percent = limitSeconds ? Math.min(100, (usedSeconds / limitSeconds) * 100) : 0;
  const left = limitSeconds != null ? Math.max(0, limitSeconds - usedSeconds) : null;
  return (
    <Card className={cn(cardTone[state.tone], className)}>
      <CardContent className="grid gap-5 md:grid-cols-2 md:items-start">
        <div className="flex items-start gap-4">
          <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl border", toneStyles[state.tone])}>
            <Icon className="size-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Right now</p>
            <p className="text-xl font-semibold tracking-tight text-ink">{state.title}</p>
            <p className="text-sm text-pretty text-ink-secondary">{state.detail}</p>
            {badges && <div className="mt-2 flex flex-wrap gap-1.5">{badges}</div>}
          </div>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-medium text-ink-muted">Used today</p>
            <p className="tabular text-xs text-ink-secondary">
              {limitSeconds != null ? `${formatDuration(left)} left of ${formatDuration(limitSeconds)}` : "No daily limit"}
            </p>
          </div>
          <p className="tabular mt-1 text-2xl font-semibold tracking-tight text-ink">{formatDuration(usedSeconds)}</p>
          {limitSeconds != null && (
            <Progress
              className="mt-2"
              tone={progressTone(state.tone, percent)}
              value={percent}
              aria-label={`${Math.round(percent)} percent of today's limit used`}
            />
          )}
        </div>
        {children && <div className="md:col-span-2">{children}</div>}
      </CardContent>
    </Card>
  );
}

const tileBorder: Record<StatusTone, string> = {
  ok: "border-border",
  warn: "border-warn-border",
  bad: "border-bad-border",
  idle: "border-border",
};

/**
 * One fact about the PC's health. It says what is true in a word and, on the line below, what it
 * means or what to do - "Offline" alone does not tell a parent whether the rules still apply.
 */
export function StatusTile({
  label,
  value,
  hint,
  tone,
  icon: Icon,
  href,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  tone: StatusTone;
  icon: LucideIcon;
  /** Where the fix is, for a tile that asks for one. */
  href?: string;
}) {
  const body = (
    <div className="flex items-start gap-3">
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg border", toneStyles[tone])}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-ink-muted">{label}</p>
        <p className="truncate text-sm font-semibold text-ink">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-pretty text-ink-muted">{hint}</p>}
      </div>
      {href && <ArrowRight className="size-4 shrink-0 self-center text-ink-muted" aria-hidden="true" />}
    </div>
  );
  const className = cn(
    "block rounded-xl border bg-white p-3.5 shadow-card",
    tileBorder[tone],
    href && "transition-colors outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
  );
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** Whether the PC runs the published agent, is being updated, or failed to - in one badge. */
export function AgentBadge({
  device,
}: {
  device: {
    agentVersion: string | null;
    latestAgentVersion: string | null;
    isAgentUpToDate: boolean;
    agentUpdateStatus: string | null;
  };
}) {
  if (!device.agentVersion) return <Badge variant="idle">Agent not reported</Badge>;
  if (device.isAgentUpToDate) return <Badge variant="outline">Agent v{device.agentVersion}</Badge>;
  if (device.agentUpdateStatus === "Failed") return <Badge variant="bad">Update failed</Badge>;
  if (device.agentUpdateStatus === "Downloading" || device.agentUpdateStatus === "Installing") return <Badge variant="warn">Updating agent</Badge>;
  return <Badge variant="warn">Update available{device.latestAgentVersion ? ` · v${device.latestAgentVersion}` : ""}</Badge>;
}
