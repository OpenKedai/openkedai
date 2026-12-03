/**
 * Steps the manifest shares: going to a back office page, the guest page's address for a table,
 * a guest's order sent as the guest page sends it, and putting sample codes in place of the ones
 * the hub makes up at random (pairing codes, table QR codes), so a re-run gives the same picture.
 */
import { qrModules } from "@openkedai/escpos";
import type { Office } from "./office.ts";
import type { Page } from "./screens.ts";
import { HUB_ADDRESS, PUBLIC_URL } from "./stage.ts";

/** Opens a back office page by its address and waits for it to settle. */
export async function officeGo(page: Page, path: string): Promise<void> {
  await page.goto(`${HUB_ADDRESS}${path}`);
  await page.locator("main").waitFor();
  await page.waitForLoadState("networkidle");
}

type GuestView = { tables: { name: string; url: string }[] };

/** The guest page for a table, as its QR code opens it, on the shop's LAN address. */
export async function guestTableUrl(office: Office, table: string): Promise<string> {
  const view = await office<GuestView>("GET", "/api/admin/guest");
  const url = view.tables.find((row) => row.name === table)?.url;
  if (!url) throw new Error(`Table ${table} has no QR code`);
  return url.replace(PUBLIC_URL, HUB_ADDRESS);
}

/** A guest's order from a table, sent the way the guest page sends it. */
export async function sendGuestOrder(hubUrl: string, office: Office, table: string) {
  const code = (await guestTableUrl(office, table)).split("#")[1] ?? "";
  const guest = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${hubUrl}/guest/api${path}`, {
      method,
      headers: { "x-guest-code": code, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`guest ${path}: ${response.status}`);
    return (await response.json()) as T;
  };
  type Menu = {
    products: { id: string; name: string; modifierGroupIds?: string[] }[];
    modifierGroups?: { modifiers: { id: string; name: string }[] }[];
  };
  const menu = await guest<Menu>("GET", "/menu");
  const product = (name: string) => menu.products.find((p) => p.name === name)?.id ?? "";
  const modifier = (name: string) =>
    menu.modifierGroups?.flatMap((g) => g.modifiers).find((m) => m.name === name)?.id ?? "";
  await guest("POST", "/requests", {
    lines: [
      { productId: product("Roti Canai"), modifierIds: [], quantity: 2, note: "Garing sikit" },
      { productId: product("Teh Tarik"), modifierIds: [modifier("Ais")], quantity: 2, note: "" },
    ],
  });
}

/** The little of the DOM these steps touch (this package has no DOM types). */
type DomNode = {
  textContent: string | null;
  setAttribute(name: string, value: string): void;
  querySelector(selector: string): DomNode | null;
};

/** An SVG path for a QR code, drawn as the back office draws it (apps/web/src/ui/QrCode.tsx). */
function qrSvg(value: string): { path: string; count: number } {
  const modules = qrModules(value);
  const path = modules
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : "")))
    .join("");
  return { path, count: modules.length + 8 };
}

/**
 * Draws each table's QR code on the back office's QR ordering page for a sample address in place
 * of the hub's (a random code on every run), the same length so the code looks the same.
 */
export async function steadyQrCodes(page: Page): Promise<void> {
  const svgs = page.locator('[data-testid="guest-table"] svg[role="img"]');
  const count = await svgs.count();
  for (let i = 0; i < count; i++) {
    const sample = `${PUBLIC_URL}/guest/#${`docsShotsSampleTable${i + 1}`.padEnd(22, "x").slice(0, 22)}`;
    const { path, count: size } = qrSvg(sample);
    await svgs.nth(i).evaluate(
      (svg: DomNode, [d, n]: [string, number]) => {
        svg.setAttribute("viewBox", `0 0 ${n} ${n}`);
        svg.querySelector("rect")?.setAttribute("width", String(n));
        svg.querySelector("rect")?.setAttribute("height", String(n));
        svg.querySelector("path")?.setAttribute("d", d);
      },
      [path, size],
    );
  }
}

/** Puts a sample code in an element showing one the hub made up (a pairing code). */
export async function steadyCode(page: Page, testId: string, sample: string): Promise<void> {
  await page.getByTestId(testId).evaluate((node: DomNode, text: string) => {
    node.textContent = text;
  }, sample);
}

/** Redraws one QR code on the page for a sample text (a pairing link the hub made up). */
export async function steadyQr(svg: Page, sample: string): Promise<void> {
  const { path, count } = qrSvg(sample);
  await svg.evaluate(
    (node: DomNode, [d, n]: [string, number]) => {
      node.setAttribute("viewBox", `0 0 ${n} ${n}`);
      node.querySelector("rect")?.setAttribute("width", String(n));
      node.querySelector("rect")?.setAttribute("height", String(n));
      node.querySelector("path")?.setAttribute("d", d);
    },
    [path, count],
  );
}
