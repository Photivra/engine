// SPDX-License-Identifier: Apache-2.0
/**
 * #899: the pre-integrated fill (`spectralRadianceFill`) keeps each window column's last lattice row and reads it back for the
 * window below instead of looking the row up again. Its values and flags equal a fill that keeps nothing (a new fill per window),
 * bit for bit, for the tiles' row-by-row order, a window that changes width at the same column, more columns than it keeps and an
 * empty window; it makes fewer lookups; and a fill made for another scene never reads the first scene's rows.
 */
import { describe, expect, it } from "vitest";
import { displayViewSignalTables, spectralRadianceFill, type DisplayViewExpectedSignalInput, type DisplayViewScene } from "../src/facade/expected-signal.js";

const NODES = [450, 550, 650];
/** A sine-star-like chart of `levels` neutral materials and one spectral one, centred on (cu, cv). */
function scene(cu: number, cv: number, levels = 5): DisplayViewScene {
  const materials: ({ neutral: number } | { radiance: Float64Array })[] = Array.from({ length: levels }, (_, i) => ({ neutral: (i + 1) / (levels + 1) }));
  materials.push({ radiance: Float64Array.of(0.3, 0.6, 0.2) });
  return {
    kind: "materials", materials, whiteRadiance: Float64Array.of(1, 1.1, 0.9),
    materialAt: (u, v): number => {
      const du = u - cu, dv = v - cv;
      if (du * du + dv * dv > 0.8) return levels;
      return Math.min(levels - 1, Math.floor((Math.sin(8 * Math.atan2(dv, du)) + 1) / 2 * levels));
    }
  };
}
/** A 2 × 2 box (offsets of half a site) with a 3 × 3 diffraction-like kernel: one lattice group of four members, two rows tall. */
function input(s: DisplayViewScene, W = 96, H = 64): DisplayViewExpectedSignalInput {
  const kernel = Float64Array.from({ length: 9 }, (_, t) => (t === 4 ? 0.6 : 0.05));
  return {
    nativeWidth: W, nativeHeight: H, outputWidth: W, wavelengthsNm: NODES,
    electronsPerRadiance: [Float64Array.of(1, 0.2, 0.1), Float64Array.of(0.2, 1, 0.2), Float64Array.of(0.1, 0.2, 1)],
    offsets: [{ x: -0.5, y: -0.5, weight: 0.25 }, { x: 0.5, y: -0.5, weight: 0.25 }, { x: -0.5, y: 0.5, weight: 0.25 }, { x: 0.5, y: 0.5, weight: 0.25 }],
    kernels: { radius: 1, perNode: NODES.map(() => kernel) }, scene: s, channelAt: (x, y) => (x & 1) + (y & 1)
  };
}

type Window = readonly [x0: number, y0: number, w: number, h: number];
/** Fills each window with one kept fill, and with a new fill per window; returns both, and their lookups. */
function both(i: DisplayViewExpectedSignalInput, windows: readonly Window[]): { kept: number[]; fresh: number[]; keptLookups: number; freshLookups: number } {
  const tables = displayViewSignalTables(i), fill = spectralRadianceFill(i, tables), nodes = i.wavelengthsNm.length;
  const kept: number[] = [], fresh: number[] = [];
  let keptLookups = 0, freshLookups = 0;
  for (const [x0, y0, w, h] of windows) {
    for (const [into, run] of [[kept, fill], [fresh, spectralRadianceFill(i, tables)]] as const) {
      const out = new Float64Array(w * h * nodes), flags = new Int32Array(w * h), lookups = run(x0, y0, w, h, out, flags);
      if (into === kept) keptLookups += lookups; else freshLookups += lookups;
      into.push(...out, ...flags);
    }
  }
  return { kept, fresh, keptLookups, freshLookups };
}
const sameBits = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, k) => Object.is(v, b[k]));

describe("the pre-integrated fill's kept lattice rows (#899)", () => {
  it("gives a fresh fill's values and flags in the tiles' order, with fewer lookups", () => {
    const windows: Window[] = [];
    for (let y = 0; y < 64; y++) for (let x0 = 0; x0 < 96; x0 += 16) windows.push([x0, y, 16, 1]);
    const r = both(input(scene(0.1, -0.05)), windows);
    expect(sameBits(r.kept, r.fresh)).toBe(true);
    // 17 × 2 lattice points per window; the window below reuses one of the two rows.
    expect(r.freshLookups).toBe(windows.length * 17 * 2);
    expect(r.keptLookups).toBe(6 * 17 * 2 + (windows.length - 6) * 17);
  });

  it("gives a fresh fill's values for taller windows, a width change at one column, skipped rows and an empty window", () => {
    const windows: Window[] = [[0, 0, 16, 3], [0, 3, 16, 4], [0, 7, 8, 2], [0, 9, 16, 2], [16, 20, 16, 1], [16, 22, 16, 1], [16, 21, 16, 1], [32, 5, 16, 0], [32, 5, 16, 1]];
    const r = both(input(scene(-0.2, 0.1)), windows);
    expect(sameBits(r.kept, r.fresh)).toBe(true);
    expect(r.keptLookups).toBeLessThan(r.freshLookups);
  });

  it("drops its kept columns when it holds 4,096 and keeps the same values", () => {
    const W = 8200, i = input(scene(0, 0), W, 8), windows: Window[] = [];
    for (let y = 0; y < 2; y++) for (let x0 = 0; x0 < W; x0 += 2) windows.push([x0, y, 2, 1]);
    const r = both(i, windows);
    expect(sameBits(r.kept, r.fresh)).toBe(true);
    // Row 0 ends holding its last 4 columns (dropped at the 4,097th); row 1 drops them again before it reaches them, so it finds
    // no kept row: the same lookups as fresh fills.
    expect(r.keptLookups).toBe(r.freshLookups);
  });

  it("never reads another scene's rows: two scenes' fills interleaved each equal their own fresh fill", () => {
    const a = input(scene(0.1, 0)), b = input(scene(-0.3, 0.2, 3));
    const ta = displayViewSignalTables(a), tb = displayViewSignalTables(b), fa = spectralRadianceFill(a, ta), fb = spectralRadianceFill(b, tb);
    for (let y = 0; y < 64; y++) for (let x0 = 0; x0 < 96; x0 += 16) for (const [i, t, f] of [[a, ta, fa], [b, tb, fb]] as const) {
      const one = new Float64Array(16 * 3), two = new Float64Array(16 * 3);
      f(x0, y, 16, 1, one);
      spectralRadianceFill(i, t)(x0, y, 16, 1, two);
      expect(sameBits([...one], [...two])).toBe(true);
    }
  });
});
