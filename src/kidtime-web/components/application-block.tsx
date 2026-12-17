"use client";

import { useState } from "react";
import { Ban, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { api, describeApiError } from "@/lib/api-client";
import { useRefresh } from "@/lib/use-refresh";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Blocks or unblocks one application, saved at once. Blocking asks first - it closes the
 * application on the child's screen after a warning - and unblocking does not, like the PC's own
 * block. The block also holds offline, from the cached rules.
 */
export function ApplicationBlock({
  applicationId,
  displayName,
  blocked,
  size = "md",
}: {
  applicationId: string;
  displayName: string;
  blocked: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function set(manuallyBlocked: boolean) {
    setBusy(true);
    try {
      await api.put(`/applications/${applicationId}/rules`, { manuallyBlocked }, { fallback: "The change could not be saved." });
      toast.success(manuallyBlocked ? `${displayName} blocked` : `${displayName} unblocked`, {
        description: manuallyBlocked ? "It closes whenever it starts, until you unblock it." : "The child can open it again after the next sync.",
      });
      setOpen(false);
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  if (blocked) {
    return (
      <Button variant="outline" size={size} onClick={() => set(false)} disabled={busy}>
        <CircleCheck />
        {busy ? "Unblocking…" : "Unblock"}
      </Button>
    );
  }

  return (
    <>
      <Button variant="soft-danger" size={size} onClick={() => setOpen(true)} disabled={busy}>
        <Ban />
        Block
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Block {displayName}?</AlertDialogTitle>
            <AlertDialogDescription>
              If it is open, the child gets a warning and it closes. It keeps closing whenever it starts until you unblock it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            {/* The dialog closes as the request leaves; a failure is reported by a toast, which outlives it. */}
            <AlertDialogAction disabled={busy} onClick={() => set(true)}>
              Block
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
