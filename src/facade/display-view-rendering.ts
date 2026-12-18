// SPDX-License-Identifier: Apache-2.0

/**
 * #593 (2.22.0): the display view's rendering steps that couple a pixel's three components: the luminance tone curves
 * (`extended-reinhard-luminance`, `naka-rushton-luminance`), `highlightMode: "reconstruct"` and (#601) the hue-preserving
 * gamut handling `desaturate-to-luminance`. The view never draws a pixel's noise; it propagates the mean and covariance of the
 * pixel's camera channels (normal, docs/DISPLAY_VIEW.md) through development, so a coupled step needs the moments of a function
 * of three correlated normals. Two methods, both acting on each pixel's own developed values at use (no lookup tables):
 *
 * - **Tone curves by conditioning on luminance.** With the developed linear sRGB y ~ N(μ, Σ) and the luminance L = wᵀy (w the
 *   sRGB Y row), y_k given L is normal with mean μ_k + β_k(L − μ_L), β = Σw/(wᵀΣw), and variance Σ_kk − β_k·(Σw)_k (standard
 *   Gaussian conditioning). The rendered component clip(y_k·r(L), 0, 1), r = f(L)/L, then has the closed-form clipped-normal
 *   moments for each L, and its expectation is a 1-D integral over L: full, a composite 16-point Gauss–Legendre rule over
 *   μ_L ± 8.5σ_L in 4 panels (split at L = 0, where the curves leave a pixel unchanged), the structure of the per-channel Reinhard
 *   moments; fast, an 8-point Gauss–Hermite rule in L where the range does not reach L = 0 (else the full rule). The expected
 *   slopes (Stein's lemma, for the view's linear noise part) are E[∂out_k/∂y_j] = E[1_in·(δ_kj·r + y_k·r′(L)·w_j)], from the
 *   same conditional moments. Derived for this engine from standard Gaussian conditioning; the curves are those of
 *   src/output/sdr-rendering.ts (Reinhard et al. 2002; Naka & Rushton 1966).
 * - **Reconstruct and desaturation by a 3-D rule.** The blend of `reconstruct` (src/color/sensor-color-development.ts) depends on
 *   the largest camera channel and the clipped channels' largest value, and the desaturation on the largest rendered component:
 *   piecewise-smooth functions of all three. Where a pixel's camera channels reach the blend (any channel within 8.5σ of 0.8 of
 *   white or above) or, with the desaturation, a rendered component reaches 1, the whole chain (white balance, highlight,
 *   matrix, tone curve, desaturation, clip) is integrated over the pixel's normal camera channels with a tensor Gauss–Hermite
 *   rule in Cholesky coordinates (nodes and weights from the Jacobi matrix's eigenvalues, Golub & Welsch 1969; NIST DLMF
 *   §3.5(v)): full 16 points per axis (4,096 nodes); fast (#656, 2.27.0) 3 per axis (27) where every channel's σ is below 0.01
 *   and no kink of the chain other than the highlight blend's (0.8 of white, white, a channel's clip level, the largest channel)
 *   lies within 8.5σ of the mean — no tone output component reaches 0 or 1 (the output clip, the desaturation's start), the
 *   luminance does not reach 0 with a luminance curve, no node takes the desaturation, and not with "reconstruct-neighbors" —
 *   else 6 per axis (216). The spread of a component is taken as Σ_j max|slope_j|·σ_j over the mean and the nodes, which
 *   bounds its σ (|C_ij| ≤ σ_i·σ_j). Elsewhere `reconstruct` is the unclipped white balance (exactly linear) and the
 *   desaturation leaves the pixel unchanged.
 * The fast rules are the registered fast methods `output.toneCurve/view-luminance-moments` and
 * `output.highlightMode.reconstruct/view-moments` (src/facade/fast-methods.ts); their measured bounds are in docs/DISPLAY_VIEW.md.
 */

import { portablePow } from "../core/portable-math.js";
import { CLIP_REACH_SIGMA, GL, bigPhi, phi } from "./display-view-normal.js";
import { desaturateToLuminance, SDR_LUMINANCE_WEIGHTS, type SdrToneCurve, type SdrToneCurveParameters } from "../output/sdr-rendering.js";
import { RAW_HIGHLIGHT_RECONSTRUCTION_START } from "../color/sensor-color-development.js";
import type { DisplayViewSetup } from "./display-view.js";
import { NEIGHBOR_HIGHLIGHT_MARGIN, NEIGHBOR_HIGHLIGHT_RING, NEIGHBOR_HIGHLIGHT_SOR, NEIGHBOR_HIGHLIGHT_THRESHOLD, neighborHighlightOmega, rebuildClippedPixel } from "../color/neighbor-highlight-reconstruction.js";

/**
 * Internal (exported for tests). The n-point Gauss–Hermite rule of the standard normal: Σ w_i f(x_i) ≈ E[f(Z)], Z ~ N(0, 1).
 * The nodes are the eigenvalues of the Jacobi matrix of the orthonormal Hermite polynomials (zero diagonal, off-diagonal √k),
 * found by Sturm-sequence bisection, and w_i = 1/Σ_k p_k(x_i)² (Golub & Welsch 1969). Only correctly rounded operations, so the
 * rule has the same bits in every JavaScript engine.
 */
export function gaussHermite(n: number): { x: Float64Array; w: Float64Array } {
  const x = new Float64Array(n), w = new Float64Array(n), limit = 2 * Math.sqrt(n) + 1;
  /** The number of eigenvalues below λ (Sturm count of the LDLᵀ pivots). */
  const below = (lambda: number): number => {
    let count = 0, q = -lambda;
    for (let k = 1; ; k++) {
      if (q < 0) count++;
      if (k === n) return count;
      q = -lambda - k / (q === 0 ? 1e-300 : q);
    }
  };
  for (let i = 0; i < n; i++) {
    let lo = -limit, hi = limit;
    for (let it = 0; it < 200 && hi - lo > 0; it++) { const mid = (lo + hi) / 2; if (mid === lo || mid === hi) break; if (below(mid) > i) hi = mid; else lo = mid; }
    const z = (lo + hi) / 2;
    let p0 = 1, p1 = z, sum = 1 + (n > 1 ? z * z : 0);
    for (let k = 1; k < n - 1; k++) { const p2 = (z * p1 - Math.sqrt(k) * p0) / Math.sqrt(k + 1); p0 = p1; p1 = p2; sum += p2 * p2; }
    x[i] = z; w[i] = 1 / sum;
  }
  // Symmetric rule: the middle node of an odd rule is 0 exactly, and mirrored nodes share their weight.
  for (let i = 0; i < n >> 1; i++) { const a = (x[n - 1 - i]! - x[i]!) / 2, b = (w[i]! + w[n - 1 - i]!) / 2; x[i] = -a; x[n - 1 - i] = a; w[i] = b; w[n - 1 - i] = b; }
  if (n & 1) x[n >> 1] = 0;
  let total = 0;
  for (let i = 0; i < n; i++) total += w[i]!;
  for (let i = 0; i < n; i++) w[i] = w[i]! / total;
  return { x, w };
}

