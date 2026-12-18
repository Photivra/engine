// SPDX-License-Identifier: Apache-2.0

/**
 * The tabulated expected signal (2.6 display view; #394 also the capture's tabulated RAW path): expected photo electrons of
 * real native sites for a still, rectilinear, distortion-free planar scene. Kept apart from display-view.ts so a bundle that
 * only captures does not contain the display view or the portable functions it uses (issue #380).
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import type { ImagePlaneSignalScene } from "./scene-radiance.js";
import { createSiteKernelRunsLattice, type SiteKernelRuns, type SiteKernelRunsLattice, type SiteKernelRunsRowPattern } from "../optics/site-kernel-runs.js";
import { createSpectralLatticeTiles, type SpectralLatticeTiles } from "./spectral-lattice-tiles.js";
import type { KernelKit, PreintegratedSiteKernel, RadianceSiteKernel } from "../kernels/kernel-kit.js";

/** A query offset from a site centre in sites (+x right, +y down) and its weight (pixel-aperture node × filter spot). */
export interface DisplayViewQueryOffset { x: number; y: number; weight: number }

/** Scene access for the expected signal: chart materials (fast tables) or a radiance function. */
export type DisplayViewScene =
  | { kind: "materials"; materialAt(u: number, v: number): number;
    /** Per material: `{ neutral: reflectance }` (radiance = reflectance × illuminant) or the spectral radiance at each node. */
    materials: readonly ({ neutral: number } | { radiance: Float64Array })[];
    /** Illuminant radiance of a perfect white diffuser at each spectral node: irradianceScale·shape(λ)/π. */
    whiteRadiance: Float64Array }
  | { kind: "radiance"; radianceAt(u: number, v: number, nm: number, t?: number): number;
    /**
     * #581, an image-plane scene's direct path: the signal of channel c, each pixel's Σ_n A_c(λ_n)·L_n integrated from its
     * reconstructed spectrum and interpolated between pixels (a site without kernels takes it instead of one radiance lookup per node).
     */
    signalAt?(u: number, v: number, c: number): number;
    /** #735, mixed illumination: `radianceAt` at each of `wavelengths` into `out`, the point's material and light resolved once. */
    radianceSpectrumAt?: ((u: number, v: number, wavelengths: readonly number[], out: Float64Array) => void) | undefined;
    /** #581: the image-plane print behind `signalAt` (its scene, spectral nodes and surround), for the GPU's image-plane module. */
    image?: ImagePlaneSignalScene["image"] };

export interface DisplayViewExpectedSignalInput {
  nativeWidth: number;
  nativeHeight: number;
  /** Frame output width: plane coordinates are 2 / outputWidth frame units per site. */
  outputWidth: number;
  /** Spectral nodes and, per CFA channel (red, green, blue), the expected electrons per unit spectral radiance at each node. */
  wavelengthsNm: readonly number[];
  electronsPerRadiance: readonly [Float64Array, Float64Array, Float64Array];
  offsets: readonly DisplayViewQueryOffset[];
  /**
   * Diffraction and (#492) defocus: per-node kernels on the site lattice, (2R + 1)² taps in row-major order,
   * out(x) = Σ in(x − t)·K(t). With defocus each node's kernel is its diffraction kernel convolved with the disc, or the
   * disc itself without diffraction (expected-signal-setup.ts).
   */
  kernels?: { radius: number; perNode: readonly Float64Array[] };
  scene: DisplayViewScene;
  /** CFA channel index (0 red, 1 green, 2 blue) of native site (x, y). */
  channelAt(x: number, y: number): number;
  /**
   * Without kernels: the plane point (frame units) that the environment queries for offset `o` of native site (x, y),
   * computed with the environment's own arithmetic, so points that fall exactly on a chart boundary resolve to the same
   * material as in the capture. With kernels (diffraction or defocus) the facade's object-space convolution uses the
   * lattice formula, as here.
   */
  queryPoint?(x: number, y: number, offset: number, out: Float64Array): void;
  /**
   * #564: a defocus kernel D above the direct radius (64 sites), as runs. Each site's expected electrons are then
   * Σ_t D(t)·E_c(x − t, y − t), with E_c the expected electrons of channel c (the site's own) through `kernels` (each node's
   * diffraction kernel, or a unit tap for the lattice formula) at every native site position, convolved over the site
   * lattice by runs in fixed tiles (see {@link createDisplayViewExpectedSignal}). Requires `kernels`.
   */
  largeKernel?: SiteKernelRuns;
  /**
   * #612, the display view's regrouped defocus (a disc of any radius applied after the in-focus signal on a fast request): the
   * in-focus signal is formed by tap instead of by per-material sums. #653: from the pre-integrated spectral radiance of the site
   * positions ({@link spectralRadianceFill}), all three channels from one channel-free sum per site, computed only for the rows a
   * render reads. The same sum in another order; only the rounding differs. Absent: per-material sums, as #564's path above 64
   * sites has always formed them.
   */
  inFocusPerTap?: boolean;
  /**
   * #643, the display view's per-tap chart signal (a fast request): with chart materials and kernels, a site whose taps read more than
   * one material adds its taps in order, each integrated from its material's spectrum against its kernel per node
   * (Σ_t Σ_n L_m(t)(λ_n)·C_c(t, n)), instead of forming per-material sums first; a site whose taps all read one material takes
   * Σ_n L_m(λ_n)·S_c(n) (the channel's kernel sums), as before. #653: the taps are read as (2R + 1)² taps of the pre-integrated
   * spectral radiance of the site positions ({@link spectralRadianceFill}), kept per render in fixed spectral lattice tiles. The same
   * sum in another order; only the rounding differs. Every site's value still depends only on the site, so regions stay
   * bit-identical to the whole frame. Absent: per-material sums.
   */
  perTapSum?: boolean;
  /**
   * #898: the kernel kit, when the call's backends allow it, whose pre-integrated site kernel then forms the per-tap sums (`perTapSum`), and (#903)
   * whose radiance site kernel forms a radiance scene's sites through the combined kernels: the same operations in the same order
   * as the JavaScript loops, so the same bits. Absent: the JavaScript loops.
   */
  kernelKit?: KernelKit | undefined;
}

/** Expected photo electrons of real native sites. */
export interface DisplayViewExpectedSignal {
  /**
   * Starts a new cache window: native sites [x0, x1) × [y0, y1) that the following `site` calls mostly read. Sites and
   * scene lookups inside it are computed once; anything outside is computed without caching.
   */
  window(x0: number, y0: number, x1: number, y1: number): void;
  /** Expected photo electrons of native site (x, y) for its own CFA channel (x, y inside the native raster). */
  site(x: number, y: number): number;
  /** A cheap classifier value of the scene at plane point (u, v) frame units: the material, or the radiance at one node. */
  pilot(u: number, v: number): number;
  /** Scene lookups performed so far (material or radiance queries), for diagnostics. */
  readonly lookups: number;
  /**
   * The chart material that every kernel tap (without diffraction: every query point) of the last `site` call read, when
   * they all read one material (its value is then a function of that material and the site's CFA channel only); −1 when
   * unknown or mixed.
   */
  readonly uniformMaterial: number;
  /**
   * Whether `uniformMaterial` is tracked in the current window (otherwise it is not meaningful): chart materials in a
   * filled window or, without diffraction, in a window the direct ring serves (#444); never for radiance scenes.
   */
  readonly tracksMaterial: boolean;
  /**
   * Whether the current window caches its sites: a second `site` call for a site inside the window then returns the stored
   * value without any work or lookup (#392).
   */
  readonly cachesSites: boolean;
  /**
   * Whether `markReads` is available in the current window: a filled window (chart materials with diffraction kernels),
   * whose lookup count comes from the sites it computed. False otherwise: for windows without kernels (whose sites the
   * direct ring already serves cheaply) and for the lazy window caches (radiance scenes with diffraction), whose count
   * depends on the lattice points each computed site reads.
   */
  readonly marksReads: boolean;
  /**
   * Records `count` sites as read in the current window without computing them: site n at (xs[n], ys[n]) with value values[n]
   * (as `site` returned it for that site) and uniform material materials[n] (as `uniformMaterial` reported it). Sites outside
   * the window and sites the window already holds are skipped. For the window's lookup count and for later `site` calls this
   * is the same as reading each site with `site`. Only valid while `marksReads` is true; it must do for a site the
   * bookkeeping `site` does for a site the window's cache does not hold yet.
   */
  markReads(xs: Int32Array, ys: Int32Array, values: Float64Array, materials: Int32Array, count: number): void;
}

const OFFSET_TOLERANCE = 1e-9;
/**
 * #653: tile side and byte budget of the pre-integrated spectral radiance kept per render (fixed tiles at absolute positions). A
 * band of display rows across a 6000-site frame at 20 nodes reads about two tile rows at a time (about 30 MiB).
 */
const PREINTEGRATED_TILE = 16, PREINTEGRATED_CACHE_BYTES = 48 * 1048576;
/** Largest cache window, in sites or lattice points; larger windows are evaluated without caching. */
const CACHE_LIMIT = 1 << 22;
/** Largest band of looked-up lattice materials per group, in lattice points (a band that would be larger restarts at the window). */
const BAND_LIMIT = 1 << 22;
/**
 * Lattice-row ring (refinement windows): rows kept per group, the tallest band that uses it, and the columns kept beyond each
 * raster edge (kernel radius, demosaic reach and query offsets; columns beyond it are looked up directly).
 */
const LATTICE_RING_ROWS = 128, LATTICE_RING_MAXIMUM_BAND_ROWS = 64, LATTICE_RING_MARGIN = 64;

/**
 * The tables of `createDisplayViewExpectedSignal` (see there) that are a function of the input's numbers alone: the materials'
 * spectra, the lattice groups' geometry and their combined kernels per spectral node, and each channel's kernel sums per node.
 * Written only while they are built, never after: they are shared by every render of an input and, for chart materials, by every
 * input of the same content (#449). Everything a render changes (each group's window cache and its origin and size, the bands,
 * rings and counts) lives in the render.
 *
 * Signals are integrated from the material spectrum per site (2.21.0): no table holds a material's value for a channel. A
 * material is kept as its spectral radiance at the nodes, L_m(λ_n) (a neutral one: its reflectance times the white radiance),
 * and a site's signal is formed from the spectra of the materials it reads, against its own channel's response, when it is read.
 */
export interface SignalTables {
  /** Per chart material, its spectral radiance at each node (empty for radiance scenes). */
  readonly spectra: readonly Float64Array[];
  readonly groups: readonly GroupTables[];
  /**
   * With kernels, chart materials: per channel c and node n, S_c(n) = Σ_groups Σ_t C_c(t, n), summed in the order a site reads its
   * taps (groups in order, taps row-major), so a site whose every tap reads one material is the same sum as any other site.
   */
  readonly kernelSums: readonly Float64Array[];
  /**
   * #653, with kernels and chart materials: each node's kernel K_n(t) at t·N + n ((2R + 1)² taps, row-major), without any channel
   * response, and Σ_o w_o·Σ_t K_n(t) per node (the query offsets' weights times each node's kernel sum). Geometry only: the
   * pre-integrated spectral radiance of {@link spectralRadianceFill} is integrated against them and then against a site's own
   * channel response when the site is read.
   */
  readonly nodeTaps: Float64Array;
  readonly weightedTapSums: Float64Array;
  /** Σ_o w_o, the query offsets' weights in group and member order (#653). */
  readonly offsetWeight: number;
}
/**
 * A lattice group's fixed part: its fractional shift, members, index bounds, rectangle and combined kernels. Chart materials:
 * `nodeKernels[c]` holds C_c(t, n) = Σ_members w·A_c(λ_n)·K_n(t) at t·N + n (a channel's response and kernel per node, no
 * material). Radiance scenes: `perNode[n][c]` the same values per node.
 */
