// SPDX-License-Identifier: Apache-2.0

/**
 * Records one benchmark script on one machine as a JSON record (#766). Repository-only and informational: no CI threshold.
 * The `Benchmark record` workflow (.github/workflows/benchmark-record.yml) runs it on a GitHub-hosted runner; it runs the same
 * way on a local machine, so both kinds of record have one format. docs/DEVELOPERS.md, "Benchmark records", says how to read
 * and compare them.
 *
 * Paired and alternating: with a base checkout, every round runs the script once from each checkout, one after the other in
 * one job, base first in even rounds and head first in odd rounds, so drift in machine load during the job falls on both
 * builds alike. Warm-up rounds run the same way and are kept in the record but left out of the summary. Without a base
 * checkout every round runs the head checkout alone.
 *
 * Per run: wall seconds, the CPU seconds (user + system) and peak RSS of the script's own process (not of processes it
 * starts), the load average before and after, the exit status, every line of the script's standard output and of its
 * standard error that is a JSON object (the script's own measurements; `results` and `stderrResults`), and the last 20 000
 * characters of its standard output (its printed tables). Summary: per build the median wall seconds; with a base, the head ÷ base
 * wall ratio of each paired round, their median, and a 95 % interval of the geometric mean ratio (Student's t on the log
 * ratios), which says whether the record has enough rounds for its ratio to be read.
 *
 * Environment (the workflow sets these from its inputs):
 *   BENCH_SCRIPT     the script, relative to a checkout: scripts/benchmark-<name>.mjs (required)
 *   BENCH_ARGS       arguments for the script, separated by spaces (optional)
 *   BENCH_ENV        environment for the script, KEY=VALUE separated by spaces (optional; names in upper case)
 *   BENCH_NODE_FLAGS Node flags for the script, for example --expose-gc (optional)
 *   BENCH_ROUNDS     timed rounds (default 10); BENCH_WARMUP warm-up rounds (default 1)
 *   BENCH_HEAD_DIR   the checkout measured as "head" (default the current directory); BENCH_HEAD_REF its label
 *   BENCH_BASE_DIR   the checkout measured as "base" (optional); BENCH_BASE_REF its label
 *   BENCH_TIMEOUT    seconds per run (default 3600, at most 21600)
 *   BENCH_OUT        where to write the JSON record (default benchmark-record.json)
 * Each checkout must be built (`npm ci && npm run build`); the scripts refuse a stale `dist`.
 */
import console from "node:console";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus, loadavg, platform, arch, release, tmpdir, totalmem } from "node:os";
import { basename, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";

const env = process.env;
const fail = (message) => { console.error(message); process.exit(2); };
const words = (text) => (text ?? "").trim().split(/\s+/u).filter(Boolean);

const script = env.BENCH_SCRIPT ?? "";
if (!/^scripts\/benchmark-[a-z0-9-]+\.mjs$/u.test(script)) fail(`BENCH_SCRIPT must name scripts/benchmark-<name>.mjs; got "${script}".`);
const args = words(env.BENCH_ARGS);
const nodeFlags = words(env.BENCH_NODE_FLAGS);
for (const flag of nodeFlags) if (!/^--[a-z][a-z0-9-]*(=[\w.,:/-]+)?$/u.test(flag)) fail(`BENCH_NODE_FLAGS: "${flag}" is not a Node flag of the form --name or --name=value.`);
const scriptEnv = {};
for (const pair of words(env.BENCH_ENV)) {
  const match = /^([A-Z][A-Z0-9_]*)=(.*)$/u.exec(pair);
  if (!match || ["PATH", "HOME", "NODE_OPTIONS", "NODE_PATH"].includes(match[1]) || match[1].startsWith("BENCH_")) {
    fail(`BENCH_ENV: "${pair}" must be KEY=VALUE with an upper-case KEY other than PATH, HOME, NODE_OPTIONS, NODE_PATH and BENCH_*.`);
  }
  scriptEnv[match[1]] = match[2];
}
const count = (name, fallback, minimum, maximum) => {
  const value = Number(env[name] || fallback);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) fail(`${name} must be an integer from ${minimum} to ${maximum}.`);
  return value;
};
const rounds = count("BENCH_ROUNDS", 10, 1, 1000), warmup = count("BENCH_WARMUP", 1, 0, 100), timeoutSeconds = count("BENCH_TIMEOUT", 3600, 1, 21600);

