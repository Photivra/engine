// SPDX-License-Identifier: Apache-2.0

/**
 * The layered sum of #652 (layered chart scenes): the spectral radiance each site lattice point receives from several
 * opaque, fronto-parallel surfaces at different depths seen through a thin lens, with occlusion in both directions, and the
 * display view's expected signal built on it. The capture's provider (`layered-scene-provider.ts`) reads the same lattice
 * values, so capture and view form the same sum.
 *
 * Model (geometric optics, a thin lens focused at s; distributed ray tracing's thin-lens camera: Cook, Porter and Carpenter,
 * "Distributed ray tracing", SIGGRAPH 1984; Pharr, Jakob and Humphreys, Physically Based Rendering, 4th ed., §5.2.3, free
 * online; survey: Barsky and Kosloff, "Algorithms for rendering depth of field effects in computer graphics", 2008). The ray
 * through image point p and pupil point P (pupil-radius units, native axes) meets the surface at depth d at p − ρ_d·P on the
 * site lattice, with ρ_d = σ·c_d/2 the signed blur radius (c_d = f²·|s − d|/(N·d·(s − f)), `calculateDefocusCircle`, in sites;
 * σ = +1 behind the focus plane, −1 in front of it): frame units are angles, so the chief ray's point is the same lattice point
 * at every depth. The irradiance at p is the mean over the pupil of the radiance of the first surface each ray meets.
 *
 * Evaluation on the lattice. Surface k's defocus kernel D_k (the disc of `createDefocusDiscSiteKernel`, a shaped kernel, or a
 * cat's-eye zone's kernel: the PSF on the site lattice, light from s landing at s + t with weight D_k(t)) stands for the pupil:
 * tap t is the pupil region P ∈ cell(t)/ρ_k (the whole pupil for a kernel of radius 0). The spectral radiance at lattice point p is
 *   S(p)[n] = Σ_k Σ_t D_k(t)·V_k(p, t)·L_k(p − t)[n],
 * with V_k(p, t) the share of tap t's pupil region whose rays hit surface k (inside its rectangle; the far surface has none)
 * and pass every nearer card (a rectangle test per card, since cards are axis-aligned rectangles). V is 0 or 1 when the
 * region's ray boxes are inside or outside the rectangles. Otherwise the region is integrated in rows of Py: along a row the
 * open part is exact (the pupil's chord, minus or within each rectangle's interval in Px, since each card edge is a line of
 * constant Px or Py in the pupil); the rows are split at every card edge's Py, so within a segment only the chord changes, and
 * there are n rows per site of the widest footprint the region's rays have on a card they cross, at least n per region
 * (n = `occlusionSamples`: 4 fast, 16 full; midpoints, each row weighted by its height). The fast and full counts differ by more
 * than the equivalence tolerance, so both are kept (the 2.27.0 plan's decision 4). The ray map is the aberration-free
 * linear one at every surface (with a shaped kernel, V is the share of the disc's rays in the tap's region).
 *
 * - A lattice point whose rays all reach one surface (no card edge within any surface's blur, `surfaceOf`) has V = 1 on that
 *   surface and 0 elsewhere: S is that surface's single-plane sum. A site whose lattice points all see one surface takes that
 *   surface's existing single-plane path (`createDisplayViewExpectedSignal` of its `signalInput`), so a scene of one surface is
 *   today's render bit for bit; other sites ("edge sites") take the sum above.
 * - Sites read S on each lattice group (a fractional query offset) as the expected signal does: μ_c(x) = Σ_o w_o Σ_n A_c(λ_n)·
 *   Σ_s K_n(s)·S(x + o − s)[n], with K_n each node's diffraction kernel (a unit tap without diffraction), the "diffraction
 *   convolved with the disc" approximation of the single-plane path applied per layer.
 *
 * Caches (rule 1 of the 2.27.0 plan). Spectral lattice tiles (`spectral-lattice-tiles.ts`) hold, per surface and lattice group,
 * each lattice point's spectral radiance L_k at the nodes, and per lattice group S at the nodes: spectra at lattice points,
 * never a channel response summed over the spectrum, nothing keyed by material or level. Every site integrates its spectra
 * against its own channel response when it is read. Every value depends only on its lattice point, so regions and parts
 * equal the whole view bit for bit and tiles dropped and recomputed have the same bits.
 *
 * Cost (2.30.0, #807; docs/LAYERED_SCENES.md). A whole-frame view at 384 or 768 px reads nearly every native site, so its cost is that
 * of the frame: the sites that see one surface (most of them) take that surface's single-plane input by runs (about O(R) per site), and
 * the edge sites take the sum, about O(R) kernel rows per lattice point and surface in bands about 2R sites wide along each card edge.
 * The view's sum is filled in tiles of 8 lattice points a side, so a cluster of sites the view reads (a sampled real pixel and its demosaic
 * neighbors) computes few points it does not read; #848 (2.31.0): the capture and the ideal reference, which read whole rows of a region,
 * keep the surface tiles' side (`rows`), since at 8 each block of the sum reads the surfaces' tiles over its kernel reach again.
 *
 * Modules (2.29.0, group L0: a split without a change of bits, pinned by test/layered-scene-seams.test.ts). Each holds one
 * part of the sum and states the interface the later layered groups extend:
 * - `layered-lattice-geometry.ts`: lattice groups (opaque lattice-frame handles), a lattice point's frame point and field
 *   factor (`framePoint`), each card's edges near a lattice point as half-planes (`edges`, axis-aligned today), the surface a
 *   point sees alone, the chief ray's surface;
 * - `layered-surface-radiance.ts`: a surface's spectral radiance at a frame point (`radiance`);
 * - `layered-visibility.ts`: the open Px intervals of a pupil row (`rowIntervals`), the rows' breaks and V_k (`share`);
 * - `layered-edge-sum.ts`: the kernel checks and the edge bound, and S at a lattice point (`sumAt`) over each surface's
 *   kernel groups `{ nodes, kernel }` (one today);
 * - this module: the validation (in its 2.28.0 order), the tiles (the surface tiles apply the field factor), the diffraction
 *   that follows the sum, the single-surface delegation and the display view's signal. Its exports are unchanged; the
 *   lattice gains `parts` (the four modules' objects), its input extends the geometry's and the radiance's inputs and takes
 *   optional `kernelGroups`, and a layer's kernel may say it is `shaped`.
 *
 * Camera motion (#746, group LM). A camera rotation about the entrance pupil has no parallax: frame units are angles, so every
 * surface moves together and the rotation is a change of the lattice's direction map at each instant (the lens map's
 * `timeDependent`, `layered-lattice-geometry.ts`). Each temporal midpoint t is one layered sum on the lattice frames (fx, fy, t),
 * the tiles keyed by group and so by instant, and a site's value is the mean over its midpoints:
 *   μ_c(x) = (1/T) Σ_t Σ_o w_o Σ_n A_c(λ_n)·S_t(x + o)[n],
 * the capture environment's own temporal sum (each midpoint a still camera, as #548's image-space path takes it). `motion.handheld`
 * (hand shake) is a sampled rotation and takes the same path.
 * - Global shutter: every site reads the same T midpoints (`instants`): T sums per frame.
 * - Rolling shutter (`instantsOfRow`): each native row has its own midpoints; every lattice point a site reads (its query offsets
 *   and the diffraction taps) is read at the site's instants, as the single-plane path reads every kernel tap at them (#640). The
 *   fast and full methods alike take every row at its own instants (no row bands on layered scenes, 2.29.0:
 *   bands measured 0.18 code RMS against every row at about 1.1× less time). The frames of the rows read last are kept (their groups live, their tiles cached); a row
 *   frame dropped releases its groups (`releaseGroup`), so a render may read far more frames than the 4096 live groups.
 * - Every site of a moving camera takes the layered sum: a surface's single-plane input (`signalInput`) has no motion, so it is not
 *   read (a site that sees one surface gets that surface's single-plane sum within rounding all the same). `siteSurface` takes a
 *   group, so it answers at that group's instant.
 * - Tiles (#746): a moving lattice keeps 8-site tiles filled row by row (a still one 32-site tiles, filled whole), so a row frame
 *   allocates and fills only the rows its sites reach; the bytes stay within `capacityBytes`.
 * - The pilot (a classifier of the scene at a raster point, for the view's sampling only) is the chief ray's surface and its
 *   material through the lens map at the first, middle and last midpoint of the point's row; a point that sees different
 *   surfaces or materials there is NaN (never uniform). A radiance surface's material is −1.
 * `motion.subject` stays refused with layered scenes (which surface moves is not defined by the request).
 *
 * Field zones of the PSF that follows the sum (#741, group LC). `diffraction.zones` gives each lattice point's spectral nodes the
 * kernels of its field zone (the zone of its native position, clamped to the raster), instead of `diffraction.perNode` for the
 * whole frame: zone-centre kernels on fast requests, zones of one site on full ones. Zones whose kernels all equal `perNode`
 * give the unzoned values bit for bit.
 */

