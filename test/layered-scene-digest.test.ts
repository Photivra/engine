// SPDX-License-Identifier: Apache-2.0
/**
 * #833 (2.31.0): a layered chart scene's `scene.sourceSha256` is taken from the resolved scene (the values that reach the render),
 * in a fixed key order, not from the caller's object. Fields the scene accepts and ignores (the preset's derived `depthLabelText`,
 * `starCenter` and `uncappedLuminousIntensityCandela`) and defaults written out do not change it; a change that renders differently
 * does. The resolver collects the form, one entry per surface, so a back plane and a last card at its distance differ.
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
    const stripped: LayeredChartScene = { ...preset, cards: preset.cards.map((card) => { const copy: LayeredChartScene["cards"][number] = { ...card }; delete copy.depthLabelText; delete copy.starCenter; return copy; }) };
    expect(await digestOf(stripped)).toBe(await digestOf(preset));
  }, scaledTimeout(60_000));

  it("gives lights with and without the derived uncappedLuminousIntensityCandela one digest", async () => {
    const derived = clone(bare) as unknown as { backPlane: { pointLights: Record<string, unknown> } };
    derived.backPlane.pointLights.uncappedLuminousIntensityCandela = 2e7;
    expect(await digestOf(derived as unknown as LayeredChartScene)).toBe(await digestOf(bare));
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
    // The spectrum alone written out as CIE A.
    const spectrum = clone(bare) as unknown as { backPlane: { pointLights: Record<string, unknown> } };
    spectrum.backPlane.pointLights.spectrum = { kind: "cie-a" };
    expect(await digestOf(spectrum as unknown as LayeredChartScene)).toBe(base);
  }, scaledTimeout(60_000));

  it("takes the lights' illuminant as resolved: null for CIE A, key order and a label do not change it, its data does", async () => {
    const withSpectrum = (spectrum: unknown): LayeredChartScene => {
      const scene = clone(bare) as unknown as { backPlane: { pointLights: Record<string, unknown> } };
      scene.backPlane.pointLights.spectrum = spectrum;
      return scene as unknown as LayeredChartScene;
    };
    // null is accepted as CIE A, as an omitted spectrum is.
    expect(await digestOf(withSpectrum(null))).toBe(await digestOf(bare));
    expect(await digestOf(withSpectrum({ temperatureKelvin: 3200, kind: "planckian" }))).toBe(await digestOf(withSpectrum({ kind: "planckian", temperatureKelvin: 3200 })));
    const tabulated = (top: number, label?: string): unknown => ({ kind: "spectrum", ...(label === undefined ? {} : { label }),
      spectrum: { kind: "tabulated", samples: [{ wavelengthNanometers: 380, value: 1 }, { wavelengthNanometers: 780, value: top }] } });
    const plain = await digestOf(withSpectrum(tabulated(2)));
    expect(await digestOf(withSpectrum(tabulated(2, "x")))).toBe(plain);
    expect(await digestOf(withSpectrum(tabulated(2, "y")))).toBe(plain);
    expect(await digestOf(withSpectrum(tabulated(3)))).not.toBe(plain);
    expect(plain).not.toBe(await digestOf(bare));
  }, scaledTimeout(60_000));

  it("tells a back plane from a last card at its distance, and lights from none", async () => {
    const card = bare.cards[0]!, plane = await digestOf({ kind: "layered-chart", cards: [card], backPlane: { distanceM: 3 } });
    const last = await digestOf({ kind: "layered-chart", cards: [card, { distanceM: 3, centerU: 0, centerV: 0, width: 8, height: 8, scene: { preset: "uniform" } }] });
    expect(last).not.toBe(plane);
    const lit = await digestOf({ kind: "layered-chart", cards: [card], backPlane: { distanceM: 3, pointLights: bare.backPlane!.pointLights! } });
    expect(lit).not.toBe(plane);
  }, scaledTimeout(60_000));

  it("gives scenes that render differently different digests", async () => {
    const base = await digestOf(bare), seen = new Set([base]);
    const changes: ((s: LayeredChartScene & { cards: Record<string, unknown>[]; backPlane: { pointLights: Record<string, unknown> } & Record<string, unknown> }) => void)[] = [
      (s): void => { s.cards[0]!.distanceM = 0.81; },
      (s): void => { s.cards[0]!.centerU = -0.39; },
      (s): void => { s.cards[1]!.height = 0.45; },
      (s): void => { s.cards[0]!.border = true; },
      (s): void => { s.cards[1]!.depthLabel = false; },
      (s): void => { s.cards[1]!.border = true; },
      (s): void => { s.cards[0]!.scene = { preset: "siemens-star", cycles: 24 }; },
      (s): void => { s.backPlane.distanceM = 3.5; },
      (s): void => { s.backPlane.reflectance = 0.5; },
      (s): void => { s.backPlane.pointLights.seed = 8; },
      (s): void => { s.backPlane.pointLights.jitter = 0.25; },
      (s): void => { s.backPlane.pointLights.luminousIntensityCandela = 60; },
      (s): void => { s.backPlane.pointLights.spectrum = { kind: "planckian", temperatureKelvin: 5000 }; },
      (s): void => { delete (s.backPlane as Record<string, unknown>).pointLights; }];
    for (const [k, change] of changes.entries()) {
      const scene = clone(bare) as Parameters<typeof change>[0];
      change(scene);
      const digest = await digestOf(scene);
      expect(seen.has(digest), "change " + k).toBe(false);
      seen.add(digest);
    }
  }, scaledTimeout(120_000));
});
