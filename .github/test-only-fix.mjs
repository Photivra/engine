// SPDX-License-Identifier: Apache-2.0
// A test-only fix after a failed run reruns only what it fixed (Photivra/engine#955).
//
// When a pull request's CI run A failed in its tests, and the next commit B changes only test files, B's run need not repeat
// the work A already passed on the same engine code. B qualifies only when all of these hold (anything else, or any doubt,
// an API or git error included, runs the full CI as before):
// - A is this pull request's latest earlier run of ci.yml, completed (not cancelled, not in progress) with `failure`;
// - A tested the same base commit as B (the `Merge <head> into <base>` line of A's checkout), and A ran the test suite
//   (its change was not docs-only);
// - B's head differs from A's head only in files modified under test/ (no file added, deleted or renamed, and not
//   test/shard-weights.json or the shard sequencer, which decide the coverage shards): `npm run build` and `pack:check` read
//   nothing there, so the engine code, its build and its package are those A tested;
// - every failed job of A is a test part, a coverage shard, the macOS hash locks or a `verify` check that failed only
//   because of them, each failed at its test step and nowhere else;
// - every test file that failed in a test part of A is among B's targets: the test files B changes and the test files that
//   import or name a non-test file B changes under test/ (a helper or a fixture), found from the files' text;
// - every coverage part of A that passed is still kept (`coverage-part-<k>`, one day).
// Then B's run (ci.yml):
// - runs the targets, once and without retry, in the test parts of every Node.js line;
// - runs in full, under coverage, each coverage shard that holds a target or failed in A, and takes A's blob report for the
//   others, so `verify (lts/*)` merges ten parts and enforces the thresholds on the whole suite: a test change that lowers
//   coverage fails;
// - runs the macOS hash locks in full when they failed in A or a target is a hash-lock file, and otherwise passes on A's run;
// - runs every other gate (static, documentation, package, licence scan) in full.
// The record (`test-only-fix-record`, written by `plan`) names A, its run, both heads, the base, the changed files and the
// targets. A test that passes only on a second try still counts as a failure: nothing is retried.
//
//   node .github/test-only-fix.mjs plan            (change scope job; GITHUB_TOKEN) prints targeted=true|false and, when
//                                                  true, base_run, files, hash_locks and failed_shards
//   node .github/test-only-fix.mjs shard <k> <n>   (a coverage shard, after the install; TARGET_FILES, FAILED_SHARDS) prints
//                                                  run=true|false: whether shard k of n must run here
import console from "node:console";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { docsOnlyReason, withoutComments } from "./ci-scope.mjs";

const SHA = /^[0-9a-f]{40}$/;
const TEST_FILE = /\.test\.[cm]?[jt]s$/;
// Files under test/ that decide which coverage shard runs which file: B must keep them, so A's shards are B's shards.
const SHARD_INPUTS = new Set(["test/shard-weights.json", "test/helpers/weighted-shard-sequencer.ts"]);
export const HASH_LOCK_FILES = Object.freeze([
  "test/native-environment-bit-identity.test.ts", "test/stabilization-evaluation-identity.test.ts", "test/canonical-json-identity.test.ts",
  "test/jpeg-reference-byte-parity.test.ts", "test/poc-projection-reuse.test.ts", "test/display-view.test.ts", "test/display-view-pixel-memo.test.ts",
  "test/diffraction-psf-profile.test.ts", "test/figure-batch-hash-locks.test.mjs"
]);

/** Why the change from A's head to B's head is not test-only, or undefined. `changes` are `git diff --name-status` lines. */
export function changeReason(changes) {
  if (changes.length === 0) return "B's head has no change from A's head";
  for (const { status, path } of changes) {
    if (status !== "M") return `${path} is added, deleted or renamed (status ${status}): the coverage shards could differ`;
    if (!path.startsWith("test/")) return `${path} is not under test/`;
    if (SHARD_INPUTS.has(path)) return `${path} decides the coverage shards`;
  }
  return undefined;
}

/** Parses `git diff --name-status --no-renames` output. */
export function parseNameStatus(text) {
  return text.split("\n").filter(Boolean).map((line) => {
    const [status, ...rest] = line.split("\t");
    return { status, path: rest.join("\t") };
  });
}

/** Why run A cannot be the base of a targeted run for pull request `number` at head `head`, or undefined. */
export function baseRunReason(run, number, head) {
  if (!run) return "the pull request has no earlier run of ci.yml";
  if (run.event !== "pull_request") return `run ${run.id} is not a pull request run`;
  if (!Array.isArray(run.pull_requests) || !run.pull_requests.some((pull) => pull?.number === number)) return `run ${run.id} is not this pull request's`;
  if (run.status !== "completed") return `run ${run.id} has not completed`;
  if (run.conclusion !== "failure") return `run ${run.id} ended with ${run.conclusion}, not failure`;
  if (!SHA.test(String(run.head_sha)) || run.head_sha === head) return `run ${run.id} did not test an earlier head`;
  return undefined;
}