export interface GroupTables { fx: number; fy: number; members: { ix: number; iy: number; weight: number }[]; minIx: number; maxIx: number; minIy: number; maxIy: number;
  cw: number; ch: number; nodeKernels: Float64Array[]; perNode: Float64Array[][] }
/** A render's lattice group: the fixed part and its own window cache (lattice points [cx0, cx0 + cpw) × [cy0, cy0 + cph)). */
interface Group extends GroupTables { cache: Int32Array | Float64Array; cx0: number; cy0: number; cpw: number; cph: number; kt?: Float64Array[] }
/** Per input object: the tables, and the filled path's lattice material rings per group (created on first use), which depend on its `materialAt` and raster. */
interface PreparedSignal { tables: SignalTables; rings: ({ width: number; material: Int16Array | Int32Array; rowId: Int32Array } | undefined)[] }
const PREPARED = new WeakMap<DisplayViewExpectedSignalInput, PreparedSignal>();

/** Chart-material tables kept by content across input objects (#449), least recently used first. */
export const EXPECTED_SIGNAL_TABLE_CACHE_SIZE = 4;
const tableCache: { signature: Uint32Array; tables: SignalTables }[] = [];
let tableBuilds = 0, tableHits = 0;

/** Internal test hook: the kept table entries, and the tables built and found by content so far. */
export function expectedSignalTableCacheState(): { size: number; builds: number; hits: number } { return { size: tableCache.length, builds: tableBuilds, hits: tableHits }; }
/** Internal test hook: forgets the tables kept by content (inputs already prepared keep theirs). */
export function clearExpectedSignalTableCache(): void { tableCache.length = 0; }

/**
 * Every number the tables read, with the lengths that delimit them, as the bits of doubles (so -0, NaN and every digit are kept
 * apart): the spectral nodes, the three channel responses, the offsets, the kernel radius and taps, each material's reflectance or
 * radiance, and the white radiance. Undefined for radiance scenes, whose tables are not kept by content.
 */
function tableSignature(input: DisplayViewExpectedSignalInput): Uint32Array | undefined {
  const scene = input.scene;
  if (scene.kind !== "materials") return undefined;
  const values: number[] = [];
  const push = (a: ArrayLike<number>): void => { values.push(a.length); for (let i = 0; i < a.length; i++) values.push(a[i]!); };
  push(input.wavelengthsNm);
  values.push(input.electronsPerRadiance.length);
  for (const a of input.electronsPerRadiance) push(a);
  values.push(input.offsets.length);
  for (const o of input.offsets) values.push(o.x, o.y, o.weight);
  if (input.kernels) { values.push(1, input.kernels.radius, input.kernels.perNode.length); for (const k of input.kernels.perNode) push(k); } else values.push(0);
  values.push(scene.materials.length);
  for (const m of scene.materials) if ("neutral" in m) values.push(0, m.neutral); else { values.push(1); push(m.radiance); }
  push(scene.whiteRadiance);
  return new Uint32Array(Float64Array.from(values).buffer);
}

