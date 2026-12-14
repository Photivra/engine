// SPDX-License-Identifier: Apache-2.0
/**
 * The light's bounds in simulateCapture (rule 12: every light the capture accepts renders or is refused by its option's name).
 *
 * #879 (2.31.0): with `illumination`, a light close to the plane put more than 1 W on a pixel, the facade's declared photo-response
 * range, and the request failed after validation ("operatingRange must authorize a clean photon-rate-to-electrons conversion path.").
 * The declared range is 1e15 W with `illumination`; such a request renders overexposed. A caller camera preset's shortest shutter is
 * at least 1e-9 s: the flash's intensity is its output over the shutter, and below 1 ns the model of a steady light does not hold.
 *
 * #880 (2.31.0): the top-level `illuminanceLux` is at least 1e-80 lux, the floor #828 gave the other light quantities. 1e-300 lux
 * rendered and 1e-320 lux failed after validation ("exposure.greyCardDeviationStops is not finite"); the least that rendered was about
 * 1e-303 lux (1e-301 lux at f/16, 1/8000 s, ISO 100).
 *
 * #885 (2.31.0): a metered luminance above 0 and below 1e-290 cd/m² is refused by name. A uniform reflectance of 1e-305 failed after
 * validation ("exposure.standardExposureIlluminanceLux is not finite"), and so did the least flash #828 accepts on reflectance 1e-45
 * and a point of 1e-80 cd on reflectance 1e-210. The least light the #828 and #880 bounds allow on an 18 % scene meters far above it.
 * The luminance is the one through lens.filter, which the exposure uses. A flash's first reading is over a 1 s window, so it is held
 * to 1e-302 cd/m² × the body's longest shutter (what the resolvers need); its reading at the resolved shutter to 1e-290 cd/m². Under a
 * strong light a mean reflectance below about 1e-301 is refused where exposure.standardExposureIlluminanceLux leaves the float range.
 */
import { describe, expect, it } from "vitest";
import { GENERIC_ND_FILTER_PROFILES, InvalidConfigurationError, simulateCapture, type GenericEquipmentTierPreset, type SimulateCaptureOptions } from "../src/index.js";
import { GENERIC_TIER_ASSETS } from "../src/equipment/generic-tier-assets.js";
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
    " cd/m²\\) is below 1e-290 cd/m²: raise illuminanceLux or the lights of illumination, or the scene's reflectance; a reflectance of 0 renders black in manual mode with a fixed ISO\\.$", "u");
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

