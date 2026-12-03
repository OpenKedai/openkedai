import type { AnyEvent, PosExtras } from "@openkedai/core";
import type { CatalogRows } from "@openkedai/db";
import { posExtrasSchema } from "@openkedai/events";
import {
  type CatalogPushResult,
  type CatalogSnapshot,
  type ClaimRequest,
  type Credentials,
  catalogForHub,
  catalogPushResultSchema,
  catalogSnapshotSchema,
  credentialsSchema,
  type DeviceList,
  type DeviceWhoami,
  type DisplayCredentials,
  type DisplayFeed,
  type DisplayPairingCode,
  type DisplayPairRequest,
  type DisplayQrImage,
  type DisplayState,
  type DisplayStateReply,
  deviceListSchema,
  deviceWhoamiSchema,
  displayCredentialsSchema,
  displayFeedSchema,
  displayPairingCodeSchema,
  displayQrImageSchema,
  displayStateReplySchema,
  type GuestAcceptResult,
  type GuestStatus,
  gzipJson,
  HUB_API_VERSION,
  type HubInfo,
  hubInfoSchema,
  type KitchenFeed,
  type LiveServerMessage,
  liveServerMessageSchema,
  type PairingCode,
  type PairRequest,
  type PaymentReply,
  type PaymentStart,
  type ProveResult,
  type PullResult,
  type PushResult,
  pairingCodeSchema,
  paymentOutcomeSchema,
  proveResultSchema,
  pullResultSchema,
  pushResultSchema,
  type RejoinRequest,
  type SignInCode,
  type SittingCode,
  signInCodeSchema,
  versionMismatch,
} from "@openkedai/sync";
import { z } from "zod";
import { lenient } from "./lenient";
import {
  defaultFetch,
  defaultSocket,
  type FetchLike,
  HubError,
  type SocketFactory,
  withTimeout,
} from "./runtime";

export type HubClientOptions = {
  /** e.g. `http://192.168.1.20:8080`. */
  baseUrl: string;
  /** The device token, once paired. */
  token?: string;
  fetch?: FetchLike;
  socket?: SocketFactory;
  /** Per request, default 15 s. */
  timeoutMs?: number;
  /** The language for the hub's error messages, read on each request (ADR 0021). */
  language?: () => string | undefined;
};

export type LiveConnection = { close(): void };

/** The feed is the hub's own projection, checked only for its shape at the top. */
const kitchenFeedSchema = z.custom<KitchenFeed>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as KitchenFeed).tickets) &&
    Array.isArray((value as KitchenFeed).stations),
);

/** QR ordering's answers (ADR 0028) are the hub's own views, checked only for their shape. */
const guestStatusSchema = z.custom<GuestStatus>(
  (value) =>
    typeof value === "object" && value !== null && Array.isArray((value as GuestStatus).waiting),
);
const guestAcceptSchema = z.custom<GuestAcceptResult>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as GuestAcceptResult).orderId === "string" &&
    Array.isArray((value as GuestAcceptResult).events),
);
const sittingCodeSchema = z.object({
  url: z.string(),
  tableName: z.string(),
  partyId: z.string(),
  autoAccept: z.boolean().optional(),
});
const paymentReplySchema = z.strictObject({
  attemptId: z.string(),
  state: z.enum(["pending", "approved", "declined", "cancelled", "recorded", "abandoned"]),
  outcome: paymentOutcomeSchema,
});

export type HubClient = ReturnType<typeof createHubClient>;

