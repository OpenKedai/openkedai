import { eq } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { localSettings } from "../schema";

export async function getLocalSetting(
  db: SqliteDatabase,
  key: string,
): Promise<string | undefined> {
  const [row] = await db.select().from(localSettings).where(eq(localSettings.key, key)).limit(1);
  return row?.value;
}

export async function setLocalSetting(
  db: SqliteDatabase,
  key: string,
  value: string,
): Promise<void> {
  await db
    .insert(localSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: localSettings.key, set: { value } });
}
