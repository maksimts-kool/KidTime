import { appPath } from "@/lib/paths";

/** Clears the session cookie through the panel's own route; the caller then goes to the sign-in page. */
export async function endSession() {
  await fetch(appPath("/api/session"), { method: "DELETE" }).catch(() => null);
}
