/**
 * Makes the README banner's PNGs small: reads Chromium's 8-bit RGBA screenshot, reduces it to a
 * palette of at most 256 colours (median cut, no dithering: the banner is flat colour, text and
 * UI screenshots) and writes an indexed PNG with a transparency chunk. No image library needed.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

export type Rgba = { width: number; height: number; data: Uint8Array };
type Colour = [number, number, number, number];

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A byte that may be past the end (it never is here): 0 rather than undefined. */
const byte = (bytes: Uint8Array, at: number) => bytes[at] ?? 0;

/** Decodes a non-interlaced 8-bit RGBA PNG (what Chromium's screenshots are). */
export function decodePng(file: Buffer): Rgba {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG");
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) {
        throw new Error("expected an 8-bit RGBA PNG without interlacing");
      }
    } else if (type === "IDAT") idat.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const filter = byte(raw, start);
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? byte(data, row + x - 4) : 0;
      const up = y > 0 ? byte(data, row - stride + x) : 0;
      const corner = x >= 4 && y > 0 ? byte(data, row - stride + x - 4) : 0;
      let value = byte(raw, start + 1 + x);
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - corner);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      }
      data[row + x] = value & 0xff;
    }
  }
  return { width, height, data };
}

type Bucket = { key: number; count: number; sum: Colour };

/** The pixel at byte `i`: its colour and its bucket (5 bits of red, green, blue, 3 of alpha). */
function pixel(data: Uint8Array, i: number): { colour: Colour; key: number } {
  const colour: Colour = [byte(data, i), byte(data, i + 1), byte(data, i + 2), byte(data, i + 3)];
  const [r, g, b, a] = colour;
  const key = a === 0 ? -1 : ((r >> 3) << 13) | ((g >> 3) << 8) | ((b >> 3) << 3) | (a >> 5);
  return { colour, key };
}

/** Colours grouped into buckets, with their exact sums for the means. */
function buckets(image: Rgba): Map<number, Bucket> {
  const map = new Map<number, Bucket>();
  for (let i = 0; i < image.data.length; i += 4) {
    const { colour, key } = pixel(image.data, i);
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { key, count: 0, sum: [0, 0, 0, 0] };
      map.set(key, bucket);
    }
    bucket.count++;
    for (let c = 0; c < 4; c++) bucket.sum[c] = (bucket.sum[c] ?? 0) + (colour[c] ?? 0);
  }
  return map;
}

const mean = (b: Bucket, channel: number) => (b.sum[channel] ?? 0) / b.count;
const total = (box: Bucket[]) => box.reduce((n, b) => n + b.count, 0);

/** The channel along which a box is widest, weighted by how many pixels it holds. */
function spread(box: Bucket[]): { channel: number; score: number } {
  let best = { channel: 0, score: -1 };
  if (box.length < 2) return best;
  const weight = Math.sqrt(total(box));
  for (let channel = 0; channel < 4; channel++) {
    let low = 255;
    let high = 0;
    for (const b of box) {
      const value = mean(b, channel);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    if ((high - low) * weight > best.score) best = { channel, score: (high - low) * weight };
  }
  return best;
}

/** Median cut: split the widest box at its median until there are `size` boxes. */
function palette(all: Bucket[], size: number): Colour[] {
  const boxes: Bucket[][] = [all];
  while (boxes.length < size) {
    let pick = -1;
    let cut = { channel: 0, score: 0 };
    boxes.forEach((box, index) => {
      const s = spread(box);
      if (s.score > cut.score) {
        cut = s;
        pick = index;
      }
    });
    const box = boxes[pick];
    if (!box) break;
    box.sort((x, y) => mean(x, cut.channel) - mean(y, cut.channel));
    const half = total(box) / 2;
    let seen = 0;
    let split = 1;
    for (; split < box.length - 1; split++) {
      seen += box[split - 1]?.count ?? 0;
      if (seen >= half) break;
    }
    boxes.splice(pick, 1, box.slice(0, split), box.slice(split));
  }
  return boxes.map((box) => {
    const count = total(box);
    const channel = (c: number) => Math.round(box.reduce((n, b) => n + (b.sum[c] ?? 0), 0) / count);
    return [channel(0), channel(1), channel(2), channel(3)];
  });
}

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** The image as an indexed PNG of at most 256 colours; fully transparent pixels stay so. */
export function encodeIndexed(image: Rgba): Buffer {
  const groups = buckets(image);
  const transparent = groups.delete(-1);
  const colours = palette([...groups.values()], transparent ? 255 : 256);
  const first = transparent ? 1 : 0;
  if (transparent) colours.unshift([0, 0, 0, 0]);
  const nearest = new Map<number, number>([[-1, 0]]);
  for (const bucket of groups.values()) {
    const target = [0, 1, 2, 3].map((c) => mean(bucket, c));
    let best = first;
    let distance = Number.POSITIVE_INFINITY;
    for (let index = first; index < colours.length; index++) {
      const colour = colours[index] ?? [0, 0, 0, 0];
      const d = colour.reduce((sum, value, c) => sum + (value - (target[c] ?? 0)) ** 2, 0);
      if (d < distance) {
        distance = d;
        best = index;
      }
    }
    nearest.set(bucket.key, best);
  }
  const { width, height, data } = image;
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const { key } = pixel(data, (y * width + x) * 4);
      rows[y * (width + 1) + 1 + x] = nearest.get(key) ?? 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 3, 0, 0, 0], 8);
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("PLTE", Buffer.from(colours.flatMap((colour) => colour.slice(0, 3)))),
    chunk("tRNS", Buffer.from(colours.map(([, , , a]) => a))),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
