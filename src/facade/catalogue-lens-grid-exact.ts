// SPDX-License-Identifier: Apache-2.0

/**
 * #855: what the catalogue lens's field grid adds on an exact request (`fast: false` with `lens.catalogue.fast`), loaded on demand
 * (`loadCatalogueExactGrid` in catalogue-lens-signal.ts) only for those requests, so the fast requests' code does not carry it. The capture
 * passes its `catalogueExactGrid` as the signal input's `exactGrid`.
 *
 * Grid lines at the kinks. The exact method resolves a site's kernel by blending its bracketing profile nodes after shifting each by
 * dx = centroid − target, the target being the weighted mean of the node centroids (`centroidAlignedValues`, lens-psf-profile.ts). The
 * shift is a bilinear sample, linear between taps, so each node's term changes slope where its shift passes through zero. For the
 * catalogue profiles a node's centroid is proportional to its field position with a factor that depends on the wavelength, so for a
 * spectral node between the profile wavelengths a and b (weight s toward b) and a field node h on one axis, the shift of node (h, a)
 * is zero at
 *   x = h · c_a / ((1 − s)·c_a + s·c_b),   and of node (h, b) at x = h · c_b / ((1 − s)·c_a + s·c_b),
 * c being the node centroid's component along that axis (read at the other axis's first field node). A bilinear blend across such a
 * kink errs in the first order of the cell size, so each kink becomes a grid line. A spectral node on a profile wavelength has its
 * kinks on the field nodes, which are lines already. A kink within 1e-3 of the axis's length of a line is left out; no line is removed.
 *
 * The edge check. At the center of each grid cell that the segment from the axis to the frame's top-right corner crosses, the kernel
 * resolved there is compared with the blend of the cell's four grid kernels (at the center, their mean). With D = blend − resolved, per
 * channel c and spectral node n: E(c, n) is the largest |sum of D over a rectangle of taps that starts at the kernel's first tap| (a
 * full-height rectangle is a vertical edge, a full-width one a horizontal edge, any other a corner), and S(c, n) the resolved kernel's sum.
 * For each spectrum L of the scene (the illuminant's, which every neutral material has to a factor, and each other material's) the figure
 * is Σ_n L_n·E(c, n) / Σ_n L_n·S(c, n); `edgeDifference` is the largest over the cells, the channels and the spectra. It bounds, by the
 * triangle inequality over the nodes, the difference that a straight edge or a corner of one of the scene's materials beside black would
 * show at a checked point, as a share of the material's uniform signal. It reads the scene's spectra but no scene geometry, so a frame
 * and every region of it get the same figure (#733). Above CATALOGUE_EXACT_GRID_TOLERANCE (1e-3, the exact requests' bound of the peak)
 * the request takes the exact chain.
 *
 * The check is a guard for what the grid rule does not foresee, not a proof; it samples the walk's cell centers. Measured (December 12,
 * 2026): on whole 768 × 512 frames of 107 configurations the figure is 1.11 to 1.92 times the largest difference over every site, and no
 * case of the recorded measurement is over the tolerance (largest 5.30e-4). With the light kept at the 405 nm node it misses three
 * grids the engine does not build (10 cells without the kink lines: sites 1.03e-3 to 1.37e-3 against figures 6.18e-4 to 9.54e-4), whose
 * largest difference lies on a kink line away from the walk. docs/LENS_CATALOGUE.md records the measurement.
 */

import type { LensPsfKernel } from "../optics/lens-psf-profile.js";
import type { CatalogueExactGrid, CatalogueLensSignal, CatalogueLensSignalInput, CatalogueSpotSignals } from "./catalogue-lens-signal.js";

/**
 * A node kernel's intensity centroid in samples from its center (lens-psf-profile.ts's `kernelCentroid`, written out here so that the
 * chunk imports nothing the fast requests' chunks hold: a shared import would split them).
 */
function centroid(kernel: LensPsfKernel): { x: number; y: number } {
  let sum = 0, x = 0, y = 0;
  for (let row = 0; row < kernel.heightSamples; row++) for (let column = 0; column < kernel.widthSamples; column++) {
    const value = kernel.normalizedIntensity[row * kernel.widthSamples + column]!;
    sum += value; x += value * (column - kernel.centerSampleX); y += value * (row - kernel.centerSampleY);
  }
  return { x: x / sum, y: y / sum };
}

/** The cell [i, i + 1] of an ascending axis holding v (clamped to the ends). */
function cellIndex(axis: readonly number[], v: number): number {
  let lo = 0, hi = axis.length - 2;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (axis[mid]! <= v) lo = mid; else hi = mid - 1; }
  return lo;
}

