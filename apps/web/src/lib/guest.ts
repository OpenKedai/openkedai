import { qrModules } from "@openkedai/escpos";
import { get } from "./api";

export type GuestCodes = "table" | "sitting";

export type GuestSettings = {
  enabled: boolean;
  paused: boolean;
  autoAccept: boolean;
  openTablesOnly: boolean;
  showBill: boolean;
  codes: GuestCodes;
};

/** `GET /api/admin/guest` (ADR 0028). */
export type GuestAdmin = {
  settings: GuestSettings;
  /** The hub's `https://` address; null without one, and QR ordering can't be on. */
  publicUrl: string | null;
  tables: { id: string; name: string; areaId: string | null; url: string | null }[];
};

export const guestQuery = {
  queryKey: ["guest"],
  queryFn: () => get<GuestAdmin>("/api/admin/guest"),
};

const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A table's QR as a standalone SVG file to print elsewhere: the code with its quiet zone, the
 * table's name and a line under it, in the back office's language.
 */
export function qrCardSvg(url: string, title: string, caption: string): string {
  const modules = qrModules(url);
  const size = modules.length + 8;
  const scale = 10;
  const side = size * scale;
  const path = modules
    .flatMap((row, y) =>
      row.map((dark, x) =>
        dark ? `M${(x + 4) * scale} ${(y + 4) * scale}h${scale}v${scale}h-${scale}z` : "",
      ),
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side + 140}" viewBox="0 0 ${side} ${side + 140}">
<rect width="100%" height="100%" fill="#fff"/>
<path d="${path}" fill="#000" shape-rendering="crispEdges"/>
<text x="50%" y="${side + 50}" text-anchor="middle" font-family="sans-serif" font-size="48" font-weight="700">${escapeXml(title)}</text>
<text x="50%" y="${side + 110}" text-anchor="middle" font-family="sans-serif" font-size="32">${escapeXml(caption)}</text>
</svg>`;
}

/** Saves text as a file in the browser's downloads. */
export function download(fileName: string, type: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
