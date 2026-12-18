// SPDX-License-Identifier: Apache-2.0

/**
 * #568: the fast method of `simulateCapture`'s `lens.catalogue` (requested with `fast: true` or `lens.catalogue.fast`): each
 * native site's expected photo electrons from tables instead of the environment PSF quadrature's per-tap scene queries.
 * Loaded on demand with the catalogue (`generic-lens-capture.ts`), so a capture without a catalogue lens never loads it.
 *
 * What the exact method computes. The environment PSF quadrature forms, for site q of CFA channel c,
 *   μ_c(q) = Σ_λ A_c(λ) Σ_k K_{q,λ}(k)·F(s_k)·L(D(s_k), λ),   s_k = q + (c_x − k_x, k_y − c_y)·p,
 * with K_{q,λ} the catalogue PSF resolved at the site's own field point (`resolveLensSampledPsfKernel`: the profile's 5 × 5 field
 * nodes × 5 wavelength nodes interpolated with centroid alignment; row index k_y increases with image +Y, `sensorPsfSourcePoint`),
 * F = T·A the field factor at the tap point (vignetting throughput × distortion area factor), D the scene ray (inverse radial
 * distortion, then the rectilinear or equisolid projection at the thin-lens image distance) and A_c(λ) the electrons per unit
 * spectral radiance on the axis (the tabulated path's channel response). Every tap of a site-centre query is a lattice point.
 *
 * The approximation (the only one). Resolving K_{q,λ} at every site and spectral node is what makes the exact method slow, so the
 * fast method resolves it exactly on a field grid and blends it bilinearly between the four grid points around each site:
 *   K̃_{q,λ} = Σ_g b_g(q)·K_{g,λ}.
 * The grid subdivides each interval between the profile's field nodes into at least GRID_MINIMUM_SUBDIVISIONS cells, and into
 * more where the node kernels' intensity centroids move by more than GRID_CENTROID_STEP_SITES sites across the interval (lateral
 * colour moves the PSF across the frame; a blend of two shifted kernels is not the shifted kernel). Since the blend is linear,
 * the channel response folds into the grid kernels once per grid point and node, and each tap's signal is integrated from its
 * material's spectrum when the site is read (2.21.0; no material is folded into a kernel):
 *   μ̃_c(q) = Σ_k F(s_k)·Σ_λ L_{m(s_k)}(λ)·Σ_g b_g(q)·C_{g,c}(k, λ),   C_{g,c}(k, λ) = A_c(λ)·K_{g,λ}(k),
 * the blend taken along y once per grid column and native row, so a site costs (2R + 1)² taps of N nodes each instead of
 * (2R + 1)² scene queries per spectral node. Its error against the exact method is
 * bounded by ‖K̃ − K‖₁ times the brightest tap's signal; tests measure both (test/simulate-capture-lens-catalogue-fast.test.ts).
 *
 * The pixel aperture (#629). With `sensor.pixelAperture` "box" the exact method queries each site at N × N aperture nodes o (weights 1/N²),
 * each with the PSF resolved at q + o and its taps at q + o + (c_x − k_x, k_y − c_y)·p. For a fixed tap k those tap points are the box nodes
 * around one lattice point, so with one kernel per site the box folds into the scene before the taps:
 *   μ̃_c(q) = Σ_k Σ_λ B(q + c − k, λ)·Σ_g b_g(q)·C_{g,c}(k, λ),   B(P, λ) = Σ_o w_o·F(P + o)·L_{m(P + o)}(λ),
 * B the box-integrated spectral radiance of lattice point P (its N² nodes' materials and field factors; one material and the summed factor
 * where every node reads the same material, else the mixed spectrum, kept per window). A site then costs the point method's taps; the
 * further approximation is the one kernel per site instead of one per aperture node (the PSF's change across half a site). Also checked
 * at run time against the exact chain.
 *
 * The anti-aliasing filter (#825). `sensor.antiAliasing` adds its spots to the query offsets: the capture passes each aperture node o
 * and spot s as one offset o − s/p with weight w_s/N², so the filter folds into B the same way (four-spot: N² × 4 offsets) and a site
 * still costs the point method's taps. The further approximation is the same: one kernel per site for all its offsets, here across the
 * spots' separation (half a site each way for the default four-spot filter). #907: on an exact request (`spots`) each spot takes its own
 * grid kernel, blended at the spot's point, and folds only its own aperture nodes: a site costs the point method's taps once per spot,
 * and the one-kernel approximation is left across the box's nodes alone (measured: 1.05e-3 to 1.54e-3 of the peak with one kernel for
 * every spot, 9.9e-6 to 4.2e-5 with one per spot; docs/LENS_CATALOGUE.md). With `exactKernels` and offsets, each offset takes its own
 * kernels and tap points, the exact method's sum, which is the reference the tests compare with.
 *
 * The scene points. The mapping is the environment's (`undistortedImagePoint`, `lensProjectionDirectionValue`, the planar
 * provider's plane point), with the radial inverse solved by Newton's method instead of bisection: both converge to the same
 * root to rounding. Outside a circular fisheye's image circle (`outsideImageCircle: "backward-ray"`) and beyond the horizon the
 * scene radiance is zero, as in the capture.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { insideRadialImageCircle, lensProjectionDirectionValue } from "../camera/lens-projection.js";
import { resolveProjectionDistanceMm } from "../motion/camera-rotation.js";
import { prepareIlluminationVignettingThroughput, type IlluminationVignettingProfile } from "../optics/illumination-vignetting.js";
import { kernelCentroid, resolveLensSampledPsfKernel, type ResolveLensSampledPsfInput } from "../optics/lens-psf-profile.js";
import type { DisplayViewScene } from "./expected-signal.js";
import type { KernelKit } from "../kernels/kernel-kit.js";

/**
 * Fewest grid cells between neighboring profile field nodes for a fisheye on a fast request (10 since #589: with 4, 0.4 % of quick frames
 * failed the run-time check; #839); an exact request takes {@link CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS}.
 */
