// SPDX-License-Identifier: Apache-2.0
/**
 * #942: the "scene-illuminant" white balance is the capture's own response to a white diffuser under the scene illuminant, so a
 * spectrally flat (neutral) reflectance develops with equal channels at every spectral step. Before 2.32.0 the white was integrated
 * at 1 nm and the capture at its spectral step: at the default 20 nm a neutral 0.8 rendered (189, 188, 187) in sRGB-8.
 * A spectral lens.filter is not part of the white (it keeps its colour), and a lens that passes no light still renders.
 */
import { describe, expect, it } from "vitest";
import { simulateIdealReference, type FrontOfLensFilterProfile, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

/** The issue's request: a uniform neutral scene at the default illuminant and white balance. */
const neutral = (reflectance: number, format: "srgb-8" | "srgb-16", sensor: Record<string, unknown> = {}): SimulateCaptureOptions => ({
  camera: "professional", lens: { prime: 50, fNumber: 8 }, exposure: { mode: "manual", metering: "grey-card", iso: 100, shutterSeconds: 0.008 },
  scene: { preset: "uniform", reflectance }, chartSize: { widthM: 0.42, heightM: 0.28 }, subjectDistanceM: 0.6333,
  sensor: { pixelPitchMicrometers: 750, ...sensor }, output: { width: 48, height: 32, format } } as SimulateCaptureOptions);
const first = async (options: SimulateCaptureOptions): Promise<number[]> => Array.from((await simulateIdealReference(options)).image.samples.slice(0, 3));

/** A warming filter (vacuum basis): 0.05 at 380 nm, 0.5 at 580 nm, 0.95 at 780 nm. */
const evidence = [{ sourceOrigin: "photivra", sourceReference: "photivra:test:942", reuseStatus: "photivra-owned" }] as const;
const warming = {
  schemaVersion: "0.1.0", filterId: "test-warming-942", profileVersion: "1.0.0", identityScope: "photivra-generic-unbranded", position: "front-of-lens",
  scientificStatus: "approximation", wavelengthBasis: "vacuum", wavelengthRangeNanometers: { minimum: 380, maximum: 780 },
  transmission: { kind: "spectral-transmission", samples: { value: [{ wavelengthNanometers: 380, linearTransmissionFactor: 0.05 },
    { wavelengthNanometers: 580, linearTransmissionFactor: 0.5 }, { wavelengthNanometers: 780, linearTransmissionFactor: 0.95 }], evidence } },
  uncertainty: { kind: "not-quantified", limitation: "Test filter." }, polarizationModeled: false, wavelengthChangingBehaviorModeled: false,
  evidence, limitations: ["Synthetic test filter."]
} as unknown as FrontOfLensFilterProfile;

describe("scene-illuminant white balance (#942)", { timeout: scaledTimeout(120_000) }, () => {
  it("develops the issue's neutral reflectances with equal channels in sRGB-8 and sRGB-16", async () => {
    // Before: 0.8 → (189, 188, 187), 0.93 → (202, 201, 200), 0.94 → (203, 202, 201).
    for (const reflectance of [0.3, 0.5, 0.8, 0.81, 0.9, 0.93, 0.94]) for (const format of ["srgb-8", "srgb-16"] as const) {
      const [r, g, b] = await first(neutral(reflectance, format));
      expect([r, b], reflectance + " " + format).toEqual([g, g]);
    }
    expect(await first(neutral(0.8, "srgb-8"))).toEqual([188, 188, 188]);
  });

  it("stays neutral at other spectral steps (the white takes the capture's own quadrature)", async () => {
    for (const step of [5, 7, 50, 100]) {
      const [r, g, b] = await first(neutral(0.8, "srgb-16", { spectralStepNanometers: step }));
      expect([r, b], String(step)).toEqual([g, g]);
    }
  });

  it("keeps a spectral filter's colour: the white is measured without it", async () => {
    const plain = neutral(0.5, "srgb-16"), filtered = { ...plain, lens: { ...plain.lens, filter: warming } } as SimulateCaptureOptions;
    const [r, g, b] = await first(filtered);
    expect(r!).toBeGreaterThan(g!);
    expect(g!).toBeGreaterThan(b!);
  });
});
