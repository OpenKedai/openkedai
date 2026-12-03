import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkDocs,
  defaults,
  describe as describePage,
  imageSize,
  listPages,
  MAX_IMAGE_BYTES,
  rewrite,
  slugFor,
} from "./docs-site.ts";

describe("the published docs", () => {
  it("have no problems: every page listed, titled, and its links working", () => {
    expect(checkDocs(join(import.meta.dirname, "..", "docs"))).toEqual([]);
  });
});

/** A repo in a temp folder: `files` maps repo paths to contents. */
function repo(files: Record<string, string | Buffer>): string {
  const root = mkdtempSync(join(tmpdir(), "docs-site-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return join(root, "docs");
}

function site(sections: { pages: string[]; collapsed?: boolean }[]): string {
  const label = { en: "Section", ms: "Bahagian", "zh-Hans": "部分" };
  return JSON.stringify({
    title: "T",
    summary: "S",
    sections: sections.map((s) => ({ label, ...s })),
  });
}

describe("slugFor", () => {
  it("drops .md, and a folder's README is the folder", () => {
    expect(slugFor("hub.md")).toBe("hub");
    expect(slugFor("self-hosting/docker.md")).toBe("self-hosting/docker");
    expect(slugFor("self-hosting/README.md")).toBe("self-hosting");
  });
});

describe("listPages", () => {
  it("keeps the manifest's order, expands * in order, and lists a page once", () => {
    const docs = repo({
      "docs/site.json": site([{ pages: ["adr/README.md", "adr/0*.md", "adr/0001-a.md"] }]),
      "docs/adr/README.md": "# ADRs\n",
      "docs/adr/0002-b.md": "# B\n",
      "docs/adr/0001-a.md": "# A\n",
    });
    const pages = listPages(
      docs,
      JSON.parse(site([{ pages: ["adr/README.md", "adr/0*.md", "adr/0001-a.md"] }])),
    );
    expect(pages.map((page) => page.slug)).toEqual(["adr", "adr/0001-a", "adr/0002-b"]);
  });
});

describe("rewrite", () => {
  const docs = repo({
    "docs/site.json": site([{ pages: ["a.md", "sub/README.md", "sub/b.md"] }]),
    "docs/a.md": [
      "# Page A",
      "",
      "Read [B](sub/b.md#setup), the [section](sub/README.md) and [our file](../deploy/x.yaml).",
      "See [the example](../examples/demo/) and [the web](https://example.com/a.md).",
      "",
      "```sh",
      "echo [not a link](sub/b.md)",
      "```",
    ].join("\n"),
    "docs/sub/README.md": "# Sub\n\n[Up](../a.md)\n",
    "docs/sub/b.md": "# B\n",
    "deploy/x.yaml": "x: 1\n",
    "examples/demo/index.ts": "",
  });
  const pages = listPages(
    docs,
    JSON.parse(site([{ pages: ["a.md", "sub/README.md", "sub/b.md"] }])),
  );
  const page = (file: string) => {
    const found = pages.find((p) => p.file === file);
    if (!found) throw new Error(`no page ${file}`);
    return found;
  };

  it("takes the title from the first line and links pages by their site address", () => {
    const result = rewrite(docs, page("a.md"), pages, defaults);
    expect(result.problems).toEqual([]);
    expect(result.title).toBe("Page A");
    expect(result.body).toContain("[B](/sub/b/#setup)");
    expect(result.body).toContain("[section](/sub/)");
    expect(result.body).not.toContain("# Page A");
  });

  it("links files that aren't pages to the repository, and leaves code and URLs alone", () => {
    const { body } = rewrite(docs, page("a.md"), pages, defaults);
    expect(body).toContain("(https://github.com/OpenKedai/openkedai/blob/main/deploy/x.yaml)");
    expect(body).toContain("(https://github.com/OpenKedai/openkedai/tree/main/examples/demo/)");
    expect(body).toContain("[the web](https://example.com/a.md)");
    expect(body).toContain("echo [not a link](sub/b.md)");
  });

  it("keeps the title and makes page links absolute in the Markdown copy", () => {
    const { markdown } = rewrite(docs, page("sub/README.md"), pages, defaults);
    expect(markdown).toBe("# Sub\n\n[Up](https://docs.openkedai.com/a/)\n");
  });
});

describe("checkDocs", () => {
  it("finds internal links, broken links, missing titles and unlisted pages", () => {
    const docs = repo({
      "docs/site.json": site([{ pages: ["a.md", "b.md", "missing.md", "none/*.md"] }]),
      "docs/a.md": "# A\n\n[notes](internal/plan.md) [gone](nowhere.md) ![pic](pic.png)\n",
      "docs/b.md": "No title here.\n",
      "docs/c.md": "# Not listed\n",
      "docs/internal/plan.md": "# Plan\n",
    });
    expect(checkDocs(docs)).toEqual([
      "site.json: nothing matches none/*.md",
      "a.md: links to internal notes (internal/plan.md)",
      "a.md: broken link (nowhere.md)",
      "a.md: images are JPEG, PNG, WebP or GIF files in docs/images/ (pic.png)",
      'b.md: must start with a "# Title" line',
      "site.json: missing.md doesn't exist",
      "c.md: not in docs/site.json (list it there, or keep it out of this repository)",
    ]);
  });

  it("refuses to publish internal notes, and needs every label in three languages", () => {
    const docs = repo({
      "docs/site.json": JSON.stringify({
        title: "T",
        summary: "S",
        sections: [{ label: { en: "Only English" }, pages: ["internal/plan.md"] }],
      }),
      "docs/internal/plan.md": "# Plan\n",
    });
    expect(checkDocs(docs)).toEqual([
      'site.json: "Only English" has no ms label',
      'site.json: "Only English" has no zh-Hans label',
      "site.json: internal/plan.md can't be published",
    ]);
  });
});

describe("describe", () => {
  it("uses the first paragraph as plain text, cut near 160 characters", () => {
    const long = `${"word ".repeat(40)}end.`;
    expect(describePage("- a list\n\nThe **hub** is [here](x.md) and `on`.\n")).toBe(
      "The hub is here and on.",
    );
    expect(describePage(long).length).toBeLessThanOrEqual(161);
    expect(describePage(long).endsWith("…")).toBe(true);
  });
});

/** The smallest PNG header that says its size. */
function png(width: number, height: number): Buffer {
  const data = Buffer.alloc(33);
  data.writeUInt32BE(0x89504e47, 0);
  data.writeUInt32BE(0x0d0a1a0a, 4);
  data.write("IHDR", 12, "latin1");
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}

/** A JPEG's start, an APP0 segment, then a baseline frame header that says its size. */
function jpeg(width: number, height: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof = Buffer.alloc(19);
  sof.writeUInt16BE(0xffc0, 0);
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof]);
}

