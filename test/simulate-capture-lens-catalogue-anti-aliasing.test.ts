// SPDX-License-Identifier: Apache-2.0
/**
 * #825: the catalogue lens's field grid with `sensor.antiAliasing`. The capture passes the filter's spots joined to the box aperture's
 * nodes as query offsets (each aperture node o and spot s as one offset o − s/p, weight w_s/N²). The reference is each offset's own
 * exact kernels and tap points (`exactKernels` with offsets), the exact method's sum. Fast requests only (2.31.0): the fast figures
 * (4 cells) 2e-3 of the peak and 3 % from 1/15 of the peak. #907: an exact request with the filter takes the exact grid with one
 * kernel per spot (`spots`); with one kernel per site for all of them it was over 1e-3 of the peak for accepted values, and the edge
 * check did not see it.
 *
 * #826: the veiling glare (`lens.catalogue.flare`) with the filter. Each case without the box aperture also reads the veiled values,
 * (1 − g)·μ + g·Σ A_c·Ē, the exact request's (each spot's exact kernels, the frame mean over every site's lattice point) against the
 * fast request's (the grid, the mean over every n-th). A brute-force
 * reference on a small frame splits the filter into its spots: one signal per spot, each without mixed lattice points, summed with the
 * spots' weights.
 */
import { loadavg } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GENERIC_LENS_CATALOGUE, resolveSensorProfile, type SimulateCaptureOptions } from "../src/index.js";
import { catalogueFastAssumptions, createCatalogueLensSignal, setCatalogueLensSignalTestHook, type CatalogueLensSignalInput } from "../src/facade/catalogue-lens-signal.js";
import { catalogueExactGrid, catalogueSpotSignals } from "../src/facade/catalogue-lens-grid-exact.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { catalogueSignalInput, describeDifference, exactValues, exactValuesTogether, gridDifference, partSites } from "./helpers/catalogue-grid-bound.js";
import { bound, CHARTS, glare, PARTS_768, request, WHOLE, withSpots } from "./helpers/catalogue-anti-aliasing-bound.js";

/** The recorded measurement's switch (see its describe block); unset, the suite runs as usual. */
const MEASURE = process.env.PHOTIVRA_ANTI_ALIASING_MEASURE;
// The recorded measurement only: the second chart's exact pass reads each site's kernels from a small memo (as in the exact-grid tests).
vi.mock("../src/optics/lens-psf-profile.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/optics/lens-psf-profile.js")>();
  if (!process.env.PHOTIVRA_ANTI_ALIASING_MEASURE) return original;
  const memo = new Map<string, ReturnType<typeof original.resolveLensSampledPsfKernel>>();
  return { ...original, resolveLensSampledPsfKernel: (input: Parameters<typeof original.resolveLensSampledPsfKernel>[0]): ReturnType<typeof original.resolveLensSampledPsfKernel> => {
    const key = [input.fieldPointMm.x, input.fieldPointMm.y, input.wavelengthNm, input.apertureFNumber, input.focalLengthMm, input.signedDefocusImagePlaneMicrometers, JSON.stringify(input.focus), input.profile.profileId, input.profile.axes.fieldXmm.join(","),
      input.profile.nodes.length, input.profile.nodes[0]!.kernel.widthSamples].join(":");
    let kernel = memo.get(key);
    if (!kernel) { kernel = original.resolveLensSampledPsfKernel(input); if (memo.size > 512) memo.clear(); memo.set(key, kernel); }
    return kernel;
  } };
});

afterEach(() => setCatalogueLensSignalTestHook(undefined));

