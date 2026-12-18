// SPDX-License-Identifier: Apache-2.0

/**
 * How a request's work splits across workers, and what moving data between them costs (#954). The runner
 * `scripts/measure-worker-split.mjs` renders a user-path profile case (`scripts/lib/profile-user-paths.mjs`) in parts across N Node.js
 * worker threads, as a downstream app's worker pool does: each part is a band of rows of the case's region, rendered through the
 * engine's own region option. This module holds the split, the worker's part, the argument parser and the summary, so that unit tests
 * check them against the source (`engine` is always the module passed in).
 *
 * Measured per run: wall seconds, process CPU seconds (all threads), and per worker the module load, the per-worker setup (the
 * request, and a view's `prepareDisplayView`), each part's render seconds, the seconds from the worker's post of a part's samples to
 * the caller's receipt (with the buffer copied or transferred), and the worker's V8 heap. Informational only: no timing threshold.
 */

import process from "node:process";
import { performance } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { PROFILE_CASES, caseRequest } from "./profile-user-paths.mjs";

/** The cases measured by default: two fast captures, the mixed-light capture and a defocused view. */
export const WORKER_SPLIT_CASE_IDS = Object.freeze(["default-fast", "catalogue-fast", "mixed-light", "dof-near-s1"]);

/** The worker counts measured by default, and for `--quick`. */
export const WORKER_COUNTS = Object.freeze([1, 2, 4, 8]);
export const QUICK_WORKER_COUNTS = Object.freeze([1, 2]);

/**
 * Splits `region`'s rows into `parts` bands, as even as `alignment` rows allow (a capture's bands start on even rows, the colour
 * filter's period). Every row is in exactly one band; a band is never empty, so there are at most ⌈height / alignment⌉ bands.
 */
export function splitRows(region, parts, alignment = 1) {
  if (!Number.isSafeInteger(parts) || parts < 1) throw new Error("parts must be a positive integer.");
  const units = Math.ceil(region.height / alignment), count = Math.min(parts, units), bands = [];
  for (let k = 0, start = 0; k < count; k++) {
    const end = k === count - 1 ? region.height : Math.min(region.height, Math.round((units * (k + 1)) / count) * alignment);
    bands.push({ x: region.x, y: region.y + start, width: region.width, height: end - start });
    start = end;
  }
  return bands;
}

/** The case's region to split: a capture's `output.region`, or a view's render region. */
export async function caseRegion(engine, c, quick) {
  if (c.kind === "view") return c.view(quick).region;
  return (await caseRequest(engine, c, quick)).output.region;
}

/**
 * Renders the given parts of case `c` in this thread and returns the worker's record with each part's samples. `now()` is milliseconds
 * on a clock shared with the caller (`performance.timeOrigin + performance.now()` across threads).
 */
export async function renderParts(engine, c, parts, { quick = false, importSeconds = 0, now = sharedNow, heap = getHeapStatistics } = {}) {
  let t = now();
  const request = await caseRequest(engine, c, quick);
  const prepared = c.kind === "view" ? await engine.prepareDisplayView(request, { gpu: "off" }) : undefined;
  const setupSeconds = (now() - t) / 1000, rendered = [];
  for (const region of parts) {
    t = now();
    const result = prepared ? await prepared.render({ ...c.view(quick), region })
      : await engine.simulateCapture({ ...request, output: { ...request.output, region } });
    rendered.push({ region, renderSeconds: (now() - t) / 1000, samples: result.image.samples });
  }
  const h = heap();
  return { importSeconds, setupSeconds, parts: rendered, heapUsedBytes: h.used_heap_size, heapTotalBytes: h.total_heap_size };
}

/** Milliseconds since the Unix epoch on the clock every thread shares. */
export function sharedNow() {
  return performance.timeOrigin + performance.now();
}

/** The process's CPU time so far (user + system, every thread), seconds. */
export function processCpuSeconds() {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1e6;
}

