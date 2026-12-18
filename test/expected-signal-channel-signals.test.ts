// SPDX-License-Identifier: Apache-2.0
/**
 * #947: without kernels a site reads each material's signal per channel from a table formed when first read, in place of
 * integrating the material's spectrum at every material change. A site's value is the weighted sum of materialSpectrumSignal over
 * its query points, bit for bit as before, for every channel and material; a material index outside the scene's list fails as before.
 */
import { describe, expect, it } from "vitest";
import { createDisplayViewExpectedSignal, materialSpectrumSignal, type DisplayViewExpectedSignalInput } from "../src/facade/expected-signal.js";
import { InvalidConfigurationError } from "../src/index.js";

const W = 24, H = 18, NODES = [450, 550, 650];
const A: [Float64Array, Float64Array, Float64Array] = [Float64Array.of(0.9, 0.31, 0.07), Float64Array.of(0.13, 1.1, 0.29), Float64Array.of(0.03, 0.17, 0.83)];
const OFFSETS = [{ x: -0.25, y: -0.25, weight: 0.3 }, { x: 0.25, y: -0.25, weight: 0.2 }, { x: -0.25, y: 0.25, weight: 0.1 }, { x: 0.25, y: 0.25, weight: 0.4 }];
const point = (x: number, y: number, o: number): [number, number] => [(x + 0.5 + OFFSETS[o]!.x - W / 2) * 2 / W, -(y + 0.5 + OFFSETS[o]!.y - H / 2) * 2 / W];

function input(materialAt: (u: number, v: number) => number): DisplayViewExpectedSignalInput {
  return {
    nativeWidth: W, nativeHeight: H, outputWidth: W, wavelengthsNm: NODES, electronsPerRadiance: A, offsets: OFFSETS,
    scene: { kind: "materials", materialAt, materials: [{ neutral: 0.4 }, { radiance: Float64Array.of(0.2, 0.7, 0.3) }, { neutral: 0.9 }, { radiance: Float64Array.of(0.6, 0.1, 0.45) }],
      whiteRadiance: Float64Array.of(1, 1.2, 0.8) },
    channelAt: (x, y) => ((y & 1) === 0 ? ((x & 1) === 0 ? 0 : 1) : ((x & 1) === 0 ? 1 : 2)),
    queryPoint: (x, y, o, out): void => { [out[0], out[1]] = point(x, y, o); }
  };
}
/** Fine stripes: the four points of most sites read different materials. */
const stripes = (u: number, v: number): number => (Math.floor((u + 1) * 37 + (v + 1) * 11) % 4 + 4) % 4;

describe("the direct path's per-channel material signals (#947)", () => {
  it("gives each site the weighted sum of materialSpectrumSignal over its points, bit for bit", () => {
    const i = input(stripes), signal = createDisplayViewExpectedSignal(i);
    const radiance = (m: number): Float64Array => {
      const scene = i.scene as Extract<DisplayViewExpectedSignalInput["scene"], { kind: "materials" }>, entry = scene.materials[m]!;
      return "neutral" in entry ? Float64Array.from(scene.whiteRadiance, (w) => entry.neutral * w) : entry.radiance;
    };
    let mixed = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = i.channelAt(x, y), seen = new Set<number>();
      let want = 0;
      for (let o = 0; o < OFFSETS.length; o++) {
        const m = stripes(...point(x, y, o));
        seen.add(m);
        want += OFFSETS[o]!.weight * materialSpectrumSignal(A[c]!, radiance(m), NODES.length);
      }
      if (seen.size > 1) mixed++;
      expect(Object.is(signal.site(x, y), want), `(${x}, ${y})`).toBe(true);
    }
    expect(mixed).toBeGreaterThan(W * H / 2);
  });

  it("fails on a material outside the scene's list, as before", () => {
    for (const m of [4, -1]) {
      const signal = createDisplayViewExpectedSignal(input(() => m));
      expect(() => signal.site(1, 1)).toThrow(InvalidConfigurationError);
    }
  });
});