function sameBits(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function prepareSignal(input: DisplayViewExpectedSignalInput): PreparedSignal {
  const signature = tableSignature(input);
  let tables: SignalTables | undefined;
  if (signature) {
    const at = tableCache.findIndex((entry) => sameBits(entry.signature, signature));
    if (at >= 0) { const [entry] = tableCache.splice(at, 1); tableCache.push(entry!); tables = entry!.tables; tableHits++; }
  }
  if (!tables) {
    tables = buildTables(input);
    tableBuilds++;
    if (signature) { tableCache.push({ signature, tables }); while (tableCache.length > EXPECTED_SIGNAL_TABLE_CACHE_SIZE) tableCache.shift(); }
  }
  const prepared: PreparedSignal = { tables, rings: tables.groups.map(() => undefined) };
  PREPARED.set(input, prepared);
  return prepared;
}

/**
 * Internal (#479): the read-only tables of an input (the ones `createDisplayViewExpectedSignal` reads), for the GPU display view,
 * which uploads the combined kernels and per-material sums the reference forms in float64. Prepared and cached as a render
 * prepares them, so a GPU render of an input and a CPU render read the same doubles.
 */
export function displayViewSignalTables(input: DisplayViewExpectedSignalInput): SignalTables {
  return (PREPARED.get(input) ?? prepareSignal(input)).tables;
}

/**
 * Internal (#569): the tables of an input, built without the content cache (the display view's lens PSF builds one per field zone,
 * which would only evict the view's own entries).
 */
export function buildTables(input: DisplayViewExpectedSignalInput): SignalTables {
  const nodes = input.wavelengthsNm.length, R = input.kernels ? input.kernels.radius : 0, size = 2 * R + 1;
  const A = input.electronsPerRadiance, scene = input.scene, offsets = input.offsets;
  const kernelAt = (node: number, t: number): number => (input.kernels ? input.kernels.perNode[node]![t]! : 1);
  // Each material's spectral radiance at the nodes (a copy: the tables may outlive the input and serve other inputs of the same
  // content). A neutral material's spectrum is its reflectance times the white radiance.
  const spectra = scene.kind === "materials" ?
    scene.materials.map((m) => ("neutral" in m ? Float64Array.from(scene.whiteRadiance, (w) => m.neutral * w) : Float64Array.from(m.radiance))) : [];
  // Offsets grouped by fractional shift: offsets that differ by whole sites share one lattice.
  const frac = (v: number): number => { const f = v - Math.floor(v); return f > 1 - OFFSET_TOLERANCE || f < OFFSET_TOLERANCE ? 0 : f; };
  const groups: GroupTables[] = [];
  for (const o of offsets) {
    const fx = frac(o.x), fy = frac(o.y), ix = Math.round(o.x - fx), iy = Math.round(o.y - fy);
    let group = groups.find((q) => Math.abs(q.fx - fx) <= OFFSET_TOLERANCE && Math.abs(q.fy - fy) <= OFFSET_TOLERANCE);
    if (!group) { group = { fx, fy, members: [], minIx: ix, maxIx: ix, minIy: iy, maxIy: iy, cw: 0, ch: 0, nodeKernels: [], perNode: [] }; groups.push(group); }
    group.members.push({ ix, iy, weight: o.weight });
    group.minIx = Math.min(group.minIx, ix); group.maxIx = Math.max(group.maxIx, ix); group.minIy = Math.min(group.minIy, iy); group.maxIy = Math.max(group.maxIy, iy);
  }
  if (input.kernels) for (const group of groups) {
    // Combined kernel over lattice offsets d = (ix − tu, iy − tv), stored at (d − min + R).
    const cw = group.maxIx - group.minIx + size, ch = group.maxIy - group.minIy + size;
    group.cw = cw; group.ch = ch;
    const combine = (value: (c: number, node: number, t: number) => number): Float64Array[] => [0, 1, 2].map((c) => {
      const out = new Float64Array(cw * ch);
      for (const member of group.members) for (let tv = -R, t = 0; tv <= R; tv++) for (let tu = -R; tu <= R; tu++, t++) {
        let sum = 0;
        for (let n = 0; n < nodes; n++) sum += value(c, n, t);
        const index = (member.iy - tv - group.minIy + R) * cw + (member.ix - tu - group.minIx + R);
        out[index] = out[index]! + member.weight * sum;
      }
      return out;
    });
    if (scene.kind === "materials") {
      // The channel's response and kernel per node, C_c(t, n) at t·N + n: no material radiance is folded in.
      group.nodeKernels = [0, 1, 2].map((c) => {
        const out = new Float64Array(cw * ch * nodes);
        for (const member of group.members) for (let tv = -R, t = 0; tv <= R; tv++) for (let tu = -R; tu <= R; tu++, t++) {
          const index = ((member.iy - tv - group.minIy + R) * cw + (member.ix - tu - group.minIx + R)) * nodes;
          for (let n = 0; n < nodes; n++) out[index + n] = out[index + n]! + member.weight * (A[c]![n]! * kernelAt(n, t));
        }
        return out;
      });
    } else {
      // Radiance scenes: combined kernels per node, applied to the cached radiance at each node.
      group.perNode = Array.from({ length: nodes }, (_, n) => combine((c, node, t) => (node === n ? A[c]![n]! * kernelAt(n, t) : 0)));
    }
  }
  // Per channel the kernel sums per node, in a site's tap order (see SignalTables.kernelSums): response and kernels only.
  const kernelSums = scene.kind === "materials" && input.kernels ? [0, 1, 2].map((c) => {
    const out = new Float64Array(nodes);
    for (const group of groups) { const k = group.nodeKernels[c]!; for (let t = 0; t < group.cw * group.ch; t++) for (let n = 0; n < nodes; n++) out[n] = out[n]! + k[t * nodes + n]!; }
    return out;
  }) : [];
  // #653: each node's kernel per tap and the weighted kernel sums (geometry only, no response), for the pre-integrated path.
  let offsetWeight = 0;
  for (const group of groups) for (const member of group.members) offsetWeight += member.weight;
  const taps = size * size, withTaps = scene.kind === "materials" && input.kernels !== undefined;
  const nodeTaps = new Float64Array(withTaps ? taps * nodes : 0), weightedTapSums = new Float64Array(withTaps ? nodes : 0);
  if (withTaps) for (let n = 0; n < nodes; n++) {
    let sum = 0;
    for (let t = 0; t < taps; t++) { const k = kernelAt(n, t); nodeTaps[t * nodes + n] = k; sum += k; }
    weightedTapSums[n] = offsetWeight * sum;
  }
  // Frozen records: a render copies each group before it gives it a window (see createDisplayViewExpectedSignal).
  for (const group of groups) Object.freeze(group);
  return Object.freeze({ spectra, groups, kernelSums, nodeTaps, weightedTapSums, offsetWeight });
}

/**
 * A site's per-material kernel sums (2.21.0, signals integrated from the material spectrum per site). For each distinct chart
 * material the site's taps read, P_m(n) = Σ_{taps t that read m} C_c(t, n), added in tap order; the site's signal is then
 * Σ_m Σ_n L_m(λ_n)·P_m(n), the materials in the order of their first tap. A site whose every tap reads material m has P_m = S_c
 * (`SignalTables.kernelSums`, summed in the same order), so adding S_c once gives the same value without reading its taps.
 */
export interface MaterialSums {
  reset(): void;
  /** Adds f·k[at .. at + N) to material m's sums (f: a tap's field factor; 1, an exact product, without one). */
  add(m: number, k: Float64Array, at: number, f?: number): void;
  /** Σ_m Σ_n L_m(λ_n)·P_m(n) over the materials added since the last reset. */
  value(): number;
}
export function createMaterialSums(nodes: number, spectra: readonly Float64Array[]): MaterialSums {
  // A site reads at most every material once: one slot per material, in the order of the site's first taps. Material m's slot
  // is slotOf[m] while stampOf[m] holds the current site's stamp (reset() starts a new stamp), so it is found in constant time.
  // #612: 2.21.0–2.24.0 searched the site's slots for it, which made a kernel window over fine chart detail (hundreds of
  // distinct materials) cost about the square of its distinct materials. The slots, their order and every sum are unchanged.
  let count = 0, last = -1, lastAt = 0, stamp = 1;
  const ids = new Int32Array(spectra.length), sums = new Float64Array(spectra.length * nodes);
  const slotOf = new Int32Array(spectra.length), stampOf = new Uint32Array(spectra.length);
  /** The offset of material m's sums, a new zeroed slot when the site has not read m yet. */
  const slot = (m: number): number => {
    if (m === last) return lastAt;
    let a: number;
    if (m >= 0 && m < spectra.length && stampOf[m] === stamp) a = slotOf[m]!;
    else {
      if (spectra[m] === undefined) throw new InvalidConfigurationError("Unknown chart material.");
      a = count++; ids[a] = m; slotOf[m] = a; stampOf[m] = stamp; sums.fill(0, a * nodes, (a + 1) * nodes);
    }
    last = m; lastAt = a * nodes;
    return lastAt;
  };
  return {
    reset(): void {
      count = 0; last = -1; stamp++;
      if (stamp === 0xffffffff) { stampOf.fill(0); stamp = 1; }
    },
    add(m: number, k: Float64Array, at: number, f = 1): void {
      const base = slot(m);
      for (let n = 0; n < nodes; n++) sums[base + n] = sums[base + n]! + f * k[at + n]!;
    },
    value(): number {
      let sum = 0;
      for (let a = 0; a < count; a++) {
        const L = spectra[ids[a]!]!, base = a * nodes;
        let v = 0;
        for (let n = 0; n < nodes; n++) v += L[n]! * sums[base + n]!;
        sum += v;
      }
      return sum;
    }
  };
}

/** A chart material's signal for channel response a without kernels: Σ_n A_c(λ_n)·L_m(λ_n), integrated from its spectrum. */
export function materialSpectrumSignal(a: ArrayLike<number>, spectrum: ArrayLike<number> | undefined, nodes: number): number {
  if (!spectrum) throw new InvalidConfigurationError("Unknown chart material.");
  let s = 0;
  for (let n = 0; n < nodes; n++) s += a[n]! * spectrum[n]!;
  return s;
}

/** #735: a radiance scene's values at every node of a point into `out`: its spectrum form, or radianceAt per node (the same values). */
function radianceSpectrum(scene: Extract<DisplayViewScene, { kind: "radiance" }>, wavelengths: readonly number[]): (u: number, v: number, out: Float64Array) => void {
  const spectrum = scene.radianceSpectrumAt;
  return spectrum ? (u, v, out): void => spectrum(u, v, wavelengths, out) : (u, v, out): void => { for (let n = 0; n < wavelengths.length; n++) out[n] = scene.radianceAt(u, v, wavelengths[n]!); };
}

/**
 * #653: the pre-integrated spectral radiance of chart materials at native site positions, B(s)[n] = Σ_o w_o·L_m(o, s)(λ_n), with
 * L_m(o, s) the material of query offset o of a site at position s (each lattice group's point s + (ix, iy), on the lattice
 * formula). Offsets in group and member order. A position whose offsets all read one material m takes L_m(λ_n)·Σ_o w_o (the same
 * at every such position; `flags` then records m, otherwise −1). Spectral values only: no channel response is applied, so a site
 * integrates them against its own channel's response when it is read (rule 1). Each position's values depend on its position
 * and the input alone.
 *
 * With it a site's expected electrons regroup as μ_c(x) = Σ_n A_c(λ_n)·Σ_t K_n(t)·B(x − t)[n]: (2R + 1)² taps of a spectral
 * value per site instead of one per lattice group, offset and tap of a material (the same sum, in another order).
 *
 * Returns a function that writes positions [x0, x0 + w) × [y0, y0 + h), row-major, N values each, into `out` (zero on entry),
 * and the positions' flags into `flags` when given; it returns the scene lookups it made.
 */
export type SpectralRadianceFill = (x0: number, y0: number, w: number, h: number, out: Float64Array, flags?: Int32Array) => number;
/** #899: window columns whose last lattice rows {@link spectralRadianceFill} keeps, per group. */
const LATTICE_ROWS_KEPT = 4096;

export function spectralRadianceFill(input: DisplayViewExpectedSignalInput, tables: SignalTables): SpectralRadianceFill {
  const scene = input.scene;
  if (scene.kind !== "materials") throw new InvalidConfigurationError("The pre-integrated spectral radiance needs chart materials.");
  const W = input.nativeWidth, H = input.nativeHeight, g = 2 / input.outputWidth, nodes = input.wavelengthsNm.length;
  const { spectra, groups, offsetWeight } = tables;
  // Members flattened in group and member order: group index, offsets from the group's lattice origin, weight.
  const memberGroup: number[] = [], memberX: number[] = [], memberY: number[] = [], memberW: number[] = [];
  groups.forEach((group, k) => { for (const m of group.members) { memberGroup.push(k); memberX.push(m.ix - group.minIx); memberY.push(m.iy - group.minIy); memberW.push(m.weight); } });
  const members = memberW.length;
  const lattice: Int32Array[] = groups.map(() => new Int32Array(0));
  const at = new Int32Array(members), widths = new Int32Array(groups.length);
  // #899: each group's last lattice row of the previous fill at each window column, by x0, with its row index after it (the tiles
  // fill a column's rows in turn, so a window's first lattice row is often the one above's last). A lattice point's material is a
  // function of the point alone, so a kept row is the same materials; at most LATTICE_ROWS_KEPT columns, all dropped when full.
  const lastRows = groups.map(() => new Map<number, Int32Array>());
  return (x0, y0, w, h, out, flags) => {
    let lookups = 0;
    // Each group's lattice points [x0 + minIx, x0 + w + maxIx) × [y0 + minIy, y0 + h + maxIy), looked up once.
    groups.forEach((group, k) => {
      const gw = w + group.maxIx - group.minIx, gh = h + group.maxIy - group.minIy;
      if (lattice[k]!.length < gw * gh) lattice[k] = new Int32Array(gw * gh);
      const material = lattice[k]!, rows = lastRows[k]!, kept = rows.get(x0);
      widths[k] = gw;
      for (let j = 0; j < gh; j++) {
        const q = y0 + group.minIy + j, v = group.fy === 0 ? -(q + 0.5 - H / 2) * g : -(q + 0.5 + group.fy - H / 2) * g;
        if (kept?.length === gw + 1 && kept[gw] === q) { material.set(kept.subarray(0, gw), j * gw); continue; }
        for (let i = 0; i < gw; i++) {
          const p = x0 + group.minIx + i, m = scene.materialAt(group.fx === 0 ? (p + 0.5 - W / 2) * g : (p + 0.5 + group.fx - W / 2) * g, v);
          if (spectra[m] === undefined) throw new InvalidConfigurationError("Unknown chart material.");
          material[j * gw + i] = m;
        }
        lookups += gw;
      }
      if (gh) {
        const row = kept?.length === gw + 1 ? kept : new Int32Array(gw + 1);
        if (rows.size >= LATTICE_ROWS_KEPT) rows.clear();
        row.set(material.subarray(gh * gw - gw, gh * gw));
        row[gw] = y0 + group.minIy + gh - 1;
        rows.set(x0, row);
      }
    });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let first = -1, uniform = true;
      for (let k = 0; k < members; k++) {
        const gk = memberGroup[k]!, a = (y + memberY[k]!) * widths[gk]! + x + memberX[k]!;
        at[k] = a;
        const m = lattice[gk]![a]!;
        if (k === 0) first = m; else if (m !== first) uniform = false;
      }
      const o = (y * w + x) * nodes;
      if (uniform) {
        const L = spectra[first]!;
        for (let n = 0; n < nodes; n++) out[o + n] = L[n]! * offsetWeight;
      } else {
        for (let k = 0; k < members; k++) {
          const L = spectra[lattice[memberGroup[k]!]![at[k]!]!]!, wk = memberW[k]!;
          for (let n = 0; n < nodes; n++) out[o + n] = out[o + n]! + wk * L[n]!;
        }
      }
      if (flags) flags[y * w + x] = uniform ? first : -1;
    }
    return lookups;
  };
}

/**
 * Expected photo electrons per site: μ_c(i, j) = Σ_o w_o Σ_λ A_c(λ) Σ_t K_λ(t)·L(p_o(i, j) − t, λ), where p_o is the
 * query point of offset o and K the diffraction kernel (a single unit tap without diffraction). This is the sum the
 * facade's environment chain forms for a still, rectilinear, distortion-free planar scene, where the
 * radiance-to-irradiance factor is the same at every site (docs/DISPLAY_VIEW.md, "Expected signal").
 *
 * With diffraction, offsets that share a fractional shift read one lattice, and their kernels are combined in advance:
 * C_c(d) = Σ_members w·Σ_λ A_c(λ)·K_λ(t)·L(λ) over the taps t that reach lattice offset d. A neutral material's radiance
 * is its reflectance times the white radiance, so all neutral materials share one combined kernel per channel.
 *
 * `spanColumns`: how many native columns the render's windows move across beyond one window's width (a filled band is never
 * built wider). Only a speed hint: a window past it rebuilds its band, with the same values.
 */
