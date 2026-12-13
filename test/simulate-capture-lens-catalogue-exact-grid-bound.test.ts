// SPDX-License-Identifier: Apache-2.0
/**
 * #855: the field grid of an exact request (`fast: false` with `lens.catalogue.fast`) against each site's exact kernels, at every site
 * of the parts where whole-frame runs put the largest difference (docs/LENS_CATALOGUE.md, "Accuracy against the exact method"). The
 * bound: at every site at most 1e-3 of the peak P of the sites read, hence at most 0.5 % of a site's own value at the sites at or
 * above 0.2 × P. Split from test/simulate-capture-lens-catalogue-exact-grid.test.ts: one test per f-number and lateralColorFraction
 * value, and one per lens at its own values; every case is whole.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SimulateCaptureOptions } from "../src/index.js";
import { createCatalogueLensSignal, setCatalogueLensSignalTestHook } from "../src/facade/catalogue-lens-signal.js";
import { CATALOGUE_EXACT_GRID_TOLERANCE, catalogueExactGrid } from "../src/facade/catalogue-lens-grid-exact.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { catalogueSignalInput, describeDifference, exactValues, gridDifference, partSites, type SitePart } from "./helpers/catalogue-grid-bound.js";

// The recorded measurement only: the exact kernels do not depend on the scene, so the second chart's exact pass reads each site's kernels from
// a small memo of the last ones resolved (the two inputs of one case build equal profiles). Without MEASURE the module is the real one.
vi.mock("../src/optics/lens-psf-profile.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/optics/lens-psf-profile.js")>();
  if (!process.env.PHOTIVRA_EXACT_GRID_MEASURE) return original;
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

const SCENES = {
  fine: { preset: "checkerboard" as const, squaresAcross: 256, darkReflectance: 0.05, lightReflectance: 0.6 },
  check64: { preset: "checkerboard" as const, squaresAcross: 64, darkReflectance: 0.02, lightReflectance: 0.9 }
};
/** A full frame (36 × 24 mm) W pixels wide, an exact request with the lens's field grid; a 16 × 16 region renders it (the grid's input is the frame's). */
function exactRequest(lensId: string, fNumber: number, W: number, scene: SimulateCaptureOptions["scene"], values?: Record<string, number>, subjectDistanceM = 3): SimulateCaptureOptions {
  return { scene, subjectDistanceM, fast: false, output: { width: W, height: W * 2 / 3, format: "srgb-16", maximumPixels: 2 ** 27, region: { x: 0, y: 0, width: 16, height: 16 } },
    sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50 }, lens: { catalogue: { kind: lensId, ...(values ? { values } : {}), fast: true }, fNumber } as never,
    exposure: { mode: "manual", shutterSeconds: (fNumber / 8) ** 2 / 125, iso: 100 } };
}
/** Native columns 560 to 612 and rows 100 to 140 of a 768 × 512 frame: the lines where the 2.30.0 grid's largest differences lay. */
const PARTS_768: SitePart[] = [{ x0: 560, y0: 0, x1: 613, y1: 1 << 20 }, { x0: 0, y0: 100, x1: 1 << 20, y1: 141 }];

/** The capture's own grid (20 cells) and, with the exact-grid chunk the capture passes on an exact request, the grid with the kink lines. */
async function bound(name: string, options: SimulateCaptureOptions, parts: SitePart[]): Promise<void> {
  const input = await catalogueSignalInput(options), sites = partSites(parts, input.nativeWidth, input.nativeHeight), exact = exactValues(input, sites);
  for (const [grid, change] of [["", {}], [", kink lines", { exactGrid: catalogueExactGrid }]] as const) {
    const d = gridDifference(input, sites, exact, 0.2, change);
    console.log(describeDifference(name + grid, d));
    expect(d.ofPeak, name + grid).toBeLessThanOrEqual(1e-3);
    expect(d.relative, name + grid).toBeLessThanOrEqual(0.005);
  }
  // C0.3: no case of the bound is over the edge check's tolerance.
  const check = createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid }).grid.exact!;
  expect(check.over, name).toBe(false);
  expect(check.value.edgeDifference, name).toBeLessThanOrEqual(CATALOGUE_EXACT_GRID_TOLERANCE);
}


describe("#855: the exact requests' field grid holds 1e-3 of the peak at every site of the stated parts", () => {
  for (const fNumber of [1.8, 4]) for (const value of [0.0008, 0.0009, 0.001])
    it(`PV 50 1.8 at f/${fNumber}, lateralColorFraction ${value}, both charts`, async () => {
      for (const [scene, chart] of Object.entries(SCENES))
        await bound(`pv-50-1.8 f/${fNumber} lateralColorFraction ${value} ${scene}`, exactRequest("pv-50-1.8", fNumber, 768, chart, { lateralColorFraction: value }), PARTS_768);
    }, scaledTimeout(100_000));

  // PV 800 9 took over 60 s under coverage with both charts: one test per chart, each half of the lens's time.
  for (const [scene, chart] of Object.entries(SCENES))
    it(`PV 800 9 at f/9, its own values, ${scene}`, async () => {
      await bound(`pv-800-9 f/9 own values ${scene}`, exactRequest("pv-800-9", 9, 768, chart, undefined, 20), PARTS_768);
    }, scaledTimeout(75_000));
  it("PV 20 2 at f/2, its own values, both charts", async () => {
    for (const [scene, chart] of Object.entries(SCENES))
      await bound(`pv-20-2 f/2 own values ${scene}`, exactRequest("pv-20-2", 2, 768, chart, undefined, 3), PARTS_768);
  }, scaledTimeout(150_000));
});
