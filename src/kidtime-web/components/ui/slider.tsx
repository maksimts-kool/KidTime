"use client"

import { Slider as SliderPrimitive } from "@base-ui/react/slider"

import { cn } from "@/lib/utils"

/**
 * A single-value slider: filled track, round thumb. The track has an explicit height because the
 * indicator inherits it. The accessible name goes on the thumb, which is the element that takes
 * focus and reports the value, so it is taken off the root and forwarded.
 *
 * `ticks` draws a mark under each stop, which is what makes a stepped range read as a set of
 * choices instead of a continuous dial.
 */
function Slider({
  className,
  ticks,
  "aria-label": label,
  ...props
}: SliderPrimitive.Root.Props<number> & { ticks?: number[] }) {
  return (
    <SliderPrimitive.Root data-slot="slider" className={cn("w-full select-none", className)} {...props}>
      <SliderPrimitive.Control className="flex h-6 w-full touch-none items-center select-none">
        <SliderPrimitive.Track className="relative h-2 w-full rounded-full bg-[#e2e8f0]">
          <SliderPrimitive.Indicator className="rounded-full bg-primary" />
          <SliderPrimitive.Thumb
            aria-label={label}
            className={cn(
              "size-5 rounded-full border-2 border-primary bg-white shadow-card transition-colors outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white",
              "data-dragging:bg-primary-soft",
              "data-disabled:cursor-not-allowed data-disabled:opacity-50"
            )}
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
      {ticks && (
        <div aria-hidden="true" className="mt-1 flex justify-between px-0.5">
          {ticks.map(tick => (
            <span key={tick} className="tabular text-[11px] text-ink-muted">
              {tick}
            </span>
          ))}
        </div>
      )}
    </SliderPrimitive.Root>
  )
}

export { Slider }
