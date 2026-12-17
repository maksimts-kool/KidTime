import * as React from "react"

import { cn } from "@/lib/utils"

/** What a list says when it has nothing in it: an icon, one sentence of what and why, and an optional next step. */
function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center gap-3 rounded-2xl border border-dashed border-input bg-white px-6 py-12 text-center",
        className
      )}
    >
      {icon && (
        <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary [&_svg]:size-6">
          {icon}
        </span>
      )}
      <div className="grid max-w-sm gap-1">
        <h3 className="text-base font-semibold text-ink">{title}</h3>
        {description && <p className="text-sm text-pretty text-ink-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export { EmptyState }
