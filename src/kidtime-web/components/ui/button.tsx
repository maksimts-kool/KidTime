import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * Solid buttons in Cobalt Blue. Every variant is an opaque fill or a transparent one over an
 * opaque surface - there is no translucency.
 *
 * A button that navigates is `<Button nativeButton={false} render={<Link href="…" />}>`; Base UI
 * otherwise expects a native <button> and logs an error on every render.
 */
const buttonVariants = cva(
  [
    "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent",
    "text-sm font-medium whitespace-nowrap select-none outline-none transition-colors",
    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-white",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground shadow-card hover:bg-primary-hover",
        secondary: "bg-primary-soft text-primary hover:bg-[#dbeafe]",
        outline: "border-border bg-white text-ink shadow-card hover:border-input hover:bg-muted",
        ghost: "text-ink-secondary hover:bg-muted hover:text-ink aria-expanded:bg-muted aria-expanded:text-ink",
        danger: "bg-bad text-white shadow-card hover:bg-[#be123c]",
        "soft-danger": "border-bad-border bg-bad-soft text-bad hover:bg-[#ffe4e6]",
      },
      size: {
        xs: "h-7 gap-1 rounded-md px-2 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-8 px-3 text-sm",
        md: "h-10 px-4",
        lg: "h-11 px-5 text-base",
        icon: "size-10",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
)

function Button({
  className,
  variant = "primary",
  size = "md",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Button, buttonVariants }
