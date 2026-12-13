// SPDX-License-Identifier: Apache-2.0
/**
 * #825: the catalogue lens's field grid with `sensor.antiAliasing`. The capture passes the filter's spots joined to the box aperture's
 * nodes as query offsets (each aperture node o and spot s as one offset o − s/p, weight w_s/N²). The reference is each offset's own
 * exact kernels and tap points (`exactKernels` with offsets), the exact method's sum. The bounds are the field grid's: on an exact
 * request (20 cells, kink lines) 1e-3 of the peak at every site and 0.5 % of a site's own value from 0.2 of the peak; on a fast request
 * (4 cells) 2e-3 of the peak and 3 % from 1/15 of the peak.
 *
 * #826: the veiling glare (`lens.catalogue.flare`) with the filter. Each case of the bounds also reads the veiled values, (1 − g)·μ +
 * g·Σ A_c·Ē, the exact request's frame mean over every site's lattice point and the fast request's over every n-th. A brute-force
 * reference on a small frame splits the filter into its spots: one signal per spot, each without mixed lattice points, summed with the
 * spots' weights.
 */
import { afterEach, describe, expect, it } from "vitest";
import { resolveGenericLens, type SimulateCaptureOptions } from "../src/index.js";
import { catalogueFastAssumptions, createCatalogueLensSignal, setCatalogueLensSignalTestHook, type CatalogueLensSignalInput } from "../src/facade/catalogue-lens-signal.js";
import { catalogueExactGrid } from "../src/facade/catalogue-lens-grid-exact.js";
import { genericLensVeilStep } from "../src/equipment/generic-lens-framing.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { catalogueSignalInput, describeDifference, exactValuesTogether, gridDifference, partSites, type SitePart } from "./helpers/catalogue-grid-bound.js";

afterEach(() => setCatalogueLensSignalTestHook(undefined));

const CHARTS = {
  fine: { preset: "checkerboard" as const, squaresAcross: 256, darkReflectance: 0.05, lightReflectance: 0.6 },
  check64: { preset: "checkerboard" as const, squaresAcross: 64, darkReflectance: 0.02, lightReflectance: 0.9 }
};
/** A full frame W pixels wide; a 16 × 16 region renders it (the grid's input is the frame's). */
function request(lensId: string, fNumber: number, W: number, scene: SimulateCaptureOptions["scene"], fast: boolean, box: number, subjectDistanceM: number): SimulateCaptureOptions {
  return { scene, subjectDistanceM, fast, output: { width: W, height: W * 2 / 3, format: "srgb-16", maximumPixels: 2 ** 27, region: { x: 0, y: 0, width: 16, height: 16 } },
    sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50, ...(box > 1 ? { pixelAperture: { kind: "box", samplesPerAxis: box } } : {}) } as never,
    lens: { catalogue: { kind: lensId, fast: true }, fNumber } as never, exposure: { mode: "manual", shutterSeconds: (fNumber / 8) ** 2 / 125, iso: 100 } };
}
/** The default four-spot filter's spots (± half a site each way, weight 1/4 each) joined to the input's aperture nodes. */
function withSpots(input: CatalogueLensSignalInput): CatalogueLensSignalInput {
  const nodes = input.queryOffsets ?? [{ x: 0, y: 0, weight: 1 }], h = 0.5;
  return { ...input, queryOffsets: nodes.flatMap((o) => [[-h, -h], [h, -h], [-h, h], [h, h]].map(([sx, sy]) => ({ x: o.x - sx!, y: o.y - sy!, weight: o.weight * 0.25 }))) };
}
const WHOLE: SitePart[] = [{ x0: 0, y0: 0, x1: 1 << 20, y1: 1 << 20 }];
/** Native columns 560 to 612 and rows 100 to 140 of a 768 × 512 frame (as in the exact-grid tests). */
const PARTS_768: SitePart[] = [{ x0: 560, y0: 0, x1: 613, y1: 1 << 20 }, { x0: 0, y0: 100, x1: 1 << 20, y1: 141 }];

