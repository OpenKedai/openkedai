/**
 * The little of fetch, WebSocket and timers this client uses. Hermes, browsers
 * and Node all have them; this package has no DOM or Node types, so they are
 * declared here and passed in where tests need fakes.
 */
export type ResponseLike = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
};

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: Uint8Array | string;
    signal?: unknown;
  },
) => Promise<ResponseLike>;

export type SocketLike = {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
};

export type SocketFactory = (url: string) => SocketLike;

const host = globalThis as unknown as {
  fetch?: FetchLike;
  WebSocket?: new (url: string) => SocketLike;
  AbortController?: new () => { signal: unknown; abort(): void };
};
declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

export const defaultFetch: FetchLike = (url, init) => {
  if (!host.fetch) throw new Error("fetch is not available");
  return host.fetch(url, init);
};

export const defaultSocket: SocketFactory = (url) => {
  if (!host.WebSocket) throw new Error("WebSocket is not available");
  return new host.WebSocket(url);
};

/** Runs `request` with an abort signal that fires after `ms`. */
export async function withTimeout<T>(
  ms: number,
  request: (signal: unknown) => Promise<T>,
): Promise<T> {
  const controller = host.AbortController ? new host.AbortController() : undefined;
  let timer: unknown;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort();
      reject(new HubError("unreachable", "The hub didn't answer in time"));
    }, ms);
  });
  try {
    return await Promise.race([request(controller?.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Why a hub request failed:
 * - `unreachable`: no answer (offline, wrong address, hub down) — try again later;
 * - `unauthorized`: the device token or setup/pairing code was refused;
 * - `version`: the hub doesn't serve this app's API version (ADR 0035); `update`
 *   says which side needs updating, when known;
 * - `rejected`: the hub refused the request as invalid (4xx);
 * - `server`: the hub failed (5xx).
 */
export type HubErrorKind = "unreachable" | "unauthorized" | "version" | "rejected" | "server";

export class HubError extends Error {
  readonly kind: HubErrorKind;
  readonly status: number | undefined;
  /** For a `version` error: `app` when this app is too old for the hub, `hub` when the hub is. */
  readonly update: "app" | "hub" | undefined;

  constructor(kind: HubErrorKind, message: string, status?: number, update?: "app" | "hub") {
    super(message);
    this.name = "HubError";
    this.kind = kind;
    this.status = status;
    this.update = update;
  }
}