/** The latest earlier run of this pull request (by creation time) among `runs`, leaving out the current run. */
export function previousRun(runs, number, current) {
  return runs
    .filter((run) => String(run.id) !== String(current) && Array.isArray(run.pull_requests) && run.pull_requests.some((pull) => pull?.number === number))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
}

const failedSteps = (job) => (job.steps ?? []).filter((step) => step.conclusion === "failure").map((step) => step.name);
const only = (steps, allowed) => steps.length > 0 && steps.every((step) => allowed(step));

/**
 * Sorts A's jobs: `{ reason }` when a failure is not a test failure (or a job did not finish), else the failed test parts
 * (`{ id, line, part }`), the failed coverage shards (numbers) and whether the macOS hash locks failed.
 */
export function failedJobs(jobs) {
  const parts = [], shards = [];
  let hashLocks = false, failures = 0;
  for (const job of jobs) {
    if (job.status !== "completed") return { reason: `job ${job.name} has not completed` };
    if (job.conclusion === "success" || job.conclusion === "skipped") continue;
    if (job.conclusion !== "failure") return { reason: `job ${job.name} ended with ${job.conclusion}` };
    failures++;
    const steps = failedSteps(job);
    const test = /^test \((.+), ([1-4])\/4\)$/.exec(job.name);
    const shard = /^coverage shard \(([1-9]|10)\/10\)$/.exec(job.name);
    if (test && only(steps, (step) => step === "Test suite, this part")) parts.push({ id: job.id, line: test[1], part: Number(test[2]) });
    else if (shard && only(steps, (step) => step === "Tests with coverage, this quarter")) shards.push(Number(shard[1]));
    else if (job.name === "hash locks (macos-latest)" && only(steps, (step) => step === "Hash-lock tests" || step.startsWith("x64 hash locks"))) hashLocks = true;
    else if (/^verify \((?!lts\/\*\)).+\)$/.test(job.name) && only(steps, (step) => step === "Require every part of this line to have passed")) continue;
    else if (job.name === "verify (lts/*)" && only(steps, (step) => step === "Require the scope and every coverage shard to have passed" ||
      step === "Merge the ten parts (coverage gate, thresholds enforced)")) continue;
    else return { reason: `job ${job.name} failed outside its test step (${steps.join(", ") || "no failed step"})` };
  }
  if (failures === 0) return { reason: "the run has no failed job" };
  return { parts, shards: shards.sort((a, b) => a - b), hashLocks };
}

// The escape sequences of a coloured log (ESC [ … m), built from the character so the pattern holds no control character.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

/** The test files Vitest's default reporter marks `FAIL` in a job log. */
export function failingFiles(log) {
  const files = new Set();
  for (const line of log.replace(ANSI, "").split("\n")) {
    const match = /\bFAIL\s+(test\/\S+?\.test\.[cm]?[jt]s)(?:\s|$)/.exec(line);
    if (match) files.add(match[1]);
  }
  return [...files].sort();
}

/** The head and base of a pull request's test merge, from its checkout log (`HEAD is now at <sha> Merge <head> into <base>`). */
export function testMerge(log) {
  const match = /HEAD is now at [0-9a-f]+ Merge ([0-9a-f]{40}) into ([0-9a-f]{40})\s*$/m.exec(log.replace(ANSI, ""));
  return match ? { head: match[1], base: match[2] } : undefined;
}

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\n]+)\1/g;

/** The relative modules a file imports, resolved to repository paths (a `.js` import also names the `.ts` source). */
export function relativeImports(file, text) {
  const paths = [];
  for (const [, , specifier] of withoutComments(text).matchAll(SPECIFIER)) {
    if (!specifier.startsWith(".")) continue;
    const path = normalize(join(dirname(file), specifier)).split("\\").join("/");
    paths.push(path);
    if (/\.[cm]?js$/.test(path)) paths.push(path.replace(/\.([cm]?)js$/, ".$1ts"));
  }
  return paths;
}

/**
 * The test files to run for a change: the changed test files, and the test files that depend on a changed non-test file
 * under test/, through imports (followed to any depth) or by naming its file name in their code (a fixture they read).
 * `sources` maps every file under test/ to its text. `{ reason }` when a changed non-test file has no dependent test file.
 */