/** The lens's veiling-glare fraction g (#632). */
const glare = (lensId: string): number => resolveGenericLens({ lensId, activeImagingArea: { widthMm: 36, heightMm: 24 } }).character.strayLight.veilingGlareFraction;
/** #826: the veiled values of `input` (grid or, with `exact`, the exact values given) against the exact request's veiled values, in the bound's form. */
function veiledDifference(input: CatalogueLensSignalInput, g: number, fast: boolean, change: Partial<CatalogueLensSignalInput>, sites: Int32Array, exactVeiled: Float64Array,
  floor: number): { ofPeak: number; relative: number; samples: number } {
  const W = input.nativeWidth, H = input.nativeHeight, grid = createCatalogueLensSignal({ ...input, ...change, veil: { fraction: g, step: genericLensVeilStep(W, H, fast) } });
  let peak = 0, worst = 0, relative = 0;
  for (const e of exactVeiled) peak = Math.max(peak, e);
  for (let i = 0; i < sites.length; i++) {
    const x = sites[i]! % W, y = Math.floor(sites[i]! / W), e = exactVeiled[i]!, d = Math.abs(grid.veiled!(grid.site(x, y), x, y) - e);
    worst = Math.max(worst, d);
    if (e >= floor * peak) relative = Math.max(relative, d / e);
  }
  return { ofPeak: worst / peak, relative, samples: grid.veilMean!.samples };
}

async function bound(lensId: string, fNumber: number, distance: number, W: number, box: number, parts: SitePart[]): Promise<void> {
  const exactInputs: CatalogueLensSignalInput[] = [], fastInputs: CatalogueLensSignalInput[] = [];
  for (const chart of Object.values(CHARTS)) {
    exactInputs.push(withSpots(await catalogueSignalInput(request(lensId, fNumber, W, chart, false, box, distance))));
    fastInputs.push(withSpots(await catalogueSignalInput(request(lensId, fNumber, W, chart, true, box, distance))));
  }
  const sites = partSites(parts, exactInputs[0]!.nativeWidth, exactInputs[0]!.nativeHeight), exact = exactValuesTogether(exactInputs, sites);
  Object.keys(CHARTS).forEach((chart, k) => {
    const name = `${lensId} f/${fNumber} ${W} box ${box} ${chart}`;
    const de = gridDifference(exactInputs[k]!, sites, exact[k]!, 0.2, { exactGrid: catalogueExactGrid }), df = gridDifference(fastInputs[k]!, sites, exact[k]!, 1 / 15);
    console.log(describeDifference(name + " exact", de));
    console.log(describeDifference(name + " fast", df));
    expect(de.ofPeak, name + " exact").toBeLessThanOrEqual(1e-3);
    expect(de.relative, name + " exact").toBeLessThanOrEqual(0.005);
    expect(df.ofPeak, name + " fast").toBeLessThanOrEqual(2e-3);
    expect(df.relative, name + " fast").toBeLessThanOrEqual(0.03);
    if (box > 1) return; // the veil is refused with the box pixel aperture (#632)
    // #826: with the veil; the exact request's frame mean reads every site.
    const e = exactInputs[k]!, exactSignal = createCatalogueLensSignal({ ...e, exactKernels: true, veil: { fraction: glare(lensId), step: 1 } }), We = e.nativeWidth;
    const exactVeiled = exact[k]!.map((v, i) => exactSignal.veiled!(v, sites[i]! % We, Math.floor(sites[i]! / We)));
    const ve = veiledDifference(e, glare(lensId), false, { exactGrid: catalogueExactGrid }, sites, exactVeiled, 0.2), vf = veiledDifference(fastInputs[k]!, glare(lensId), true, {}, sites, exactVeiled, 1 / 15);
    console.log(`${name} veiled (g ${glare(lensId)}): exact ${ve.ofPeak.toExponential(2)} of peak, ${(ve.relative * 100).toFixed(3)} %; ` +
      `fast (${vf.samples} mean points) ${vf.ofPeak.toExponential(2)}, ${(vf.relative * 100).toFixed(3)} %`);
    expect(ve.ofPeak, name + " veiled exact").toBeLessThanOrEqual(1e-3);
    expect(ve.relative, name + " veiled exact").toBeLessThanOrEqual(0.005);
    expect(vf.ofPeak, name + " veiled fast").toBeLessThanOrEqual(2e-3);
    expect(vf.relative, name + " veiled fast").toBeLessThanOrEqual(0.03);
  });
}

