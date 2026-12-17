import type { Metadata } from "next";
import { CalendarClock, ExternalLink, EyeOff, Globe, Lock, LockOpen, ShieldCheck, ShieldOff, TriangleAlert, type LucideIcon } from "lucide-react";
import { backendFetch } from "@/lib/backend";
import type { DnsFilterCategoryKind, DnsFiltering } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge, toneStyles } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Web filtering" };

/**
 * The same categories the child's Internet tab names, in the parent's language. They are read out
 * of the block lists' addresses on the server; a list whose address says nothing lands in "Other"
 * rather than being guessed at.
 */
const categoryLabels: Record<DnsFilterCategoryKind, string> = {
  Malware: "Dangerous sites",
  Adult: "Adult sites",
  Gambling: "Gambling",
  Social: "Social networks",
  Ads: "Ads",
  Trackers: "Trackers",
  Other: "Other lists",
};

type Tone = keyof typeof toneStyles;

/** A named locale with UTC spelled out, so the server's render and the browser's cannot disagree. */
function formatInstant(value: string) {
  return `${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value))} UTC`;
}

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** 0 = Sunday. Runs of days read as ranges ("Mon–Fri"), because a list of five names is slower to read than two. */
function describeDays(days: number[]) {
  const unique = [...new Set(days)].sort((a, b) => a - b);
  if (unique.length === 0 || unique.length === 7) return "Every day";
  const weekdays = [1, 2, 3, 4, 5];
  if (unique.length === 5 && weekdays.every(day => unique.includes(day))) return "Mon–Fri";
  if (unique.length === 2 && unique.includes(0) && unique.includes(6)) return "Weekends";
  // Monday first, so a run that ends on Sunday still reads as one.
  const ordered = [1, 2, 3, 4, 5, 6, 0].filter(day => unique.includes(day));
  const runs: number[][] = [];
  for (const day of ordered) {
    const last = runs[runs.length - 1];
    const previous = last?.[last.length - 1];
    if (last && previous !== undefined && ((previous + 1) % 7 === day)) last.push(day);
    else runs.push([day]);
  }
  return runs.map(run => (run.length > 2 ? `${dayNames[run[0]]}–${dayNames[run[run.length - 1]]}` : run.map(day => dayNames[day]).join(", "))).join(", ");
}

type Hero = {
  tone: Tone;
  icon: LucideIcon;
  badge: string;
  title: string;
  detail: string;
};

function describe(filtering: DnsFiltering): Hero {
  const group = filtering.groupName ? ` “${filtering.groupName}”` : "";
  const sites = filtering.siteGroups.length
    ? `${filtering.siteGroups.length} ${filtering.siteGroups.length === 1 ? "group of sites is" : "groups of sites are"} on a timetable of their own.`
    : "No group of sites is on a timetable of its own.";

  switch (filtering.state) {
    case "Active":
      return { tone: "ok", icon: ShieldCheck, badge: "On", title: "Web filtering is on", detail: `Filtering group${group}. ${sites}` };
    case "Inactive":
      return {
        tone: "idle",
        icon: ShieldOff,
        badge: "Off",
        title: "Web filtering is off",
        detail: "The DNS server answers, but nothing is being filtered for this household. Blocking is switched off, or no filtering group covers it.",
      };
    case "Unreachable":
      return {
        tone: "warn",
        icon: TriangleAlert,
        badge: "No answer",
        title: "The DNS server did not answer",
        detail:
          "Filtering itself is unaffected, because it runs on the DNS server and not here. KidTime has not managed to read it once, so there is nothing to describe yet. The usual cause is the certificate pin or the credentials.",
      };
    default:
      return {
        tone: "idle",
        icon: Globe,
        badge: "Not set up",
        title: "No DNS server is connected",
        detail:
          "Fill in KIDTIME_DNS_API_URL, KIDTIME_DNS_USERNAME and KIDTIME_DNS_PASSWORD in the server's .env to point KidTime at your Technitium DNS Companion. Until then the child's PC shows no Internet tab.",
      };
  }
}

/**
 * The parent's door to the DNS server, and nothing more. Web filtering is configured in
 * Technitium's own console - lists, groups and timetables all live there - and a second editor in
 * this panel would be a second place the same setting lives and a second way for it to disagree
 * with itself. So this page says whether filtering is on and opens the console.
 *
 * The child's own PC is where the filtering is actually described, on the Internet tab of the
 * KidTime window: that is the person who needs to know what is blocked and until when.
 */