describe("#825: exact kernels with query offsets", () => {
  it("sum each offset's own kernels and tap points: offsets two sites apart equal the plain exact values there", async () => {
    const input = await catalogueSignalInput(request("pv-50-1.8", 1.8, 96, CHARTS.check64, false, 1, 3));
    expect(input.queryOffsets).toBeUndefined();
    const plain = createCatalogueLensSignal({ ...input, exactKernels: true });
    const shifted = createCatalogueLensSignal({ ...input, exactKernels: true, queryOffsets: [{ x: 2, y: 0, weight: 0.25 }, { x: 0, y: -2, weight: 0.75 }] });
    // A one-spot filter: one offset, not the site center, is honored too.
    const one = createCatalogueLensSignal({ ...input, exactKernels: true, queryOffsets: [{ x: 2, y: 0, weight: 1 }] });
    for (const [x, y] of [[10, 10], [47, 30], [80, 50]] as const) {
      const want = 0.25 * plain.site(x + 2, y) + 0.75 * plain.site(x, y - 2);
      expect(Math.abs(shifted.site(x, y) - want), `(${x}, ${y})`).toBeLessThanOrEqual(1e-12 * want);
      expect(Math.abs(one.site(x, y) - plain.site(x + 2, y)), `one offset (${x}, ${y})`).toBeLessThanOrEqual(1e-12 * plain.site(x + 2, y));
    }
  }, scaledTimeout(60_000));

  it("one offset of 0.4 site: the fast grid holds the fast bound against that offset's exact kernels (whole 192 × 128, PV 50 1.8 f/1.8)", async () => {
    for (const [chart, scene] of Object.entries(CHARTS)) {
      const input = { ...await catalogueSignalInput(request("pv-50-1.8", 1.8, 192, scene, true, 1, 3)), queryOffsets: [{ x: 0.4, y: 0, weight: 1 }] };
      const sites = partSites(WHOLE, input.nativeWidth, input.nativeHeight), d = gridDifference(input, sites, exactValues(input, sites), 1 / 15);
      console.log(describeDifference(`one offset of 0.4 site, ${chart}`, d));
      expect(d.ofPeak, chart).toBeLessThanOrEqual(2e-3);
      expect(d.relative, chart).toBeLessThanOrEqual(0.03);
    }
  }, scaledTimeout(120_000));
});

// The whole 192 × 128 frames of this bound are in test/simulate-capture-lens-catalogue-anti-aliasing-frames.test.ts.
describe("#825, #826: the fast grid with the filter's spots holds the fast bound against each offset's exact kernels, with and without the veil", () => {
  // The stated parts (PARTS_768): the columns, and the rows cut at x = 384, each read once (the rows leave out the columns' sites).
  it("768 × 512, the stated columns, PV 50 1.8 f/1.8, both charts", async () => {
    await bound("pv-50-1.8", 1.8, 3, 768, 1, [PARTS_768[0]!]);
  }, scaledTimeout(100_000));

  it("768 × 512, the stated rows left of x = 384, PV 50 1.8 f/1.8, both charts", async () => {
    await bound("pv-50-1.8", 1.8, 3, 768, 1, [{ ...PARTS_768[1]!, x1: 384 }]);
  }, scaledTimeout(100_000));

  it("768 × 512, the stated rows from x = 384, outside the stated columns, PV 50 1.8 f/1.8, both charts", async () => {
    await bound("pv-50-1.8", 1.8, 3, 768, 1, [{ ...PARTS_768[1]!, x0: 384, x1: PARTS_768[0]!.x0 }, { ...PARTS_768[1]!, x0: PARTS_768[0]!.x1 }]);
  }, scaledTimeout(100_000));
});

/** #907: the four-spot filter's spots, each with its own grid kernel. */
const FOUR = { count: 4, combine: catalogueSpotSignals };