/** The kink lines of section "Grid lines at the kinks" added to the regular axes (sorted; no regular line removed). */
export function catalogueKinkLines(psf: CatalogueLensSignalInput["psf"], wavelengthsNm: readonly number[], regular: { x: readonly number[]; y: readonly number[] }): { x: number[]; y: number[] } {
  const profile = psf.profile, fx = profile.axes.fieldXmm, fy = profile.axes.fieldYmm, wl = profile.axes.wavelengthNm;
  const centroids = new Map<string, { x: number; y: number }>();
  for (const node of profile.nodes) centroids.set(node.coordinate.fieldXmm + ":" + node.coordinate.fieldYmm + ":" + node.coordinate.wavelengthNm, centroid(node.kernel));
  const lines = (own: readonly number[], other: readonly number[], along: boolean, base: readonly number[]): number[] => {
    const out = [...base], lo = own[0]!, hi = own[own.length - 1]!, near = (hi - lo) * 1e-3;
    const component = (h: number, nm: number): number => {
      const c = centroids.get((along ? h + ":" + other[0]! : other[0]! + ":" + h) + ":" + nm);
      return c ? (along ? c.x : c.y) : 0;
    };
    for (const nm of wavelengthsNm) {
      let a = 0;
      while (a + 2 < wl.length && wl[a + 1]! <= nm) a++;
      const la = wl[a]!, lb = wl[a + 1]!, s = Math.min(1, Math.max(0, (nm - la) / (lb - la)));
      if (s === 0 || s === 1) continue;
      for (const h of own) {
        if (h === 0) continue;
        const ca = component(h, la), cb = component(h, lb), mean = (1 - s) * ca + s * cb;
        if (mean === 0) continue;
        for (const c of [ca, cb]) {
          const k = h * c / mean;
          if (k > lo && k < hi && !out.some((v) => Math.abs(v - k) < near)) out.push(k);
        }
      }
    }
    return out.sort((p, q) => p - q);
  };
  return { x: lines(fx, fy, true, regular.x), y: lines(fy, fx, false, regular.y) };
}

/** #855: the largest edge difference an exact request's grid may report; above it the request takes the exact chain. It is the bound itself: 1e-3 of the peak. */
export const CATALOGUE_EXACT_GRID_TOLERANCE = 1e-3;

/**
 * The edge check (see the module comment) on axes gx, gy for a frame of nativeWidth × nativeHeight sites at `pitch` µm; `fold` resolves
 * the channel-weighted kernels of a field point (the signal's tables).
 */
export function catalogueEdgeDifference(input: Pick<CatalogueLensSignalInput, "nativeWidth" | "nativeHeight" | "pitch" | "wavelengthsNm" | "psf" | "scene">, gx: readonly number[], gy: readonly number[],
  fold: (fieldXmm: number, fieldYmm: number) => Float64Array): number {
  const nodes = input.wavelengthsNm.length, halfX = input.nativeWidth * input.pitch / 2000, halfY = input.nativeHeight * input.pitch / 2000, steps = 4 * (gx.length + gy.length);
  const kw = input.psf.profile.nodes[0]!.kernel.widthSamples, column = new Float64Array(kw), edge = new Float64Array(nodes), own = new Float64Array(nodes);
  // The scene's spectra: the illuminant's (every neutral material's, to a factor) and each other material's.
  const spectra = [input.scene.whiteRadiance, ...input.scene.materials.flatMap((m) => ("radiance" in m ? [m.radiance] : []))];
  const corners = new Map<number, Float64Array>(), seen = new Set<number>();
  const corner = (i: number, j: number): Float64Array => {
    const key = j * gx.length + i;
    let t = corners.get(key);
    if (!t) { t = fold(gx[i]!, gy[j]!); corners.set(key, t); }
    return t;
  };
  let worst = 0;
  for (let k = 0; k <= steps; k++) {
    const i = cellIndex(gx, halfX * k / steps), j = cellIndex(gy, halfY * k / steps), key = j * gx.length + i;
    if (seen.has(key)) continue;
    seen.add(key);
    const e = fold((gx[i]! + gx[i + 1]!) / 2, (gy[j]! + gy[j + 1]!) / 2), a = corner(i, j), b = corner(i + 1, j), c4 = corner(i, j + 1), d = corner(i + 1, j + 1);
    const taps = e.length / (3 * nodes);
    // The tables hold A_c(λ_n)·K_n(k) at ((c·taps + k)·nodes + n). Per channel and node: the largest sum of (blend − resolved) over a rectangle of
    // taps from the kernel's first tap (a straight edge or a corner of a material beside black), and the resolved kernel's sum.
    for (let c = 0; c < 3; c++) {
      for (let n = 0; n < nodes; n++) {
        let run = 0, largest = 0, sum = 0;
        column.fill(0);
        for (let tap = 0; tap < taps; tap++) {
          const t = (c * taps + tap) * nodes + n, x = tap % kw;
          if (x === 0) run = 0;
          run += (a[t]! + b[t]! + c4[t]! + d[t]!) / 4 - e[t]!; sum += e[t]!;
          largest = Math.max(largest, Math.abs(column[x]! += run));
        }
        edge[n] = largest; own[n] = sum;
      }
      for (const spectrum of spectra) {
        let difference = 0, signal = 0;
        for (let n = 0; n < nodes; n++) { difference += spectrum[n]! * edge[n]!; signal += spectrum[n]! * own[n]!; }
        if (signal > 0) worst = Math.max(worst, difference / signal);
      }
    }
  }
  return worst;
}

