import { cn } from "@/lib/utils";

/** The KidTime mark - a shield with a clock face - as an inline SVG so it needs no request. */
export function KidTimeLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" role="img" aria-label="KidTime" className={cn("size-8 shrink-0", className)}>
      <rect width="512" height="512" rx="112" fill="#2563EB" />
      <path d="M256 84 124 132v108c0 90 56 150 132 188 76-38 132-98 132-188V132L256 84Z" fill="#FFFFFF" />
      <circle cx="256" cy="260" r="78" fill="#2563EB" />
      <circle cx="256" cy="260" r="64" fill="#FFFFFF" />
      <path d="M256 214v50l34 20" fill="none" stroke="#2563EB" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