describe("#907: an exact request with the filter gives each spot its own grid kernel", () => {
  it("PV 800 9 f/9 with comaWaves 2, whole 192 × 128, \"fine\": one kernel for every spot is over 1e-3 of the peak, one per spot far within it and within the edge check", async () => {
    const options = request("pv-800-9", 9, 192, CHARTS.fine, false, 1, 20);
    const input = withSpots(await catalogueSignalInput({ ...options, lens: { catalogue: { kind: "pv-800-9", fast: true, values: { comaWaves: 2 } }, fNumber: 9 } as never }));
    const sites = partSites(WHOLE, input.nativeWidth, input.nativeHeight), exact = exactValues(input, sites);
    const one = gridDifference(input, sites, exact, 0.2, { exactGrid: catalogueExactGrid }), perSpot = gridDifference(input, sites, exact, 0.2, { exactGrid: catalogueExactGrid, spots: FOUR });
    const signal = createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid, spots: FOUR }), check = signal.grid.exact!;
    console.log(describeDifference("exact grid, one kernel for the spots", one) + "; " + describeDifference("one kernel per spot", perSpot) + `; edgeDifference ${check.value.edgeDifference.toExponential(2)}`);
    expect(one.ofPeak).toBeGreaterThan(1e-3);
    expect(perSpot.ofPeak).toBeLessThan(1e-4);
    // The edge check's figure now bounds the difference (it measures the grid's blend, the approximation left).
    expect(check.over).toBe(false);
    expect(check.value.edgeDifference).toBeGreaterThan(perSpot.ofPeak);
    // The spots share one grid: as many grid kernels as one spot's signal resolves, and every spot's lookups.
    for (const [x, y] of [[0, 0], [96, 64], [191, 127]] as const) signal.site(x, y);
    const single = createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid, queryOffsets: input.queryOffsets!.filter((_, k) => k % 4 === 0) });
    for (const [x, y] of [[0, 0], [96, 64], [191, 127]] as const) single.site(x, y);
    expect(signal.grid.resolved).toBeGreaterThanOrEqual(single.grid.resolved);
    expect(signal.grid.resolved).toBeLessThanOrEqual(2 * single.grid.resolved);
    expect(signal.lookups).toBe(4 * single.lookups);
  }, scaledTimeout(120_000));

  it("a window and a one-spot filter: the spots' sum reads the same values in a window as outside one, and one spot takes the plain grid", async () => {
    const input = withSpots(await catalogueSignalInput(request("pv-50-1.8", 1.8, 48, CHARTS.check64, false, 1, 3)));
    const a = createCatalogueLensSignal({ ...input, spots: FOUR }), b = createCatalogueLensSignal({ ...input, spots: FOUR });
    b.window(4, 4, 20, 12);
    for (const [x, y] of [[5, 5], [12, 8], [19, 11]] as const) expect(Object.is(a.site(x, y), b.site(x, y))).toBe(true);
    const one = { ...input, queryOffsets: [{ x: 0.4, y: 0, weight: 1 }] };
    // One spot: the plain grid with the kernel blended at the spot's point.
    expect(Object.is(createCatalogueLensSignal({ ...one, spots: { count: 1, combine: catalogueSpotSignals } }).site(10, 10), createCatalogueLensSignal({ ...one, kernelShift: { x: 0.4, y: 0 } }).site(10, 10))).toBe(true);
  }, scaledTimeout(60_000));
});

describe("#826: the veil with the filter against a brute-force reference", () => {
  it("a 48 × 32 frame, PV 50 1.8 f/1.8, check64: every native site within 1e-9, the frame mean within 1e-12", async () => {
    const g = glare("pv-50-1.8"), input = withSpots(await catalogueSignalInput(request("pv-50-1.8", 1.8, 48, CHARTS.check64, false, 1, 3)));
    const signal = createCatalogueLensSignal({ ...input, exactKernels: true, veil: { fraction: g, step: 1 } });
    // One signal per spot (one offset each): a lattice point then reads one material (no mixed spectrum).
    const spots = input.queryOffsets!.map((o) => ({ weight: o.weight, signal: createCatalogueLensSignal({ ...input, exactKernels: true, veil: { fraction: g, step: 1 },
      queryOffsets: [{ x: o.x, y: o.y, weight: 1 }] }) }));
    const mean = signal.veilMean!.radiance;
    const W = input.nativeWidth, H = input.nativeHeight;
    expect(signal.veilMean!.samples).toBe(W * H);
    mean.forEach((v, n) => {
      const want = spots.reduce((s, p) => s + p.weight * p.signal.veilMean!.radiance[n]!, 0);
      expect(Math.abs(v - want), `node ${n}`).toBeLessThanOrEqual(1e-12 * want);
    });
    let worst = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const want = spots.reduce((s, p) => s + p.weight * p.signal.veiled!(p.signal.site(x, y), x, y), 0);
      worst = Math.max(worst, Math.abs(signal.veiled!(signal.site(x, y), x, y) - want) / want);
    }
    console.log(`#826 brute force: largest relative difference ${worst.toExponential(2)} over ${W * H} sites`);
    expect(worst).toBeLessThanOrEqual(1e-9);
  }, scaledTimeout(120_000));
});

