// SPDX-License-Identifier: Apache-2.0
/**
 * #898: the diffraction path's per-tap sums (`preintegratedSite`) through the kernel kit. A capture and a prepared display view with
 * diffraction and the 2 × 2 box aperture give the same RAW codes and images with `backends: { wasm: "auto" }` (the default) and
 * `"off"`, and report the backend that ran; a view without the per-tap sums has no kernel, and `"require"` then throws.
 */
import { describe, expect, it } from "vitest";
import { ImageKernelExecutionError, prepareDisplayView, simulateCapture, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const DIFFRACTION: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, lens: { prime: 50, fNumber: 11, diffraction: "circular-aperture" },
  sensor: { pixelPitchMicrometers: 4, spectralStepNanometers: 40, pixelAperture: { kind: "box", samplesPerAxis: 2 } }, output: { width: 64, height: 48, format: "srgb-16" } };
const VIEW = { width: 32, height: 24 };
const WASM = { requested: "auto", backend: "wasm-simd128", reason: null };

describe("the diffraction path's per-tap sums in the kernel kit (#898)", () => {
  it("a capture gives the JavaScript loop's RAW codes and image", async () => {
    const js = await simulateCapture({ ...DIFFRACTION, backends: { wasm: "off" } }), wasm = await simulateCapture(DIFFRACTION);
    expect(wasm.diagnostics.kernels).toEqual(WASM);
    expect(js.diagnostics.kernels).toEqual({ requested: "off", backend: "js", reason: "off" });
    expect(Array.from(wasm.raw.codes)).toEqual(Array.from(js.raw.codes));
    expect(Array.from(wasm.image.samples)).toEqual(Array.from(js.image.samples));
  }, scaledTimeout(60_000));

  it("a prepared view gives the JavaScript loop's image, and require holds on a view with the kernel", async () => {
    const js = await (await prepareDisplayView(DIFFRACTION, { backends: { wasm: "off" } })).render(VIEW);
    const wasm = await (await prepareDisplayView(DIFFRACTION, { backends: { wasm: "require" } })).render(VIEW);
    expect(wasm.diagnostics.kernels).toEqual({ ...WASM, requested: "require" });
    expect(Array.from(wasm.image.samples)).toEqual(Array.from(js.image.samples));
  }, scaledTimeout(60_000));

  it("a view without the per-tap sums has no kernel: auto says so, require throws", async () => {
    const plain: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, sensor: { pixelPitchMicrometers: 4 }, output: { width: 24, height: 16 } };
    expect((await (await prepareDisplayView(plain)).render({ width: 6, height: 4 })).diagnostics.kernels).toEqual({ requested: "auto", backend: "js", reason: "no-kernel" });
    const error = await prepareDisplayView(plain, { backends: { wasm: "require" } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ImageKernelExecutionError);
    expect((error as ImageKernelExecutionError).reason).toBe("no-kernel");
  }, scaledTimeout(60_000));
});
