// SPDX-License-Identifier: Apache-2.0
/**
 * #886 (#730 facade-05, 2.31.0; rule 12): a fixed setting outside the camera's range or setting grid is refused by its option and
 * range (InvalidConfigurationError). Before, the resolvers refused the same requests by their own fields (manualAperture,
 * manualShutterSeconds, isoControl.iso, selectedFocalLengthMm, projectionModel) with no range, as InvalidScientificInputError for
 * the four settings. The check uses the resolver's own comparisons (settingEquals), so what it accepts the resolver accepts.
 */
import { describe, expect, it } from "vitest";
import { GENERIC_TIER_ASSETS } from "../src/equipment/generic-tier-assets.js";
import { calculateSensorFigures, InvalidConfigurationError, prepareDisplayView, resolveSensorProfile, simulateCapture, simulateDisplayView, simulateIdealReference,
  type GenericEquipmentTierPreset, type SimulateCaptureOptions } from "../src/index.js";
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
  // The grids hold the facade's reference exposure (f/8, 1/125 s): without 1/125 s a preset fails after validation
  // ("referenceExposure.shutterSeconds is not present in the resolved discrete equipment setting grid."), as before #886.
  const preset = (): GenericEquipmentTierPreset => {
    const copy = structuredClone(GENERIC_TIER_ASSETS.find((entry) => entry.tier === "professional")!) as unknown as {
      body: { exposure: { shutter: { settingGrid: unknown; durationSecondsRange: { evidence: unknown } } } };
      lens: { exposure: { aperture: { settingGrid: unknown }; evidence: unknown } } };
    const evidence = copy.body.exposure.shutter.durationSecondsRange.evidence;
    copy.body.exposure.shutter.settingGrid = { kind: "discrete-values", values: { value: shutters, evidence } };
    copy.lens.exposure.aperture.settingGrid = { kind: "discrete-values", values: { value: apertures, evidence } };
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
