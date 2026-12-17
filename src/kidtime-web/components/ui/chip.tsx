import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A quick-pick pill: one of a few common answers laid out beside the precise control that can say
 * anything. Selected is a solid cobalt fill; the rest are white with a hairline border.
 */
function Chip({
  className,
  selected = false,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & { selected?: boolean }) {
  return (
    <button
      data-slot="chip"
      type={type}
      aria-pressed={selected}
      className={cn(
        "tabular inline-flex h-9 items-center justify-center rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white",
        "disabled:pointer-events-none disabled:opacity-50",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-white text-ink-secondary hover:border-input hover:bg-muted hover:text-ink",
        className
      )}
      {...props}
    />
  )
}

export { Chip }
