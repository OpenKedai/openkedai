import { expect, describe as group, it } from "vitest";
import { EscPos } from "./builder";
import { describe } from "./describe";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(" ");

group("EscPos", () => {
  it("encodes the common commands", () => {
    const bytes = new EscPos()
      .init()
      .codePage(16)
      .align("center")
      .bold(true)
      .size(2, 1)
      .text("Hi")
      .line()
      .feed(3)
      .feed(0)
      .cut("partial")
      .cut("full")
      .openDrawer()
      .bytes();
    expect(hex(bytes)).toBe(
      "1b 40 1b 74 10 1b 61 01 1b 45 01 1d 21 10 48 69 0a 1b 64 03 1d 56 01 1d 56 00 1b 70 00 19 fa",
    );
  });

  it("builds a QR code with GS ( k", () => {
    const bytes = new EscPos().qr("AB", 20).bytes();
    expect(hex(bytes)).toBe(
      [
        "1d 28 6b 04 00 31 41 32 00",
        "1d 28 6b 03 00 31 43 10",
        "1d 28 6b 03 00 31 45 31",
        "1d 28 6b 05 00 31 50 30 41 42",
        "1d 28 6b 03 00 31 51 30",
      ].join(" "),
    );
    expect(describe(bytes)).toBe(
      "[QR SETUP 0x41 50][QR SETUP 0x43 16][QR SETUP 0x45 49][QR AB][QR PRINT]",
    );
  });

  it("sends images in bands", () => {
    const data = new Uint8Array(2 * 3).fill(0xff); // 16 × 3 dots
    const bytes = new EscPos().image({ width: 16, height: 3, data }, 2).bytes();
    expect(hex(bytes)).toBe("1d 76 30 00 02 00 02 00 ff ff ff ff 1d 76 30 00 02 00 01 00 ff ff");
    expect(describe(bytes)).toBe("[IMAGE 16x2][IMAGE 16x1]");
    expect(() => new EscPos().image({ width: 10, height: 1, data })).toThrow(RangeError);
  });

  it("rejects values that are not bytes or sizes", () => {
    expect(() => new EscPos().size(9, 1)).toThrow(RangeError);
    expect(() => new EscPos().size(1, 0)).toThrow(RangeError);
    expect(() => new EscPos().codePage(256)).toThrow(RangeError);
  });
});

group("describe", () => {
  it("shows commands as tags and keeps text", () => {
    const bytes = new EscPos()
      .init()
      .align("right")
      .bold(false)
      .size(1, 1)
      .line("ok")
      .raw(0x1b, 0x21, 0x1d, 0x42, 0x07)
      .bytes();
    expect(describe(bytes)).toBe("[INIT][ALIGN right][/BOLD][/SIZE]ok\n[ESC 0x21][GS 0x42][0x07]");
  });
});
