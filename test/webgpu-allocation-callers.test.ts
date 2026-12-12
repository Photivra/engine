// SPDX-License-Identifier: Apache-2.0
/**
 * #836: every caller's passes read the allocations of the scopes whose buffers they bind (#792's rule per caller). Each sweep runs
 * one operation on the fake device and records the label of every buffer it allocates, then fails each label in turn on a fresh
 * device and expects `out-of-memory`: a buffer the device could not allocate is invalid, so the pass that binds it fails validation,
 * and that pass's scopes must hold the failed allocation. Every other result is collected, so a failure names its labels.
 */
import { describe, expect, it } from "vitest";
import { createImageKernelAccelerator, ImageKernelExecutionError, prepareImagePlaneScenes, type SimulateCaptureOptions } from "../src/index.js";
import { createFakeGpu, type FakeGpuOptions } from "./helpers/fake-webgpu.js";
import { SMALL_FRAME, SMALL_VIEW, displayViewGpuFixture, materialModulesOf, renderOnGpu, renderOnGpuQuality, runtimeOf } from "./helpers/display-view-gpu-fixture.js";
import { displayViewLensGpuFixture, renderLensOnGpu } from "./helpers/display-view-lens-gpu-fixture.js";
import { LAYERED_GPU_CASES, renderLayeredCase } from "./helpers/display-view-layered-gpu-fixture.js";
import { compositeBatchInput, FIXTURE_ASPECT, layeredScene, singleElementComposite, VIEW_SIZES, viewPoints } from "./helpers/chart-composite-fixtures.js";
import { chartBatchInput, chartPoints, CHART_PRESET_SCENES } from "./helpers/chart-radiance-fixtures.js";
import { IMAGE_PLANE_GPU_CASES, IMAGE_PLANE_GPU_QUALITY_CASES, photo, syntheticPhoto } from "./helpers/image-plane-fixtures.js";
import { QUALITY_CASES } from "./helpers/display-view-quality-cases.js";
import { sensorCorpus, temporalCorpus } from "./helpers/sensor-stage-fixtures.js";
import { copyRawDevelopmentInput, nonSrgbColorProfile, sdrProfile, syntheticRawDevelopment } from "./helpers/webgpu-fixtures.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

/** The operation's failure reason, or "resolved". */
async function reason(run: () => Promise<unknown>): Promise<string> {
  try { await run(); return "resolved"; } catch (error) {
    if (error instanceof ImageKernelExecutionError) return error.reason;
    throw error;
  }
}

/**
 * Records the labels `operation` allocates on one fake device, then fails each on a fresh device. Every label is expected to give
 * `out-of-memory`, except those in `resolves` (a buffer uploaded and never bound by that caller); returns the labels swept.
 */
async function sweep(operation: (gpu: unknown) => Promise<unknown>, options: FakeGpuOptions = {}, resolves: readonly string[] = []): Promise<string[]> {
  const labels = new Set<string>();
  const first = createFakeGpu(options);
  first.controls.failAllocation = (label): boolean => { labels.add(label); return false; };
  expect(await reason(() => operation(first.gpu))).toBe("resolved");
  const unexpected: string[] = [];
  for (const label of labels) {
    const { gpu, controls } = createFakeGpu(options);
    controls.failAllocation = (l): boolean => l === label;
    const result = await reason(() => operation(gpu)), expected = resolves.includes(label) ? "resolved" : "out-of-memory";
    if (result !== expected) unexpected.push(`${label}: ${result}`);
  }
  expect(unexpected).toEqual([]);
  return [...labels];
}

const sensor = { pixelPitchMicrometers: 6, pixelAperture: { kind: "box" as const, samplesPerAxis: 2 } };
const output = { ...SMALL_FRAME, format: "srgb-8" as const };
const REGION = { ...SMALL_VIEW, region: { x: 80, y: 50, width: 16, height: 12 } };
// The image-plane hosts upload the spread table and bind the point flags in its place (`pointFlags ?? spreadBuffer`), so its failure
// reaches no pass.
const UNBOUND_IMAGE_PLANE_LABELS = ["photivra-display-view-spread"];

/** An operation on a fresh accelerator on the fake device, disposed after. */
function onAccelerator<T>(run: (accelerator: Awaited<ReturnType<typeof createImageKernelAccelerator>>) => Promise<T>, maximumBandBytes?: number) {
  return async (gpu: unknown): Promise<T> => {
    const accelerator = await createImageKernelAccelerator({ backend: "webgpu-f32", fallback: "fail", gpu, ...(maximumBandBytes ? { maximumBandBytes } : {}) });
    try { return await run(accelerator); } finally { accelerator.dispose(); }
  };
}
/** A display-view render on a fresh runtime on the fake device; the runtime's material modules are released after. */
function onRuntime<T>(run: (runtime: Awaited<ReturnType<typeof runtimeOf>>) => Promise<T>) {
  return async (gpu: unknown): Promise<T> => {
    const runtime = await runtimeOf(gpu);
    try { return await run(runtime); } finally { materialModulesOf(runtime).release(); }
  };
}

