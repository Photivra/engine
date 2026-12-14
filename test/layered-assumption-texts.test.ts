// SPDX-License-Identifier: Apache-2.0
/**
 * 2.31.0 (size pass): three assumption texts of a layered capture are held in the preset's chunk (layered-chart-preset.ts) and read
 * by the layered setup once both chunks are loaded, and (release review) the end of the shaped-kernel refusal. Their texts are pinned
 * here whole, so a move between modules cannot change them.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prepareLayeredChartScenes, simulateCapture, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const scene: LayeredChartScene = { kind: "layered-chart", cards: [
  { distanceM: 1, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } },
  { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 } }],
backPlane: { distanceM: 4, reflectance: 0.5 } };
const request: SimulateCaptureOptions = { scene, subjectDistanceM: 2, lens: { catalogue: "pv-50-1.8", fNumber: 1.8, focusDistanceM: 2 } as never,
  sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 48, height: 32 }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } };

describe("layered capture: assumption texts held in the preset's chunk", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("raw.expectedSignal, lens.defocus and fast.lens.catalogue.catsEye read as in 2.30.0", async () => {
    const capture = await simulateCapture(request);
    const text = (id: string): string | undefined => capture.assumptions.find((a) => a.id === id)?.explanation;
    expect(text("raw.expectedSignal")).toBe("#751: each native site's expected photo electrons are the layered sum the provider answers the environment with, integrated per site against the site's channel " +
      "response over its query offsets, spectral nodes and temporal midpoints when the site is read: the same terms as the environment chain, formed in another order, so they " +
      "can differ in the last bits. The sensor stage is the native one with each site's own seeds. One site of each CFA phase ran the full chain: its readout was " +
      "reproduced bit for bit and its electrons agreed within the tolerance.");
    expect(text("lens.defocus")).toBe("A layered chart scene implies lens.defocus { model: \"geometric-disc\" }: each surface is blurred by the thin-lens disc of its own distance.");
    expect(text("fast.lens.catalogue.catsEye")).toBe("Fast: the lens's bokeh leaves out its cat's eye (the pupil clipped by field position), so each surface's kernel is the axis kernel everywhere; the exact method " +
      "(fast: false, the default for DNG, JPEG and PNG) shapes it at each field zone.");
  }, scaledTimeout(120_000));

  it("the shaped-kernel refusal reads as in 2.30.0", async () => {
    // A shaped kernel of thousands of sites (layered-scene-wiring.test.ts): 0.5 µm sites at f/1.4, focused at 0.6 m, seven blades.
    await expect(simulateCapture({ ...request, lens: { ideal: { focalLengthMm: 50 }, fNumber: 1.4, focusDistanceM: 0.6, defocus: { model: "geometric-disc", blades: { count: 7 } } } as never,
      sensor: { pixelPitchMicrometers: 0.5, spectralStepNanometers: 40 } })).rejects.toThrow(new RegExp("^lens\\.defocus: a surface's blur needs a kernel radius of \\d+ sites; at card " +
      "edges the layered sum takes at most 128 for a shaped kernel \\(LAYERED_CHART_LIMITS\\.maximumEdgeKernelRadiusSites\\)\\. Reduce the defocus or the f-number's aperture\\.$"));
  }, scaledTimeout(60_000));
});
