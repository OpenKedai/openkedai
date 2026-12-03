import { createHash } from "node:crypto";
import type { FetchLike } from "./http";

/** An answer to one request: the HTTP status, the JSON body and any headers. */
export type MyInvoisEmulatorAnswer = {
  status: number;
  json: unknown;
  headers?: Record<string, string>;
};
type Node = { [key: string]: Node[] } & { _?: unknown };

type Stored = {
  uuid: string;
  submissionUid: string;
  codeNumber: string;
  status: "Submitted" | "Valid" | "Invalid";
  problems: string[];
  longId?: string;
  json: unknown;
};

const TAX_TYPES = new Set(["01", "02", "03", "04", "05", "06", "E"]);

export type MyInvoisEmulator = ReturnType<typeof myInvoisEmulator>;

/**
 * A stand-in for the parts of LHDN's MyInvois API `MyInvoisClient` uses: a token, submitting
 * documents, the submission's status and a document's problems. In memory, for tests and
 * `scripts/myinvois-emulator.ts`. It checks what MyInvois checks that matters here: the hash,
 * the supplier's TIN against the token's taxpayer, the issue time, duplicates, the size, and
 * that the amounts add up as LHDN's mathematical mappings say. A document is Submitted until
 * its submission is polled once, then Valid or Invalid.
 */
