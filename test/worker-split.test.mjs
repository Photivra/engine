// SPDX-License-Identifier: Apache-2.0
/**
 * #954: the worker-split measurement (`scripts/lib/worker-split.mjs`). The split, a worker's parts rendered against the source, the
 * argument parser, the run record and the summary are checked directly; the runner's quick form runs in CI.
 */
import { describe, expect, it } from "vitest";
import * as engine from "../src/index.ts";
import { PROFILE_CASES, centreRegion } from "../scripts/lib/profile-user-paths.mjs";
import {
  QUICK_WORKER_COUNTS, WORKER_COUNTS, WORKER_SPLIT_CASE_IDS, caseRegion, parseArguments, processCpuSeconds, renderParts, runRecord, sharedNow, splitRows,
  summaryLines
} from "../scripts/lib/worker-split.mjs";
import { scaledTimeout } from "./helpers/test-timeout.ts";

const byId = Object.fromEntries(PROFILE_CASES.map((c) => [c.id, c]));

describe("the worker-split measurement (#954)", () => {
  it("splits a region's rows into even, aligned bands that cover it once", () => {
    const region = { x: 10, y: 20, width: 96, height: 64 };
    expect(splitRows(region, 1)).toEqual([region]);
    const four = splitRows(region, 4, 2);
    expect(four.map((b) => b.height)).toEqual([16, 16, 16, 16]);
    expect(four.map((b) => b.y)).toEqual([20, 36, 52, 68]);
    const three = splitRows({ ...region, height: 10 }, 3, 2);
    expect(three.map((b) => b.height)).toEqual([4, 2, 4]);
    expect(three.every((b) => b.height % 2 === 0)).toBe(true);
    expect(splitRows({ ...region, height: 5 }, 8, 2).map((b) => b.height)).toEqual([2, 2, 1]);
    expect(splitRows({ ...region, height: 4 }, 8).length).toBe(4);
    for (const bad of [0, 1.5, Number.NaN]) expect(() => splitRows(region, bad)).toThrow(/positive integer/);
  });

  it("takes a capture's region from its request and a view's from its render", async () => {
    expect(await caseRegion(engine, byId["default-fast"], true)).toEqual(centreRegion(true));
    expect(await caseRegion(engine, byId["dof-near-s1"], true)).toEqual(byId["dof-near-s1"].view(true).region);
  });

  it("renders a worker's parts of a capture and a view, with their times, samples and heap", async () => {
    let clock = 0;
    const now = () => 1000 * clock++, heap = () => ({ used_heap_size: 5, total_heap_size: 7 });
    for (const id of ["default-fast", "dof-near-s1"]) {
      const c = byId[id], bands = splitRows(await caseRegion(engine, c, true), 2, c.kind === "capture" ? 2 : 1);
      const r = await renderParts(engine, c, bands, { quick: true, importSeconds: 0.5, now, heap });
      expect(r).toMatchObject({ importSeconds: 0.5, setupSeconds: 1, heapUsedBytes: 5, heapTotalBytes: 7 });
      expect(r.parts.map((p) => p.region)).toEqual(bands);
      for (const p of r.parts) {
        expect(p.renderSeconds).toBe(1);
        expect(p.samples.length).toBe(p.region.width * p.region.height * 3);
      }
    }
    const defaults = await renderParts(engine, byId["default-fast"], [{ ...centreRegion(true), height: 2 }], { quick: true });
    expect(defaults.importSeconds).toBe(0);
    expect(defaults.heapUsedBytes).toBeGreaterThan(0);
  }, scaledTimeout(60_000));

  it("reads the shared clock and the process's CPU time", () => {
    expect(Math.abs(sharedNow() - Date.now())).toBeLessThan(1000);
    expect(processCpuSeconds()).toBeGreaterThan(0);
  });

  it("parses the runner's arguments, with defaults, and refuses unknown ones", () => {
    expect(parseArguments([])).toEqual({ quick: false, cases: [...WORKER_SPLIT_CASE_IDS], workers: [...WORKER_COUNTS], move: false, out: undefined });
    expect(parseArguments(["--quick"]).workers).toEqual([...QUICK_WORKER_COUNTS]);
    expect(parseArguments(["--case", "frame-768", "--workers", "3", "--workers", "6", "--move", "--out", "x.json"]))
      .toEqual({ quick: false, cases: ["frame-768"], workers: [3, 6], move: true, out: "x.json" });
    expect(() => parseArguments(["--case"])).toThrow(/needs a value/);
    expect(() => parseArguments(["--out", "--quick"])).toThrow(/needs a value/);
    expect(() => parseArguments(["--workers", "0"])).toThrow(/1 to 64/);
    expect(() => parseArguments(["--workers", "65"])).toThrow(/1 to 64/);
    expect(() => parseArguments(["--workers", "two"])).toThrow(/1 to 64/);
    expect(() => parseArguments(["--fast"])).toThrow(/Unknown argument --fast/);
    expect(() => parseArguments(["--case", "nope"])).toThrow(/Unknown case nope/);
  });

  it("sums a run's workers into its record and summary", () => {
    const part = (renderSeconds, transferSeconds, bytes) => ({ region: { x: 0, y: 0, width: 1, height: 1 }, renderSeconds, transferSeconds, bytes });
    const workers = [
      { importSeconds: 0.25, setupSeconds: 0.5, heapUsedBytes: 2 * 1048576, parts: [part(1, 0.001, 30)] },
      { importSeconds: 0.5, setupSeconds: 0.25, heapUsedBytes: 3 * 1048576, parts: [part(2, 0.003, 12)] }
    ];
    const r = runRecord(byId["default-fast"], 2, true, 2.5, 4, workers);
    expect(r).toMatchObject({ id: "default-fast", kind: "capture", workers: 2, transfer: "move", wallSeconds: 2.5, cpuSeconds: 4,
      importSeconds: { sum: 0.75, max: 0.5 }, setupSeconds: { sum: 0.75, max: 0.5 }, renderSeconds: { sum: 3, max: 2 }, bytes: 42, heapUsedBytesMax: 3 * 1048576 });
    expect(r.transferSeconds.sum).toBeCloseTo(0.004, 12);
    expect(r.parts).toHaveLength(2);
    expect(runRecord(byId["dof-near-s1"], 1, false, 1, 1, workers.slice(0, 1)).transfer).toBe("copy");
    expect(summaryLines([r, { id: "frame-768", workers: 4, status: "failed", error: "Boom" }])).toEqual([
      "default-fast × 2 (move): 2.50 s wall, 4.00 CPU s; import 0.75 s, setup 0.75 s, render 3.00 s (longest part 2.00 s), transfer 4.0 ms for 42 B; heap 3 MiB per worker at most",
      "frame-768 × 4: failed: Boom"
    ]);
  });
});