const builds = [];
for (const [name, dir, ref] of [["base", env.BENCH_BASE_DIR, env.BENCH_BASE_REF], ["head", env.BENCH_HEAD_DIR ?? ".", env.BENCH_HEAD_REF]]) {
  if (!dir) continue;
  const root = resolve(dir);
  if (!existsSync(join(root, script))) fail(`${script} does not exist in the ${name} checkout (${root}).`);
  if (!existsSync(join(root, "dist", "index.js"))) fail(`The ${name} checkout (${root}) is not built; run npm run build there.`);
  const git = (...gitArgs) => spawnSync("git", gitArgs, { cwd: root, encoding: "utf8" }).stdout?.trim() || null;
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  builds.push({ name, root, ref: ref || git("rev-parse", "--abbrev-ref", "HEAD"), commit: git("rev-parse", "HEAD"), packageVersion: pkg.version });
}

/** The machine fields every record carries; `kind` is what two records must share before they are compared. */
function machine() {
  const cpuModel = cpus()[0]?.model?.trim() ?? "unknown", logicalCpuCount = availableParallelism();
  const hosted = env.GITHUB_ACTIONS === "true" ? {
    runnerEnvironment: env.RUNNER_ENVIRONMENT ?? null, runnerOs: env.RUNNER_OS ?? null, runnerArch: env.RUNNER_ARCH ?? null,
    runnerName: env.RUNNER_NAME ?? null, imageOs: env.ImageOS ?? null, imageVersion: env.ImageVersion ?? null,
    workflowRun: env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null
  } : null;
  const source = hosted ? `${hosted.runnerEnvironment ?? "github"}:${hosted.imageOs ?? hosted.runnerOs ?? "unknown"}` : "local";
  return { kind: `${source}/${platform()}-${arch()}/${cpuModel}/${logicalCpuCount} CPUs`, source, cpuModel, logicalCpuCount,
    totalMemoryGiB: +(totalmem() / 2 ** 30).toFixed(1), platform: platform(), arch: arch(), osRelease: release(), node: process.version, hosted };
}

// The script's own process reports its CPU time and peak RSS when it exits (written to a file the parent reads).
const usageDir = mkdtempSync(join(tmpdir(), "bench-usage-")), usageFile = join(usageDir, "usage.json");
const reporter = "data:text/javascript," + encodeURIComponent(
  "import { writeFileSync } from \"node:fs\"; import process from \"node:process\";" +
  // Taken out of the environment at once, so processes the script starts (which may inherit this --import) never write it.
  "const file = process.env.BENCH_USAGE_FILE; delete process.env.BENCH_USAGE_FILE;" +
  "if (file) process.on(\"exit\", () => { const u = process.resourceUsage(); try { writeFileSync(file, JSON.stringify(u)); } catch {} });");

function runOnce(build, round, position) {
  rmSync(usageFile, { force: true });
  const load0 = loadavg()[0], started = performance.now();
  const child = spawnSync(process.execPath, [...nodeFlags, `--import=${reporter}`, script, ...args], { cwd: build.root, encoding: "utf8",
    maxBuffer: 256 * 2 ** 20, timeout: timeoutSeconds * 1000, env: { ...env, ...scriptEnv, BENCH_USAGE_FILE: usageFile } });
  const wallS = (performance.now() - started) / 1000;
  let usage = null;
  try { usage = JSON.parse(readFileSync(usageFile, "utf8")); } catch { /* the process did not reach its exit handler */ }
  const jsonLines = (text) => {
    const found = [];
    for (const line of (text ?? "").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try { found.push(JSON.parse(trimmed)); } catch { /* not a JSON line */ }
    }
    return found;
  };
  return { round, warmup: round < warmup, position, build: build.name, wallS: +wallS.toFixed(3),
    cpuS: usage ? +((usage.userCPUTime + usage.systemCPUTime) / 1e6).toFixed(3) : null, peakRssMB: usage ? Math.round(usage.maxRSS / 1024) : null,
    load: [+load0.toFixed(2), +loadavg()[0].toFixed(2)], status: child.status, signal: child.signal ?? null,
    error: child.error ? String(child.error.message ?? child.error) : child.status === 0 ? null : (child.stderr ?? "").trim().split("\n").slice(-5).join("\n").slice(0, 2000),
    results: jsonLines(child.stdout), stderrResults: jsonLines(child.stderr), stdoutTail: (child.stdout ?? "").slice(-20_000) };
}

