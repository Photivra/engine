// SPDX-License-Identifier: Apache-2.0
/**
 * 2.31.0 release review, layered scene, pixel query, framing and point lights: #918, #922 to #926, #932.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { simulateCapture, simulateDisplayView, calculateChartFraming, calculateLayeredChartSurfaceAtPixel, calculateLayeredChartSurfaceAtPixelWithCatalogueLens, calculateSubjectDistanceForFraming,
  calculateThinLensChartFraming, resolveLayeredChartPreset, InvalidConfigurationError, prepareDisplayView, prepareLayeredChartScenes,
  type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { preparedDisplayViewParts } from "../src/facade/simulate-display-view.js";
import { resolveMixedIllumination } from "../src/facade/mixed-illumination.js";
import { resolveCaptureIlluminant } from "../src/facade/scene-radiance.js";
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
      pointLights: { seed: 1, columns: 4, rows: 3, luminousIntensityCandela: 1e5, spectrum: { kind: "spectrum", spectrum: s } as never } } })],
    // Daylight is tabulated at its basis's wavelengths: a basis whose S0 differs at 437.5 nm only.
    ["a daylight point light's basis", (s): LayeredChartScene => {
      const s0 = (s as { samples: { wavelengthNanometers: number }[] }).samples, zero = s0.map((p) => ({ wavelengthNanometers: p.wavelengthNanometers, value: 0 }));
      return { kind: "layered-chart", cards: [card()], backPlane: { distanceM: 1.2, pointLights: { seed: 1, columns: 4, rows: 3, luminousIntensityCandela: 1e5,
        spectrum: { kind: "daylight", correlatedColorTemperatureKelvin: 6500, basis: { datasetId: "test-basis", s0, s1: zero, s2: zero } } as never } } };
    }]];
  it("an enumerable property a page adds to Array.prototype does not shift the inputs", async () => {
    // A neutral card, then a card with the spectrum: each material's input stays its own.
    const two = (s: unknown): LayeredChartScene => ({ kind: "layered-chart", cards: [card(), { ...card(s), distanceM: 1 }], backPlane: { distanceM: 3 } });
    const clean = [await digestOf(two(tabulated(0.2))), await digestOf(two(tabulated(0.9)))];
    expect(clean[1]).not.toBe(clean[0]);
    Object.defineProperty(Array.prototype, "zzAdded", { value: 1, enumerable: true, configurable: true, writable: true });
    try {
      expect([await digestOf(two(tabulated(0.2))), await digestOf(two(tabulated(0.9)))]).toEqual(clean);
    } finally {
      delete (Array.prototype as unknown as Record<string, unknown>).zzAdded;
    }
  }, scaledTimeout(60_000));
  for (const [name, scene] of where) {
    it(name, async () => {
      const flat = await digestOf(scene(tabulated(0.2)));
      // The same request twice: one digest.
      expect(await digestOf(scene(tabulated(0.2)))).toBe(flat);
      expect(await digestOf(scene(tabulated(0.9)))).not.toBe(flat);
      // The samples' key order does not change it.
      expect(await digestOf(scene(tabulated(0.2, true)))).toBe(flat);
    }, scaledTimeout(60_000));
  }
});

// The pixel query in both forms: the lens given by its focal length, and a catalogue lens.
const queryScene: LayeredChartScene = { kind: "layered-chart", cards: [card()], backPlane: { distanceM: 3 } };
const queries: [string, (sensor: Record<string, unknown>, lens?: Record<string, unknown>, top?: Record<string, unknown>) => unknown][] = [
  ["the given lens", (sensor, lens, top): unknown => calculateLayeredChartSurfaceAtPixel({ scene: queryScene, output: { width: 24, height: 16 }, pixel: { x: 3, y: 4 },
    sensor: sensor as never, lens: { focalLengthMm: 50, ...lens }, subjectDistanceM: 1, ...top })],
  ["a catalogue lens", (sensor, lens, top): unknown => calculateLayeredChartSurfaceAtPixelWithCatalogueLens({ scene: queryScene, output: { width: 24, height: 16 }, pixel: { x: 3, y: 4 },
    sensor: sensor as never, lens: { catalogue: "pv-50-1.8", ...lens }, subjectDistanceM: 1, ...top })]];
const refusal = (f: () => unknown): Error => { try { f(); } catch (error) { return error as Error; } throw new Error("not refused"); };

describe("#925, #924: the pixel query checks the pitch as the capture does", () => {
  for (const [name, query] of queries) {
    it(name, () => {
      for (const pitch of [0.4, 2000, 1e-320, 0.5 - 2 ** -53]) {
        const error = refusal(() => query({ pixelPitchMicrometers: pitch }));
        expect(error, String(pitch)).toBeInstanceOf(InvalidConfigurationError);
        expect(error.message, String(pitch)).toBe("sensor.pixelPitchMicrometers must be 0.5-1000.");
      }
      expect(refusal(() => query({ pixelPitchMicrometers: 0 })).message).toBe("sensor.pixelPitchMicrometers must be a positive finite number.");
      for (const pitch of [0.5, 375, 1000]) expect(query({ pixelPitchMicrometers: pitch }), String(pitch)).not.toBeUndefined();
    });
  }
});

describe("#923: the pixel query's distances are at most 1e7 m", () => {
  const above = 1e7 * (1 + 2 ** -52);
  for (const [name, query] of queries) {
    it(name, () => {
      // The capture's text for every refused value (#923, #926).
      for (const d of [1e308, above, 0, -1, NaN, Infinity]) {
        for (const [error, option] of [[refusal(() => query({ pixelPitchMicrometers: 375 }, {}, { subjectDistanceM: d })), "subjectDistanceM"],
          [refusal(() => query({ pixelPitchMicrometers: 375 }, { focusDistanceM: d })), "lens.focusDistanceM"]] as const) {
          expect(error, option + " " + d).toBeInstanceOf(InvalidConfigurationError);
          expect(error.message, option + " " + d).toBe(option + " must be a positive finite number, at most 1e7.");
        }
      }
      expect(query({ pixelPitchMicrometers: 375 }, { focusDistanceM: 1e7 }, { subjectDistanceM: 1e7 })).not.toBeUndefined();
    });
  }
});

describe("#926: the framing functions' refusal states the bound", () => {
  it("names 1e7 for a large finite distance or chart width", () => {
    const sensor = { widthMm: 36, heightMm: 24 };
    for (const subjectDistanceM of [1e9, 1e308]) {
      expect(() => calculateChartFraming({ sensor, catalogue: "pv-50-1.8", chart: { widthM: 1 }, subjectDistanceM } as never), String(subjectDistanceM))
        .toThrow(new InvalidConfigurationError("subjectDistanceM must be a positive finite number, at most 1e7."));
      expect(() => calculateThinLensChartFraming({ sensor, focalLengthMm: 50, chart: { widthM: 1 }, subjectDistanceM } as never), String(subjectDistanceM))
        .toThrow(new InvalidConfigurationError("subjectDistanceM must be a positive finite number, at most 1e7."));
    }
    expect(() => calculateSubjectDistanceForFraming({ sensor, catalogue: "pv-50-1.8", chart: { widthM: 1e308 } } as never))
      .toThrow(new InvalidConfigurationError("chart.widthM must be a positive finite number, at most 1e7."));
    // The same text below the range.
    expect(() => calculateChartFraming({ sensor, catalogue: "pv-50-1.8", chart: { widthM: 1 }, subjectDistanceM: 0 } as never))
      .toThrow(new InvalidConfigurationError("subjectDistanceM must be a positive finite number, at most 1e7."));
  });
});

describe("#918: a point light's heightM is read once", () => {
  const lit = (position: unknown): ReturnType<typeof resolveMixedIllumination> =>
    resolveMixedIllumination({ points: [{ illuminant: "cie-a", position, intensity: { candela: 900 } }] }, resolveCaptureIlluminant);
  const irradiance = (light: ReturnType<typeof resolveMixedIllumination>): number => light.irradianceAt(0, 0, 0.1, 0.2, 550);
  it("reads it once, and uses the value it checked", () => {
    let reads = 0;
    const counted = { xM: 0.3, yM: 0.2, get heightM(): number { reads++; return 1; } };
    const plain = irradiance(lit({ xM: 0.3, yM: 0.2, heightM: 1 }));
    expect(irradiance(lit(counted))).toBe(plain);
    expect(reads).toBe(1);
    // A getter that changes after its first read: the first, checked value is used (it was NaN or the string "1").
    const changing = (later: unknown): unknown => { let n = 0; return { xM: 0.3, yM: 0.2, get heightM(): unknown { return n++ === 0 ? 1 : later; } }; };
    for (const later of [NaN, "1"]) {
      expect(irradiance(lit(changing(later))), String(later)).toBe(plain);
      expect(lit(changing(later)).sources[0]!.report, String(later)).toEqual(lit({ xM: 0.3, yM: 0.2, heightM: 1 }).sources[0]!.report);
    }
  });
});

describe("#932: the preset offers a smaller scale only where there is one", () => {
  const thrown = (input: Parameters<typeof resolveLayeredChartPreset>[0]): string => refusal(() => resolveLayeredChartPreset(input)).message;
  it("names no smaller scale for macro, the smallest, and keeps it for the others", () => {
    // The nearest card within the focal length, the back plane beyond 1e6 m, two labels alike: macro, then tabletop.
    const cases: [Parameters<typeof resolveLayeredChartPreset>[0], string][] = [
      [{ scale: "macro", cards: 5, focusDistanceM: 0.05, lens: { focalLengthMm: 50 } }, "The nearest card (48 mm) is within the lens's focal length; focus farther."],
      [{ scale: "macro", cards: 5, focusDistanceM: 1e6, lens: { focalLengthMm: 50 } }, "focusDistanceM puts the preset's back plane beyond 1000000 m (1000000 m); focus closer."],
      [{ scale: "macro", cards: 9, focusDistanceM: 1e-4, lens: { focalLengthMm: 0.01 } },
        "focusDistanceM is too close for the depth labels: two cards near 0.1 mm print the same label at hundredths of a millimeter; focus farther."],
      [{ scale: "tabletop", cards: 5, focusDistanceM: 0.06, lens: { focalLengthMm: 50 } }, "The nearest card (46 mm) is within the lens's focal length; focus farther or use a smaller scale."],
      [{ scale: "tabletop", cards: 5, focusDistanceM: 1e6, lens: { focalLengthMm: 50 } },
        "focusDistanceM puts the preset's back plane beyond 1000000 m (1000000 m); focus closer or use a smaller scale."],
      [{ scale: "large", cards: 9, focusDistanceM: 0.005, lens: { focalLengthMm: 2 } },
        "focusDistanceM is too close for the depth labels: two cards near 2.5 mm print the same label at hundredths of a millimeter; focus farther or use a smaller scale."]];
    for (const [input, message] of cases) expect(thrown(input), JSON.stringify(input)).toBe(message);
    // With spacing the texts name spacing, as before.
    expect(thrown({ scale: "macro", cards: 5, focusDistanceM: 0.05, lens: { focalLengthMm: 50 }, spacing: { firstStepM: 0.001 } }))
      .toBe("The nearest card (48 mm) is within the lens's focal length; focus farther or use a smaller spacing.firstStepM or spacing.stepRatio.");
  });
});

describe("#919: a layered scene reads a caller's lens.vignetting only where the profile covers it", () => {
  // 8 × 8 sites of 100 µm through a 1 mm lens (release review 2's probe): the smallest profile radius each request renders with.
  const layeredScene = { kind: "layered-chart", cards: [{ distanceM: 1.6, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } }],
    backPlane: { distanceM: 3, reflectance: 0.5 } };
  const vignetting = (r: number): unknown => ({ normalizationRadiusMm: r, maximumNormalizedRadius: 1, coefficients: { r2: -0.2, r4: 0, r6: 0 } });
  const req = (r: number, lens: object = {}, more: object = {}): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, scene: layeredScene,
    output: { width: 8, height: 8 }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 },
    lens: { ideal: { focalLengthMm: 1 }, fNumber: 8, ...lens, vignetting: vignetting(r) }, sensor: { pixelPitchMicrometers: 100 }, ...more } as never);
  const outcome = async (run: Promise<unknown>): Promise<string> => run.then(() => "renders", (error: Error) =>
    error instanceof InvalidConfigurationError && /^lens\.vignetting covers [\d.]+ mm from the axis \(normalizationRadiusMm × maximumNormalizedRadius\), and the capture reads the lens [\d.]+ mm from the axis: extend the profile, or narrow the frame/.test(error.message) ?
      "refused by lens.vignetting" : error.constructor.name + ": " + error.message);
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("refuses a short profile by name up to the radius where the capture renders, also with a box aperture and lens.diffraction", async () => {
    const diffraction = { diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } };
    const psf = structuredClone((await simulateCapture(req(5, diffraction)) as unknown as { request: { diffraction: { psf: unknown } } }).request.diffraction.psf);
    const box = { sensor: { pixelPitchMicrometers: 100, pixelAperture: { kind: "box", samplesPerAxis: 3 } } };
    const cases: [string, object, object, number[], number][] = [
      ["plain", {}, {}, [0.3, 0.7, 0.9, 0.919], 0.9193],
      ["box aperture", {}, box, [1.1, 1.154], 1.155],
      ["lens.diffraction", diffraction, {}, [1.1, 1.202], 1.2021]];
    for (const [name, lens, more, refused, renders] of cases) {
      for (const r of refused) expect(await outcome(simulateCapture(req(r, lens, more))), name + " " + r).toBe("refused by lens.vignetting");
      expect(await outcome(simulateCapture(req(renders, lens, more))), name + " " + renders).toBe("renders");
    }
    // lens.psf: a layered scene refuses it by its own name first, whatever the profile; on a single-plane scene the capture's check covers
    // its taps (renders from 0.9192 mm, as lens.diffraction there).
    for (const r of [1.1, 5]) expect(await outcome(simulateCapture(req(r, { psf }))), "lens.psf " + r).toMatch(/^InvalidConfigurationError: scene\.kind "layered-chart" does not support lens\.psf/);
    const plane = { scene: { preset: "slanted-edge" } };
    for (const r of [0.6, 0.919]) expect(await outcome(simulateCapture(req(r, { psf }, plane))), "single-plane lens.psf " + r).toBe("refused by lens.vignetting");
    expect(await outcome(simulateCapture(req(0.9193, { psf }, plane)))).toBe("renders");
  }, scaledTimeout(120_000));

  it("refuses a caller fisheye's short profile by lens.vignetting, not by the 75° text", async () => {
    const fisheye = { projection: "fisheye-equidistant" };
    for (const r of [0.95, 0.989]) expect(await outcome(simulateCapture(req(r, fisheye))), String(r)).toBe("refused by lens.vignetting");
    expect(await outcome(simulateCapture(req(0.99, fisheye)))).toBe("renders");
  }, scaledTimeout(60_000));

  it("refuses it in the layered display view", async () => {
    for (const r of [0.3, 0.9]) expect(await outcome(simulateDisplayView(req(r), { width: 8, height: 8 })), String(r)).toBe("refused by lens.vignetting");
    expect(await outcome(simulateDisplayView(req(0.93), { width: 8, height: 8 }))).toBe("renders");
  }, scaledTimeout(60_000));
});
