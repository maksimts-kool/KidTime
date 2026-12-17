"use client";

import { useState } from "react";
import { appPath } from "@/lib/paths";
import { cn } from "@/lib/utils";

const sizes = {
  /** Beside a legend swatch or inside a dense row, where the name carries the identity. */
  xs: "size-4 rounded-[4px] text-[9px]",
  sm: "size-7 rounded-md text-xs",
  md: "size-9 rounded-lg text-sm",
  lg: "size-14 rounded-xl text-xl",
} as const;

export type ApplicationIconSize = keyof typeof sizes;

/**
 * An application's own icon where the PC sent one, and otherwise a monogram tile - the first
 * letter of its name, in cobalt or slate depending on the name so a list reads as a row of
 * distinct things. A picture that fails to load falls back to the monogram too.
 */
export function ApplicationIcon({
  applicationId,
  displayName,
  hasIcon,
  size = "md",
}: {
  applicationId: string;
  displayName: string;
  hasIcon: boolean;
  size?: ApplicationIconSize;
}) {
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const showImage = hasIcon && failedFor !== applicationId;
  const letter = displayName.trim().charAt(0).toUpperCase() || "?";
  const cobalt = Array.from(displayName).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 2 === 0;

  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden border font-semibold select-none",
        showImage
          ? "border-border bg-white"
          : cobalt
            ? "border-primary-border bg-primary-soft text-primary"
            : "border-idle-border bg-idle-soft text-idle",
        sizes[size]
      )}
    >
      {showImage ? (
        // The icon is a plain PNG from the panel's own proxy; there is nothing for next/image to optimise.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={appPath(`/api/backend/applications/${applicationId}/icon`)}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-contain"
          onError={() => setFailedFor(applicationId)}
        />
      ) : (
        <span aria-hidden="true">{letter}</span>
      )}
    </span>
  );
}