/** Typed calls to a hub (ADR 0019). Every failure is a `HubError`. */
export function createHubClient(options: HubClientOptions) {
  const fetch = options.fetch ?? defaultFetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const base = options.baseUrl.replace(/\/+$/, "");

  async function request<S extends z.ZodType>(
    schema: S,
    method: string,
    path: string,
    body?: unknown,
    call: { timeoutMs?: number } = {},
  ): Promise<z.output<S>> {
    const headers: Record<string, string> = {
      accept: "application/json",
      "x-openkedai-api": String(HUB_API_VERSION),
    };
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    const language = options.language?.();
    if (language) headers["accept-language"] = language;
    let payload: Uint8Array | undefined;
    if (body !== undefined) {
      payload = gzipJson(body);
      headers["content-type"] = "application/json";
      headers["content-encoding"] = "gzip";
    }
    const response = await withTimeout(call.timeoutMs ?? timeoutMs, (signal) =>
      fetch(`${base}${path}`, { method, headers, ...(payload && { body: payload }), signal }),
    ).catch((error: unknown) => {
      if (error instanceof HubError) throw error;
      throw new HubError("unreachable", `Can't reach the hub at ${base}`);
    });
    if (!response.ok) throw await failure(response);
    // A newer hub may add fields the app doesn't know yet: they are dropped, not refused.
    const parsed = lenient(schema).safeParse(await response.json());
    if (!parsed.success)
      throw new HubError("server", "The hub sent an answer this app doesn't understand");
    return parsed.data;
  }

  return {
    baseUrl: base,

    /** Who the hub is and which API it speaks; needs no token. */
    info: (): Promise<HubInfo> => request(hubInfoSchema, "GET", "/api/hub"),

    /** Proofs that this hub holds a device's token, for a nonce the device chose (M8.5). */
    prove: (deviceId: string, nonce: string): Promise<ProveResult> =>
      request(proveResultSchema, "POST", "/api/hub/prove", { deviceId, nonce }),

    /** Makes an unclaimed hub this shop's hub, uploading the catalog (ADR 0019). */
    claim: (claim: ClaimRequest): Promise<Credentials> =>
      request(credentialsSchema, "POST", "/api/hub/claim", {
        ...claim,
        catalog: catalogForHub(claim.catalog),
      }),

    /** Joins a hub with a pairing code. */
    pair: (pair: PairRequest): Promise<Credentials> =>
      request(credentialsSchema, "POST", "/api/devices/pair", pair),

    /** Pairs a removed device again with a new code, keeping its id. */
    rejoin: (rejoin: RejoinRequest): Promise<Credentials> =>
      request(credentialsSchema, "POST", "/api/devices/rejoin", rejoin),

    /** Which shop and device this token belongs to. */
    me: (): Promise<DeviceWhoami> => request(deviceWhoamiSchema, "GET", "/api/devices/me"),

    /** The shop's devices. */
    devices: (): Promise<DeviceList> => request(deviceListSchema, "GET", "/api/devices"),

    /** Removes another device of the shop: its token stops working. */
    removeDevice: (deviceId: string): Promise<DeviceList> =>
      request(deviceListSchema, "POST", `/api/devices/${encodeURIComponent(deviceId)}/remove`, {}),

    /** A one-time code for a staff member to sign in to the back office. */
    createSignInCode: (staffId: string): Promise<SignInCode> =>
      request(signInCodeSchema, "POST", "/api/sign-in-codes", { staffId }),

    /** A one-time code another device can join with. */
    createPairingCode: (): Promise<PairingCode> =>
      request(pairingCodeSchema, "POST", "/api/pairing", {}),

    pushEvents: (events: readonly AnyEvent[]): Promise<PushResult> =>
      request(pushResultSchema, "POST", "/api/events", { events }),

    pullEvents: (after: number, limit: number): Promise<PullResult> =>
      request(pullResultSchema, "GET", `/api/events?after=${after}&limit=${limit}`),

    catalog: (): Promise<CatalogSnapshot> => request(catalogSnapshotSchema, "GET", "/api/catalog"),

    pushCatalog: (rows: CatalogRows): Promise<CatalogPushResult> =>
      request(catalogPushResultSchema, "POST", "/api/catalog", { rows: catalogForHub(rows) }),

    extras: (): Promise<PosExtras> => request(posExtrasSchema, "GET", "/api/plugins/extras"),

    /** A kitchen display station's tickets (ADR 0026); no station lists the stations only. */
    kitchen: (stationId?: string): Promise<KitchenFeed> =>
      request(
        kitchenFeedSchema,
        "GET",
        `/api/kitchen${stationId ? `?station=${encodeURIComponent(stationId)}` : ""}`,
      ),

    /** QR ordering (ADR 0028): the requests waiting for staff and the shop's switches. */
    guest: (): Promise<GuestStatus> => request(guestStatusSchema, "GET", "/api/guest"),

    /** Accepts a guest's request: the hub writes the order events and returns them. */
    acceptGuestRequest: (id: string, staffId: string): Promise<GuestAcceptResult> =>
      request(guestAcceptSchema, "POST", `/api/guest/requests/${encodeURIComponent(id)}/accept`, {
        staffId,
      }),

    rejectGuestRequest: (id: string, staffId: string): Promise<{ id: string; status: string }> =>
      request(
        z.object({ id: z.string(), status: z.string() }),
        "POST",
        `/api/guest/requests/${encodeURIComponent(id)}/reject`,
        { staffId },
      ),

    /** The owner's pause switch for QR orders. */
    pauseGuest: (paused: boolean): Promise<GuestStatus> =>
      request(guestStatusSchema, "POST", "/api/guest/pause", { paused }),

    /** A QR code for the party seated at a table, to print on a slip. */
    sittingCode: (
      tableId: string,
      staffId: string,
      options: { newGuests?: boolean } = {},
    ): Promise<SittingCode> =>
      request(sittingCodeSchema, "POST", "/api/guest/sittings", {
        tableId,
        staffId,
        ...(options.newGuests && { newGuests: true }),
      }),

    /**
     * Asks the hub to take an integrated payment (ADR 0027). Asking again with the same
     * attempt id answers where it stands; it never charges twice.
     */
    startPayment: (start: PaymentStart): Promise<PaymentReply> =>
      request(paymentReplySchema, "POST", "/api/payments", start),

    /** How an integrated payment stands now. */
    paymentStatus: (attemptId: string): Promise<PaymentReply> =>
      request(paymentReplySchema, "GET", `/api/payments/${encodeURIComponent(attemptId)}`),

    /** Gives up waiting for an integrated payment; the answer says whether it was stopped. */
    cancelPayment: (attemptId: string): Promise<PaymentReply> =>
      request(
        paymentReplySchema,
        "POST",
        `/api/payments/${encodeURIComponent(attemptId)}/cancel`,
        {},
      ),

    /** A code a customer display pairs with to follow this till (ADR 0041). */
    createDisplayPairingCode: (): Promise<DisplayPairingCode> =>
      request(displayPairingCodeSchema, "POST", "/api/display/pairing", {}),

    /** Pairs a customer display with a display pairing code; needs no token. */
    displayPair: (pair: DisplayPairRequest): Promise<DisplayCredentials> =>
      request(displayCredentialsSchema, "POST", "/api/display/pair", pair),

    /** The display's feed: its till's state, the shop's name, languages and currency. */
    display: (): Promise<DisplayFeed> => request(displayFeedSchema, "GET", "/api/display"),

    /** The shop's static DuitNow QR image, for a display. */
    displayQr: (): Promise<DisplayQrImage> =>
      request(displayQrImageSchema, "GET", "/api/display/qr"),

    /**
     * Sends what this till's display shows. Gives up after `timeoutMs` (2 s), so a slow hub
     * never holds the next state back for long.
     */
    displayState: (
      state: DisplayState,
      call: { timeoutMs?: number } = { timeoutMs: 2000 },
    ): Promise<DisplayStateReply> =>
      request(displayStateReplySchema, "POST", "/api/display/state", { state }, call),

    /**
     * Opens the live connection: says hello with the token, then reports each
     * message. `onClose` fires once, however it ends.
     */
    live(handlers: {
      onMessage: (message: LiveServerMessage) => void;
      onClose: () => void;
    }): LiveConnection {
      const socket = (options.socket ?? defaultSocket)(`${base.replace(/^http/, "ws")}/api/live`);
      let closed = false;
      const end = () => {
        if (closed) return;
        closed = true;
        handlers.onClose();
      };
      socket.onopen = () =>
        socket.send(JSON.stringify({ type: "hello", token: options.token ?? "" }));
      socket.onmessage = (event) => {
        try {
          const parsed = lenient(liveServerMessageSchema).safeParse(JSON.parse(String(event.data)));
          if (parsed.success) handlers.onMessage(parsed.data);
        } catch {
          // Not JSON: ignore.
        }
      };
      socket.onclose = end;
      socket.onerror = end;
      return {
        close: () => {
          socket.close();
          end();
        },
      };
    },
  };
}

