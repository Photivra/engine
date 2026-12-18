// SPDX-License-Identifier: Apache-2.0
/**
 * #903: the disc by runs (`convolveSiteKernelRuns`) in the kernel kit. A defocused view (the regrouped defocus, the disc applied after
 * the in-focus signal) and a capture with a disc over 64 sites (#564's runs) give the same images and RAW codes with
 * `backends: { wasm: "auto" }` (the default) and `"off"`, and report the backend that ran.
 */
import { describe, expect, it } from "vitest";
import { prepareDisplayView, simulateCapture, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const WASM = { requested: "auto", backend: "wasm-simd128", reason: null };
const DEFOCUS: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, lens: { prime: 50, fNumber: 2, focusDistanceM: 1.6, defocus: { model: "geometric-disc" } },
  sensor: { pixelPitchMicrometers: 6 }, output: { width: 96, height: 64 } };

describe("the disc by runs in the kernel kit (#903)", () => {
  it("a defocused view gives the JavaScript loop's image", async () => {
    const view = { width: 48, height: 32 };
    const js = await (await prepareDisplayView(DEFOCUS, { backends: { wasm: "off" } })).render(view), wasm = await (await prepareDisplayView(DEFOCUS)).render(view);
    expect(wasm.diagnostics.kernels).toEqual(WASM);
    expect(Array.from(wasm.image.samples)).toEqual(Array.from(js.image.samples));
  }, scaledTimeout(120_000));

  it("a view with a disc over 64 sites, through the lens geometry (vignetting), gives the JavaScript loop's image", async () => {
    const request: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, subjectDistanceM: 2, sensor: { spectralStepNanometers: 40 }, output: { width: 48, height: 32 },
      lens: { focalLengthMm: 50, fNumber: 4, focusDistanceM: 0.298, defocus: { model: "geometric-disc" },
        vignetting: { normalizationRadiusMm: 5, maximumNormalizedRadius: 1, coefficients: { r2: -0.3, r4: 0, r6: 0 } } } };
    const view = { width: 24, height: 16 };
    const js = await (await prepareDisplayView(request, { backends: { wasm: "off" } })).render(view), wasm = await (await prepareDisplayView(request)).render(view);
    expect(js.diagnostics.kernels).toEqual({ requested: "off", backend: "js", reason: "off" });
    expect(wasm.diagnostics.kernels).toEqual(WASM);
    expect(Array.from(wasm.image.samples)).toEqual(Array.from(js.image.samples));
  }, scaledTimeout(240_000));

  it("a capture with a disc over 64 sites gives the JavaScript loop's RAW codes and image", async () => {
    const options: SimulateCaptureOptions = { ...DEFOCUS, lens: { ...DEFOCUS.lens, focusDistanceM: 0.5 }, sensor: { pixelPitchMicrometers: 2 } };
    const js = await simulateCapture({ ...options, backends: { wasm: "off" } }), wasm = await simulateCapture(options);
    expect(wasm.diagnostics.kernels).toEqual(WASM);
    expect(Array.from(wasm.raw.codes)).toEqual(Array.from(js.raw.codes));
    expect(Array.from(wasm.image.samples)).toEqual(Array.from(js.image.samples));
  }, scaledTimeout(120_000));
});
