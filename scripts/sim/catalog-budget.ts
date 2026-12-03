/**
 * The catalog measures of `pnpm budget` (ADR 0038): 2,000 products imported through the back
 * office, the gzip size of `GET /api/catalog`, how long a new device takes to pair, download and
 * apply it, and how long applying takes again after one product changed.
 */
import { get } from "node:http";
import { createHubClient } from "@openkedai/api-client";
import { findStaffByPin } from "@openkedai/db";
import { HUB_API_VERSION } from "@openkedai/sync";
import { scopeOf } from "../../apps/pos/src/pos/context";
import { generatedProductsCsv } from "./catalog";
import { SimDevice } from "./device";

const PRODUCTS = 2000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A signed-in back office session, from a sign-in code the counter asks for (ADR 0020). */
async function backOffice(url: string, counter: SimDevice) {
  const owner = await findStaffByPin(counter.ctx.db, scopeOf(counter.ctx), "1234");
  if (!owner) throw new Error("The counter has no owner with PIN 1234");
  const client = createHubClient({ baseUrl: url, token: counter.connection.token });
  const { code } = await client.createSignInCode(owner.id);
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: {
        "x-openkedai-api": String(HUB_API_VERSION),
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(cookie && { cookie }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0] as string;
    const json = (await response.json()) as Record<string, unknown>;
    if (!response.ok)
      throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(json)}`);
    return json;
  };
  await call("POST", "/api/account/redeem", {
    code,
    email: "budget@example.com",
    password: "budget-password-1",
  });
  return call;
}

/** The bytes the hub sends for a path when the client accepts gzip, as a device downloads it. */
function gzipBytes(url: string, path: string, token: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = get(
      `${url}${path}`,
      {
        headers: {
          authorization: `Bearer ${token}`,
          "x-openkedai-api": String(HUB_API_VERSION),
          "accept-encoding": "gzip",
        },
      },
      (response) => {
        if (response.headers["content-encoding"] !== "gzip") {
          reject(new Error(`${path} came back without gzip`));
        }
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
        });
        response.on("end", () => resolve(bytes));
        response.on("error", reject);
      },
    );
    request.on("error", reject);
  });
}

export async function measureCatalog(options: {
  dir: string;
  url: string;
  counter: SimDevice;
}): Promise<{ downloadKb: number; firstSeconds: number; changeSeconds: number }> {
  const { dir, url, counter } = options;
  const office = await backOffice(url, counter);
  const csv = generatedProductsCsv(PRODUCTS);
  const preview = await office("POST", "/api/admin/products/import/preview", { csv });
  const summary = preview.summary as { create: number; error: number };
  if (summary.create !== PRODUCTS || summary.error > 0) {
    throw new Error(
      `The import preview didn't plan ${PRODUCTS} new products: ${JSON.stringify(summary)}`,
    );
  }
  await office("POST", "/api/admin/products/import", { csv, fingerprint: preview.fingerprint });

  const downloadKb = (await gzipBytes(url, "/api/catalog", counter.connection.token)) / 1024;

  // A new device: pair, download and apply the whole catalog, as setting up a till does.
  const started = performance.now();
  const till = await SimDevice.join(dir, "catalog-till", counter);
  const firstSeconds = (performance.now() - started) / 1000;

  // One product changes in the back office; the till pulls the catalog and applies it again.
  till.startSync();
  for (let n = 0; n < 100 && till.status?.state !== "idle"; n++) await sleep(100);
  const before = till.status?.lastCatalogApply;
  const menu = await office("GET", "/api/admin/menu");
  const [first] = menu.products as { id: string; name: string; price: number; taxCode: string }[];
  if (!first) throw new Error("The menu is empty");
  await office("POST", "/api/admin/products", {
    id: first.id,
    categoryId: null,
    name: `${first.name} (new)`,
    price: first.price + 10,
    taxCode: first.taxCode,
  });
  let changeSeconds = Number.POSITIVE_INFINITY;
  for (let n = 0; n < 300; n++) {
    const apply = till.status?.lastCatalogApply;
    if (apply && apply !== before) {
      changeSeconds = apply.ms / 1000;
      break;
    }
    await sleep(100);
  }
  await till.close();
  return { downloadKb, firstSeconds, changeSeconds };
}