/**
 * The runner's arguments: `--case <id>` (repeatable; default `WORKER_SPLIT_CASE_IDS`), `--workers <n>` (repeatable; default 1, 2, 4
 * and 8), `--move` (transfer each part's buffer instead of copying it; the default copies), `--quick` (every case's quick form, on 1 and
 * 2 workers), `--out <file.json>`. An unknown argument, case or worker count throws with what is known.
 */
export function parseArguments(argv) {
  const options = { quick: false, cases: [], workers: [], move: false, out: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined || v.startsWith("--")) throw new Error(a + " needs a value."); return v; };
    if (a === "--quick") options.quick = true;
    else if (a === "--move") options.move = true;
    else if (a === "--case") options.cases.push(value());
    else if (a === "--workers") {
      const n = Number(value());
      if (!Number.isSafeInteger(n) || n < 1 || n > 64) throw new Error("--workers needs an integer from 1 to 64.");
      options.workers.push(n);
    } else if (a === "--out") options.out = value();
    else throw new Error("Unknown argument " + a + "; known: --case <id>, --workers <n>, --move, --quick, --out <file.json>.");
  }
  const known = PROFILE_CASES.map((c) => c.id);
  for (const id of options.cases) if (!known.includes(id)) throw new Error("Unknown case " + id + "; known: " + known.join(", ") + ".");
  if (options.cases.length === 0) options.cases = [...WORKER_SPLIT_CASE_IDS];
  if (options.workers.length === 0) options.workers = [...(options.quick ? QUICK_WORKER_COUNTS : WORKER_COUNTS)];
  return options;
}

/**
 * A run's record from its workers' records (`received` holds the caller's receipt time of each part, in the workers' part order):
 * the sums and maxima that say how the work split, and where the time went.
 */
export function runRecord(c, workers, move, wallSeconds, cpuSeconds, workerRecords) {
  const parts = workerRecords.flatMap((w) => w.parts);
  const sum = (values) => values.reduce((a, b) => a + b, 0), max = (values) => Math.max(...values);
  return {
    id: c.id, kind: c.kind, workers, transfer: move ? "move" : "copy", wallSeconds, cpuSeconds,
    importSeconds: { sum: sum(workerRecords.map((w) => w.importSeconds)), max: max(workerRecords.map((w) => w.importSeconds)) },
    setupSeconds: { sum: sum(workerRecords.map((w) => w.setupSeconds)), max: max(workerRecords.map((w) => w.setupSeconds)) },
    renderSeconds: { sum: sum(parts.map((p) => p.renderSeconds)), max: max(parts.map((p) => p.renderSeconds)) },
    transferSeconds: { sum: sum(parts.map((p) => p.transferSeconds)), max: max(parts.map((p) => p.transferSeconds)) },
    bytes: sum(parts.map((p) => p.bytes)), heapUsedBytesMax: max(workerRecords.map((w) => w.heapUsedBytes)),
    parts: parts.map((p) => ({ region: p.region, renderSeconds: p.renderSeconds, transferSeconds: p.transferSeconds, bytes: p.bytes }))
  };
}

/** One summary line per run record: wall and CPU seconds, and the setup, render and transfer shares. */
export function summaryLines(records) {
  const s = (v) => v.toFixed(2);
  return records.map((r) => r.status === "failed" ? r.id + " × " + r.workers + ": failed: " + r.error
    : `${r.id} × ${r.workers} (${r.transfer}): ${s(r.wallSeconds)} s wall, ${s(r.cpuSeconds)} CPU s; import ${s(r.importSeconds.sum)} s, setup ${s(r.setupSeconds.sum)} s, `
      + `render ${s(r.renderSeconds.sum)} s (longest part ${s(r.renderSeconds.max)} s), transfer ${(1000 * r.transferSeconds.sum).toFixed(1)} ms for ${r.bytes} B; `
      + `heap ${(r.heapUsedBytesMax / 1048576).toFixed(0)} MiB per worker at most`);
}
