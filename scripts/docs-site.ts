/**
 * The public docs, as docs.openkedai.com publishes them (ADR 0024). `docs/site.json` lists the
 * pages in sidebar order; only those are published, and never the maintainers' notes in
 * `docs/internal/` (only a maintainer's checkout has them; they are refused even if listed).
 * Pages stay plain Markdown that reads well on GitHub: the first line is the `# Title`, and links
 * between pages are relative `.md` links. This module turns them into the site's pages.
 *
 * Node built-ins only: the docs site's build runs it from a bare clone, without installing.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";

export type Labels = Record<string, string> & { en: string };

export interface Manifest {
  title: string;
  summary: string;
  sections: { label: Labels; collapsed?: boolean; pages: string[] }[];
}

export interface Page {
  /** Path under docs/, with forward slashes: `self-hosting/docker.md`. */
  file: string;
  /** The page's address on the site, without slashes: `self-hosting/docker`. */
  slug: string;
  section: number;
}

export interface Options {
  /** For links to files that aren't published pages, and edit links. */
  repoUrl: string;
  ref: string;
  /** For absolute links in the Markdown copies and llms.txt. */
  siteUrl: string;
}

export const defaults: Options = {
  repoUrl: "https://github.com/OpenKedai/openkedai",
  ref: "main",
  siteUrl: "https://docs.openkedai.com",
};

export function loadManifest(docsDir: string): Manifest {
  return JSON.parse(readFileSync(join(docsDir, "site.json"), "utf8"));
}

/** `self-hosting/README.md` is its folder's page; anything else drops `.md`. */
export function slugFor(file: string): string {
  return file.replace(/(^|\/)README\.md$/, "").replace(/\.md$/, "");
}

function expand(docsDir: string, pattern: string): string[] {
  if (!pattern.includes("*")) return [pattern];
  const dir = posix.dirname(pattern);
  const name = new RegExp(
    `^${posix.basename(pattern).replace(/\./g, "\\.").replace(/\*/g, ".*")}$`,
  );
  const full = join(docsDir, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full)
    .filter((entry) => name.test(entry))
    .sort()
    .map((entry) => (dir === "." ? entry : `${dir}/${entry}`));
}

export function listPages(docsDir: string, manifest: Manifest): Page[] {
  const pages: Page[] = [];
  manifest.sections.forEach((section, index) => {
    for (const pattern of section.pages) {
      for (const file of expand(docsDir, pattern)) {
        if (!pages.some((page) => page.file === file)) {
          pages.push({ file, slug: slugFor(file), section: index });
        }
      }
    }
  });
  return pages;
}

/** Every Markdown file under docs/, except the internal ones. */
function publicFiles(docsDir: string, dir = ""): string[] {
  return readdirSync(join(docsDir, dir)).flatMap((entry) => {
    const file = dir ? `${dir}/${entry}` : entry;
    if (file === "internal") return [];
    if (statSync(join(docsDir, file)).isDirectory()) return publicFiles(docsDir, file);
    return file.endsWith(".md") ? [file] : [];
  });
}

