import { appPath } from "@/lib/paths";
import { errorMessage, unreachableMessage } from "@/lib/http";

/**
 * Browser-side access to the API, always through the panel's own proxy (`app/api/backend`). The
 * browser never holds the parent's token and never calls the API directly. Every URL goes through
 * `appPath`, because the panel can be published under a path prefix.
 *
 * Failures are thrown as `ApiError` carrying a sentence that is fit to show, which is what
 * TanStack Query hands to a component and what a mutation's `onError` toasts.
 */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  /** Shown when the API refuses without a sentence of its own. */
  fallback?: string;
};

/** "/api/devices" -> the proxied URL. Accepts the path with or without the leading slash. */
export function backendUrl(path: string): string {
  return appPath(`/api/backend${path.startsWith("/") ? path : `/${path}`}`);
}

export async function apiRequest<T = void>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal, fallback = "That did not work. Try again in a moment." } = options;
  let response: Response;
  try {
    response = await fetch(backendUrl(path), {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(unreachableMessage, 0);
  }

  if (response.status === 401) {
    // The session cookie ran out (12 hours) or was revoked: the only sensible place is sign-in.
    if (typeof window !== "undefined") window.location.assign(appPath("/login"));
    throw new ApiError("Your session has ended. Sign in again.", 401);
  }
  if (!response.ok) throw new ApiError(await errorMessage(response, fallback), response.status);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) => apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T = void>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "POST", body }),
  put: <T = void>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PUT", body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
};

/** Sentence for any thrown value, for a toast or an inline banner. */
export function describeApiError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "That did not work. Try again in a moment.";
}
