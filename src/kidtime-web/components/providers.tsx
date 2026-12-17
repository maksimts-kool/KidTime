"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { usePreferences } from "@/lib/preferences";

/**
 * Applies the panel's own settings to everything under it. `display: contents` keeps this wrapper
 * out of layout while the density variables (see globals.css) still reach every descendant.
 */
function PreferencesProvider({ children }: { children: ReactNode }) {
  const { preferences } = usePreferences();
  return (
    <div data-density={preferences.density} className="contents">
      {children}
    </div>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: true },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <PreferencesProvider>{children}</PreferencesProvider>
      <Toaster
        position="bottom-right"
        richColors
        theme="light"
        // Clear of the phone's bottom tab bar.
        mobileOffset={{ bottom: "84px", left: "16px", right: "16px" }}
      />
    </QueryClientProvider>
  );
}
