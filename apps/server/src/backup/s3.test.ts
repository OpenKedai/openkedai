import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tempDir } from "../plugins/kernel.testkit";
import { amzDate, authorization, putFile, regionFromUrl } from "./s3";

// The worked examples in Amazon S3's Signature Version 4 documentation
// ("Examples: Signature calculations in AWS Signature Version 4").
const EXAMPLE = {
  region: "us-east-1",
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
};
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

describe("Signature Version 4", () => {
  it("signs AWS's GET Object example", () => {
    expect(
      authorization({
        method: "GET",
        url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
        headers: {
          Range: "bytes=0-9",
          "x-amz-content-sha256": EMPTY,
          "x-amz-date": "20130524T000000Z",
        },
        payloadHash: EMPTY,
        ...EXAMPLE,
      }),
    ).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, " +
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, " +
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  it("signs AWS's PUT Object example, encoding the key", () => {
    const body = "Welcome to Amazon S3.";
    const payloadHash = createHash("sha256").update(body).digest("hex");
    expect(payloadHash).toBe("44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072");
    expect(
      authorization({
        method: "PUT",
        url: new URL("https://examplebucket.s3.amazonaws.com/test$file.text"),
        headers: {
          Date: "Fri, 24 May 2013 00:00:00 GMT",
          "x-amz-date": "20130524T000000Z",
          "x-amz-storage-class": "REDUCED_REDUNDANCY",
          "x-amz-content-sha256": payloadHash,
        },
        payloadHash,
        ...EXAMPLE,
      }),
    ).toContain("Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd");
  });

  it("formats the request date", () => {
    expect(amzDate(new Date("2013-05-24T00:00:00.000Z"))).toBe("20130524T000000Z");
  });

  it("finds the region in AWS and Backblaze host names", () => {
    expect(regionFromUrl("https://my-bucket.s3.eu-west-1.amazonaws.com")).toBe("eu-west-1");
    expect(regionFromUrl("https://s3.ap-southeast-1.amazonaws.com/my-bucket")).toBe(
      "ap-southeast-1",
    );
    expect(regionFromUrl("https://s3.us-west-004.backblazeb2.com/shop")).toBe("us-west-004");
    expect(regionFromUrl("https://abc.r2.cloudflarestorage.com/shop")).toBe("us-east-1");
    expect(regionFromUrl("http://minio.local:9000/shop")).toBe("us-east-1");
  });
});

describe("uploading a file", () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  /** A stand-in for S3 that records what it receives and answers with `status`. */
  async function fakeS3(status: number) {
    const received: {
      method?: string;
      url?: string;
      headers: IncomingHttpHeaders;
      body: Buffer;
    }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        received.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks),
        });
        res.statusCode = status;
        res.end(status === 200 ? "" : "<Error><Code>AccessDenied</Code></Error>");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    close = () => server.close();
    const { port } = server.address() as AddressInfo;
    return { url: `http://127.0.0.1:${port}/shop-backups`, received };
  }

  it("streams the file with its length, hash and signature", async () => {
    const s3 = await fakeS3(200);
    const path = join(tempDir(), "hub.sqlite.gz");
    writeFileSync(path, "pretend gzip bytes");
    const at = new Date("2026-10-28T07:40:00Z");
    const target = { ...EXAMPLE, url: s3.url, prefix: "kedai/" };
    await putFile(target, "2026-10-28T074000Z/hub.sqlite.gz", path, "application/gzip", at);

    const [put] = s3.received;
    expect(put?.method).toBe("PUT");
    expect(put?.url).toBe("/shop-backups/kedai/2026-10-28T074000Z/hub.sqlite.gz");
    expect(put?.body.toString()).toBe("pretend gzip bytes");
    expect(put?.headers["content-length"]).toBe("18");
    const hash = createHash("sha256").update("pretend gzip bytes").digest("hex");
    expect(put?.headers["x-amz-content-sha256"]).toBe(hash);
    expect(put?.headers["x-amz-date"]).toBe("20261028T074000Z");
    expect(put?.headers.authorization).toBe(
      authorization({
        method: "PUT",
        url: new URL(`${s3.url}/kedai/2026-10-28T074000Z/hub.sqlite.gz`),
        headers: {
          "content-type": "application/gzip",
          "x-amz-content-sha256": hash,
          "x-amz-date": "20261028T074000Z",
        },
        payloadHash: hash,
        ...EXAMPLE,
      }),
    );
  });

  it("fails with S3's answer when the upload is refused", async () => {
    const s3 = await fakeS3(403);
    const path = join(tempDir(), "hub.sqlite.gz");
    writeFileSync(path, "x");
    await expect(
      putFile({ ...EXAMPLE, url: s3.url, prefix: "" }, "a.gz", path, "application/gzip"),
    ).rejects.toThrow(/403 for a\.gz: <Error><Code>AccessDenied/);
  });
});
