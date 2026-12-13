// SPDX-License-Identifier: Apache-2.0
/**
 * #908 (2.31.0): a still projection lens whose field ends inside the frame, or inside what the frame's corner sites read (the query
 * offsets, lens.psf's and lens.diffraction's kernel taps), is refused by the request with the lens's text. Before, the capture failed
 * inside the calculation with "Planar scene query does not point toward the scene plane.", the lens's own InvalidScientificInputError
 * (image circle, equirectangular domain), "lens.defocus: a lattice point's ray …" for lens.diffraction, or an unrelated text.
 */
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, prepareLayeredChartScenes, serializeSimulatedCaptureDngFromParts, simulateCapture, simulateCaptureFromParts,
  simulateDisplayView, simulateExposureBuildUp, simulateIdealReference, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const HINT = " The frame reaches past what this lens projects onto the scene plane: use a longer lens.focalLengthMm or a smaller frame.";
const RAY = "lens.projection: A ray does not point toward the scene plane." + HINT;
// A 1 mm lens, 8×8 sites: the equidistant field ends 1.5708 mm from the axis.
const lens = (projection = "fisheye-equidistant", more: object = {}): NonNullable<SimulateCaptureOptions["lens"]> =>
  ({ ideal: { focalLengthMm: 1 }, projection, fNumber: 8, ...more }) as NonNullable<SimulateCaptureOptions["lens"]>;
const at = (pitch: number, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2,
  scene: { preset: "slanted-edge" }, output: { width: 8, height: 8 }, exposure: { mode: "manual", shutterSeconds: 30, iso: 100 }, lens: lens(), ...more,
  sensor: { pixelPitchMicrometers: pitch, ...more.sensor } });
const refused = async (attempt: Promise<unknown>, text: string, label: string): Promise<void> => {
  await expect(attempt, label).rejects.toThrow(new InvalidConfigurationError(text));
};
const renders = async (attempt: Promise<unknown>, label: string): Promise<void> => {
  await expect(attempt, label).resolves.toBeDefined();
};