export function createDisplayViewExpectedSignal(input: DisplayViewExpectedSignalInput, spanColumns = Infinity): DisplayViewExpectedSignal {
  if (input.largeKernel) return createLargeKernelSignal(input);
  const W = input.nativeWidth, H = input.nativeHeight, g = 2 / input.outputWidth, nodes = input.wavelengthsNm.length;
  const R = input.kernels ? input.kernels.radius : 0;
  if (input.kernels && input.kernels.perNode.length !== nodes) throw new InvalidConfigurationError("Display view kernels must match the spectral nodes.");
  if (!input.kernels && !input.queryPoint) throw new InvalidConfigurationError("Display view needs the environment query points without diffraction.");
  const A = input.electronsPerRadiance, scene = input.scene, offsets = input.offsets, channelAt = input.channelAt;
  // The request's tables (materials, lattice groups, combined kernels, per-material sums) are the same for every render of a
  // prepared view, which passes the same input object: computed once per input. Each render gets its own groups' window caches.
  // Chart-material tables are also shared by inputs of the same content (#449): each render gets its own groups' window state.
  const prepared = PREPARED.get(input) ?? prepareSignal(input);
  const { spectra, kernelSums } = prepared.tables;
  const groups: Group[] = prepared.tables.groups.map((group) => ({ ...group, cache: new Int32Array(0), cx0: 0, cy0: 0, cpw: 0, cph: 0 }));
  let lookups = 0;
  const point = new Float64Array(2), acc = createMaterialSums(nodes, spectra), perTap = input.perTapSum === true;
  // The chart material each kernel tap of one site reads, in tap order (groups, then rows and columns).
  const tapMaterials = new Int32Array(scene.kind === "materials" ? groups.reduce((n, group) => n + group.cw * group.ch, 0) : 0);
  /**
   * The signal of a site of channel c whose taps read tapMaterials: a site that reads one material integrates its spectrum against
   * the channel's kernel sums (the per-material sums of such a site, bit for bit); otherwise the per-material sums (MaterialSums) or,
   * with `perTapSum` (#643), each tap integrated from its material's spectrum, added in tap order.
   */
  function tapsValue(c: number, x: number, y: number): number {
    const first = tapMaterials[0]!, taps = tapMaterials.length;
    let t = 1;
    while (t < taps && tapMaterials[t] === first) t++;
    acc.reset();
    if (t === taps) { acc.add(first, kernelSums[c]!, 0); return acc.value(); }
    if (perTap) return preintegratedSite(c, x, y);
    t = 0;
    for (const group of groups) {
      const k = group.nodeKernels[c]!, end = group.cw * group.ch * nodes;
      for (let at = 0; at < end; at += nodes, t++) acc.add(tapMaterials[t]!, k, at);
    }
    return acc.value();
  }
  /**
   * #653, a site of several materials with `perTapSum`: μ_c(x) = Σ_n A_c(λ_n)·Σ_t K_n(t)·B(x − t)[n], with B the pre-integrated
   * spectral radiance at native site positions ({@link spectralRadianceFill}) kept in fixed spectral lattice tiles (spectra only),
   * the taps in row-major order of their positions. The same sum as the per-tap one (#643), in another order: (2R + 1)² taps of a
   * spectral value instead of one per lattice group and tap of a material.
   */
  let preintegrated: SpectralLatticeTiles | undefined, kitSite: PreintegratedSiteKernel | null | undefined;
  const radianceSum = new Float64Array(perTap ? nodes : 0), preintegratedRow: Float64Array[] = [];
  // The tiles a site read last, with the rows known to be filled (bit r: row r), by tile position: a site reads its rows without
  // asking the store. A held array keeps its filled rows' values after the store drops the tile (spectral-lattice-tiles.ts).
  const SLOTS = 64, slotX = new Int32Array(SLOTS).fill(-2147483648), slotY = new Int32Array(SLOTS), slotRows = new Uint32Array(SLOTS), slotTile: Float64Array[] = [];
  function preintegratedRows(tx: number, ty: number, r0: number, r1: number): Float64Array {
    const slot = (tx & 31) + ((ty & 1) << 5), want = ((1 << r1) - 1) ^ ((1 << r0) - 1);
    if (slotX[slot] === tx && slotY[slot] === ty && (slotRows[slot]! & want) === want) return slotTile[slot]!;
    const tile = preintegrated!.rows(0, tx, ty, r0, r1);
    if (slotX[slot] === tx && slotY[slot] === ty && slotTile[slot] === tile) slotRows[slot] = slotRows[slot]! | want;
    else { slotX[slot] = tx; slotY[slot] = ty; slotRows[slot] = want; slotTile[slot] = tile; }
    return tile;
  }
  function preintegratedSite(c: number, x: number, y: number): number {
    if (!preintegrated) {
      const fill = spectralRadianceFill(input, prepared.tables);
      preintegrated = createSpectralLatticeTiles({ tile: PREINTEGRATED_TILE, nodes, capacityBytes: PREINTEGRATED_CACHE_BYTES, fill: (_key, x0, y0, w, h, out) => { fill(x0, y0, w, h, out); } });
    }
    const T = PREINTEGRATED_TILE, K = prepared.tables.nodeTaps, a = A[c]!;
    kitSite ??= input.kernelKit?.preintegrated(K, nodes, R, T) ?? null;
    const S = kitSite ? kitSite.site(x, y, preintegratedRows) : preintegratedSums(x, y);
    let sum = 0;
    for (let n = 0; n < nodes; n++) sum += a[n]! * S[n]!;
    return sum;
  }
  /** The JavaScript loop of {@link preintegratedSite}: the site's spectral sums S[n] (the kernel kit's counterpart: #898). */
  function preintegratedSums(x: number, y: number): Float64Array {
    const T = PREINTEGRATED_TILE, K = prepared.tables.nodeTaps, size = 2 * R + 1, S = radianceSum;
    S.fill(0);
    const px0 = x - R, px1 = x + R, txA = Math.floor(px0 / T), txB = Math.floor(px1 / T);
    for (let q = y - R; q <= y + R;) {
      const ty = Math.floor(q / T), qEnd = Math.min(y + R, ty * T + T - 1), r0 = q - ty * T, r1 = qEnd - ty * T + 1;
      for (let tx = txA; tx <= txB; tx++) preintegratedRow[tx - txA] = preintegratedRows(tx, ty, r0, r1);
      // Taps in row-major order of their positions: tap (tu, tv) reads position (x − tu, y − tv), so row qq is tv = y − qq and
      // column p is tu = x − p.
      for (let qq = q; qq <= qEnd; qq++) {
        const rowAt = (qq - ty * T) * T, tapRow = (y - qq + R) * size + R + x;
        for (let tx = txA; tx <= txB; tx++) {
          const tile = preintegratedRow[tx - txA]!, pa = Math.max(px0, tx * T), pb = Math.min(px1, tx * T + T - 1);
          // Four nodes at a time, each in its own accumulator over the row's taps: the same additions in the same order per node
          // (S[n] + K·B tap after tap), so the same bits, at about 0.76× the time of one node at a time (#670).
          const b0 = (rowAt + pa - tx * T) * nodes, k0 = (tapRow - pa) * nodes;
          let n = 0;
          for (; n + 4 <= nodes; n += 4) {
            let s0 = S[n]!, s1 = S[n + 1]!, s2 = S[n + 2]!, s3 = S[n + 3]!;
            for (let p = pa, b = b0 + n, k = k0 + n; p <= pb; p++, b += nodes, k -= nodes) {
              s0 += K[k]! * tile[b]!; s1 += K[k + 1]! * tile[b + 1]!; s2 += K[k + 2]! * tile[b + 2]!; s3 += K[k + 3]! * tile[b + 3]!;
            }
            S[n] = s0; S[n + 1] = s1; S[n + 2] = s2; S[n + 3] = s3;
          }
          for (; n < nodes; n++) for (let p = pa, b = b0 + n, k = k0 + n; p <= pb; p++, b += nodes, k -= nodes) S[n] = S[n]! + K[k]! * tile[b]!;
        }
      }
      q = qEnd + 1;
    }
    return S;
  }
  /**
   * Without diffraction: one site from the environment's own query points. Also sets lastMaterial: the chart material every
   * query point read, or −1 when they read more than one (or the scene is a radiance scene). A site whose points all read
   * material m sums the same operands in the same order as every other such site of its channel, so it holds the same value.
   */
  // #735: a radiance scene's values at the nodes of a point: its spectrum form, or radianceAt per node (the same values).
  const spectrumScratch = new Float64Array(nodes), spectrumAt = scene.kind === "radiance" ? radianceSpectrum(scene, input.wavelengthsNm) : undefined;
  // #947: each material's signal per channel (materialSpectrumSignal, the same operands and order), formed when first read.
  const materialCount = spectra.length, channelSignals = new Float64Array(3 * materialCount).fill(NaN);
  function directSite(x: number, y: number): number {
    const c = channelAt(x, y);
    let sum = 0, uniform = -1;
    for (let o = 0; o < offsets.length; o++) {
      input.queryPoint!(x, y, o, point);
      let value: number;
      if (scene.kind === "materials") {
        const m = scene.materialAt(point[0]!, point[1]!);
        uniform = o === 0 || uniform === m ? m : -2;
        // Integrated from the material's spectrum against the site's channel, once per channel and material.
        const at = m >= 0 && m < materialCount ? c * materialCount + m : -1;
        value = at < 0 ? materialSpectrumSignal(A[c]!, spectra[m], nodes) : channelSignals[at]!;
        if (value !== value) value = channelSignals[at] = materialSpectrumSignal(A[c]!, spectra[m], nodes);
        lookups++;
      } else if (scene.signalAt) { value = scene.signalAt(point[0]!, point[1]!, c); lookups++; }
      else { spectrumAt!(point[0]!, point[1]!, spectrumScratch); value = 0; for (let n = 0; n < nodes; n++) value += A[c]![n]! * spectrumScratch[n]!; lookups += nodes; }
      sum += offsets[o]!.weight * value;
    }
    lastMaterial = uniform < 0 ? -1 : uniform;
    return sum;
  }
  // Lattice point (p, q) of a group: the facade's lattice formula (createDiffractedPlanarProvider).
  const latticeU = (group: Group, p: number): number => (group.fx === 0 ? (p + 0.5 - W / 2) * g : (p + 0.5 + group.fx - W / 2) * g);
  const latticeV = (group: Group, q: number): number => (group.fy === 0 ? -(q + 0.5 - H / 2) * g : -(q + 0.5 + group.fy - H / 2) * g);
  const radianceScratch = new Float64Array(nodes);
  // #903: with the kernel kit, a radiance scene's sites through the combined kernels (kernelSite), per window (`radianceKernel` is
  // set while the window's caches fit the kit's share).
  const radianceKit = scene.kind === "radiance" && input.kernels && input.kernelKit?.radiance(groups, nodes, R, (g) => kernelTaps(groups[g]!), radiancePoint);
  let radianceKernel: RadianceSiteKernel | undefined;
  /** Material (or radiance at each node, into radianceScratch) of a group's lattice point, from the window cache when it holds it. */
  function latticeMaterial(group: Group, p: number, q: number): number {
    const i = p - group.cx0, j = q - group.cy0, cached = i >= 0 && j >= 0 && i < group.cpw && j < group.cph;
    if (cached) { const m = group.cache[j * group.cpw + i]!; if (m >= 0) return m; }
    const m = (scene as Extract<DisplayViewScene, { kind: "materials" }>).materialAt(latticeU(group, p), latticeV(group, q));
    lookups++;
    if (cached) group.cache[j * group.cpw + i] = m;
    return m;
  }
  function latticeRadiance(group: Group, p: number, q: number): Float64Array {
    const i = p - group.cx0, j = q - group.cy0, cached = i >= 0 && j >= 0 && i < group.cpw && j < group.cph, cache = group.cache as Float64Array;
    if (cached && !Number.isNaN(cache[(j * group.cpw + i) * nodes]!)) { for (let n = 0; n < nodes; n++) radianceScratch[n] = cache[(j * group.cpw + i) * nodes + n]!; return radianceScratch; }
    const u = latticeU(group, p), v = latticeV(group, q);
    spectrumAt!(u, v, radianceScratch);
    lookups += nodes;
    if (cached) for (let n = 0; n < nodes; n++) cache[(j * group.cpw + i) * nodes + n] = radianceScratch[n]!;
    return radianceScratch;
  }
  /** With diffraction: one site through the combined kernels on each group's lattice. */
  function kernelSite(x: number, y: number): number {
    const c = channelAt(x, y);
    // #903: a site inside the window, by the kit's kernel.
    if (radianceKernel && x >= sx0 && y >= sy0 && x < sx0 + sw && y < sy0 + sh) return radianceKernel.site(c, x, y);
    let sum = 0, t = 0;
    for (const group of groups) {
      const p0 = x + group.minIx - R, q0 = y + group.minIy - R, cw = group.cw, ch = group.ch;
      if (scene.kind === "materials") {
        for (let dy = 0; dy < ch; dy++) for (let dx = 0; dx < cw; dx++) tapMaterials[t++] = latticeMaterial(group, p0 + dx, q0 + dy);
      } else {
        // #760: the channel's kernel per tap and node in one array (tap-major), and a cached point's radiance read where it is kept: the
        // same products, summed in the same order (taps row by row, nodes in order).
        const k = kernelTaps(group)[c]!;
        const cache = group.cache as Float64Array, cpw = group.cpw;
        for (let dy = 0, e = 0; dy < ch; dy++) for (let dx = 0; dx < cw; dx++, e += nodes) {
          const i = p0 + dx - group.cx0, j = q0 + dy - group.cy0, at = (j * cpw + i) * nodes;
          const hit = i >= 0 && j >= 0 && i < cpw && j < group.cph && !Number.isNaN(cache[at]!), src = hit ? cache : latticeRadiance(group, p0 + dx, q0 + dy), o = hit ? at : 0;
          for (let n = 0; n < nodes; n++) sum += k[e + n]! * src[o + n]!;
        }
      }
    }
    return scene.kind === "materials" ? tapsValue(c, x, y) : sum;
  }
  /**
   * #903: a point of group g's window cache for the kit's radiance kernel, filled as kernelSite's read fills it (the same lookups).
   */
  function radiancePoint(g: number, index: number): Float64Array {
    const group = groups[g]!, cache = group.cache as Float64Array;
    if (Number.isNaN(cache[index * nodes]!)) latticeRadiance(group, group.cx0 + index % group.cpw, group.cy0 + Math.floor(index / group.cpw));
    return cache;
  }
  /** #760: a group's kernels per channel, tap-major (each tap's `nodes` values in turn). */
  function kernelTaps(group: Group): Float64Array[] {
    return group.kt ??= [0, 1, 2].map((cc) => Float64Array.from({ length: group.cw * group.ch * nodes }, (_, e) => group.perNode[e % nodes]![cc]![(e - e % nodes) / nodes]!));
  }
  // Filled windows (chart materials with diffraction, every lattice point of the window cacheable): each group keeps a band of
  // looked-up lattice materials that covers the window's rows and grows to the right as the windows of a display row move
  // right, with summed-area tables of material changes. A site whose kernel reads one material only (each group's rectangle
  // uniform, the same material in all) integrates that material's spectrum against the channel's kernel sums, which are the
  // per-material sums any site reading only that material forms (see MaterialSums); other sites run the per-material sums from the
  // band. Either way each site's value is the same sequence of operations as kernelSite, so it is bit-identical. The scene lookup count stays the count kernelSite's lazy window cache makes (each
  // cache point a computed site reads counts once per window, points outside the cache once per read): the rectangles of
  // the sites computed in a window are counted when the window closes (windowLookups).
  /**
   * A group's band: lattice rows [y0, y0 + rows), columns [x0, x0 + filled) looked up, row stride `capacity`. `material` and the
   * summed-area tables of left changes (`changeLeft`, 1 where a point's material
   * differs from its left neighbour's) and upper changes (`changeUp`), (rows + 1) × (capacity + 1).
   */
  interface Band { x0: number; y0: number; rows: number; capacity: number; filled: number; material: Int32Array; changeLeft: Int32Array; changeUp: Int32Array; v: Float64Array }
  const bands: Band[] = groups.map(() => ({ x0: 0, y0: 0, rows: 0, capacity: 0, filled: 0, material: new Int32Array(0),
    changeLeft: new Int32Array(0), changeUp: new Int32Array(0), v: new Float64Array(0) }));
  // Lattice rows of material indices per group, kept across windows (filled windows only): rows LATTICE_RING_ROWS apart share a
  // slot; columns from −LATTICE_RING_MARGIN. Int16 when every index fits (about 3 MB for four groups of a 6000-site row). A
  // lattice point's material depends only on the input, so the rings are kept per input object, across its renders (not with
  // the tables kept by content: they depend on `materialAt` and the raster).
  const ringWide = scene.kind === "materials" && scene.materials.length <= 32767;
  const rings = prepared.rings;
  function latticeRing(g: number): { width: number; material: Int16Array | Int32Array; rowId: Int32Array } {
    let ring = rings[g];
    if (!ring) {
      const width = W + 2 * LATTICE_RING_MARGIN, size = LATTICE_RING_ROWS * width;
      ring = rings[g] = { width, material: ringWide ? new Int16Array(size) : new Int32Array(size), rowId: new Int32Array(LATTICE_RING_ROWS).fill(-2147483648) };
    }
    return ring;
  }
  /** Makes the band of group g cover lattice columns [x0, x1) of rows [y0, y0 + rows), extending it to the right when it can. */
  function coverBand(g: number, x0: number, x1: number, y0: number, rows: number): void {
    const group = groups[g]!, band = bands[g]!, materials = scene as Extract<DisplayViewScene, { kind: "materials" }>;
    if (!(y0 >= band.y0 && y0 + rows <= band.y0 + band.rows && x0 >= band.x0 && x1 - band.x0 <= band.capacity)) {
      // A band with the ring is built twice as tall, so the next display rows' windows (a few lattice rows lower) reuse its
      // filled columns; a lattice point's material and the change counts inside a rectangle do not depend on the band's origin.
      if (rows <= LATTICE_RING_MAXIMUM_BAND_ROWS) rows *= 2;
      const capacity = Math.max(x1 - x0, Math.min(Math.floor(BAND_LIMIT / rows), W + 2 * (x1 - x0), spanColumns + x1 - x0));
      const size = rows * capacity, tables = (rows + 1) * (capacity + 1);
      band.x0 = x0; band.y0 = y0; band.rows = rows; band.capacity = capacity; band.filled = 0;
      if (band.material.length < size) band.material = new Int32Array(size);
      if (band.changeLeft.length < tables) { band.changeLeft = new Int32Array(tables); band.changeUp = new Int32Array(tables); }
      band.changeLeft.fill(0, 0, capacity + 1); band.changeUp.fill(0, 0, capacity + 1);
      for (let j = 0; j < rows; j++) { band.changeLeft[(j + 1) * (capacity + 1)] = 0; band.changeUp[(j + 1) * (capacity + 1)] = 0; }
      if (band.v.length < rows) band.v = new Float64Array(rows);
      for (let j = 0; j < rows; j++) band.v[j] = latticeV(group, y0 + j);
    }
    const stride = band.capacity, S1 = stride + 1, material = band.material, left = band.changeLeft, up = band.changeUp;
    rows = band.rows; y0 = band.y0;
    const ring = rows <= 2 * LATTICE_RING_MAXIMUM_BAND_ROWS ? latticeRing(g) : undefined;
    for (let i = band.filled; i < x1 - band.x0; i++) {
      const p = band.x0 + i, u = latticeU(group, p), column = p + LATTICE_RING_MARGIN;
      for (let j = 0; j < rows; j++) {
        let m: number;
        if (ring && column >= 0 && column < ring.width) {
          // A lattice point's material is a function of the point alone, so one looked up for an earlier window (the rows a
          // display row shares with the next) is the same material; the ring only spares the repeated lookup.
          const q = y0 + j, slot = q & (LATTICE_RING_ROWS - 1), index = slot * ring.width + column;
          if (ring.rowId[slot] !== q) { ring.rowId[slot] = q; ring.material.fill(-1, slot * ring.width, (slot + 1) * ring.width); }
          m = ring.material[index]!;
          if (m < 0) { m = materials.materialAt(u, band.v[j]!); ring.material[index] = m; }
        } else m = materials.materialAt(u, band.v[j]!);
        if (!spectra[m]) throw new InvalidConfigurationError("Unknown chart material.");
        material[j * stride + i] = m;
        const changedLeft = i > 0 && material[j * stride + i - 1] !== m ? 1 : 0, changedUp = j > 0 && material[(j - 1) * stride + i] !== m ? 1 : 0;
        left[(j + 1) * S1 + i + 1] = left[j * S1 + i + 1]! + left[(j + 1) * S1 + i]! - left[j * S1 + i]! + changedLeft;
        up[(j + 1) * S1 + i + 1] = up[j * S1 + i + 1]! + up[(j + 1) * S1 + i]! - up[j * S1 + i]! + changedUp;
      }
    }
    band.filled = Math.max(band.filled, x1 - band.x0);
  }
  const rectSum = (sat: Int32Array, S1: number, i0: number, j0: number, i1: number, j1: number): number =>
    sat[j1 * S1 + i1]! - sat[j0 * S1 + i1]! - sat[j1 * S1 + i0]! + sat[j0 * S1 + i0]!;
  let filled = false;
  /** Sites outside the site window computed in this window (x, y pairs in window coordinates); their rectangles count when the window closes. */
  let outsideSites: number[] = [];
  let marks = new Uint8Array(0), cover = new Uint8Array(0);
  /** A site of a filled window: (i, j) are its coordinates in the site window, inside or outside it. */
  function filledSite(x: number, y: number, i: number, j: number): number {
    const c = channelAt(x, y), inside = i >= 0 && j >= 0 && i < sw && j < sh;
    if (inside) {
      let m = -1;
      for (let g = 0; g < groups.length; g++) {
        const group = groups[g]!, band = bands[g]!, S1 = band.capacity + 1, bi = x + group.minIx - R - band.x0, bj = y + group.minIy - R - band.y0;
        if (rectSum(band.changeLeft, S1, bi + 1, bj, bi + group.cw, bj + group.ch) !== 0 || rectSum(band.changeUp, S1, bi, bj + 1, bi + group.cw, bj + group.ch) !== 0) { m = -2; break; }
        const own = band.material[bj * band.capacity + bi]!;
        if (m === -1) m = own; else if (own !== m) { m = -2; break; }
      }
      if (m >= 0) { lastMaterial = m; acc.reset(); acc.add(m, kernelSums[c]!, 0); return acc.value(); }
      // #653: a site of several materials (all its taps are in the band) is read from the pre-integrated spectral radiance.
      if (perTap) { lastMaterial = -1; return preintegratedSite(c, x, y); }
    }
    lastMaterial = -1;
    for (let g = 0, t = 0; g < groups.length; g++) {
      const group = groups[g]!, band = bands[g]!, cw = group.cw, ch = group.ch, stride = band.capacity;
      const p0 = x + group.minIx - R, q0 = y + group.minIy - R, bi = p0 - band.x0, bj = q0 - band.y0;
      // A site inside the window reads every tap from the band; one outside it looks up the taps beyond the window cache.
      for (let dy = 0; dy < ch; dy++) for (let dx = 0; dx < cw; dx++, t++) {
        const ci = i + dx, cj = j + dy;
        tapMaterials[t] = inside || (ci >= 0 && cj >= 0 && ci < group.cpw && cj < group.cph) ? band.material[(bj + dy) * stride + bi + dx]! :
          (scene as Extract<DisplayViewScene, { kind: "materials" }>).materialAt(latticeU(group, p0 + dx), latticeV(group, q0 + dy));
      }
    }
    return tapsValue(c, x, y);
  }
  /** Lattice points of an outside site's rectangles that lie outside the window caches (kernelSite looks these up on every read). */
  function outsideLookups(i: number, j: number): number {
    let count = 0;
    for (const group of groups) {
      const w = Math.max(0, Math.min(i + group.cw, group.cpw) - Math.max(i, 0)), h = Math.max(0, Math.min(j + group.ch, group.cph) - Math.max(j, 0));
      count += group.cw * group.ch - w * h;
    }
    return count;
  }
  // Site values of filled windows persist across windows (a site's value does not depend on the window): rows of native
  // sites in a ring of a power-of-two number of rows, row y in slot y mod ringRows. The window's site cache still holds the
  // sites read in the window, which is also what its lookup count needs.
  let ringRows = 0, ringOn = false, ring = new Float64Array(0), ringMaterial = new Int32Array(0), ringRowId = new Int32Array(0), windowMaterial = new Int32Array(0), lastMaterial = -1;
  /** A filled-window site read outside the site window: counted as kernelSite counts it. */
  function outsideRead(i: number, j: number): void { lookups += outsideLookups(i, j); outsideSites.push(i, j); }
  /** A site from the ring; on a miss (re)claims the row's slot when another row holds it, computes the site and stores it. */
  function ringRead(x: number, y: number, i: number, j: number): number {
    const slot = y & (ringRows - 1), q = slot * W + x;
    if (ringRowId[slot] === y) { const v = ring[q]!; if (v === v) { lastMaterial = ringMaterial[q]!; return v; } }
    else { ringRowId[slot] = y; ring.fill(NaN, slot * W, (slot + 1) * W); }
    const v = filledSite(x, y, i, j);
    ring[q] = v; ringMaterial[q] = lastMaterial;
    return v;
  }
  // Without diffraction (#392): site values persist across windows the same way, in their own ring (a site's value does not
  // depend on the window). A ring hit counts the lookups directSite would have made, so `lookups` is unchanged. The site's
  // material (directSite's lastMaterial) is kept beside its value, so the display view's one-material memo applies (#444).
  let directRows = 0, directOn = false, directRing = new Float64Array(0), directRowId = new Int32Array(0), directRingMaterial = new Int32Array(0);
  const directLookups = offsets.length * (scene.kind === "materials" || scene.signalAt ? 1 : nodes);
  function directRead(x: number, y: number): number {
    const slot = y & (directRows - 1), q = slot * W + x;
    if (directRowId[slot] === y) { const v = directRing[q]!; if (v === v) { lookups += directLookups; lastMaterial = directRingMaterial[q]!; return v; } }
    else { directRowId[slot] = y; directRing.fill(NaN, slot * W, (slot + 1) * W); }
    const v = directSite(x, y);
    directRing[q] = v; directRingMaterial[q] = lastMaterial;
    return v;
  }
  /** A site not in the window's site cache: from a ring, a filled window without the ring, the lazy window caches, or uncached. */
  function siteMiss(x: number, y: number, i: number, j: number, cached: boolean): number {
    if (directOn) {
      const v = directRead(x, y);
      if (cached) { siteCache[j * sw + i] = v; windowMaterial[j * sw + i] = lastMaterial; }
      return v;
    }
    if (ringOn) {
      if (!cached) { outsideRead(i, j); return ringRead(x, y, i, j); }
      const v = ringRead(x, y, i, j);
      siteCache[j * sw + i] = v; windowMaterial[j * sw + i] = lastMaterial; markFilled(i, j);
      return v;
    }
    if (filled && !cached) outsideRead(i, j);
    const v = filled ? filledSite(x, y, i, j) : input.kernels ? kernelSite(x, y) : directSite(x, y);
    if (cached) { siteCache[j * sw + i] = v; if (filled) markFilled(i, j); }
    return v;
  }
  /**
   * Lattice points of the closing window that kernelSite's lazy cache would have looked up: per group, the window cache points
   * covered by the rectangles of the computed sites (the site cache's filled entries and the outside sites), a box dilation.
   * A group's count depends only on the computed sites and its geometry (cw, ch, cpw, cph), so a group shaped like an
   * earlier one takes that group's count (the app's Quality groups all have one shape).
   */
  const groupTotals = new Float64Array(groups.length);
  function sameGeometry(g: number): number {
    const group = groups[g]!;
    for (let h = 0; h < g; h++) { const o = groups[h]!; if (o.cw === group.cw && o.ch === group.ch && o.cpw === group.cpw && o.cph === group.cph) return h; }
    return -1;
  }
  function windowLookups(): number {
    let total = 0;
    if (outsideSites.length === 0 && filledCount === 0) return 0;
    if (outsideSites.length === 0 && filledCount === sw * sh) {
      // Every site computed (each once) and none outside: the marks at (i + cw − 1, j + ch − 1) cover cache columns
      // 0 … sw + cw − 2 and rows 0 … sh + ch − 2, the whole cpw × cph cache of every group.
      for (const group of groups) total += group.cpw * group.cph;
      return total;
    }
    if (outsideSites.length === 0 && sw <= 31) {
      // Computed sites as a bit mask per window row. Cache point (ci, cj) is covered when a computed site (i, j) has
      // i ≤ ci < i + cw and j ≤ cj < j + ch; a union of dilations is the dilation of the union, so per cache row the
      // covered columns are the dilation of the OR of the masks of window rows cj − ch + 1 … cj. That OR is a prefix OR
      // when the rows start at fy0 and a suffix OR when they end at fy1 (OR is associative and commutative).
      if (prefixOr.length < sh) { prefixOr = new Int32Array(sh); suffixOr = new Int32Array(sh); }
      for (let j = fy0, m = 0; j <= fy1; j++) { m |= rowMask[j]!; prefixOr[j] = m; }
      for (let j = fy1, m = 0; j >= fy0; j--) { m |= rowMask[j]!; suffixOr[j] = m; }
      for (let g = 0; g < groups.length; g++) {
        const same = sameGeometry(g);
        if (same >= 0) { total += groupTotals[same]!; groupTotals[g] = groupTotals[same]!; continue; }
        const group = groups[g]!, cw = group.cw, ch = group.ch, cpw = group.cpw, cph = group.cph, last = Math.min(cph - 1, fy1 + ch - 1), before = total;
        let previous = -1, width = 0;
        for (let cj = fy0; cj <= last; cj++) {
          let m = 0;
          const a = Math.max(fy0, cj - ch + 1), b = Math.min(fy1, cj);
          if (a === fy0) m = prefixOr[b]!; else if (b === fy1) m = suffixOr[a]!;
          else for (let j = a; j <= b; j++) m |= rowMask[j]!;
          if (m !== previous) {
            previous = m; width = 0;
            let end = -1;
            for (let i = 0; m >>> i !== 0; i++) {
              if (((m >>> i) & 1) === 0) continue;
              const to = Math.min(i + cw - 1, cpw - 1);
              if (i > end) width += to - i + 1; else if (to > end) width += to - end;
              if (to > end) end = to;
            }
          }
          total += width;
        }
        groupTotals[g] = total - before;
      }
      return total;
    }
    for (let g = 0; g < groups.length; g++) {
      // The marks are the computed sites shifted by (cw − 1, ch − 1), so the count depends on the group's geometry only.
      const same = sameGeometry(g);
      if (same >= 0) { total += groupTotals[same]!; groupTotals[g] = groupTotals[same]!; continue; }
      const group = groups[g]!, cw = group.cw, ch = group.ch, cpw = group.cpw, cph = group.cph, ew = cpw + cw - 1, eh = cph + ch - 1, before = total;
      groupTotals[g] = 0;
      // Top-left marks in extended coordinates (window coordinates + (cw − 1, ch − 1)), and their bounding box.
      if (marks.length < ew * eh) { marks = new Uint8Array(ew * eh); }
      let x0 = ew, x1 = -1, y0 = eh, y1 = -1;
      const mark = (ei: number, ej: number): void => {
        if (ei < 0 || ej < 0 || ei >= ew || ej >= eh) return;
        marks[ej * ew + ei] = 1;
        if (ei < x0) x0 = ei; if (ei > x1) x1 = ei; if (ej < y0) y0 = ej; if (ej > y1) y1 = ej;
      };
      for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) if (!Number.isNaN(siteCache[j * sw + i]!)) mark(i + cw - 1, j + ch - 1);
      for (let k = 0; k < outsideSites.length; k += 2) mark(outsideSites[k]! + cw - 1, outsideSites[k + 1]! + ch - 1);
      if (x1 < 0) continue;
      // Cache point (i, j) is covered when a mark lies in extended columns [i, i + cw) and rows [j, j + ch): a horizontal
      // then a vertical running count over the marks' box (outside it nothing is covered).
      const i0 = Math.max(0, x0 - cw + 1), i1 = Math.min(cpw - 1, x1), cwid = i1 - i0 + 1;
      if (cover.length < cwid * (y1 - y0 + 1)) cover = new Uint8Array(cwid * (y1 - y0 + 1));
      for (let r = y0; r <= y1; r++) {
        let run = 0;
        for (let e = i0; e <= i1 + cw - 1; e++) {
          run += marks[r * ew + e]!;
          if (e - cw >= i0) run -= marks[r * ew + e - cw]!;
          if (e >= i0 + cw - 1) cover[(r - y0) * cwid + e - cw + 1 - i0] = run > 0 ? 1 : 0;
        }
        marks.fill(0, r * ew + x0, r * ew + x1 + 1);
      }
      for (let i = 0; i < cwid; i++) {
        let run = 0;
        for (let r = y0; r <= y1 + ch - 1; r++) {
          if (r <= y1) run += cover[(r - y0) * cwid + i]!;
          if (r - ch >= y0 && r - ch <= y1) run -= cover[(r - ch - y0) * cwid + i]!;
          const j = r - ch + 1;
          if (j >= 0 && j < cph && run > 0) total++;
        }
      }
      groupTotals[g] = total - before;
    }
    return total;
  }
  let sx0 = 0, sy0 = 0, sw = 0, sh = 0, siteCache = new Float64Array(0);
  // The computed entries of a filled window's site cache (windowLookups): their count, bounding box and a bit mask per row
  // (columns below 31).
  let filledCount = 0, fx0 = 0, fx1 = -1, fy0 = 0, fy1 = -1;
  let rowMask = new Int32Array(0), prefixOr = new Int32Array(0), suffixOr = new Int32Array(0);
  function markFilled(i: number, j: number): void {
    if (i < 31) rowMask[j] = rowMask[j]! | (1 << i);
    if (filledCount++ === 0) { fx0 = fx1 = i; fy0 = fy1 = j; return; }
    if (i < fx0) fx0 = i; else if (i > fx1) fx1 = i;
    if (j < fy0) fy0 = j; else if (j > fy1) fy1 = j;
  }
  const pilotNode = input.wavelengthsNm[Math.floor(nodes / 2)]!;
  return {
    get lookups(): number { return lookups + (filled ? windowLookups() : 0); },
    get uniformMaterial(): number { return lastMaterial; },
    // Chart materials are tracked on the filled path and, without diffraction, on the direct ring (radiance scenes never).
    get tracksMaterial(): boolean { return ringOn || (directOn && scene.kind === "materials"); },
    get cachesSites(): boolean { return sw > 0; },
    get marksReads(): boolean { return filled; },
    markReads(xs: Int32Array, ys: Int32Array, values: Float64Array, materials: Int32Array, count: number): void {
      for (let n = 0; n < count; n++) {
        const i = xs[n]! - sx0, j = ys[n]! - sy0;
        if (!(i >= 0 && j >= 0 && i < sw && j < sh)) continue;
        const w = j * sw + i;
        if (siteCache[w]! === siteCache[w]!) continue;
        // As siteMiss for a site inside a filled window: the computed site is marked (windowLookups counts from the marks)
        // and its material kept.
        siteCache[w] = values[n]!; windowMaterial[w] = materials[n]!; markFilled(i, j);
      }
    },
    window(x0: number, y0: number, x1: number, y1: number): void {
      if (filled) lookups += windowLookups();
      filled = false; ringOn = false; outsideSites = []; filledCount = 0; rowMask.fill(0, 0, sh);
      sx0 = x0; sy0 = y0; sw = Math.max(0, x1 - x0); sh = Math.max(0, y1 - y0);
      if (sw * sh > CACHE_LIMIT) { sw = 0; sh = 0; }
      if (siteCache.length < sw * sh) siteCache = new Float64Array(sw * sh);
      if (rowMask.length < sh) rowMask = new Int32Array(sh);
      siteCache.fill(NaN, 0, sw * sh);
      if (!input.kernels) {
        // A ring of at least twice the window's rows keeps the rows of the previous display row's windows.
        if (sh > 0 && directRows < 2 * sh) {
          let rows = 1;
          while (rows < 2 * sh) rows *= 2;
          if (rows * W <= CACHE_LIMIT) { directRows = rows; directRing = new Float64Array(rows * W).fill(NaN); directRowId = new Int32Array(rows).fill(-1); directRingMaterial = new Int32Array(rows * W); }
        }
        directOn = sh > 0 && directRows >= 2 * sh;
        if (directOn && windowMaterial.length < sw * sh) windowMaterial = new Int32Array(sw * sh);
        return;
      }
      for (const group of groups) {
        group.cx0 = x0 + group.minIx - R; group.cy0 = y0 + group.minIy - R;
        group.cpw = sw === 0 ? 0 : sw + group.cw - 1; group.cph = sh === 0 ? 0 : sh + group.ch - 1;
        if (group.cpw * group.cph * (scene.kind === "materials" ? 1 : nodes) > CACHE_LIMIT) { group.cpw = 0; group.cph = 0; }
      }
      // Chart materials whose every group caches the whole window: the filled path (bands). Otherwise the lazy window caches.
      if (scene.kind === "materials" && sw > 0 && groups.every((group) => group.cpw > 0)) {
        groups.forEach((group, g) => coverBand(g, group.cx0, group.cx0 + group.cpw, group.cy0, group.cph));
        filled = true;
        if (windowMaterial.length < sw * sh) windowMaterial = new Int32Array(sw * sh);
        // A ring of at least twice the window's rows keeps the rows of the previous display row's windows.
        if (ringRows < 2 * sh) {
          let rows = 1;
          while (rows < 2 * sh) rows *= 2;
          if (rows * W <= CACHE_LIMIT) { ringRows = rows; ring = new Float64Array(rows * W).fill(NaN); ringMaterial = new Int32Array(rows * W); ringRowId = new Int32Array(rows).fill(-1); }
        }
        ringOn = ringRows >= 2 * sh;
        return;
      }
      for (const group of groups) {
        const n = group.cpw * group.cph * (scene.kind === "materials" ? 1 : nodes);
        if (scene.kind === "materials") { if (group.cache.length < n || !(group.cache instanceof Int32Array)) group.cache = new Int32Array(n); group.cache.fill(-1, 0, n); }
        else { if (group.cache.length < n || !(group.cache instanceof Float64Array)) group.cache = new Float64Array(n); group.cache.fill(NaN, 0, n); }
      }
      radianceKernel = radianceKit && radianceKit.window() ? radianceKit : undefined;
    },
    site(x: number, y: number): number {
      // The window's site cache first (with the ring: the sites read in this window, which its lookup count needs too).
      const i = x - sx0, j = y - sy0, cached = i >= 0 && j >= 0 && i < sw && j < sh;
      if (cached) { const w = j * sw + i, v = siteCache[w]!; if (v === v) { if (ringOn || directOn) lastMaterial = windowMaterial[w]!; return v; } }
      return siteMiss(x, y, i, j, cached);
    },
    pilot(u: number, v: number): number {
      lookups++;
      return scene.kind === "materials" ? scene.materialAt(u, v) : scene.radianceAt(u, v, pilotNode);
    }
  };
}

