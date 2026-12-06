// SPDX-License-Identifier: Apache-2.0
/**
 * #807 (2.30.0, group P1): the display view of a layered scene, faster with the same sums.
 *
 * 1. A site whose lattice points all see one surface reads that surface's single-plane input. From 2.30.0 it applies the
 *    surface's defocus kernel by runs after the in-focus signal (#564's path, from the pre-integrated spectral radiance of #653)
 *    instead of as (2R + 1)² combined taps per node: the same sum regrouped. Every site's expected electrons equal the combined
 *    taps' within the equivalence tolerance (1e-9 relative, test/helpers/view-equivalence.ts), for the disc and a shaped kernel,
 *    with and without diffraction and the pixel aperture, and with the preset's point lights.
 * 2. The sum S is kept in tiles of 8 lattice points a side (was 32): each value depends only on its point, so a region of the
 *    view equals the same pixels of the whole view bit for bit.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prepareDisplayView, prepareLayeredChartScenes, resolveLayeredChartPreset, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { simulateDisplayViewWithInternals } from "../src/facade/simulate-display-view.js";
import { createDisplayViewExpectedSignal, type DisplayViewExpectedSignalInput } from "../src/facade/expected-signal.js";
import type { LayeredSceneLayer } from "../src/facade/layered-scene-signal.js";
import { convolveSiteKernels } from "../src/optics/defocus-disc-kernel.js";
import { expectRegionEqualsWhole, expectSiteElectronsEquivalent } from "./helpers/view-equivalence.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const exposure = { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } as const;
const scene: LayeredChartScene = { kind: "layered-chart", cards: [
  { distanceM: 1.6, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } },
  { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 } }],
backPlane: { distanceM: 3, reflectance: 0.5 } };
const options = (extra: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ scene, subjectDistanceM: 2, lens: { focalLengthMm: 50, fNumber: 8, focusDistanceM: 2 },
  sensor: { pixelPitchMicrometers: 6, spectralStepNanometers: 40 }, output: { width: 48, height: 32 }, exposure, ...extra });

/** The single-plane input of 2.29.0: each node's diffraction kernel convolved with the surface's kernel (or the kernel alone), as taps. */
function combinedTaps(layer: LayeredSceneLayer, input: DisplayViewExpectedSignalInput): DisplayViewExpectedSignalInput {
  const kernel = layer.kernel!, Rd = input.kernels!.radius;
  const perNode = input.kernels!.perNode.map((k) => (Rd > 0 ? convolveSiteKernels(k, Rd, kernel.weights, kernel.radius) : kernel.weights));
  const rest: DisplayViewExpectedSignalInput = { ...input, kernels: { radius: kernel.radius + Rd, perNode } };
  delete (rest as { largeKernel?: unknown }).largeKernel;
  delete (rest as { inFocusPerTap?: unknown }).inFocusPerTap;
  return rest;
}

describe("#807: the layered display view's single-surface sites by runs", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("every site of each surface's single-plane input equals its combined taps within 1e-9 relative", async () => {
    const cases: { name: string; options: SimulateCaptureOptions }[] = [
      { name: "disc", options: options() },
      { name: "disc, diffraction, pixel aperture", options: options({ lens: { focalLengthMm: 50, fNumber: 8, focusDistanceM: 2, diffraction: "circular-aperture" },
        sensor: { pixelPitchMicrometers: 6, spectralStepNanometers: 40, pixelAperture: { kind: "box", samplesPerAxis: 2 } } }) },
      { name: "seven blades", options: options({ lens: { focalLengthMm: 50, fNumber: 8, focusDistanceM: 2, defocus: { model: "geometric-disc", blades: { count: 7 } } } }) },
      { name: "the preset with point lights", options: { ...options(), subjectDistanceM: 1, lens: { focalLengthMm: 50, fNumber: 4, focusDistanceM: 1 },
        scene: resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, aspect: 2 / 3, pointLights: true }), output: { width: 96, height: 64 } } }];
    for (const c of cases) {
      const { setup } = await simulateDisplayViewWithInternals(c.options, { width: 12, height: 8, samplesPerAxis: 1 });
      const layers = (setup.gpu as unknown as { layered?: { layers: readonly LayeredSceneLayer[] } }).layered!.layers;
      let compared = 0;
      for (const layer of layers) {
        const input = layer.signalInput!;
        if (!layer.kernel) { expect(input.largeKernel, c.name).toBeUndefined(); continue; }
        expect(input.largeKernel?.radius, c.name).toBe(layer.kernel.radius);
        const runs = createDisplayViewExpectedSignal(input), taps = createDisplayViewExpectedSignal(combinedTaps(layer, input));
        taps.window(0, 0, input.nativeWidth, input.nativeHeight);
        expectSiteElectronsEquivalent(runs, taps, { x0: 0, y0: 0, x1: input.nativeWidth, y1: input.nativeHeight });
        compared++;
      }
      expect(compared, c.name).toBeGreaterThanOrEqual(2);
    }
  }, scaledTimeout(120_000));

  it("a region equals the same pixels of the whole view bit for bit (the sum's tiles of 8 points)", async () => {
    const prepared = await prepareDisplayView(options({ lens: { focalLengthMm: 50, fNumber: 4, focusDistanceM: 2 },
      sensor: { pixelPitchMicrometers: 6, spectralStepNanometers: 40, pixelAperture: { kind: "box", samplesPerAxis: 2 } } }), { gpu: "off" });
    const whole = await prepared.render({ width: 24, height: 16 }), region = { x: 5, y: 3, width: 9, height: 7 };
    const part = await prepared.render({ width: 24, height: 16, region });
    expectRegionEqualsWhole(whole.image.samples, { x: 0, y: 0, width: 24, height: 16 }, part.image.samples, region);
  }, scaledTimeout(120_000));
});
