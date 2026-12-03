import type { GuestMenu, GuestOrderRequest, GuestRequestView, GuestTable } from "@openkedai/sync";
import { currentLocale } from "../lib/i18n";

/** A failed call, with the hub's message in the page's language (or none when unreachable). */
export class GuestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GuestError";
    this.status = status;
  }
}

/**
 * The table's or sitting's code, from the address's fragment (`/guest/#<code>`): it never
 * leaves the phone in the address, so it isn't in logs or referrers (ADR 0028).
 */
export function guestCode(): string {
  return window.location.hash.replace(/^#/, "").trim();
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/guest/api${path}`, {
      method,
      credentials: "omit",
      cache: "no-store",
      headers: {
        accept: "application/json",
        "accept-language": currentLocale(),
        "x-guest-code": guestCode(),
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new GuestError(0, "");
  }
  const json = (await response.json().catch(() => undefined)) as { error?: unknown } | undefined;
  if (!response.ok) {
    throw new GuestError(response.status, typeof json?.error === "string" ? json.error : "");
  }
  return json as T;
}

export const guestApi = {
  menu: () => call<GuestMenu>("GET", "/menu"),
  table: () => call<GuestTable>("GET", "/table"),
  send: (request: GuestOrderRequest) => call<GuestRequestView>("POST", "/requests", request),
  cancel: (id: string) =>
    call<GuestRequestView>("POST", `/requests/${encodeURIComponent(id)}/cancel`, {}),
};
