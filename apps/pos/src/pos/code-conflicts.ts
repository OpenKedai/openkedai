import { getLocalSetting, type Product, setLocalSetting } from "@openkedai/db";
import { CATALOG_KEYS } from "@openkedai/sync";
import type { PosContext } from "./context";

/**
 * Barcodes this device gave to an item while another device gave them to another item first
 * (ADR 0038). The sync engine keeps their row ids (`<outletId>:<code>`); the menu settings say
 * which item each code went to, until someone has read it.
 */
export type CodeConflictNotice = { code: string; productName: string | null };

export async function codeConflictNotices(
  ctx: PosContext,
  products: readonly Pick<Product, "name" | "barcodes">[],
): Promise<CodeConflictNotice[]> {
  const stored = await getLocalSetting(ctx.db, CATALOG_KEYS.codeConflicts);
  let ids: unknown = [];
  try {
    ids = stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
  if (!Array.isArray(ids)) return [];
  return ids
    .filter((id): id is string => typeof id === "string" && id.includes(":"))
    .map((id) => {
      const code = id.slice(id.indexOf(":") + 1);
      const holder = products.find((product) => product.barcodes.includes(code));
      return { code, productName: holder?.name ?? null };
    });
}

export async function clearCodeConflicts(ctx: PosContext): Promise<void> {
  await setLocalSetting(ctx.db, CATALOG_KEYS.codeConflicts, "[]");
}