/** Points per axis of the 3-D rule (full and fast) and of the fast 1-D luminance rule. */
export const DISPLAY_VIEW_CHAIN_POINTS = /* @__PURE__ */ Object.freeze({ full: 16, fast: 6, fastLow: 3 });
/** #656: the fast rule takes `fastLow` points per axis where every channel's σ is below this (and its probe finds no kink). */
export const DISPLAY_VIEW_CHAIN_LOW_SIGMA = 0.01;
/** One node at the mean (channels without noise). */
const POINT_RULE = /* @__PURE__ */ Object.freeze({ x: Float64Array.of(0), w: Float64Array.of(1) });
export const DISPLAY_VIEW_LUMINANCE_FAST_POINTS = 8;

/** What the view renders: the request's tone curve, highlight mode and gamut handling (#601), and whether the fast rules run. */
export interface DisplayViewRenderingChoice {
  toneCurve: SdrToneCurve;
  toneCurveParameters?: SdrToneCurveParameters;
  /** #602: "reconstruct-neighbors" rebuilds clipped channels from the ratios around each clipped region (src/color/neighbor-highlight-reconstruction.ts). */
  highlightMode: "clip" | "reconstruct" | "reconstruct-neighbors";
  gamutHandling: "clip-components" | "desaturate-to-luminance";
  fast: boolean;
}

/** The coupled steps of one view (see the module notes), or null for a view without them (its arithmetic is unchanged). */
export interface DisplayViewCoupledRendering {
  readonly luminanceTone: boolean;
  /** True with either reconstruct mode (the highlight step couples the channels). */
  readonly reconstruct: boolean;
  /** #602: the neighbor reconstruction (its pixels take their region's ratios, `bindView` and `at`). */
  readonly neighbors: boolean;
  /**
   * #602: binds a render's expected (noise-free) camera channels, from which the clipped regions and their ratios are found on
   * demand, and returns the counters of the regions it measured.
   */
  bindView?(setup: DisplayViewSetup): void;
  /** #602: the real pixel (native site coordinates) whose moments `chain` computes next. */
  at?(x: number, y: number): void;
  /**
   * #605: the ratios ρ that `chain` uses at real pixel (x, y) (as `at` selects them) into out, or −1 in out[0] where the pixel
   * takes none (the highlight step then keeps u): the GPU kernels read them from the host.
   */
  ratioAt?(x: number, y: number, out: Float64Array): void;
  /** #602: regions measured, and regions whose search stopped at the size cap (their ratios from the part found). */
  readonly neighborRegions: { measured: number; capped: number };
  readonly desaturate: boolean;
  readonly choice: DisplayViewRenderingChoice;
  /** Points per axis of the 3-D rule in use (the fast rule's higher order); the luminance rule's Gauss–Hermite nodes and weights (8 points), for the GPU kernels. */
  readonly chainPoints: number;
  readonly chainRule: { x: Float64Array; w: Float64Array };
  /** #656: the fast rule's low order (3 points) where the kink probe allows it (see the module notes), or null (full rule, neighbors). */
  readonly chainLowRule: { x: Float64Array; w: Float64Array } | null;
  /** #656: the channel σ below which the low order may run (DISPLAY_VIEW_CHAIN_LOW_SIGMA). */
  readonly chainLowSigma: number;
  readonly luminanceRule: { x: Float64Array; w: Float64Array };
  /** The luminance curve's ratio limit r(0+) (1, 0, 1/(σ·g(Lw)) or ∞). */
  readonly ratioAtZero: number;
  /** Renders one deterministic camera pixel (WB, highlight, matrix, tone, gamut, clip) into out (the AHD correction's pixels). */
  pixel(c0: number, c1: number, c2: number, out: Float64Array): void;
  /**
   * The moments of the rendered pixel for camera channels c ~ N(cm, C) (C row-major 3 × 3), integrated over the whole chain:
   * mean (hm), variance (hv) and the expected slopes ∂out_k/∂c_j (A, row-major 3 × 3). Returns the number of nodes of the rule
   * that gave the result (27 or 216 fast, 4,096 full, 1 without noise).
   */
  chain(cm: Float64Array, C: Float64Array, hm: Float64Array, hv: Float64Array, A: Float64Array): number;
  /**
   * Whether the reconstruct blend is within reach of channels c ~ N(cm, C): some channel's mean + 8.5σ above the blend's start.
   * Out of reach the highlight step is the unclipped white balance.
   */
  reconstructInReach(cm: Float64Array, C: Float64Array): boolean;
  /**
   * The luminance tone curve on developed values y ~ N(μ, Σ) (Σ row-major 3 × 3): mean (hm), variance (hv) and the expected
   * slopes J = E[∂out/∂y] (row-major). Returns false when a component reaches 1 within reach and the desaturation is on (the
   * caller then integrates the chain), else true.
   */
  tone(mu: Float64Array, S: Float64Array, hm: Float64Array, hv: Float64Array, J: Float64Array): boolean;
}

/** #602: a render's noise-free camera channels at a real pixel (native coordinates), and the output raster's native bounds. */
export interface NeighborView {
  channels(x: number, y: number, out: Float64Array): void;
  x0: number; y0: number; width: number; height: number;
}
/** #602: the most pixels a clipped region's search visits (fast and full); a larger region takes its ratios from the part found. */
export const DISPLAY_VIEW_NEIGHBOR_REGION_LIMIT = /* @__PURE__ */ Object.freeze({ fast: 1 << 16, full: 1 << 18 });