export function myInvoisEmulator(
  options: { clientId?: string; clientSecret?: string; tin?: string; now?: () => number } = {},
) {
  const clientId = options.clientId ?? "myinvois-emulator-id";
  const clientSecret = options.clientSecret ?? "myinvois-emulator-secret";
  const tin = options.tin ?? "C12345678900";
  const now = options.now ?? Date.now;
  const tokens = new Set<string>();
  const documents = new Map<string, Stored>();
  const polled = new Set<string>();
  const recentHashes = new Map<string, number>();
  let counter = 0;
  let failures = 0;
  let busy = 0;
  let logins = 0;

  function handle(
    method: string,
    url: string,
    headers: Record<string, string>,
    body = "",
  ): MyInvoisEmulatorAnswer {
    const { pathname } = new URL(url, "http://myinvois");
    if (failures > 0) {
      failures -= 1;
      return { status: 503, json: { error: { message: "Service unavailable" } } };
    }
    if (pathname === "/connect/token" && method === "POST") {
      const form = new URLSearchParams(body);
      if (form.get("client_id") !== clientId || form.get("client_secret") !== clientSecret) {
        return { status: 400, json: { error: "invalid_client" } };
      }
      logins += 1;
      const token = `emulator-token-${logins}`;
      tokens.add(token);
      return { status: 200, json: { access_token: token, expires_in: 3600, token_type: "Bearer" } };
    }
    if (!tokens.has((headers.authorization ?? "").replace(/^Bearer /, ""))) {
      return { status: 401, json: {} };
    }
    if (busy > 0) {
      const seconds = busy;
      busy = 0;
      return {
        status: 429,
        json: { error: { message: "Too many requests" } },
        headers: { "retry-after": String(seconds) },
      };
    }

    if (pathname === "/api/v1.0/documentsubmissions/" && method === "POST") {
      const input = JSON.parse(body || "{}") as {
        documents?: {
          format: string;
          document: string;
          documentHash: string;
          codeNumber: string;
        }[];
      };
      const list = input.documents ?? [];
      if (list.length === 0 || list.length > 100 || body.length > 5_000_000) {
        return {
          status: 400,
          json: { error: { message: "Between 1 and 100 documents, at most 5 MB" } },
        };
      }
      const payloadHash = createHash("sha256").update(body).digest("hex");
      const seen = recentHashes.get(payloadHash);
      if (seen !== undefined && now() - seen < 10 * 60_000) {
        return {
          status: 422,
          json: { error: { code: "DuplicateSubmission", message: "Duplicated submission" } },
          headers: { "retry-after": "600" },
        };
      }
      recentHashes.set(payloadHash, now());
      counter += 1;
      const submissionUid = `EMU${String(counter).padStart(23, "0")}`;
      const accepted: { uuid: string; invoiceCodeNumber: string }[] = [];
      const rejected: { invoiceCodeNumber: string; error: { message: string } }[] = [];
      for (const document of list) {
        const reason = structuralProblem(document);
        if (reason) {
          rejected.push({ invoiceCodeNumber: document.codeNumber, error: { message: reason } });
          continue;
        }
        const json = JSON.parse(Buffer.from(document.document, "base64").toString("utf8"));
        const uuid = `EMUDOC${String(documents.size + 1).padStart(20, "0")}`;
        documents.set(uuid, {
          uuid,
          submissionUid,
          codeNumber: document.codeNumber,
          status: "Submitted",
          problems: contentProblems(json),
          json,
        });
        accepted.push({ uuid, invoiceCodeNumber: document.codeNumber });
      }
      return {
        status: 202,
        json: { submissionUid, acceptedDocuments: accepted, rejectedDocuments: rejected },
      };
    }

    const submission = pathname.match(/^\/api\/v1\.0\/documentsubmissions\/([^/]+)$/);
    if (submission && method === "GET") {
      const uid = submission[1] as string;
      const ofSubmission = [...documents.values()].filter((d) => d.submissionUid === uid);
      if (ofSubmission.length === 0)
        return { status: 404, json: { error: { message: "Not found" } } };
      if (polled.has(uid)) {
        for (const document of ofSubmission) {
          if (document.status !== "Submitted") continue;
          document.status = document.problems.length > 0 ? "Invalid" : "Valid";
          if (document.status === "Valid") document.longId = `LONG${document.uuid}`;
        }
      }
      polled.add(uid);
      const states = new Set(ofSubmission.map((document) => document.status));
      // In MyInvois's casing, as the sandbox answers.
      const overall = states.has("Submitted")
        ? "InProgress"
        : states.size === 1
          ? states.has("Valid")
            ? "Valid"
            : "Invalid"
          : "PartiallyValid";
      return {
        status: 200,
        json: {
          submissionUid: uid,
          overallStatus: overall,
          documentCount: ofSubmission.length,
          documentSummary: ofSubmission.map((document) => ({
            uuid: document.uuid,
            submissionUid: uid,
            internalId: document.codeNumber,
            status: document.status,
            ...(document.longId && { longId: document.longId }),
          })),
        },
      };
    }

    const details = pathname.match(/^\/api\/v1\.0\/documents\/([^/]+)\/details$/);
    if (details && method === "GET") {
      const document = documents.get(details[1] as string);
      if (!document) return { status: 404, json: { error: { message: "Not found" } } };
      return {
        status: 200,
        json: {
          uuid: document.uuid,
          status: document.status,
          validationResults: {
            status: document.status,
            validationSteps: [
              {
                name: "Step03-Core Fields Validator",
                status: document.problems.length > 0 ? "Invalid" : "Valid",
                ...(document.problems.length > 0 && {
                  error: {
                    error: "Validation failed",
                    innerError: document.problems.map((problem) => ({ error: problem })),
                  },
                }),
              },
            ],
          },
        },
      };
    }
    return { status: 404, json: { error: { message: "Not found" } } };
  }

  /** Problems MyInvois rejects a document for at once, in `rejectedDocuments`. */
  function structuralProblem(document: {
    format: string;
    document: string;
    documentHash: string;
    codeNumber: string;
  }): string | undefined {
    if (document.format !== "JSON") return "Only JSON here";
    const raw = Buffer.from(document.document, "base64");
    if (raw.length > 300 * 1024) return "Document is larger than 300 KB";
    if (createHash("sha256").update(raw).digest("hex") !== document.documentHash) {
      return "Document hash doesn't match";
    }
    let invoice: Node;
    try {
      invoice = (JSON.parse(raw.toString("utf8")) as { Invoice: Node[] }).Invoice[0] as Node;
    } catch {
      return "Document isn't JSON";
    }
    const id = String(text(invoice, "ID") ?? "");
    if (id !== document.codeNumber) return "codeNumber doesn't match the document's ID";
    if (id.length === 0 || id.length > 50) return "The e-invoice number is 1 to 50 characters";
    const supplierTin = (
      first(invoice, "AccountingSupplierParty", "Party")?.PartyIdentification ?? []
    )
      .map((entry) => first(entry, "ID"))
      .find((entry) => (entry as { schemeID?: string } | undefined)?.schemeID === "TIN")?._;
    if (supplierTin !== tin) return "The supplier's TIN isn't the taxpayer's who signed in";
    const issued = Date.parse(`${text(invoice, "IssueDate")}T${text(invoice, "IssueTime")}`);
    if (!Number.isFinite(issued)) return "IssueDate or IssueTime is missing";
    if (issued > now() + 5 * 60_000 || now() - issued > 72 * 3_600_000) {
      return "The issue date and time must be now (within the last 72 hours)";
    }
    return undefined;
  }

  const fetch: FetchLike = async (url, init) => {
    const answer = handle(init.method, url, init.headers, init.body);
    const headers = answer.headers ?? {};
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      text: async () => JSON.stringify(answer.json),
      headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    };
  };

  return {
    clientId,
    clientSecret,
    tin,
    fetch,
    handle,
    /** The next requests fail with 503. */
    failNext(count = 1) {
      failures = count;
    },
    /** The next request is answered 429, retry after this many seconds. */
    busyNext(seconds = 30) {
      busy = seconds;
    },
    /** How many times a client signed in. */
    logins: () => logins,
    documents: () => [...documents.values()],
  };
}