/** #564: tile sides of the large-kernel expected signal: the in-focus signal E (3 channels) and the convolved sites. */
const LARGE_E_TILE = 64, LARGE_OUTPUT_TILE = 128;
/** #653: rows of an output tile computed together when one of them is first read (a divisor of LARGE_OUTPUT_TILE). */
const LARGE_OUTPUT_ROW_BLOCK = 8;

/**
 * #642, #653: whether the regrouped defocus (#612) costs less than the combined kernels for one render whose sites lie in a native
 * rectangle of w × h sites, `sites` of them read at most, counted in multiply-adds per spectral node (taps). The combined kernels
 * read (2R_c + 1)² taps of the pre-integrated spectral radiance per site (#653). The regrouped path computes the in-focus signal
 * at every site position of the in-focus rows the render reads: the rectangle widened by the disc radius R = R_c − R_f, plus the
 * tiles' rounding across (whole 128-site output tiles over 64-site in-focus tiles: at most 128 + 64, taken as 192) and the
 * output row blocks' rounding down (8 rows); each position takes (2R_f + 1)² taps, its three channel responses and about 8 for
 * its share of the pre-integrated radiance and the uniform-window tables (measured: within 10 % of the fitted cost for R_f of 2,
 * 3 and 4). The disc by runs then costs about 12R + 2 reads per output, and its prefix sums 3, without the nodes, over the output
 * tiles' columns and the row blocks. A render is counted on its own (tiles an earlier render computed count again), so the choice
 * depends only on the request and the render, never on what came before.
 */