export function targetFiles(changed, sources) {
  const files = new Set(changed.filter((path) => TEST_FILE.test(path)));
  const importers = new Map();
  for (const [file, text] of sources)
    for (const path of relativeImports(file, text)) importers.set(path, [...(importers.get(path) ?? []), file]);
  for (const path of changed.filter((path) => !TEST_FILE.test(path))) {
    const seen = new Set([path]), queue = [path];
    const name = path.slice(path.lastIndexOf("/") + 1);
    for (const [file, text] of sources) if (file !== path && withoutComments(text).includes(name) && !seen.has(file)) { seen.add(file); queue.push(file); }
    let found = false;
    while (queue.length) {
      const next = queue.shift();
      if (TEST_FILE.test(next)) { files.add(next); found = true; continue; }
      for (const file of importers.get(next) ?? []) if (!seen.has(file)) { seen.add(file); queue.push(file); }
    }
    if (!found) return { reason: `no test file imports or names ${path}` };
  }
  return { files: [...files].sort() };
}

/** Why the targeted run cannot stand in for A's failures, or undefined: each failing file of a test part must be a target. */
export function failuresReason(failing, targets) {
  for (const { job, files } of failing) {
    if (files.length === 0) return `job ${job} names no failing test file`;
    const missed = files.filter((file) => !targets.includes(file));
    if (missed.length) return `${missed.join(", ")} failed in ${job} but B does not change it or what it reads`;
  }
  return undefined;
}

/** Why a coverage part of A that passed is not kept, or undefined. `artifacts` are run A's artifacts. */
export function coverageReason(artifacts, failedShards, count = 10) {
  for (let shard = 1; shard <= count; shard++) {
    if (failedShards.includes(shard)) continue;
    if (!artifacts.some((artifact) => artifact.name === `coverage-part-${shard}` && artifact.expired === false))
      return `run A's coverage part ${shard} is not kept`;
  }
  return undefined;
}

/** Whether coverage shard `shard` must run here: it failed in A, or the partition puts a target in it. */
export function shardRuns(shard, partitionFiles, targets, failedShards) {
  return failedShards.includes(shard) || partitionFiles.some((file) => targets.includes(file));
}

function output(key, value, env) {
  console.log(`${key}=${value}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
}

/** The GitHub REST API, as `api(path)` (JSON) and `api(path, true)` (text, for a job log). */
export function restApi(env, fetch = globalThis.fetch) {
  return async (path, raw = false) => {
    const response = await fetch(`${env.GITHUB_API_URL ?? "https://api.github.com"}${path}`, {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${env.GITHUB_TOKEN}`, "x-github-api-version": "2022-11-28" }
    });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return raw ? response.text() : response.json();
  };
}

/** Every text file under `root` that a test can import or read, by repository path. */
export function testSources(root = "test") {
  return new Map(readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:[cm]?[jt]s|json)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).split("\\").join("/"))
    .map((file) => [file, readFileSync(file, "utf8")]));
}

/**
 * The plan for this run: `{ record }` for a targeted run, or `{ reason }` for the full CI. `context` holds the environment
 * (`env`), the event payload (`event`), the API (`api`, see restApi), `git(...args)` and the test sources (`sources()`).
 */
export async function decide({ env, event, api, git, sources }) {
  const repository = env.GITHUB_REPOSITORY;
  if (env.GITHUB_EVENT_NAME !== "pull_request") return { reason: "not a pull request" };
  const pull = event.pull_request ?? {};
  if (String(pull.head?.repo?.id) !== String(env.GITHUB_REPOSITORY_ID)) return { reason: "the pull request comes from another repository" };
  const { number } = pull, head = pull.head.sha, base = git("rev-parse", "HEAD^1");
  const { workflow_runs: runs } = await api(`/repos/${repository}/actions/workflows/ci.yml/runs?event=pull_request&branch=${encodeURIComponent(pull.head.ref)}&per_page=50`);
  const previous = previousRun(runs, number, env.GITHUB_RUN_ID);
  const runReason = baseRunReason(previous, number, head);
  if (runReason) return { reason: runReason };
  const { jobs } = await api(`/repos/${repository}/actions/runs/${previous.id}/jobs?filter=latest&per_page=100`);
  const sorted = failedJobs(jobs);
  if (sorted.reason) return { reason: sorted.reason };
  const scope = jobs.find((job) => job.name === "change scope");
  const merge = scope && testMerge(await api(`/repos/${repository}/actions/jobs/${scope.id}/logs`, true));
  if (!merge || merge.head !== previous.head_sha) return { reason: `run ${previous.id}'s test merge was not found` };
  if (merge.base !== base) return { reason: `run ${previous.id} tested base ${merge.base}, this run tests ${base}` };
  git("fetch", "--no-tags", "--depth=1", "origin", merge.head);
  const changes = parseNameStatus(git("diff", "--name-status", "--no-renames", merge.head, head));
  const reason = changeReason(changes);
  if (reason) return { reason };
  if (docsOnlyReason(git("diff", "--name-only", "--no-renames", base, merge.head).split("\n").filter(Boolean), []) === undefined)
    return { reason: `run ${previous.id} was docs-only and ran no tests` };
  const changed = changes.map(({ path }) => path);
  const targets = targetFiles(changed, sources());
  if (targets.reason) return { reason: targets.reason };
  const failing = [];
  for (const part of sorted.parts)
    failing.push({ job: `test (${part.line}, ${part.part}/4)`, files: failingFiles(await api(`/repos/${repository}/actions/jobs/${part.id}/logs`, true)) });
  const failureReason = failuresReason(failing, targets.files);
  if (failureReason) return { reason: failureReason };
  const { artifacts } = await api(`/repos/${repository}/actions/runs/${previous.id}/artifacts?per_page=100`);
  const keptReason = coverageReason(artifacts, sorted.shards);
  if (keptReason) return { reason: keptReason };
  return {
    record: {
      schema: "photivra-test-only-fix/1", pullRequest: number, baseRun: previous.id, baseHead: merge.head, head, base,
      changed, targets: targets.files, failingTests: failing, failedShards: sorted.shards, hashLocksFailed: sorted.hashLocks,
      hashLocksRun: sorted.hashLocks || targets.files.some((file) => HASH_LOCK_FILES.includes(file))
    }
  };
}