describe("a still projection lens whose field ends inside what the frame reads is refused (#908)", () => {
  it("names the cause for each projection: the ray, the image circle or the equirectangular domain", async () => {
    for (const [projection, pitch, cause] of [
      ["fisheye-equidistant", 300, "A ray does not point toward the scene plane."],
      ["fisheye-stereographic", 400, "A ray does not point toward the scene plane."],
      ["fisheye-equisolid-angle", 400, "Image radius lies outside the fisheye-equisolid-angle image circle."],
      ["fisheye-orthographic", 200, "Image radius lies outside the fisheye-orthographic image circle."],
      ["equirectangular", 400, "imagePointMm lies outside the equirectangular longitude/latitude domain."]] as const) {
      await refused(simulateCapture(at(pitch, { lens: lens(projection) })), "lens.projection: " + cause + HINT, projection);
    }
    const distortion = { kind: "brown-conrady", profile: { normalizationRadiusMm: 1, maximumNormalizedRadius: 3, coefficients: { k1: 0, k2: 0, k3: 0, p1: 0.05, p2: 0 } } };
    await renders(simulateCapture(at(200, { lens: lens(undefined, { distortion }) })), "brown-conrady, 200 µm");
    await refused(simulateCapture(at(205, { lens: lens(undefined, { distortion }) })),
      "lens.projection, lens.distortion: A ray does not point toward the scene plane." + HINT, "brown-conrady, 205 µm");
  }, scaledTimeout(60_000));

  it("refuses at the field's edge, with the query offsets of the anti-aliasing filter and the pixel aperture", async () => {
    for (const [label, sensor, inside, outside] of [["site centres", {}, 245, 250],
      ["four-spot, 2×2 box", { antiAliasing: { kind: "four-spot" }, pixelAperture: { kind: "box", samplesPerAxis: 2 } }, 210, 212],
      ["four-spot, 5×5 box", { antiAliasing: { kind: "four-spot" }, pixelAperture: { kind: "box", samplesPerAxis: 5 } }, 205, 208]] as const) {
      await renders(simulateCapture(at(inside, { sensor } as Partial<SimulateCaptureOptions>)), label + ", " + inside + " µm");
      await refused(simulateCapture(at(outside, { sensor } as Partial<SimulateCaptureOptions>)), RAY, label + ", " + outside + " µm");
    }
  }, scaledTimeout(60_000));

  it("refuses with the reach of lens.diffraction's and lens.psf's kernels, a moving subject, lens.defocus, the build-up and the parts", async () => {
    await renders(simulateCapture(at(200, { lens: lens(undefined, { diffraction: "circular-aperture" }) })), "lens.diffraction, 200 µm");
    await refused(simulateCapture(at(230, { lens: lens(undefined, { diffraction: "circular-aperture" }) })), RAY, "lens.diffraction, 230 µm");
    // A lens.psf from a 100 µm capture's diffraction, its field grid widened tenfold so that it covers the frame.
    const source = await simulateCapture(at(100, { lens: lens(undefined, { diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }) }));
    const psf = structuredClone(source.request.diffraction!.psf) as unknown as { configuration: { psf: { profile: {
      axes: { fieldXmm: number[]; fieldYmm: number[] }; nodes: { coordinate: { fieldXmm: number; fieldYmm: number } }[] } } } };
    const profile = psf.configuration.psf.profile;
    profile.axes.fieldXmm = profile.axes.fieldXmm.map((v) => v * 10);
    profile.axes.fieldYmm = profile.axes.fieldYmm.map((v) => v * 10);
    for (const node of profile.nodes) { node.coordinate.fieldXmm *= 10; node.coordinate.fieldYmm *= 10; }
    await renders(simulateCapture(at(200, { lens: lens(undefined, { psf }) })), "lens.psf, 200 µm");
    await refused(simulateCapture(at(220, { lens: lens(undefined, { psf }) })), RAY, "lens.psf, 220 µm");
    const subject = { motion: { subject: { velocityMPerSec: { x: 0.5 } } } } as Partial<SimulateCaptureOptions>;
    await renders(simulateCapture(at(245, subject)), "motion.subject, 245 µm");
    await refused(simulateCapture(at(250, subject)), RAY, "motion.subject, 250 µm");
    await refused(simulateCapture(at(400, { lens: lens(undefined, { focusDistanceM: 3, defocus: { model: "geometric-disc" } }), exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } })),
      RAY, "lens.defocus, 400 µm");
    await refused(simulateExposureBuildUp(at(400), { fractions: [0.5, 1] }), RAY, "build-up");
    await refused(simulateCaptureFromParts(at(400), []), RAY, "simulateCaptureFromParts");
    await refused(serializeSimulatedCaptureDngFromParts(at(400, { output: { width: 8, height: 8, format: "dng" } }), []), RAY, "serializeSimulatedCaptureDngFromParts");
  }, scaledTimeout(120_000));

  it("leaves the ideal reference, the display view, a layered scene and a catalogue fisheye as they were", async () => {
    await renders(simulateIdealReference(at(400)), "ideal reference");
    await expect(simulateDisplayView(at(400), { width: 8, height: 8 })).rejects.toThrow(
      /^simulateDisplayView with lens\.projection reads the scene through the lens .* its ray does not point toward the scene plane\.$/u);
    await prepareLayeredChartScenes();
    const scene = { kind: "layered-chart", cards: [{ distanceM: 1.6, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } }],
      backPlane: { distanceM: 3, reflectance: 0.5 } } as SimulateCaptureOptions["scene"];
    await expect(simulateCapture(at(400, { scene }))).rejects.toThrow(/^Layered chart scenes with a fisheye lens render only within 75° of the axis/u);
    await renders(simulateCapture({ camera: "professional", subjectDistanceM: 2, scene: { preset: "slanted-edge" }, output: { width: 8, height: 8 },
      exposure: { mode: "manual", shutterSeconds: 30, iso: 100 }, lens: { catalogue: "pv-15-2.8-fisheye-pro", fNumber: 8 } }), "catalogue fisheye");
  }, scaledTimeout(120_000));
});
