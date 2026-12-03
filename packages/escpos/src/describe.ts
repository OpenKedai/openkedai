import { gs1CheckDigit } from "./barcode";
import { fromGbk } from "./cjk/font";

/**
 * Turns ESC/POS bytes back into readable text, for tests and print previews:
 * commands become `[TAGS]` and printable text is kept as is, including
 * Chinese sent in the printer's Chinese mode.
 */
export function describe(bytes: Uint8Array): string {
  const out: string[] = [];
  let chinese = false;
  let i = 0;
  const at = (offset: number) => bytes[i + offset] ?? 0;
  while (i < bytes.length) {
    const b = at(0);
    if (b === 0x0a) {
      out.push("\n");
      i += 1;
    } else if (chinese && b >= 0x81 && at(1) >= 0x40) {
      out.push(fromGbk(b, at(1)) ?? "[?]");
      i += 2;
    } else if (b >= 0x20 && b < 0x7f) {
      out.push(String.fromCharCode(b));
      i += 1;
    } else if (b === 0x1b) {
      const [tag, length] = escCommand(at(1), at(2), at(3), at(4));
      out.push(tag);
      i += length;
    } else if (b === 0x1c) {
      if (at(1) === 0x26) chinese = true;
      if (at(1) === 0x2e) chinese = false;
      out.push(
        at(1) === 0x2e ? "[FS .]" : at(1) === 0x26 ? "[FS &]" : `[FS 0x${at(1).toString(16)}]`,
      );
      i += 2;
    } else if (b === 0x1d) {
      const [tag, length] = gsCommand(bytes, i);
      out.push(tag);
      i += length;
    } else {
      out.push(`[0x${b.toString(16).padStart(2, "0")}]`);
      i += 1;
    }
  }
  return out.join("");
}

function escCommand(command: number, n: number, t1: number, t2: number): [string, number] {
  switch (command) {
    case 0x40:
      return ["[INIT]", 2];
    case 0x61:
      return [`[ALIGN ${["left", "center", "right"][n] ?? n}]`, 3];
    case 0x45:
      return [n ? "[BOLD]" : "[/BOLD]", 3];
    case 0x64:
      return [`[FEED ${n}]`, 3];
    case 0x74:
      return [`[CODEPAGE ${n}]`, 3];
    case 0x70:
      return [`[DRAWER ${n} ${t1} ${t2}]`, 5];
    default:
      return [`[ESC 0x${command.toString(16)}]`, 2];
  }
}

function gsCommand(bytes: Uint8Array, i: number): [string, number] {
  const at = (offset: number) => bytes[i + offset] ?? 0;
  switch (at(1)) {
    case 0x21: {
      const n = at(2);
      return [n ? `[SIZE ${(n >> 4) + 1}x${(n & 0x0f) + 1}]` : "[/SIZE]", 3];
    }
    case 0x56:
      return [at(2) === 0 ? "[CUT full]" : "[CUT partial]", 3];
    case 0x28: {
      // GS ( k pL pH cn fn …
      const length = at(3) + at(4) * 256;
      const fn = at(6);
      const tag =
        fn === 0x50
          ? `[QR ${String.fromCharCode(...bytes.subarray(i + 8, i + 5 + length))}]`
          : fn === 0x51
            ? "[QR PRINT]"
            : `[QR SETUP 0x${fn.toString(16)} ${at(7)}]`;
      return [tag, 5 + length];
    }
    case 0x48: {
      // GS H, GS w, GS h as `barcode()` sends them: one tag.
      if (at(3) === 0x1d && at(4) === 0x77 && at(6) === 0x1d && at(7) === 0x68) {
        return [`[BARCODE SETUP w=${at(5)} h=${at(8)} hri=${at(2)}]`, 9];
      }
      return [`[BARCODE HRI ${at(2)}]`, 3];
    }
    case 0x77:
      return [`[BARCODE WIDTH ${at(2)}]`, 3];
    case 0x68:
      return [`[BARCODE HEIGHT ${at(2)}]`, 3];
    case 0x6b: {
      const m = at(2);
      const data = bytes.subarray(i + 4, i + 4 + at(3));
      return [`[BARCODE ${barcodeText(m, data)}]`, 4 + at(3)];
    }
    case 0x76: {
      const width = (at(4) + at(5) * 256) * 8;
      const height = at(6) + at(7) * 256;
      return [`[IMAGE ${width}x${height}]`, 8 + (width / 8) * height];
    }
    default:
      return [`[GS 0x${at(1).toString(16)}]`, 2];
  }
}

/** `GS k` function B's data as it prints: an EAN with its check digit, Code 128 as text. */
function barcodeText(m: number, data: Uint8Array): string {
  const ascii = String.fromCharCode(...data);
  if (m === 67) return `EAN13 ${ascii}${gs1CheckDigit(ascii)}`;
  if (m === 68) return `EAN8 ${ascii}${gs1CheckDigit(ascii)}`;
  if (m !== 73) return `m=${m} ${ascii}`;
  let text = "";
  let set = "B";
  for (let j = 0; j < data.length; j++) {
    const b = data[j] ?? 0;
    if (b === 0x7b && (data[j + 1] === 0x42 || data[j + 1] === 0x43)) {
      set = data[j + 1] === 0x42 ? "B" : "C";
      j += 1;
    } else if (b === 0x7b && data[j + 1] === 0x7b) {
      text += "{";
      j += 1;
    } else {
      text += set === "C" ? String(b).padStart(2, "0") : String.fromCharCode(b);
    }
  }
  return `CODE128 ${text}`;
}
