import { createHash } from "node:crypto";
import { type FetchLike, fetchJson, formBody, MyInvoisError } from "./http";

export const MYINVOIS_APIS = {
  production: "https://api.myinvois.hasil.gov.my",
  sandbox: "https://preprod-api.myinvois.hasil.gov.my",
} as const;

export type MyInvoisEnvironment = keyof typeof MYINVOIS_APIS;

/** A document as MyInvois's submission takes it. */
export type OutgoingDocument = { codeNumber: string; json: string };

export type SubmitResult = {
  submissionUid: string;
  accepted: { uuid: string; codeNumber: string }[];
  rejected: { codeNumber: string; message: string }[];
};

export type DocumentState = "Submitted" | "Valid" | "Invalid" | "Cancelled";

export type SubmissionStatus = {
  overall: "in progress" | "valid" | "partially valid" | "invalid";
  documents: { uuid: string; codeNumber: string; status: DocumentState; longId?: string }[];
};

/** MyInvois is busy: try again after this many seconds. */
export class MyInvoisBusyError extends MyInvoisError {
  readonly retryAfter: number;

  constructor(retryAfter: number, message: string) {
    super(429, message);
    this.name = "MyInvoisBusyError";
    this.retryAfter = retryAfter;
  }
}

export type MyInvoisClientOptions = {
  /** One of `MYINVOIS_APIS`, or an emulator's address. */
  baseUrl: string;
  /** The taxpayer's own client ID and secret, from the MyInvois portal. */
  clientId: string;
  clientSecret: string;
  /** `globalThis.fetch` unless given, e.g. an emulator's. */
  fetch?: FetchLike;
  /** Milliseconds, for the token's expiry. */
  now?: () => number;
};

/**
 * LHDN's MyInvois API for a taxpayer's own system (not an intermediary): a token from the
 * shop's client ID and secret, kept until shortly before it expires (logins are limited to 12
 * a minute), then submissions and their status. Documents are version 1.0, unsigned.
 */
export class MyInvoisClient {
  private readonly options: MyInvoisClientOptions;
  private token?: { value: string; until: number };

  constructor(options: MyInvoisClientOptions) {
    this.options = options;
  }

  async submit(documents: readonly OutgoingDocument[]): Promise<SubmitResult> {
    const body = JSON.stringify({
      documents: documents.map((document) => ({
        format: "JSON",
        document: Buffer.from(document.json, "utf8").toString("base64"),
        documentHash: createHash("sha256").update(document.json, "utf8").digest("hex"),
        codeNumber: document.codeNumber,
      })),
    });
    const answer = await this.call<{
      submissionUid?: string;
      submissionUID?: string;
      acceptedDocuments?: { uuid: string; invoiceCodeNumber: string }[];
      rejectedDocuments?: {
        invoiceCodeNumber: string;
        error?: { message?: string; details?: { message?: string }[] };
      }[];
    }>("POST", "/api/v1.0/documentsubmissions/", body);
    return {
      submissionUid: answer.submissionUid ?? answer.submissionUID ?? "",
      accepted: (answer.acceptedDocuments ?? []).map((document) => ({
        uuid: document.uuid,
        codeNumber: document.invoiceCodeNumber,
      })),
      rejected: (answer.rejectedDocuments ?? []).map((document) => ({
        codeNumber: document.invoiceCodeNumber,
        message: describe(document.error),
      })),
    };
  }

  /**
   * A submission's state. MyInvois answers in PascalCase (`InProgress`, `PartiallyValid`), says
   * 404 for a moment after the submission, and can say `Valid` before it lists the documents:
   * all of these are read as still in progress.
   */
  async submission(submissionUid: string): Promise<SubmissionStatus> {
    let answer: {
      overallStatus: string;
      documentCount?: number;
      documentSummary?: {
        uuid: string;
        internalId: string;
        status: DocumentState;
        longId?: string;
      }[];
    };
    try {
      answer = await this.call(
        "GET",
        `/api/v1.0/documentsubmissions/${encodeURIComponent(submissionUid)}?pageSize=100`,
      );
    } catch (error) {
      if (error instanceof MyInvoisError && error.status === 404) {
        return { overall: "in progress", documents: [] };
      }
      throw error;
    }
    const documents = (answer.documentSummary ?? []).map((document) => ({
      uuid: document.uuid,
      codeNumber: document.internalId,
      status: document.status,
      ...(document.longId && { longId: document.longId }),
    }));
    const listed = documents.length >= (answer.documentCount ?? 0);
    return { overall: listed ? overallOf(answer.overallStatus) : "in progress", documents };
  }

