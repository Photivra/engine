// SPDX-License-Identifier: Apache-2.0
/**
 * #908 (2.31.0; rule 12): a camera rotation that turns part of the frame to or past 90° from where the exposure started has no scene
 * plane to read. The engine refused the ray inside the calculation ("Inverse camera rotation maps the requested captured ray to or behind
 * the reference camera plane.", InvalidScientificInputError; with lens.defocus "lens.defocus: a lattice point's ray points to or behind
 * the reference camera plane."); runCapture refuses it by the motion options.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { nativeEnvironmentLeanStatistics, setNativeEnvironmentLeanExecutionEnabled } from "../src/capture/native-environment-lean.js";
import { InvalidConfigurationError, prepareDisplayView, prepareLayeredChartScenes, simulateCapture, simulateDisplayView, simulateExposureBuildUp,
  type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const TEXT = "motion.angularVelocityRadPerSec or motion.handheld turns part of the frame to or past 90° from where the exposure started at one of its sampled instants (sensor.temporalSampleCount): " +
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

  // #929: the check reads the capture's sampled instants, the temporal midpoints (i + ½)/N of the exposure: a turn of exactly 90° over the
  // exposure renders, and with 8 instants the last one, at 15/16, turns the frame's corner past 90° between a total of 95° and 97°.
  it("renders a yaw of exactly 90° over the exposure, and with 8 temporal samples 95°; refuses 97° (#929)", async () => {
    const degrees = (total: number): number => total * Math.PI / 180 / 30;
    await expect(simulateCapture(turning("yaw", degrees(90)))).resolves.toBeDefined();
    await expect(simulateCapture(turning("yaw", degrees(95), { sensor: { temporalSampleCount: 8 } }))).resolves.toBeDefined();
    await refused(simulateCapture(turning("yaw", degrees(97), { sensor: { temporalSampleCount: 8 } })), "97° with 8 instants");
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

describe("a catalogue fisheye's points outside its image circle see no scene at any rotation (#908)", () => {
  // A point outside a circular fisheye's image circle looks straight back, (0, 0, −1). Before, the image-space provider, the environment's
  // mapped query and the lean planner turned that ray with the camera: past 90° it pointed into the scene. The capture then failed with
  // "Defocus query is off the sensor site lattice; the image-space convolution does not apply.", and the display view and the rolling-shutter
  // fast capture read the scene there (non-zero values outside the circle).
  // pv-8 on 36 × 24 sites of 1 mm, an unsaturated uniform scene: the lens's 90° lies about 12.3 sites from the centre and its 180° circle
  // about 17.4, so the sites more than 19.5 sites from the centre (at the corners, two sites clear of the PSF's spill) are outside it.
  const W = 36, H = 24;
  const pv8 = (yaw: number, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ subjectDistanceM: 5, illuminanceLux: 21481 / 125 / 30,
    scene: { preset: "uniform", reflectance: 0.5 }, output: { width: W, height: H }, sensor: { pixelPitchMicrometers: 1000, spectralStepNanometers: 50 },
    exposure: { mode: "manual", shutterSeconds: 30, iso: 100 }, lens: { catalogue: "pv-8-3.5-fisheye-pro", fNumber: 8 }, fast: false, ...more,
    ...(yaw ? { motion: { ...more.motion, angularVelocityRadPerSec: { yaw } } } : {}) }) as SimulateCaptureOptions;
  const outside = Array.from({ length: W * H }, (_, i) => i).filter((i) => Math.hypot(i % W + 0.5 - W / 2, Math.floor(i / W) + 0.5 - H / 2) > 19.5);
  const pixels = (r: { image: { samples: ArrayLike<number> } }): number[] => outside.map((i) => r.image.samples[3 * i]! + r.image.samples[3 * i + 1]! + r.image.samples[3 * i + 2]!);
  const rolling = { motion: { shutter: "rolling" } } as Partial<SimulateCaptureOptions>;

  it("stay dark in the view, the capture (global, rolling, fast) and the build-up at yaw 0.1 rad/s over 30 s", async () => {
    expect(outside.length).toBe(20);
    // Still: the view's expected signal is 0 outside the circle; the capture's values there are its noise.
    expect(pixels(await simulateDisplayView(pv8(0), { width: W, height: H }))).toEqual(outside.map(() => 0));
    const still = pixels(await simulateCapture(pv8(0)));
    for (const [label, more] of [["global", {}], ["rolling", rolling]] as const) {
      expect(pixels(await simulateDisplayView(pv8(0.1, more), { width: W, height: H })), "view, " + label).toEqual(outside.map(() => 0));
    }
    for (const [label, more] of [["global", {}], ["rolling", rolling], ["fast", { fast: true }], ["rolling, fast", { ...rolling, fast: true }]] as const) {
      expect(pixels(await simulateCapture(pv8(0.1, more))), "capture, " + label).toEqual(still);
    }
    const build = await simulateExposureBuildUp(pv8(0.1), { fractions: [0.5, 1] });
    expect(pixels(build.frames[1]!.result), "build-up").toEqual(still);
  }, scaledTimeout(180_000));

  it("the lean planner runs every site of the rotating capture and equals the full planner bit for bit", async () => {
    // Its template sites (the first sites, at a corner) have points outside the circle: their self-check against the full planner passes
    // only when both keep the backward ray (before, it failed and every site ran the full planner).
    const hash = (r: { raw: { codes: ArrayBufferView } }): string => createHash("sha256").update(new Uint8Array(r.raw.codes.buffer, r.raw.codes.byteOffset, r.raw.codes.byteLength)).digest("hex");
    Object.assign(nativeEnvironmentLeanStatistics, { plannedSites: 0, executedSites: 0 });
    const lean = await simulateCapture(pv8(0.1));
    const native = lean.raw.plan.exposure.geometry.nativeRaster;
    // Every site but the four templates (one per CFA phase, run by the full planner).
    const sites = native.pixelWidth * native.pixelHeight - 4;
    expect([nativeEnvironmentLeanStatistics.plannedSites, nativeEnvironmentLeanStatistics.executedSites]).toEqual([sites, sites]);
    setNativeEnvironmentLeanExecutionEnabled(false);
    try { expect(hash(lean)).toBe(hash(await simulateCapture(pv8(0.1)))); } finally { setNativeEnvironmentLeanExecutionEnabled(true); }
  }, scaledTimeout(90_000));

  it("the lean planner runs every site of a rotating capture's output.region and equals the full planner bit for bit", async () => {
    const hash = (r: { raw: { codes: ArrayBufferView } }): string => createHash("sha256").update(new Uint8Array(r.raw.codes.buffer, r.raw.codes.byteOffset, r.raw.codes.byteLength)).digest("hex");
    // output.region's first sites, at the frame's centre, are the templates: inside the circle, so their self-check passes, while the
    // region's lower-right sites read points outside it. A lean planner that turned the backward ray would give another RAW, with no error.
    const region = pv8(0.1, { motion: { shutter: "rolling" }, fast: true, output: { width: W, height: H, region: { x: 18, y: 12, width: 18, height: 12 } } } as Partial<SimulateCaptureOptions>);
    Object.assign(nativeEnvironmentLeanStatistics, { plannedSites: 0, executedSites: 0 });
    const leanRegion = await simulateCapture(region);
    expect([nativeEnvironmentLeanStatistics.plannedSites, nativeEnvironmentLeanStatistics.executedSites]).toEqual([276, 276]);
    setNativeEnvironmentLeanExecutionEnabled(false);
    try { expect(hash(leanRegion)).toBe(hash(await simulateCapture(region))); } finally { setNativeEnvironmentLeanExecutionEnabled(true); }
  }, scaledTimeout(90_000));

  it("a 15 mm fisheye turned past 90° renders; requests that rendered keep their values bit for bit", async () => {
    const hash = (r: { raw: { codes: ArrayBufferView } }): string => createHash("sha256").update(new Uint8Array(r.raw.codes.buffer, r.raw.codes.byteOffset, r.raw.codes.byteLength)).digest("hex");
    const pv15 = (yaw: number, seconds: number): SimulateCaptureOptions => ({ ...base, illuminanceLux: 21481 / 125 / seconds, exposure: { mode: "manual", shutterSeconds: seconds, iso: 100 },
      lens: { catalogue: "pv-15-2.8-fisheye-pro", fNumber: 8 }, ...(yaw ? { motion: { angularVelocityRadPerSec: { yaw } } } : {}) });
    // Measured on the parent (the same requests rendered there).
    expect(hash(await simulateCapture(pv15(0.1, 15))), "yaw 0.1, 15 s").toBe("d6f76fe7f11d843e2c75fd077861fa81e65961dcaaa12fe7201e03b1e2977bb3");
    expect(hash(await simulateCapture(pv15(0, 30))), "still, 30 s").toBe("302ac64ce9cabeb18a90639232ca947a2d97630c0f1c05f5b9db21d78537684e");
    expect(hash(await simulateCapture(pv8(0))), "pv-8 still").toBe("a795834b3ffab513b0f6ac530c2cd3c5e8d6b5f86f9b9700b5f6b2e225b412a4");
    for (const seconds of [17, 20, 30]) await expect(simulateCapture(pv15(0.1, seconds)), "yaw 0.1, " + seconds + " s").resolves.toBeDefined();
    await expect(simulateExposureBuildUp(pv15(0.1, 30), { fractions: [0.5, 1] }), "build-up").resolves.toBeDefined();
  }, scaledTimeout(180_000));
});
