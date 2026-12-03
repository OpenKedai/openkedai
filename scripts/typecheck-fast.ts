/**
 * A quicker type check for while you work: runs every workspace package's own
 * `typecheck` script with tsrs (an experimental Rust port of TypeScript 7)
 * instead of tsc, all at once. `pnpm typecheck` (tsc) stays the check that
 * counts, in `pnpm check` and CI.
 *
 *   pnpm typecheck:fast
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "..");
const groups = ["apps", "packages", "examples/plugins"];

const projects = [
  ...groups.flatMap((group) =>
    readdirSync(join(root, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(root, group, entry.name)),
  ),
  join(root, "scripts"),
].filter((dir) => existsSync(join(dir, "package.json")));

function typecheckScript(dir: string): string | undefined {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  return manifest.scripts?.typecheck;
}

const tsrs = join(root, "node_modules", ".bin", "tsrs");

function run(dir: string, script: string): Promise<{ dir: string; ok: boolean; output: string }> {
  // The same commands as `pnpm typecheck`, with tsrs in place of tsc.
  const command = script.replaceAll(/\btsc\b/g, tsrs);
  return new Promise((resolve) => {
    const child = spawn(command, { cwd: dir, shell: true });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => resolve({ dir, ok: code === 0, output }));
  });
}

const started = performance.now();
const results = await Promise.all(
  projects.flatMap((dir) => {
    const script = typecheckScript(dir);
    return script ? [run(dir, script)] : [];
  }),
);
const failed = results.filter((result) => !result.ok);
for (const result of failed) {
  console.log(`\n${relative(root, result.dir)}\n${result.output.trimEnd()}`);
}
const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(
  `\ntsrs: ${results.length - failed.length} of ${results.length} packages pass (${seconds} s)`,
);
process.exitCode = failed.length > 0 ? 1 : 0;
