/**
 * Puts together what the server needs at run time, and nothing else, in one folder:
 *
 *   <out>/apps/server/dist/main.js   the bundled server (esbuild), with its source map
 *   <out>/apps/server/package.json   `type: module` and the version
 *   <out>/apps/web/dist/             the built back office
 *   <out>/node_modules/better-sqlite3/  its JavaScript and this machine's prebuilt binary only
 *   <out>/THIRD_PARTY_LICENSES.txt   notices of the npm packages bundled into the server
 *   <out>/apps/web/dist/THIRD_PARTY_LICENSES.txt  the same for the back office (also served)
 *
 * Run `pnpm build` first (the server's version is built into the bundle from
 * apps/server/package.json). The Docker image (deploy/Dockerfile) and the release tarballs are
 * this folder; start it with `node apps/server/dist/main.js` from inside it.
 *
 *   node scripts/package-server.ts <out>
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { licenceNotices, packageDirs } from "./licenses.ts";

const root = join(import.meta.dirname, "..");
const [out] = process.argv.slice(2);
if (!out) {
  console.error("usage: node scripts/package-server.ts <out>");
  process.exit(2);
}

const serverDist = join(root, "apps/server/dist/main.js");
const webDist = join(root, "apps/web/dist/index.html");
for (const built of [serverDist, webDist]) {
  if (!existsSync(built)) {
    console.error(`${built} is missing: run pnpm build first`);
    process.exit(1);
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "apps/server"), { recursive: true });
cpSync(join(root, "apps/server/dist"), join(out, "apps/server/dist"), { recursive: true });
cpSync(join(root, "apps/web/dist"), join(out, "apps/web/dist"), { recursive: true });

const server = JSON.parse(readFileSync(join(root, "apps/server/package.json"), "utf8"));
writeFileSync(
  join(out, "apps/server/package.json"),
  `${JSON.stringify(
    {
      name: server.name,
      version: server.version,
      private: true,
      license: server.license,
      type: "module",
    },
    null,
    2,
  )}\n`,
);

// better-sqlite3 ships a prebuilt binary for each platform; keep this machine's only.
const sqlite = join(root, "node_modules/better-sqlite3");
const target = join(out, "node_modules/better-sqlite3");
const musl = process.report?.getReport
  ? !(process.report.getReport() as { header?: { glibcVersionRuntime?: string } }).header
      ?.glibcVersionRuntime
  : false;
const platform = `${process.platform === "linux" && musl ? "linuxmusl" : process.platform}-${process.arch}`;
const binary = join(sqlite, "prebuilds", `${platform}.node`);
if (!existsSync(binary)) {
  console.error(`better-sqlite3 has no prebuilt binary for ${platform}`);
  process.exit(1);
}
mkdirSync(join(target, "prebuilds"), { recursive: true });
for (const file of ["package.json", "LICENSE", "lib"]) {
  cpSync(join(sqlite, file), join(target, file), { recursive: true });
}
cpSync(binary, join(target, "prebuilds", `${platform}.node`));

// Licence notices for what the bundlers put in (ADR 0023), from esbuild's metafile and the
// module list the back office's build writes.
const meta = JSON.parse(readFileSync(join(root, "apps/server/dist/meta.json"), "utf8"));
const serverFiles = Object.keys(meta.inputs as Record<string, unknown>).map((input) =>
  resolve(root, "apps/server", input),
);
writeFileSync(
  join(out, "THIRD_PARTY_LICENSES.txt"),
  licenceNotices(
    [...packageDirs(serverFiles), sqlite],
    "Third-party software in the OpenKedai server (apps/server/dist/main.js and node_modules)",
  ),
);
rmSync(join(out, "apps/server/dist/meta.json"));
const webList = join(root, "apps/web/dist/bundled-modules.json");
const webFiles: string[] = existsSync(webList) ? JSON.parse(readFileSync(webList, "utf8")) : [];
writeFileSync(
  join(out, "apps/web/dist/THIRD_PARTY_LICENSES.txt"),
  licenceNotices(packageDirs(webFiles), "Third-party software in the OpenKedai back office"),
);
rmSync(join(out, "apps/web/dist/bundled-modules.json"), { force: true });

console.log(`Server packaged in ${out} (${platform}, version ${server.version})`);
