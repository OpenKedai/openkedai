import type { PluginStorage } from "@openkedai/plugin-sdk";

/** Where a document stands: as MyInvois says, or refused before it got a number. */
export type DocumentStatus = "Submitted" | "Valid" | "Invalid" | "Rejected";

export type DocumentRecord = {
  codeNumber: string;
  /** `YYYY-MM`. */
  month: string;
  /** Which of the month's documents (a busy month takes several), from 1. */
  part: number;
  /** Which try at the month, from 1: a new try follows a refused or invalid one. */
  attempt: number;
  submissionUid: string | null;
  uuid: string | null;
  status: DocumentStatus;
  longId: string | null;
  problems: string[];
  /** What the document carries, in sen: for the back office to show. */
  payable: number;
  receipts: number;
  submittedAt: string;
  updatedAt: string;
};

type Row = {
  code_number: string;
  month: string;
  part: number;
  attempt: number;
  submission_uid: string | null;
  uuid: string | null;
  status: DocumentStatus;
  long_id: string | null;
  problems: string;
  payable: number;
  receipts: number;
  submitted_at: string;
  updated_at: string;
};

/** The documents the plugin sent, in its own database (ADR 0018). */
export class DocumentRecords {
  private readonly storage: PluginStorage;

  constructor(storage: PluginStorage) {
    this.storage = storage;
    storage.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        code_number TEXT PRIMARY KEY, month TEXT NOT NULL, part INTEGER NOT NULL,
        attempt INTEGER NOT NULL, submission_uid TEXT, uuid TEXT, status TEXT NOT NULL,
        long_id TEXT, problems TEXT NOT NULL DEFAULT '[]', payable INTEGER NOT NULL,
        receipts INTEGER NOT NULL, submitted_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS documents_month_idx ON documents (month, attempt);
    `);
  }

  save(record: DocumentRecord): void {
    this.storage.run(
      `INSERT INTO documents VALUES (:code_number, :month, :part, :attempt, :submission_uid,
         :uuid, :status, :long_id, :problems, :payable, :receipts, :submitted_at, :updated_at)
       ON CONFLICT (code_number) DO UPDATE SET submission_uid = excluded.submission_uid,
         uuid = excluded.uuid, status = excluded.status, long_id = excluded.long_id,
         problems = excluded.problems, updated_at = excluded.updated_at`,
      {
        code_number: record.codeNumber,
        month: record.month,
        part: record.part,
        attempt: record.attempt,
        submission_uid: record.submissionUid,
        uuid: record.uuid,
        status: record.status,
        long_id: record.longId,
        problems: JSON.stringify(record.problems),
        payable: record.payable,
        receipts: record.receipts,
        submitted_at: record.submittedAt,
        updated_at: record.updatedAt,
      },
    );
  }

  /** A month's latest try, its documents in order; empty when never sent. */
  latest(month: string): DocumentRecord[] {
    const rows = this.storage.all<Row>(
      `SELECT * FROM documents WHERE month = ? AND attempt =
         (SELECT MAX(attempt) FROM documents WHERE month = ?) ORDER BY part`,
      [month, month],
    );
    return rows.map(fromRow);
  }

  /** Documents MyInvois hasn't finished checking. */
  waiting(): DocumentRecord[] {
    return this.storage
      .all<Row>("SELECT * FROM documents WHERE status = 'Submitted' ORDER BY submitted_at")
      .map(fromRow);
  }

  /** The latest try of the most recent months, newest first. */
  recent(months = 12): { month: string; documents: DocumentRecord[] }[] {
    const list = this.storage.all<{ month: string }>(
      "SELECT DISTINCT month FROM documents ORDER BY month DESC LIMIT ?",
      [months],
    );
    return list.map(({ month }) => ({ month, documents: this.latest(month) }));
  }
}

function fromRow(row: Row): DocumentRecord {
  return {
    codeNumber: row.code_number,
    month: row.month,
    part: row.part,
    attempt: row.attempt,
    submissionUid: row.submission_uid,
    uuid: row.uuid,
    status: row.status,
    longId: row.long_id,
    problems: JSON.parse(row.problems) as string[],
    payable: row.payable,
    receipts: row.receipts,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

/** A month is done when its latest try was accepted in full (or is still being checked). */
export function monthState(
  documents: readonly DocumentRecord[],
): "not sent" | "checking" | "valid" | "problem" {
  if (documents.length === 0) return "not sent";
  if (documents.some((d) => d.status === "Invalid" || d.status === "Rejected")) return "problem";
  if (documents.some((d) => d.status === "Submitted")) return "checking";
  return "valid";
}