/** The tone ratio r(L) = f(L)/L and its derivative of a luminance curve, for L > 0. */
/** The limit r(0+) of a luminance curve's ratio (where the curves meet the unchanged pixels at L = 0): 1, 0, 1/(σ·g(Lw)) or ∞. */
function ratioAtZero(curve: SdrToneCurve, p: SdrToneCurveParameters | undefined): number {
  if (curve === "extended-reinhard-luminance" || !p || !("exponent" in p)) return 1;
  const q = p as Extract<SdrToneCurveParameters, { exponent: number }>;
  return q.exponent > 1 ? 0 : q.exponent < 1 ? Infinity : (1 + q.semiSaturation / q.whiteLuminance) / q.semiSaturation;
}
function luminanceRatio(curve: SdrToneCurve, p: SdrToneCurveParameters | undefined): (l: number, out: Float64Array) => void {
  if (curve === "extended-reinhard-luminance" && p && !("exponent" in p)) {
    const inverseWhite2 = 1 / (p.whiteLuminance * p.whiteLuminance);
    // f(L) = L(1 + L/Lw²)/(1 + L): r = (1 + L/Lw²)/(1 + L), r′ = (1/Lw² − 1)/(1 + L)².
    return (l, out) => { const d = 1 + l; out[0] = (1 + l * inverseWhite2) / d; out[1] = (inverseWhite2 - 1) / (d * d); };
  }
  const q = p as Extract<SdrToneCurveParameters, { exponent: number }>, n = q.exponent, sigma = q.semiSaturation;
  // g(L) = 1/(1 + u), u = (σ/L)ⁿ; f = g/g(Lw); r = g/(g(Lw)·L), r′ = g·(n·u·g − 1)/(g(Lw)·L²).
  const white = 1 / (1 + portablePow(sigma / q.whiteLuminance, n));
  return (l, out) => { const u = portablePow(sigma / l, n), g = 1 / (1 + u); out[0] = g / (white * l); out[1] = g * (n * u * g - 1) / (white * l * l); };
}

/**
 * Internal: the coupled rendering of a view, or null when its tone curve is per channel, its highlight mode `clip` and its gamut
 * handling the component clip (the view's own per-component arithmetic then runs, byte for byte as before). `lowOrder` false
 * (tests only) keeps the fast rule at 6 points per axis everywhere, the 2.22.0–2.26.0 fast rule.
 */
