"use client";

import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { MonitorCog, Search } from "lucide-react";
import { navItems } from "@/components/nav-items";
import type { DeviceSummary } from "@/lib/types";

const itemClass =
  "flex min-h-11 cursor-default items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink select-none data-[selected=true]:bg-primary-soft data-[selected=true]:text-primary [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-muted data-[selected=true]:[&_svg]:text-primary";

const headingClass =
  "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-muted";

/**
 * Ctrl+K / ⌘K: jump to a page or to one of the enrolled PCs. The popup is a plain white dialog on a
 * flat scrim, like every other one in the panel.
 */
export function CommandPalette({
  open,
  onOpenChange,
  devices,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  devices: Pick<DeviceSummary, "id" | "name" | "controlledUserName" | "isOnline">[];
}) {
  const router = useRouter();

  function go(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-scrim duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          aria-label="Search the panel"
          className="fixed top-[12vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-white text-ink shadow-popover outline-none duration-150 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <DialogPrimitive.Title className="sr-only">Search the panel</DialogPrimitive.Title>
          <Command loop label="Search the panel">
            <div className="flex items-center gap-3 border-b border-border px-4">
              <Search className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
              <Command.Input
                autoFocus
                placeholder="Go to a page or a PC…"
                className="h-14 w-full bg-transparent text-base text-ink outline-none placeholder:text-ink-muted"
              />
              <kbd className="hidden rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium text-ink-muted sm:block">
                Esc
              </kbd>
            </div>
            <Command.List className="max-h-[min(24rem,60dvh)] overflow-y-auto p-2">
              <Command.Empty className="px-3 py-8 text-center text-sm text-ink-muted">Nothing matches that.</Command.Empty>
              <Command.Group heading="Pages" className={headingClass}>
                {navItems.map(({ href, label, icon: Icon }) => (
                  <Command.Item key={href} value={`page ${label}`} keywords={[href]} onSelect={() => go(href)} className={itemClass}>
                    <Icon aria-hidden="true" />
                    {label}
                  </Command.Item>
                ))}
              </Command.Group>
              {devices.length > 0 && (
                <Command.Group heading="PCs" className={headingClass}>
                  {devices.map(device => (
                    <Command.Item
                      key={device.id}
                      value={`pc ${device.name}`}
                      keywords={device.controlledUserName ? [device.controlledUserName] : undefined}
                      onSelect={() => go(`/devices/${device.id}`)}
                      className={itemClass}
                    >
                      <MonitorCog aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{device.name}</span>
                      {device.controlledUserName && (
                        <span className="truncate text-xs text-ink-muted">{device.controlledUserName}</span>
                      )}
                      <span
                        aria-label={device.isOnline ? "Online" : "Offline"}
                        className={`size-2 shrink-0 rounded-full ${device.isOnline ? "bg-ok" : "bg-[#cbd5e1]"}`}
                      />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
