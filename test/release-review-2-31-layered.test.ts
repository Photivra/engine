// SPDX-License-Identifier: Apache-2.0
/**
 * 2.31.0 release review, layered scene, pixel query, framing and point lights: #918, #922 to #926, #932.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prepareDisplayView, prepareLayeredChartScenes, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { preparedDisplayViewParts } from "../src/facade/simulate-display-view.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

// #922: the digest of a layered scene, read from a prepared display view (it forms the digest as simulateCapture does).
const request = (scene: LayeredChartScene): SimulateCaptureOptions => ({ scene, subjectDistanceM: 1, lens: { ideal: { focalLengthMm: 50 }, fNumber: 8, focusDistanceM: 1 } as never,
  sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 5 }, output: { width: 24, height: 16 }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } });
async function digestOf(scene: LayeredChartScene): Promise<string> {
  const prepared = await prepareDisplayView(request(scene), { gpu: "off" });
  const digest = preparedDisplayViewParts(prepared, "test")[0].context.sourceSha256;
  prepared.dispose();
  return digest;
}
/** Reflectance 0.2 everywhere, with `spike` at 437.5 nm only (between whole nanometers); `reversed` writes each sample's keys in the other order. */
const tabulated = (spike: number, reversed = false): unknown => ({ kind: "tabulated", samples: [[380, 0.2], [437.01, 0.2], [437.5, spike], [437.99, 0.2], [780, 0.2]].map(([w, value]) =>
  reversed ? { value, wavelengthNanometers: w } : { wavelengthNanometers: w, value }) });
const card = (reflectance: unknown = 0.4): LayeredChartScene["cards"][number] =>
  ({ distanceM: 0.8, centerU: 0, centerV: 0, width: 0.4, height: 0.3, scene: { preset: "uniform", reflectance } as never });

describe("#922: the layered digest tells tabulated spectra apart between whole nanometers", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });
  const where: [string, (spectrum: unknown) => LayeredChartScene][] = [
    ["a card's reflectance", (s): LayeredChartScene => ({ kind: "layered-chart", cards: [card(s)], backPlane: { distanceM: 3 } })],
    ["the back plane's reflectance", (s): LayeredChartScene => ({ kind: "layered-chart", cards: [card()], backPlane: { distanceM: 3, reflectance: s as never } })],
    ["a point light's spectrum", (s): LayeredChartScene => ({ kind: "layered-chart", cards: [card()], backPlane: { distanceM: 1.2,
      pointLights: { seed: 1, columns: 4, rows: 3, luminousIntensityCandela: 1e5, spectrum: { kind: "spectrum", spectrum: s } as never } } })]];
  for (const [name, scene] of where) {
    it(name, async () => {
      const flat = await digestOf(scene(tabulated(0.2)));
      expect(await digestOf(scene(tabulated(0.9)))).not.toBe(flat);
      // The samples' key order does not change it.
      expect(await digestOf(scene(tabulated(0.2, true)))).toBe(flat);
    }, scaledTimeout(60_000));
  }
});
