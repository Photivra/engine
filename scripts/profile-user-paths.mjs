// SPDX-License-Identifier: Apache-2.0

/**
 * Repository-only CPU profile of the engine's user paths (#896): the cases of the 2.32.0 plan's profile pass and of #890
 * (`scripts/lib/profile-user-paths.mjs`), one Node.js process per case and one render per process, so that module loading and
 * the warm-up of one case never reach another. Informational only: host-dependent, no timing threshold.
 *
 *   npm run build && node scripts/profile-user-paths.mjs [--case <id> ...] [--cpu-prof <dir>] [--out <file.json>]
 *   node scripts/profile-user-paths.mjs --quick          # every case on a small region or view (CI): exits 1 unless all finish
 *
 * Per case: CPU seconds of the render (the process's user + system time), elapsed seconds, a view's prepare CPU seconds, and the
 * render's counts. `--cpu-prof <dir>` starts each case's process with `node --cpu-prof --cpu-prof-dir <dir>` (one profile per case,
 * for self time by function and line). Environment: DIST (another build's `dist` directory to profile instead of this checkout's).
 */

import console from "node:console";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROFILE_CASES, errorLine, parseArguments, runCase, summaryLines } from "./lib/profile-user-paths.mjs";

const options = parseArguments(process.argv.slice(2));
const dist = resolve(process.env.DIST ?? "dist");

if (options.child) {
  const engine = await import(pathToFileURL(resolve(dist, "index.js")).href);
  const c = PROFILE_CASES.find((k) => k.id === options.cases[0]);
  process.stdout.write(JSON.stringify(await runCase(engine, c, { quick: options.quick })) + "\n");
} else {
  const records = [];
  for (const id of options.cases) {
    const flags = options.cpuProfileDirectory ? ["--cpu-prof", "--cpu-prof-dir", resolve(options.cpuProfileDirectory)] : [];
    const args = [...flags, fileURLToPath(import.meta.url), "--child", "--case", id, ...(options.quick ? ["--quick"] : [])];
    const load = loadavg()[0];
    try {
      const out = execFileSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, DIST: dist }, maxBuffer: 1 << 24 });
      records.push({ ...JSON.parse(out.trim().split("\n").at(-1)), status: "finished", loadAtStart: load });
    } catch (error) {
      records.push({ id, status: "failed", error: errorLine(error.stderr || error.message) });
    }
    console.log(summaryLines(records.slice(-1))[0]);
  }
  const record = { schema: "photivra-user-path-profile/1", node: process.version, arch: process.arch, cpus: cpus().length, quick: options.quick, records };
  if (options.out) writeFileSync(options.out, JSON.stringify(record, null, 2) + "\n");
  if (records.some((r) => r.status !== "finished")) process.exitCode = 1;
}