export const CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS = 10;
/**
 * #855: the fewest cells on an exact request, with a centroid step of at most 0.5 / 20 site per cell. With 10 cells and 0.05 site the
 * grid was over 1e-3 of the frame's peak at some sites (1.10e-3 at 768 × 512, PV 50 1.8 at lateralColorFraction 0.001, f/4; 1.41e-3 in
 * a 6000 × 4000 block at the lens's own values); docs/LENS_CATALOGUE.md, "Accuracy against the exact method".
 */
export const CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS = 20;
/**
 * #603 (2.22.0): the fewest cells on a fast request (on screen: 2.20.0's grid, its run-time fallbacks to the exact method included);
 * the exact requests' grid, {@link CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS}, on an exact one (the exports and the calculator).
 */
export const CATALOGUE_FAST_GRID_SPEED_SUBDIVISIONS = 4;
/**
 * #603, #839: the fewest grid cells: on a fast request {@link CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS} for a fisheye (a lens with the
 * fisheye projection) and {@link CATALOGUE_FAST_GRID_SPEED_SUBDIVISIONS} for every other lens; on an exact one
 * {@link CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS} (#855). The rule reads the lens's projection, not its id, so a copied record gets the
 * grid of the lens it copies. With 4 cells PV 15 2.8 Fisheye Pro's fast frames fell back to the exact method in 32 of 360 frames at
 * f/2.8 (96 and 192 pixels wide; December 12, 2026).
 */
export function catalogueFastGridSubdivisions(fisheye: boolean, fast: boolean): number {
  return !fast ? CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS : fisheye ? CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS : CATALOGUE_FAST_GRID_SPEED_SUBDIVISIONS;
}
/**
 * Largest move of a node kernel's intensity centroid across one grid cell, in sites (sets finer grids where lateral color moves the PSF), on
 * grids of up to 10 cells; #855: a grid of N cells takes min(this, 0.5 / N), 0.025 site on an exact request.
 */
export const CATALOGUE_FAST_GRID_CENTROID_STEP_SITES = 0.05;
/**
 * Largest relative difference between the fast and the exact expected electrons that the run-time verification (the sites of the
 * frame's top-left 2 × 2 block and of the block at its centre, #733, through the exact chain, `renderTabulatedNativeRaw`) accepts; above it the capture runs the exact method.
 */
export const CATALOGUE_FAST_VERIFICATION_TOLERANCE = 0.005;
/** #855: the centroid step of a grid of at least `cells` cells. */
const centroidStep = (cells: number): number => Math.min(CATALOGUE_FAST_GRID_CENTROID_STEP_SITES, 0.5 / cells);
/** Largest cache window, in lattice points; a larger window is evaluated without caching. */
const WINDOW_LIMIT = 1 << 22;
const NEWTON_ITERATIONS = 60;