export function regroupedDefocusCheaper(w: number, h: number, sites: number, combinedRadius: number, inFocusRadius: number, nodes: number): boolean {
  const R = combinedRadius - inFocusRadius, block = LARGE_OUTPUT_ROW_BLOCK;
  const inFocus = (w + 2 * R + 192) * (h + 2 * R + block) * ((2 * inFocusRadius + 1) ** 2 + 3 + 8);
  const disc = (w + LARGE_OUTPUT_TILE) * (h + block) * (12 * R + 5) / nodes;
  return inFocus + disc < Math.min(sites, w * h) * (2 * combinedRadius + 1) ** 2;
}
/** Bytes kept per input for each of the two tile caches (least recently used first; a dropped tile is recomputed with the same bits). */
const LARGE_CACHE_BYTES = 32 * 1048576;

/** Per input object: the in-focus tiles, the convolved lattice and the scene lookups made so far (shared by the renders of the input). */
interface LargeKernelState { lattice: SiteKernelRunsLattice; lookups: number }
const LARGE_PREPARED = new WeakMap<DisplayViewExpectedSignalInput, LargeKernelState>();

/**
 * #564: the expected signal with a defocus kernel D above the direct radius. Defocus of a plane is space-invariant and
 * wavelength-independent, so it commutes with the spectral and query-offset sums and with the diffraction kernels:
 *   μ_c(x) = Σ_o w_o Σ_λ A_c(λ) Σ_t (K_λ ∗ D)(t)·L(p_o(x) − t, λ) = Σ_s D(s)·E_c(x − s),
 * with E_c(x) = Σ_o w_o Σ_λ A_c(λ) Σ_t K_λ(t)·L(p_o(x) − t, λ) the in-focus expected electrons of channel c at site position x
 * (the same sum as `kernelSite`, on the lattice formula), so the disc is applied once per channel on the native site lattice
 * instead of once per spectral node and lattice group. E is computed in fixed 64-site tiles (all three channels), and D ⊛ E_c
 * by runs in fixed 128-site tiles, each site taking its own channel: every value depends only on the site, so regions and parts
 * are bit-identical to the whole frame. The tiles are kept per input object, across its renders. #653: both compute only the
 * rows a render reads (output rows in fixed blocks of 8, in-focus rows one by one; see site-kernel-runs.ts, "Rows on demand"),
 * so a band of rows costs its rows and the disc's reach, not whole tiles.
 *
 * Diagnostics: `lookups` counts the scene lookups this signal's calls caused (tiles computed for it; a tile an earlier render of
 * the input computed costs none). `uniformMaterial` is −1 and nothing is tracked or marked, as for radiance scenes.
 */
