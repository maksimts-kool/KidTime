"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { usePreferences } from "@/lib/preferences";

/**
 * Keeps the panel current without a reload: every N seconds (the parent's own setting) it re-runs
 * the server components - which is where the header's counts come from - and refetches any query
 * on screen. Nothing happens while the tab is hidden, and one refresh runs when it comes back.
 */
export function AutoRefresh() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { preferences } = usePreferences();
  const seconds = preferences.autoRefreshSeconds;

  useEffect(() => {
    if (seconds === 0) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      void queryClient.invalidateQueries();
    };
    const timer = window.setInterval(refresh, seconds * 1000);
    return () => window.clearInterval(timer);
  }, [seconds, router, queryClient]);

  return null;
}
