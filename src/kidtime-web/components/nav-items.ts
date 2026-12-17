import {
  AppWindow,
  BarChart3,
  Clock,
  Globe,
  LayoutDashboard,
  MonitorCog,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";

export type NavBadge = "pending" | "faults";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Which live count, if any, this entry carries. */
  badge?: NavBadge;
};

export const navItems: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/devices", label: "Devices", icon: MonitorCog },
  { href: "/applications", label: "Applications", icon: AppWindow },
  { href: "/requests", label: "Requests", icon: Clock, badge: "pending" },
  { href: "/statistics", label: "Statistics", icon: BarChart3 },
  { href: "/filtering", label: "Web filtering", icon: Globe },
  { href: "/diagnostics", label: "Error log", icon: TriangleAlert, badge: "faults" },
];

/** Reached from the phone's tab bar directly; everything else lives behind "More". */
export const mobilePrimaryHrefs = ["/dashboard", "/devices", "/applications", "/requests"];

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
