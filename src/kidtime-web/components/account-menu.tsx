"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { endSession } from "@/components/sign-out";
import { autoRefreshOptions, usePreferences, type AutoRefreshSeconds, type Density } from "@/lib/preferences";

const refreshLabel = (seconds: AutoRefreshSeconds) => (seconds === 0 ? "Off" : `Every ${seconds} seconds`);

/**
 * Who is signed in, the two settings a parent changes most often, and the way out. It sits in the
 * header at every screen size, so a phone can still sign out.
 */
export function AccountMenu({ email }: { email: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { preferences, update } = usePreferences();
  const initial = email.trim().charAt(0).toUpperCase() || "?";

  async function signOut() {
    await endSession();
    queryClient.clear();
    router.replace("/login");
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="md" className="gap-2 pr-2 pl-1.5" aria-label={`Account: ${email}`} />}
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initial}
        </span>
        <span className="hidden max-w-48 truncate text-sm font-normal text-ink-secondary md:inline">{email}</span>
        <ChevronDown className="text-ink-muted" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block text-xs font-normal text-ink-muted">Signed in as</span>
            <span className="block truncate text-sm font-medium text-ink">{email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Density</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={preferences.density} onValueChange={value => update({ density: value as Density })}>
            <DropdownMenuRadioItem value="comfortable">Comfortable</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="compact">Compact</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Auto-refresh</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={String(preferences.autoRefreshSeconds)}
            onValueChange={value => update({ autoRefreshSeconds: Number(value) as AutoRefreshSeconds })}
          >
            {autoRefreshOptions.map(seconds => (
              <DropdownMenuRadioItem key={seconds} value={String(seconds)}>
                {refreshLabel(seconds)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={signOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