/** The step outputs of a decision (any error counts as a reason: the full CI). */
export function planOutputs(decision) {
  if (decision.reason) return [["targeted", "false"]];
  const { record } = decision;
  return [["targeted", "true"], ["base_run", String(record.baseRun)], ["files", record.targets.join(" ")], ["hash_locks", String(record.hashLocksRun)],
    ["failed_shards", record.failedShards.join(",")]];
}

/** The context of `decide` in a workflow step: the environment, the event file, the REST API, git and the test sources. */
export function stepContext(env = process.env) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const event = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : {};
  return { env, event, api: restApi(env), git, sources: testSources };
}

/** The `plan` command: decides, writes the record to RUNNER_TEMP when targeted, and prints the step outputs. */
export async function plan(load = stepContext, env = process.env) {
  let decision;
  try {
    decision = await decide(load(env));
  } catch (error) {
    decision = { reason: `the earlier run could not be checked (${error.message})` };
  }
  if (decision.reason) console.log(`Full CI: ${decision.reason}.`);
  else {
    console.log(`Test-only fix of run ${decision.record.baseRun}: the targets run (${decision.record.targets.join(", ")}); its other passed work stands.`);
    if (env.RUNNER_TEMP) writeFileSync(join(env.RUNNER_TEMP, "test-only-fix.json"), `${JSON.stringify(decision.record, null, 1)}\n`);
  }
  for (const [key, value] of planOutputs(decision)) output(key, value, env);
}

/** Whether coverage shard `k` of `n` runs, from the listed test files, the partition and weights, the targets and A's failed shards. */
export function shardDecision(k, n, { listed, partition, weights, targets, failed }) {
  const files = partition(listed, n, weights.files, weights.alone ?? [])[k - 1] ?? [];
  return shardRuns(k, files, targets, failed);
}

/** The inputs of `shardDecision` in a coverage shard, after the install: Vitest's file list, the sequencer and the weights. */
export async function shardInputs(env = process.env) {
  const listed = execFileSync("npx", ["vitest", "list", "--filesOnly"], { encoding: "utf8" }).split("\n").map((line) => line.trim()).filter((line) => TEST_FILE.test(line));
  const { partition } = await import(pathToFileURL(realpathSync("test/helpers/weighted-shard-sequencer.ts")).href);
  return {
    listed, partition, weights: JSON.parse(readFileSync("test/shard-weights.json", "utf8")),
    targets: String(env.TARGET_FILES ?? "").split(" ").filter(Boolean),
    failed: String(env.FAILED_SHARDS ?? "").split(",").filter(Boolean).map(Number)
  };
}

/** The `shard` command: prints run=true|false for coverage shard `k` of `n`. */
export async function shard(k, n, load = shardInputs, env = process.env) {
  const runs = shardDecision(Number(k), Number(n), await load(env));
  console.log(runs ? `Shard ${k} runs: it failed in the earlier run or holds a target.` : `Shard ${k} holds no target and passed in the earlier run: its blob report is reused.`);
  output("run", runs, env);
}

async function main([command, ...rest]) {
  if (command === "plan") await plan();
  else if (command === "shard") await shard(...rest);
  else throw new Error("usage: test-only-fix.mjs plan | shard <k> <n>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main(process.argv.slice(2));
