// SPDX-License-Identifier: Apache-2.0
/**
 * #886 (#730 facade-05, 2.31.0; rule 12): a fixed setting outside the camera's range or setting grid is refused by its option and
 * range (InvalidConfigurationError). Before, the resolvers refused the same requests by their own fields (manualAperture,
 * manualShutterSeconds, isoControl.iso, selectedFocalLengthMm, projectionModel) with no range, as InvalidScientificInputError for
 * the four settings. The check uses the resolver's own comparisons (settingEquals; an ISO exactly, as the ISO signal chain matches it, #917),
 * so what it accepts the resolver accepts.
 */
import { describe, expect, it } from "vitest";
import { GENERIC_TIER_ASSETS } from "../src/equipment/generic-tier-assets.js";
import { calculateSensorFigures, InvalidConfigurationError, prepareDisplayView, resolveSensorProfile, SENSOR_PROFILE_IDS, simulateCapture, simulateDisplayView,
  simulateIdealReference, type GenericEquipmentTierPreset, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const CAMERAS = [undefined, "consumer", "prosumer", "professional"] as const;
const ISO_MAXIMUM = { undefined: 25600, consumer: 6400, prosumer: 12800, professional: 25600 } as const;
const SHUTTER_RANGE = "body's shutter range, 0.000125 s to 30 s.";
const request = (more: Partial<SimulateCaptureOptions>, camera?: (typeof CAMERAS)[number]): SimulateCaptureOptions =>
  ({ ...(camera ? { camera } : {}), scene: { preset: "uniform" }, output: { width: 8, height: 8 }, ...more });
const refused = async (attempt: Promise<unknown>, text: string): Promise<void> => {
  await expect(attempt).rejects.toThrow(InvalidConfigurationError);
  await expect(attempt).rejects.toThrow(text);
};

describe("a fixed setting outside the camera's range is refused by its option (#886)", () => {
  it("lens.fNumber outside the camera's own lens, for the default camera and each tier, in manual and aperture priority", async () => {
    for (const camera of CAMERAS) for (const mode of ["manual", "aperture-priority"] as const) {
      for (const fNumber of [0.5, 1, 1.4, 2.8, 3.9, 22, 64])
        await refused(simulateCapture(request({ lens: { fNumber }, exposure: { mode } }, camera)), "lens.fNumber " + fNumber + " is outside the camera's lens range f/4–f/16.");
      for (const fNumber of [4, 9.1, 16]) await expect(simulateCapture(request({ lens: { fNumber }, exposure: { mode } }, camera))).resolves.toBeDefined();
    }
  }, scaledTimeout(120_000));

  it("exposure.shutterSeconds and exposure.iso, with their ranges and the body's ISO settings", async () => {
    for (const mode of ["manual", "shutter-priority"] as const) for (const shutterSeconds of [60, 1e-5])
      await refused(simulateCapture(request({ exposure: { mode, shutterSeconds } })), "exposure.shutterSeconds " + shutterSeconds + " is outside the " + SHUTTER_RANGE);
    const settings = "100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 16000, 20000, 25600.";
    for (const mode of ["manual", "aperture-priority", "shutter-priority", "program"] as const) {
      await refused(simulateCapture(request({ exposure: { mode, iso: 50 } })), "exposure.iso 50 is outside the body's ISO range, ISO 100 to 25600.");
      await refused(simulateCapture(request({ exposure: { mode, iso: 51200 } })), "exposure.iso 51200 is outside the body's ISO range, ISO 100 to 25600.");
      await refused(simulateCapture(request({ exposure: { mode, iso: 123 } })), "exposure.iso 123 is not one of the camera's settings: " + settings);
    }
    for (const camera of CAMERAS)
      await refused(simulateCapture(request({ exposure: { mode: "manual", iso: 50 } }, camera)), "exposure.iso 50 is outside the body's ISO range, ISO 100 to " + ISO_MAXIMUM[String(camera) as keyof typeof ISO_MAXIMUM] + ".");
  }, scaledTimeout(60_000));

  it("refuses the same through the display view, prepareDisplayView and simulateIdealReference", async () => {
    await refused(simulateDisplayView(request({ exposure: { mode: "manual", shutterSeconds: 60 } }), { width: 8, height: 8 }), "exposure.shutterSeconds 60 is outside the " + SHUTTER_RANGE);
    await refused(prepareDisplayView(request({ exposure: { mode: "manual", iso: 50 } })), "exposure.iso 50 is outside the body's ISO range, ISO 100 to 25600.");
    await refused(simulateIdealReference(request({ lens: { fNumber: 2.8 } })), "lens.fNumber 2.8 is outside the camera's lens range f/4–f/16.");
  }, scaledTimeout(60_000));

  it("lens.focalLengthMm and lens.projection", async () => {
    await refused(simulateCapture(request({ lens: { focalLengthMm: 85 } })),
      "lens.focalLengthMm 85 is outside the camera's lens range, 50 mm to 50 mm; lens.ideal, lens.prime and lens.catalogue set other lenses.");
    await refused(simulateCapture(request({ lens: { projection: "equisolid" } as never })), "lens.projection must be one of rectilinear, fisheye-equidistant, fisheye-equisolid-angle, " +
      "fisheye-stereographic, fisheye-orthographic, equirectangular.");
  }, scaledTimeout(30_000));

  it("calculateSensorFigures names its own iso option", async () => {
    const profile = resolveSensorProfile("full-frame-24mp-bsi-2020s");
    await refused(calculateSensorFigures({ profile, iso: 50 }), "iso 50 is outside the body's ISO range, ISO 100 to 51200.");
    await expect(calculateSensorFigures({ profile, iso: 50 })).rejects.not.toThrow("exposure.iso");
    await refused(calculateSensorFigures({ profile, iso: 123 }), "iso 123 is not one of the camera's settings: 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, " +
      "2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 16000, 20000, 25600, 32000, 40000, 51200.");
  }, scaledTimeout(30_000));
});

describe("a caller camera preset's discrete aperture and shutter grids (#886)", () => {
  const apertures = [4, 5.6, 8, 11, 16], shutters = [0.000125, 0.001, 0.008, 0.1, 1, 30];
  type Copy = { body: { exposure: { shutter: { settingGrid: unknown; durationSecondsRange: { value: { maximum: number }; evidence: unknown } } } };
    lens: { exposure: { aperture: { settingGrid: unknown; narrowestAvailableFNumber: { value: number } }; evidence: unknown } } };
  // The grids hold the facade's reference exposure (f/8, 1/125 s); a preset without it is refused by its fields (below).
  const preset = (change: (copy: Copy) => void = () => undefined, apertureGrid = apertures, shutterGrid = shutters): GenericEquipmentTierPreset => {
    const copy = structuredClone(GENERIC_TIER_ASSETS.find((entry) => entry.tier === "professional")!) as unknown as Copy;
    const evidence = copy.body.exposure.shutter.durationSecondsRange.evidence;
    copy.body.exposure.shutter.settingGrid = { kind: "discrete-values", values: { value: shutterGrid, evidence } };
    copy.lens.exposure.aperture.settingGrid = { kind: "discrete-values", values: { value: apertureGrid, evidence } };
    change(copy);
    return copy as unknown as GenericEquipmentTierPreset;
  };
  const at = (fNumber: number, shutterSeconds: number): Promise<unknown> =>
    simulateCapture({ camera: preset(), scene: { preset: "uniform" }, output: { width: 8, height: 8 }, lens: { fNumber }, exposure: { mode: "manual", shutterSeconds, iso: 100 } });

  it("refuses a value off the grid with the list, and renders every setting and a value one ulp from one", async () => {
    await refused(at(6, 0.008), "lens.fNumber 6 is not one of the camera's settings: 4, 5.6, 8, 11, 16.");
    await refused(at(8, 0.002), "exposure.shutterSeconds 0.002 is not one of the camera's settings: 0.000125, 0.001, 0.008, 0.1, 1, 30.");
    for (const fNumber of apertures) await expect(at(fNumber, 0.008), "f/" + fNumber).resolves.toBeDefined();
    for (const shutterSeconds of shutters) await expect(at(8, shutterSeconds), shutterSeconds + " s").resolves.toBeDefined();
    // The resolver's grid test admits a setting within 32 ulp; the check uses the same function.
    await expect(at(5.6 * (1 + Number.EPSILON), 0.008)).resolves.toBeDefined();
    await expect(at(8, 0.1 * (1 + Number.EPSILON))).resolves.toBeDefined();
  }, scaledTimeout(60_000));

  it("refuses a preset without the exposure reference (f/8, 1/125 s) by its fields, in every mode", async () => {
    const aperture = "camera.lens.exposure.aperture must offer f/8, the capture's exposure reference.";
    const shutter = "camera.body.exposure.shutter must offer 1/125 s (0.008 s), the capture's exposure reference.";
    const continuous = { kind: "continuous-within-range" };
    // Before, every mode failed after validation ("referenceExposure.aperture is not present in the resolved discrete equipment setting
    // grid.", "... lies outside the resolved equipment capability range.", InvalidScientificInputError), and the request without
    // exposure options was refused by a setting the caller did not give ("lens.fNumber 8 is outside ...").
    const cases: [string, GenericEquipmentTierPreset, string, number, number][] = [
      ["shutter grid without 1/125 s", preset(undefined, apertures, shutters.filter((t) => t !== 0.008)), shutter, 8, 0.001],
      ["aperture grid without f/8", preset(undefined, apertures.filter((n) => n !== 8)), aperture, 5.6, 0.008],
      ["shutter range 1/8000 to 1/250 s", preset((copy) => { copy.body.exposure.shutter.settingGrid = continuous; copy.body.exposure.shutter.durationSecondsRange.value.maximum = 1 / 250; }),
        shutter, 8, 1 / 500],
      ["aperture range f/4 to f/5.6", preset((copy) => { copy.lens.exposure.aperture.settingGrid = continuous; copy.lens.exposure.aperture.narrowestAvailableFNumber.value = 5.6; }),
        aperture, 4, 0.008]];
    for (const [label, camera, text, fNumber, shutterSeconds] of cases) {
      const requests: [string, Partial<SimulateCaptureOptions>][] = [["no exposure options", {}],
        ["manual", { lens: { fNumber }, exposure: { mode: "manual", shutterSeconds, iso: 100 } }],
        ["manual Auto ISO", { lens: { fNumber }, exposure: { mode: "manual", shutterSeconds, iso: "auto" } }],
        ["aperture priority", { lens: { fNumber }, exposure: { mode: "aperture-priority", iso: 100 } }],
        ["aperture priority Auto ISO", { lens: { fNumber }, exposure: { mode: "aperture-priority", iso: "auto", autoIso: { slowestPreferredShutterSeconds: "auto" } } }],
        ["shutter priority", { exposure: { mode: "shutter-priority", shutterSeconds, iso: 100 } }],
        ["shutter priority Auto ISO", { exposure: { mode: "shutter-priority", shutterSeconds, iso: "auto" } }],
        ["program", { exposure: { mode: "program" } }], ["program Auto ISO", { exposure: { mode: "program", iso: "auto" } }]];
      for (const [mode, more] of requests) {
        const attempt = simulateCapture({ camera, scene: { preset: "uniform" }, output: { width: 8, height: 8 }, ...more });
        await expect(attempt, label + ", " + mode).rejects.toThrow(InvalidConfigurationError);
        await expect(attempt, label + ", " + mode).rejects.toThrow(text);
      }
    }
  }, scaledTimeout(60_000));

  // The renders that take under a second each are one test. PV 800 9 has one test per mode: each of its 64 × 64 captures is one call
  // (64 to 75 s under coverage on a 4-CPU Xeon) and cannot be divided. The three timeouts sum to the single test's 120 s.
  it("renders the tiers, each sensor profile, lens.ideal from f/0.5 to f/128, the narrowed lens.ideal and lens.prime, which keep their reference", async () => {
    for (const camera of CAMERAS) for (const mode of ["manual", "aperture-priority", "shutter-priority", "program"] as const)
      await expect(simulateCapture(request({ exposure: { mode } }, camera)), camera + " " + mode).resolves.toBeDefined();
    for (const id of SENSOR_PROFILE_IDS) for (const mode of ["manual", "program"] as const)
      await expect(simulateCapture(request({ sensor: { profile: resolveSensorProfile(id) }, exposure: { mode } })), id + " " + mode).resolves.toBeDefined();
    for (const fNumber of [0.5, 128]) for (const mode of ["manual", "aperture-priority"] as const)
      await expect(simulateCapture(request({ lens: { ideal: { focalLengthMm: 50 }, fNumber }, exposure: { mode } })), "ideal f/" + fNumber + " " + mode).resolves.toBeDefined();
    // lens.ideal narrowed to f/1.4–f/2 excludes f/8: the reference moves inside its range (#569).
    for (const lens of [{ ideal: { focalLengthMm: 50, widestFNumber: 1.4, narrowestFNumber: 2 } }, { prime: 35 }])
      for (const mode of ["shutter-priority", "program"] as const) await expect(simulateCapture(request({ lens, exposure: { mode } })), JSON.stringify(lens) + " " + mode).resolves.toBeDefined();
  }, scaledTimeout(10_000));

  // The catalogue's PV 800 9 (f/9–f/32) excludes f/8 too. Its vignetting is defined out to 1.468 half-diagonals, past its PSF reach on
  // 64 × 64 sites but not on 8 × 8.
  for (const mode of ["shutter-priority", "program"] as const)
    it(`renders the catalogue's PV 800 9, without f/8, in ${mode}, which keeps its reference`, async () => {
      await expect(simulateCapture(request({ lens: { catalogue: "pv-800-9" }, exposure: { mode }, output: { width: 64, height: 64 } })), mode).resolves.toBeDefined();
    }, scaledTimeout(55_000));
});

describe("what the check accepts, the resolver accepts (#886)", () => {
  it("renders each ISO setting, and both ends of the shutter and f-number ranges, in each mode that fixes them, for each tier", async () => {
    for (const camera of CAMERAS) {
      const tier = GENERIC_TIER_ASSETS.find((entry) => entry.tier === (camera ?? "professional"))!;
      const grid = tier.body.iso.standard.settingGrid as { kind: string; values?: readonly number[] };
      for (const iso of grid.values!) for (const mode of ["manual", "aperture-priority", "shutter-priority", "program"] as const)
        await expect(simulateCapture(request({ exposure: { mode, iso } }, camera)), camera + " ISO " + iso + " " + mode).resolves.toBeDefined();
      for (const shutterSeconds of [0.000125, 30]) for (const mode of ["manual", "shutter-priority"] as const)
        await expect(simulateCapture(request({ exposure: { mode, shutterSeconds } }, camera)), camera + " " + shutterSeconds + " s " + mode).resolves.toBeDefined();
      for (const fNumber of [4, 16]) for (const mode of ["manual", "aperture-priority"] as const)
        await expect(simulateCapture(request({ lens: { fNumber }, exposure: { mode } }, camera)), camera + " f/" + fNumber + " " + mode).resolves.toBeDefined();
    }
  }, scaledTimeout(300_000));
});
