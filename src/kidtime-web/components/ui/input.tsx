import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-ink shadow-card outline-none transition-colors md:text-sm",
        "placeholder:text-ink-muted",
        "focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary-border",
        "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
        "aria-invalid:border-bad aria-invalid:ring-2 aria-invalid:ring-bad-border",
        className
      )}
      {...props}
    />
  )
}

function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn("text-sm leading-none font-medium text-ink select-none", className)}
      {...props}
    />
  )
}

export { Input, Label }
