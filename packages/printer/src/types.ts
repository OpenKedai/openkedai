import type { PrinterProfile } from "@openkedai/escpos";

/** How the device reaches a printer. */
export type PrinterConnection =
  /** A network printer, raw ESC/POS on a TCP port (9100 on almost every model). */
  | { kind: "network"; host: string; port: number }
  /** The printer built into a Sunmi terminal. */
  | { kind: "sunmi" };

export type PrinterRole = "receipt" | "kitchen";

export type PrinterConfig = {
  id: string;
  name: string;
  connection: PrinterConnection;
  profile: PrinterProfile;
  roles: PrinterRole[];
  enabled: boolean;
};

/**
 * Sends bytes to a printer. Implemented by native drivers in the POS app
 * (apps/pos/modules) and by fakes in tests.
 */
export interface PrinterTransport {
  /** Whether this device can use a kind of connection at all (e.g. Sunmi only on Sunmi devices). */
  supports(kind: PrinterConnection["kind"]): boolean;
  /** Resolves once the printer accepted the bytes; rejects on timeout or error. */
  send(connection: PrinterConnection, bytes: Uint8Array, timeoutMs: number): Promise<void>;
}

export type PrintJobKind = "receipt" | "kitchen" | "report" | "test" | "label";
export type PrintJobStatus = "pending" | "done" | "failed";

export type PrintJob = {
  id: string;
  printerId: string;
  kind: PrintJobKind;
  /** What the job is, for the queue screen, e.g. "Receipt K1-T1-0042". */
  label: string;
  /** The ESC/POS bytes, base64. */
  data: string;
  status: PrintJobStatus;
  attempts: number;
  /** ISO time of the next attempt while pending. */
  nextAttemptAt: string;
  lastError: string | null;
  createdAt: string;
};

/** Where jobs are kept, so a restart doesn't lose a kitchen ticket. */
export interface PrintJobStore {
  add(job: PrintJob): Promise<void>;
  update(
    id: string,
    changes: Partial<Pick<PrintJob, "status" | "attempts" | "nextAttemptAt" | "lastError">>,
  ): Promise<void>;
  /** Pending jobs, oldest first. */
  pending(): Promise<PrintJob[]>;
  /** The most recent jobs of any status, newest first. */
  recent(limit: number): Promise<PrintJob[]>;
  get(id: string): Promise<PrintJob | undefined>;
}