describe("#825: the assumption names the filter's spots", () => {
  it("adds the sentence only with spots", () => {
    const run = { columns: 5, rows: 5, resolved: 25, verificationRelativeDifference: 1e-4, subdivisions: 4 };
    expect(catalogueFastAssumptions({ ...run, spots: 4 })[1]!.explanation).toContain("With sensor.antiAliasing (#825) the filter's 4 spots join the aperture nodes");
    expect(catalogueFastAssumptions({ ...run, spots: 4 })[1]!.explanation).toContain("each site's one kernel serves all of them");
    // #907: an exact request (the exact grid's report) gives each spot its own kernel.
    const exact = { value: { kinkLines: 0, edgeDifference: 1e-5, tolerance: 1e-3 }, over: false, text: "" };
    expect(catalogueFastAssumptions({ ...run, spots: 4, exact })[1]!.explanation).toContain("each spot takes its own grid kernel (#907)");
    expect(catalogueFastAssumptions(run)[1]!.explanation).not.toContain("antiAliasing");
  });
});

describe.runIf(MEASURE)("#825: the recorded measurement of fast requests with the filter", () => {
  it("every site, whole 192 × 128 frames, both charts", async () => {
    const groups = MEASURE === "1" || MEASURE === "all" ? ["lenses", "values"] : MEASURE!.split(",");
    const phone = resolveSensorProfile("phone-50mp-stacked");
    type Case = { name: string; options: (scene: SimulateCaptureOptions["scene"]) => SimulateCaptureOptions };
    const cases: Case[] = [];
    if (groups.includes("lenses")) for (const entry of GENERIC_LENS_CATALOGUE) {
      const distance = entry.equivalentFocalLengthMm >= 380 ? 20 : 3;
      if (entry.set === "phone") {
        cases.push({ name: `${entry.lensId} f/${entry.widestFNumber} (phone sensor)`, options: (scene) => ({ ...request(entry.lensId, entry.widestFNumber, 192, scene, true, 1, distance),
          output: { width: 192, height: 144, format: "srgb-16", maximumPixels: 2 ** 27, region: { x: 0, y: 0, width: 16, height: 16 } }, sensor: { profile: phone, spectralStepNanometers: 50 },
          lens: { catalogue: { kind: entry.lensId, fast: true } } as never }) });
        continue;
      }
      for (const N of [...new Set([entry.widestFNumber, entry.narrowestFNumber])])
        cases.push({ name: `${entry.lensId} f/${N}`, options: (scene) => request(entry.lensId, N, 192, scene, true, 1, distance) });
    }
    if (groups.includes("values")) for (const [lensId, N, distance] of [["pv-800-9", 9, 20], ["pv-50-1.8", 1.8, 3]] as const)
      for (const [key, value] of Object.entries({ sphericalWaves: 2, comaWaves: 2, astigmatismWaves: 2, fieldCurvatureWaves: 2, axialColorWaves: 2, lateralColorFraction: 0.001 }))
        cases.push({ name: `${lensId} f/${N} ${key} ${value}`, options: (scene) => ({ ...request(lensId, N, 192, scene, true, 1, distance), lens: { catalogue: { kind: lensId, fast: true, values: { [key]: value } }, fNumber: N } as never }) });
    let worst = { ofPeak: 0, relative: 0, name: "" };
    for (const c of cases) {
      const t0 = performance.now(), inputs: CatalogueLensSignalInput[] = [];
      for (const scene of Object.values(CHARTS)) inputs.push(withSpots(await catalogueSignalInput(c.options(scene))));
      const sites = partSites(WHOLE, inputs[0]!.nativeWidth, inputs[0]!.nativeHeight), exact = exactValuesTogether(inputs, sites);
      Object.keys(CHARTS).forEach((chart, k) => {
        const d = gridDifference(inputs[k]!, sites, exact[k]!, 1 / 15);
        console.log(`MEASURE ${describeDifference(`${c.name} ${chart} (${inputs[k]!.nativeWidth} × ${inputs[k]!.nativeHeight})`, d)}${d.ofPeak > 2e-3 || d.relative > 0.03 ? " OVER" : ""}`);
        if (d.ofPeak > worst.ofPeak) worst = { ...worst, ofPeak: d.ofPeak, name: `${c.name} ${chart}` };
        worst.relative = Math.max(worst.relative, d.relative);
      });
      console.log(`MEASURE time ${c.name}: ${((performance.now() - t0) / 1000).toFixed(1)} s, load ${loadavg()[0]!.toFixed(1)}`);
    }
    console.log(`MEASURE largest: of peak ${worst.ofPeak.toExponential(2)} (${worst.name}), own value from P/15 ${(worst.relative * 100).toFixed(3)} %`);
  }, 86_400_000);
});