import { fail } from "./layered-input.js";
import { createDisplayViewExpectedSignal, type DisplayViewExpectedSignal, type DisplayViewExpectedSignalInput, type DisplayViewQueryOffset,
  type DisplayViewScene } from "./expected-signal.js";
import type { SiteKernelFieldZones } from "./diffraction-provider.js";
import { createSpectralLatticeRowSumTiles, createSpectralLatticeTiles, type SpectralLatticeRowSumTiles, type SpectralLatticeTiles } from "./spectral-lattice-tiles.js";
import { LAYERED_LATTICE_GROUP_LIMIT, createLayeredLatticeGeometry, type LayeredFramePoint, type LayeredGeometryInput, type LayeredLatticeFrame,
  type LayeredLatticeGeometry } from "./layered-lattice-geometry.js";
import { createLayeredSurfaceRadiance, type LayeredSurfaceRadiance, type LayeredSurfaceRadianceInput } from "./layered-surface-radiance.js";
import { createLayeredVisibility, type LayeredVisibility } from "./layered-visibility.js";
import { LAYERED_EDGE_MAXIMUM_KERNEL_RADIUS_SITES, checkLayeredKernelGroups, checkLayeredSurfaceKernel, createLayeredEdgeSum, layeredKernelGroups, type LayeredEdgeSum,
  type LayeredKernelGroup, type LayeredLayerKernel } from "./layered-edge-sum.js";

export { LAYERED_EDGE_MAXIMUM_KERNEL_RADIUS_SITES };

