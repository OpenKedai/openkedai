/**
 * Release compatibility test (ADR 0036): adjacent releases
 * must work together in both directions. It checks out the previous release into a temporary
 * git worktree, installs it, builds both hubs and runs one short scenario each way:
 *
 *   1. the previous release's devices with this commit's hub;
 *   2. this commit's devices with the previous release's hub.
 *
 * Each side runs its own checkout's TypeScript: the devices are scripts/compat/device.ts
 * (apps/pos/src/pos, the api-client and the sync engine of that checkout), driven over a small
 * JSON-lines contract; the hub is that checkout's built server.
 *
 *   pnpm compat                              # the newest v* tag before this commit, if at or
 *                                            # above the floor (scripts/compat/tags.ts)
 *   pnpm compat --against v0.1.0-alpha.2     # a given release (the floor still applies)
 *   pnpm compat --against v0.0.9 --floor v0.0.9   # one below the floor, anyway
 *   pnpm compat --against origin/main        # any git ref, to try the test out
 *   pnpm compat --keep                       # keep the worktree, data and logs
 *
 * When this hub no longer serves the previous release's API version (a deliberate break, ADR
 * 0038), the scenario can't pass: each direction checks the refusal instead (`compat/break.ts`)
 * and the result reads "PASS (expected break)".
 *
 * Exits 0 when both directions pass or there is nothing to test against, 1 when one fails.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { expectedBreak, hubRange, runBreakCheck } from "./compat/break";
import { type Outcome, runScenario } from "./compat/scenario";
import { type Choice, COMPAT_FLOOR, checkAgainst, newestTag, pickPrevious } from "./compat/tags";

const root = join(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    against: { type: "string" },
    floor: { type: "string", default: COMPAT_FLOOR },
    keep: { type: "boolean", default: false },
  },
});
const floor = values.floor ?? COMPAT_FLOOR;

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    .trim()
    .split("\n")
    .filter(Boolean);
const started = performance.now();
const log = (message: string) =>
  console.log(`[${((performance.now() - started) / 1000).toFixed(1).padStart(6)}s] ${message}`);

// Which release.
let choice: Choice;
if (values.against) {
  choice = checkAgainst(values.against, floor);
} else {
  const tags = git("tag", "--list", "v*", "--merged", "HEAD");
  // This commit's own tag, on a release build: only releases before it count.
  const current = newestTag(git("tag", "--list", "v*", "--points-at", "HEAD"));
  choice = pickPrevious({ tags, floor, ...(current && { current }) });
}
if ("skip" in choice) {
  console.log(`Release compatibility test ${choice.skip}. Nothing to check; passing.`);
  process.exit(0);
}
const previousRef = choice.tag;
const head = git("rev-parse", "--short", "HEAD")[0];
const previousSha = git("rev-parse", "--verify", `${previousRef}^{commit}`)[0] ?? previousRef;

const work = mkdtempSync(join(tmpdir(), "openkedai-compat-"));
const previous = join(work, "previous");
log(`this commit ${head} against ${previousRef} (${previousSha.slice(0, 7)}); files in ${work}`);

/** Runs a command in a checkout, its output to a log; throws with the log's tail on failure. */
function run(cwd: string, logName: string, command: string, args: string[]) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 << 20 });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  writeFileSync(join(work, logName), output);
  if (result.status !== 0) {
    const tail = output.trim().split("\n").slice(-20).join("\n");
    throw new Error(`${command} ${args.join(" ")} failed in ${cwd}:\n${tail}`);
  }
}

let outcomes: { name: string; outcome: Outcome }[] = [];
let broke: { from: number; to: number } | undefined;
try {
  log(`checking out ${previousRef}`);
  git("worktree", "add", "--detach", previous, previousSha);

  // Releases from before the contract existed get this one's driver (the bootstrap, ADR 0036):
  // it only uses scripts/sim/device.ts and packages they already had.
  const driver = join(previous, "scripts/compat/device.ts");
  if (!existsSync(driver)) {
    mkdirSync(dirname(driver), { recursive: true });
    cpSync(join(root, "scripts/compat/device.ts"), driver);
    log(`${previousRef} has no scripts/compat/device.ts: using this commit's (contract 1)`);
  }

  log(`installing ${previousRef}'s dependencies`);
  run(previous, "install.log", "pnpm", ["install", "--frozen-lockfile", "--prefer-offline"]);
  log("building both hubs");
  run(previous, "build-previous.log", "pnpm", ["--filter", "@openkedai/server", "build"]);
  run(root, "build-current.log", "pnpm", ["--filter", "@openkedai/server", "build"]);

  const directions = [
    { name: `${previousRef} devices → this hub`, hubRoot: root, devicesRoot: previous },
    { name: `this checkout's devices → ${previousRef} hub`, hubRoot: previous, devicesRoot: root },
  ];
  log("reading both hubs' API versions");
  const previousRange = await hubRange(previous, join(work, "range-previous"));
  const currentRange = await hubRange(root, join(work, "range-current"));
  if (expectedBreak(previousRange, currentRange) === "break") {
    broke = { from: previousRange.apiVersion, to: currentRange.apiVersion };
    log(`API ${broke.from} → ${broke.to}: an expected break, checking the refusal both ways`);
  }
  outcomes = [];
  for (const [index, direction] of directions.entries()) {
    log(direction.name);
    const common = {
      hubRoot: direction.hubRoot,
      devicesRoot: direction.devicesRoot,
      selfRoot: root,
      dir: join(work, `direction-${index + 1}`),
      log,
    };
    const outcome = broke
      ? await runBreakCheck({
          ...common,
          // Older devices against this hub: update the app. This release's against the older
          // hub: update the hub.
          devicesVersion: index === 0 ? previousRange.apiVersion : currentRange.apiVersion,
          expect: index === 0 ? "app" : "hub",
          ...broke,
        })
      : await runScenario(common);
    outcomes.push({ name: direction.name, outcome });
  }
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  outcomes.push({
    name: "setting up",
    outcome: { pass: false, seconds: 0, problems: ["see above"] },
  });
} finally {
  if (!values.keep && existsSync(previous)) {
    try {
      git("worktree", "remove", "--force", previous);
    } catch {
      rmSync(previous, { recursive: true, force: true });
      git("worktree", "prune");
    }
  }
}

const passed = outcomes.length > 0 && outcomes.every(({ outcome }) => outcome.pass);
console.log(`\nRelease compatibility: ${head} with ${previousRef}`);
if (passed && broke) console.log(`  PASS (expected break, API ${broke.from} → ${broke.to})`);
for (const { name, outcome } of outcomes) {
  console.log(`  ${outcome.pass ? "PASS" : "FAIL"}  ${name}  (${outcome.seconds.toFixed(1)} s)`);
  if (outcome.summary) console.log(`        ${outcome.summary}`);
  if (outcome.failure) {
    console.log(`        at "${outcome.failure.step}": ${outcome.failure.error}`);
    for (const line of outcome.failure.diagnosis) console.log(`        ${line}`);
  }
  for (const problem of outcome.problems) console.log(`        ${problem}`);
}
if (passed && !values.keep) rmSync(work, { recursive: true, force: true });
else console.log(`\nData and logs: ${work}`);
process.exit(passed ? 0 : 1);