describe("images in pages", () => {
  const files = {
    "docs/site.json": site([{ pages: ["a.md", "sub/b.md"] }]),
    "docs/a.md": "# A\n\n![The floor plan](images/en/floor.jpg)\n\n![Again](images/en/floor.jpg)\n",
    "docs/sub/b.md": '# B\n\n![The menu](../images/en/menu.png "Menu")\n',
    "docs/images/en/floor.jpg": jpeg(1194, 834),
    "docs/images/en/menu.png": png(1280, 800),
    "docs/images/en/unused.png": png(10, 10),
    "docs/internal/secret.png": png(10, 10),
  };

  it("are linked at /images/… on the site and with the site's address in the copies", () => {
    const docs = repo(files);
    const pages = listPages(docs, JSON.parse(site([{ pages: ["a.md", "sub/b.md"] }])));
    const [a, b] = pages.map((page) => rewrite(docs, page, pages, defaults));
    expect(a?.body).toContain("![The floor plan](/images/en/floor.jpg)");
    expect(a?.markdown).toContain(
      "![The floor plan](https://docs.openkedai.com/images/en/floor.jpg)",
    );
    expect(a?.images).toEqual(["images/en/floor.jpg"]);
    expect(b?.body).toContain('![The menu](/images/en/menu.png "Menu")');
    expect(b?.problems).toEqual([]);
    expect(checkDocs(docs)).toEqual([]);
  });

  it("must exist, live in docs/images/, be a picture format and stay small", () => {
    const docs = repo({
      "docs/site.json": site([{ pages: ["a.md"] }]),
      "docs/a.md": [
        "# A",
        "![gone](images/en/gone.jpg)",
        "![elsewhere](pictures/x.png)",
        "![vector](images/en/logo.svg)",
        "![notes](internal/secret.png)",
        "![big](images/en/big.png)",
        "",
      ].join("\n"),
      "docs/pictures/x.png": png(1, 1),
      "docs/images/en/logo.svg": "<svg/>",
      "docs/internal/secret.png": png(1, 1),
      "docs/images/en/big.png": Buffer.concat([png(1, 1), Buffer.alloc(MAX_IMAGE_BYTES)]),
    });
    expect(checkDocs(docs)).toEqual([
      "a.md: missing image (images/en/gone.jpg)",
      "a.md: images are JPEG, PNG, WebP or GIF files in docs/images/ (pictures/x.png)",
      "a.md: images are JPEG, PNG, WebP or GIF files in docs/images/ (images/en/logo.svg)",
      "a.md: links to internal notes (internal/secret.png)",
      "images/en/big.png: 200 KB; keep images under 200 KB",
    ]);
  });

  it("are exported if a page shows them, and nothing else is", () => {
    const docs = repo(files);
    const out = join(mkdtempSync(join(tmpdir(), "docs-export-")), "out");
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, "docs-export.ts"), out, "--docs", docs],
      {
        stdio: "pipe",
      },
    );
    expect(existsSync(join(out, "public/images/en/floor.jpg"))).toBe(true);
    expect(existsSync(join(out, "public/images/en/menu.png"))).toBe(true);
    expect(existsSync(join(out, "public/images/en/unused.png"))).toBe(false);
    expect(existsSync(join(out, "public/internal"))).toBe(false);
    expect(JSON.parse(readFileSync(join(out, "images.json"), "utf8"))).toEqual({
      "/images/en/floor.jpg": { width: 1194, height: 834 },
      "/images/en/menu.png": { width: 1280, height: 800 },
    });
    expect(readFileSync(join(out, "content/a.md"), "utf8")).toContain("(/images/en/floor.jpg)");
    expect(readFileSync(join(out, "public/a.md"), "utf8")).toContain(
      "(https://docs.openkedai.com/images/en/floor.jpg)",
    );
  });

  it("stop the export when one is missing", () => {
    const docs = repo({ ...files, "docs/a.md": "# A\n\n![gone](images/en/gone.jpg)\n" });
    const out = join(mkdtempSync(join(tmpdir(), "docs-export-")), "out");
    expect(() =>
      execFileSync(
        process.execPath,
        [join(import.meta.dirname, "docs-export.ts"), out, "--docs", docs],
        {
          stdio: "pipe",
        },
      ),
    ).toThrow(/missing image/);
    expect(existsSync(out)).toBe(false);
  });
});

describe("imageSize", () => {
  it("reads PNG, JPEG, GIF and WebP headers", () => {
    expect(imageSize(png(780, 1688))).toEqual({ width: 780, height: 1688 });
    expect(imageSize(jpeg(1280, 800))).toEqual({ width: 1280, height: 800 });
    const gif = Buffer.from("GIF89a\x10\x00\x20\x00", "latin1");
    expect(imageSize(gif)).toEqual({ width: 16, height: 32 });
    const webp = Buffer.alloc(30);
    webp.write("RIFF", 0, "latin1");
    webp.write("WEBPVP8X", 8, "latin1");
    webp.writeUIntLE(99, 24, 3);
    webp.writeUIntLE(49, 27, 3);
    expect(imageSize(webp)).toEqual({ width: 100, height: 50 });
    expect(imageSize(Buffer.from("not an image"))).toBeUndefined();
  });

  it("reads the real screenshots in the docs", () => {
    const docs = join(import.meta.dirname, "..", "docs");
    const image = join(docs, "images/en/office-reports.jpg");
    expect(imageSize(readFileSync(image))).toEqual({ width: 1280, height: 800 });
  });
});