export interface CatalogueLensSignalInput {
  nativeWidth: number;
  nativeHeight: number;
  /** Site pitch, µm. */
  pitch: number;
  /** The catalogue PSF's optical state (profile, focal length, focus, f-number, defocus), as the site inputs' `psf.configuration.psf`. */
  psf: Omit<ResolveLensSampledPsfInput, "fieldPointMm" | "wavelengthNm">;
  /** Spectral nodes and, per CFA channel (red, green, blue), the expected electrons per unit spectral radiance at each node. */
  wavelengthsNm: readonly number[];
  electronsPerRadiance: readonly [Float64Array, Float64Array, Float64Array];
  /** The scene's chart materials (the tabulated path's material tables). */
  scene: Extract<DisplayViewScene, { kind: "materials" }>;
  /** CFA channel index (0 red, 1 green, 2 blue) of native site (x, y). */
  channelAt(x: number, y: number): number;
  /** The radial distortion profile (r_d = r·(1 + k1ρ² + k2ρ⁴ + k3ρ⁶), ρ = r / normalizationRadiusMm); absent without distortion. */
  distortion?: { normalizationRadiusMm: number; coefficients: { k1: number; k2: number; k3: number } };
  vignetting?: IlluminationVignettingProfile;
  projection: "rectilinear" | "fisheye-equisolid-angle";
  /** True for a catalogue fisheye: a sensor point outside the image circle looks straight back and sees no scene. */
  outsideImageCircleSeesNothing: boolean;
  focalLengthMm: number;
  focusDistanceM: number;
  /** The planar provider's plane distance and frame-unit scale. */
  distanceM: number;
  metresPerFrameUnit: number;
  /** #603: the fewest grid cells between neighbouring field nodes (default {@link CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS}). */
  gridSubdivisions?: number;
  /**
   * #629: the query points' offsets from the site centre, in sites (+x right, +y down), with their weights (summing to 1): the box pixel
   * aperture's N × N nodes. Default: the site centre alone.
   */
  queryOffsets?: readonly { x: number; y: number; weight: number }[];
  /**
   * Resolve every site's kernels exactly instead of blending the grid: the exact method's sum, in another order (within 1e-9 of the
   * chain; #825: with query offsets, each offset's own kernels and tap points). #632: `lens.catalogue.flare` on an exact request renders this way; otherwise a test hook.
   */
  exactKernels?: boolean;
  /**
   * #632: the veiling glare (see {@link CatalogueLensSignal.veiled}): its fraction g and the lattice step of the frame mean. #730
   * facade-13: `key`, when given, names everything the frame mean depends on (the capture passes its request without the region,
   * which fixes the raster, the step, the spectral nodes, the lens, the framing and the scene); the last mean is kept under it, so the
   * next region or part of the same request reads no lattice point for it.
   */
  veil?: { fraction: number; step: number; key?: string | undefined };
  /**
   * #855: on an exact request, the exact-grid chunk's `catalogueExactGrid` (src/facade/catalogue-lens-grid-exact.ts, loaded with
   * `loadCatalogueExactGrid`): it adds the kink lines to the regular axes and reports the edge check's figure. Absent on a fast request.
   */
  exactGrid?: CatalogueExactGrid;
  /**
   * #907: the query offsets are the box's nodes times the filter's `count` spots, offset k belonging to spot k mod `count` (as the
   * capture lists them). With the grid (not `exactKernels`), `combine` (the exact-grid chunk's `catalogueSpotSignals`) gives each spot
   * its own grid kernel, blended at its offsets' weighted mean, instead of one kernel per site for every spot. Not with `veil`.
   */
  spots?: { count: number; combine: CatalogueSpotSignals } | undefined;
  /**
   * #897: the kernel kit, when the request may use it and it loaded: the grid's sites inside the cache window take its `site`
   * kernel, the same sums in the same order (the same bits); every other site, and `exactKernels`, the loop below.
   */
  kernels?: KernelKit | undefined;
  /** #907: internal, a spot's signal: the field point of its grid kernel, in sites from the site centre (+x right, +y down). */
  kernelShift?: { x: number; y: number };
  /** #907: internal, the grid the spots' signals share: its axes (with the exact grid's report) and its resolved kernels. */
  sharedGrid?: { axes?: { x: number[]; y: number[]; exact?: CatalogueExactGridReport }; tables: (Float64Array | undefined)[]; resolved: number };
}

/** #907: the spots' signals (catalogue-lens-grid-exact.ts), made with the signal's own constructor. */
export type CatalogueSpotSignals = (input: CatalogueLensSignalInput, create: (input: CatalogueLensSignalInput) => CatalogueLensSignal) => CatalogueLensSignal;

/** #855: loads the exact-grid chunk (src/facade/catalogue-lens-grid-exact.ts), which only an exact request with the field grid needs. */
export const loadCatalogueExactGrid = (): Promise<typeof import("./catalogue-lens-grid-exact.js")> => import("./catalogue-lens-grid-exact.js");
/** #855: the exact-grid chunk's report: kink lines added, the edge check's figure and tolerance, and whether the figure is over it (the request then takes the exact chain). */
export interface CatalogueExactGridReport { value: { kinkLines: number; edgeDifference: number; tolerance: number }; over: boolean; text: string }
/** #855: the regular axes and the signal's kernel resolver (channel-weighted tables of a field point) in; the exact requests' axes and report out. */
export type CatalogueExactGrid = (regular: { x: number[]; y: number[] }, input: CatalogueLensSignalInput, fold: (fieldXmm: number, fieldYmm: number) => Float64Array) =>
  { x: number[]; y: number[]; exact: CatalogueExactGridReport };

