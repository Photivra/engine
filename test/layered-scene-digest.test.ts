// SPDX-License-Identifier: Apache-2.0
/**
 * #833 (2.31.0): a layered chart scene's `scene.sourceSha256` is taken from the resolved scene (the values that reach the render),
 * in a fixed key order, not from the caller's object. Fields the scene accepts and ignores (the preset's derived `depthLabelText`
 * and `starCenter`) and defaults written out do not change it; a change that renders differently does.
 *
 * The digest is read from a prepared display view (`prepareDisplayView` forms it as `simulateCapture` does, before any render).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prepareDisplayView, prepareLayeredChartScenes, resolveLayeredChartPreset, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { preparedDisplayViewParts } from "../src/facade/simulate-display-view.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const request = (scene: LayeredChartScene): SimulateCaptureOptions => ({ scene, subjectDistanceM: 1, lens: { ideal: { focalLengthMm: 50 }, fNumber: 8, focusDistanceM: 1 } as never,
  sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } });
async function digestOf(scene: LayeredChartScene): Promise<string> {
  const prepared = await prepareDisplayView(request(scene), { gpu: "off" });
  const digest = preparedDisplayViewParts(prepared, "test")[0].context.sourceSha256;
  prepared.dispose();
  return digest;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A scene written with every default omitted. */
const bare: LayeredChartScene = { kind: "layered-chart", cards: [
  { distanceM: 0.8, centerU: -0.4, centerV: 0, width: 0.6, height: 0.4, scene: { preset: "siemens-star" } },
  { distanceM: 1.2, centerU: 0.3, centerV: 0.1, width: 0.7, height: 0.5, scene: { preset: "slanted-edge" }, depthLabel: true }],
  backPlane: { distanceM: 3, pointLights: { seed: 7, columns: 4, rows: 3, luminousIntensityCandela: 50 } } };

describe("#833: the layered digest is the resolved scene's", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("gives a preset scene one digest with and without the derived depthLabelText and starCenter", async () => {
    const preset = resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, aspect: 2 / 3 });
    expect(preset.cards.every((card) => card.depthLabelText !== undefined && card.starCenter !== undefined)).toBe(true);
    const stripped: LayeredChartScene = { ...preset, cards: preset.cards.map(({ depthLabelText: _text, starCenter: _star, ...card }) => card) };
    expect(await digestOf(stripped)).toBe(await digestOf(preset));
  }, scaledTimeout(60_000));

  it("gives a scene with its defaults written out the digest of the scene without them", async () => {
    const written = clone(bare) as unknown as { cards: Record<string, unknown>[]; backPlane: Record<string, unknown> & { pointLights: Record<string, unknown> } };
    written.cards[0] = { ...written.cards[0], depthLabel: false, border: false, scene: { preset: "siemens-star", cycles: 36 } };
    written.cards[1] = { ...written.cards[1], border: false };
    written.backPlane.reflectance = 0.18;
    written.backPlane.pointLights = { ...written.backPlane.pointLights, jitter: 0.5, spectrum: { kind: "cie-a" } };
    const other = clone(written);
    other.backPlane.pointLights.spectrum = "cie-a";
    const base = await digestOf(bare);
    expect(await digestOf(written as unknown as LayeredChartScene)).toBe(base);
    expect(await digestOf(other as unknown as LayeredChartScene)).toBe(base);
  }, scaledTimeout(60_000));

  it("gives scenes that render differently different digests", async () => {
    const base = await digestOf(bare), seen = new Set([base]);
    const changes: ((s: LayeredChartScene & { cards: Record<string, unknown>[]; backPlane: { pointLights: Record<string, unknown> } & Record<string, unknown> }) => void)[] = [
      (s) => { s.cards[0]!.distanceM = 0.81; },
      (s) => { s.cards[0]!.centerU = -0.39; },
      (s) => { s.cards[1]!.height = 0.45; },
      (s) => { s.cards[0]!.border = true; },
      (s) => { s.cards[1]!.depthLabel = false; },
      (s) => { s.cards[1]!.border = true; },
      (s) => { s.cards[0]!.scene = { preset: "siemens-star", cycles: 24 }; },
      (s) => { s.backPlane.distanceM = 3.5; },
      (s) => { s.backPlane.reflectance = 0.5; },
      (s) => { s.backPlane.pointLights.seed = 8; },
      (s) => { s.backPlane.pointLights.jitter = 0.25; },
      (s) => { s.backPlane.pointLights.luminousIntensityCandela = 60; },
      (s) => { s.backPlane.pointLights.spectrum = { kind: "planckian", temperatureKelvin: 5000 }; },
      (s) => { delete (s.backPlane as Record<string, unknown>).pointLights; }];
    for (const [k, change] of changes.entries()) {
      const scene = clone(bare) as Parameters<typeof change>[0];
      change(scene);
      const digest = await digestOf(scene);
      expect(seen.has(digest), "change " + k).toBe(false);
      seen.add(digest);
    }
  }, scaledTimeout(120_000));
});
