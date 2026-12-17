import { MonitorUp } from "lucide-react";
import { AddDevice } from "@/components/add-device";
import { Card, CardContent } from "@/components/ui/card";

/** The welcome a panel with no PC gets: one sentence of what happens next and the button that starts it. */
export function EmptyDevices() {
  return (
    <Card>
      <CardContent className="flex min-h-80 flex-col items-center justify-center gap-1 px-6 py-12 text-center">
        <span className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <MonitorUp className="size-7" aria-hidden="true" />
        </span>
        <h2 className="text-xl font-semibold tracking-tight text-ink">Add your first Windows PC</h2>
        <p className="mt-1 mb-5 max-w-md text-sm text-pretty text-ink-muted">
          Download the Windows setup, copy the one-time code, and choose the child&apos;s account. Three short steps, all from this page.
        </p>
        <AddDevice size="lg" />
      </CardContent>
    </Card>
  );
}