export interface CatalogueLensSignal {
  /** Starts a cache window of native sites [x0, x1) × [y0, y1) (see `DisplayViewExpectedSignal.window`). */
  window(x0: number, y0: number, x1: number, y1: number): void;
  /** Expected photo electrons of native site (x, y) for its own CFA channel. */
  site(x: number, y: number): number;
  /** Scene material lookups so far. */
  readonly lookups: number;
  /** Grid points per axis (columns, rows) and how many were resolved so far; #855: with `exactGrid`, its report. */
  readonly grid: { columns: number; rows: number; resolved: number; exact?: CatalogueExactGridReport | undefined };
  /**
   * #632, with `veil`: a site's electrons μ with the veiling glare, (1 − g)·μ + g·Σ_λ A_c(λ)·Ē(λ), Ē(λ) the mean over the frame's site
   * lattice (every step-th site per axis) of the field factor times the material radiance, integrated with the site's own channel response.
   */
  veiled?(electrons: number, x: number, y: number): number;
  /** #632: the frame mean Ē per spectral node and the lattice points it averaged (with `veil`). */
  readonly veilMean?: { radiance: Float64Array; samples: number };
}

/**
 * The grid axes: each interval between neighboring profile field nodes split into max(minimum, ⌈Δc / min(GRID_CENTROID_STEP_SITES,
 * 0.5 / minimum)⌉) equal cells, Δc the largest centroid move between the interval's two nodes over the other axis's nodes and the
 * wavelength nodes.
 */
export function catalogueFastGridAxes(psf: CatalogueLensSignalInput["psf"], minimum = CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS): { x: number[]; y: number[] } {
  const profile = psf.profile, axes = profile.axes, fx = axes.fieldXmm, fy = axes.fieldYmm, wl = axes.wavelengthNm;
  const centroids = new Map<string, { x: number; y: number }>();
  for (const node of profile.nodes) {
    const c = node.coordinate;
    centroids.set(c.fieldXmm + ":" + c.fieldYmm + ":" + c.wavelengthNm, kernelCentroid(node.kernel));
  }
  const at = (x: number, y: number, nm: number): { x: number; y: number } => {
    const c = centroids.get(x + ":" + y + ":" + nm);
    if (!c) throw new InvalidConfigurationError("lens.catalogue fast: the PSF profile lacks a field node.");
    return c;
  };
  const axis = (own: readonly number[], other: readonly number[], along: boolean): number[] => {
    const out: number[] = [];
    for (let i = 0; i + 1 < own.length; i++) {
      let move = 0;
      for (const o of other) for (const nm of wl) {
        const a = along ? at(own[i]!, o, nm) : at(o, own[i]!, nm), b = along ? at(own[i + 1]!, o, nm) : at(o, own[i + 1]!, nm);
        move = Math.max(move, Math.hypot(a.x - b.x, a.y - b.y));
      }
      const cells = Math.max(minimum, Math.ceil(move / centroidStep(minimum) - 1e-9));
      for (let k = 0; k < cells; k++) out.push(own[i]! + (own[i + 1]! - own[i]!) * k / cells);
    }
    out.push(own[own.length - 1]!);
    return out;
  };
  return { x: axis(fx, fy, true), y: axis(fy, fx, false) };
}

/** The cell [i, i + 1] of an ascending axis holding v (clamped to the ends) and v's weight toward i + 1. */
function cellOf(axis: readonly number[], v: number): { i: number; f: number } {
  let lo = 0, hi = axis.length - 2;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (axis[mid]! <= v) lo = mid; else hi = mid - 1; }
  const f = (v - axis[lo]!) / (axis[lo + 1]! - axis[lo]!);
  return { i: lo, f: Math.min(1, Math.max(0, f)) };
}

/**
 * Internal test hook (never set by the engine): `exactKernels` makes the facade's signals resolve every site's kernels exactly;
 * `onInput` receives each input the facade builds, so a test can compare the grid blend with the exact sum site by site.
 */
export interface CatalogueLensSignalTestHook { exactKernels?: boolean; onInput?(input: CatalogueLensSignalInput): void }
let testHook: CatalogueLensSignalTestHook | undefined;
/** facade-13: the last keyed frame mean of the veil (one spectrum per node; no channel value). */
let lastVeil: { key: string; mean: { radiance: Float64Array; samples: number } } | undefined;
export function setCatalogueLensSignalTestHook(hook: CatalogueLensSignalTestHook | undefined): void { testHook = hook; }

