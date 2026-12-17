import * as React from "react"

import { cn } from "@/lib/utils"

/** A placeholder block while data loads: an opaque slate fill that gently pulses. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden="true" className={cn("animate-pulse rounded-lg bg-[#e2e8f0]", className)} {...props} />
}

export { Skeleton }