async function failure(response: { status: number; text(): Promise<string> }): Promise<HubError> {
  const text = await response.text().catch(() => "");
  let message = `The hub answered ${response.status}`;
  let update: "app" | "hub" | undefined;
  try {
    const body = JSON.parse(text) as { error?: unknown; update?: unknown };
    if (typeof body.error === "string") message = body.error;
    if (body.update === "app" || body.update === "hub") update = body.update;
  } catch {
    // Not JSON: keep the status.
  }
  const { status } = response;
  const kind =
    status === 426
      ? "version"
      : status === 401 || status === 403
        ? "unauthorized"
        : status >= 500
          ? "server"
          : "rejected";
  return new HubError(kind, message, status, kind === "version" ? update : undefined);
}

/**
 * Throws a `version` error when the hub doesn't serve this app's API version
 * (ADR 0035), saying which side to update.
 */
export function checkCompatible(info: HubInfo): void {
  const update = versionMismatch(HUB_API_VERSION, info);
  if (update === "app") {
    throw new HubError(
      "version",
      "This hub no longer works with this version of the app. Update the app.",
      undefined,
      "app",
    );
  }
  if (update === "hub") {
    throw new HubError(
      "version",
      "This app is newer than the hub. Update the hub.",
      undefined,
      "hub",
    );
  }
}