const link = /(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g;

/** Applies `fn` to the text outside fenced code blocks. */
function outsideCode(markdown: string, fn: (text: string) => string): string {
  return markdown
    .split(/(^```[\s\S]*?^```$)/m)
    .map((part, i) => (i % 2 === 1 ? part : fn(part)))
    .join("");
}

interface Rewritten {
  title: string;
  description: string;
  /** For the site: links to pages are site paths (`/self-hosting/docker/`). */
  body: string;
  /** For copies and LLMs: the `# Title` kept, links to pages absolute. */
  markdown: string;
  /** The images the page shows, as paths under docs/ (`images/en/hub.jpg`). */
  images: string[];
  problems: string[];
}

/** Where images live (under docs/), and the kinds a page may show. No SVG: it can hold scripts. */
export const IMAGES_DIR = "images/";
const IMAGE_TYPES = /\.(jpe?g|png|webp|gif)$/i;
/** Images over this size are refused, to keep the repository small. */
export const MAX_IMAGE_BYTES = 200 * 1024;

export function rewrite(docsDir: string, page: Page, pages: Page[], options: Options): Rewritten {
  const source = readFileSync(join(docsDir, page.file), "utf8");
  const problems: string[] = [];
  let found = problems;
  const heading = /^# (.+)\n+/.exec(source);
  if (!heading) problems.push(`${page.file}: must start with a "# Title" line`);
  const title = heading?.[1]?.trim() ?? page.slug;
  const rest = heading ? source.slice(heading[0].length) : source;
  const repoRoot = dirname(docsDir);
  const images: string[] = [];

  const links = (text: string, absolute: boolean) =>
    outsideCode(text, (part) =>
      part.replace(link, (whole, bang: string, label: string, url: string, tail: string) => {
        if (/^([a-z]+:|#)/i.test(url)) return whole;
        const [path = "", hash] = url.split("#");
        const target = posix.normalize(posix.join("docs", posix.dirname(page.file), path));
        const anchor = hash ? `#${hash}` : "";
        const to = (href: string) => `${bang}[${label}](${href}${tail})`;
        if (target.startsWith("docs/internal/") || target === "docs/internal") {
          found.push(`${page.file}: links to internal notes (${url})`);
          return whole;
        }
        if (bang) {
          const image = target.slice("docs/".length);
          if (!target.startsWith(`docs/${IMAGES_DIR}`) || !IMAGE_TYPES.test(target)) {
            found.push(
              `${page.file}: images are JPEG, PNG, WebP or GIF files in docs/${IMAGES_DIR} (${url})`,
            );
            return whole;
          }
          if (!existsSync(join(repoRoot, target))) {
            found.push(`${page.file}: missing image (${url})`);
            return whole;
          }
          if (!images.includes(image)) images.push(image);
          return to(`${absolute ? options.siteUrl : ""}/${image}`);
        }
        const linked = pages.find((p) => `docs/${p.file}` === target);
        if (linked) {
          const path = linked.slug ? `/${linked.slug}/` : "/";
          return to(`${absolute ? options.siteUrl : ""}${path}${anchor}`);
        }
        const full = join(repoRoot, target);
        if (target.startsWith("..") || !existsSync(full)) {
          found.push(`${page.file}: broken link (${url})`);
          return whole;
        }
        if (target.startsWith("docs/") && target.endsWith(".md")) {
          found.push(`${page.file}: links to ${target}, which docs/site.json doesn't publish`);
        }
        const kind = statSync(full).isDirectory() ? "tree" : "blob";
        return to(`${options.repoUrl}/${kind}/${options.ref}/${target}${anchor}`);
      }),
    );

  const body = links(rest, false);
  found = []; // the second pass finds the same problems
  return {
    title,
    description: describe(rest),
    body,
    markdown: `# ${title}\n\n${links(rest, true)}`,
    images,
    problems,
  };
}

/** The first paragraph as plain text, cut to about 160 characters, for search results. */
export function describe(markdown: string): string {
  const paragraph =
    markdown
      .split(/\n\s*\n/)
      .map((block) => block.trim())
      .find((block) => block && !/^([#>|`<-]|\d+\.|\*\s|!?\[!)/.test(block)) ?? "";
  const text = paragraph
    .replace(link, (_whole, _bang, label: string) => label)
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= 160) return text;
  const cut = text.slice(0, 160);
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

/** Everything wrong with the published docs; empty when the site can be built. */
export function checkDocs(docsDir: string, options: Options = defaults): string[] {
  const manifest = loadManifest(docsDir);
  const pages = listPages(docsDir, manifest);
  const problems: string[] = [];
  for (const section of manifest.sections) {
    for (const pattern of section.pages) {
      if (expand(docsDir, pattern).length === 0)
        problems.push(`site.json: nothing matches ${pattern}`);
    }
    for (const locale of ["en", "ms", "zh-Hans"]) {
      if (!section.label[locale])
        problems.push(`site.json: "${section.label.en}" has no ${locale} label`);
    }
  }
  for (const page of pages) {
    if (page.file.startsWith("internal/") || page.file.includes("..")) {
      problems.push(`site.json: ${page.file} can't be published`);
    } else if (!existsSync(join(docsDir, page.file))) {
      problems.push(`site.json: ${page.file} doesn't exist`);
    } else if (page.slug === "") {
      problems.push("site.json: docs/README.md would replace the site's home page");
    } else {
      problems.push(...rewrite(docsDir, page, pages, options).problems);
    }
  }
  const shown = new Set(
    pages.flatMap((page) =>
      existsSync(join(docsDir, page.file)) ? rewrite(docsDir, page, pages, options).images : [],
    ),
  );
  for (const image of shown) {
    const bytes = statSync(join(docsDir, image)).size;
    if (bytes > MAX_IMAGE_BYTES) {
      problems.push(
        `${image}: ${Math.round(bytes / 1024)} KB; keep images under ${MAX_IMAGE_BYTES / 1024} KB`,
      );
    }
  }
  for (const file of publicFiles(docsDir)) {
    if (!pages.some((page) => page.file === file)) {
      problems.push(
        `${file}: not in docs/site.json (list it there, or keep it out of this repository)`,
      );
    }
  }
  return problems;
}

/** An image's size in pixels, read from its header (PNG, JPEG, GIF or WebP); undefined if unknown. */
export function imageSize(data: Buffer): { width: number; height: number } | undefined {
  if (data.length >= 24 && data.readUInt32BE(0) === 0x89504e47) {
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  if (data.length >= 10 && data.toString("latin1", 0, 3) === "GIF") {
    return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  }
  if (data.length >= 30 && data.toString("latin1", 0, 4) === "RIFF") {
    const kind = data.toString("latin1", 12, 16);
    if (kind === "VP8X")
      return { width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) };
    if (kind === "VP8 ")
      return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") {
      const bits = data.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
  }
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8) {
    // JPEG: walk the segments to the frame header (SOF0–SOF15, but not DHT, JPG or DAC).
    let at = 2;
    while (at + 9 < data.length) {
      if (data[at] !== 0xff) return undefined;
      const marker = data[at + 1] ?? 0;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
      }
      at += 2 + data.readUInt16BE(at + 2);
    }
  }
  return undefined;
}