/** The fast method's expected signal (see the module comment). */
export function createCatalogueLensSignal(given: CatalogueLensSignalInput): CatalogueLensSignal {
  testHook?.onInput?.(given);
  const input = testHook?.exactKernels ? { ...given, exactKernels: true } : given;
  if (input.spots && !input.exactKernels) return input.spots.combine(input, createCatalogueLensSignal);
  const { nativeWidth: W, nativeHeight: H, psf, wavelengthsNm, electronsPerRadiance: A, scene, channelAt } = input;
  const mmPerSite = input.pitch / 1000, nodes = wavelengthsNm.length;
  const first = psf.profile.nodes[0];
  if (!first) throw new InvalidConfigurationError("lens.catalogue fast: the PSF profile has no nodes.");
  const kw = first.kernel.widthSamples, kh = first.kernel.heightSamples, cx = first.kernel.centerSampleX, cy = first.kernel.centerSampleY, taps = kw * kh;
  for (const node of psf.profile.nodes) if (node.kernel.widthSamples !== kw || node.kernel.heightSamples !== kh || node.kernel.centerSampleX !== cx || node.kernel.centerSampleY !== cy)
    throw new InvalidConfigurationError("lens.catalogue fast: the PSF profile's kernels differ in size.");
  // Lattice reach of the taps around a site: x from −cx … kw − 1 − cx (as c_x − k_x), y from −cy … kh − 1 − cy.
  const reachLeft = kw - 1 - cx, reachRight = cx, reachUp = cy, reachDown = kh - 1 - cy;
  // Each material's spectral radiance at the nodes (a neutral one: its reflectance times the white radiance). Only the spectra are
  // kept: a site's signal is integrated from its taps' material spectra when it is read, so no material is folded into a kernel.
  const M = scene.materials.length;
  const spectra = scene.materials.map((m) => ("neutral" in m ? Float64Array.from(scene.whiteRadiance, (w) => m.neutral * w) : Float64Array.from(m.radiance)));
  const tableSize = 3 * taps * nodes;
  // A_c(λ_n)·K_n(k) for the kernels of one field point, at ((c·taps + k)·nodes + n): the channel response per node, no material.
  const foldKernels = (fieldXmm: number, fieldYmm: number): Float64Array => {
    const table = new Float64Array(tableSize);
    for (let n = 0; n < nodes; n++) {
      const kernel = resolveLensSampledPsfKernel({ ...psf, wavelengthNm: wavelengthsNm[n]!, fieldPointMm: { x: fieldXmm, y: fieldYmm } }).normalizedIntensity;
      if (kernel.length !== taps) throw new InvalidConfigurationError("lens.catalogue fast: a resolved kernel differs in size.");
      for (let c = 0; c < 3; c++) {
        const a = A[c]![n]!;
        for (let k = 0; k < taps; k++) table[(c * taps + k) * nodes + n] = a * kernel[k]!;
      }
    }
    return table;
  };
  // The field grid, resolved lazily (a region render resolves only the grid points around it).
  // #855: an exact request's grid adds the kink lines and reports the edge check (the exact-grid chunk).
  // #907: a spot's signal shares the axes and kernels of its siblings' grid.
  const grid = input.sharedGrid ?? { tables: [], resolved: 0 };
  const axes = grid.axes ??= input.exactGrid?.(catalogueFastGridAxes(psf, input.gridSubdivisions), input, foldKernels) ?? catalogueFastGridAxes(psf, input.gridSubdivisions),
    gx = axes.x, gy = axes.y, GX = gx.length, tables = grid.tables;
  const tableAt = (i: number, j: number): Float64Array => {
    const k = j * GX + i;
    let t = tables[k];
    if (!t) { t = foldKernels(gx[i]!, gy[j]!); tables[k] = t; grid.resolved++; }
    return t;
  };
  // Each native column's and row's grid cell and blend weight (field +Y up: row y sits at −(y + ½ − H/2)·p); #907: at a spot's point.
  const cellX = new Int32Array(W), weightX = new Float64Array(W), cellY = new Int32Array(H), weightY = new Float64Array(H), shift = input.kernelShift ?? { x: 0, y: 0 };
  for (let x = 0; x < W; x++) { const c = cellOf(gx, (x + 0.5 + shift.x - W / 2) * mmPerSite); cellX[x] = c.i; weightX[x] = c.f; }
  for (let y = 0; y < H; y++) { const c = cellOf(gy, -(y + 0.5 + shift.y - H / 2) * mmPerSite); cellY[y] = c.i; weightY[y] = c.f; }

  // The scene point and field factor of a native sensor point (mm, +Y down); factor 0 where the scene radiance is zero.
  const pd = resolveProjectionDistanceMm(input.focalLengthMm, input.focusDistanceM).projectionDistanceMm;
  const planeScale = input.distanceM / input.metresPerFrameUnit;
  const throughputAt = input.vignetting ? prepareIlluminationVignettingThroughput(input.vignetting) : undefined;
  const distortion = input.distortion, rectilinear = input.projection === "rectilinear";
  let mu = 0, mv = 0, mf = 0;
  const map = (xMm: number, yMm: number): void => {
    const imageX = xMm, imageY = -yMm;
    let idealX = imageX, idealY = imageY, area = 1;
    if (distortion) {
      const { k1, k2, k3 } = distortion.coefficients, norm = distortion.normalizationRadiusMm, rd = Math.hypot(imageX, imageY) / norm;
      let rho = rd;
      if (rd > 0) {
        // Newton's method on ρ·s(ρ) = ρ_d (monotonic over the profile's validated range), from ρ = ρ_d.
        let converged = false;
        for (let it = 0; it < NEWTON_ITERATIONS; it++) {
          const r2 = rho * rho, value = rho * (1 + k1 * r2 + k2 * r2 * r2 + k3 * r2 * r2 * r2) - rd, slope = 1 + 3 * k1 * r2 + 5 * k2 * r2 * r2 + 7 * k3 * r2 * r2 * r2;
          if (!(slope > 0)) break;
          const step = value / slope;
          rho -= step;
          if (Math.abs(step) <= 4 * Number.EPSILON * rho) { converged = true; break; }
        }
        if (!converged || !(rho > 0)) throw new InvalidConfigurationError("lens.catalogue fast: the inverse distortion did not converge.");
      }
      const r2 = rho * rho, s = 1 + k1 * r2 + k2 * r2 * r2 + k3 * r2 * r2 * r2, derivative = 1 + 3 * k1 * r2 + 5 * k2 * r2 * r2 + 7 * k3 * r2 * r2 * r2;
      if (rd > 0) { idealX = imageX / s; idealY = imageY / s; }
      area = 1 / (s * derivative);
      if (!(area > 0) || !Number.isFinite(area)) throw new InvalidConfigurationError("lens.catalogue fast: the distortion area factor must stay finite and positive.");
    }
    const factor = (throughputAt ? throughputAt({ x: imageX, y: imageY }) : 1) * area;
    if (rectilinear) { mu = idealX / pd * planeScale; mv = idealY / pd * planeScale; mf = factor; return; }
    if (input.outsideImageCircleSeesNothing && !insideRadialImageCircle(input.projection, pd, Math.hypot(idealX, idealY))) { mf = 0; return; }
    const d = lensProjectionDirectionValue(input.projection, pd, idealX, idealY);
    if (!(d.z > 0)) { mf = 0; return; }
    mu = d.x * (input.distanceM / d.z) / input.metresPerFrameUnit; mv = d.y * (input.distanceM / d.z) / input.metresPerFrameUnit; mf = factor;
  };
  let lookups = 0;
  let lm = 0, lf = 0;
  const materialOf = (): number => {
    const m = scene.materialAt(mu, mv);
    if (!(m >= 0 && m < M) || !Number.isInteger(m)) throw new InvalidConfigurationError("Unknown chart material.");
    lookups++;
    return m;
  };
  // #629: the aperture nodes. With query offsets, a lattice point's value is its box-integrated spectrum B: one material and the summed
  // field factor where all nodes read the same material, else a mixed spectrum (index M and up: `mixed`, kept for the window; the last one
  // read outside the window in `scratch`). #825: also for one offset (a one-spot filter), which is not the site center.
  const offsets = input.queryOffsets ?? [{ x: 0, y: 0, weight: 1 }], box = input.queryOffsets !== undefined;
  const all: Float64Array[] = [...spectra], scratch = new Float64Array(nodes), nodeMaterial = new Int32Array(offsets.length), nodeFactor = new Float64Array(offsets.length);
  let windowFilling = false;
  /** The material and field factor of lattice point (p, q) (sites from the top-left site, the lattice formula). */
  const lattice = (p: number, q: number): void => {
    if (!box) {
      map((p + 0.5 - W / 2) * mmPerSite, (q + 0.5 - H / 2) * mmPerSite);
      lf = mf;
      if (mf === 0) { lm = 0; return; }
      lm = materialOf();
      return;
    }
    let first = -1, same = true, factor = 0;
    for (let o = 0; o < offsets.length; o++) {
      const node = offsets[o]!;
      map((p + 0.5 + node.x - W / 2) * mmPerSite, (q + 0.5 + node.y - H / 2) * mmPerSite);
      const f = mf === 0 ? 0 : node.weight * mf, m = f === 0 ? -1 : materialOf();
      nodeMaterial[o] = m; nodeFactor[o] = f; factor += f;
      if (m >= 0) { if (first < 0) first = m; else if (m !== first) same = false; }
    }
    if (first < 0) { lm = 0; lf = 0; return; }
    if (same) { lm = first; lf = factor; return; }
    const spectrum = windowFilling ? new Float64Array(nodes) : scratch.fill(0);
    for (let o = 0; o < offsets.length; o++) {
      const m = nodeMaterial[o]!;
      if (m < 0) continue;
      const L = spectra[m]!, f = nodeFactor[o]!;
      for (let n = 0; n < nodes; n++) spectrum[n] = spectrum[n]! + f * L[n]!;
    }
    if (windowFilling) { all.push(spectrum); lm = all.length - 1; } else { all[M] = spectrum; lm = M; }
    lf = 1;
  };
  // The window's lattice: points [wx0, wx0 + ww) × [wy0, wy0 + wh). #897: the kernel's copy of it (`kernelWindow`) and the row pair it holds.
  let wx0 = 0, wy0 = 0, ww = 0, wh = 0, winMaterial = new Int32Array(0), winFactor = new Float64Array(0), kernelWindow = false, kernelPair = -1;
  const kernel = input.exactKernels ? undefined : input.kernels?.catalogue(nodes, tableSize);
  const window = (x0: number, y0: number, x1: number, y1: number): void => {
    const w = x1 - x0 + reachLeft + reachRight, h = y1 - y0 + reachUp + reachDown;
    kernelWindow = false;
    if (!(w > 0 && h > 0) || w * h > WINDOW_LIMIT) { ww = 0; wh = 0; return; }
    wx0 = x0 - reachLeft; wy0 = y0 - reachUp; ww = w; wh = h;
    if (winMaterial.length < w * h) { winMaterial = new Int32Array(w * h); winFactor = new Float64Array(w * h); }
    // #629: the window's mixed spectra start after the materials' and the scratch entry (index M).
    all.length = M + 1; all[M] = scratch; windowFilling = true;
    for (let q = 0; q < h; q++) for (let p = 0; p < w; p++) { lattice(wx0 + p, wy0 + q); winMaterial[q * w + p] = lm; winFactor[q * w + p] = lf; }
    windowFilling = false;
    kernelWindow = kernel?.window(winMaterial, winFactor, w * h, all) === true; kernelPair = -1;
  };
  // A site's kernel is the bilinear blend of its cell's four grid kernels. Blended along y first, once per grid column and native
  // row (every site of a row has the same fy): R_i(y) = (1 − fy)·T(i, j) + fy·T(i, j + 1), kept for the row the sites are on.
  const rowTables: Float64Array[] = [], rowOf = new Int32Array(GX).fill(-1);
  const rowTable = (i: number, y: number): Float64Array => {
    let table = rowTables[i];
    if (!table) table = rowTables[i] = new Float64Array(tableSize);
    if (rowOf[i] !== y) {
      const j = cellY[y]!, fy = weightY[y]!, a = tableAt(i, j), b = tableAt(i, j + 1);
      for (let e = 0; e < tableSize; e++) table[e] = (1 - fy) * a[e]! + fy * b[e]!;
      rowOf[i] = y;
    }
    return table;
  };
  const site = (x: number, y: number): number => {
    const c = channelAt(x, y);
    // #825, #826: exact kernels with query offsets (the box's nodes, the filter's spots): each offset's own kernels and tap points, the
    // exact method's sum (the environment PSF quadrature's, to rounding).
    if (input.exactKernels && box) {
      let s = 0;
      for (const o of offsets) {
        const u = x + o.x + 0.5 - W / 2, v = y + o.y + 0.5 - H / 2, r = foldKernels(u * mmPerSite, -v * mmPerSite);
        for (let ky = 0, k = 0; ky < kh; ky++) for (let kx = 0; kx < kw; kx++, k++) {
          map((u + cx - kx) * mmPerSite, (v + ky - cy) * mmPerSite);
          if (mf === 0) continue;
          const L = spectra[materialOf()]!, at = (c * taps + k) * nodes;
          let w = 0;
          for (let n = 0; n < nodes; n++) w += r[at + n]! * L[n]!;
          s += o.weight * mf * w;
        }
      }
      return s;
    }
    let r0: Float64Array, r1: Float64Array, fx: number, i = 0;
    if (input.exactKernels) { r0 = r1 = foldKernels((x + 0.5 - W / 2) * mmPerSite, -(y + 0.5 - H / 2) * mmPerSite); fx = 0; }
    else { i = cellX[x]!; r0 = rowTable(i, y); r1 = rowTable(i + 1, y); fx = weightX[x]!; }
    const inside = ww > 0 && x - reachLeft >= wx0 && y - reachUp >= wy0 && x + reachRight < wx0 + ww && y + reachDown < wy0 + wh;
    const channelBase = c * taps * nodes;
    // Each tap's signal is integrated from its material's spectrum against the two row-blended kernels per node; the blend along x
    // is linear, so it is applied to the two sums.
    let s0 = 0, s1 = 0;
    // #897: inside the kernel's window, the kit's kernel (both sums at once, the loop's order); the pair changes with (i, y).
    if (kernelWindow && inside) {
      if (kernelPair !== i * H + y) { kernel!.pair(r0, r1); kernelPair = i * H + y; }
      const sums = kernel!.site(channelBase, (y - cy - wy0) * ww + x + cx - wx0, ww, kw, kh);
      s0 = sums[0]!; s1 = sums[1]!;
    } else for (let ky = 0, k = 0; ky < kh; ky++) {
      const q = y + ky - cy;
      for (let kx = 0; kx < kw; kx++, k++) {
        const p = x + cx - kx;
        let m: number, f: number;
        if (inside) { const at = (q - wy0) * ww + p - wx0; m = winMaterial[at]!; f = winFactor[at]!; } else { lattice(p, q); m = lm; f = lf; }
        if (f === 0) continue;
        const L = all[m]!, at = channelBase + k * nodes;
        let w0 = 0, w1 = 0;
        if (fx === 0) for (let n = 0; n < nodes; n++) w0 += r0[at + n]! * L[n]!;
        else for (let n = 0; n < nodes; n++) { const l = L[n]!; w0 += r0[at + n]! * l; w1 += r1[at + n]! * l; }
        s0 += f * w0; s1 += f * w1;
      }
    }
    return fx === 0 ? s0 : (1 - fx) * s0 + fx * s1;
  };
  // #632: the veil's frame mean, from the lattice (no PSF: the kernels keep the energy, so only light spread across the frame's edge differs).
  // #826: with query offsets a lattice point is the offsets' folded spectrum (a mixed one at index M and up, so `all`, not `spectra`).
  let veilMean: { radiance: Float64Array; samples: number } | undefined;
  const veilKey = input.veil?.key;
  if (veilKey !== undefined && veilKey === lastVeil?.key) veilMean = lastVeil.mean;
  else if (input.veil) {
    const radiance = new Float64Array(nodes), step = input.veil.step;
    let samples = 0;
    for (let q = step >> 1; q < H; q += step) for (let p = step >> 1; p < W; p += step, samples++) {
      lattice(p, q);
      if (lf === 0) continue;
      const L = all[lm]!;
      for (let n = 0; n < nodes; n++) radiance[n] = radiance[n]! + lf * L[n]!;
    }
    for (let n = 0; n < nodes; n++) radiance[n] = radiance[n]! / samples;
    veilMean = { radiance, samples };
    if (veilKey !== undefined) lastVeil = { key: veilKey, mean: veilMean };
  }
  const g = input.veil?.fraction ?? 0;
  return {
    window, site,
    ...(veilMean ? { veilMean, veiled(electrons: number, x: number, y: number): number {
      const a = A[channelAt(x, y)]!, mean = veilMean!.radiance;
      let v = 0;
      for (let n = 0; n < nodes; n++) v += a[n]! * mean[n]!;
      return (1 - g) * electrons + g * v;
    } } : {}),
    get lookups(): number { return lookups; },
    get grid(): { columns: number; rows: number; resolved: number; exact?: CatalogueExactGridReport | undefined } { return { columns: GX, rows: gy.length, resolved: grid.resolved, exact: axes.exact }; }
  };
}

