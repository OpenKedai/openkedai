/**
 * Exports the public docs for the docs site (docs.openkedai.com, the OpenKedai/docs repo, built
 * with Starlight; ADR 0024). The site's build clones this repo and runs:
 *
 *   node scripts/docs-export.ts <out> [--site https://docs.openkedai.com] [--ref main]
 *
 * and gets:
 *
 *   <out>/content/<slug>.md       each page with Starlight frontmatter (title, description,
 *                                 editUrl); a folder's README becomes <slug>/index.md
 *   <out>/public/<slug>.md        the page as Markdown with absolute links, served next to it
 *                                 (/self-hosting/docker/ → /self-hosting/docker.md)
 *   <out>/public/llms.txt         the index of pages for LLMs (llmstxt.org)
 *   <out>/public/llms-full.txt    every page, one after another
 *   <out>/public/images/…         the images the pages show (docs/images/…), and only those:
 *                                 the site's pages and the Markdown copies link them at
 *                                 /images/… (the copies with the site's address in front)
 *   <out>/images.json             each of those images' width and height in pixels, by its
 *                                 address (`/images/en/hub.jpg`), so the site can size them
 *   <out>/site.json               title, summary, and sections in sidebar order, with their
 *                                 labels in en, ms and zh-Hans and each page's slug and title
 *
 * It refuses to export while `checkDocs` finds a problem (a missing image among them). Node
 * built-ins only.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkDocs, defaults, imageSize, listPages, loadManifest, rewrite } from "./docs-site.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    site: { type: "string" },
    ref: { type: "string" },
    repo: { type: "string" },
    // Another docs folder, for the tests.
    docs: { type: "string" },
  },
});
const [out] = positionals;
if (!out) {
  console.error("usage: node scripts/docs-export.ts <out> [--site <url>] [--ref <branch>]");
  process.exit(2);
}

const docsDir = resolve(values.docs ?? join(import.meta.dirname, "..", "docs"));
const options = {
  repoUrl: values.repo ?? defaults.repoUrl,
  ref: values.ref ?? defaults.ref,
  siteUrl: (values.site ?? defaults.siteUrl).replace(/\/$/, ""),
};

const problems = checkDocs(docsDir, options);
if (problems.length > 0) {
  console.error(`The docs can't be published yet:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  process.exit(1);
}

const manifest = loadManifest(docsDir);
const pages = listPages(docsDir, manifest);
const target = resolve(out);
rmSync(target, { recursive: true, force: true });

function write(path: string, text: string) {
  mkdirSync(dirname(join(target, path)), { recursive: true });
  writeFileSync(join(target, path), text);
}

const images = new Set<string>();
const exported = pages.map((page) => {
  const { title, description, body, markdown, ...rest } = rewrite(docsDir, page, pages, options);
  for (const image of rest.images) images.add(image);
  const isIndex = page.file.endsWith("README.md");
  const editUrl = `${options.repoUrl}/edit/${options.ref}/docs/${page.file}`;
  const frontmatter = [
    "---",
    `title: ${JSON.stringify(title)}`,
    ...(description ? [`description: ${JSON.stringify(description)}`] : []),
    `editUrl: ${JSON.stringify(editUrl)}`,
    "---",
    "",
  ].join("\n");
  write(`content/${page.slug}${isIndex ? "/index" : ""}.md`, `${frontmatter}\n${body}`);
  write(`public/${page.slug}.md`, markdown);
  return { ...page, title, description, markdown };
});

const sections = manifest.sections.map((section, index) => ({
  label: section.label,
  collapsed: section.collapsed ?? false,
  pages: exported
    .filter((page) => page.section === index)
    .map(({ slug, title, description }) => ({ slug, title, description })),
}));
write(
  "site.json",
  `${JSON.stringify({ title: manifest.title, summary: manifest.summary, sections }, null, 2)}\n`,
);

const index = [
  `# ${manifest.title}`,
  "",
  `> ${manifest.summary}`,
  "",
  `Every page is Markdown at its address plus \`.md\`. All of them in one file: ${options.siteUrl}/llms-full.txt`,
  ...sections.flatMap((section) => [
    "",
    `## ${section.label.en}`,
    "",
    ...section.pages.map(
      (page) =>
        `- [${page.title}](${options.siteUrl}/${page.slug}.md)${page.description ? `: ${page.description}` : ""}`,
    ),
  ]),
  "",
].join("\n");
write("public/llms.txt", index);
write("public/llms-full.txt", exported.map((page) => page.markdown.trimEnd()).join("\n\n---\n\n"));

// Only the images a published page shows: nothing else under docs/ leaves the repository.
const sizes: Record<string, { width: number; height: number }> = {};
for (const image of [...images].sort()) {
  const from = join(docsDir, image);
  const size = imageSize(readFileSync(from));
  if (!size) {
    console.error(`Can't read the size of docs/${image}`);
    process.exit(1);
  }
  mkdirSync(dirname(join(target, "public", image)), { recursive: true });
  copyFileSync(from, join(target, "public", image));
  sizes[`/${image}`] = size;
}
write("images.json", `${JSON.stringify(sizes, null, 2)}\n`);

console.log(`Exported ${exported.length} pages and ${images.size} images to ${target}`);