/** What LHDN's validation would find wrong in an accepted document's content. */
function contentProblems(json: unknown): string[] {
  const invoice = (json as { Invoice: Node[] }).Invoice[0] as Node;
  const problems: string[] = [];
  const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);
  const amount = (node: Node | undefined, ...path: string[]) =>
    cents(node ? text(node, ...path) : 0);
  const lines = (invoice.InvoiceLine ?? []) as Node[];
  const totals = first(invoice, "LegalMonetaryTotal") as Node;
  const lineSum = lines.reduce((total, line) => total + amount(line, "LineExtensionAmount"), 0);
  const lineTax = lines.reduce((total, line) => total + amount(line, "TaxTotal", "TaxAmount"), 0);
  const extension = amount(totals, "LineExtensionAmount");
  const charges = amount(totals, "ChargeTotalAmount");
  const allowances = amount(totals, "AllowanceTotalAmount");
  const exclusive = amount(totals, "TaxExclusiveAmount");
  const inclusive = amount(totals, "TaxInclusiveAmount");
  const tax = amount(invoice, "TaxTotal", "TaxAmount");
  const rounding = amount(totals, "PayableRoundingAmount");
  const payable = amount(totals, "PayableAmount");
  if (lines.length === 0) problems.push("An invoice needs at least one line");
  if (lineSum !== extension) problems.push("LineExtensionAmount isn't the sum of the lines");
  if (lineTax !== tax) problems.push("TaxAmount isn't the sum of the lines' tax");
  if (exclusive !== extension + charges - allowances) {
    problems.push("TaxExclusiveAmount isn't the lines plus charges less allowances");
  }
  if (inclusive !== exclusive + tax)
    problems.push("TaxInclusiveAmount isn't TaxExclusiveAmount plus tax");
  if (payable !== inclusive + rounding)
    problems.push("PayableAmount isn't TaxInclusiveAmount plus rounding");
  for (const line of lines) {
    const category = first(line, "TaxTotal", "TaxSubtotal", "TaxCategory");
    const type = String(category ? text(category, "ID") : "");
    if (!TAX_TYPES.has(type)) problems.push(`Line ${text(line, "ID")}: unknown tax type ${type}`);
    if (type === "E" && !(category && first(category, "TaxExemptionReason"))) {
      problems.push(`Line ${text(line, "ID")}: an exemption needs its reason`);
    }
  }
  const supplier = first(invoice, "AccountingSupplierParty", "Party");
  const state = String(supplier ? text(supplier, "PostalAddress", "CountrySubentityCode") : "");
  if (!/^(0[1-9]|1[0-6])$/.test(state)) problems.push("The supplier's state code isn't valid");
  const msic = String(supplier ? text(supplier, "IndustryClassificationCode") : "");
  if (!/^\d{5}$/.test(msic)) problems.push("The supplier's MSIC code isn't valid");
  return problems;
}

function first(node: Node, ...path: string[]): Node | undefined {
  let at: Node | undefined = node;
  for (const key of path) at = (at?.[key] as Node[] | undefined)?.[0];
  return at;
}

function text(node: Node, ...path: string[]): unknown {
  return first(node, ...path)?._;
}
