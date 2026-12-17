"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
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

/** Removes the PC's record from the server. It does not uninstall KidTime from the PC - the dialog says so. */
export function RemoveDevice({ deviceId, deviceName }: { deviceId: string; deviceName: string }) {
  const router = useRouter();
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/devices/${deviceId}`, { fallback: "The device could not be removed. Try again." });
      toast.success(`${deviceName} removed`, { description: "Its rules, history and credentials are gone from the server." });
      router.replace("/devices");
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="soft-danger" onClick={() => setOpen(true)} disabled={busy}>
        <Trash2 />
        Remove device
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deviceName} from the server?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes its rules, usage history, application links and device credentials. It does not uninstall KidTime from
              the PC; use &ldquo;Remove KidTime&rdquo; in that PC&apos;s screen-time window for that.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={remove}>
              Remove permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