/** The `raw.expectedSignal` and `fast.lens.catalogue` assumptions of a capture the fast method rendered (kept here, out of the capture bundle's entry). */
export function catalogueFastAssumptions(run: { columns: number; rows: number; resolved: number; verificationRelativeDifference: number; subdivisions: number; boxSamples?: number;
  spots?: number | undefined; exact?: CatalogueExactGridReport | undefined }):
  { id: string; value: Record<string, unknown>; explanation: string }[] {
  const tolerance = CATALOGUE_FAST_VERIFICATION_TOLERANCE, cells = run.subdivisions, step = centroidStep(cells);
  return [{ id: "raw.expectedSignal", value: { method: "per-site-integrated-electrons-catalogue-psf-field-grid", verificationSites: 8, tolerance,
    verificationRelativeDifference: run.verificationRelativeDifference },
  explanation: "Each native site's expected photo electrons are integrated per site when the site is read: the sum over the PSF taps of the field factor (vignetting × distortion area factor) times the " +
    "grid-blended kernel per spectral node times the channel response, integrated with each tap's material spectrum (see fast.lens.catalogue). The sensor stage (dark charge, Poisson draws, read noise, ADC) " +
    "is the native one with each site's own seeds. The frame's top-left and centre 2 × 2 blocks ran the exact chain (the environment PSF quadrature): their readouts were reproduced bit for bit and " +
    "their electrons agreed with the fast ones within the tolerance (verificationRelativeDifference: the largest difference there)." },
  { id: "fast.lens.catalogue", value: { method: "field-grid-bilinear-psf", gridColumns: run.columns, gridRows: run.rows, gridPointsResolved: run.resolved,
    minimumSubdivisions: cells, centroidStepSites: step, verificationTolerance: tolerance, ...run.exact?.value, ...(run.boxSamples !== undefined && run.boxSamples > 1 ? { boxSamplesPerAxis: run.boxSamples } : {}) },
  explanation: "Fast method (#568), an approximation of the exact one: the catalogue PSF is resolved exactly on a field grid (each interval between the profile's field nodes " +
    "split into at least " + cells + " cells (#603: " + CATALOGUE_FAST_GRID_SPEED_SUBDIVISIONS + " on a fast request, " + CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS + " for a fisheye, " + CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS + " on an exact one), more where the node kernels' centroids move by over " + step + " site per cell), and each site takes the bilinear blend of its " +
    "four grid points' kernels instead of its own. Its error is at most the kernels' L1 difference times the brightest tap's signal; docs/LENS_CATALOGUE.md (\"Fast method\") " +
    "records it measured against the exact method. Distortion, vignetting and projection are the exact method's (the radial inverse by Newton's method, equal to rounding)." + (run.exact?.text ?? "") +
    (run.boxSamples !== undefined && run.boxSamples > 1 ? " With the box pixel aperture (#629, " + run.boxSamples + " × " + run.boxSamples + " nodes) each lattice point carries its box-integrated spectral radiance " +
      "(the nodes' materials and field factors), and each site's one kernel serves all its nodes instead of one resolved at each node (the PSF's change across half a site)." : "") +
    (run.spots ? " With sensor.antiAliasing (#825) the filter's " + run.spots + " spots join the aperture nodes in each lattice point's spectral radiance, weighted, and " +
      (run.exact ? "each spot takes its own grid kernel (#907)." : "each site's one kernel serves all of them.") : "") }];
}