/** Occlusion rows per site of a pupil region's widest footprint: the fast and full methods (registry entry `scene.layers/occlusion-samples`). */
export const LAYERED_OCCLUSION_SAMPLES = /* @__PURE__ */ Object.freeze({ fast: 4, full: 16 });
/** One surface of the sum, nearest first. */
export interface LayeredSceneLayer {
  /** The surface's rectangle in frame units (u right, v up); null for the far surface (the last), which has no edge. */
  rect: { u0: number; v0: number; u1: number; v1: number } | null;
  /** Signed blur radius ρ = σ·c/2 in sites (+ behind the focus plane): the ray map's scale at this depth. */
  blurRadiusSites: number;
  /** The surface's scene at the spectral nodes, in frame units (its print continues beyond its rectangle). */
  scene: DisplayViewScene;
  /** Its defocus kernel on the site lattice, (2R + 1)² row-major weights (the PSF), or null in focus (a unit tap); `shaped` for a shaped kernel. */
  kernel: LayeredLayerKernel | null;
  /** The cat's eye: field zones whose kernels (radius `kernel.radius`) replace `kernel` per lattice point. */
  zones?: SiteKernelFieldZones;
  /**
   * The surface's single-plane expected-signal input (its scene and always `kernels`, so it reads the lattice formula), for the sites
   * that see this surface only: each node's diffraction kernel (or a unit tap) and, out of focus, the surface's kernel as runs after the
   * in-focus signal (`largeKernel` with `inFocusPerTap`; #807, 2.30.0: the combined taps of 2.29.0, the same sum regrouped).
   * Omitted (or with `zones`): those sites take the layered sum too.
   */
  signalInput?: DisplayViewExpectedSignalInput;
}

/**
 * #741 (group LC): the field zones of the PSF that follows the layered sum. Zone (zx, zy) holds the lattice points whose native
 * position (their lattice index, clamped to the raster) lies in [zx·size, (zx + 1)·size) × [zy·size, (zy + 1)·size).
 */
export interface LayeredDiffractionZones {
  /** Zone side in native sites. */
  size: number;
  columns: number;
  rows: number;
  /** Each spectral node's kernel of zone zy·columns + zx, (2R + 1)² row-major with R the diffraction radius (called once per zone while it is kept). */
  kernelsOf(zone: number): readonly Float64Array[];
}

/**
 * The lattice's input: the geometry's (`layered-lattice-geometry.ts`: raster and output width) and the radiance's
 * (`layered-surface-radiance.ts`: spectral nodes), so that the groups that own those modules add their inputs there.
 */
export interface LayeredSceneLatticeInput extends LayeredGeometryInput, LayeredSurfaceRadianceInput {
  layers: readonly LayeredSceneLayer[];
  /**
   * Each node's in-focus diffraction kernel (the PSF that follows the sum), (2R + 1)² row-major; omitted without one. With `zones`
   * (#741) each lattice point takes its field zone's kernels instead; `perNode` must still be given (the axis zone's, say).
   */
  diffraction?: { radius: number; perNode: readonly Float64Array[]; zones?: LayeredDiffractionZones | undefined };
  /** Occlusion rows per site of footprint ({@link LAYERED_OCCLUSION_SAMPLES}), 1 to 32. */
  occlusionSamples: number;
  /** Bytes the spectral tiles may hold in all. Default 64 MiB. */
  capacityBytes?: number;
  /**
   * #848 (2.31.0): true when the sum S is read in whole rows of a region (the capture and the ideal reference): S in the surface tiles'
   * side (2.29.0's), so a block of S reads the surfaces' tiles over its kernel reach once for 32 × 32 points, not 8 × 8. Default false:
   * a display view's small clusters of sites, S in tiles of 8 points a side (#807). The same bits either way.
   */
  rows?: boolean | undefined;
  /**
   * Per surface, its kernel groups (`layered-edge-sum.ts`): each covers spectral nodes [from, to), together [0, N) in order,
   * each of radius at most the layer's `kernel` radius (the geometry's reach and the edge bound are taken from that kernel).
   * Default: one group over all nodes with the layer's `kernel` (and `zones`), {@link layeredKernelGroups}. The single-surface
   * delegation (`signalInput`) does not read them.
   */
  kernelGroups?: readonly (readonly LayeredKernelGroup[])[];
}

