import { gunzipSync, gzipSync, strFromU8, strToU8 } from "fflate";

/**
 * JSON bodies are gzip-compressed both ways: a busy shop's sync stays at a few
 * KB per order. fflate is plain JavaScript, so it runs in Hermes, browsers and Node.
 */
export function gzipJson(value: unknown): Uint8Array {
  return gzipSync(strToU8(JSON.stringify(value)), { level: 6 });
}

export function gunzipJson(bytes: Uint8Array): unknown {
  return JSON.parse(strFromU8(gunzipSync(bytes)));
}

/** True when the bytes start with the gzip magic number. */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}
