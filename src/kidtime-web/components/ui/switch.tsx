"use client"

import type { ReactNode } from "react"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"

import { cn } from "@/lib/utils"

type SwitchSize = "sm" | "default"

/**
 * The track and thumb only. Every control below renders this inside its own root, so the
 * clickable area is the row - the track is just what the row looks like.
 *
 * Never wrap a switch in a <label>: the label and the control both handle the click and it
 * toggles twice. The label text lives inside the root instead.
 */
function SwitchTrack({ size = "default" }: { size?: SwitchSize }) {
  return (
    <span
      data-slot="switch-track"
      data-size={size}
      className="pointer-events-none relative inline-flex shrink-0 items-center rounded-full bg-[#cbd5e1] transition-colors group-data-[checked]/switch-control:bg-primary data-[size=default]:h-6 data-[size=default]:w-11 data-[size=sm]:h-5 data-[size=sm]:w-9"
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block translate-x-0.5 rounded-full bg-white shadow-sm transition-transform group-data-[size=default]/switch-control:size-5 group-data-[size=sm]/switch-control:size-4 group-data-[size=default]/switch-control:group-data-[checked]/switch-control:translate-x-[22px] group-data-[size=sm]/switch-control:group-data-[checked]/switch-control:translate-x-[18px]"
      />
    </span>
  )
}

const controlClasses =
  "group/switch-control cursor-pointer text-left transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white data-disabled:cursor-not-allowed data-disabled:opacity-50"

/** The bare toggle, for the rare place where the surrounding row is not ours to claim. */
function Switch({
  className,
  size = "default",
  ...props
}: SwitchPrimitive.Root.Props & { size?: SwitchSize }) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(controlClasses, "inline-flex shrink-0 items-center rounded-full", className)}
      {...props}
    >
      <SwitchTrack size={size} />
    </SwitchPrimitive.Root>
  )
}

/**
 * A whole settings row that is itself the switch: the title, the description, and the track all
 * sit inside the control, so anywhere in the row toggles it.
 */
function SwitchField({
  title,
  description,
  className,
  size = "default",
  ...props
}: Omit<SwitchPrimitive.Root.Props, "children"> & {
  title: ReactNode
  description?: ReactNode
  size?: SwitchSize
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch-field"
      data-size={size}
      aria-label={typeof title === "string" ? title : undefined}
      className={cn(
        controlClasses,
        "flex w-full items-start gap-4 rounded-xl border border-border bg-white p-4",
        "hover:bg-background data-checked:border-primary-border data-checked:bg-primary-soft",
        className
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm leading-snug font-medium text-ink">{title}</span>
        {description && <span className="text-sm leading-normal font-normal text-ink-muted">{description}</span>}
      </span>
      <SwitchTrack size={size} />
    </SwitchPrimitive.Root>
  )
}

/** The compact form, for a label and a toggle sharing a narrow column - the weekday rows of a schedule. */
function SwitchOption({
  label,
  className,
  size = "default",
  ...props
}: Omit<SwitchPrimitive.Root.Props, "children"> & {
  label: ReactNode
  size?: SwitchSize
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch-option"
      data-size={size}
      aria-label={typeof label === "string" ? label : undefined}
      className={cn(
        controlClasses,
        "flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium text-ink",
        "hover:bg-background data-checked:border-primary-border data-checked:bg-primary-soft",
        className
      )}
      {...props}
    >
      <span className="truncate">{label}</span>
      <SwitchTrack size={size} />
    </SwitchPrimitive.Root>
  )
}

export { Switch, SwitchField, SwitchOption }
