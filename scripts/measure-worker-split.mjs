// SPDX-License-Identifier: Apache-2.0

/**
 * Repository-only measurement of how a request's work splits across Node.js worker threads, and what moving its data costs (#954).
 * For each case and worker count N, the case's region is split into N bands of rows (`splitRows`), and N workers each load the engine,
 * set the case up and render their band through the engine's region option, then post the samples to this thread (copied, or with
 * `--move` transferred). Informational only: host-dependent, no timing threshold.
 *
 *   npm run build && node scripts/measure-worker-split.mjs [--case <id> ...] [--workers <n> ...] [--move] [--out <file.json>]
 *   node scripts/measure-worker-split.mjs --quick      # every default case's quick form on 1 and 2 workers (CI): exits 1 unless all finish
 *
 * Environment: DIST (another build's `dist` directory to measure instead of this checkout's).
 */

import console from "node:console";
import process from "node:process";
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { resolve } from "node:path";
import { URL, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { PROFILE_CASES } from "./lib/profile-user-paths.mjs";
import { caseRegion, parseArguments, processCpuSeconds, renderParts, runRecord, sharedNow, splitRows, summaryLines } from "./lib/worker-split.mjs";

const dist = resolve(process.env.DIST ?? "dist");
const caseOf = (id) => PROFILE_CASES.find((c) => c.id === id);

if (!isMainThread) {
  const started = sharedNow();
  const engine = await import(pathToFileURL(resolve(dist, "index.js")).href);
  const { id, quick, parts, move } = workerData;
  const record = await renderParts(engine, caseOf(id), parts, { quick, importSeconds: (sharedNow() - started) / 1000 });
  const buffers = record.parts.map((p) => p.samples.buffer);
  parentPort.postMessage({ ...record, postedAt: sharedNow() }, move ? buffers : []);
} else {
  const options = parseArguments(process.argv.slice(2));
  const engine = await import(pathToFileURL(resolve(dist, "index.js")).href);
  const records = [];
  for (const id of options.cases) {
    const c = caseOf(id), region = await caseRegion(engine, c, options.quick);
    for (const n of options.workers) {
      try {
        const bands = splitRows(region, n, c.kind === "capture" ? 2 : 1), cpu = processCpuSeconds(), wall = sharedNow();
        const workerRecords = await Promise.all(bands.map((band) => new Promise((done, fail) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: { id, quick: options.quick, parts: [band], move: options.move }, env: { ...process.env, DIST: dist } });
          worker.once("message", (message) => {
            const receivedAt = sharedNow();
            done({ ...message, parts: message.parts.map((p) => ({ region: p.region, renderSeconds: p.renderSeconds, bytes: p.samples.byteLength,
              transferSeconds: (receivedAt - message.postedAt) / 1000 })) });
            void worker.terminate();
          });
          worker.once("error", fail);
        })));
        records.push(runRecord(c, bands.length, options.move, (sharedNow() - wall) / 1000, processCpuSeconds() - cpu, workerRecords));
      } catch (error) {
        records.push({ id, workers: n, status: "failed", error: String(error?.message ?? error) });
      }
      console.log(summaryLines(records.slice(-1))[0]);
    }
  }
  const record = { schema: "photivra-worker-split/1", node: process.version, arch: process.arch, cpus: cpus().length, quick: options.quick, records };
  if (options.out) writeFileSync(options.out, JSON.stringify(record, null, 2) + "\n");
  if (records.some((r) => r.status === "failed")) process.exitCode = 1;
}
