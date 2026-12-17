"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, Ellipsis, LogOut, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { AccountMenu } from "@/components/account-menu";
import { AutoRefresh } from "@/components/auto-refresh";
import { CommandPalette } from "@/components/command-palette";
import { KidTimeLogo } from "@/components/kidtime-logo";
import { isActivePath, mobilePrimaryHrefs, navItems, type NavItem } from "@/components/nav-items";
import { endSession } from "@/components/sign-out";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { usePreferences } from "@/lib/preferences";
import type { DeviceSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

type Counts = { pending: number; faults: number };

function countFor(item: NavItem, counts: Counts) {
  if (item.badge === "pending") return counts.pending;
  if (item.badge === "faults") return counts.faults;
  return 0;
}

const badgeText = (count: number) => (count > 99 ? "99+" : String(count));

/** A numeric pill. `warn` for a child waiting, `bad` for faults - the colour says how urgent. */
function CountPill({ count, tone, className }: { count: number; tone: NavItem["badge"]; className?: string }) {
  return (
    <span
      className={cn(
        "tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-semibold text-white",
        tone === "faults" ? "bg-bad" : "bg-primary",
        className
      )}
    >
      {badgeText(count)}
    </span>
  );
}

function SidebarLink({ item, count, collapsed, active }: { item: NavItem; count: number; collapsed: boolean; active: boolean }) {
  const Icon = item.icon;
  const label = count > 0 ? `${item.label}, ${count}` : item.label;
  return (
    <Link
      href={item.href}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        collapsed && "justify-center px-0",
        active ? "bg-primary-soft text-primary" : "text-ink-secondary hover:bg-muted hover:text-ink"
      )}
    >
      <Icon className="size-[18px] shrink-0" aria-hidden="true" />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      {count > 0 &&
        (collapsed ? (
          <CountPill count={count} tone={item.badge} className="absolute top-0.5 right-1.5 h-4 min-w-4 px-1 text-[10px]" />
        ) : (
          <CountPill count={count} tone={item.badge} />
        ))}
    </Link>
  );
}

function TabBarLink({ item, count, active }: { item: NavItem; count: number; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      aria-label={count > 0 ? `${item.label}, ${count}` : undefined}
      className={cn(
        "relative flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium outline-none focus-visible:bg-muted",
        active ? "text-primary" : "text-ink-muted"
      )}
    >
      <span className="relative">
        <Icon className="size-[22px]" aria-hidden="true" />
        {count > 0 && <CountPill count={count} tone={item.badge} className="absolute -top-1.5 -right-3 h-4 min-w-4 px-1 text-[10px]" />}
      </span>
      {item.label === "Applications" ? "Apps" : item.label}
    </Link>
  );
}

/**
 * The frame around every signed-in page: a collapsible rail on desktop, a bottom tab bar on a
 * phone, and one solid white header across the top. Nothing in it is translucent.
 */