export default async function FilteringPage() {
  const filtering = await backendFetch<DnsFiltering>("/api/dns");
  const hero = describe(filtering);
  const HeroIcon = hero.icon;
  // A stale read is still the filtering that was in force, so its state is kept and the warning is added to it.
  const tone: Tone = filtering.isStale ? "warn" : hero.tone;
  const read = filtering.retrievedAtUtc ? formatInstant(filtering.retrievedAtUtc) : null;

  return (
    <>
      <PageHeader
        eyebrow="Home network"
        title="Web filtering"
        description="Website filtering runs on your Technitium DNS server and covers every device in the house, not only the enrolled PCs. Set it up there; this page only tells you where it stands."
      />

      <div className="grid gap-4">
        <Card>
          <CardContent className="grid gap-5">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-4">
                <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl border", toneStyles[tone])}>
                  <HeroIcon aria-hidden="true" className="size-6" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold tracking-tight text-ink">{hero.title}</h2>
                    <Badge variant={hero.tone} dot>
                      {hero.badge}
                    </Badge>
                  </div>
                  <p className="mt-1.5 max-w-xl text-sm text-pretty text-ink-secondary">{hero.detail}</p>
                  {read && !filtering.isStale && <p className="tabular mt-2 text-xs text-ink-muted">Last read {read}</p>}
                </div>
              </div>
              {filtering.consoleUrl && (
                <Button size="lg" className="shrink-0" nativeButton={false} render={<a href={filtering.consoleUrl} target="_blank" rel="noreferrer noopener" />}>
                  Open DNS console
                  <ExternalLink />
                </Button>
              )}
            </div>

            {filtering.isStale && (
              <div role="status" className="flex items-start gap-3 rounded-xl border border-warn-border bg-warn-soft p-3.5">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
                <p className="text-sm text-pretty text-ink-secondary">
                  <span className="font-semibold text-ink">The DNS server is not answering.</span> This is the last answer KidTime read
                  {read ? `, at ${read}` : ""}. Filtering itself is unaffected, and the child&rsquo;s tab keeps showing the same.
                </p>
              </div>
            )}

            {filtering.categories.length > 0 && (
              <div>
                <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Always blocked</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {filtering.categories.map(category => (
                    <li key={category.kind}>
                      <Badge variant="outline" className="h-7 px-3 text-sm font-medium text-ink">
                        {categoryLabels[category.kind]}
                        {category.listCount > 1 && <span className="tabular font-normal text-ink-muted">{category.listCount} lists</span>}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        {filtering.siteGroups.length > 0 && (
          <section aria-labelledby="groups-heading" className="grid gap-3">
            <div>
              <h2 id="groups-heading" className="text-base font-semibold text-ink">
                Scheduled site groups
              </h2>
              <p className="text-sm text-ink-muted">Sets of sites with hours of their own. Times are the DNS server&rsquo;s.</p>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              {filtering.siteGroups.map(group => {
                const BlockIcon = group.isBlockedNow ? Lock : LockOpen;
                return (
                  <Card key={group.name} className={group.isBlockedNow ? "border-bad-border" : undefined}>
                    <CardHeader>
                      <CardTitle className="flex min-w-0 items-center gap-2">
                        <BlockIcon aria-hidden="true" className={cn("size-4 shrink-0", group.isBlockedNow ? "text-bad" : "text-ok")} />
                        <span className="truncate">{group.name}</span>
                      </CardTitle>
                      <CardDescription>
                        {group.siteCount} {group.siteCount === 1 ? "site" : "sites"}
                      </CardDescription>
                      <div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">
                        <Badge variant={group.isBlockedNow ? "bad" : "ok"} dot>
                          {group.isBlockedNow ? "Blocked now" : "Available now"}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="grid gap-3">
                      {group.windows.length > 0 ? (
                        <ul className="grid gap-1.5">
                          {group.windows.map((window, index) => (
                            <li key={index} className="flex items-center justify-between gap-3 rounded-lg bg-background px-3 py-2 text-sm">
                              <span className="text-ink-secondary">{describeDays(window.days)}</span>
                              <span className="tabular font-medium text-ink">
                                {window.startTime}–{window.endTime}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-ink-muted">No hours are listed for this group.</p>
                      )}
                      {group.changesAtUtc && (
                        <p className="tabular flex items-center gap-1.5 text-xs text-ink-muted">
                          <CalendarClock aria-hidden="true" className="size-3.5" />
                          {group.isBlockedNow ? "Opens" : "Blocks"} {formatInstant(group.changesAtUtc)}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>
        )}

        <section aria-label="Privacy" className="grid gap-3 md:grid-cols-2">
          <Card>
            <CardContent>
              <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <ShieldCheck aria-hidden="true" className="size-5" />
              </span>
              <h3 className="text-base font-semibold text-ink">What the child sees</h3>
              <p className="mt-1 text-sm text-pretty text-ink-secondary">
                The KidTime window on the controlled PC gets an Internet tab listing what is blocked all the time and which sites have
                hours of their own, with the time they come back. It is read-only there too.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-idle-soft text-idle">
                <EyeOff aria-hidden="true" className="size-5" />
              </span>
              <h3 className="text-base font-semibold text-ink">What KidTime never reads</h3>
              <p className="mt-1 text-sm text-pretty text-ink-secondary">
                Query logs. KidTime reads the filter&rsquo;s configuration and not one line of what was looked up, so no browsing history
                reaches this panel, the database, or the child&rsquo;s PC.
              </p>
            </CardContent>
          </Card>
        </section>
      </div>
    </>
  );
}