/** The layered sum on the site lattice, shared by the view's signal and the capture's provider. */
export interface LayeredSceneLattice {
  readonly nodes: number;
  /** The lattice group of a fractional shift (fx, fy) in [0, 1) at an instant (#746; default 0), registered on first use. */
  groupOf(fx: number, fy: number, instant?: number): number;
  /** #746: frees a group that is no longer read (`layered-lattice-geometry.ts`). */
  releaseGroup(group: number): void;
  /** The live groups' frames by slot. */
  readonly groups: readonly (LayeredLatticeFrame | undefined)[];
  /**
   * The spectral radiance reaching lattice point (p, q) of a group, after each node's diffraction kernel: Σ_s K_n(s)·S(p − s)[n]
   * at each node, into `out`. The same bits for the same point, whatever was read before. With `ahead` (#888), the tiles of S also
   * fill up to `ahead` rows below the point's row (within the tile), for the sites that will read them.
   */
  spectrumAt(group: number, p: number, q: number, out: Float64Array, ahead?: number): void;
  /**
   * The surface every lattice point within `reach` sites of the native site (x, y) sees alone at the group's instant, or −1 when
   * some of them see a card edge (conservative: −1 can also mean one surface).
   */
  siteSurface(group: number, x: number, y: number, reach: number): number;
  /** The surface whose rays reach lattice point (p, q) of a group alone, or −1 at an edge. */
  surfaceOf(group: number, p: number, q: number): number;
  /** Frame point of lattice point (p, q) of a group (the facade's lattice formula). */
  latticeU(group: number, p: number): number;
  latticeV(group: number, q: number): number;
  /** The first surface along the chief ray of frame point (u, v), and its material there (or −1 for a radiance scene). */
  chiefSurface(u: number, v: number): { surface: number; material: number };
  /** Scene lookups so far (material lookups, or radiance lookups per node). */
  readonly lookups: number;
  /** Lattice points whose S was computed as an edge point (diagnostics). */
  readonly edgePoints: number;
  readonly tiles: { surfaces: SpectralLatticeRowSumTiles; sum: SpectralLatticeTiles };
  /** The modules the sum is built from (2.29.0, group L0), for the later groups and the module tests. */
  readonly parts: { geometry: LayeredLatticeGeometry; radiance: LayeredSurfaceRadiance; visibility: LayeredVisibility; edgeSum: LayeredEdgeSum };
}

/** The lattice's input breaks an invariant the facade keeps (an internal error: the input is built by `layered-scene-setup.ts`). */
const BAD = "Layered scene: invalid input.";
/**
 * Tile side of a still lattice, and (#746) of a moving camera's: a frame per instant multiplies the tiles a row reads by the
 * midpoints, so smaller tiles keep each frame's allocation to the rows it reads. The surface tiles' row sums take blocks of a
 * quarter of a tile row (`spectral-lattice-tiles.ts`, `createSpectralLatticeRowSumTiles`).
 */
const STILL_TILE = 32, MOVING_TILE = 8, LEAST_CHUNK = 16;
/**
 * #807 (2.30.0): tile side of the display view's sum S, still or moving. The view reads sites in small clusters (a sampled real pixel and
 * its demosaic neighbors), so a row of S is filled 8 points at a time rather than 32 (each value depends only on its point: the same bits).
 * A lattice built with `rows` (#848) keeps the surface tiles' side.
 */
const SUM_TILE = 8;
const GROUP_TOLERANCE = 1e-9;
/**
 * Slot spacing of the per-surface tile keys: group handle generation·L + slot (L = this) has key (generation·K + k)·L + slot for
 * surface k of K, so a released slot's next group never meets its tiles (k·L + group while no group was released, as in 2.28.0).
 */
const SURFACE_KEYS = LAYERED_LATTICE_GROUP_LIMIT;
/** #741: field zones' kernels kept at once. */
const ZONE_KERNELS_KEPT = 64;