  /** Why a document is invalid, in MyInvois's words. */
  async problems(uuid: string): Promise<string[]> {
    const answer = await this.call<{
      validationResults?: {
        validationSteps?: {
          status?: string;
          error?: { error?: string; innerError?: { error?: string }[] };
        }[];
      };
    }>("GET", `/api/v1.0/documents/${encodeURIComponent(uuid)}/details`);
    return (answer.validationResults?.validationSteps ?? [])
      .filter((step) => step.status === "Invalid" && step.error)
      .flatMap((step) => {
        const inner = (step.error?.innerError ?? []).map((error) => error.error ?? "");
        return inner.length > 0 ? inner : [step.error?.error ?? ""];
      })
      .filter(Boolean);
  }

  private async call<T>(method: string, path: string, body?: string, retried = false): Promise<T> {
    const token = await this.accessToken();
    const fetch = this.options.fetch ?? (globalThis.fetch as FetchLike);
    const response = await fetch(this.options.baseUrl + path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        "accept-language": "en",
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      ...(body !== undefined && { body }),
    });
    if (response.status === 401 && !retried) {
      this.token = undefined;
      return this.call<T>(method, path, body, true);
    }
    const text = await response.text();
    const json = parse(text);
    if (response.status === 429) {
      const after = Number(response.headers?.get("retry-after"));
      throw new MyInvoisBusyError(Number.isFinite(after) && after > 0 ? after : 60, describe(json));
    }
    if (!response.ok) throw new MyInvoisError(response.status, describe(json, response.status));
    return json as T;
  }

  private async accessToken(): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    if (this.token && this.token.until > now) return this.token.value;
    const answer = await fetchJson<{ access_token: string; expires_in?: number }>(
      this.options.fetch ?? (globalThis.fetch as FetchLike),
      `${this.options.baseUrl}/connect/token`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: formBody({
          grant_type: "client_credentials",
          client_id: this.options.clientId,
          client_secret: this.options.clientSecret,
          scope: "InvoicingAPI",
        }),
      },
    );
    // Kept until a minute before it expires (an hour, usually).
    const seconds = Math.max((answer.expires_in ?? 3600) - 60, 30);
    this.token = { value: answer.access_token, until: now + seconds * 1000 };
    return answer.access_token;
  }
}

const OVERALL: Record<string, SubmissionStatus["overall"]> = {
  inprogress: "in progress",
  valid: "valid",
  partiallyvalid: "partially valid",
  invalid: "invalid",
};

/** `InProgress`, `in progress` and the like as one of the four states. */
function overallOf(text: string): SubmissionStatus["overall"] {
  return OVERALL[text.toLowerCase().replace(/[^a-z]/g, "")] ?? "in progress";
}

function parse(text: string): unknown {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

/** MyInvois's error shapes: `{ error: { message, details } }`, `{ error }` or `{ message }`. */
function describe(value: unknown, status?: number): string {
  const body = (value ?? {}) as {
    error?: string | { message?: string; details?: { message?: string }[] };
    message?: string;
    error_description?: string;
  };
  const error = body.error;
  if (error && typeof error === "object") {
    const details = (error.details ?? []).map((detail) => detail.message).filter(Boolean);
    return [error.message, ...details].filter(Boolean).join(": ") || "MyInvois refused it";
  }
  return (
    body.error_description ??
    (typeof error === "string" ? error : undefined) ??
    body.message ??
    (status ? `MyInvois answered ${status}` : "MyInvois refused it")
  );
}
