// SPDX-License-Identifier: Apache-2.0
/**
 * #902: the GPU display view's host finishing (`finishDisplayViewPixel`) in the kernel kit. `finishDisplayViewRow` with the kit gives
 * the JavaScript function's codes, expected values and noise deviations bit for bit (8- and 16-bit, pixels at the clip edges, zero and
 * negative variances, non-finite moments), and finishes in JavaScript what the kit refuses.
 */
import { describe, expect, it } from "vitest";
import { finishDisplayViewPixel, finishDisplayViewRow } from "../src/gpu/display-view-speed-gpu.js";
import { loadKernelKit, type KernelKit } from "../src/kernels/kernel-kit.js";

const STRIDE = 11;
/** Moments of `count` pixels: dark, bright, out-of-range and mid-tone means; small, zero, negative and large variances; a few non-finite. */
function pixels(count: number, seed: number): Float32Array {
  let s = seed;
  const next = (): number => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296, out = new Float32Array(count * STRIDE);
  for (let i = 0; i < count; i++) {
    const kind = next(), mean = (): number => kind < 0.15 ? next() * 0.02 : kind < 0.25 ? 1 - next() * 0.02 : kind < 0.3 ? -0.02 + next() * 1.04 : next();
    const v = kind < 0.35 ? next() * 1e-3 : 1e-6 + next() * 1e-4, scale = next() < 0.03 ? 0 : next() < 0.02 ? -1 : 1;
    out.set([mean(), mean(), mean(), v * scale, 1.1 * v * scale, 0.9 * v * scale, 0.3 * v * scale, 0.2 * v * scale, 0.25 * v * scale, 0, 0], i * STRIDE);
  }
  out[5 * STRIDE] = Number.NaN; out[7 * STRIDE + 4] = Number.POSITIVE_INFINITY;
  return out;
}

describe("the host finishing in the kernel kit (#902)", () => {
  it("gives the JavaScript function's codes, expected values and noise deviations, bit for bit", async () => {
    const kit = await loadKernelKit() as KernelKit, count = 3000, moments = pixels(count, 902);
    const column = Float64Array.from({ length: count }, (_, i) => 0.25 + (i % 13) * 0.07);
    for (const maximum of [255, 65535]) {
      const make = (): [Uint8Array | Uint16Array, Float64Array, Float64Array] =>
        [maximum === 255 ? new Uint8Array(3 * count) : new Uint16Array(3 * count), new Float64Array(3 * count), new Float64Array(3 * count)];
      const [js, jsExpected, jsNoise] = make(), [wasm, wasmExpected, wasmNoise] = make();
      for (let i = 0; i < count; i++) finishDisplayViewPixel(moments.subarray(i * STRIDE, i * STRIDE + 9), column[i]! * 0.8 / (1.7 * 1.7), 2026, 4000 + i, 1 / maximum, maximum, js, jsExpected, jsNoise, 3 * i);
      finishDisplayViewRow(kit, moments, 0, STRIDE, count, column, 0.8, 1.7 * 1.7, 2026, 4000, 1 / maximum, maximum, wasm, wasmExpected, wasmNoise, 0);
      expect(Array.from(wasm)).toEqual(Array.from(js));
      expect(Array.from(wasmExpected, (v) => Object.is(v, -0) ? "-0" : v)).toEqual(Array.from(jsExpected, (v) => Object.is(v, -0) ? "-0" : v));
      expect(Array.from(wasmNoise)).toEqual(Array.from(jsNoise));
    }
  });

  it("finishes part of a row at an offset, and in JavaScript what the kit refuses", async () => {
    const kit = await loadKernelKit() as KernelKit, count = 40, moments = pixels(count + 3, 7), column = new Float64Array(count).fill(0.5);
    const run = (k: KernelKit | undefined, seed: number, index: number): Uint8Array => {
      const samples = new Uint8Array(3 * (count + 2)), expected = new Float64Array(3 * (count + 2)), noise = new Float64Array(3 * (count + 2));
      finishDisplayViewRow(k, moments, 3 * STRIDE, STRIDE, count, column, 1, 1, seed, index, 1 / 255, 255, samples, expected, noise, 6);
      return samples;
    };
    expect(Array.from(run(kit, 11, 0))).toEqual(Array.from(run(undefined, 11, 0)));
    expect(Array.from(run(kit, 11, 0)).slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
    const samples = new Uint8Array(3), expected = new Float64Array(3), noise = new Float64Array(3);
    // A seed or an index that is not a uint32, or more pixels than the kit's share of memory: the kit writes nothing.
    expect(kit.finish(moments, 0, STRIDE, 1, column, 1, 1, -1, 0, 1 / 255, 255, samples, expected, noise, 0)).toBe(false);
    expect(kit.finish(moments, 0, STRIDE, 1, column, 1, 1, 1.5, 0, 1 / 255, 255, samples, expected, noise, 0)).toBe(false);
    expect(kit.finish(moments, 0, STRIDE, 2, column, 1, 1, 1, 0xffffffff, 1 / 255, 255, samples, expected, noise, 0)).toBe(false);
    expect(kit.finish(moments, 0, STRIDE, 1, column, 1, 1, 1, 0.5, 1 / 255, 255, samples, expected, noise, 0)).toBe(false);
    expect(kit.finish(moments, 0, STRIDE, 1 << 20, column, 1, 1, 1, 0, 1 / 255, 255, samples, expected, noise, 0)).toBe(false);
    expect(Array.from(samples)).toEqual([0, 0, 0]);
  });
});