/** Internal: builds the layered sum (see the module comment). Fails for an invalid layer list or a kernel that is too large. */
export function createLayeredSceneLattice(input: LayeredSceneLatticeInput): LayeredSceneLattice {
  const { nativeWidth: W, nativeHeight: H, wavelengthsNm, layers } = input, N = wavelengthsNm.length;
  if (!(Number.isInteger(W) && W > 0 && Number.isInteger(H) && H > 0 && input.outputWidth > 0)) fail(BAD);
  if (!Array.isArray(layers) || layers.length < 1) fail(BAD);
  const K = layers.length;
  layers.forEach((layer, k) => {
    if ((layer.rect === null) !== (k === K - 1)) fail(BAD);
    if (!Number.isFinite(layer.blurRadiusSites)) fail(BAD);
    checkLayeredSurfaceKernel(layer, K);
    if (layer.scene.kind === "materials" && layer.scene.whiteRadiance.length !== N) fail(BAD);
  });
  const samples = input.occlusionSamples;
  if (!Number.isInteger(samples) || samples < 1 || samples > 32) fail(BAD);
  const diffraction = input.diffraction, Rd = diffraction ? diffraction.radius : 0, zones = diffraction?.zones;
  const kernelsValid = (perNode: readonly Float64Array[]): boolean => perNode.length === N && perNode.every((k) => k.length === (2 * Rd + 1) ** 2);
  if (diffraction && !kernelsValid(diffraction.perNode)) fail(BAD);
  if (zones && !([zones.size, zones.columns, zones.rows].every((v) => Number.isInteger(v) && v > 0) && typeof zones.kernelsOf === "function")) fail(BAD);
  const kernelGroups = input.kernelGroups ?? layeredKernelGroups(layers, W, H, N);
  checkLayeredKernelGroups(kernelGroups, layers, N);
  const geometry = createLayeredLatticeGeometry(input), radiance = createLayeredSurfaceRadiance(input);
  const TILE = geometry.timeDependent ? MOVING_TILE : STILL_TILE, ROW_SUM_BLOCK = TILE / 4, ST = input.rows ? TILE : SUM_TILE;
  const capacity = input.capacityBytes ?? 64 * 1024 * 1024;
  // Surface radiance at the nodes per lattice point (key: surface, group), times the point's field factor (1 today: the
  // radiance's own bits); a factor of 0 leaves the point's zeros without reading the scene. The tiles keep their rows' block
  // and row sums for the edge sum's runs (2.29.0, #749).
  const point: LayeredFramePoint = { u: 0, v: 0, factor: 1 };
  // Surface key (generation·K + k)·L + slot of group handle generation·L + slot (SURFACE_KEYS = L).
  const surfaceKey = (k: number, group: number): number => {
    if (group < SURFACE_KEYS) return k * SURFACE_KEYS + group;
    const slot = group % SURFACE_KEYS;
    return (((group - slot) / SURFACE_KEYS) * KC + k) * SURFACE_KEYS + slot;
  };
  // #888: the surface tiles hold the nodes in chunks of C, so that the store keeps the tiles of one band of the edge sum (32 lattice rows
  // over the width the largest kernel reads for a row of S: `bandTiles`). One chunk of all N nodes unless the spectral step is fine: C is
  // 107 nodes at the 512-site bound with the default 64 MiB. Each chunk's fill computes the point's whole spectrum, and the store does not keep
  // every chunk from one block to the next, so a store too small for chunks of LEAST_CHUNK nodes keeps one chunk. Chunk c of surface k has the key of surface k·chunks + c of K·chunks.
  const tileBytes = (n: number): number => 8 * n * TILE * (TILE + TILE / ROW_SUM_BLOCK + 1) + 2 * TILE;
  const bandTiles = STILL_TILE / TILE * (2 * Math.ceil(Math.max(...layers.map((l) => (l.kernel ? l.kernel.radius : 0))) / TILE) + 1);
  const fit = Math.floor((capacity / 2 / bandTiles - 2 * TILE) / (tileBytes(1) - 2 * TILE)), C = fit < LEAST_CHUNK ? N : Math.min(N, fit), chunks = Math.ceil(N / C), KC = K * chunks, whole = new Float64Array(N), surfaceBytes = Math.max(capacity / 2, tileBytes(C));
  const surfaceTiles = createSpectralLatticeRowSumTiles({ tile: TILE, nodes: C, block: ROW_SUM_BLOCK, capacityBytes: surfaceBytes, fill(key, x0, y0, width, height, out) {
    const slot = key % SURFACE_KEYS, rest = (key - slot) / SURFACE_KEYS, kc = rest % KC, group = ((rest - kc) / KC) * SURFACE_KEYS + slot, c = kc % chunks * C, k = Math.floor(kc / chunks);
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const at = (j * width + i) * C, factor = geometry.framePoint(group, x0 + i, y0 + j, point).factor;
      if (factor === 0) continue;
      // A chunk takes its nodes of the point's whole spectrum (the last chunk may hold fewer than C: the rest stay zero and are not read),
      // times the factor. In one chunk the radiance is written in place and a factor of 1 skips the product, as before chunks: no copy.
      const src = chunks > 1 ? whole : out, o = chunks > 1 ? 0 : at;
      radiance.radiance(k, point, src, o);
      if (chunks > 1 || factor !== 1) for (let n = 0; n < C && c + n < N; n++) out[at + n] = src[o + c + n]! * factor;
    }
  } });
  const floorDiv = (a: number): number => Math.floor(a / TILE), sumDiv = (a: number): number => Math.floor(a / ST);
  /**
   * Surface k's radiance at lattice point (p, q) of a group: the tile array and the offset of its first node. A still lattice fills
   * a tile whole when it is first read; #746: a moving camera's tiles row by row, since a rolling shutter's row frame reads only
   * the rows its sites reach (a tile's values do not depend on which rows were filled).
   */
  let lastSurfaceKey = -1, lastSTX = 0, lastSTY = 0, lastSRow = -1;
  const rowWise = geometry.timeDependent;
  let rowOut: Float64Array | undefined, rowChunk = 0, rowView: Float64Array = whole;
  const surfaces = { chunk: C, side: TILE, held: Math.floor(surfaceBytes / tileBytes(C)), tile: new Float64Array(0) as Float64Array, at(k: number, group: number, p: number, q: number, from = 0): number {
    const c = Math.floor(from / C), key = surfaceKey(k * chunks + c, group), tx = floorDiv(p), ty = floorDiv(q);
    if (key !== lastSurfaceKey || tx !== lastSTX || ty !== lastSTY || (rowWise && q !== lastSRow)) {
      const row = q - ty * TILE;
      surfaces.tile = rowWise ? surfaceTiles.rows(key, tx, ty, row, row + 1) : surfaceTiles.tileAt(key, tx, ty);
      lastSurfaceKey = key; lastSTX = tx; lastSTY = ty; lastSRow = q;
    }
    return ((q - ty * TILE) * TILE + p - tx * TILE - c) * C;
  }, rowSum(k: number, group: number, p0: number, p1: number, q: number, out: Float64Array, from: number, to: number): void {
    // The chunk's tile has its nodes from 0: a view of `out` from the chunk's first node (kept while `out` and the chunk stay).
    const c = Math.floor(from / C);
    if (out !== rowOut || c !== rowChunk) rowView = (rowOut = out).subarray((rowChunk = c) * C);
    surfaceTiles.rowSum(surfaceKey(k * chunks + c, group), p0, p1, q, rowView, from - c * C, to - c * C);
  } };
  const visibility = createLayeredVisibility({ geometry, occlusionSamples: samples });
  const edgeSum = createLayeredEdgeSum({ geometry, visibility, surfaces, kernelGroups, capacityBytes: capacity });
  const sumTiles = createSpectralLatticeTiles({ tile: ST, nodes: N, capacityBytes: Math.max(capacity / 2, ST * ST * N * 8 + ST), fill(group, x0, y0, width, height, out) {
    edgeSum.sumRows(group, x0, y0, width, height, out);
  } });
  const chief: LayeredFramePoint = { u: 0, v: 0, factor: 1 };
  // #741: the kernels of the field zones read last (least recently used first), each checked when it is first resolved.
  const zoneKernels = new Map<number, readonly Float64Array[]>();
  function kernelsAt(p: number, q: number): readonly Float64Array[] {
    if (!zones) return diffraction!.perNode;
    const zx = Math.min(zones.columns - 1, Math.floor(Math.min(W - 1, Math.max(0, p)) / zones.size)),
      zy = Math.min(zones.rows - 1, Math.floor(Math.min(H - 1, Math.max(0, q)) / zones.size)), zone = zy * zones.columns + zx;
    let kernels = zoneKernels.get(zone);
    if (kernels) { zoneKernels.delete(zone); zoneKernels.set(zone, kernels); return kernels; }
    kernels = zones.kernelsOf(zone);
    if (!kernelsValid(kernels)) fail(BAD);
    zoneKernels.set(zone, kernels);
    if (zoneKernels.size > ZONE_KERNELS_KEPT) zoneKernels.delete(zoneKernels.keys().next().value!);
    return kernels;
  }
  function spectrumAt(group: number, p: number, q: number, out: Float64Array, ahead = 0): void {
    if (!diffraction) {
      const tx = sumDiv(p), ty = sumDiv(q), row = q - ty * ST, tile = sumTiles.rows(group, tx, ty, row, Math.min(ST, row + 1 + ahead)), o = (row * ST + p - tx * ST) * N;
      for (let n = 0; n < N; n++) out[n] = tile[o + n]!;
      return;
    }
    const perNode = kernelsAt(p, q);
    out.fill(0);
    for (let sv = -Rd, s = 0; sv <= Rd; sv++) {
      const qq = q - sv, ty = sumDiv(qq), row = qq - ty * ST;
      for (let su = -Rd; su <= Rd; su++, s++) {
        const pp = p - su, tx = sumDiv(pp), tile = sumTiles.rows(group, tx, ty, row, Math.min(ST, row + 1 + ahead)), o = (row * ST + pp - tx * ST) * N;
        for (let n = 0; n < N; n++) out[n] = out[n]! + perNode[n]![s]! * tile[o + n]!;
      }
    }
  }
  return {
    nodes: N, groupOf: geometry.groupOf, releaseGroup: geometry.releaseGroup, groups: geometry.groups, spectrumAt, latticeU: geometry.latticeU, latticeV: geometry.latticeV,
    surfaceOf: geometry.surfaceOf, siteSurface: geometry.siteSurface,
    chiefSurface(u, v): { surface: number; material: number } {
      const surface = geometry.chiefSurface(u, v);
      chief.u = u; chief.v = v;
      return { surface, material: radiance.material(surface, chief) };
    },
    get lookups(): number { return radiance.lookups; },
    get edgePoints(): number { return edgeSum.edgePoints; },
    tiles: { surfaces: surfaceTiles, sum: sumTiles },
    parts: { geometry, radiance, visibility, edgeSum }
  };
}

