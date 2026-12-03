import { HUB_API_VERSION } from "@openkedai/sync/version";
import { currentLocale, t } from "./i18n";

/** A failed call to the hub, with its status and the hub's message. */
export class ApiError extends Error {
  readonly status: number;
  /** The answer's other fields, e.g. a barcode's `code` and `reason`, or a `conflict`. */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(status: number, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

/**
 * Calls the hub's API on the same origin. The session cookie goes along by
 * itself; the `x-openkedai-api` header marks the call as the back office's own
 * (ADR 0020), which another site's page can't fake.
 */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: {
      accept: "application/json",
      // The hub answers errors in the back office's language (ADR 0021).
      "accept-language": currentLocale(),
      "x-openkedai-api": String(HUB_API_VERSION),
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  // The back office is the hub's own page, so only a tab left open across a hub update
  // can speak a version the hub no longer serves (ADR 0035): loading it again fixes that.
  if (response.status === 426) throw new ApiError(426, t("office.outdated"));
  if (!response.ok) {
    const error = (json as { error?: unknown; issues?: unknown } | undefined) ?? {};
    const issues = Array.isArray(error.issues) ? ` (${error.issues.join("; ")})` : "";
    const message =
      typeof error.error === "string" ? `${error.error}${issues}` : `HTTP ${response.status}`;
    throw new ApiError(response.status, message, error as Record<string, unknown>);
  }
  return json as T;
}

export const get = <T>(path: string) => api<T>("GET", path);
export const post = <T>(path: string, body: unknown = {}) => api<T>("POST", path, body);
export const put = <T>(path: string, body: unknown) => api<T>("PUT", path, body);
export const patch = <T>(path: string, body: unknown) => api<T>("PATCH", path, body);
export const del = <T>(path: string) => api<T>("DELETE", path);
