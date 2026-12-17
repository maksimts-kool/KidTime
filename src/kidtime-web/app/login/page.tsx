import type { Metadata } from "next";
import { LoginForm } from "./login-form";
import { KidTimeLogo } from "@/components/kidtime-logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Parent sign in" };

export default function LoginPage() {
  return (
    <main className="grid min-h-svh place-items-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-3">
          <KidTimeLogo className="size-14 rounded-2xl shadow-card" />
          <span className="text-xl font-semibold tracking-tight text-ink">KidTime</span>
        </div>
        <Card>
          <CardHeader className="grid-cols-1 text-center">
            <CardTitle className="text-xl">Parent sign in</CardTitle>
            <CardDescription>Use the parent account configured on your private KidTime server.</CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <LoginForm />
            <p className="mt-5 text-center text-xs leading-relaxed text-ink-muted">
              Your password goes only to your self-hosted KidTime API and is not stored in this browser.
            </p>
          </CardContent>
        </Card>
        <p className="mt-5 text-center text-xs text-ink-muted">Self-hosted · Active-time controls · No browsing history</p>
      </div>
    </main>
  );
}
