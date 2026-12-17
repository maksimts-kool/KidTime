"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";

/**
 * What every mutation does when it succeeds: re-run the server components (which is where the
 * pages, the header counts and the rule revisions come from) and refetch any query on screen.
 */
export function useRefresh() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return useCallback(() => {
    router.refresh();
    void queryClient.invalidateQueries();
  }, [router, queryClient]);
}
