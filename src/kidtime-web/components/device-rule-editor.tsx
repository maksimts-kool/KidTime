"use client";

import { useEffect, useState } from "react";
import { Check, Languages, MonitorSmartphone, TimerOff, UserRound } from "lucide-react";
import { toast } from "sonner";
import { api, describeApiError } from "@/lib/api-client";
import { useRefresh } from "@/lib/use-refresh";
import { agentLanguages, type AgentLanguage, type DeviceRule, type WindowsUserAccount } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Input, Label } from "@/components/ui/input";
import { SwitchField } from "@/components/ui/switch";

const MIN_IDLE_SECONDS = 30;
const MAX_IDLE_SECONDS = 3600;
const idlePresets = [2, 5, 10, 15];

type FormValues = {
  controlledUserSid: string;
  language: AgentLanguage;
  openWindowAtSignIn: boolean;
  /** Typed as minutes, because that is how a parent thinks of it; converted to seconds on save. */
  idleMinutes: string;
};

function valuesOf(rule: DeviceRule): FormValues {
  return {
    controlledUserSid: rule.controlledUserSid ?? "",
    language: rule.language ?? "English",
    openWindowAtSignIn: rule.openWindowAtSignIn,
    idleMinutes: String(Math.round((rule.idleThresholdSeconds / 60) * 10) / 10),
  };
}

const idleSeconds = (minutes: string) => Math.min(MAX_IDLE_SECONDS, Math.max(MIN_IDLE_SECONDS, Math.round(Number(minutes) * 60)));
const idleValid = (minutes: string) => minutes.trim() !== "" && Number.isFinite(Number(minutes)) && Number(minutes) > 0;

function sameValues(left: FormValues, right: FormValues) {
  return (
    left.controlledUserSid === right.controlledUserSid &&
    left.language === right.language &&
    left.openWindowAtSignIn === right.openWindowAtSignIn &&
    idleSeconds(left.idleMinutes) === idleSeconds(right.idleMinutes)
  );
}

/**
 * Everything about the PC's rule except its schedule and daily limit, which the schedule card
 * above edits and saves on its own - so this form neither sends them nor overwrites them.
 *
 * The form is long and the page goes on below it, so its save bar floats at the foot of the
 * window while anything has changed, rather than waiting at the end of the form for a parent who
 * changed the account at the top and scrolled on.
 */