function createLargeKernelSignal(input: DisplayViewExpectedSignalInput): DisplayViewExpectedSignal {
  if (!input.kernels || !input.largeKernel) throw new InvalidConfigurationError("The large-kernel expected signal needs the in-focus kernels.");
  let state = LARGE_PREPARED.get(input);
  if (!state) { state = prepareLargeKernel(input); LARGE_PREPARED.set(input, state); }
  const prepared = state, start = prepared.lookups, channelAt = input.channelAt, scene = input.scene, nodes = input.wavelengthsNm.length;
  const pilotNode = input.wavelengthsNm[Math.floor(nodes / 2)]!;
  let pilots = 0;
  return {
    get lookups(): number { return prepared.lookups - start + pilots; },
    get uniformMaterial(): number { return -1; },
    get tracksMaterial(): boolean { return false; },
    get cachesSites(): boolean { return false; },
    get marksReads(): boolean { return false; },
    markReads(): void { /* nothing is marked: marksReads is false */ },
    window(): void { /* the tiles are fixed and kept per input; a window changes nothing */ },
    site(x: number, y: number): number { return prepared.lattice.valueAt(channelAt(x, y), x, y); },
    pilot(u: number, v: number): number {
      pilots++;
      return scene.kind === "materials" ? scene.materialAt(u, v) : scene.radianceAt(u, v, pilotNode);
    }
  };
}

/**
 * Which sites of a row hold channel c, from the CFA's 2 × 2 period (`channelAt` read once at x, y ∈ {0, 1}; columns start at even
 * positions): the returned function gives channel c's pattern for rows counted from row y0.
 */
export function cfaRowPatterns(channelAt: (x: number, y: number) => number): (c: number, y0?: number) => SiteKernelRunsRowPattern {
  const phase = [0, 1].map((py) => [0, 1].map((px) => channelAt(px, py)));
  return (c, y0 = 0) => (row) => {
    const p = phase[(y0 + row) & 1]!, even = p[0] === c, odd = p[1] === c;
    return even && odd ? { start: 0, step: 1 } : even ? { start: 0, step: 2 } : odd ? { start: 1, step: 2 } : null;
  };
}