export interface LayeredSceneSignalInput extends LayeredSceneLatticeInput {
  /** Query offsets of each site (pixel-aperture nodes and anti-aliasing spots) and weights, as the expected signal takes them. */
  offsets: readonly DisplayViewQueryOffset[];
  /** Per CFA channel, expected electrons per unit spectral radiance at each node. */
  electronsPerRadiance: readonly [Float64Array, Float64Array, Float64Array];
  channelAt(x: number, y: number): number;
  /**
   * #746: the temporal midpoints every site reads, seconds from exposure start (a global shutter). Read only when the lens map is
   * time dependent (a still camera takes one frame, instant 0); default [0].
   */
  instants?: readonly number[] | undefined;
  /**
   * #746: a rolling shutter that scans by rows: native row y's own midpoints, instead of `instants` (every lattice point a site of the
   * row reads is read at them). Read only when the lens map is time dependent.
   */
  instantsOfRow?: ((y: number) => readonly number[]) | undefined;
}

/** Largest cache window of the signal, in sites; larger windows are not cached. */
const SITE_CACHE_LIMIT = 1 << 22;
/** #746: rolling-shutter row frames kept at most (their groups live, their tiles cached). */
const ROW_FRAMES_KEPT = 64;
/** #746: the live lattice groups a signal's row frames may hold; the rest stays free for a capture provider sharing the lattice. */
const ROW_FRAME_GROUPS = LAYERED_LATTICE_GROUP_LIMIT / 2;

/** #746: a site row's lattice frames: its instants, and the group of each (instant, shift) at instant·shifts + shift. */
interface RowFrame { readonly instants: readonly number[]; readonly groups: readonly number[] }

/**
 * Internal: the display view's expected signal of a layered scene (see the module comment): per site, the single-plane path of
 * the one surface its lattice points see, or the layered sum; with a moving camera (#746) the mean of the layered sum over the
 * site's temporal midpoints. `lattice` may be shared with a capture provider of the same input.
 */
