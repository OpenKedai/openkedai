/**
 * Licence notices for npm packages bundled into the server and the back office. Bundling drops
 * the packages' own LICENSE files, and most of their licences (MIT, ISC, BSD…) require the notice
 * to travel with every copy, so the builds write them to THIRD_PARTY_LICENSES.txt.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

/** The package folders (`…/node_modules/<name>` or `…/node_modules/@scope/<name>`) the files belong to. */
export function packageDirs(files: Iterable<string>): string[] {
  const dirs = new Set<string>();
  for (const file of files) {
    const path = file.split(sep).join("/");
    const at = path.lastIndexOf("/node_modules/");
    if (at < 0) continue;
    const rest = path.slice(at + "/node_modules/".length).split("/");
    const name = rest[0]?.startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0];
    if (name) dirs.add(`${path.slice(0, at)}/node_modules/${name}`);
  }
  return [...dirs].sort();
}

function licenceFile(dir: string): string | undefined {
  const file = readdirSync(dir).find((name) => /^(licen[cs]e|copying|notice)(\.|$|-)/i.test(name));
  return file ? readFileSync(join(dir, file), "utf8").trim() : undefined;
}

/** One text with each package's name, version, licence and licence text, sorted by name. */
export function licenceNotices(dirs: Iterable<string>, title: string): string {
  const entries = [...dirs]
    .filter((dir) => existsSync(join(dir, "package.json")))
    .map((dir) => {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      const licence =
        typeof manifest.license === "string"
          ? manifest.license
          : (manifest.license?.type ?? "see text");
      const text =
        licenceFile(dir) ?? `(No licence file in the package; its package.json says ${licence}.)`;
      return { name: `${manifest.name}@${manifest.version}`, licence, text };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const unique = entries.filter(
    (entry, i) => entries.findIndex((e) => e.name === entry.name) === i,
  );
  return [
    title,
    "",
    `${unique.length} packages. OpenKedai itself is licensed under the AGPL-3.0; see its LICENSE.`,
    ...unique.flatMap((entry) => [
      "",
      "-".repeat(78),
      `${entry.name} (${entry.licence})`,
      "",
      entry.text,
    ]),
    "",
  ].join("\n");
}