function prepareLargeKernel(input: DisplayViewExpectedSignalInput): LargeKernelState {
  const W = input.nativeWidth, H = input.nativeHeight, g = 2 / input.outputWidth, nodes = input.wavelengthsNm.length, R = input.kernels!.radius;
  const tables = displayViewSignalTables(input), { spectra, groups } = tables, scene = input.scene, acc = createMaterialSums(nodes, spectra);
  const A = input.electronsPerRadiance, size = 2 * R + 1;
  const state = { lookups: 0 } as LargeKernelState;
  const latticeU = (group: GroupTables, p: number): number => (group.fx === 0 ? (p + 0.5 - W / 2) * g : (p + 0.5 + group.fx - W / 2) * g);
  const latticeV = (group: GroupTables, q: number): number => (group.fy === 0 ? -(q + 0.5 - H / 2) * g : -(q + 0.5 + group.fy - H / 2) * g);
  const preintegrated = scene.kind === "materials" && input.inFocusPerTap === true;
  const fill = preintegrated ? spectralRadianceFill(input, tables) : undefined;
  /**
   * #653, `inFocusPerTap` with chart materials: rows [r0, r1) of the in-focus tile at (x0, y0), all three channels, from the
   * pre-integrated spectral radiance B of the positions the rows' kernels reach (computed for the rows, see spectralRadianceFill):
   * S(x)[n] = Σ_t K_n(t)·B(x − t)[n] once per site (no channel response), then E_c(x) = Σ_n A_c(λ_n)·S(x)[n] for each channel. A site
   * whose (2R + 1)² positions all read one material m (summed-area tables of the positions' flags, not a scan) takes
   * S(x)[n] = L_m(λ_n)·Σ_o w_o·Σ_t K_n(t). The same sum as the per-tap one (#612), in another order.
   */
  function preintegratedRows(out: Float64Array[], x0: number, y0: number, T: number, r0: number, r1: number): void {
    const rows = r1 - r0, bw = T + 2 * R, bh = rows + 2 * R, K = tables.nodeTaps, KW = tables.weightedTapSums;
    const B = new Float64Array(bw * bh * nodes), flags = new Int32Array(bw * bh);
    state.lookups += fill!(x0 - R, y0 + r0 - R, bw, bh, B, flags);
    // Summed-area tables over the positions: mixed positions, and changes from the left and upper neighbours.
    const S1 = bw + 1, mixed = new Int32Array((bh + 1) * S1), left = new Int32Array((bh + 1) * S1), up = new Int32Array((bh + 1) * S1);
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
      const f = flags[j * bw + i]!, a = (j + 1) * S1 + i + 1, b = j * S1 + i + 1, c = (j + 1) * S1 + i, d = j * S1 + i;
      mixed[a] = mixed[b]! + mixed[c]! - mixed[d]! + (f < 0 ? 1 : 0);
      left[a] = left[b]! + left[c]! - left[d]! + (i > 0 && flags[j * bw + i - 1] !== f ? 1 : 0);
      up[a] = up[b]! + up[c]! - up[d]! + (j > 0 && flags[(j - 1) * bw + i] !== f ? 1 : 0);
    }
    const rect = (sat: Int32Array, i0: number, j0: number, i1: number, j1: number): number => sat[j1 * S1 + i1]! - sat[j0 * S1 + i1]! - sat[j1 * S1 + i0]! + sat[j0 * S1 + i0]!;
    const S = new Float64Array(nodes), e0 = out[0]!, e1 = out[1]!, e2 = out[2]!, a0 = A[0]!, a1 = A[1]!, a2 = A[2]!;
    for (let y = 0; y < rows; y++) for (let x = 0; x < T; x++) {
      // Site (x, y) of the rows reads positions [x, x + 2R] × [y, y + 2R] of B.
      if (rect(mixed, x, y, x + size, y + size) === 0 && rect(left, x + 1, y, x + size, y + size) === 0 && rect(up, x, y + 1, x + size, y + size) === 0) {
        const L = spectra[flags[y * bw + x]!]!;
        for (let n = 0; n < nodes; n++) S[n] = L[n]! * KW[n]!;
      } else {
        S.fill(0);
        // Taps in row-major order of their positions: position (x + i, y + j) is tap (tu, tv) = (R − i, R − j).
        for (let j = 0; j < size; j++) for (let i = 0, b = ((y + j) * bw + x) * nodes, k = ((size - 1 - j) * size + size - 1) * nodes; i < size; i++, b += nodes, k -= nodes)
          for (let n = 0; n < nodes; n++) S[n] = S[n]! + K[k + n]! * B[b + n]!;
      }
      let v0 = 0, v1 = 0, v2 = 0;
      for (let n = 0; n < nodes; n++) { const v = S[n]!; v0 += a0[n]! * v; v1 += a1[n]! * v; v2 += a2[n]! * v; }
      const o = (r0 + y) * T + x;
      e0[o] = v0; e1[o] = v1; e2[o] = v2;
    }
  }
  /** E_c of rows [r0, r1) of the native site positions [x0, x0 + T) × [y0, y0 + T), all three channels: kernelSite's sum, each group's lattice read once. */
  function inFocusRows(out: Float64Array[], x0: number, y0: number, T: number, r0: number, r1: number): void {
    if (preintegrated) { preintegratedRows(out, x0, y0, T, r0, r1); return; }
    const rows = r1 - r0;
    for (const group of groups) {
      const cw = group.cw, ch = group.ch, gw = T + cw - 1, gh = rows + ch - 1, p0 = x0 + group.minIx - R, q0 = y0 + r0 + group.minIy - R;
      if (scene.kind === "materials") {
        const material = new Int32Array(gw * gh);
        for (let j = 0; j < gh; j++) { const v = latticeV(group, q0 + j); for (let i = 0; i < gw; i++) material[j * gw + i] = scene.materialAt(latticeU(group, p0 + i), v); }
        state.lookups += gw * gh;
        for (let c = 0; c < 3; c++) {
          const k = group.nodeKernels[c]!, e = out[c]!;
          for (let y = 0; y < rows; y++) for (let x = 0; x < T; x++) {
            // Each group's part of the site, integrated from its taps' material spectra (MaterialSums).
            acc.reset();
            for (let dy = 0; dy < ch; dy++) for (let dx = 0; dx < cw; dx++) acc.add(material[(y + dy) * gw + x + dx]!, k, (dy * cw + dx) * nodes);
            e[(r0 + y) * T + x] = e[(r0 + y) * T + x]! + acc.value();
          }
        }
      } else {
        const radiance = new Float64Array(gw * gh * nodes), spectrum = new Float64Array(nodes), spectrumAt = radianceSpectrum(scene, input.wavelengthsNm);
        for (let j = 0; j < gh; j++) {
          const v = latticeV(group, q0 + j);
          for (let i = 0; i < gw; i++) {
            const u = latticeU(group, p0 + i);
            spectrumAt(u, v, spectrum);
            radiance.set(spectrum, (j * gw + i) * nodes);
          }
        }
        state.lookups += gw * gh * nodes;
        for (let c = 0; c < 3; c++) {
          const e = out[c]!;
          for (let y = 0; y < rows; y++) for (let x = 0; x < T; x++) {
            let sum = 0;
            for (let dy = 0; dy < ch; dy++) for (let dx = 0; dx < cw; dx++) {
              const r = ((y + dy) * gw + x + dx) * nodes;
              for (let n = 0; n < nodes; n++) sum += group.perNode[n]![c]![dy * cw + dx]! * radiance[r + n]!;
            }
            e[(r0 + y) * T + x] = e[(r0 + y) * T + x]! + sum;
          }
        }
      }
    }
  }
  // At least the in-focus tiles one output tile's source spans plus one more row of them, so the next output tile of a row
  // reuses them (about 37 MiB at radius 512); otherwise the byte budget.
  const span = Math.ceil((LARGE_OUTPUT_TILE + 2 * input.largeKernel!.radius) / LARGE_E_TILE) + 1;
  /** #653: an in-focus tile's three channels and which of its rows are computed (rows on demand; a row's values do not depend on the others). */
  interface InFocusTile { values: Float64Array[]; done: Uint8Array; missing: number }
  const inFocus = new Map<number, InFocusTile>(), inFocusCapacity = Math.max(span * (span + 1), Math.floor(LARGE_CACHE_BYTES / (3 * LARGE_E_TILE * LARGE_E_TILE * 8)));
  /** In-focus tile (tx, ty) with its rows [r0, r1) computed (runs of missing rows). */
  function inFocusRowsAt(tx: number, ty: number, r0: number, r1: number): Float64Array[] {
    const T = LARGE_E_TILE, key = (ty + 1048576) * 2097152 + tx + 1048576;
    let tile = inFocus.get(key);
    if (tile) { inFocus.delete(key); inFocus.set(key, tile); }
    else {
      tile = { values: [0, 1, 2].map(() => new Float64Array(T * T)), done: new Uint8Array(T), missing: T };
      inFocus.set(key, tile);
      if (inFocus.size > inFocusCapacity) inFocus.delete(inFocus.keys().next().value!);
    }
    if (tile.missing > 0) for (let r = r0; r < r1;) {
      if (tile.done[r]) { r++; continue; }
      let end = r + 1;
      while (end < r1 && !tile.done[end]) end++;
      inFocusRows(tile.values, tx * T, ty * T, T, r, end);
      tile.done.fill(1, r, end); tile.missing -= end - r;
      r = end;
    }
    return tile.values;
  }
  // Which sites of a tile row hold channel c: the CFA's 2 × 2 period, from channelAt (tile origins are even).
  const patternOf = cfaRowPatterns(input.channelAt), patterns = [0, 1, 2].map((c) => patternOf(c));
  // #653: output rows on demand, in fixed blocks of LARGE_OUTPUT_ROW_BLOCK rows; the in-focus rows they read are computed on demand too.
  state.lattice = createSiteKernelRunsLattice({ runs: input.largeKernel!, tile: LARGE_OUTPUT_TILE, rowBlock: LARGE_OUTPUT_ROW_BLOCK, fields: 3, capacityBytes: LARGE_CACHE_BYTES, ...(input.kernelKit ? { kernelKit: input.kernelKit } : {}),
    pattern: (c) => patterns[c], source: (x0, y0, width, height) => (c: number): Float64Array => {
      // Copied from the in-focus tiles the rectangle overlaps, tile by tile, row segment by row segment (the values are copies).
      const samples = new Float64Array(width * height), T = LARGE_E_TILE;
      for (let ty = Math.floor(y0 / T); ty * T < y0 + height; ty++) for (let tx = Math.floor(x0 / T); tx * T < x0 + width; tx++) {
        const ax = Math.max(x0, tx * T), bx = Math.min(x0 + width, (tx + 1) * T), ay = Math.max(y0, ty * T), by = Math.min(y0 + height, (ty + 1) * T);
        const tile = inFocusRowsAt(tx, ty, ay - ty * T, by - ty * T)[c]!;
        for (let y = ay; y < by; y++) samples.set(tile.subarray((y - ty * T) * T + ax - tx * T, (y - ty * T) * T + bx - tx * T), (y - y0) * width + ax - x0);
      }
      return samples;
    } });
  return state;
}
