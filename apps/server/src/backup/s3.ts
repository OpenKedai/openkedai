import { createHash, createHmac } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { pipeline } from "node:stream/promises";

/**
 * Where backups go when the owner turns S3 on: any S3-compatible bucket (AWS S3, Cloudflare R2,
 * Backblaze B2, MinIO…). `url` is the bucket's own URL, path-style
 * (`https://<account>.r2.cloudflarestorage.com/my-bucket`) or virtual-hosted
 * (`https://my-bucket.s3.eu-west-1.amazonaws.com`); objects go under it at `<prefix><key>`.
 */
export type S3Target = {
  url: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
};

/** The bucket's region from AWS or Backblaze host names, else `us-east-1` (R2 and MinIO accept it). */
export function regionFromUrl(url: string): string {
  const host = new URL(url).hostname;
  const match = /(?:^|\.)s3[.-]([a-z0-9-]+)\.(?:amazonaws\.com|backblazeb2\.com)$/.exec(host);
  return match?.[1] ?? "us-east-1";
}

const sha256Hex = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding, as Signature V4 wants it (`encodeURIComponent` leaves `!'()*` alone). */
function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export type SignInput = {
  method: string;
  url: URL;
  /** Headers to sign besides `host`; names in any case. Must include `x-amz-date`. */
  headers: Record<string, string>;
  payloadHash: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  service?: string;
};

/** AWS Signature Version 4: the `Authorization` header for a request. */
export function authorization(input: SignInput): string {
  const service = input.service ?? "s3";
  const headers = new Map<string, string>([["host", input.url.host]]);
  for (const [name, value] of Object.entries(input.headers)) {
    headers.set(name.toLowerCase(), value.trim().replace(/\s+/g, " "));
  }
  const names = [...headers.keys()].sort();
  const amzDate = headers.get("x-amz-date");
  if (!amzDate) throw new Error("x-amz-date is required");
  const path = input.url.pathname
    .split("/")
    .map((segment) => encode(decodeURIComponent(segment)))
    .join("/");
  const query = [...input.url.searchParams]
    .map(([key, value]) => `${encode(key)}=${encode(value)}`)
    .sort()
    .join("&");
  const canonical = [
    input.method,
    path,
    query,
    `${names.map((name) => `${name}:${headers.get(name)}`).join("\n")}\n`,
    names.join(";"),
    input.payloadHash,
  ].join("\n");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${input.region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonical)].join("\n");
  const key = hmac(
    hmac(hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region), service),
    "aws4_request",
  );
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}

/** `20130524T000000Z` */
export const amzDate = (at: Date) => at.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

async function fileSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

/** Uploads a file to `<url>/<prefix><key>`, streaming it from disk. Throws unless S3 says 2xx. */
export async function putFile(
  target: S3Target,
  key: string,
  path: string,
  contentType: string,
  at: Date = new Date(),
): Promise<void> {
  const url = new URL(`${target.url.replace(/\/+$/, "")}/${target.prefix}${key}`);
  const payloadHash = await fileSha256(path);
  const headers: Record<string, string> = {
    "content-type": contentType,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate(at),
  };
  headers.authorization = authorization({
    method: "PUT",
    url,
    headers,
    payloadHash,
    region: target.region,
    accessKeyId: target.accessKeyId,
    secretAccessKey: target.secretAccessKey,
  });
  const { size } = await stat(path);
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  await new Promise<void>((resolve, reject) => {
    const req = send(url, { method: "PUT", headers: { ...headers, "content-length": size } });
    req.on("response", (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        if (body.length < 2000) body += chunk;
      });
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        if (status >= 200 && status < 300) resolve();
        else reject(new Error(`S3 answered ${status} for ${key}: ${body.slice(0, 300)}`));
      });
    });
    req.on("error", reject);
    pipeline(createReadStream(path), req).catch(reject);
  });
}
