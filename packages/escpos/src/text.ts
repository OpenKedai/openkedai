/**
 * Text for printers that only know ASCII. Accented Latin letters lose their
 * accents (é → e), common typographic marks become ASCII, and anything else
 * becomes "?". Chinese goes through the printer's own font or an image instead
 * (see `EscPos.line` and ADR 0021).
 */
const REPLACEMENTS: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "−": "-",
  "×": "x",
  "·": "-",
  "•": "*",
  "…": "...",
  "€": "EUR",
  "£": "GBP",
  " ": " ",
};

export function toAscii(text: string): string {
  let out = "";
  for (const char of text.normalize("NFD")) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x300 && code <= 0x36f) continue; // combining accent
    if (code === 0x0a || (code >= 0x20 && code < 0x7f)) out += char;
    else out += REPLACEMENTS[char] ?? "?";
  }
  return out;
}

export function encodeAscii(text: string): number[] {
  return [...toAscii(text)].map((char) => char.charCodeAt(0));
}

/** Width in printer columns: wide East Asian characters take two. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) width += isWide(char.codePointAt(0) ?? 0) ? 2 : 1;
  return width;
}

/** East Asian wide characters (Chinese, Japanese, Korean, full-width forms). */
export function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

/** Punctuation that may not start a line in Chinese. */
const CLOSING = new Set([..."。，、；：？！）」』】〕》〉”’…．，：；！？）］｝"]);

/** Splits text into lines no wider than `width`, breaking at spaces where possible. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (displayWidth(candidate) <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      // A word longer than the line is broken by characters.
      let rest = word;
      while (displayWidth(rest) > width) {
        const chars = [...rest];
        let end = 0;
        while (end < chars.length && displayWidth(chars.slice(0, end + 1).join("")) <= width) end++;
        // Chinese never starts a line with closing punctuation: the character before it goes
        // down with it (unless the line is all punctuation).
        if (CLOSING.has(chars[end] ?? "")) {
          let back = end - 1;
          while (back > 0 && CLOSING.has(chars[back] ?? "")) back--;
          if (back > 0) end = back;
        }
        const cut = chars.slice(0, end).join("");
        lines.push(cut);
        rest = rest.slice(cut.length);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

/** Pads `left` and `right` to fill `width`, wrapping `left` if needed; `right` sits on the first line. */
export function twoColumns(left: string, right: string, width: number): string[] {
  const rightWidth = displayWidth(right);
  const leftLines = wrap(left, Math.max(1, width - rightWidth - 1));
  return leftLines.map((line, index) => {
    if (index > 0) return line;
    return line + " ".repeat(Math.max(1, width - displayWidth(line) - rightWidth)) + right;
  });
}