export function createLayeredSceneSignal(input: LayeredSceneSignalInput, lattice: LayeredSceneLattice = createLayeredSceneLattice(input)): DisplayViewExpectedSignal & {
  readonly edgeSites: number; readonly delegatedSites: number; readonly lattice: LayeredSceneLattice; readonly rowFramesBuilt: number } {
  const { offsets, electronsPerRadiance: A, channelAt, layers } = input, N = input.wavelengthsNm.length, H = input.nativeHeight, g = 2 / input.outputWidth;
  const geometry = lattice.parts.geometry, moving = geometry.timeDependent, rolling = moving && input.instantsOfRow !== undefined;
  const validInstants = (instants: readonly number[]): readonly number[] => {
    if (!Array.isArray(instants) || instants.length < 1 || !instants.every((t) => Number.isFinite(t))) fail(BAD);
    return instants;
  };
  // Offsets by fractional shift, as the expected signal groups them (buildTables): the shifts in the order they first appear.
  const frac = (v: number): number => { const f = v - Math.floor(v); return f > 1 - GROUP_TOLERANCE || f < GROUP_TOLERANCE ? 0 : f; };
  const shifts: { fx: number; fy: number }[] = [], members: { shift: number; ix: number; iy: number; weight: number }[] = [];
  let reach = input.diffraction ? input.diffraction.radius : 0;
  for (const o of offsets) {
    const fx = frac(o.x), fy = frac(o.y), ix = Math.round(o.x - fx), iy = Math.round(o.y - fy);
    let shift = shifts.findIndex((s) => Math.abs(s.fx - fx) <= GROUP_TOLERANCE && Math.abs(s.fy - fy) <= GROUP_TOLERANCE);
    if (shift < 0) { shift = shifts.length; shifts.push({ fx, fy }); }
    members.push({ shift, ix, iy, weight: o.weight });
    reach = Math.max(reach, Math.abs(ix) + 1 + (input.diffraction ? input.diffraction.radius : 0), Math.abs(iy) + 1 + (input.diffraction ? input.diffraction.radius : 0));
  }
  // Members in the expected signal's order: by shift (their group on a still lattice), then as listed.
  members.sort((a, b) => a.shift - b.shift);
  const S = shifts.length;
  /** The groups of a frame at these instants (each instant's shifts in order), each held once while the frame is kept. */
  function frameOf(instants: readonly number[]): RowFrame {
    const groups: number[] = [];
    for (const t of instants) for (const s of shifts) groups.push(lattice.groupOf(s.fx, s.fy, t));
    return { instants, groups };
  }
  // One frame for every site (a still camera's: instant 0; a global shutter's midpoints), or the rolling shutter's row frames, least
  // recently used first.
  const global = !moving ? frameOf([0]) : rolling ? undefined : frameOf(validInstants(input.instants ?? [0]));
  const rowFrames = new Map<number, RowFrame>();
  let rowFramesBuilt = 0, rowFramesKept = 1;
  if (rolling) {
    const perFrame = S * validInstants(input.instantsOfRow!(0)).length;
    // Reachable from a request (sensor.temporalSampleCount × the pixel aperture's distinct shifts), so it names what to change.
    if (perFrame > ROW_FRAME_GROUPS) fail("scene.kind \"layered-chart\": a rolling shutter's row reads more than " + ROW_FRAME_GROUPS + " lattice frames. Use fewer midpoints (sensor.temporalSampleCount).");
    rowFramesKept = Math.max(1, Math.min(ROW_FRAMES_KEPT, Math.floor(ROW_FRAME_GROUPS / perFrame)));
  }
  /** The lattice frames native row y reads (its own instants). */
  function frameOfRow(y: number): RowFrame {
    if (global) return global;
    let frame = rowFrames.get(y);
    if (frame) { rowFrames.delete(y); rowFrames.set(y, frame); return frame; }
    frame = frameOf(validInstants(input.instantsOfRow!(y)));
    rowFramesBuilt++;
    rowFrames.set(y, frame);
    if (rowFrames.size > rowFramesKept) {
      const [oldKey, old] = rowFrames.entries().next().value!;
      rowFrames.delete(oldKey);
      for (const group of old.groups) lattice.releaseGroup(group);
    }
    return frame;
  }
  const delegates: (DisplayViewExpectedSignal | undefined)[] = layers.map(() => undefined);
  const delegateWindow: (boolean)[] = layers.map(() => false);
  layers.forEach((l) => { if (l.signalInput && !l.signalInput.kernels) fail(BAD); });
  let window = { x0: 0, y0: 0, x1: 0, y1: 0 }, cache = new Float64Array(0), cacheWidth = 0, edgeSites = 0, delegatedSites = 0;
  // #888: per column of the window, the rows [runFrom, runTo] found to take the layered sum (see `compute`): empty until a site asks.
  let runFrom = new Int32Array(0), runTo = runFrom;
  const spectrum = new Float64Array(N);
  /** A surface's single-plane signal (a still camera only: the single-plane input has no motion, so a moving camera's sites all take the sum). */
  function delegate(k: number): DisplayViewExpectedSignal | undefined {
    const l = layers[k]!;
    if (!l.signalInput || l.zones || moving) return undefined;
    let d = delegates[k];
    if (!d) d = delegates[k] = createDisplayViewExpectedSignal(l.signalInput);
    if (!delegateWindow[k]) { d.window(window.x0, window.y0, window.x1, window.y1); delegateWindow[k] = true; }
    return d;
  }
  function compute(x: number, y: number): number {
    const frame = frameOfRow(y), groups = frame.groups, T = frame.instants.length;
    const k = moving ? -1 : lattice.siteSurface(groups[0]!, x, y, reach), d = k >= 0 ? delegate(k) : undefined;
    if (d) { delegatedSites++; return d.site(x, y); }
    edgeSites++;
    // #888: on a lattice read in whole rows (`rows`: a capture reads every site of its window) with one frame, each site below this one in
    // the window that takes the sum too reads the same tiles of S one row lower, so the lattice fills those rows with this one: one read of
    // the surfaces' tiles for the rows. Never past the window, the S tile or the run of sites that take the sum, and only in a window whose
    // tiles of S the store keeps (`window`): those rows are then read from the tile filled here.
    let more = 0;
    const c = x - window.x0;
    if (c >= 0 && c < runTo.length && y >= window.y0) {
      if (y < runFrom[c]! || y > runTo[c]!) {
        let e = runFrom[c] = y;
        for (let s; e + 1 < window.y1 && ((s = moving ? -1 : lattice.siteSurface(groups[0]!, x, e + 1, reach)) < 0 || !layers[s]!.signalInput || layers[s]!.zones);) e++;
        runTo[c] = e;
      }
      more = runTo[c]! - y;
    }
    const a = A[channelAt(x, y)]!;
    let total = 0;
    for (let i = 0; i < T; i++) {
      let sum = 0;
      for (const m of members) {
        lattice.spectrumAt(groups[i * S + m.shift]!, x + m.ix, y + m.iy, spectrum, more);
        let v = 0;
        for (let n = 0; n < N; n++) v += a[n]! * spectrum[n]!;
        sum += m.weight * v;
      }
      total = i === 0 ? sum : total + sum;
    }
    // The mean over the midpoints (a still camera's one value as it is).
    return T === 1 ? total : total / T;
  }
  const point: LayeredFramePoint = { u: 0, v: 0, factor: 1 };
  /** The pilot's value at one instant: the chief ray's surface and material through the lens map (−1 where it sees no scene). */
  function pilotAt(u: number, v: number, t: number): number {
    geometry.rasterFramePoint(u, v, point, t);
    if (point.factor === 0) return -1;
    const chief = lattice.chiefSurface(point.u, point.v);
    return chief.surface * 65536 + chief.material;
  }
  return {
    window(x0, y0, x1, y1): void {
      window = { x0, y0, x1, y1 };
      // #888: read-ahead (see `compute`) only where the S store keeps every tile of S the window's sites read (the frame's groups over the
      // window and its reach): in a smaller store a tile is dropped before the sites below read it, and filled again. The store's size is
      // the lattice's half of `capacityBytes` from this signal's input (the capture builds the lattice and the signal from one input).
      const t = lattice.tiles.sum.tile, b = t * t * N * 8 + t, span = (a: number, e: number): number => Math.floor((e - 1 + reach) / t) - Math.floor((a - reach) / t) + 1;
      runFrom = new Int32Array(input.rows && global && global.groups.length * span(x0, x1) * span(y0, y1) * b <= Math.max((input.capacityBytes ?? 64 * 1024 * 1024) / 2, b) ? Math.max(0, x1 - x0) : 0).fill(1); runTo = new Int32Array(runFrom.length);
      delegateWindow.fill(false);
      const size = (x1 - x0) * (y1 - y0);
      cacheWidth = x1 - x0;
      cache = size > 0 && size <= SITE_CACHE_LIMIT ? new Float64Array(size).fill(NaN) : new Float64Array(0);
    },
    site(x, y): number {
      const i = x - window.x0, j = y - window.y0, cached = cache.length > 0 && i >= 0 && j >= 0 && x < window.x1 && y < window.y1;
      if (cached) { const v = cache[j * cacheWidth + i]!; if (!Number.isNaN(v)) return v; }
      const v = compute(x, y);
      if (cached) cache[j * cacheWidth + i] = v;
      return v;
    },
    pilot(u, v): number {
      if (!moving) return pilotAt(u, v, 0);
      // The first, middle and last midpoint of the point's row (its nearest native row, clamped to the raster).
      const instants = frameOfRow(Math.min(H - 1, Math.max(0, Math.round(-v / g + H / 2 - 0.5)))).instants, T = instants.length;
      const first = pilotAt(u, v, instants[0]!);
      return T === 1 || (pilotAt(u, v, instants[T >> 1]!) === first && pilotAt(u, v, instants[T - 1]!) === first) ? first : NaN;
    },
    get lookups(): number { return lattice.lookups + delegates.reduce((s, d) => s + (d ? d.lookups : 0), 0); },
    uniformMaterial: -1,
    tracksMaterial: false,
    get cachesSites(): boolean { return cache.length > 0; },
    marksReads: false,
    markReads(): void { fail(BAD); },
    get edgeSites(): number { return edgeSites; },
    get delegatedSites(): number { return delegatedSites; },
    get rowFramesBuilt(): number { return rowFramesBuilt; },
    lattice
  };
}