describe("#885: through lens.filter, a flash's two readings, and a strong light", () => {
  const value = (luminance: string): string => luminance.slice(0, 6).replace(".", "\\.") + "\\d*" + luminance.slice(luminance.indexOf("e"));
  const floorText = (luminance: string, filter: boolean): RegExp => new RegExp("^The scene's metered luminance \\(" + value(luminance) + " cd/m²" + (filter ? ", through lens\\.filter" : "") +
    "\\) is below 1e-290 cd/m²: raise illuminanceLux or the lights of illumination, or the scene's reflectance" + (filter ? ", or lessen lens\\.filter" : "") + "; a reflectance of 0 renders black in manual mode with a fixed ISO\\.$", "u");
  const strongText = (luminance: string): RegExp => new RegExp("^The scene's metered luminance \\(" + value(luminance) +
    " cd/m²\\) is too low for exposure\\.standardExposureIlluminanceLux: raise the scene's reflectance; a reflectance of 0 renders black in manual mode with a fixed ISO\\.$", "u");
  const uniform = (reflectance: number, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ scene: { preset: "uniform", reflectance }, subjectDistanceM: 2,
    output: { width: 16, height: 8, whiteBalance: { kelvin: 4500 } }, ...more });
  const renders = async (options: SimulateCaptureOptions, label: string): Promise<void> => { expect((await simulateCapture(options)).image.samples.length, label).toBe(16 * 8 * 3); };
  const refused = async (options: SimulateCaptureOptions, text: RegExp | string, label: string): Promise<void> => {
    await expect(simulateCapture(options), label).rejects.toThrow(InvalidConfigurationError);
    await expect(simulateCapture(options), label).rejects.toThrow(text);
  };
  const f16 = { lens: { fNumber: 16 }, exposure: { mode: "manual", shutterSeconds: 1 / 8000, iso: 100 } } as const;
  const exposures: [string, Partial<SimulateCaptureOptions>][] = [["default", {}], ["manual f/16 1/8000 s", f16],
    ["manual 30 s Auto ISO", { exposure: { mode: "manual", shutterSeconds: 30, iso: "auto" } }], ["aperture priority", { exposure: { mode: "aperture-priority", iso: 100 } }],
    ["program", { exposure: { mode: "program" } }], ["shutter priority 1/8000 s", { exposure: { mode: "shutter-priority", shutterSeconds: 1 / 8000 } }]];
  const far = { xM: 1e6, yM: 1e6, heightM: 1e-3 }, near = { xM: 0, yM: 0, heightM: 1e-3 };
  const leastFlash = { flash: { output: { guideNumberM: 1e-80 }, powerFraction: 1e-80, position: far } };

  it("(a) reads the luminance through lens.filter", async () => {
    // Eight 10-stop filters: 80 stops, a factor of 8.27e-25. Each refused request failed after validation before.
    const stack = Array.from({ length: 8 }, () => GENERIC_ND_FILTER_PROFILES[10]);
    const filtered = (reflectance: number, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => uniform(reflectance, { ...more, lens: { ...more.lens, filter: stack } });
    await refused(filtered(1e-285), floorText("5.65598e-306", true), "1e-285, default");
    await refused(filtered(1e-285, f16), floorText("5.65598e-306", true), "1e-285, f/16");
    await refused(filtered(1e-280, f16), floorText("5.65598e-301", true), "1e-280, f/16");
    await renders(filtered(1e-262), "1e-262");
    await renders(filtered(1, { illumination: leastFlash }), "the least flash");
    await renders({ ...filtered(0.18), illuminanceLux: 1e-80 }, "1e-80 lux");
    await renders(filtered(0), "reflectance 0");
  }, scaledTimeout(60_000));

  it("(b) holds a flash's first reading to what the resolvers need, and its reading at the resolved shutter to 1e-290 cd/m²", async () => {
    const flash = { flash: { output: { candelaSeconds: 1e9 }, position: { xM: 0, yM: 0, heightM: 1 } } };
    // 3.2e-291 cd/m² over the 1 s window: refused before; at the resolved shutter it is above 1e-290.
    await renders(uniform(1e-299, { illumination: flash }), "1e-299, default");
    await renders(uniform(1e-299, { illumination: flash, ...f16 }), "1e-299, f/16");
    await refused(uniform(1e-299, { illumination: flash, exposure: { mode: "manual", shutterSeconds: 30, iso: "auto" } }), floorText("1.06103e-292", false), "1e-299, 30 s");
    // The reading at 1/125 s, not the 1 s reading (3.1831e-295).
    await refused(uniform(1e-303, { illumination: flash }), floorText("3.97887e-293", false), "1e-303, default");
    for (const [label, more] of exposures.filter(([label]) => label !== "default" && label !== "manual f/16 1/8000 s" && label !== "manual 30 s Auto ISO"))
      await expect(simulateCapture(uniform(1e-45, { illumination: leastFlash, ...more })), label).rejects.toThrow(/^The scene's metered luminance \(.* is below 1e-290 cd\/m²/u);
    await renders(uniform(0, { illumination: flash }), "reflectance 0");
  }, scaledTimeout(60_000));

  it("(c) refuses a mean reflectance the standard exposure cannot hold under a strong light, and renders the same lights on 1e-290", async () => {
    const closeFlash = { flash: { output: { candelaSeconds: 1e9 }, position: near } };
    const points = { points: Array.from({ length: 8 }, () => ({ illuminant: "cie-a" as const, position: near, intensity: { candela: 1e9 } })) };
    // Each failed after validation before ("exposure.standardExposureIlluminanceLux is not finite").
    await refused(uniform(1e-302, { illumination: closeFlash, ...f16 }), strongText("9.40981e-285"), "flash, 1e-302");
    await refused(uniform(1e-304, { illumination: closeFlash, ...f16 }), strongText("9.40981e-287"), "flash, 1e-304");
    await expect(simulateCapture(uniform(1e-304, { illumination: points, exposure: { mode: "shutter-priority", shutterSeconds: 1 / 8000 } }))).rejects.toThrow(
      /^The scene's metered luminance \(.* cd\/m²\) is too low for exposure\.standardExposureIlluminanceLux/u);
    await expect(simulateCapture(uniform(1e-303, { illumination: points, lens: { ideal: { focalLengthMm: 50 }, fNumber: 128 }, exposure: { mode: "manual", shutterSeconds: 1 / 8000, iso: 100 } })))
      .rejects.toThrow(/^The scene's metered luminance \(.* cd\/m²\) is too low for exposure\.standardExposureIlluminanceLux/u);
    // Reflectance 0 under these lights, 12 rows: the default and manual f/16 render with both lights, and so does aperture priority with the
    // close flash alone (a flash alone in aperture priority with a fixed ISO resolves as manual, #639). Manual 30 s Auto ISO, program and
    // shutter priority with both lights, and aperture priority with the points, meter 0 cd/m² and are refused by #909's text.
    const zero: Record<string, string> = { "manual 30 s Auto ISO": 'manual" with exposure.iso "auto', "aperture priority": "aperture-priority", program: "program",
      "shutter priority 1/8000 s": "shutter-priority" };
    for (const [label, more] of exposures) for (const lights of [closeFlash, points]) {
      await renders(uniform(1e-290, { illumination: lights, ...more }), label);
      const mode = label === "aperture priority" && lights === closeFlash ? undefined : zero[label];
      if (mode === undefined) await renders(uniform(0, { illumination: lights, ...more }), label + ", reflectance 0");
      else await refused(uniform(0, { illumination: lights, ...more }), 'The scene meters 0 cd/m², so exposure.mode "' + mode + '" has nothing to set the exposure from: ' +
        "raise illuminanceLux, the lights of illumination or the scene's reflectance, or use exposure.mode \"manual\" with a fixed exposure.iso, which renders black.", label + ", reflectance 0");
    }
  }, scaledTimeout(120_000));
});

describe("a caller camera preset's shortest shutter is at least 1 ns (#879)", () => {
  const brightest = { flash: { illuminant: DEEP_RED, output: { candelaSeconds: 1e9 }, position: AT_1_MM },
    points: Array.from({ length: 8 }, () => ({ illuminant: DEEP_RED, position: AT_1_MM, intensity: { candela: 1e9 } })) };
  const preset = (minimum: number): GenericEquipmentTierPreset => {
    const copy = structuredClone(GENERIC_TIER_ASSETS.find((entry) => entry.tier === "professional")!);
    (copy.body.exposure.shutter.durationSecondsRange.value as { minimum: number }).minimum = minimum;
    return copy;
  };
  const request = (minimum: number, more: Partial<SimulateCaptureOptions>): SimulateCaptureOptions => ({ camera: preset(minimum), scene: { preset: "uniform", reflectance: 1 },
    subjectDistanceM: 2, output: { width: 8, height: 8, format: "srgb-16", whiteBalance: { kelvin: 4500 } }, ...more });
  const worst = { lens: { ideal: { focalLengthMm: 50 }, fNumber: 0.5 }, sensor: { pixelPitchMicrometers: 1000 } } as const;

  it("renders the brightest lights at the white level with a shortest shutter of 1e-9 s", async () => {
    // At 1 ns the flash gives about 1.25e10 W per pixel, under the declared 1e15 W.
    for (const exposure of [{ mode: "manual", shutterSeconds: 1e-9, iso: 100 }, { mode: "program", compensationStops: 10 }] as const) {
      // Program mode resolves the f-number, so it takes the ideal lens without one.
      const lens = exposure.mode === "program" ? { ideal: worst.lens.ideal } : worst.lens;
      const result = await simulateCapture(request(1e-9, { ...worst, lens, illumination: brightest, exposure }));
      expect(Array.from(result.image.samples).every((value) => value === 65535), exposure.mode).toBe(true);
    }
  }, scaledTimeout(60_000));

  it("refuses a shortest shutter below 1e-9 s by name, with and without illumination", async () => {
    // On the parent commit the 1e-15 s preset with the lights failed after validation ("operatingRange must authorize ..."); the others rendered.
    for (const minimum of [9.99e-10, 1e-15]) for (const more of [{ exposure: { mode: "manual", shutterSeconds: minimum, iso: 100 } }, { ...worst, illumination: brightest,
      exposure: { mode: "manual", shutterSeconds: minimum, iso: 100 } }] as Partial<SimulateCaptureOptions>[]) {
      const attempt = simulateCapture(request(minimum, more));
      await expect(attempt).rejects.toThrow(InvalidConfigurationError);
      await expect(attempt).rejects.toThrow("camera.body.exposure.shutter.durationSecondsRange.value.minimum must be at least 1e-9 s.");
    }
  }, scaledTimeout(30_000));
});

describe("a scene that meters 0 cd/m² is refused with the options that decide it (#909)", () => {
  const base: SimulateCaptureOptions = { camera: "professional", subjectDistanceM: 2, scene: { preset: "uniform", reflectance: 0 }, output: { width: 8, height: 8 } };
  const text = (mode: string, autoIso: boolean): InvalidConfigurationError => new InvalidConfigurationError('The scene meters 0 cd/m², so exposure.mode "' + mode + '"' +
    (autoIso ? ' with exposure.iso "auto"' : "") + " has nothing to set the exposure from: raise illuminanceLux, the lights of illumination or the scene's reflectance, " +
    'or use exposure.mode "manual" with a fixed exposure.iso, which renders black.');
  const flash = { flash: { output: { guideNumberM: 10 }, position: { xM: 0, yM: 0, heightM: 1 } } };
  const maximum = (r: Awaited<ReturnType<typeof simulateCapture>>): number => Math.max(...r.image.samples);

  it("refuses an automatic mode or Auto ISO on reflectance 0, naming the mode and Auto ISO", async () => {
    // Each was refused before with "Exposure could not be resolved (blocked); the scene may have no signal."
    for (const [exposure, mode, autoIso] of [[{ mode: "program" }, "program", false], [{ mode: "program", iso: "auto" }, "program", true],
      [{ mode: "shutter-priority", shutterSeconds: 1 / 125 }, "shutter-priority", false], [{ mode: "aperture-priority" }, "aperture-priority", false],
      [{ mode: "manual", shutterSeconds: 1 / 125, iso: "auto" }, "manual", true]] as const)
      await expect(simulateCapture({ ...base, exposure }), JSON.stringify(exposure)).rejects.toThrow(text(mode, autoIso));
    await expect(simulateCapture({ ...base, illumination: flash, exposure: { mode: "program" } })).rejects.toThrow(text("program", false));
  }, scaledTimeout(30_000));

  it("renders black in manual with a fixed ISO, and with a flash alone in aperture priority", async () => {
    // The maximum 8-bit sample is 1 (the sensor's noise and offset), as before.
    expect(maximum(await simulateCapture({ ...base, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } }))).toBe(1);
    expect(maximum(await simulateCapture({ ...base, illumination: flash, exposure: { mode: "aperture-priority" } }))).toBe(1);
  }, scaledTimeout(30_000));
});