/** The last check's inputs and figure: the parts and regions of one request build the same profile again, so they read it from here. */
let last: { key: string; kernels: readonly (readonly number[])[]; difference: number } | undefined;

/**
 * #855: an exact request's grid: the regular axes with the kink lines, and the edge check's figure. The signal passes its regular axes and
 * its kernel resolver (`CatalogueLensSignalInput.exactGrid`).
 */
export const catalogueExactGrid: CatalogueExactGrid = (regular, input, fold) => {
  const { x, y } = catalogueKinkLines(input.psf, input.wavelengthsNm, regular), kinkLines = x.length + y.length - regular.x.length - regular.y.length;
  const { profile, ...state } = input.psf, kernels = profile.nodes.map((node) => node.kernel.normalizedIntensity);
  const key = JSON.stringify([input.nativeWidth, input.nativeHeight, input.pitch, input.wavelengthsNm, input.electronsPerRadiance.map((a) => Array.from(a)), state, profile.axes,
    profile.nodes.map((node) => [node.coordinate, node.kernel.widthSamples, node.kernel.heightSamples, node.kernel.centerSampleX, node.kernel.centerSampleY]), x, y,
    Array.from(input.scene.whiteRadiance), input.scene.materials.map((m) => ("radiance" in m ? Array.from(m.radiance) : 0))]);
  const same = last !== undefined && last.key === key && last.kernels.every((k, n) => { const m = kernels[n]!; return k === m || (k.length === m.length && k.every((v, t) => v === m[t])); });
  const edgeDifference = same ? last!.difference : catalogueEdgeDifference(input, x, y, fold);
  if (!same) last = { key, kernels, difference: edgeDifference };
  return { x, y, exact: { value: { kinkLines, edgeDifference, tolerance: CATALOGUE_EXACT_GRID_TOLERANCE }, over: edgeDifference > CATALOGUE_EXACT_GRID_TOLERANCE,
    text: " On an exact request (#855) the grid also has a line at each field position where a spectral node's interpolation between the profile's wavelengths changes slope " +
      "(kinkLines), and it is checked at the centers of the cells on the segment from the axis to the frame's corner: edgeDifference is the largest difference that a straight " +
      "edge or a corner of one of the scene's materials beside black would show there between the cell's blend and the kernel resolved at the point, as a share of the material's " +
      "uniform signal. Above the tolerance the request takes the exact chain." } };
};

/**
 * #907: an exact request with the anti-aliasing filter: one signal per spot, each with its spot's offsets (offset k belongs to spot
 * k mod count) and its own grid kernel at their weighted mean, on one shared grid; a site is the sum of the spots' values.
 */
export const catalogueSpotSignals: CatalogueSpotSignals = (input, create) => {
  const count = input.spots!.count, offsets = input.queryOffsets!, sharedGrid = { tables: [], resolved: 0 };
  const signals = Array.from({ length: count }, (_, spot) => {
    const own = offsets.filter((_, k) => k % count === spot);
    let weight = 0, x = 0, y = 0;
    for (const o of own) { weight += o.weight; x += o.weight * o.x; y += o.weight * o.y; }
    return create({ ...input, spots: undefined, queryOffsets: own, kernelShift: { x: x / weight, y: y / weight }, sharedGrid });
  });
  return {
    window(x0, y0, x1, y1): void { for (const signal of signals) signal.window(x0, y0, x1, y1); },
    site(x, y): number { let s = 0; for (const signal of signals) s += signal.site(x, y); return s; },
    get lookups(): number { let n = 0; for (const signal of signals) n += signal.lookups; return n; },
    get grid(): CatalogueLensSignal["grid"] { return signals[0]!.grid; }
  };
};
