// SPDX-License-Identifier: Apache-2.0
/**
 * #855: the field grid of an exact request (`fast: false` with `lens.catalogue.fast`) against each site's exact kernels, at every site
 * of the parts where whole-frame runs put the largest difference (docs/LENS_CATALOGUE.md, "Accuracy against the exact method"). The
 * bound: at every site at most 1e-3 of the peak P of the sites read, hence at most 0.5 % of a site's own value at the sites at or
 * above 0.2 × P.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { SimulateCaptureOptions } from "../src/index.js";
import { setCatalogueLensSignalTestHook } from "../src/facade/catalogue-lens-signal.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { catalogueSignalInput, describeDifference, exactValues, gridDifference, partSites, type SitePart } from "./helpers/catalogue-grid-bound.js";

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

async function bound(name: string, options: SimulateCaptureOptions, parts: SitePart[]): Promise<void> {
  const input = await catalogueSignalInput(options), sites = partSites(parts, input.nativeWidth, input.nativeHeight);
  const d = gridDifference(input, sites, exactValues(input, sites), 0.2);
  console.log(describeDifference(name, d));
  expect(d.ofPeak, name).toBeLessThanOrEqual(1e-3);
  expect(d.relative, name).toBeLessThanOrEqual(0.005);
}

describe("#855: the exact requests' field grid holds 1e-3 of the peak at every site of the stated parts", () => {
  for (const fNumber of [1.8, 4]) it(`PV 50 1.8 at f/${fNumber}, lateralColorFraction 0.0008, 0.0009 and 0.001, both charts`, async () => {
    for (const value of [0.0008, 0.0009, 0.001]) for (const [scene, chart] of Object.entries(SCENES))
      await bound(`pv-50-1.8 f/${fNumber} lateralColorFraction ${value} ${scene}`, exactRequest("pv-50-1.8", fNumber, 768, chart, { lateralColorFraction: value }), PARTS_768);
  }, scaledTimeout(300_000));

  it("PV 800 9 at f/9 and PV 20 2 at f/2, their own values, both charts", async () => {
    for (const [lensId, fNumber, distance] of [["pv-800-9", 9, 20], ["pv-20-2", 2, 3]] as const) for (const [scene, chart] of Object.entries(SCENES))
      await bound(`${lensId} f/${fNumber} own values ${scene}`, exactRequest(lensId, fNumber, 768, chart, undefined, distance), PARTS_768);
  }, scaledTimeout(300_000));
});
