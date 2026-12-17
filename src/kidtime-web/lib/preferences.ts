"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * What a parent can configure about the panel itself. Everything here is presentation: it is kept
 * in this browser's localStorage, never sent anywhere, and changes nothing a PC enforces.
 */
export type Density = "comfortable" | "compact";
export type AutoRefreshSeconds = 0 | 15 | 30 | 60;

export type DashboardWidgets = {
  pendingBanner: boolean;
  scheduleStrip: boolean;
  statsRow: boolean;
  topApps: boolean;
  weeklyTrend: boolean;
};

export type Preferences = {
  density: Density;
  sidebarCollapsed: boolean;
  autoRefreshSeconds: AutoRefreshSeconds;
  showMicrosoftApps: boolean;
  dashboardWidgets: DashboardWidgets;
};

export const autoRefreshOptions: AutoRefreshSeconds[] = [0, 15, 30, 60];

export const defaultPreferences: Preferences = Object.freeze({
  density: "comfortable",
  sidebarCollapsed: false,
  autoRefreshSeconds: 30,
  showMicrosoftApps: false,
  dashboardWidgets: Object.freeze({
    pendingBanner: true,
    scheduleStrip: true,
    statsRow: true,
    topApps: true,
    weeklyTrend: true,
  }),
}) as Preferences;

const storageKey = "kidtime.preferences.v1";

/** Reads whatever was stored and keeps only values that are valid, so a stale or edited entry cannot break the panel. */
function parse(raw: string | null): Preferences {
  if (!raw) return defaultPreferences;
  let stored: Partial<Record<keyof Preferences, unknown>>;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return defaultPreferences;
    stored = value as typeof stored;
  } catch {
    return defaultPreferences;
  }
  const widgets = (typeof stored.dashboardWidgets === "object" && stored.dashboardWidgets !== null
    ? stored.dashboardWidgets
    : {}) as Partial<Record<keyof DashboardWidgets, unknown>>;
  const defaults = defaultPreferences.dashboardWidgets;
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  return {
    density: stored.density === "compact" ? "compact" : "comfortable",
    sidebarCollapsed: flag(stored.sidebarCollapsed, defaultPreferences.sidebarCollapsed),
    autoRefreshSeconds: autoRefreshOptions.includes(stored.autoRefreshSeconds as AutoRefreshSeconds)
      ? (stored.autoRefreshSeconds as AutoRefreshSeconds)
      : defaultPreferences.autoRefreshSeconds,
    showMicrosoftApps: flag(stored.showMicrosoftApps, defaultPreferences.showMicrosoftApps),
    dashboardWidgets: {
      pendingBanner: flag(widgets.pendingBanner, defaults.pendingBanner),
      scheduleStrip: flag(widgets.scheduleStrip, defaults.scheduleStrip),
      statsRow: flag(widgets.statsRow, defaults.statsRow),
      topApps: flag(widgets.topApps, defaults.topApps),
      weeklyTrend: flag(widgets.weeklyTrend, defaults.weeklyTrend),
    },
  };
}

// useSyncExternalStore compares snapshots by identity, so the snapshot is parsed once per change
// to the stored text and the same object is handed back until that text changes again.
let cachedRaw: string | null | undefined;
let cachedSnapshot: Preferences = defaultPreferences;
// Set once a write has been refused (private mode, policy): from then on the in-memory value is
// the truth for this visit, because re-reading empty storage would throw the change away.
let storageRefused = false;
const listeners = new Set<() => void>();

function getSnapshot(): Preferences {
  if (storageRefused) return cachedSnapshot;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKey);
  } catch {
    // Storage blocked (private mode, policy): the defaults hold for this visit.
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedSnapshot = parse(raw);
  }
  return cachedSnapshot;
}

/** The server cannot see localStorage; a stable constant keeps hydration from looping. */
function getServerSnapshot(): Preferences {
  return defaultPreferences;
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(next: Preferences) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    storageRefused = true;
    cachedSnapshot = next;
  }
  emit();
}

export type PreferencesUpdate = Partial<Omit<Preferences, "dashboardWidgets">> & {
  dashboardWidgets?: Partial<DashboardWidgets>;
};

export function updatePreferences(update: PreferencesUpdate) {
  const current = getSnapshot();
  write({
    ...current,
    ...update,
    dashboardWidgets: { ...current.dashboardWidgets, ...update.dashboardWidgets },
  });
}

export function resetPreferences() {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    storageRefused = true;
  }
  cachedSnapshot = defaultPreferences;
  cachedRaw = undefined;
  emit();
}

export function usePreferences() {
  const preferences = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const update = useCallback((next: PreferencesUpdate) => updatePreferences(next), []);
  const reset = useCallback(() => resetPreferences(), []);
  return { preferences, update, reset };
}
