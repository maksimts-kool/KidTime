import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A native <select> dressed like the panel's inputs. A native control is the right choice for a
 * short list: it is keyboard- and screen-reader-complete everywhere, including on a phone.
 */
function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        "h-10 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-ink shadow-card outline-none transition-colors md:text-sm",
        "focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary-border",
        "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
        className
      )}
      {...props}
    />
  )
}

export { NativeSelect }