describe("every caller reports a buffer the device could not allocate as out-of-memory (#836, #792)", () => {
  it("chart composite through the accelerator (the accelerator's scene records)", async () => {
    const input = compositeBatchInput(singleElementComposite("fiducial"), viewPoints(FIXTURE_ASPECT, VIEW_SIZES.coarse, 8), "radiance");
    expect((await sweep(onAccelerator((a) => a.evaluateChartRadiance(input)))).length).toBeGreaterThan(5);
  }, scaledTimeout(30_000));

  it("a preset chart through the accelerator (scope and band)", async () => {
    const scene = CHART_PRESET_SCENES[0]![1], input = chartBatchInput(scene, chartPoints(scene, 2 / 3, 400, 7), "radiance");
    expect((await sweep(onAccelerator((a) => a.evaluateChartRadiance(input), 4096))).length).toBeGreaterThan(3);
  }, scaledTimeout(30_000));

  it("the sensor stage through the accelerator (scope and band)", async () => {
    const input = sensorCorpus(31, 9, 4);
    expect((await sweep(onAccelerator((a) => a.simulateSensorRaw(input), 4096))).length).toBeGreaterThan(3);
  }, scaledTimeout(30_000));

  it("the temporal exposure sum through the accelerator (scope and band)", async () => {
    const input = temporalCorpus(61, 29, 9, 70);
    expect((await sweep(onAccelerator((a) => a.sumTemporalExposure(input), 4096))).length).toBeGreaterThan(3);
  }, scaledTimeout(30_000));

  it("native raw development through the accelerator (scope and band)", async () => {
    // Each run takes its own copy: the accelerator takes the input's arrays as its own.
    const raw = syntheticRawDevelopment({ width: 8, height: 6, orientation: "landscape", seed: 1 }, sdrProfile(8, "identity", "clip-components", 0), nonSrgbColorProfile(), "clip");
    expect((await sweep(onAccelerator((a) => a.developNativeRaw(copyRawDevelopmentInput(raw), async () => {}), 4096))).length).toBeGreaterThan(3);
  }, scaledTimeout(30_000));

  it("Speed view with the composite material module (the module's scene records)", async () => {
    const fixture = await displayViewGpuFixture({ scene: layeredScene(FIXTURE_ASPECT), lens: { prime: 50, fNumber: 8 }, sensor, output } as SimulateCaptureOptions, REGION);
    expect((await sweep(onRuntime((runtime) => renderOnGpu(runtime, fixture, 4096)))).length).toBeGreaterThan(5);
  }, scaledTimeout(60_000));

  it("Quality view with the composite material module (scope, band, then chunk or pass)", async () => {
    const fixture = await displayViewGpuFixture({ ...QUALITY_CASES[1]![1], scene: layeredScene(FIXTURE_ASPECT) } as SimulateCaptureOptions,
      { ...SMALL_VIEW, region: { x: 80, y: 50, width: 4, height: 3 } });
    expect((await sweep(onRuntime((runtime) => renderOnGpuQuality(runtime, fixture)))).length).toBeGreaterThan(5);
  }, scaledTimeout(60_000));

  it("catalogue lens passes (the lens records beside the band)", async () => {
    const fixture = await displayViewLensGpuFixture({ subjectDistanceM: 2, lens: { catalogue: "pv-50-1.2-pro", fNumber: 8 }, sensor: { pixelPitchMicrometers: 6 }, output,
      scene: { preset: "slanted-edge" } } as SimulateCaptureOptions, { ...SMALL_VIEW, region: { x: 60, y: 40, width: 16, height: 12 } });
    expect((await sweep(onRuntime((runtime) => renderLensOnGpu(runtime, fixture)))).length).toBeGreaterThan(5);
  }, scaledTimeout(60_000));

  it("layered passes (band and chunk)", async () => {
    const name = Object.keys(LAYERED_GPU_CASES)[0]!;
    expect((await sweep(async (gpu) => renderLayeredCase(await runtimeOf(gpu), name))).length).toBeGreaterThan(5);
  }, scaledTimeout(60_000));

  it("image-plane Speed view, the photo in one binding (the module's photo signals)", async () => {
    await prepareImagePlaneScenes();
    const fixture = await displayViewGpuFixture(IMAGE_PLANE_GPU_CASES[0]![1], REGION);
    expect((await sweep(onRuntime((runtime) => renderOnGpu(runtime, fixture, 4096)), {}, UNBOUND_IMAGE_PLANE_LABELS)).length).toBeGreaterThan(5);
  }, scaledTimeout(120_000));

  it("image-plane Speed view, the photo in bands (the latest band's rows)", async () => {
    await prepareImagePlaneScenes();
    const fixture = await displayViewGpuFixture({ ...IMAGE_PLANE_GPU_CASES[0]![1], scene: photo(syntheticPhoto(2400, 1600)) }, { ...SMALL_VIEW, region: { x: 80, y: 50, width: 16, height: 4 } });
    const labels = await sweep(onRuntime((runtime) => renderOnGpu(runtime, fixture, 64 * 1024)), { maxStorageBufferBindingSize: 16 * 1024 * 1024 }, UNBOUND_IMAGE_PLANE_LABELS);
    expect(labels).toContain("photivra-display-view-image-signal-band");
  }, scaledTimeout(120_000));

  it("image-plane Quality view", async () => {
    await prepareImagePlaneScenes();
    const [, options, view] = IMAGE_PLANE_GPU_QUALITY_CASES[0]!;
    const fixture = await displayViewGpuFixture(options, { ...view, region: { x: 70, y: 40, width: 16, height: 12 } });
    expect((await sweep(onRuntime((runtime) => renderOnGpuQuality(runtime, fixture)), {}, UNBOUND_IMAGE_PLANE_LABELS)).length).toBeGreaterThan(5);
  }, scaledTimeout(120_000));
});
