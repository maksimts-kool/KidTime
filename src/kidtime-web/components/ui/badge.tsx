import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/** The tone palette in one place, so a badge, a status tile and a banner never disagree. */
export const toneStyles = {
  ok: "border-ok-border bg-ok-soft text-ok",
  warn: "border-warn-border bg-warn-soft text-warn",
  bad: "border-bad-border bg-bad-soft text-bad",
  idle: "border-idle-border bg-idle-soft text-idle",
  brand: "border-primary-border bg-primary-soft text-primary",
} as const

/** The solid dot colour that goes with each tone. */
export const toneDots = {
  ok: "bg-ok",
  warn: "bg-warn",
  bad: "bg-bad",
  idle: "bg-idle",
  brand: "bg-primary",
} as const

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap tabular [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        ...toneStyles,
        outline: "border-border bg-white text-ink-secondary",
      },
    },
    defaultVariants: { variant: "idle" },
  }
)

type BadgeProps = React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & {
    /** A small solid dot before the label, in the badge's own tone. */
    dot?: boolean
  }

function Badge({ className, variant = "idle", dot, children, ...props }: BadgeProps) {
  const tone = variant && variant !== "outline" ? variant : null
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && <span aria-hidden="true" className={cn("size-1.5 rounded-full", tone ? toneDots[tone] : "bg-ink-muted")} />}
      {children}
    </span>
  )
}

export { Badge, badgeVariants }
