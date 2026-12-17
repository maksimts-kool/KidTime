"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Download,
  LoaderCircle,
  MonitorCog,
  Plus,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { api, describeApiError } from "@/lib/api-client";
import { formatBytes } from "@/lib/format";
import { appPath } from "@/lib/paths";
import { useRefresh } from "@/lib/use-refresh";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";

type Installer = {
  available: boolean;
  fileName: string | null;
  version: string | null;
  sizeBytes: number | null;
  sha256: string | null;
};

type Enrollment = {
  id: string;
  token: string;
  expiresAtUtc: string;
  serverUrl: string | null;
};

type EnrollmentStatus = {
  status: "pending" | "finishing" | "connected" | "expired";
  device?: { id: string; name: string; controlledUserName: string | null; isOnline: boolean };
};

const steps = ["Download setup", "Copy the code", "Connect"];
const VALID_MINUTES = 30;

/**
 * Enrolls a Windows PC in three steps without leaving the panel: get the setup file, copy the
 * one-time setup code, and watch for the PC to connect. The code carries no parent credential and
 * no rule data - only a single-use token and the server's certificate fingerprint - so an
 * intercepted one can do nothing beyond enrolling one PC before it expires.
 */
export function AddDevice({ size = "md", variant = "primary" }: { size?: "sm" | "md" | "lg"; variant?: "primary" | "secondary" | "outline" }) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [installer, setInstaller] = useState<Installer | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [defaultUrl, setDefaultUrl] = useState("");
  const [urlOverride, setUrlOverride] = useState<string | null>(null);
  const [status, setStatus] = useState<EnrollmentStatus>({ status: "pending" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const enrollmentId = enrollment?.id;
  const connected = status.status === "connected" && status.device;
  const serverUrl = (urlOverride ?? (enrollment?.serverUrl?.trim() || defaultUrl)).trim();
  const setupCode = enrollment ? buildSetupCode(serverUrl, enrollment.token) : null;
  const expiresInSeconds = enrollment ? Math.max(0, Math.round((new Date(enrollment.expiresAtUtc).getTime() - now) / 1000)) : 0;
  const expired = Boolean(enrollment) && (status.status === "expired" || expiresInSeconds === 0);

  function reset() {
    setStep(0);
    setInstaller(null);
    setDownloaded(false);
    setEnrollment(null);
    setUrlOverride(null);
    setStatus({ status: "pending" });
    setError("");
    setCopied(null);
  }

  async function changeOpen(value: boolean) {
    setOpen(value);
    reset();
    if (!value) return;
    try {
      setInstaller(await api.get<Installer>("/installer"));
    } catch (failure) {
      setError(describeApiError(failure));
    }
  }

  async function createToken() {
    setBusy(true);
    setError("");
    try {
      const created = await api.post<Enrollment>("/enrollment-tokens", { validForMinutes: VALID_MINUTES }, {
        fallback: "KidTime could not create an enrollment code. Check that the server is running and try again.",
      });
      setDefaultUrl(`https://${window.location.hostname}:5081`);
      setEnrollment(created);
      setStatus({ status: "pending" });
      setNow(Date.now());
      return true;
    } catch (failure) {
      const message = describeApiError(failure);
      setError(message);
      toast.error(message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  // The expiry countdown ticks only while the wizard is on screen.
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  // Step 3: ask the server every two seconds whether the PC has come up.
  useEffect(() => {
    if (!open || step !== 2 || !enrollmentId || status.status === "connected" || status.status === "expired") return;
    let cancelled = false;
    async function check() {
      try {
        const next = await api.get<EnrollmentStatus>(`/enrollment-tokens/${enrollmentId}`);
        if (cancelled) return;
        setStatus(next);
        if (next.status === "connected") {
          toast.success(`${next.device?.name ?? "The PC"} is connected`);
          refresh();
        }
      } catch {
        // A missed poll is not worth interrupting for; the next one runs in two seconds.
      }
    }
    void check();
    const timer = window.setInterval(check, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enrollmentId, open, step, status.status, refresh]);

  async function goNext() {
    if (step === 0 && !enrollment && !(await createToken())) return;
    setStep(current => Math.min(steps.length - 1, current + 1));
  }

  async function regenerate() {
    if (await createToken()) toast.success("New code created");
  }

  async function copy(value: string, kind: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      toast.success("Copied");
      window.setTimeout(() => setCopied(current => (current === kind ? null : current)), 1800);
    } catch {
      toast.error("Could not copy. Select the text and copy it by hand.");
    }
  }

  return (
    <>
      <Button variant={variant} size={size} onClick={() => void changeOpen(true)}>
        <Plus />
        Add device
      </Button>
      <Dialog open={open} onOpenChange={value => void changeOpen(value)}>
        <DialogContent size="lg">
          {connected && status.device ? (
            <>
              <DialogHeader className="items-center pt-8 text-center">
                <span className="mx-auto mb-1 flex size-16 items-center justify-center rounded-full border border-ok-border bg-ok-soft text-ok">
                  <CheckCircle2 className="size-9" aria-hidden="true" />
                </span>
                <DialogTitle className="text-xl">{status.device.name} is connected</DialogTitle>
                <DialogDescription>
                  KidTime is running{status.device.controlledUserName ? ` and controlling ${status.device.controlledUserName}` : ""}. This PC is
                  ready for limits, schedules and application rules.
                </DialogDescription>
              </DialogHeader>
              <DialogBody>
                <div className="rounded-xl border border-ok-border bg-ok-soft p-4 text-sm">
                  <p className="flex items-center gap-2 font-semibold text-ok">
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    Secure enrollment complete
                  </p>
                  <p className="mt-1 text-ink-secondary">The one-time code has been used and can never connect another PC.</p>
                </div>
              </DialogBody>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Close
                </Button>
                <Button nativeButton={false} render={<Link href={`/devices/${status.device.id}`} onClick={() => setOpen(false)} />}>
                  Open device settings
                  <ArrowRight />
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Add a Windows PC</DialogTitle>
                <DialogDescription>Three steps, all from this panel. No commands or scripts are needed on either PC.</DialogDescription>
              </DialogHeader>
              <DialogBody>
                <Stepper current={step} onSelect={index => index < step && setStep(index)} />

                {error && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-bad-border bg-bad-soft p-3 text-sm text-bad">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {error}
                  </div>
                )}

                {step === 0 && (
                  <StepPanel
                    title="Download KidTime Setup"
                    description="Get the setup file here, copy it to the child's PC and open it. Windows asks for administrator approval once."
                  >
                    {installer === null && !error ? (
                      <p className="flex items-center gap-2 text-sm text-ink-muted">
                        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                        Checking the published setup file…
                      </p>
                    ) : installer?.available ? (
                      <>
                        <Button
                          variant="secondary"
                          nativeButton={false}
                          render={<a href={appPath("/api/backend/installer/download")} download={installer.fileName ?? "KidTimeSetup.exe"} />}
                          onClick={() => setDownloaded(true)}
                        >
                          <Download />
                          Download KidTimeSetup.exe
                        </Button>
                        <dl className="mt-4 grid gap-1.5 text-xs">
                          <Fact label="Version" value={installer.version ?? "Unknown"} />
                          <Fact label="Size" value={formatBytes(installer.sizeBytes)} />
                          {installer.sha256 && <Fact label="SHA-256" value={installer.sha256} breakAll />}
                        </dl>
                        {downloaded && (
                          <p className="mt-3 flex items-center gap-2 text-xs font-medium text-ok">
                            <Check className="size-3.5" aria-hidden="true" />
                            Download started. Move the file to the child&apos;s PC and open it.
                          </p>
                        )}
                      </>
                    ) : installer ? (
                      <p className="rounded-lg border border-warn-border bg-warn-soft p-3 text-sm text-ink-secondary">
                        This server has not published a setup file yet. Build the agent on the Windows build machine, upload the release to the
                        server and publish it with <code className="font-semibold">scripts/publish-agent-release.sh</code>, then reopen this window.
                      </p>
                    ) : null}
                  </StepPanel>
                )}

                {step === 1 && (
                  <StepPanel
                    title="Copy the setup code"
                    description="Setup asks for a server address and a one-time code. The setup code fills in both at once; the separate values are below if you prefer to type them."
                  >
                    {busy || !enrollment ? (
                      <p className="flex items-center gap-2 text-sm text-ink-muted">
                        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                        Creating a one-time code…
                      </p>
                    ) : expired ? (
                      <div className="rounded-lg border border-bad-border bg-bad-soft p-3 text-sm">
                        <p className="font-semibold text-bad">This code has expired.</p>
                        <p className="mt-1 text-ink-secondary">Codes last {VALID_MINUTES} minutes so an unused one cannot be reused later.</p>
                        <Button className="mt-3" variant="outline" onClick={regenerate} disabled={busy}>
                          <RefreshCw />
                          Create a new code
                        </Button>
                      </div>
                    ) : (
                      <>
                        {setupCode ? (
                          <CopyField label="Setup code" value={setupCode} copied={copied === "setup"} onCopy={() => copy(setupCode, "setup")} mono />
                        ) : (
                          <p className="rounded-lg border border-warn-border bg-warn-soft p-3 text-sm text-ink-secondary">
                            A setup code needs an HTTPS server address that the child&apos;s PC can reach. Enter one under &ldquo;Enter the details by hand&rdquo;.
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <p className="tabular text-xs text-ink-muted">
                            Expires in <span className="font-semibold text-ink">{formatCountdown(expiresInSeconds)}</span>. Single-use; keep it private.
                          </p>
                          <Button variant="ghost" size="xs" onClick={regenerate} disabled={busy}>
                            <RefreshCw />
                            New code
                          </Button>
                        </div>
                        <details className="group mt-4 rounded-lg border border-border">
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium text-ink-secondary [&::-webkit-details-marker]:hidden">
                            Enter the details by hand
                            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                          </summary>
                          <div className="grid gap-3 border-t border-border p-3">
                            <div className="grid gap-1.5">
                              <Label htmlFor="enroll-server-url">Server URL</Label>
                              <div className="flex gap-2">
                                <Input id="enroll-server-url" value={serverUrl} onChange={event => setUrlOverride(event.target.value)} spellCheck={false} />
                                <Button variant="outline" size="icon" onClick={() => copy(serverUrl, "url")} aria-label="Copy server URL">
                                  {copied === "url" ? <Check /> : <Clipboard />}
                                </Button>
                              </div>
                              <p className="text-xs text-ink-muted">Must be the HTTPS address the child&apos;s PC reaches this server at, usually port 5081.</p>
                            </div>
                            <CopyField label="Enrollment code" value={enrollment.token} copied={copied === "token"} onCopy={() => copy(enrollment.token, "token")} mono />
                          </div>
                        </details>
                      </>
                    )}
                  </StepPanel>
                )}

                {step === 2 && (
                  <StepPanel
                    title="Choose the child's account in Setup"
                    description="On the child's PC, paste the code into Setup, pick the child's standard Windows account and select Connect. Keep this window open."
                  >
                    {expired ? (
                      <div role="alert" className="flex items-start gap-2 rounded-lg border border-bad-border bg-bad-soft p-3 text-sm text-bad">
                        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        <span>The code expired before this PC connected. Go back a step and create a new one.</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3 rounded-lg border border-primary-border bg-primary-soft px-3 py-3 text-sm font-medium text-primary" role="status">
                        <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />
                        <span>
                          {status.status === "finishing"
                            ? "This PC enrolled. Waiting for the KidTime service to start…"
                            : "Waiting for this PC to connect…"}
                        </span>
                      </div>
                    )}
                    <ul className="mt-4 grid gap-2 text-sm text-ink-secondary">
                      <li className="flex gap-2">
                        <MonitorCog className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                        Setup installs the KidTime service, protects its files from the child account and starts it.
                      </li>
                      <li className="flex gap-2">
                        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                        Administrator and disabled Windows accounts are never offered as the controlled profile.
                      </li>
                    </ul>
                  </StepPanel>
                )}
              </DialogBody>
              <DialogFooter className="sm:justify-between">
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  {step > 0 && (
                    <Button variant="outline" onClick={() => setStep(current => current - 1)} disabled={busy}>
                      <ArrowLeft />
                      Back
                    </Button>
                  )}
                  {step < steps.length - 1 && (
                    <Button onClick={goNext} disabled={busy || (step === 0 && installer === null)}>
                      {busy && <LoaderCircle className="animate-spin" />}
                      Next
                      <ArrowRight />
                    </Button>
                  )}
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Stepper({ current, onSelect }: { current: number; onSelect: (index: number) => void }) {
  return (
    <ol className="flex items-center gap-2" aria-label="Progress">
      {steps.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={label} className={cn("flex items-center gap-2", index < steps.length - 1 && "flex-1")}>
            <button
              type="button"
              onClick={() => onSelect(index)}
              disabled={!done}
              aria-current={active ? "step" : undefined}
              aria-label={`Step ${index + 1}: ${label}`}
              className={cn(
                "tabular flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                done ? "bg-primary text-primary-foreground hover:bg-primary-hover" : active ? "border-2 border-primary bg-white text-primary" : "bg-muted text-ink-muted"
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden="true" /> : index + 1}
            </button>
            <span className={cn("truncate text-xs", done || active ? "font-semibold text-ink" : "text-ink-muted")}>{label}</span>
            {index < steps.length - 1 && <span className={cn("h-px flex-1", done ? "bg-primary" : "bg-border")} aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

function StepPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-white p-4">
      <h3 className="font-semibold text-ink">{title}</h3>
      <p className="mt-1 mb-4 text-sm text-pretty text-ink-muted">{description}</p>
      {children}
    </section>
  );
}

function Fact({ label, value, breakAll = false }: { label: string; value: string; breakAll?: boolean }) {
  return (
    <div className="flex gap-2">
      <dt className="w-16 shrink-0 text-ink-muted">{label}</dt>
      <dd className={cn("min-w-0 font-medium text-ink", breakAll && "tabular break-all")}>{value}</dd>
    </div>
  );
}

function CopyField({ label, value, copied, onCopy, mono = false }: { label: string; value: string; copied: boolean; onCopy: () => void; mono?: boolean }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-sm font-medium text-ink">{label}</p>
      <div className="flex items-start gap-2 rounded-lg border border-border bg-background p-2">
        <code className={cn("min-w-0 flex-1 self-center px-1 text-xs break-all text-ink", mono ? "leading-relaxed" : "font-medium")}>{value}</code>
        <Button variant="outline" size="icon-sm" onClick={onCopy} aria-label={`Copy ${label.toLowerCase()}`}>
          {copied ? <Check /> : <Clipboard />}
        </Button>
      </div>
    </div>
  );
}

/**
 * Packs the server URL and the one-time code into the single value KidTime Setup accepts, exactly
 * as `KidTime.Domain.Contracts.SetupCode` does: `KTS1.<base64url(https URL)>.<code>`, with the
 * URL's trailing slashes removed. Null while there is no HTTPS URL to put in it.
 */
function buildSetupCode(serverUrl: string, token: string) {
  const url = serverUrl.trim().replace(/\/+$/, "");
  if (!url || !token || !/^https:\/\/[^\s/]+/i.test(url)) return null;
  const bytes = new TextEncoder().encode(url);
  const encoded = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `KTS1.${encoded}.${token.trim()}`;
}

function formatCountdown(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, "0")}s` : `${seconds}s`;
}
