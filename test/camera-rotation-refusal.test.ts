// SPDX-License-Identifier: Apache-2.0
/**
 * #908 (2.31.0; rule 12): a camera rotation that turns part of the frame to or past 90° from where the exposure started has no scene
 * plane to read. The engine refused the ray inside the calculation ("Inverse camera rotation maps the requested captured ray to or behind
 * the reference camera plane.", InvalidScientificInputError; with lens.defocus "lens.defocus: a lattice point's ray points to or behind
 * the reference camera plane."); runCapture refuses it by the motion options.
 */
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, prepareDisplayView, prepareLayeredChartScenes, simulateCapture, simulateDisplayView, simulateExposureBuildUp,
  type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const TEXT = "motion.angularVelocityRadPerSec or motion.handheld turns the camera to or past 90° from where the exposure started for part of the frame: " +
  "lower the rotation or exposure.shutterSeconds.";
const base: SimulateCaptureOptions = { camera: "professional", subjectDistanceM: 2, scene: { preset: "slanted-edge" }, output: { width: 8, height: 8 },
  exposure: { mode: "manual", shutterSeconds: 30, iso: 100 } };
const turning = (axis: "yaw" | "pitch" | "roll", rate: number, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions =>
  ({ ...base, ...more, motion: { ...more.motion, angularVelocityRadPerSec: { [axis]: rate } } });
const refused = async (attempt: Promise<unknown>, label: string): Promise<void> => {
  await expect(attempt, label).rejects.toThrow(new InvalidConfigurationError(TEXT));
};

describe("camera rotation past 90° is refused by the motion options (#908)", () => {
  it("refuses yaw and pitch of 0.1 rad/s over 30 s, with lens.defocus, with a rolling shutter and through the display view and the build-up", async () => {
    await refused(simulateCapture(turning("yaw", 0.1)), "yaw");
    await refused(simulateCapture(turning("pitch", 0.1)), "pitch");
    await refused(simulateCapture(turning("yaw", 0.1, { lens: { focusDistanceM: 3, defocus: { model: "geometric-disc" } } })), "lens.defocus");
    await refused(simulateCapture(turning("yaw", 0.1, { motion: { shutter: "rolling" } })), "rolling");
    await refused(simulateDisplayView(turning("yaw", 0.1), { width: 8, height: 8 }), "simulateDisplayView");
    await refused(prepareDisplayView(turning("yaw", 0.1)), "prepareDisplayView");
    await refused(simulateExposureBuildUp(turning("yaw", 0.1), { fractions: [0.5, 1] }), "simulateExposureBuildUp");
  }, scaledTimeout(60_000));

  it("renders yaw 0.05 rad/s and roll 1 rad/s over 30 s", async () => {
    await expect(simulateCapture(turning("yaw", 0.05))).resolves.toBeDefined();
    await expect(simulateCapture(turning("roll", 1))).resolves.toBeDefined();
  }, scaledTimeout(60_000));

  it("refuses an ideal fisheye's display view and prepared view at yaw 0.1 and pitch 0.1 rad/s with a rolling shutter; still and yaw 0.02 render", async () => {
    // Each refusal was "simulateDisplayView with lens.projection, camera rotation reads the scene through the lens up to 0 sites beyond the native
    // raster's outer site centres ..., and there (0.038 mm from the axis) its ray does not point toward the scene plane." (display-view-lens-signal.ts).
    const fisheye = { lens: { ideal: { focalLengthMm: 8 }, projection: "fisheye-equidistant", fNumber: 8 } } as Partial<SimulateCaptureOptions>, view = { width: 8, height: 8 };
    for (const [label, options] of [["yaw", turning("yaw", 0.1, fisheye)], ["pitch, rolling", turning("pitch", 0.1, { ...fisheye, motion: { shutter: "rolling" } })]] as const) {
      await refused(simulateDisplayView(options, view), "view, " + label);
      await refused((async (): Promise<unknown> => (await prepareDisplayView(options, { gpu: "off" })).render(view))(), "prepared view, " + label);
    }
    await expect(simulateDisplayView({ ...base, ...fisheye }, view)).resolves.toBeDefined();
    await expect(simulateDisplayView(turning("yaw", 0.02, fisheye), view)).resolves.toBeDefined();
    // A still lens whose field passes 90° keeps the lens's own text.
    await expect(simulateDisplayView({ ...base, lens: { ideal: { focalLengthMm: 1 }, projection: "fisheye-equidistant", fNumber: 8 }, sensor: { pixelPitchMicrometers: 400 } }, view))
      .rejects.toThrow(/^simulateDisplayView with lens\.projection reads the scene through the lens .* its ray does not point toward the scene plane\.$/u);
  }, scaledTimeout(60_000));

  it("refuses a layered scene's capture and display view with the same rotation, and renders them at yaw 0.05 rad/s", async () => {
    await prepareLayeredChartScenes();
    const scene = { kind: "layered-chart", cards: [
      { distanceM: 1.6, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } },
      { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 } }],
    backPlane: { distanceM: 3, reflectance: 0.5 } } as SimulateCaptureOptions["scene"];
    const view = { width: 8, height: 8 };
    await refused(simulateCapture(turning("yaw", 0.1, { scene })), "layered");
    // The layered lattice refuses the ray itself: a prepared view reads the lattice in render(), outside runCapture. Each was refused
    // before with "Layered scene: a lattice point's ray does not point toward the scene."
    await refused(simulateDisplayView(turning("yaw", 0.1, { scene }), view), "layered view, yaw");
    await refused(simulateDisplayView(turning("pitch", 0.1, { scene, motion: { shutter: "rolling" } }), view), "layered view, pitch, rolling");
    await refused((async (): Promise<unknown> => (await prepareDisplayView(turning("yaw", 0.1, { scene }), { gpu: "off" })).render(view))(), "prepared layered view's render()");
    await expect(simulateCapture(turning("yaw", 0.05, { scene }))).resolves.toBeDefined();
    await expect(simulateDisplayView(turning("yaw", 0.05, { scene }), view)).resolves.toBeDefined();
  }, scaledTimeout(60_000));

  it("refuses an ideal fisheye's capture and build-up at yaw 0.1, pitch 0.1 with a rolling shutter and handheld with yaw 0.1 rad/s (#908)", async () => {
    // Each was "Planar scene query does not point toward the scene plane." (the scene-plane query, a lens field mapping with rotation).
    const lens = (projection: string): Partial<SimulateCaptureOptions> => ({ lens: { ideal: { focalLengthMm: 8 }, projection, fNumber: 8 } } as Partial<SimulateCaptureOptions>);
    const fisheye = lens("fisheye-equidistant"), fractions = { fractions: [0.5, 1] };
    for (const [label, options] of [["yaw", turning("yaw", 0.1, fisheye)], ["pitch, rolling", turning("pitch", 0.1, { ...fisheye, motion: { shutter: "rolling" } })],
      ["handheld, yaw", turning("yaw", 0.1, { ...fisheye, motion: { handheld: { seed: 7 } } })]] as const) {
      await refused(simulateCapture(options), "capture, " + label);
      await refused(simulateExposureBuildUp(options, fractions), "build-up, " + label);
    }
    for (const projection of ["fisheye-equisolid-angle", "fisheye-stereographic", "fisheye-orthographic", "equirectangular"]) await refused(simulateCapture(turning("yaw", 0.1, lens(projection))), projection);
    for (const [label, options] of [["still", { ...base, ...fisheye }], ["yaw 0.02", turning("yaw", 0.02, fisheye)], ["handheld", { ...base, ...fisheye, motion: { handheld: { seed: 7 } } }]] as const) {
      await expect(simulateCapture(options), "capture, " + label).resolves.toBeDefined();
      await expect(simulateExposureBuildUp(options, fractions), "build-up, " + label).resolves.toBeDefined();
    }
  }, scaledTimeout(120_000));

  it("refuses a 1 mm fisheye at 245 µm sites, which renders still, at yaw 0.001 rad/s over 30 s (#908)", async () => {
    // It was "Planar scene query does not point toward the scene plane." The still frame ends inside the lens's field (1.5708 mm from the axis).
    const options = { ...base, lens: { ideal: { focalLengthMm: 1 }, projection: "fisheye-equidistant", fNumber: 8 }, sensor: { pixelPitchMicrometers: 245 } } as SimulateCaptureOptions;
    await expect(simulateCapture(options)).resolves.toBeDefined();
    await refused(simulateCapture(turning("yaw", 0.001, options)), "yaw 0.001");
  }, scaledTimeout(60_000));
});
