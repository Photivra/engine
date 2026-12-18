// SPDX-License-Identifier: Apache-2.0
/**
 * #896: the user-path profile cases (`scripts/lib/profile-user-paths.mjs`). Every case's quick form renders against the source, so a
 * case that stops running fails here before the runner's CI step; the request builders, the argument parser and the summary are
 * checked directly.
 */
import { describe, expect, it } from "vitest";
import * as engine from "../src/index.ts";
import {
  PROFILE_CASES, appRequest, caseRequest, centreRegion, defaultCpuSeconds, errorLine, parseArguments, runCase, summaryLines
} from "../scripts/lib/profile-user-paths.mjs";
import { scaledTimeout } from "./helpers/test-timeout.ts";

describe("the user-path profile cases (#896)", () => {
  it("builds the pass's full-size request, and keeps a case's own options", () => {
    const base = appRequest();
    expect(base.output).toEqual({ width: 6000, height: 4000, maximumPixels: 25_000_000 });
    expect(base.lens).toEqual({ prime: 50, fNumber: 8 });
    expect(base.exposure).toEqual({ mode: "manual", iso: 100, shutterSeconds: 1 / 125 });
    expect(base.sensor).toEqual({ pixelPitchMicrometers: 6 });
    const own = appRequest({ lens: { prime: 35 }, sensor: { pixelPitchMicrometers: 4 }, output: { format: "png" }, exposure: { mode: "program" }, fast: false });
    expect(own).toMatchObject({ lens: { prime: 35 }, sensor: { pixelPitchMicrometers: 4 }, exposure: { mode: "program" }, fast: false });
    expect(own.output).toEqual({ width: 6000, height: 4000, maximumPixels: 25_000_000, format: "png" });
  });

  it("centres the capture region in the frame, full and quick", () => {
    expect(centreRegion(false)).toEqual({ x: 2232, y: 1488, width: 1536, height: 1024 });
    expect(centreRegion(true)).toEqual({ x: 2952, y: 1968, width: 96, height: 64 });
  });

  it("lists unique ids, and gives each case kind its request", async () => {
    const ids = PROFILE_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const byId = Object.fromEntries(PROFILE_CASES.map((c) => [c.id, c]));
    expect((await caseRequest(engine, byId["default-fast"])).fast).toBeUndefined();
    expect((await caseRequest(engine, byId["default-exact"])).fast).toBe(false);
    const spiky = await caseRequest(engine, byId.spectral, true);
    expect(spiky.fast).toBe(false);
    expect(spiky.illuminant).toBeDefined();
    expect(spiky.output.region).toEqual(centreRegion(true));
    const layered = await caseRequest(engine, byId["layered-capture"]);
    expect(layered.subjectDistanceM).toBe(1);
    expect(layered.output.region).toEqual(centreRegion(false));
    const view = byId["frame-768"];
    expect(view.view(false).region.height).toBe(43);
    expect(view.view(true).region).toMatchObject({ width: 24, height: 4 });
  });

  it("renders every case's quick form", async () => {
    let clock = 0;
    for (const c of PROFILE_CASES) {
      const r = await runCase(engine, c, { quick: true, cpuSeconds: () => clock++, now: () => 1000 * clock++ });
      expect(r).toMatchObject({ id: c.id, path: c.path, kind: c.kind, quick: true });
      expect(r.cpuSeconds).toBeGreaterThan(0);
      expect(r.elapsedSeconds).toBeGreaterThan(0);
      if (c.kind === "view") {
        expect(r.prepareCpuSeconds).toBeGreaterThan(0);
        expect(r.counts.sampleCount).toBeGreaterThan(0);
      } else {
        expect(r.prepareCpuSeconds).toBe(0);
        expect(r.counts.providerEvaluationCount).toBeGreaterThan(0);
      }
    }
  }, scaledTimeout(120_000));

  it("measures with the process clock by default", async () => {
    expect(defaultCpuSeconds()).toBeGreaterThan(0);
    const r = await runCase(engine, PROFILE_CASES.find((c) => c.id === "catalogue-768"), { quick: true });
    expect(r.cpuSeconds).toBeGreaterThanOrEqual(0);
    const small = { id: "small", kind: "capture", path: "64 × 64 default capture", request: () => ({ scene: { preset: "uniform" } }) };
    const capture = await runCase(engine, small);
    expect(capture).toMatchObject({ id: "small", quick: false, prepareCpuSeconds: 0 });
  }, scaledTimeout(120_000));

  it("parses the runner's arguments, and refuses unknown ones", () => {
    const all = PROFILE_CASES.map((c) => c.id);
    expect(parseArguments([])).toEqual({ quick: false, cases: all, cpuProfileDirectory: undefined, out: undefined, child: false });
    expect(parseArguments(["--quick", "--child", "--case", "spectral", "--case", "png-export", "--cpu-prof", "p", "--out", "o.json"]))
      .toEqual({ quick: true, cases: ["spectral", "png-export"], cpuProfileDirectory: "p", out: "o.json", child: true });
    expect(() => parseArguments(["--case"])).toThrow("--case needs a value.");
    expect(() => parseArguments(["--out", "--quick"])).toThrow("--out needs a value.");
    expect(() => parseArguments(["--fast"])).toThrow("Unknown argument --fast; known:");
    expect(() => parseArguments(["--case", "nope"])).toThrow("Unknown case nope; known: catalogue-fast,");
  });

  it("names a failed case's error, and summarises each record", () => {
    expect(errorLine("file:///x.js:1\n  throw e;\n\nInvalidConfigurationError: output.width must be an integer.\n    at f\n\nNode.js v22")).toBe(
      "InvalidConfigurationError: output.width must be an integer.");
    expect(errorLine("Error: spawn failed")).toBe("Error: spawn failed");
    expect(errorLine("killed\n")).toBe("killed");
    expect(errorLine("")).toBe("no output");
    expect(summaryLines([
      { id: "a", status: "failed", error: "Error: x" },
      { id: "b", cpuSeconds: 1.234, elapsedSeconds: 0.5, prepareCpuSeconds: 0.25, counts: { sampleCount: 3 } },
      { id: "c", cpuSeconds: 2, elapsedSeconds: 1, prepareCpuSeconds: 0, counts: { providerEvaluationCount: 7 } }
    ])).toEqual([
      "a: failed (Error: x)",
      "b: 1.23 CPU s, 0.50 s (prepare 0.25 CPU s) {\"sampleCount\":3}",
      "c: 2.00 CPU s, 1.00 s {\"providerEvaluationCount\":7}"
    ]);
  });
});