const median = (values) => { const s = [...values].sort((a, b) => a - b); return s.length === 0 ? null : s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
// Two-sided 95 % Student's t quantiles for 1 to 30 degrees of freedom; 1.96 beyond.
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086,
  2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
function ratioSummary(ratios) {
  if (ratios.length === 0) return null;
  const logs = ratios.map(Math.log), n = logs.length, mean = logs.reduce((s, x) => s + x, 0) / n;
  const out = { pairedRounds: n, medianRatio: +median(ratios).toFixed(4), geometricMeanRatio: +Math.exp(mean).toFixed(4),
    smallestRatio: +Math.min(...ratios).toFixed(4), largestRatio: +Math.max(...ratios).toFixed(4), interval95: null };
  if (n >= 2) {
    const sd = Math.sqrt(logs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)), half = (T95[n - 2] ?? 1.96) * sd / Math.sqrt(n);
    out.interval95 = [+Math.exp(mean - half).toFixed(4), +Math.exp(mean + half).toFixed(4)];
  }
  return out;
}

const base = builds.find((b) => b.name === "base"), head = builds.find((b) => b.name === "head");
const recordedAtUtc = new Date().toISOString(), host = machine(), runs = [];
console.error(`${script} ${args.join(" ")}: ${warmup} warm-up + ${rounds} round(s), ${base ? "base and head alternating" : "head only"}, on ${host.kind}`);
for (let round = 0; round < warmup + rounds; round++) {
  const order = !base ? [head] : round % 2 === 0 ? [base, head] : [head, base];
  for (const [position, build] of order.entries()) {
    const run = runOnce(build, round, position);
    runs.push(run);
    console.error(`round ${round}${run.warmup ? " (warm-up)" : ""} ${build.name}: ${run.wallS} s wall, ${run.cpuS ?? "?"} s CPU${run.error ? ", failed: " + run.error.split("\n")[0] : ""}`);
  }
}
rmSync(usageDir, { recursive: true, force: true });

const timed = runs.filter((r) => !r.warmup && r.status === 0);
const pairedRatios = [];
if (base) for (let round = warmup; round < warmup + rounds; round++) {
  const a = timed.find((r) => r.round === round && r.build === "base"), b = timed.find((r) => r.round === round && r.build === "head");
  if (a && b && a.wallS > 0) pairedRatios.push(b.wallS / a.wallS);
}
const record = {
  benchmark: basename(script, ".mjs").replace(/^benchmark-/u, ""), script, args, env: scriptEnv, nodeFlags, issue: 766,
  recordedAtUtc, measurementPolicy: "informational-only-no-ci-threshold", machine: host,
  builds: Object.fromEntries(builds.map(({ name, ref, commit, packageVersion }) => [name, { ref, commit, packageVersion }])),
  method: { rounds, warmupRounds: warmup, order: base ? "one job; each round runs base and head once, base first in even rounds and head first in odd rounds" : "one job; head only",
    measures: "wall s per run; CPU s (user + system) and peak RSS of the script's own process, not of processes it starts; the script's JSON output lines on stdout and stderr" },
  summary: {
    failedRuns: runs.filter((r) => r.status !== 0).length,
    medianWallS: Object.fromEntries(builds.map((b) => [b.name, median(timed.filter((r) => r.build === b.name).map((r) => r.wallS))])),
    medianCpuS: Object.fromEntries(builds.map((b) => [b.name, median(timed.filter((r) => r.build === b.name && r.cpuS !== null).map((r) => r.cpuS))])),
    headOverBaseWall: ratioSummary(pairedRatios)
  },
  runs
};
const out = resolve(env.BENCH_OUT ?? "benchmark-record.json");
writeFileSync(out, JSON.stringify(record, null, 1) + "\n");
console.log(JSON.stringify({ out, machine: host.kind, summary: record.summary }, null, 1));
if (record.summary.failedRuns > 0) process.exit(1);
