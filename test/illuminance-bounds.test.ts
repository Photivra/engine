// SPDX-License-Identifier: Apache-2.0
/**
 * The light's bounds in simulateCapture (rule 12: every light the capture accepts renders or is refused by its option's name).
 *
 * #879 (2.31.0): with `illumination`, a light close to the plane put more than 1 W on a pixel, the facade's declared photo-response
 * range, and the request failed after validation ("operatingRange must authorize a clean photon-rate-to-electrons conversion path.").
 * The declared range is 1e15 W with `illumination`; such a request renders overexposed.
 *
 * #880 (2.31.0): the top-level `illuminanceLux` is at least 1e-80 lux, the floor #828 gave the other light quantities. 1e-300 lux
 * rendered and 1e-320 lux failed after validation ("exposure.greyCardDeviationStops is not finite"); the least that rendered was about
 * 1e-303 lux (1e-301 lux at f/16, 1/8000 s, ISO 100).
 *
 * #885 (2.31.0): a metered luminance above 0 and below 1e-290 cd/m² is refused by name. A uniform reflectance of 1e-305 failed after
 * validation ("exposure.standardExposureIlluminanceLux is not finite"), and so did the least flash #828 accepts on reflectance 1e-45
 * and a point of 1e-80 cd on reflectance 1e-210. The least light the #828 and #880 bounds allow on an 18 % scene meters far above it.
 */
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, simulateCapture, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

/** A light with nearly all its power from 771 to 780 nm: the fewest lumens per watt a light on 380–780 nm can have, within a factor of about 1.3. */
const DEEP_RED = { kind: "spectrum", spectrum: { kind: "tabulated", samples: [{ wavelengthNanometers: 380, value: 1e-9 }, { wavelengthNanometers: 770, value: 1e-9 },
  { wavelengthNanometers: 771, value: 1 }, { wavelengthNanometers: 780, value: 1 }] } } as const;
const AT_1_MM = { xM: 0, yM: 0, heightM: 0.001 };

describe("a light close to the plane renders overexposed (#879)", () => {
  // The most the accepted lights give: a flash of 1e9 cd·s and eight points of 1e9 cd (each at its limit), all 1 mm from a white plane.
  const brightest = { flash: { illuminant: DEEP_RED, output: { candelaSeconds: 1e9 }, position: AT_1_MM },
    points: Array.from({ length: 8 }, () => ({ illuminant: DEEP_RED, position: AT_1_MM, intensity: { candela: 1e9 } })) };
  const exposures: [string, SimulateCaptureOptions["exposure"]][] = [["the default exposure", undefined], ["manual 1/8000 s", { mode: "manual", shutterSeconds: 1 / 8000, iso: 100 }],
    ["aperture priority", { mode: "aperture-priority", iso: 100 }], ["program +10 stops", { mode: "program", compensationStops: 10 }]];

  it.each([undefined, "consumer", "prosumer", "professional"] as const)("the brightest lights render at the white level, camera %s", async (camera) => {
    for (const [label, exposure] of exposures) {
      const result = await simulateCapture({ ...(camera ? { camera } : {}), scene: { preset: "uniform", reflectance: 1 }, subjectDistanceM: 2, illumination: brightest,
        ...(exposure ? { exposure } : {}), output: { width: 8, height: 8, format: "srgb-16", whiteBalance: { kelvin: 4500 } } });
      const samples = Array.from(result.image.samples);
      expect(samples.every((value) => value === 65535), label).toBe(true);
      expect(Number.isFinite(result.exposure.greyCardDeviationStops), label).toBe(true);
    }
  }, scaledTimeout(60_000));

  it("renders the issue's request: a flash of 1e9 cd·s 1 mm from an 18 % scene", async () => {
    const result = await simulateCapture({ scene: { preset: "uniform" }, illumination: { flash: { output: { candelaSeconds: 1e9 }, position: AT_1_MM } },
      output: { width: 32, height: 16, format: "srgb-16", whiteBalance: { kelvin: 4500 } } });
    expect(Array.from(result.image.samples).every((value) => value === 65535)).toBe(true);
  }, scaledTimeout(30_000));
});