export function PanelShell({
  email,
  devices,
  pendingCount,
  unresolvedFaults,
  children,
}: {
  email: string;
  devices: DeviceSummary[];
  pendingCount: number;
  unresolvedFaults: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { preferences, update } = usePreferences();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const collapsed = preferences.sidebarCollapsed;
  const counts: Counts = { pending: pendingCount, faults: unresolvedFaults };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(open => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const mobilePrimary = navItems.filter(item => mobilePrimaryHrefs.includes(item.href));
  const mobileMore = navItems.filter(item => !mobilePrimaryHrefs.includes(item.href));
  const moreCount = mobileMore.reduce((sum, item) => sum + countFor(item, counts), 0);
  const moreActive = mobileMore.some(item => isActivePath(pathname, item.href));

  async function signOut() {
    await endSession();
    queryClient.clear();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="min-h-svh bg-background">
      <AutoRefresh />

      {/* Desktop rail */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-white transition-[width] duration-200 lg:flex",
          collapsed ? "w-[72px]" : "w-[248px]"
        )}
      >
        <div className={cn("flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-4", collapsed && "justify-center px-0")}>
          <Link href="/dashboard" aria-label="KidTime dashboard" className="flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <KidTimeLogo className="size-8" />
            {!collapsed && <span className="text-base font-semibold tracking-tight text-ink">KidTime</span>}
          </Link>
        </div>
        <nav aria-label="Main navigation" className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          {navItems.map(item => (
            <SidebarLink
              key={item.href}
              item={item}
              count={countFor(item, counts)}
              collapsed={collapsed}
              active={isActivePath(pathname, item.href)}
            />
          ))}
        </nav>
        <div className="border-t border-border p-3">
          <Button
            variant="ghost"
            size="md"
            className={cn("w-full justify-start text-ink-muted", collapsed && "justify-center px-0")}
            onClick={() => update({ sidebarCollapsed: !collapsed })}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : undefined}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            {!collapsed && "Collapse"}
          </Button>
        </div>
      </aside>

      <div className={cn("min-w-0 transition-[padding] duration-200", collapsed ? "lg:pl-[72px]" : "lg:pl-[248px]")}>
        {/* Header: solid white, hairline border. */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-white px-4 sm:px-6">
          <Link href="/dashboard" aria-label="KidTime dashboard" className="mr-1 flex items-center gap-2 lg:hidden">
            <KidTimeLogo className="size-8" />
            <span className="text-base font-semibold tracking-tight text-ink">KidTime</span>
          </Link>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-10 w-72 items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm text-ink-muted transition-colors outline-none hover:border-input focus-visible:ring-2 focus-visible:ring-ring sm:flex"
          >
            <Search className="size-4" aria-hidden="true" />
            <span className="flex-1 text-left">Search…</span>
            <kbd className="rounded-md border border-border bg-white px-1.5 py-0.5 text-[11px] font-medium">Ctrl K</kbd>
          </button>

          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" className="sm:hidden" aria-label="Search" onClick={() => setPaletteOpen(true)}>
              <Search />
            </Button>
            {pendingCount > 0 && (
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/requests" />}
                className="border-warn-border bg-warn-soft text-warn hover:bg-[#fef3c7]"
              >
                <Clock />
                <span className="tabular">{pendingCount}</span>
                <span className="hidden sm:inline">waiting</span>
              </Button>
            )}
            <AccountMenu email={email} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl p-4 pb-[calc(var(--tabbar-height)+2rem)] sm:p-6 sm:pb-[calc(var(--tabbar-height)+2rem)] lg:p-8 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Phone tab bar */}
      <nav
        aria-label="Main navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-white lg:hidden"
      >
        {mobilePrimary.map(item => (
          <TabBarLink key={item.href} item={item} count={countFor(item, counts)} active={isActivePath(pathname, item.href)} />
        ))}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-label={moreCount > 0 ? `More, ${moreCount}` : "More"}
          className={cn(
            "relative flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium outline-none focus-visible:bg-muted",
            moreActive ? "text-primary" : "text-ink-muted"
          )}
        >
          <span className="relative">
            <Ellipsis className="size-[22px]" aria-hidden="true" />
            {moreCount > 0 && <CountPill count={moreCount} tone="faults" className="absolute -top-1.5 -right-3 h-4 min-w-4 px-1 text-[10px]" />}
          </span>
          More
        </button>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom">
          <SheetHeader>
            <SheetTitle>More</SheetTitle>
          </SheetHeader>
          <SheetBody className="grid gap-1 p-3">
            {mobileMore.map(item => {
              const Icon = item.icon;
              const count = countFor(item, counts);
              const active = isActivePath(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMoreOpen(false)}
                  className={cn(
                    "flex h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium",
                    active ? "bg-primary-soft text-primary" : "text-ink hover:bg-muted"
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  <span className="flex-1">{item.label}</span>
                  {count > 0 && <CountPill count={count} tone={item.badge} />}
                </Link>
              );
            })}
            <div className="mt-2 grid gap-1 border-t border-border pt-3">
              <p className="px-3 text-xs font-medium text-ink-muted">Account</p>
              <p className="truncate px-3 text-sm text-ink">{email}</p>
              <Button variant="outline" size="lg" className="mt-2 w-full justify-start" onClick={signOut}>
                <LogOut />
                Sign out
              </Button>
            </div>
          </SheetBody>
        </SheetContent>
      </Sheet>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} devices={devices} />
    </div>
  );
}