describe("#825: exact kernels with query offsets", () => {
  it("sum each offset's own kernels and tap points: offsets two sites apart equal the plain exact values there", async () => {
    const input = await catalogueSignalInput(request("pv-50-1.8", 1.8, 96, CHARTS.check64, false, 1, 3));
    expect(input.queryOffsets).toBeUndefined();
    const plain = createCatalogueLensSignal({ ...input, exactKernels: true });
    const shifted = createCatalogueLensSignal({ ...input, exactKernels: true, queryOffsets: [{ x: 2, y: 0, weight: 0.25 }, { x: 0, y: -2, weight: 0.75 }] });
    for (const [x, y] of [[10, 10], [47, 30], [80, 50]] as const) {
      const want = 0.25 * plain.site(x + 2, y) + 0.75 * plain.site(x, y - 2);
      expect(Math.abs(shifted.site(x, y) - want), `(${x}, ${y})`).toBeLessThanOrEqual(1e-12 * want);
    }
  }, scaledTimeout(60_000));
});

describe("#825, #826: the field grid with the filter's spots holds the bounds against each offset's exact kernels, with and without the veil", () => {
  it("whole 192 × 128 frames, PV 50 1.8 f/1.8, PV 15 2.8 Fisheye f/2.8 and PV 800 9 f/9 at 20 m, both charts", async () => {
    for (const [lensId, fNumber, distance] of [["pv-50-1.8", 1.8, 3], ["pv-15-2.8-fisheye-pro", 2.8, 3], ["pv-800-9", 9, 20]] as const)
      await bound(lensId, fNumber, distance, 192, 1, WHOLE);
  }, scaledTimeout(300_000));

  it("with the box pixel aperture (2 × 2 nodes): whole 192 × 128 frames, PV 50 1.8 f/1.8, both charts", async () => {
    await bound("pv-50-1.8", 1.8, 3, 192, 2, WHOLE);
  }, scaledTimeout(300_000));

  it("768 × 512, the stated parts, PV 50 1.8 f/1.8, both charts", async () => {
    await bound("pv-50-1.8", 1.8, 3, 768, 1, PARTS_768);
  }, scaledTimeout(300_000));
});

describe("#826: the veil with the filter against a brute-force reference", () => {
  it("a 48 × 32 frame, PV 50 1.8 f/1.8, check64: every native site within 1e-9, the frame mean within 1e-12", async () => {
    const g = glare("pv-50-1.8"), input = withSpots(await catalogueSignalInput(request("pv-50-1.8", 1.8, 48, CHARTS.check64, false, 1, 3)));
    const signal = createCatalogueLensSignal({ ...input, exactKernels: true, veil: { fraction: g, step: 1 } });
    // One signal per spot: a second node of weight 0 keeps the offset path; a lattice point then reads one material (no mixed spectrum).
    const spots = input.queryOffsets!.map((o) => ({ weight: o.weight, signal: createCatalogueLensSignal({ ...input, exactKernels: true, veil: { fraction: g, step: 1 },
      queryOffsets: [{ x: o.x, y: o.y, weight: 1 }, { x: o.x, y: o.y, weight: 0 }] }) }));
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
    expect(catalogueFastAssumptions(run)[1]!.explanation).not.toContain("antiAliasing");
  });
});