export function createDisplayViewCoupledRendering(choice: DisplayViewRenderingChoice, gains: readonly number[], clipLevel: number,
  matrix: readonly (readonly number[])[], lowOrder = true): DisplayViewCoupledRendering | null {
  const luminanceTone = choice.toneCurve === "extended-reinhard-luminance" || choice.toneCurve === "naka-rushton-luminance";
  const neighbors = choice.highlightMode === "reconstruct-neighbors", reconstruct = choice.highlightMode === "reconstruct" || neighbors, desaturate = choice.gamutHandling === "desaturate-to-luminance";
  if (!luminanceTone && !reconstruct && !desaturate) return null;
  const reinhard = choice.toneCurve === "positive-reinhard-per-channel", ratio = luminanceTone ? luminanceRatio(choice.toneCurve, choice.toneCurveParameters) : null;
  // #662: the identity tone curve with the component clip (Recover without a tone curve): Jt and Jz are the identity at every
  // node and Jo is diag(inside), so `render` and `sum` take those values directly (the same bits as the general products).
  const simple = !ratio && !reinhard && !desaturate;
  const ratioZero = ratioAtZero(choice.toneCurve, choice.toneCurveParameters);
  const w0 = SDR_LUMINANCE_WEIGHTS[0]!, w1 = SDR_LUMINANCE_WEIGHTS[1]!, w2 = SDR_LUMINANCE_WEIGHTS[2]!, w = [w0, w1, w2];
  const g = Float64Array.from(gains), L = clipLevel, M = Float64Array.from(matrix.flat()), start = RAW_HIGHLIGHT_RECONSTRUCTION_START;
  const chainRule = gaussHermite(choice.fast ? DISPLAY_VIEW_CHAIN_POINTS.fast : DISPLAY_VIEW_CHAIN_POINTS.full), hermite8 = gaussHermite(DISPLAY_VIEW_LUMINANCE_FAST_POINTS);
  const rr = new Float64Array(2), b = new Float64Array(3), Jb = new Float64Array(9), y = new Float64Array(3), z = new Float64Array(3), Jt = new Float64Array(9), Jz = new Float64Array(9);
  const T = new Float64Array(9), out = new Float64Array(3), Jo = new Float64Array(9);
  /** Nine scalar stores (TypedArray.fill costs more than the node's arithmetic on nine elements). */
  const zero9 = (a: Float64Array): void => { for (let i = 0; i < 9; i++) a[i] = 0; };
  if (simple) Jt[0] = Jt[4] = Jt[8] = 1;
  // #656: the fast rule's low order and its kink probe (see `integrate`): the tone output before the desaturation (zp), whether a
  // node took the desaturation, and the largest slopes seen of the developed values (Gy) and the tone output (Gz).
  const lowRule = choice.fast && !neighbors && lowOrder ? gaussHermite(DISPLAY_VIEW_CHAIN_POINTS.fastLow) : null, zp = new Float64Array(3);
  const Gy = new Float64Array(9), slopeY = new Float64Array(9), slopeZ = new Float64Array(9), sd = new Float64Array(3), centreZ = new Float64Array(3), centreY = new Float64Array(3);
  const lowVariance = DISPLAY_VIEW_CHAIN_LOW_SIGMA * DISPLAY_VIEW_CHAIN_LOW_SIGMA;
  /** Whether the last `develop` took the desaturation, and whether any node of the last probing `sum` did. */
  let desaturated = false, desaturatedNode = false;
  /** The highlight step b(c) and its slopes Jb = ∂b/∂c (a.e.), as `prepareSensorColorDevelopment` develops. */
  function highlight(c0: number, c1: number, c2: number): void {
    const u0 = c0 * g[0]!, u1 = c1 * g[1]!, u2 = c2 * g[2]!;
    zero9(Jb);
    if (neighbors) {
      // #602: the pixel's region ratios (its own chromaticity when no region is bound: the rebuild then keeps u).
      if (rho) rebuildClippedPixel(c0, c1, c2, g, rho, b, Jb);
      else { b[0] = u0; b[1] = u1; b[2] = u2; Jb[0] = g[0]!; Jb[4] = g[1]!; Jb[8] = g[2]!; }
      return;
    }
    if (!reconstruct) {
      b[0] = u0 > L ? L : u0; b[1] = u1 > L ? L : u1; b[2] = u2 > L ? L : u2;
      Jb[0] = u0 > L ? 0 : g[0]!; Jb[4] = u1 > L ? 0 : g[1]!; Jb[8] = u2 > L ? 0 : g[2]!;
      return;
    }
    const s = c0 > c1 ? (c0 > c2 ? c0 : c2) : (c1 > c2 ? c1 : c2);
    if (!(s > start)) { b[0] = u0; b[1] = u1; b[2] = u2; Jb[0] = g[0]!; Jb[4] = g[1]!; Jb[8] = g[2]!; return; }
    const sIndex = c0 > c1 ? (c0 > c2 ? 0 : 2) : (c1 > c2 ? 1 : 2);
    const k0 = u0 > L ? L : u0, k1 = u1 > L ? L : u1, k2 = u2 > L ? L : u2, n = k0 > k1 ? (k0 > k2 ? k0 : k2) : (k1 > k2 ? k1 : k2);
    const nIndex = k0 > k1 ? (k0 > k2 ? 0 : 2) : (k1 > k2 ? 1 : 2), nSlope = (nIndex === 0 ? u0 : nIndex === 1 ? u1 : u2) > L ? 0 : g[nIndex]!;
    const t = s >= 1 ? 1 : (s - start) / (1 - start), tSlope = s >= 1 ? 0 : 1 / (1 - start);
    b[0] = (1 - t) * u0 + t * n; b[1] = (1 - t) * u1 + t * n; b[2] = (1 - t) * u2 + t * n;
    for (let k = 0; k < 3; k++) {
      const uk = k === 0 ? u0 : k === 1 ? u1 : u2;
      Jb[k * 4] = (1 - t) * g[k]!;
      Jb[k * 3 + nIndex] = Jb[k * 3 + nIndex]! + t * nSlope;
      Jb[k * 3 + sIndex] = Jb[k * 3 + sIndex]! + (n - uk) * tSlope;
    }
  }
  /** Tone, gamut and clip of developed y into out, with the slopes Jo = ∂out/∂y (a.e.). */
  function render(): void {
    if (simple) {
      for (let k = 0; k < 3; k++) { const v = y[k]!; z[k] = zp[k] = v; out[k] = v < 0 ? 0 : v > 1 ? 1 : v; Jo[k * 4] = v > 0 && v < 1 ? 1 : 0; }
      return;
    }
    zero9(Jt);
    if (ratio) {
      const l = w0 * y[0]! + w1 * y[1]! + w2 * y[2]!;
      if (l > 0) {
        ratio(l, rr);
        const r = rr[0]!, rp = rr[1]!;
        for (let k = 0; k < 3; k++) { z[k] = y[k]! * r; for (let j = 0; j < 3; j++) Jt[k * 3 + j] = (k === j ? r : 0) + y[k]! * rp * w[j]!; }
      } else for (let k = 0; k < 3; k++) { z[k] = y[k]!; Jt[k * 4] = 1; }
    } else for (let k = 0; k < 3; k++) {
      const v = y[k]!;
      if (reinhard && v > 0) { z[k] = v / (1 + v); Jt[k * 4] = 1 / ((1 + v) * (1 + v)); } else { z[k] = v; Jt[k * 4] = 1; }
    }
    // #601: toward the luminance until the largest component is 1 (src/output/sdr-rendering.ts, desaturateToLuminance).
    const top = z[0]! > z[1]! ? (z[0]! > z[2]! ? 0 : 2) : (z[1]! > z[2]! ? 1 : 2), zt = z[top]!;
    zp[0] = z[0]!; zp[1] = z[1]!; zp[2] = z[2]!;
    desaturated = desaturate && zt > 1;
    if (desaturate && zt > 1) {
      const lp = w0 * z[0]! + w1 * z[1]! + w2 * z[2]!;
      if (lp >= 1) { out.fill(1); Jo.fill(0); return; }
      const d = zt - lp, a = (1 - lp) / d;
      // ∂a/∂z_j = (−w_j·d − (1 − lp)·(δ_tj − w_j))/d².
      zero9(Jz);
      for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) {
        const da = (-w[j]! * d - (1 - lp) * ((j === top ? 1 : 0) - w[j]!)) / (d * d);
        Jz[k * 3 + j] = w[j]! * (1 - a) + (k === j ? a : 0) + (z[k]! - lp) * da;
      }
      desaturateToLuminance(z);
    } else { zero9(Jz); Jz[0] = 1; Jz[4] = 1; Jz[8] = 1; }
    // Jo = diag(inside)·Jz·Jt.
    for (let k = 0; k < 3; k++) {
      const v = z[k]!, inside = v > 0 && v < 1;
      out[k] = v < 0 ? 0 : v > 1 ? 1 : v;
      for (let j = 0; j < 3; j++) Jo[k * 3 + j] = inside ? Jz[k * 3]! * Jt[j]! + Jz[k * 3 + 1]! * Jt[3 + j]! + Jz[k * 3 + 2]! * Jt[6 + j]! : 0;
    }
  }
  function develop(c0: number, c1: number, c2: number): void {
    highlight(c0, c1, c2);
    for (let k = 0; k < 3; k++) y[k] = M[k * 3]! * b[0]! + M[k * 3 + 1]! * b[1]! + M[k * 3 + 2]! * b[2]!;
    render();
  }
  function pixel(c0: number, c1: number, c2: number, result: Float64Array): void {
    develop(c0, c1, c2);
    result[0] = out[0]!; result[1] = out[1]!; result[2] = out[2]!;
  }
  // #645: the chain is a function of the pixel's channel moments (cm, C) and its region ratios alone, and many pixels share them
  // exactly (a patch's interior), so its results are kept by the exact bits of those inputs (at most 65,536 at a time): the same values.
  // #656: kept under a 32-bit hash of those bits, each entry holding its inputs' bits (compared in full) before its results.
  const memo = new Map<number, Float64Array>(), keyIn = new Float64Array(15), keyBits = new Uint32Array(keyIn.buffer);
  function chain(cm: Float64Array, C: Float64Array, hm: Float64Array, hv: Float64Array, A: Float64Array): number {
    keyIn.set(cm, 0); keyIn.set(C, 3);
    if (rho) keyIn.set(rho, 12);
    const m = rho ? 15 : 12, words = 2 * m;
    let h = m;
    for (let i = 0; i < words; i++) h = Math.imul(h ^ keyBits[i]!, 16777619);
    let kept = memo.get(h);
    if (kept && kept.length === m + 16) {
      const bits = new Uint32Array(kept.buffer, kept.byteOffset, words);
      for (let i = 0; i < words; i++) if (bits[i] !== keyBits[i]) { kept = undefined; break; }
    } else kept = undefined;
    if (!kept) {
      const nodes = integrate(cm, C, hm, hv, A);
      if (memo.size > 65535) memo.clear();
      kept = new Float64Array(m + 16); kept.set(keyIn.subarray(0, m)); kept.set(hm, m); kept.set(hv, m + 3); kept.set(A, m + 6); kept[m + 15] = nodes;
      memo.set(h, kept);
    }
    hm.set(kept.subarray(m, m + 3)); hv.set(kept.subarray(m + 3, m + 6)); A.set(kept.subarray(m + 6, m + 15));
    return kept[m + 15]!;
  }
  function integrate(cm: Float64Array, C: Float64Array, hm: Float64Array, hv: Float64Array, A: Float64Array): number {
    // Cholesky factor of C (positive semidefinite; tiny negative pivots are treated as 0).
    const l00 = Math.sqrt(Math.max(0, C[0]!)), l10 = l00 > 0 ? C[3]! / l00 : 0, l20 = l00 > 0 ? C[6]! / l00 : 0;
    const l11 = Math.sqrt(Math.max(0, C[4]! - l10 * l10)), l21 = l11 > 0 ? (C[7]! - l20 * l10) / l11 : 0, l22 = Math.sqrt(Math.max(0, C[8]! - l20 * l20 - l21 * l21));
    const noise = l00 > 0 || l11 > 0 || l22 > 0, second = l11 > 0 || l21 !== 0 || l22 > 0;
    const dimensions = (l00 > 0 ? 1 : 0) + (second ? 1 : 0) + (l22 > 0 ? 1 : 0);
    // #656 (fast): the 3-point rule where every channel's σ is below DISPLAY_VIEW_CHAIN_LOW_SIGMA and no kink of the chain other
    // than the highlight blend's lies within reach (`kinkInReach`); else the 6-point rule, as before.
    if (noise && lowRule && C[0]! < lowVariance && C[4]! < lowVariance && C[8]! < lowVariance) {
      sd[0] = l00; sd[1] = Math.sqrt(l10 * l10 + l11 * l11); sd[2] = Math.sqrt(l20 * l20 + l21 * l21 + l22 * l22);
      // The mean first (a node of the odd rule): a kink in reach of its own slopes is in reach of the nodes' largest slopes.
      develop(cm[0]!, cm[1]!, cm[2]!);
      for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) Gy[r * 3 + s] = M[r * 3]! * Jb[s]! + M[r * 3 + 1]! * Jb[3 + s]! + M[r * 3 + 2]! * Jb[6 + s]!;
      slopes(true);
      if (!desaturated && !kinkInReach(zp, y)) {
        centreZ.set(zp); centreY.set(y);
        sum(lowRule, cm, l00, l10, l20, l11, l21, l22, second, hm, hv, A, true);
        if (!desaturatedNode && !kinkInReach(centreZ, centreY)) return lowRule.x.length ** dimensions;
      }
    }
    sum(noise ? chainRule : POINT_RULE, cm, l00, l10, l20, l11, l21, l22, second, hm, hv, A, false);
    return chainRule.x.length ** dimensions;
  }
  /**
   * The slopes of the developed values (Gy = M·Jb, formed by the caller) and of the tone output (Jt·Gy) at the last node, into the
   * largest seen (or reset).
   */
  function slopes(reset: boolean): void {
    for (let o = 0; o < 9; o++) {
      const r = o - (o % 3), s = o % 3, gy = Math.abs(Gy[o]!), gz = Math.abs(Jt[r]! * Gy[s]! + Jt[r + 1]! * Gy[3 + s]! + Jt[r + 2]! * Gy[6 + s]!);
      if (reset || gy > slopeY[o]!) slopeY[o] = gy;
      if (reset || gz > slopeZ[o]!) slopeZ[o] = gz;
    }
  }
  /**
   * Whether, within 8.5σ of the mean (a component's spread taken as Σ_j largest |slope_j|·σ_j, which bounds its σ since
   * |C_ij| ≤ σ_i·σ_j), a tone output component reaches 0 or 1 (the output clip and the desaturation's start), or, with a luminance
   * curve, the luminance reaches 0 (where the ratio may jump). zc and yc: the tone output and the developed values at the mean.
   */
  function kinkInReach(zc: Float64Array, yc: Float64Array): boolean {
    for (let o = 0; o < 3; o++) {
      const spread = CLIP_REACH_SIGMA * (slopeZ[o * 3]! * sd[0]! + slopeZ[o * 3 + 1]! * sd[1]! + slopeZ[o * 3 + 2]! * sd[2]!), v = zc[o]!;
      if (!(Math.abs(v) > spread) || !(Math.abs(v - 1) > spread)) return true;
    }
    if (ratio) {
      let l = 0, spread = 0;
      for (let o = 0; o < 3; o++) { l += w[o]! * yc[o]!; spread += Math.abs(w[o]!) * (slopeY[o * 3]! * sd[0]! + slopeY[o * 3 + 1]! * sd[1]! + slopeY[o * 3 + 2]! * sd[2]!); }
      if (!(Math.abs(l) > CLIP_REACH_SIGMA * spread)) return true;
    }
    return false;
  }
  /** The tensor rule over the chain into hm, hv and A; with `probe`, the nodes' largest slopes and whether one took the desaturation. */
  function sum(rule: { x: Float64Array; w: Float64Array }, cm: Float64Array, l00: number, l10: number, l20: number, l11: number, l21: number, l22: number,
    second: boolean, hm: Float64Array, hv: Float64Array, A: Float64Array, probe: boolean): void {
    const n = rule.x.length;
    let e0 = 0, e1 = 0, e2 = 0, q0 = 0, q1 = 0, q2 = 0, anyDesaturated = false;
    T.fill(0);
    // #951: each node's channels are summed left to right as before, (cm + l·x0) + l·x1 + l·x2, with the partial sums of the outer
    // nodes formed once per outer node: the same operations in the same order, so the same bits.
    for (let i = 0; i < n; i++) {
      const x0 = rule.x[i]!, wi = rule.w[i]!, c0 = cm[0]! + l00 * x0, a1 = cm[1]! + l10 * x0, a2 = cm[2]! + l20 * x0;
      for (let j = 0; j < (second ? n : 1); j++) {
        const x1 = second ? rule.x[j]! : 0, wj = second ? wi * rule.w[j]! : wi, c1 = a1 + l11 * x1, b2 = a2 + l21 * x1;
        for (let k = 0; k < (l22 > 0 ? n : 1); k++) {
          const x2 = l22 > 0 ? rule.x[k]! : 0, weight = l22 > 0 ? wj * rule.w[k]! : wj;
          develop(c0, c1, b2 + l22 * x2);
          e0 += weight * out[0]!; e1 += weight * out[1]!; e2 += weight * out[2]!;
          q0 += weight * out[0]! * out[0]!; q1 += weight * out[1]! * out[1]!; q2 += weight * out[2]! * out[2]!;
          // ∂out/∂c = Jo·M·Jb. #662: with `simple`, Jo = diag(inside): row o adds weight·(M·Jb)[o][s] where inside (the other
          // rows' terms are ±0, which leave a sum that starts at +0 unchanged); the probe still needs every slope.
          if (simple) {
            for (let o = 0; o < 3; o++) if (probe || Jo[o * 4]) for (let s = 0; s < 3; s++) {
              const ms = M[o * 3]! * Jb[s]! + M[o * 3 + 1]! * Jb[3 + s]! + M[o * 3 + 2]! * Jb[6 + s]!;
              // #951: Gy is read only by the probe's slopes.
              if (probe) Gy[o * 3 + s] = ms;
              if (Jo[o * 4]) T[o * 3 + s] = T[o * 3 + s]! + weight * ms;
            }
          } else for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) {
            const ms = M[r * 3]! * Jb[s]! + M[r * 3 + 1]! * Jb[3 + s]! + M[r * 3 + 2]! * Jb[6 + s]!;
            if (probe) Gy[r * 3 + s] = ms;
            for (let o = 0; o < 3; o++) T[o * 3 + s] = T[o * 3 + s]! + weight * Jo[o * 3 + r]! * ms;
          }
          if (probe) { slopes(false); if (desaturated) anyDesaturated = true; }
        }
      }
    }
    hm[0] = e0; hm[1] = e1; hm[2] = e2;
    hv[0] = Math.max(0, q0 - e0 * e0); hv[1] = Math.max(0, q1 - e1 * e1); hv[2] = Math.max(0, q2 - e2 * e2);
    A.set(T);
    desaturatedNode = anyDesaturated;
  }
  function reconstructInReach(cm: Float64Array, C: Float64Array): boolean {
    const threshold = neighbors ? NEIGHBOR_HIGHLIGHT_THRESHOLD : start;
    for (let k = 0; k < 3; k++) if (!(cm[k]! + CLIP_REACH_SIGMA * Math.sqrt(Math.max(0, C[k * 4]!)) < threshold)) return true;
    return false;
  }
  // #602: the region ratios of the bound view, found on demand (noise-free channels; see the module notes of the capture's method).
  let rho: Float64Array | null = null, view: NeighborView | null = null;
  const ratioOf = new Map<number, Float64Array>(), channelMemo = new Map<number, Float64Array>(), neighborRegions = { measured: 0, capped: 0 };
  const H = NEIGHBOR_HIGHLIGHT_THRESHOLD, limit = choice.fast ? DISPLAY_VIEW_NEIGHBOR_REGION_LIMIT.fast : DISPLAY_VIEW_NEIGHBOR_REGION_LIMIT.full, tile = Math.round(Math.sqrt(limit));
  function channelsAt(x: number, y: number): Float64Array {
    const key = y * 1048576 + x;
    let v = channelMemo.get(key);
    if (!v) { v = new Float64Array(3); view!.channels(x, y, v); channelMemo.set(key, v); }
    return v;
  }
  const inside = (x: number, y: number): boolean => x >= view!.x0 && y >= view!.y0 && x < view!.x0 + view!.width && y < view!.y0 + view!.height;
  const isClipped = (v: Float64Array): boolean => v[0]! >= H || v[1]! >= H || v[2]! >= H;
  // A pixel within the margin of a clipped one gives no ratios (the capture's widened regions).
  const unknownMemo = new Map<number, boolean>(), D = NEIGHBOR_HIGHLIGHT_MARGIN;
  function isUnknown(x: number, y: number): boolean {
    const key = y * 1048576 + x;
    let v = unknownMemo.get(key);
    if (v === undefined) {
      v = false;
      for (let qy = y - D; qy <= y + D && !v; qy++) for (let qx = x - D; qx <= x + D && !v; qx++) if (inside(qx, qy) && isClipped(channelsAt(qx, qy))) v = true;
      unknownMemo.set(key, v);
    }
    return v;
  }
  function ownRatio(v: Float64Array, out: Float64Array): void {
    const u0 = v[0]! * g[0]!, u1 = v[1]! * g[1]!, u2 = v[2]! * g[2]!, sum = u0 + u1 + u2;
    if (sum > 0) { out[0] = u0 / sum; out[1] = u1 / sum; out[2] = u2 / sum; } else out.fill(1 / 3);
  }
  function regionRatio(x: number, y: number): Float64Array {
    const key = y * 1048576 + x, known = ratioOf.get(key);
    if (known) return known;
    // The region (8-connected), breadth first. #605: a region above the cap is solved per tile of `tile` × `tile` pixels (the
    // tile area is the cap): its part in the pixel's tile, which does not depend on where the render reached the region.
    const search = (tiled: boolean): { members: number[]; index: Map<number, number>; capped: boolean } => {
      const members: number[] = [key], index = new Map<number, number>([[key, 0]]), tx = Math.floor(x / tile), ty = Math.floor(y / tile);
      let capped = false;
      for (let head = 0; head < members.length && !capped; head++) {
        const p = members[head]!, px = p % 1048576, py = (p - px) / 1048576;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const qx = px + dx, qy = py + dy, q = qy * 1048576 + qx;
          if (!inside(qx, qy) || index.has(q) || (tiled && (Math.floor(qx / tile) !== tx || Math.floor(qy / tile) !== ty)) || !isUnknown(qx, qy)) continue;
          if (members.length >= limit) { capped = true; break; }
          index.set(q, members.length); members.push(q);
        }
      }
      return { members, index, capped };
    };
    let found = search(false);
    neighborRegions.measured++;
    if (found.capped) { neighborRegions.capped++; found = search(true); }
    const { members, index } = found;
    // #605: the members in raster order, so the ratios do not depend on which pixel found the region (a region render, the GPU
    // host's band order and the whole view agree bit for bit).
    members.sort((a, b) => a - b);
    for (let i = 0; i < members.length; i++) index.set(members[i]!, i);
    // Fast: the ring's mean ratios (unclipped pixels within the ring width, each once).
    const R = NEIGHBOR_HIGHLIGHT_RING, seen = new Set<number>(), r = new Float64Array(3), mean = new Float64Array(3);
    let count = 0;
    for (const p of members) {
      const px = p % 1048576, py = (p - px) / 1048576;
      for (let qy = py - R; qy <= py + R; qy++) for (let qx = px - R; qx <= px + R; qx++) {
        const q = qy * 1048576 + qx;
        if (!inside(qx, qy) || seen.has(q) || index.has(q) || isUnknown(qx, qy)) continue;
        const v = channelsAt(qx, qy);
        seen.add(q); ownRatio(v, r); mean[0] = mean[0]! + r[0]!; mean[1] = mean[1]! + r[1]!; mean[2] = mean[2]! + r[2]!; count++;
      }
    }
    if (count > 0) { mean[0] = mean[0]! / count; mean[1] = mean[1]! / count; mean[2] = mean[2]! / count; } else mean.fill(1 / 3);
    const values = new Float64Array(3 * members.length);
    for (let i = 0; i < members.length; i++) values.set(mean, 3 * i);
    if (!choice.fast && count > 0) {
      // Full: successive over-relaxation of the discrete Laplace equation, Dirichlet values from the unclipped 4-neighbors.
      const { tolerance, maximumIterations } = NEIGHBOR_HIGHLIGHT_SOR, boundary = new Map<number, Float64Array>();
      let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
      for (const p of members) { const px = p % 1048576, py = (p - px) / 1048576; bx0 = Math.min(bx0, px); bx1 = Math.max(bx1, px); by0 = Math.min(by0, py); by1 = Math.max(by1, py); }
      const omega = neighborHighlightOmega(bx1 - bx0 + 1, by1 - by0 + 1);
      let change = Infinity;
      for (let sweep = 0; sweep < maximumIterations && change > tolerance; sweep++) {
        change = 0;
        for (let i = 0; i < members.length; i++) {
          const p = members[i]!, px = p % 1048576, py = (p - px) / 1048576;
          let a0 = 0, a1 = 0, a2 = 0, m = 0;
          for (let d = 0; d < 4; d++) {
            const qx = px + (d === 0 ? -1 : d === 1 ? 1 : 0), qy = py + (d === 2 ? -1 : d === 3 ? 1 : 0), q = qy * 1048576 + qx;
            if (!inside(qx, qy)) continue;
            const j = index.get(q);
            let src: Float64Array;
            if (j !== undefined) src = values.subarray(3 * j, 3 * j + 3);
            else {
              let bnd = boundary.get(q);
              if (!bnd) { bnd = new Float64Array(3); if (isUnknown(qx, qy)) bnd.set(mean); else ownRatio(channelsAt(qx, qy), bnd); boundary.set(q, bnd); }
              src = bnd;
            }
            a0 += src[0]!; a1 += src[1]!; a2 += src[2]!; m++;
          }
          if (m === 0) continue;
          for (let k = 0; k < 3; k++) {
            const old = values[3 * i + k]!, next = old + omega * ((k === 0 ? a0 : k === 1 ? a1 : a2) / m - old);
            values[3 * i + k] = next;
            if (Math.abs(next - old) > change) change = Math.abs(next - old);
          }
        }
      }
    }
    for (let i = 0; i < members.length; i++) ratioOf.set(members[i]!, values.subarray(3 * i, 3 * i + 3));
    return ratioOf.get(key)!;
  }
  const own = new Float64Array(3);
  function at(x: number, y: number): void {
    if (!view || !inside(x, y)) { rho = null; return; }
    if (isUnknown(x, y)) rho = regionRatio(x, y);
    else { ownRatio(channelsAt(x, y), own); rho = own; }
  }
  function ratioAt(x: number, y: number, out: Float64Array): void {
    at(x, y);
    if (rho) out.set(rho); else out[0] = -1;
  }
  let boundSignal: DisplayViewSetup["signal"] | null = null;
  function bindView(setup: DisplayViewSetup): void {
    // #605: a render of the same signal keeps the regions found (their ratios depend only on the signal and the frame): the
    // host's recomputation of flagged pixels renders many small regions of one view.
    if (view && setup.signal === boundSignal) return;
    boundSignal = setup.signal;
    // The noise-free mosaic (expected normalized site values clipped at white, read reflect-101 at the raster's edges) through the
    // bilinear kernels: the expected camera channels of each real pixel (the capture's own demosaic for AHD captures is approximated).
    const W = setup.nativeWidth, Hh = setup.nativeHeight, k = setup.readout.map((r) => r.perElectron), dark = setup.readout.map((r) => r.darkElectrons);
    const site = (x: number, y: number): number => {
      const sx = x < 0 ? -x : x >= W ? 2 * W - 2 - x : x, sy = y < 0 ? -y : y >= Hh ? 2 * Hh - 2 - y : y;
      const ch = (sy & 1) === 0 ? ((sx & 1) === 0 ? 0 : 1) : ((sx & 1) === 0 ? 1 : 2), v = k[ch]! * (setup.signal.site(sx, sy) + dark[ch]!);
      return v < 1 ? v : 1;
    };
    view = { x0: setup.margin, y0: setup.margin, width: setup.frameWidth, height: setup.frameHeight, channels(x: number, y: number, out: Float64Array): void {
      const taps = setup.demosaic[(y & 1) * 2 + (x & 1)]!;
      for (let c = 0; c < 3; c++) { let sum = 0; for (const t of taps[c]!) sum += t.weight * site(x + t.dx, y + t.dy); out[c] = sum; }
    } };
    ratioOf.clear(); channelMemo.clear(); unknownMemo.clear(); neighborRegions.measured = 0; neighborRegions.capped = 0;
  }
  const m1 = new Float64Array(3), m2 = new Float64Array(3), sw = new Float64Array(3), beta = new Float64Array(3), cv = new Float64Array(3);
  /**
   * The clipped-normal terms of Z ~ N(m, v) on [0, 1]: P(0 < Z < 1), E[Z·1(0 < Z < 1)], E[Z²·1(0 < Z < 1)] and P(Z ≥ 1), into
   * rr-like slots (q). Closed form, as `unitClip` without its skewness term.
   */
  const q = new Float64Array(4);
  function clipped(m: number, v: number): void {
    if (!(v > 0)) { const inside = m > 0 && m < 1; q[0] = inside ? 1 : 0; q[1] = inside ? m : 0; q[2] = inside ? m * m : 0; q[3] = m >= 1 ? 1 : 0; return; }
    const s = Math.sqrt(v), a = -m / s, bb = (1 - m) / s;
    const Pa = a < -CLIP_REACH_SIGMA ? 0 : a > CLIP_REACH_SIGMA ? 1 : bigPhi(a), Pb = bb > CLIP_REACH_SIGMA ? 1 : bb < -CLIP_REACH_SIGMA ? 0 : bigPhi(bb);
    const da = a < -CLIP_REACH_SIGMA || a > CLIP_REACH_SIGMA ? 0 : phi(a), db = bb > CLIP_REACH_SIGMA || bb < -CLIP_REACH_SIGMA ? 0 : phi(bb);
    const inside = Pb - Pa;
    q[0] = inside; q[1] = m * inside + s * (da - db); q[2] = (m * m + v) * inside + 2 * m * s * (da - db) + v * (a * da - bb * db); q[3] = 1 - Pb;
  }
  function tone(mu: Float64Array, S: Float64Array, hm: Float64Array, hv: Float64Array, J: Float64Array): boolean {
    const muL = w0 * mu[0]! + w1 * mu[1]! + w2 * mu[2]!;
    for (let k = 0; k < 3; k++) sw[k] = S[k * 3]! * w0 + S[k * 3 + 1]! * w1 + S[k * 3 + 2]! * w2;
    const vL = w0 * sw[0]! + w1 * sw[1]! + w2 * sw[2]!, sL = vL > 0 ? Math.sqrt(vL) : 0;
    for (let k = 0; k < 3; k++) { beta[k] = sL > 0 ? sw[k]! / vL : 0; cv[k] = Math.max(0, S[k * 4]! - (sL > 0 ? beta[k]! * sw[k]! : 0)); }
    m1.fill(0); m2.fill(0); J.fill(0);
    let reachesTop = false;
    const node = (l: number, weight: number): void => {
      let r = 1, rp = 0;
      if (l > 0) { ratio!(l, rr); r = rr[0]!; rp = rr[1]!; }
      for (let k = 0; k < 3; k++) {
        const m = mu[k]! + beta[k]! * (l - muL);
        clipped(r * m, r * r * cv[k]!);
        m1[k] = m1[k]! + weight * (q[1]! + q[3]!);
        m2[k] = m2[k]! + weight * (q[2]! + q[3]!);
        if (q[3]! > 0) reachesTop = true;
        // E[∂out_k/∂y_j | L] = δ_kj·r·P_in + r′·w_j·E[y_k·1_in] (E[y_k·1_in] = E[Z·1_in]/r).
        for (let j = 0; j < 3; j++) J[k * 3 + j] = J[k * 3 + j]! + weight * ((k === j ? r * q[0]! : 0) + (rp === 0 ? 0 : rp * w[j]! * q[1]! / r));
      }
    };
    if (!(sL > 0)) node(muL, 1);
    else {
      const lo = muL - CLIP_REACH_SIGMA * sL, hi = muL + CLIP_REACH_SIGMA * sL;
      if (choice.fast && (muL > 2 * CLIP_REACH_SIGMA * sL || hi < 0)) for (let i = 0; i < hermite8.x.length; i++) node(muL + sL * hermite8.x[i]!, hermite8.w[i]!);
      else {
        // Composite 16-point Gauss–Legendre in 4 panels over [lo, hi], split at L = 0 where the curves leave the pixel unchanged; in
        // standardized units z = (L − μ_L)/σ_L, so a node's density is formed without the cancellation L − μ_L.
        const pieces = lo < 0 && hi > 0 ? [-CLIP_REACH_SIGMA, -muL / sL, CLIP_REACH_SIGMA] : [-CLIP_REACH_SIGMA, CLIP_REACH_SIGMA];
        for (let piece = 0; piece + 1 < pieces.length; piece++) {
          const a = pieces[piece]!, width = (pieces[piece + 1]! - a) / 4, half = width / 2;
          for (let p = 0; p < 4; p++) {
            const centre = a + (p + 0.5) * width;
            for (let k = 0; k < 16; k++) { const z = centre + half * GL.x[k]!; node(muL + sL * z, half * GL.w[k]! * phi(z)); }
          }
        }
      }
    }
    // Where the luminance's range holds L = 0 and the ratio jumps there (r(0+) ≠ 1), the rendered value jumps across the plane
    // wᵀy = 0, and the expected slopes gain p_L(0)·E[out(0+) − out(0−) | L = 0]·w_j (the jump's term of Stein's lemma).
    if (sL > 0 && ratioZero !== 1 && Math.abs(muL) < CLIP_REACH_SIGMA * sL) {
      const density = phi(muL / sL) / sL;
      for (let k = 0; k < 3; k++) {
        const m = mu[k]! - beta[k]! * muL, v = cv[k]!;
        clipped(m, v);
        const below = q[1]! + q[3]!;
        let above: number;
        if (ratioZero === Infinity) above = v > 0 ? bigPhi(m / Math.sqrt(v)) : m > 0 ? 1 : 0;
        else { clipped(ratioZero * m, ratioZero * ratioZero * v); above = q[1]! + q[3]!; }
        for (let j = 0; j < 3; j++) J[k * 3 + j] = J[k * 3 + j]! + density * (above - below) * w[j]!;
      }
    }
    for (let k = 0; k < 3; k++) { hm[k] = m1[k]!; hv[k] = Math.max(0, m2[k]! - m1[k]! * m1[k]!); }
    return !(desaturate && reachesTop);
  }
  return { luminanceTone, reconstruct, neighbors, ...(neighbors ? { bindView, at, ratioAt } : {}), neighborRegions, desaturate, choice, chainPoints: chainRule.x.length, chainRule, chainLowRule: lowRule, chainLowSigma: DISPLAY_VIEW_CHAIN_LOW_SIGMA, luminanceRule: hermite8, ratioAtZero: ratioZero, pixel, chain, reconstructInReach, tone };
}