describe("illuminanceLux from 1e-80 lux (#880)", () => {
  const at = (illuminanceLux: number, more: Partial<SimulateCaptureOptions> = {}): Promise<unknown> => simulateCapture({ scene: { preset: "uniform" }, subjectDistanceM: 2, illuminanceLux,
    output: { width: 32, height: 16, whiteBalance: { kelvin: 4500 } }, ...more });

  it("renders 1e-80 lux at the default exposure, f/16 1/8000 s ISO 100, aperture priority with the grey card, and manual 30 s with Auto ISO", async () => {
    const exposures: Partial<SimulateCaptureOptions>[] = [{}, { lens: { fNumber: 16 }, exposure: { mode: "manual", shutterSeconds: 1 / 8000, iso: 100 } },
      { exposure: { mode: "aperture-priority", iso: 100, metering: "grey-card" } }, { exposure: { mode: "manual", shutterSeconds: 30, iso: "auto" } }];
    for (const more of exposures) {
      const result = await at(1e-80, more) as Awaited<ReturnType<typeof simulateCapture>>;
      expect(Number.isFinite(result.exposure.greyCardDeviationStops), JSON.stringify(more)).toBe(true);
      expect(result.image.samples.length, JSON.stringify(more)).toBe(32 * 16 * 3);
    }
  }, scaledTimeout(30_000));

  it("refuses less than 1e-80 lux by name, and keeps the texts for 0 and above 1e7 lux", async () => {
    for (const lux of [9.99e-81, 1e-300, 1e-320]) {
      await expect(at(lux), String(lux)).rejects.toThrow(InvalidConfigurationError);
      await expect(at(lux), String(lux)).rejects.toThrow("illuminanceLux must be at least 1e-80 lux.");
    }
    await expect(at(0)).rejects.toThrow("illuminanceLux must be a positive finite number.");
    await expect(at(1e8)).rejects.toThrow("Illuminance must be a positive number of lux up to 1e7.");
  }, scaledTimeout(30_000));
});

describe("a metered luminance from 1e-290 cd/m² (#885)", () => {
  // The luminance by its first five digits and its exponent (its last digits come from a sum of zone readings).
  const text = (luminance: string): RegExp => new RegExp("^The scene's metered luminance \\(" + luminance.slice(0, 6).replace(".", "\\.") + "\\d*" + luminance.slice(luminance.indexOf("e")) +
    " cd/m²\\) is below 1e-290 cd/m²: raise illuminanceLux or the lights of illumination, or the scene's reflectance; a reflectance of 0 renders black\\.$", "u");
  const uniform = (reflectance: number, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ scene: { preset: "uniform", reflectance }, subjectDistanceM: 2,
    output: { width: 16, height: 8, whiteBalance: { kelvin: 4500 } }, ...more });
  // The weakest geometry: 1 mm above the plane, 1e6 m off the axis in x and y.
  const far = { xM: 1e6, yM: 1e6, heightM: 1e-3 };
  const leastFlash = { flash: { output: { guideNumberM: 1e-80 }, powerFraction: 1e-80, position: far } };

  it("refuses the requests that failed after validation, naming the luminance", async () => {
    const refused: [SimulateCaptureOptions, string][] = [[uniform(1e-305), "6.837663762990046e-302"], [uniform(1e-310), "6.837663780733299e-307"],
      [uniform(1e-305, { lens: { fNumber: 16 }, exposure: { mode: "manual", shutterSeconds: 1 / 8000, iso: 100 } }), "6.837663762990046e-302"],
      [uniform(1e-45, { illumination: leastFlash }), "3.021848710538003e-307"],
      [uniform(1e-210, { illumination: { points: [{ illuminant: "cie-a", position: far, intensity: { candela: 1e-80 } }] } }), "1.125403164727e-312"]];
    for (const [options, luminance] of refused) {
      await expect(simulateCapture(options), luminance).rejects.toThrow(InvalidConfigurationError);
      await expect(simulateCapture(options), luminance).rejects.toThrow(text(luminance));
    }
  }, scaledTimeout(30_000));

  it("renders a reflectance of 0, 1e-288, and the least flash on an 18 % scene", async () => {
    for (const options of [uniform(0), uniform(1e-288), uniform(0.18, { illumination: leastFlash })]) expect((await simulateCapture(options)).image.samples.length).toBe(16 * 8 * 3);
  }, scaledTimeout(30_000));
});
