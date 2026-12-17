"use client"

import { Progress as ProgressPrimitive } from "@base-ui/react/progress"

import { cn } from "@/lib/utils"

type ProgressTone = "brand" | "ok" | "warn" | "bad"

const fills: Record<ProgressTone, string> = {
  brand: "bg-primary",
  ok: "bg-ok",
  warn: "bg-warn",
  bad: "bg-bad",
}

/** A flat bar on an opaque track. The tone says whether the number is healthy, close, or spent. */
function Progress({
  className,
  tone = "brand",
  value,
  ...props
}: ProgressPrimitive.Root.Props & { tone?: ProgressTone }) {
  return (
    <ProgressPrimitive.Root data-slot="progress" value={value} className={cn("w-full", className)} {...props}>
      <ProgressPrimitive.Track className="relative h-2 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
        <ProgressPrimitive.Indicator className={cn("h-full rounded-full transition-all duration-300", fills[tone])} />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  )
}

export { Progress }
export type { ProgressTone }