export function DeviceRuleEditor({ deviceId, rule, accounts }: { deviceId: string; rule: DeviceRule; accounts: WindowsUserAccount[] }) {
  const refresh = useRefresh();
  const stored = valuesOf(rule);
  const [seen, setSeen] = useState(stored);
  const [base, setBase] = useState(stored);
  const [values, setValues] = useState(stored);
  const [busy, setBusy] = useState(false);
  const hasChanges = !sameValues(values, base);
  // The page refreshes itself on a timer. A rule that changed underneath an untouched form
  // replaces it; one that changed under an edit in progress leaves the edit alone. Comparing with
  // what was last *seen* from the server (not with what was just saved) is what stops a save from
  // flashing the old values back until the refresh arrives.
  if (!sameValues(stored, seen)) {
    setSeen(stored);
    if (!hasChanges) {
      setBase(stored);
      setValues(stored);
    }
  }
  const idleOk = idleValid(values.idleMinutes);

  useEffect(() => {
    if (!hasChanges) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasChanges]);

  function change(patch: Partial<FormValues>) {
    setValues(current => ({ ...current, ...patch }));
  }

  async function save() {
    if (!idleOk) {
      toast.error("Enter how many minutes of no input count as idle.");
      return;
    }
    setBusy(true);
    try {
      await api.put(`/devices/${deviceId}/rules`, {
        controlledUserSid: values.controlledUserSid || null,
        language: values.language,
        openWindowAtSignIn: values.openWindowAtSignIn,
        idleThresholdSeconds: idleSeconds(values.idleMinutes),
      }, { fallback: "The PC settings could not be saved. Check the values and try again." });
      setBase(values);
      toast.success("PC settings saved", { description: "The PC picks them up with its next sync." });
      refresh();
    } catch (failure) {
      toast.error(describeApiError(failure));
    } finally {
      setBusy(false);
    }
  }

  const selectedMissing =
    values.controlledUserSid !== "" && !accounts.some(account => account.sid === values.controlledUserSid);

  return (
    <div className="grid gap-4">
      <Card id="account" className="scroll-mt-20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserRound className="size-4 text-primary" aria-hidden="true" />
            Child&apos;s Windows account
          </CardTitle>
          <CardDescription>
            KidTime counts usage and enforces limits only while this Windows profile is signed in. Create the child as a Standard User in
            Windows, wait up to a minute for it to appear here, then select it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div role="radiogroup" aria-label="Child's Windows account" className="grid gap-2">
            <AccountOption
              selected={values.controlledUserSid === ""}
              onSelect={() => change({ controlledUserSid: "" })}
              title="No account selected"
              detail="Protection is inactive - nothing is enforced."
            />
            {selectedMissing && (
              <AccountOption
                selected
                onSelect={() => undefined}
                title={rule.controlledUserName ?? "Previously selected account"}
                detail="Not currently reported by the PC."
                badge={<Badge variant="warn">Not reported</Badge>}
              />
            )}
            {accounts.map(account => {
              const unavailable = !account.isEnabled || account.isAdministrator;
              return (
                <AccountOption
                  key={account.sid}
                  selected={values.controlledUserSid === account.sid}
                  disabled={unavailable}
                  onSelect={() => change({ controlledUserSid: account.sid })}
                  title={account.displayName || account.accountName}
                  detail={account.accountName}
                  badge={
                    account.isAdministrator ? (
                      <Badge variant="bad">Administrator</Badge>
                    ) : !account.isEnabled ? (
                      <Badge variant="idle">Disabled</Badge>
                    ) : undefined
                  }
                />
              );
            })}
            {accounts.length === 0 && <p className="text-sm text-ink-muted">The PC has not reported any Windows accounts yet.</p>}
          </div>
          <p className="mt-3 text-xs text-ink-muted">Administrator and disabled accounts cannot be selected: an administrator is outside what KidTime can control.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Languages className="size-4 text-primary" aria-hidden="true" />
            Language on the PC
          </CardTitle>
          <CardDescription>
            Notifications, the countdown card and the child&apos;s screen-time window use this language. This panel stays in English.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div role="radiogroup" aria-label="Language on the PC" className="grid max-w-md gap-2 sm:grid-cols-2">
            {agentLanguages.map(language => {
              const active = values.language === language.value;
              return (
                <button
                  key={language.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => change({ language: language.value })}
                  className={cn(
                    "flex h-11 items-center justify-between gap-2 rounded-xl border px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "border-primary bg-primary-soft text-primary" : "border-border bg-white text-ink hover:bg-background"
                  )}
                >
                  {language.label}
                  {active && <Check className="size-4" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MonitorSmartphone className="size-4 text-primary" aria-hidden="true" />
            The KidTime window on the PC
          </CardTitle>
          <CardDescription>Where the child reads how much time is left and how to ask you for more.</CardDescription>
        </CardHeader>
        <CardContent>
          <SwitchField
            title="Open it when the child signs in"
            description="The window appears once per sign-in and can be closed straight away. It changes no rule - a tray icon is easy never to notice, and this is how the child learns the window is there."
            checked={values.openWindowAtSignIn}
            onCheckedChange={checked => change({ openWindowAtSignIn: checked })}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TimerOff className="size-4 text-primary" aria-hidden="true" />
            Idle detection
          </CardTitle>
          <CardDescription>Usage pauses after this long without keyboard or mouse input, so time away from the screen is not counted.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick idle times">
            {idlePresets.map(minutes => (
              <Chip key={minutes} selected={idleOk && idleSeconds(values.idleMinutes) === minutes * 60} onClick={() => change({ idleMinutes: String(minutes) })}>
                {minutes}m
              </Chip>
            ))}
          </div>
          <div className="grid max-w-56 gap-1.5">
            <Label htmlFor="idle-minutes">Minutes until idle</Label>
            <Input
              id="idle-minutes"
              type="number"
              inputMode="decimal"
              min={0.5}
              max={60}
              step={0.5}
              value={values.idleMinutes}
              aria-invalid={!idleOk}
              onChange={event => change({ idleMinutes: event.target.value })}
            />
            <p className="text-xs text-ink-muted">Between 30 seconds and 60 minutes.</p>
          </div>
        </CardContent>
      </Card>

      {hasChanges && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+0.75rem)] z-30 flex justify-center px-4 lg:bottom-6">
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center gap-3 rounded-2xl border border-border bg-white px-4 py-3 shadow-popover animate-in fade-in-0 slide-in-from-bottom-4"
          >
            <p className="min-w-0 flex-1 text-sm font-medium text-ink">You have unsaved changes.</p>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setValues(base)}>
                Discard
              </Button>
              <Button disabled={busy || !idleOk} onClick={save}>
                {busy ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AccountOption({
  selected,
  disabled = false,
  onSelect,
  title,
  detail,
  badge,
}: {
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  title: string;
  detail: string;
  badge?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary bg-primary-soft" : "border-border bg-white hover:bg-background",
        disabled && "cursor-not-allowed bg-muted opacity-70 hover:bg-muted"
      )}
    >
      <span
        aria-hidden="true"
        className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border-2", selected ? "border-primary" : "border-input")}
      >
        {selected && <span className="size-2 rounded-full bg-primary" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{title}</span>
        <span className="block truncate text-xs text-ink-muted">{detail}</span>
      </span>
      {badge}
    </button>
  );
}
