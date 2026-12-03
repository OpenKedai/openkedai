/** The part of `fetch` the client uses, so tests and the emulator can stand in. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  headers?: { get(name: string): string | null };
}>;

/** MyInvois answered with an error: its HTTP status and its own message. */
export class MyInvoisError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "MyInvoisError";
    this.status = status;
  }
}

/**
 * Calls an endpoint and returns its JSON. A non-2xx answer throws a `MyInvoisError` with the
 * answer's message (`error.message`, `error` or `message`); a network failure throws as it is.
 */
export async function fetchJson<T>(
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
    throw new MyInvoisError(response.status, message);
  }
  return json as T;
}

/** `application/x-www-form-urlencoded`, as the token endpoint takes. */
export function formBody(values: object): string {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
}
