// SPDX-License-Identifier: Apache-2.0
/**
 * #897: the catalogue grid's WebAssembly kernel in a capture. `backends: { wasm: "auto" }` (the default) and `"off"` give the same RAW codes
 * and the same 16-bit image, sample for sample, on a whole frame, a region at the edge of the frame, the box aperture with the four-spot
 * filter (each spot its own signal, #907) and lens.defocus; the capture reports the backend that ran. The exact method (`fast` off) reports
 * the JavaScript backend's reason `no-kernel`: it has no kernel.
 */
import { describe, expect, it } from "vitest";
import { simulateCapture, type SimulateCaptureOptions, type SimulateCaptureResult } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const star = { preset: "siemens-star" as const };
const frame = (W: number, extra: Partial<SimulateCaptureOptions> = {}, region?: { x: number; y: number; width: number; height: number }): SimulateCaptureOptions => ({
  scene: star, subjectDistanceM: 5, fast: true,
  output: { width: W, height: W * 2 / 3, format: "srgb-16", ...(region ? { region } : {}) }, sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50 },
  lens: { catalogue: "pv-24-1.8", fNumber: 2.8 }, exposure: { mode: "manual", shutterSeconds: 1 / 1000, iso: 100 }, ...extra });
const codes = (r: SimulateCaptureResult): number[] => Array.from(r.raw.codes);

describe("the catalogue grid's WebAssembly kernel in a capture (#897)", () => {
  it("gives the JavaScript loop's RAW codes and image, sample for sample", async () => {
    const cases: [string, SimulateCaptureOptions][] = [
      ["whole frame", frame(96)],
      ["region at the edge of the frame", frame(192, {}, { x: 0, y: 40, width: 12, height: 12 })],
      ["box aperture, four-spot filter", frame(96, { sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80, pixelAperture: { kind: "box", samplesPerAxis: 2 }, antiAliasing: { kind: "four-spot" } } })],
      ["lens.defocus", frame(96, { subjectDistanceM: 2, lens: { catalogue: "pv-24-1.8", fNumber: 2.8, focusDistanceM: 1.6, defocus: { model: "geometric-disc" } } })]
    ];
    for (const [name, options] of cases) {
      const js = await simulateCapture({ ...options, backends: { wasm: "off" } }), wasm = await simulateCapture(options);
      expect(js.diagnostics.kernels, name).toEqual({ requested: "off", backend: "js", reason: "off" });
      expect(wasm.diagnostics.kernels, name).toEqual({ requested: "auto", backend: "wasm-simd128", reason: null });
      expect(codes(wasm), name).toEqual(codes(js));
      expect(Array.from(wasm.image.samples), name).toEqual(Array.from(js.image.samples));
    }
  }, scaledTimeout(120_000));

  it("the exact method has no kernel", async () => {
    const r = await simulateCapture({ ...frame(48), fast: false });
    expect(r.diagnostics.kernels).toEqual({ requested: "auto", backend: "js", reason: "no-kernel" });
  }, scaledTimeout(60_000));
});
