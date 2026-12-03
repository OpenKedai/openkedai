/**
 * Pairing codes (ADR 0019): 8 characters from an alphabet without look-alikes
 * (no 0/O, 1/I/L, U), shown as `K7QM-2XPA`, typed in any case, with or without
 * the dash. 40 bits, single use, valid for 10 minutes.
 */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

export function formatPairingCode(code: string): string {
  const clean = normalizePairingCode(code);
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

/** Uppercase, without spaces and dashes. */
export function normalizePairingCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

export function isPairingCode(input: string): boolean {
  const clean = normalizePairingCode(input);
  return clean.length === 8 && [...clean].every((char) => CODE_ALPHABET.includes(char));
}

/** A new code from `randomBytes` (crypto-strength, supplied by the caller). */
export function newPairingCode(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(8);
  // 256 isn't a multiple of 30, so reject the top of the range to keep it uniform.
  let code = "";
  let pool = bytes;
  let index = 0;
  while (code.length < 8) {
    if (index === pool.length) {
      pool = randomBytes(8);
      index = 0;
    }
    const value = pool[index++] as number;
    if (value < 240) code += CODE_ALPHABET[value % 30];
  }
  return code;
}

/** What a pairing QR code holds: `openkedai://pair?c=<code>&h=<address>,<address>`. */
export function pairingLink(code: string, addresses: readonly string[]): string {
  const hosts = addresses.map((address) => encodeURIComponent(address)).join(",");
  return `openkedai://pair?c=${normalizePairingCode(code)}&h=${hosts}`;
}

export function parsePairingLink(link: string): { code: string; addresses: string[] } | null {
  const match = /^openkedai:\/\/pair\?(.*)$/.exec(link.trim());
  if (!match) return null;
  const params = new Map(
    (match[1] ?? "").split("&").map((pair) => {
      const [key = "", value = ""] = pair.split("=");
      return [key, value] as const;
    }),
  );
  const code = params.get("c") ?? "";
  const addresses = (params.get("h") ?? "")
    .split(",")
    .filter(Boolean)
    .map((address) => decodeURIComponent(address));
  if (!isPairingCode(code) || addresses.length === 0) return null;
  return { code: normalizePairingCode(code), addresses };
}

/**
 * A hub address as typed by a person (`192.168.1.20`, `hub.local:8080`,
 * `https://pos.example.my`), as a base URL. Without a scheme: plain HTTP on port 8080.
 */
export function normalizeHubAddress(input: string): string | null {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const match = /^(https?):\/\/([^/:]+)(:\d{1,5})?$/i.exec(withScheme);
  if (!match) return null;
  const [, scheme = "http", host = "", port] = match;
  // A typed scheme means the person knows the port (e.g. behind a proxy); bare hosts get 8080.
  const defaultPort = withScheme === trimmed ? "" : ":8080";
  return `${scheme.toLowerCase()}://${host.toLowerCase()}${port ?? defaultPort}`;
}
