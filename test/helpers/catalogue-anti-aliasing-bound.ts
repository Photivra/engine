// SPDX-License-Identifier: Apache-2.0
/**
 * #825, #826: the fast grid with the anti-aliasing filter's spots against each offset's exact kernels, and the veiled values (#826), at
 * every site of stated parts of a frame: the bound of test/simulate-capture-lens-catalogue-anti-aliasing.test.ts and of its
 * whole-frame cases in test/simulate-capture-lens-catalogue-anti-aliasing-frames.test.ts. A part is compared with its own peak, which
 * is at most the frame's, so a frame cut into parts that each hold the bound holds it too.
 */
import { expect } from "vitest";
import { resolveGenericLens, type SimulateCaptureOptions } from "../../src/index.js";
import { createCatalogueLensSignal, type CatalogueLensSignalInput } from "../../src/facade/catalogue-lens-signal.js";
import { genericLensVeilStep } from "../../src/equipment/generic-lens-framing.js";
import { catalogueSignalInput, describeDifference, exactValuesTogether, gridDifference, partSites, type SitePart } from "./catalogue-grid-bound.js";

export const CHARTS = {
  fine: { preset: "checkerboard" as const, squaresAcross: 256, darkReflectance: 0.05, lightReflectance: 0.6 },
  check64: { preset: "checkerboard" as const, squaresAcross: 64, darkReflectance: 0.02, lightReflectance: 0.9 }
};
/** A full frame W pixels wide; a 16 × 16 region renders it (the grid's input is the frame's). */
export function request(lensId: string, fNumber: number, W: number, scene: SimulateCaptureOptions["scene"], fast: boolean, box: number, subjectDistanceM: number): SimulateCaptureOptions {
  return { scene, subjectDistanceM, fast, output: { width: W, height: W * 2 / 3, format: "srgb-16", maximumPixels: 2 ** 27, region: { x: 0, y: 0, width: 16, height: 16 } },
    sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50, ...(box > 1 ? { pixelAperture: { kind: "box", samplesPerAxis: box } } : {}) } as never,
    lens: { catalogue: { kind: lensId, fast: true }, fNumber } as never, exposure: { mode: "manual", shutterSeconds: (fNumber / 8) ** 2 / 125, iso: 100 } };
}
/** The default four-spot filter's spots (± half a site each way, weight 1/4 each) joined to the input's aperture nodes. */
export function withSpots(input: CatalogueLensSignalInput): CatalogueLensSignalInput {
  const nodes = input.queryOffsets ?? [{ x: 0, y: 0, weight: 1 }], h = 0.5;
  return { ...input, queryOffsets: nodes.flatMap((o) => [[-h, -h], [h, -h], [-h, h], [h, h]].map(([sx, sy]) => ({ x: o.x - sx!, y: o.y - sy!, weight: o.weight * 0.25 }))) };
}
export const WHOLE: SitePart[] = [{ x0: 0, y0: 0, x1: 1 << 20, y1: 1 << 20 }];
/** Native columns 560 to 612 and rows 100 to 140 of a 768 × 512 frame (as in the exact-grid tests). */
export const PARTS_768: SitePart[] = [{ x0: 560, y0: 0, x1: 613, y1: 1 << 20 }, { x0: 0, y0: 100, x1: 1 << 20, y1: 141 }];

/** The lens's veiling-glare fraction g (#632). */
export const glare = (lensId: string): number => resolveGenericLens({ lensId, activeImagingArea: { widthMm: 36, heightMm: 24 } }).character.strayLight.veilingGlareFraction;
/** #826: the grid's veiled values (`input` with `change`, the veil step of the request) against the exact request's veiled values, in the bound's form. */
export function veiledDifference(input: CatalogueLensSignalInput, g: number, fast: boolean, change: Partial<CatalogueLensSignalInput>, sites: Int32Array, exactVeiled: Float64Array,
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

/**
 * The fast request's 4-cell grid with the filter's spots against each offset's exact kernels at every site of `parts`, both charts; without
 * the box aperture also the veiled values (#826) against the exact request's (each spot's exact kernels, the frame mean over every site).
 */
export async function bound(lensId: string, fNumber: number, distance: number, W: number, box: number, parts: SitePart[]): Promise<void> {
  const inputs: CatalogueLensSignalInput[] = [];
  for (const chart of Object.values(CHARTS)) inputs.push(withSpots(await catalogueSignalInput(request(lensId, fNumber, W, chart, true, box, distance))));
  const sites = partSites(parts, inputs[0]!.nativeWidth, inputs[0]!.nativeHeight), exact = exactValuesTogether(inputs, sites);
  Object.keys(CHARTS).forEach((chart, k) => {
    const name = `${lensId} f/${fNumber} ${W} box ${box} ${chart}`, input = inputs[k]!, d = gridDifference(input, sites, exact[k]!, 1 / 15);
    const peak = exact[k]!.reduce((p, e) => Math.max(p, e), 0);
    // The absolute figures, so that parts of a frame can be compared with the whole frame's (its peak and largest difference are the parts' largest).
    console.log(describeDifference(name + " fast", d) + `; peak ${peak.toExponential(6)}, largest difference ${(d.ofPeak * peak).toExponential(6)}`);
    expect(d.ofPeak, name).toBeLessThanOrEqual(2e-3);
    expect(d.relative, name).toBeLessThanOrEqual(0.03);
    if (box > 1) return; // the veil is refused with the box pixel aperture (#632)
    const g = glare(lensId), exactSignal = createCatalogueLensSignal({ ...input, exactKernels: true, veil: { fraction: g, step: 1 } }), Wn = input.nativeWidth;
    const exactVeiled = exact[k]!.map((v, i) => exactSignal.veiled!(v, sites[i]! % Wn, Math.floor(sites[i]! / Wn)));
    const v = veiledDifference(input, g, true, {}, sites, exactVeiled, 1 / 15);
    const veiledPeak = exactVeiled.reduce((p, e) => Math.max(p, e), 0);
    console.log(`${name} veiled (g ${g}, ${v.samples} mean points): ${v.ofPeak.toExponential(2)} of peak, ${(v.relative * 100).toFixed(3)} %; peak ` +
      `${veiledPeak.toExponential(6)}, largest difference ${(v.ofPeak * veiledPeak).toExponential(6)}`);
    expect(v.ofPeak, name + " veiled").toBeLessThanOrEqual(2e-3);
    expect(v.relative, name + " veiled").toBeLessThanOrEqual(0.03);
  });
}
