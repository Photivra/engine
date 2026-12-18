// SPDX-License-Identifier: Apache-2.0
/**
 * #903: a radiance scene's sites through the combined kernels (`kernelSite`) in the kernel kit. A view and a capture under mixed
 * light with diffraction (a radiance scene) give the same images, RAW codes and scene lookups with `backends: { wasm: "auto" }` (the default) and `"off"`, and report the backend that ran.
 */
import { describe, expect, it } from "vitest";
import { prepareDisplayView, simulateCapture, type SimulateCaptureOptions } from "../src/index.js";
import { createDisplayViewExpectedSignal } from "../src/facade/expected-signal.js";
import { simulateDisplayViewWithInternals } from "../src/facade/simulate-display-view.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const MIXED: SimulateCaptureOptions = { scene: { preset: "color-patches" }, lens: { prime: 50, fNumber: 8, diffraction: "circular-aperture" },
  sensor: { pixelPitchMicrometers: 4, spectralStepNanometers: 40 }, output: { width: 96, height: 64 },
  illumination: { sources: [{ illuminant: { kind: "planckian", temperatureKelvin: 6500 }, illuminanceLux: 8000 }, { illuminant: "cie-a", illuminanceLux: 3000 }],
    blend: { kind: "linear-gradient", from: { u: -0.5, v: 0 }, to: { u: 0.5, v: 0 } } } };
const WASM = { requested: "auto", backend: "wasm-simd128", reason: null };

describe("a radiance scene's sites in the kernel kit (#903)", () => {
  it("a mixed-light view gives the JavaScript loop's image and lookups", async () => {
    const view = { width: 48, height: 32 };
    const js = await (await prepareDisplayView(MIXED, { backends: { wasm: "off" } })).render(view), wasm = await (await prepareDisplayView(MIXED)).render(view);
    expect(wasm.diagnostics.kernels).toEqual(WASM);
    expect(Array.from(wasm.image.samples)).toEqual(Array.from(js.image.samples));
    expect(wasm.diagnostics.sceneLookups).toBe(js.diagnostics.sceneLookups);
  }, scaledTimeout(120_000));

  it("a mixed-light capture gives the JavaScript loop's RAW codes and image", async () => {
    const js = await simulateCapture({ ...MIXED, backends: { wasm: "off" } }), wasm = await simulateCapture(MIXED);
    expect(wasm.diagnostics.kernels).toEqual(WASM);
    expect(Array.from(wasm.raw.codes)).toEqual(Array.from(js.raw.codes));
    expect(Array.from(wasm.image.samples)).toEqual(Array.from(js.image.samples));
    expect(wasm.diagnostics.providerEvaluationCount).toBe(js.diagnostics.providerEvaluationCount);
  }, scaledTimeout(120_000));

  it("two signals that take turns in the kit's memory give the JavaScript loop's sites and lookups", async () => {
    // Each site of one signal follows a site of the other, so the kit copies the window again each time: points already filled in
    // the signal's own cache are copied without a lookup.
    const { signalInput } = await simulateDisplayViewWithInternals(MIXED, { width: 48, height: 32 });
    expect(signalInput.kernelKit).toBeDefined();
    const a = createDisplayViewExpectedSignal({ ...signalInput }), b = createDisplayViewExpectedSignal({ ...signalInput }), js = createDisplayViewExpectedSignal({ ...signalInput, kernelKit: undefined });
    for (const s of [a, b, js]) s.window(60, 40, 76, 52);
    for (let y = 40; y < 52; y += 3) for (let x = 60; x < 76; x += 2) {
      const want = js.site(x, y);
      expect(Object.is(a.site(x, y), want)).toBe(true);
      expect(Object.is(b.site(x, y), want)).toBe(true);
    }
    expect(a.lookups).toBe(js.lookups);
    expect(b.lookups).toBe(js.lookups);
  }, scaledTimeout(120_000));
});
