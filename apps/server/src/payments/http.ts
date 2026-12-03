/** The part of `fetch` the payment plugins use, so tests and emulators can stand in. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  headers?: { get(name: string): string | null };
}>;

/** A provider answered with an error: its HTTP status and its own message. */
export class ProviderError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

/**
 * Calls a provider and returns its JSON. A non-2xx answer throws a `ProviderError` with the
 * provider's message (`error.message` or `message`); a network failure throws as it is.
 */
export async function providerFetch<T>(
  fetch: FetchLike,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  if (!response.ok) {
    const body = json as { error?: { message?: string } | string; message?: string };
    const message =
      (typeof body.error === "object" ? body.error?.message : body.error) ??
      body.message ??
      `The provider answered ${response.status}`;
    throw new ProviderError(response.status, message);
  }
  return json as T;
}

/** `application/x-www-form-urlencoded`, as Stripe and HitPay take. */
export function formBody(values: object): string {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
}
