"use client"

import * as React from "react"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"

import { cn } from "@/lib/utils"

type TabsVariant = "pill" | "underline"

/**
 * Two looks for the same control. `pill` is a segmented strip with the selected tab raised in
 * white; `underline` is a row of plain labels with a cobalt rule under the selected one. The list
 * carries the variant and the tabs read it, so the choice is made in one place.
 */
function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("flex flex-col gap-4", className)} {...props} />
}

function TabsList({
  className,
  variant = "pill",
  ...props
}: TabsPrimitive.List.Props & { variant?: TabsVariant }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(
        "group/tabs-list flex w-fit max-w-full items-center overflow-x-auto no-scrollbar",
        variant === "pill" && "gap-1 rounded-xl bg-muted p-1",
        variant === "underline" && "w-full gap-1 border-b border-border",
        className
      )}
      {...props}
    />
  )
}

function TabsTab({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-tab"
      // Inside a form, a tab must never be the button that submits it.
      type="button"
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap text-ink-muted transition-colors outline-none",
        "hover:text-ink focus-visible:ring-2 focus-visible:ring-ring",
        "data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
        // pill
        "group-data-[variant=pill]/tabs-list:h-8 group-data-[variant=pill]/tabs-list:rounded-lg group-data-[variant=pill]/tabs-list:px-3.5",
        "group-data-[variant=pill]/tabs-list:data-active:bg-white group-data-[variant=pill]/tabs-list:data-active:text-ink group-data-[variant=pill]/tabs-list:data-active:shadow-card",
        // underline
        "group-data-[variant=underline]/tabs-list:-mb-px group-data-[variant=underline]/tabs-list:h-10 group-data-[variant=underline]/tabs-list:border-b-2 group-data-[variant=underline]/tabs-list:border-transparent group-data-[variant=underline]/tabs-list:px-3",
        "group-data-[variant=underline]/tabs-list:data-active:border-primary group-data-[variant=underline]/tabs-list:data-active:text-primary",
        className
      )}
      {...props}
    />
  )
}

function TabsPanel({ className, ...props }: TabsPrimitive.Panel.Props) {
  return <TabsPrimitive.Panel data-slot="tabs-panel" className={cn("outline-none", className)} {...props} />
}

export { Tabs, TabsList, TabsPanel, TabsTab }
export type { TabsVariant }
