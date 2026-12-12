// SPDX-License-Identifier: Apache-2.0

/**
 * Host side of the display view's Quality path on the GPU (#479): the support check, the float64 tables (the lattice groups
 * and their combined diffraction kernels per material and channel, as the reference forms them; the bilinear and AHD
 * candidate kernels; the footprint geometry), the three passes per band of display rows (lattice materials, site moments,
 * display pixels; `wgsl-display-view-quality-kernel.ts`), and the reference's own float64 finishing per display pixel (`finishDisplayViewPixel` of the Speed host:
 * the quantization term, the seeded noise draw, the Cholesky factor, the clipped centre, the sRGB encode and the rounding),
 * so the noise draw is bit-identical to the CPU's.
 *
 * Defocus (#492 step 2c): out of focus the expected signal carries the defocus disc (or each node's diffraction kernel
 * convolved with it) as site kernels, up to radius 96. The site pass then reads a factored table, sums in blocks, and reads a
 * lattice whose uncertain points the host resolved with the reference's own material lookup; a band's site pass is split over
 * dispatches of at most `DISPLAY_VIEW_QUALITY_SITE_TAPS_PER_DISPATCH` taps. A defocused Speed request runs these passes with
 * its bilinear demosaic (docs/WEBGPU.md, "Defocus on the GPU").
 *
 * The float64 reference is `renderDisplayView` (facade/display-view.ts) on the exact-area-mean path with
 * `createDisplayViewExpectedSignal` (facade/expected-signal.ts), chart materials, with or without diffraction kernels,
 * the bilinear or the AHD candidates. Internal: not exported from the package.
 *
 * #594: this module and its WGSL load on demand (`prepareDisplayViewQualityGpu` in `display-view-gpu-renderer.ts`, a dynamic
 * import), at the first render that takes the Quality passes; the renderer and the Speed path never import it statically.
 *
 * Flagged display pixels (an uncertain lattice material among the sites read, AHD's choice on the noise-free mosaic able to move
 * the pixel by more than DISPLAY_VIEW_QUALITY_CHOICE_SIGMA of its noise (#457), a non-finite output) are recomputed with the
 * reference, so they are exact. Every stage's wall-clock time is reported (`stageMilliseconds`); on a software adapter it
 * is not GPU performance.
 */
import { axisSums, displayViewDecidedSaturation, overlaps, renderDisplayView,
  ahdCandidateKernels, type AxisSums, type DisplayViewKernelTap, type DisplayViewRenderResult, type DisplayViewSetup } from "../facade/display-view.js";
import { displayViewSignalTables, type DisplayViewExpectedSignalInput, type GroupTables } from "../facade/expected-signal.js";
import type { DisplayViewGpuSetup } from "../facade/display-view.js";
import type { DisplayViewMaterialModules } from "./display-view-composite-material-module.js";
import type { DisplayViewGpuConformanceCase, DisplayViewGpuRuntimeHandle } from "../facade/display-view-gpu.js";
import { chartPresetMaterialModule } from "./display-view-chart-material-module.js";
import { CONFORMANCE_FRAME, LARGE_DEFOCUS_REASON, recomputeRuns, footprintShape, conformanceChannelAt, conformanceChart, conformanceResponses, conformanceSetup, conformanceVerdict, withConformanceAbort, axisRecord, finishDisplayViewPixel, gaussLegendre16, loadDisplayViewCoupled, queryGeometry,
  type DisplayViewGpuMaterialModule } from "./display-view-speed-gpu.js";
import { createHostYieldGate } from "../capture/host-yield-cadence.js";
import { createDefocusDiscSiteKernel } from "../optics/defocus-disc-kernel.js";
import { ImageKernelExecutionError, WEBGPU_F32_UNIT_ROUNDOFF, webGpuExecution, type ImageKernelExecution, type ImageKernelRelativeErrorBound } from "./image-kernel-execution.js";
import { BUFFER_USAGE, GpuResourceScope, linearDispatch, runComputePass, type WebGpuRuntime, throwIfAborted as checkAbort } from "./webgpu-runtime.js";
import { DISPLAY_VIEW_QUALITY_AUX, DISPLAY_VIEW_QUALITY_CANDIDATE_ENTRIES, DISPLAY_VIEW_QUALITY_CANDIDATE_FLOATS, DISPLAY_VIEW_QUALITY_FLAG, DISPLAY_VIEW_QUALITY_FLAG_WORDS,
  DISPLAY_VIEW_QUALITY_GEOMETRY_STRIDE, DISPLAY_VIEW_QUALITY_GROUP_WORDS, DISPLAY_VIEW_QUALITY_MAXIMUM_NODES, DISPLAY_VIEW_QUALITY_MAXIMUM_PIXELS_PER_AXIS, DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS, DISPLAY_VIEW_QUALITY_PARAM_WORDS,
  DISPLAY_VIEW_QUALITY_PIXELS_WGSL, DISPLAY_VIEW_QUALITY_SITES_BLOCKED_WGSL, DISPLAY_VIEW_QUALITY_SITES_WGSL, DISPLAY_VIEW_QUALITY_SITE_FLOATS, DISPLAY_VIEW_QUALITY_TAP_WORDS, DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE,
  DISPLAY_VIEW_QUALITY_COMMON_WGSL, DISPLAY_VIEW_QUALITY_SITE_TAIL_WGSL, assembleDisplayViewQualityLatticeWgsl, assembleDisplayViewQualityPixelsWgsl } from "./wgsl-display-view-quality-kernel.js";
import type { DisplayViewLensGpu } from "./display-view-lens-gpu.js";
import { DISPLAY_VIEW_LATTICE, chartCompositeMaterialWgsl } from "./display-view-composite-material-module.js";
import { dwSplit, packChartScene } from "./chart-composite-gpu.js";
import { prepareEnvironmentLensFieldMapping } from "../optics/sensor-environment-query.js";
import { EXACT_SUM_WGSL } from "./wgsl-exact-sum.js";

type PipelineSource = (label: string, code: string) => Promise<GPUComputePipeline>;
type YieldControl = ((signal: AbortSignal) => Promise<void>) | undefined;

/** One WGSL rounding of + − × in either direction (W3C WGSL "Floating Point Accuracy"; #471, #487): twice the binary32 unit roundoff. */
const E = 2 * WEBGPU_F32_UNIT_ROUNDOFF;
/** Every reported bound is doubled: the kernel's running bounds are first order, and their own float32 arithmetic rounds. */
const MARGIN = 2;
/** The reference's own float64 rounding of its chains, relative. */
const CPU_RELATIVE = 2 ** -40;
/** Table values above this are outside the float32 domain. */
const FLOAT32_SAFE_MAGNITUDE = 2 ** 120;
/** Largest demosaic reach (AHD's candidates read 3 sites away) and lattice group count the tables hold. */
const MAXIMUM_REACH = 3, MAXIMUM_GROUPS = 64;
/**
 * Largest site-kernel radius the gather takes: the diffraction cap (32 sites) plus the defocus disc's (64 sites), the largest
 * combined radius the reference builds (#492; `buildExpectedSignalInput`).
 */
export const DISPLAY_VIEW_QUALITY_MAXIMUM_KERNEL_RADIUS = 96;
/**
 * Default largest number of taps one site-pass dispatch gathers (sites × taps per site), so that a band of a large defocus
 * kernel (up to 150 544 taps per site at radius 96) is split over several dispatches instead of one long one that an operating
 * system's GPU watchdog could reset (Windows' default TDR delay is 2 s). A choice, not a measurement: 2³⁰ taps take 0.1 s at an
 * assumed 10¹⁰ taps per second; at radius 94 it leaves about 7 100 sites (111 workgroups) per dispatch, fewer than a large GPU
 * runs at once. In focus a band stays one dispatch (400 taps per site at f/8). The hardware run of #475 records the site pass's
 * time and dispatch count (`stageMilliseconds.sites`, `siteDispatches`), which decide whether the budget or a gather split over
 * several invocations per site is needed.
 */
export const DISPLAY_VIEW_QUALITY_SITE_TAPS_PER_DISPATCH = 2 ** 30;
/** The smallest positive normal float32: values below it may be flushed to zero by a device (WGSL allows it). */
const FLOAT32_MINIMUM_NORMAL = 2 ** -126;
/** Candidate table entries per phase: the (2·reach + 1)² window. */
const WINDOW_SLOTS = (2 * MAXIMUM_REACH + 1) ** 2;
/**
 * The host's output quantization term q(m) = s(e)²·Δ²/12 (`quantizationVariance`, s the sRGB EOTF's slope at the encoded mean e)
 * is evaluated at the GPU's mean, so it moves with the mean's error: dq/dm = 2·s′(e)·Δ²/12 (de/dm = 1/s), with
 * s′(e) = (2.4/1.055)·(1.4/1.055)·((e + 0.055)/1.055)^0.4 ≤ 3.02 on [0, 1] and 0 on the linear segment and outside [0, 1];
 * q is non-decreasing in m, with a jump of (s₊² − s₋²)·Δ²/12 ≤ 2.1·10⁻⁴·Δ²/12 at the segment join (linear m = 0.0031308).
 */
const QUANTIZATION_SLOPE = 6.04, QUANTIZATION_JOIN_JUMP = 2.1e-4, QUANTIZATION_JOIN = 0.0031308;
/** Bytes per display pixel in the output buffers (moments plus the flag word). */
const OUTPUT_BYTES_PER_PIXEL = 4 * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS + 4 * DISPLAY_VIEW_QUALITY_FLAG_WORDS;
const SITE_BYTES = 4 * DISPLAY_VIEW_QUALITY_SITE_FLOATS;

/** What a GPU render of a Quality display view needs: the reference's own setup and expected-signal input, plus the material module. */
export interface DisplayViewQualityGpuInput {
  setup: DisplayViewSetup;
  signalInput: DisplayViewExpectedSignalInput;
  material: DisplayViewGpuMaterialModule;
  /** Recompute flagged display pixels with the reference. Default true. */
  recomputeFlagged?: boolean;
  /**
   * #492: sum each site's taps in blocks (rows, groups; `DISPLAY_VIEW_QUALITY_SITES_BLOCKED_WGSL`), whose bound grows with the
   * kernel's width rather than its tap count. Default: when the setup's expected signal carries the defocus disc
   * (`setup.gpu.defocusRadius` > 0); in focus the tap-list pass runs as before.
   */
  blockedSum?: boolean;
  /** Largest taps (sites × taps per site) per site-pass dispatch; default `DISPLAY_VIEW_QUALITY_SITE_TAPS_PER_DISPATCH`. */
  maximumSiteTapsPerDispatch?: number;
  /** #581: an image-plane print's own passes 1 and 2 (`material` is then unused). */
  image?: DisplayViewQualityImagePasses;
  /**
   * #655 (G1): a catalogue lens's own passes 1 and 2 (`display-view-lens-gpu.ts`; `material` is then unused): the lens lattice, the
   * pre-integrated points and the sites through each field zone's PSF. Pass 3, the finishing and the recomputation of flagged pixels
   * (with the setup's own lens signal, `setup.signal`) are this host's.
   */
  lens?: DisplayViewQualityLensPasses;
}
/**
 * #655 (G1): a catalogue lens's passes 1 and 2 for the Quality host. `runBand` fills the band's site buffer (the Quality layout,
 * `write_site`) from the band's lattice group records, with its own buffers in `band`; `sitesParams(count, first)` gives the shared
 * uniform words of one site dispatch.
 */
export interface DisplayViewQualityLensPasses {
  /** The relative bound of a site's electrons in the full sum (`params.site_gamma`, for the record). */
  siteGamma: number;
  /** Words per lattice point the lens lattice pass writes, and the band bytes beyond the lattice and the sites (its points, its tables). */
  latticeWords: number;
  bandBytes(siteW: number, siteH: number): number;
  /** Taps per native site (the kernel's (2R + 1)²). */
  tapsPerSite: number;
  /** #661: `recomputeRuns` for a lens view: the reference's pixels with the setup's own expected signal (the lens signal). */
  recompute: typeof recomputeRuns;
  runBand(band: GpuResourceScope, input: { groupWords: Uint32Array; groupBuffer: GPUBuffer; latticeTotal: number; siteX0: number; siteY0: number; siteW: number; siteH: number;
    siteBuffer: GPUBuffer; sitesParams(count: number, first: number): Uint8Array<ArrayBuffer>; maximumSiteTapsPerDispatch: number }, signal: AbortSignal):
    Promise<{ latticeMs: number; sitesMs: number; dispatches: number; resolved: number }>;
}
/**
 * #581: an image-plane print's passes 1 and 2 (src/gpu/display-view-image-quality.ts): pass 1 writes the radiance at each of the
 * gather's `nodes` per lattice point and a flag word; pass 2 is the blocked sum over them (the flags at binding 6).
 */
export interface DisplayViewQualityImagePasses {
  gather: SignalGather;
  siteGamma: number;
  /**
   * #715: the band bytes of passes 1 and 2 beyond the sites for a band's site window (first column, first row, columns, rows): the
   * lattice values and flags, and the largest pixel records any band of that height uploads.
   */
  bandBytes(x0: number, y0: number, w: number, h: number): number;
  lattice: [label: string, wgsl: string];
  sites: [label: string, wgsl: string];
  /** Runs pass 1 over a band's lattice windows, and with site kernels resolves its flagged points with the reference (their count). */
  runLattice(band: GpuResourceScope, pipeline: GPUComputePipeline, params: GPUBuffer, groups: GPUBuffer, groupWords: Uint32Array, latticeTotal: number, signal: AbortSignal):
    Promise<{ values: GPUBuffer; flags: GPUBuffer; resolved: number }>;
}

/** Wall-clock milliseconds per stage of one render (upload, dispatch and readback of each pass; host work apart). */
export interface DisplayViewQualityStageTimings {
  /** Pass 1: the lattice materials (the material module per lattice point). */
  lattice: number;
  /** Pass 2: the site electrons through the combined kernels, the readout moments and the white clip. */
  sites: number;
  /** Pass 3: the display pixels (demosaic candidates, development, covariance), every dispatch of it. */
  pixels: number;
  /** The host finishing (quantization term, noise draw, Cholesky, encode) of every display pixel. */
  finishing: number;
  /** The reference's recomputation of flagged display pixels. */
  recompute: number;
  /** Pass 2 dispatches (one per band, or more where a band's sites × taps exceed the tap budget per dispatch, #492). */
  siteDispatches: number;
}

/** A GPU Quality display view of one region: the reference's result fields plus the execution label, the bounds, the flags and the timings. */
export interface DisplayViewQualityGpuResult extends DisplayViewRenderResult {
  execution: ImageKernelExecution;
  /** |E_gpu − E_cpu| ≤ relative·|E_cpu| + absolute for every component of every display pixel (linear light); `absolute` is the largest per-pixel term. */
  expectedValueBound: ImageKernelRelativeErrorBound;
  /** |V_gpu − V_cpu| ≤ relative·V_cpu + absolute for every covariance entry (linear light squared). */
  varianceBound: ImageKernelRelativeErrorBound;
  /** Per display pixel: the absolute terms of the two bounds (the kernel's running bounds, doubled). */
  expectedValueAbsoluteBound: Float32Array;
  varianceAbsoluteBound: Float32Array;
  /** Display pixels (region row-major) the kernel flagged, and those the host recomputed with the reference. */
  flaggedPixelIndices: Uint32Array;
  hostRecomputedPixelIndices: Uint32Array;
  /** The kernel's flag word per display pixel (`DISPLAY_VIEW_QUALITY_FLAG` bits). */
  pixelFlags: Uint32Array;
  /** #533: display pixels (not flagged) with a real pixel whose saturation the kernel left undecided; their count is the host reference's. */
  highlightRecomputedPixelIndices: Uint32Array;
  /** Taps per native site of the expected-signal gather (over every lattice group). */
  tapsPerSite: number;
  /** #492: whether the site pass summed in blocks (the defocus disc), and the relative bound of a site's electrons it used. */
  blockedSum: boolean;
  siteSumRelativeBound: number;
  /**
   * #492, blocked sum only: lattice points the material module flagged as uncertain that the host resolved with the reference's
   * own float64 `materialAt` at the reference's lattice point (so no site of a defocused render carries material uncertainty).
   */
  latticePointsResolved: number;
  stageMilliseconds: DisplayViewQualityStageTimings;
}

/**
 * Waits until the queue has finished the work submitted so far (`GPUQueue.onSubmittedWorkDone`), so a pass that reads nothing
 * back is timed with its own execution, not the next pass's wait. The passes depend on each other in order anyway.
 */
async function queueIdle(runtime: WebGpuRuntime, signal: AbortSignal): Promise<void> {
  const queue = runtime.device.queue as { onSubmittedWorkDone?: () => Promise<undefined> };
  if (typeof queue.onSubmittedWorkDone === "function") await runtime.guard(queue.onSubmittedWorkDone(), signal);
}

/** The demosaic candidates of a setup (the bilinear kernels when it has none) and their reach in sites. */
function candidatesOf(setup: DisplayViewSetup): { candidates: readonly (readonly (readonly (readonly DisplayViewKernelTap[])[])[])[]; count: number; reach: number } {
  const candidates = setup.candidates ?? setup.demosaic.map((phase) => [phase]), count = candidates[0]?.length ?? 0;
  const reach = Math.max(1, ...candidates.flat(3).map((t) => Math.max(Math.abs(t.dx), Math.abs(t.dy))));
  return { candidates, count, reach };
}

/** Fractional bits of a float64 (the smallest b with c·2^b an integer), or Infinity beyond 60. */
function fractionalBits(c: number): number {
  for (let b = 0; b <= 60; b++) if (Number.isInteger(c * 2 ** b)) return b;
  return Infinity;
}
/** Whether p + c is exact in float32 for every integer p with |p| ≤ `span` (c has b fractional bits and |p + c| < 2^(24 − b)). */
function exactLatticeConstant(c: number, span: number): boolean {
  const b = fractionalBits(c);
  return Math.fround(c) === c && b <= 22 && span + Math.abs(c) + 1 < 2 ** (24 - b);
}

/**
 * Why the Quality kernels do not cover a request, or null when they do: chart materials, the exact area mean (footprints of
 * at most 25 real pixels and 6 per axis), the identity or positive Reinhard tone curve, demosaic candidates within 3 sites
 * (1 or 2 per phase), at most 64 lattice groups, lattice constants exact in float32, and a raster at least
 * 2·reach + 2 sites on each axis (so a reflected border site lies in the band's window).
 */
export function displayViewQualityGpuUnsupportedReason(setup: DisplayViewSetup, signalInput: DisplayViewExpectedSignalInput): string | null {
  if (signalInput.largeKernel) return LARGE_DEFOCUS_REASON;
  if (signalInput.scene.kind !== "materials" && !signalInput.scene.image) return "radiance scenes (caller functions) are not on the GPU";
  if (!signalInput.kernels && !signalInput.queryPoint) return "the expected signal has no query points";
  if (!["identity", "positive-reinhard-per-channel", "extended-reinhard-luminance", "naka-rushton-luminance"].includes(setup.toneCurve)) return "unsupported tone curve " + String(setup.toneCurve);
  if (setup.rendering && !setup.coupled) return "the coupled rendering steps were not prepared";
  if (setup.region.width < 1 || setup.region.height < 1) return "an empty region";
  if (signalInput.wavelengthsNm.length < 1 || signalInput.wavelengthsNm.length > DISPLAY_VIEW_QUALITY_MAXIMUM_NODES) return "the site passes integrate 1 to " + DISPLAY_VIEW_QUALITY_MAXIMUM_NODES + " spectral nodes per site";
  if (signalInput.kernels && (signalInput.kernels.radius < 0 || signalInput.kernels.radius > DISPLAY_VIEW_QUALITY_MAXIMUM_KERNEL_RADIUS))
    return "a site kernel radius above " + DISPLAY_VIEW_QUALITY_MAXIMUM_KERNEL_RADIUS + " (the diffraction and defocus caps)";
  const shape = footprintShape(setup);
  if (!shape.exact) return "the stratified estimator is not on the GPU";
  if (shape.maximumColumns > DISPLAY_VIEW_QUALITY_MAXIMUM_PIXELS_PER_AXIS || shape.maximumRows > DISPLAY_VIEW_QUALITY_MAXIMUM_PIXELS_PER_AXIS)
    return "a footprint touches more than " + DISPLAY_VIEW_QUALITY_MAXIMUM_PIXELS_PER_AXIS + " real pixels along an axis";
  const { candidates, count, reach } = candidatesOf(setup);
  if (candidates.length !== 4 || (count !== 1 && count !== 2) || candidates.some((p) => p.length !== count || p.some((d) => d.length !== 3))) return "not 1 or 2 demosaic candidates per CFA phase";
  if (reach > MAXIMUM_REACH) return "demosaic kernels reaching more than " + MAXIMUM_REACH + " sites";
  // The kernel treats a channel whose sites are all exactly at white as exact: its weights must sum exactly in float32 (dyadic, denominators to 256, magnitudes below 2^10).
  for (const t of candidates.flat(3)) if (!Number.isInteger(t.weight * 256) || Math.abs(t.weight) >= 1024) return "demosaic weights not dyadic (k/256)";
  for (let p = 0; p < 4; p++) for (let c = 0; c < 3; c++) {
    const taps = setup.demosaic[p]?.[c];
    if (!taps || taps.length < 1 || taps.length > 4 || taps.some((t) => Math.abs(t.dx) > 1 || Math.abs(t.dy) > 1)) return "site-variance kernels other than bilinear";
  }
  if (setup.nativeWidth < 2 * reach + 2 || setup.nativeHeight < 2 * reach + 2) return "a raster smaller than 2·reach + 2 sites";
  const tables = displayViewSignalTables(signalInput);
  if (tables.groups.length < 1 || tables.groups.length > MAXIMUM_GROUPS) return "the kernel holds 1 to " + MAXIMUM_GROUPS + " lattice groups";
  const W = signalInput.nativeWidth, H = signalInput.nativeHeight, R = signalInput.kernels ? signalInput.kernels.radius : 0;
  if (!signalInput.kernels) {
    // Without diffraction the reference queries each offset's own point; the lattice pass forms it as (x + ix + c)·scale with the
    // group's shift, which is the same number only when ix + f equals the offset exactly (the grouping tolerates 1e-9).
    for (const group of tables.groups) for (const member of group.members) {
      const exact = signalInput.offsets.some((o) => o.x === member.ix + group.fx && o.y === member.iy + group.fy && o.weight === member.weight);
      if (!exact) return "an inexact lattice query offset";
    }
  }
  for (const group of tables.groups) {
    const spanX = Math.max(Math.abs(group.minIx), Math.abs(group.maxIx)) + R + W, spanY = Math.max(Math.abs(group.minIy), Math.abs(group.maxIy)) + R + H;
    if (!exactLatticeConstant(0.5 + group.fx - W / 2, spanX) || !exactLatticeConstant(0.5 + group.fy - H / 2, spanY)) return "an inexact float32 lattice constant";
  }
  return null;
}

/** The lattice groups, taps and the spectral table of the expected signal (see the module comment). */
export interface SignalGather {
  /**
   * Per group: dpMin, dqMin, dpSpan, dqSpan (lattice extent beyond the site window), cu, cv; its first tap, and (with site
   * kernels) its dense tap rectangle cw × ch (dp = dpMin + dx, dq = dqMin + dy at tap first + dy·cw + dx).
   */
  groups: { dpMin: number; dqMin: number; dpSpan: number; dqSpan: number; cu: number; cv: number; firstTap: number; cw: number; ch: number }[];
  /** Per tap: group, dp − dpMin, dq − dqMin. */
  taps: Uint32Array<ArrayBuffer>;
  tapCount: number;
  /** Spectral nodes N. */
  nodes: number;
  /**
   * 2.21.0 (signals integrated from the material spectrum per site): per channel c, tap t and node n the channel's response and
   * kernel C_c(t, n) at (c·T + t)·N + n (`nodeKernels`; without site kernels the member's weight times A_c(λ_n)), then per material
   * m its spectral radiance L_m(λ_n) at 3·T·N + m·N + n, each float64 rounded once. No per-material channel value is formed: the
   * site pass integrates Σ_t Σ_n C_c(t, n)·L_{m_t}(λ_n).
   */
  table: Float32Array<ArrayBuffer>;
  /**
   * Per channel c and tap t (at c·T + t): a bound on the difference between any two materials' signals at that tap,
   * Σ_n C_c(t, n)·(max_m L_m(λ_n) − min_m L_m(λ_n)), from the spectra's envelope (no per-material value), rounded up.
   */
  spread: Float32Array<ArrayBuffer>;
  materials: number;
  /**
   * An absolute bound on what a device that flushes results below the float32 normal range (WGSL allows it) can drop from a site:
   * per tap the largest product C·max L below that range over the channels, plus one smallest normal per partial addition and
   * per compensation step ((T + 2)·N of them), float64.
   */
  tinyMass: number;
}
function signalGather(signalInput: DisplayViewExpectedSignalInput): SignalGather {
  const tables = displayViewSignalTables(signalInput), A = signalInput.electronsPerRadiance, N = signalInput.wavelengthsNm.length, spectra = tables.spectra;
  const W = signalInput.nativeWidth, H = signalInput.nativeHeight, R = signalInput.kernels ? signalInput.kernels.radius : 0, materials = spectra.length;
  // Taps in order: per group, with site kernels the dense rectangle row-major (tap (dx, dy) reads lattice offset (minIx − R + dx,
  // minIy − R + dy)), without them one tap per member. Plain loops: a radius-96 kernel has up to 150 544 taps.
  const tapGroup: number[] = [], tapDp: number[] = [], tapDq: number[] = [], tapIndex: number[] = [];
  const groups: SignalGather["groups"] = [];
  tables.groups.forEach((group: GroupTables, g) => {
    const first = tapGroup.length;
    let dpMin = Infinity, dpMax = -Infinity, dqMin = Infinity, dqMax = -Infinity;
    const push = (dp: number, dq: number, index: number): void => {
      tapGroup.push(g); tapDp.push(dp); tapDq.push(dq); tapIndex.push(index);
      dpMin = Math.min(dpMin, dp); dpMax = Math.max(dpMax, dp); dqMin = Math.min(dqMin, dq); dqMax = Math.max(dqMax, dq);
    };
    if (signalInput.kernels) {
      for (let dy = 0; dy < group.ch; dy++) for (let dx = 0; dx < group.cw; dx++) push(group.minIx - R + dx, group.minIy - R + dy, dy * group.cw + dx);
    } else group.members.forEach((member, index) => push(member.ix, member.iy, index));
    groups.push({ dpMin, dqMin, dpSpan: dpMax - dpMin, dqSpan: dqMax - dqMin, cu: 0.5 + group.fx - W / 2, cv: 0.5 + group.fy - H / 2, firstTap: first,
      cw: signalInput.kernels ? group.cw : 0, ch: signalInput.kernels ? group.ch : 0 });
  });
  const T = tapGroup.length, taps = new Uint32Array(T * DISPLAY_VIEW_QUALITY_TAP_WORDS), spread = new Float32Array(3 * T);
  for (let t = 0; t < T; t++) {
    const g = tapGroup[t]!, group = groups[g]!;
    taps[t * DISPLAY_VIEW_QUALITY_TAP_WORDS] = g; taps[t * DISPLAY_VIEW_QUALITY_TAP_WORDS + 1] = tapDp[t]! - group.dpMin; taps[t * DISPLAY_VIEW_QUALITY_TAP_WORDS + 2] = tapDq[t]! - group.dqMin;
  }
  // Every value finite and non-negative, every spectrum value normal (a device may flush the others) and every sum in range.
  const domain = (): never => { throw new ImageKernelExecutionError("unsupported-float32-domain", "A site's spectral terms are outside the float32 domain."); };
  // The spectra and their envelope per node.
  const base = 3 * T * N, table = new Float32Array(base + materials * N), low = new Float64Array(N).fill(Infinity), high = new Float64Array(N).fill(-Infinity);
  let smallestL = Infinity;
  spectra.forEach((L, m) => {
    for (let n = 0; n < N; n++) {
      const l = L[n]!;
      if (!(l >= 0 && l <= FLOAT32_SAFE_MAGNITUDE)) domain();
      table[base + m * N + n] = l; low[n] = Math.min(low[n]!, l); high[n] = Math.max(high[n]!, l);
      if (l > 0) smallestL = Math.min(smallestL, l);
    }
  });
  if (smallestL < FLOAT32_MINIMUM_NORMAL) domain();
  let largestSum = 0, tinyMass = (T + 2) * N * FLOAT32_MINIMUM_NORMAL;
  for (let t = 0; t < T; t++) {
    const source = tables.groups[tapGroup[t]!]!, index = tapIndex[t]!;
    let tiny = 0;
    for (let c = 0; c < 3; c++) {
      let range = 0, mass = 0, tinyHere = 0;
      for (let n = 0; n < N; n++) {
        const value = signalInput.kernels ? source.nodeKernels[c]![index * N + n]! : source.members[index]!.weight * A[c]![n]!;
        if (!(value >= 0 && value <= FLOAT32_SAFE_MAGNITUDE)) domain();
        table[(c * T + t) * N + n] = value;
        if (materials > 0) {
          const top = value * high[n]!;
          range += value * (high[n]! - low[n]!); mass += top;
          // A kernel value or product below the normal range may be flushed: at most the product with the largest spectrum.
          if (value > 0 && (value < FLOAT32_MINIMUM_NORMAL || top < 2 * FLOAT32_MINIMUM_NORMAL)) tinyHere += top;
        }
      }
      // The spread rounded up (the float32 roundings of the operands, the products and the sum).
      spread[c * T + t] = Math.fround(range * (1 + (N + 4) * E));
      largestSum = Math.max(largestSum, mass);
      tiny = Math.max(tiny, tinyHere);
    }
    tinyMass += tiny;
  }
  if (!(largestSum * T <= FLOAT32_SAFE_MAGNITUDE)) domain();
  return { groups, taps, tapCount: T, nodes: N, table, spread, materials, tinyMass };
}

/**
 * The relative bound of a site's electrons (`params.site_gamma`): (T + 3)·E for the tap-list sum (#479), and with the blocked sum
 * (#492) (cw_max + ch_max + G + 3)·E, both unchanged by 2.21.0. Every term C_c(t, n)·L_m(λ_n) is non-negative and carries two host
 * roundings (u = E/2 each: the kernel value and the spectrum) and its product (E); the tap-list pass adds it into its node's
 * partial over the T taps (at most T − 1 inexact additions), the blocked pass into a row, group and total partial per node (at
 * most cw − 1 + ch − 1 + G − 1). The N node partials and the dark electrons (host-rounded, E/2) are then summed in integer
 * arithmetic and rounded once (E, `EXACT_SUM_WGSL`). So a site carries at most (T + 2.5)·E, or (cw + ch + G + 0.5)·E, inside the
 * bounds (docs/WEBGPU.md).
 */
function siteSumRelativeBound(gather: SignalGather, blocked: boolean): number {
  if (!blocked) return (gather.tapCount + 3) * E;
  let cw = 0, ch = 0;
  for (const g of gather.groups) { cw = Math.max(cw, g.cw); ch = Math.max(ch, g.ch); }
  return (cw + ch + gather.groups.length + 3) * E;
}

/** The aux table: bilinear kernels and 1/Σw², the Gauss–Legendre rule, and the dense candidate weights per phase. */
function auxTable(setup: DisplayViewSetup): Float32Array<ArrayBuffer> {
  const aux = new Float32Array(DISPLAY_VIEW_QUALITY_AUX.size), words = new Uint32Array(aux.buffer);
  for (let p = 0; p < 4; p++) for (let c = 0; c < 3; c++) {
    const taps = setup.demosaic[p]![c]!, base = DISPLAY_VIEW_QUALITY_AUX.bilinear + (p * 3 + c) * 16;
    let w2 = 0;
    taps.forEach((t, i) => { aux[base + 4 * i] = t.dx; aux[base + 4 * i + 1] = t.dy; aux[base + 4 * i + 2] = t.weight; w2 += t.weight * t.weight; });
    aux[DISPLAY_VIEW_QUALITY_AUX.inverseW2 + p * 3 + c] = 1 / w2;
  }
  const gl = gaussLegendre16();
  aux.set(gl.x, DISPLAY_VIEW_QUALITY_AUX.gaussLegendre); aux.set(gl.w, DISPLAY_VIEW_QUALITY_AUX.gaussLegendre + 16);
  const { candidates, count, reach } = candidatesOf(setup), side = 2 * reach + 1;
  for (let p = 0; p < 4; p++) {
    // Dense weights per slot and candidate, as the reference accumulates them (taps at one slot add).
    const dense = new Float64Array(2 * 3 * WINDOW_SLOTS);
    candidates[p]!.forEach((candidate, d) => candidate.forEach((list, c) => { for (const t of list) { const slot = (t.dy + reach) * side + t.dx + reach; { const at = (d * 3 + c) * WINDOW_SLOTS + slot; dense[at] = dense[at]! + t.weight; } } }));
    const base = DISPLAY_VIEW_QUALITY_AUX.candidates + p * DISPLAY_VIEW_QUALITY_AUX.candidatePhaseStride;
    let n = 0;
    for (let slot = 0; slot < side * side; slot++) {
      let used = false;
      for (let k = 0; k < 2 * 3 && !used; k++) if (dense[k * WINDOW_SLOTS + slot] !== 0) used = true;
      if (!used) continue;
      const entry = base + 4 + n * DISPLAY_VIEW_QUALITY_CANDIDATE_FLOATS;
      aux[entry] = (slot % side) - reach; aux[entry + 1] = Math.floor(slot / side) - reach;
      for (let k = 0; k < 6; k++) aux[entry + 2 + k] = dense[k * WINDOW_SLOTS + slot]!;
      n++;
    }
    if (n > DISPLAY_VIEW_QUALITY_CANDIDATE_ENTRIES) throw new ImageKernelExecutionError("unsupported-on-backend", "Too many demosaic candidate slots.");
    words[base] = n;
  }
  void count;
  return aux;
}

/**
 * #492: replaces every lattice point the material module flagged (bit 31) by the reference's material at that point: group g's
 * point (p, q) is (p + 0.5 + f_x − W/2)·g, −(q + 0.5 + f_y − H/2)·g (with f = 0 written as the reference writes it), looked up
 * with the expected signal's own `materialAt`. Returns the count of points resolved.
 */
function resolveUncertainLattice(lattice: Uint32Array, groupWords: Uint32Array, signalInput: DisplayViewExpectedSignalInput): number {
  const tables = displayViewSignalTables(signalInput), scene = signalInput.scene as Extract<DisplayViewExpectedSignalInput["scene"], { kind: "materials" }>;
  const W = signalInput.nativeWidth, H = signalInput.nativeHeight, g = 2 / signalInput.outputWidth, groupInts = new Int32Array(groupWords.buffer, groupWords.byteOffset, groupWords.length);
  let resolved = 0;
  tables.groups.forEach((group, k) => {
    const base = k * DISPLAY_VIEW_QUALITY_GROUP_WORDS, lx0 = groupInts[base]!, ly0 = groupInts[base + 1]!, lw = groupWords[base + 2]!, lh = groupWords[base + 3]!, first = groupWords[base + 4]!;
    for (let local = 0; local < lw * lh; local++) {
      const raw = lattice[first + local]!;
      if ((raw >>> 31) === 0) continue;
      const p = lx0 + (local % lw), q = ly0 + Math.floor(local / lw);
      const m = scene.materialAt(latticeCoordinate(p, group.fx, W, g), -latticeCoordinate(q, group.fy, H, g));
      if (!(Number.isInteger(m) && m >= 0 && m < scene.materials.length)) throw new ImageKernelExecutionError("unsupported-on-backend", "webgpu-f32 display view (Quality): a lattice point has no scene material; use cpu-reference.");
      lattice[first + local] = m;
      resolved++;
    }
  });
  return resolved;
}

/**
 * One axis of the reference's lattice point (createDisplayViewExpectedSignal's latticeU / latticeV, written as it writes them):
 * (i + 0.5 − size/2)·g with no shift, (i + 0.5 + f − size/2)·g otherwise; v is its negative.
 */
export const latticeCoordinate = (i: number, f: number, size: number, g: number): number => (f === 0 ? i + 0.5 - size / 2 : i + 0.5 + f - size / 2) * g;
/** The uniform parameters shared by the three passes (per-pass words are set per dispatch). */
function constants(setup: DisplayViewSetup, signalInput: DisplayViewExpectedSignalInput, gather: SignalGather, reach: number, count: number, blocked: boolean): { params: ArrayBuffer; words: Uint32Array; ints: Int32Array; floats: Float32Array } {
  const params = new ArrayBuffer(4 * DISPLAY_VIEW_QUALITY_PARAM_WORDS), words = new Uint32Array(params), ints = new Int32Array(params), floats = new Float32Array(params);
  words[2] = setup.region.width; words[3] = setup.region.x; words[4] = setup.region.y; words[5] = setup.margin; words[6] = setup.nativeWidth; words[7] = setup.nativeHeight;
  words[8] = setup.region.width; words[9] = setup.toneCurve === "positive-reinhard-per-channel" ? 1 : 0; words[10] = reach; words[11] = count;
  words[18] = gather.tapCount; words[19] = gather.groups.length;
  for (let c = 0; c < 3; c++) words[21 + c] = setup.gains[c] === setup.clipLevel ? 1 : 0;
  for (let c = 0; c < 3; c++) { floats[24 + c] = setup.readout[c]!.perElectron; floats[28 + c] = setup.readout[c]!.darkElectrons; floats[32 + c] = setup.readout[c]!.constantVariance; floats[36 + c] = setup.gains[c]!; }
  floats[27] = 8.5 * 8.5; floats[31] = setup.clipLevel;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) floats[40 + r * 3 + c] = setup.matrix[r]![c]!;
  if (signalInput.kernels) { const g = 2 / signalInput.outputWidth; floats[39] = g; floats[49] = -g; }
  else {
    // Without diffraction the reference queries the environment's own points; the lattice model (x + c)·scale is checked against them (queryGeometry).
    const geometry = queryGeometry(signalInput);
    floats[39] = geometry.scaleU; floats[49] = geometry.scaleV;
  }
  floats[50] = siteSumRelativeBound(gather, blocked);
  // 2.21.0: the spectral nodes the site passes integrate.
  words[53] = gather.nodes;
  // What a flushing device can drop (both site passes), rounded up and kept normal so the uniform is not flushed either.
  floats[52] = Math.max(FLOAT32_MINIMUM_NORMAL, Math.fround(gather.tinyMass * (1 + 4 * E)));
  return { params, words, ints, floats };
}

/** How far the host's quantization term Σ(w/A)²·q(m) can move with a mean bound Δm (see QUANTIZATION_SLOPE), doubled. */
function quantizationBound(moments: Float32Array, o: number, meanBound: number, pixels: number, step: number): number {
  let join = 0;
  for (let c = 0; c < 3; c++) { const m = moments[o + c]!; if (m - meanBound <= QUANTIZATION_JOIN && m + meanBound >= QUANTIZATION_JOIN) join = QUANTIZATION_JOIN_JUMP; }
  return MARGIN * pixels * (QUANTIZATION_SLOPE * meanBound + join) * step * step / 12;
}

/** Renders one region of a Quality display view on the GPU (see the module comment). */
export async function renderDisplayViewQualityOnGpu(runtime: WebGpuRuntime, bandBytes: number, input: DisplayViewQualityGpuInput, abort: AbortController,
  yieldControl: YieldControl, pipelines: PipelineSource): Promise<DisplayViewQualityGpuResult> {
  const { setup, signalInput, material, image, lens } = input;
  const reason = displayViewQualityGpuUnsupportedReason(setup, signalInput);
  if (reason) throw new ImageKernelExecutionError("unsupported-on-backend", "webgpu-f32 display view (Quality): " + reason + "; use cpu-reference.");
  const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const timings: DisplayViewQualityStageTimings = { lattice: 0, sites: 0, pixels: 0, finishing: 0, recompute: 0, siteDispatches: 0 };
  const { region, margin } = setup, shape = footprintShape(setup), { reach, count } = candidatesOf(setup);
  // #492: the defocus disc's kernels are summed in blocks (their dense rectangles), in focus the tap list runs as before.
  const blocked = !!image || (!lens && (input.blockedSum ?? (setup.gpu?.defocusRadius ?? 0) > 0));
  if (blocked && !signalInput.kernels && !image) throw new ImageKernelExecutionError("unsupported-on-backend", "webgpu-f32 display view (Quality): the blocked site sum needs site kernels; use cpu-reference.");
  const tapBudget = input.maximumSiteTapsPerDispatch ?? DISPLAY_VIEW_QUALITY_SITE_TAPS_PER_DISPATCH;
  const gather = image?.gather ?? signalGather(signalInput), aux = auxTable(setup), { params, words, ints, floats } = constants(setup, signalInput, gather, reach, count, blocked);
  // #581: the print's site pass reads its node count in the last word (no other pass reads it), and its site bound.
  words[55] = gather.nodes;
  if (image) floats[50] = image.siteGamma;
  // #655 (G1): the lens sites' relative bound (for the record; the lens site pass carries its own).
  if (lens) floats[50] = lens.siteGamma;
  const stride = DISPLAY_VIEW_QUALITY_GEOMETRY_STRIDE, geometry = new Float32Array((region.width + region.height) * stride);
  const columnSums: AxisSums[] = [], rowSums: AxisSums[] = [];
  for (let i = 0; i < region.width; i++) { axisRecord(geometry, i * stride, (region.x + i) * shape.sx, (region.x + i + 1) * shape.sx, setup.frameWidth, margin, shape.sx); columnSums.push(axisSums((region.x + i) * shape.sx, (region.x + i + 1) * shape.sx, setup.frameWidth, margin)); }
  for (let j = 0; j < region.height; j++) { axisRecord(geometry, (region.width + j) * stride, (region.y + j) * shape.sy, (region.y + j + 1) * shape.sy, setup.frameHeight, margin, shape.sy); rowSums.push(axisSums((region.y + j) * shape.sy, (region.y + j + 1) * shape.sy, setup.frameHeight, margin)); }
  const area = shape.sx * shape.sy, pixelCount = region.width * region.height;
  // The band's site window: the region's native columns plus the reach, clamped to the raster (border sites are reflected into it).
  const siteX0 = Math.max(0, Math.floor(region.x * shape.sx) + margin - reach), siteX1 = Math.min(setup.nativeWidth - 1, Math.min(setup.frameWidth - 1, Math.ceil((region.x + region.width) * shape.sx) - 1) + margin + reach);
  const siteW = siteX1 - siteX0 + 1;
  const siteRows = (row0: number, row1: number): { y0: number; y1: number } => ({ y0: Math.max(0, Math.floor((region.y + row0) * shape.sy) + margin - reach),
    y1: Math.min(setup.nativeHeight - 1, Math.min(setup.frameHeight - 1, Math.ceil((region.y + row1) * shape.sy) - 1) + margin + reach) });
  const bandBytesOf = (rows: number): number => {
    const { y0, y1 } = siteRows(0, rows), siteH = y1 - y0 + 1;
    let lattice = 0;
    for (const g of gather.groups) lattice += (siteW + g.dpSpan) * (siteH + g.dqSpan) * 4 * (lens ? lens.latticeWords : 1);
    // #715: a print's own passes count their lattice values, flags and pixel records; #655 (G1): a lens's its points and tables.
    return (image ? image.bandBytes(siteX0, y0, siteW, siteH) : lattice) + siteW * siteH * SITE_BYTES + rows * region.width * OUTPUT_BYTES_PER_PIXEL + (lens ? lens.bandBytes(siteW, siteH) : 0);
  };
  let rows = region.height;
  while (rows > 1 && bandBytesOf(rows) > bandBytes) rows = Math.ceil(rows / 2);
  // The value table (materials × 3 channels × taps) is one binding: with a large defocus kernel and many materials it can pass the
  // device's limit, which is then refused by name (never clipped).
  if (!lens && gather.table.byteLength > runtime.maximumStorageBindingBytes) throw new ImageKernelExecutionError("insufficient-limits", "The display view's kernel table (" + gather.table.byteLength +
    " bytes: 3 channels × " + gather.tapCount + " taps × " + gather.nodes + " spectral nodes, and the material spectra) exceeds the device's storage binding limit of " + runtime.maximumStorageBindingBytes + " bytes.");
  const largestBinding = Math.max(bandBytesOf(rows), geometry.byteLength, lens ? 0 : gather.table.byteLength);
  if (largestBinding > runtime.maximumStorageBindingBytes) throw new ImageKernelExecutionError("insufficient-limits", "One display-view band exceeds the device's storage binding limit.");
  // #655 (G1): a catalogue lens brings its own passes 1 and 2 (and their pipelines).
  const latticePipeline = lens ? null : image ? await pipelines(...image.lattice) : await pipelines("photivra-display-view-quality-lattice:" + material.id, assembleDisplayViewQualityLatticeWgsl(material.wgsl));
  const sitesPipeline = lens ? null : image ? await pipelines(...image.sites) : blocked ? await pipelines("photivra-display-view-quality-sites-blocked", DISPLAY_VIEW_QUALITY_SITES_BLOCKED_WGSL) :
    await pipelines("photivra-display-view-quality-sites", DISPLAY_VIEW_QUALITY_SITES_WGSL);
  // #593, #601: the coupled steps' text and constants, loaded on demand for a view that asks for them.
  const coupled = await loadDisplayViewCoupled(setup);
  const coupledConstants = coupled ? coupled.constants : new Float32Array(1);
  // #605: the neighbor reconstruction's ratios from the host, in a second dispatch per band (wgsl-display-view-neighbors.ts).
  const neighbors = setup.coupled?.neighbors && coupled;
  const pixelsPipeline = coupled ? await pipelines("photivra-display-view-quality-pixels+coupled" + (neighbors ? "+neighbors" : ""), assembleDisplayViewQualityPixelsWgsl(coupled.wgsl(!!neighbors)))
    : await pipelines("photivra-display-view-quality-pixels", DISPLAY_VIEW_QUALITY_PIXELS_WGSL);
  const moments = new Float32Array(pixelCount * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS), pixelFlags = new Uint32Array(pixelCount), masks = new Uint32Array(2 * pixelCount);
  let latticePointsResolved = 0;
  const scope = new GpuResourceScope(runtime, material.scope);
  try {
    // #593, #601: the coupled steps' constants follow the aux table's own entries (one zero word without them).
    const auxWithCoupled = new Float32Array(aux.length + coupledConstants.length);
    auxWithCoupled.set(aux); auxWithCoupled.set(coupledConstants, aux.length);
    const auxBuffer = scope.upload("photivra-display-view-aux", auxWithCoupled, BUFFER_USAGE.STORAGE);
    const geometryBuffer = scope.upload("photivra-display-view-geometry", geometry, BUFFER_USAGE.STORAGE);
    // The blocked pass reads no tap records (its layout has no binding 2).
    const tapsBuffer = blocked || lens ? null : scope.upload("photivra-display-view-taps", gather.taps, BUFFER_USAGE.STORAGE);
    const tableBuffer = lens ? null : scope.upload("photivra-display-view-table", gather.table, BUFFER_USAGE.STORAGE);
    const spreadBuffer = lens ? null : scope.upload("photivra-display-view-spread", gather.spread, BUFFER_USAGE.STORAGE);
    // A module's binding is data uploaded per render or a buffer the module already holds on the device (#491: scene records).
    const materialGroup = image || lens ? null : runtime.device.createBindGroup({ layout: latticePipeline!.getBindGroupLayout(1), entries: material.bindings.map((b) => ({ binding: b.binding, resource: { buffer: b.buffer ??
      scope.upload("photivra-display-view-material-" + b.binding, b.data, b.kind === "uniform" ? BUFFER_USAGE.UNIFORM : BUFFER_USAGE.STORAGE) } })) });
    const gate = createHostYieldGate();
    for (let row0 = 0; row0 < region.height; row0 += rows) {
      checkAbort(abort.signal);
      const row1 = Math.min(region.height, row0 + rows), count = (row1 - row0) * region.width, first = row0 * region.width;
      const { y0: siteY0, y1: siteY1 } = siteRows(row0, row1), siteH = siteY1 - siteY0 + 1;
      // Lattice windows per group, and the group records.
      const groupWords = new Uint32Array(gather.groups.length * DISPLAY_VIEW_QUALITY_GROUP_WORDS), groupInts = new Int32Array(groupWords.buffer), groupFloats = new Float32Array(groupWords.buffer);
      let latticeTotal = 0;
      gather.groups.forEach((g, index) => {
        const base = index * DISPLAY_VIEW_QUALITY_GROUP_WORDS, lw = siteW + g.dpSpan, lh = siteH + g.dqSpan;
        groupInts[base] = siteX0 + g.dpMin; groupInts[base + 1] = siteY0 + g.dqMin; groupWords[base + 2] = lw; groupWords[base + 3] = lh; groupWords[base + 4] = latticeTotal;
        groupWords[base + 5] = g.firstTap;
        groupFloats[base + 6] = g.cu; groupFloats[base + 7] = g.cv;
        latticeTotal += lw * lh;
      });
      words[1] = row0; ints[12] = siteX0; ints[13] = siteY0; words[14] = siteW; words[15] = siteH; words[20] = latticeTotal;
      const band = new GpuResourceScope(runtime, scope);
      try {
        const groupBuffer = band.upload("photivra-display-view-groups", groupWords, BUFFER_USAGE.STORAGE);
        const siteBuffer = band.buffer("photivra-display-view-sites", siteW * siteH * SITE_BYTES, BUFFER_USAGE.STORAGE);
        let t0 = now();
        if (lens) {
          // #655 (G1): the lens passes fill the site buffer.
          const sitesParams = (count: number, first: number): Uint8Array<ArrayBuffer> => {
            words[0] = count; words[51] = first;
            const bytes = new Uint8Array(params.slice(0));
            words[51] = 0;
            return bytes;
          };
          const run = await lens.runBand(band, { groupWords, groupBuffer, latticeTotal, siteX0, siteY0, siteW, siteH, siteBuffer, sitesParams, maximumSiteTapsPerDispatch: tapBudget }, abort.signal);
          timings.lattice += run.latticeMs; timings.sites += run.sitesMs; timings.siteDispatches += run.dispatches; latticePointsResolved += run.resolved;
        } else {
        // Pass 1: lattice materials (#581: an image-plane print's radiance per node, with its flags, and their host resolution).
        t0 = now();
        words[0] = latticeTotal;
        const latticeParams = band.upload("photivra-display-view-params-lattice", new Uint8Array(params.slice(0)), BUFFER_USAGE.UNIFORM);
        let latticeBuffer: GPUBuffer, pointFlags: GPUBuffer | null = null;
        if (image) {
          const pass = await image.runLattice(band, latticePipeline!, latticeParams, groupBuffer, groupWords, latticeTotal, abort.signal);
          latticeBuffer = pass.values; pointFlags = pass.flags; latticePointsResolved += pass.resolved;
        } else {
          latticeBuffer = band.buffer("photivra-display-view-lattice", latticeTotal * 4, BUFFER_USAGE.STORAGE | (blocked ? BUFFER_USAGE.COPY_SRC : 0));
          const latticeGroup = runtime.device.createBindGroup({ layout: latticePipeline!.getBindGroupLayout(0), entries: [
            { binding: 0, resource: { buffer: latticeParams } }, { binding: 1, resource: { buffer: groupBuffer } }, { binding: 2, resource: { buffer: latticeBuffer } }] });
          const [latticeData] = await runComputePass(runtime, band, latticePipeline!, [latticeGroup, materialGroup!], linearDispatch(latticeTotal, DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE, runtime.maximumWorkgroupsPerDimension),
            blocked ? [{ buffer: latticeBuffer, bytes: latticeTotal * 4 }] : [], abort.signal);
          await queueIdle(runtime, abort.signal);
          if (blocked) {
            // #492: with a wide disc nearly every site reads some uncertain lattice point, and its spread over every material would flag
            // it. The host resolves each uncertain point with the reference's own material lookup at the reference's lattice point
            // (createDisplayViewExpectedSignal's latticeU/latticeV), so the sites read exactly the reference's materials.
            const lattice = new Uint32Array(latticeData!, 0, latticeTotal);
            const resolved = resolveUncertainLattice(lattice, groupWords, signalInput);
            if (resolved > 0) latticeBuffer = band.upload("photivra-display-view-lattice-resolved", lattice, BUFFER_USAGE.STORAGE);
            latticePointsResolved += resolved;
          }
        }
        timings.lattice += now() - t0;
        // Pass 2: site moments, in chunks of whole workgroups of sites whose taps stay within the budget per dispatch (#492).
        t0 = now();
        const siteTotal = siteW * siteH, perDispatch = Math.max(DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE,
          Math.floor(tapBudget / Math.max(1, gather.tapCount) / DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE) * DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE);
        for (let siteFirst = 0; siteFirst < siteTotal; siteFirst += perDispatch) {
          checkAbort(abort.signal);
          words[0] = Math.min(perDispatch, siteTotal - siteFirst); words[51] = siteFirst;
          const chunk = new GpuResourceScope(runtime, band);
          try {
            const siteParams = chunk.upload("photivra-display-view-params-sites", new Uint8Array(params.slice(0)), BUFFER_USAGE.UNIFORM);
            const siteGroup = runtime.device.createBindGroup({ layout: sitesPipeline!.getBindGroupLayout(0), entries: [
              { binding: 0, resource: { buffer: siteParams } }, { binding: 1, resource: { buffer: groupBuffer } }, ...(tapsBuffer ? [{ binding: 2, resource: { buffer: tapsBuffer } }] : []),
              { binding: 3, resource: { buffer: tableBuffer! } }, { binding: 4, resource: { buffer: latticeBuffer } }, { binding: 5, resource: { buffer: siteBuffer } }, { binding: 6, resource: { buffer: pointFlags ?? spreadBuffer! } },] });
            await runComputePass(runtime, chunk, sitesPipeline!, siteGroup, linearDispatch(words[0], DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE, runtime.maximumWorkgroupsPerDimension), [], abort.signal);
            await queueIdle(runtime, abort.signal);
          } finally { chunk.release(); }
          timings.siteDispatches++;
        }
        words[51] = 0;
        timings.sites += now() - t0;
        }
        // Pass 3: display pixels.
        words[0] = count;
        const out = band.buffer("photivra-display-view-moments", count * 4 * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
        checkAbort(abort.signal);
        t0 = now();
        let data: ArrayBuffer | undefined;
        const run = async (contents = new Uint32Array(count * DISPLAY_VIEW_QUALITY_FLAG_WORDS)): Promise<Uint32Array> => {
          const pass = new GpuResourceScope(runtime, band);
          try {
            const flagBuffer = pass.upload("photivra-display-view-flags", contents, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
            const pixelParams = pass.upload("photivra-display-view-params-pixels", new Uint8Array(params.slice(0)), BUFFER_USAGE.UNIFORM);
            const pixelGroup = runtime.device.createBindGroup({ layout: pixelsPipeline.getBindGroupLayout(0), entries: [
              { binding: 0, resource: { buffer: pixelParams } }, { binding: 1, resource: { buffer: auxBuffer } }, { binding: 2, resource: { buffer: geometryBuffer } },
              { binding: 3, resource: { buffer: siteBuffer } }, { binding: 4, resource: { buffer: out } }, { binding: 5, resource: { buffer: flagBuffer } }] });
            const [moment, flagData] = await runComputePass(runtime, pass, pixelsPipeline, pixelGroup, linearDispatch(count, DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE, runtime.maximumWorkgroupsPerDimension),
              [{ buffer: out, bytes: count * 4 * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS }, { buffer: flagBuffer, bytes: count * 4 * DISPLAY_VIEW_QUALITY_FLAG_WORDS }], abort.signal) as [ArrayBuffer, ArrayBuffer];
            data = moment;
            return new Uint32Array(flagData, 0, count * DISPLAY_VIEW_QUALITY_FLAG_WORDS);
          } finally { pass.release(); }
        };
        const flagWords = neighbors ? await neighbors.dispatchWithNeighborRatios(setup, geometry, first, count, runtime.maximumStorageBindingBytes, run) : await run();
        timings.pixels += now() - t0;
        moments.set(new Float32Array(data!, 0, count * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS), first * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS);
        for (let i = 0; i < count; i++) {
          pixelFlags[first + i] = flagWords[DISPLAY_VIEW_QUALITY_FLAG_WORDS * i]!;
          masks[2 * (first + i)] = flagWords[DISPLAY_VIEW_QUALITY_FLAG_WORDS * i + 1]!; masks[2 * (first + i) + 1] = flagWords[DISPLAY_VIEW_QUALITY_FLAG_WORDS * i + 2]!;
        }
      } finally {
        band.release();
      }
      if (yieldControl && gate.due()) { await yieldControl(abort.signal); gate.restart(); }
    }
  } finally {
    scope.release();
  }
  checkAbort(abort.signal);
  // The reference's finishing per display pixel (float64).
  let t0 = now();
  const maximum = setup.bitDepth === 8 ? 255 : 65535, step = 1 / maximum;
  const samples = setup.bitDepth === 8 ? new Uint8Array(pixelCount * 3) : new Uint16Array(pixelCount * 3);
  const expected = new Float64Array(pixelCount * 3), noiseStd = new Float64Array(pixelCount * 3), saturated = new Float64Array(pixelCount);
  const meanBound = new Float32Array(pixelCount), varianceBound = new Float32Array(pixelCount);
  const flagged: number[] = [];
  let largestMean = 0, largestVariance = 0, sampleCount = 0, siteCount = 0;
  const counts = new Int32Array(geometry.buffer);
  // #533: each display pixel's saturated-pixel share from the kernel's mask (the reference's arithmetic, exact where it decided).
  const columnOverlaps = Array.from({ length: region.width }, (_, i) => overlaps((region.x + i) * shape.sx, (region.x + i + 1) * shape.sx, setup.frameWidth));
  for (let ry = 0, i = 0; ry < region.height; ry++) {
    const rowOverlaps = overlaps((region.y + ry) * shape.sy, (region.y + ry + 1) * shape.sy, setup.frameHeight);
    for (let rx = 0; rx < region.width; rx++, i++) saturated[i] = displayViewDecidedSaturation(columnOverlaps[rx]!, rowOverlaps, area, masks[2 * i]!, masks[2 * i + 1]!);
  }
  for (let ry = 0, i = 0; ry < region.height; ry++) {
    const rowWw = rowSums[ry]!.ww, ny = counts[(region.width + ry) * stride + 1]!;
    for (let rx = 0; rx < region.width; rx++, i++) {
      const pixels = columnSums[rx]!.ww * rowWw / (area * area), vy = region.y + ry, vx = region.x + rx, o = i * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS;
      let flag = (pixelFlags[i]! & DISPLAY_VIEW_QUALITY_FLAG.recompute) !== 0;
      for (let k = 0; k < DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS && !flag; k++) if (!Number.isFinite(moments[o + k]!)) flag = true;
      if (flag) { flagged.push(i); continue; }
      finishDisplayViewPixel(moments.subarray(o, o + 9), pixels, setup.seed, vy * setup.viewWidth + vx, step, maximum, samples, expected, noiseStd, i * 3);
      meanBound[i] = MARGIN * moments[o + 9]!;
      varianceBound[i] = MARGIN * moments[o + 10]! + quantizationBound(moments, o, meanBound[i]!, pixels, step);
      largestMean = Math.max(largestMean, meanBound[i]!); largestVariance = Math.max(largestVariance, varianceBound[i]!);
      const nx = counts[rx * stride + 1]!;
      sampleCount += nx * ny; siteCount += (nx + 2 * reach) * (ny + 2 * reach);
    }
  }
  timings.finishing = now() - t0;
  // Flagged display pixels: the reference's own pixels (a region render is byte-identical to the whole view's pixels).
  t0 = now();
  const recomputed: number[] = [], highlights: number[] = [];
  // #533: unflagged display pixels with an undecided real pixel take the reference's count only (their samples stay the kernel's).
  const undecided: number[] = [], isFlagged = new Uint8Array(pixelCount);
  for (const i of flagged) isFlagged[i] = 1;
  for (let i = 0; i < pixelCount; i++) if (isFlagged[i] === 0 && (pixelFlags[i]! & DISPLAY_VIEW_QUALITY_FLAG.highlightUndecided) !== 0) undecided.push(i);
  // #655 (G1): a lens view's flagged pixels are the setup's own lens signal's (the reference's expected signal through the lens).
  const recompute = lens ? lens.recompute : recomputeRuns;
  if (input.recomputeFlagged !== false) await recompute(setup, signalInput, undecided, abort, (first, run, part) => { for (let k = 0; k < run; k++) { saturated[first + k] = part.saturated[k]!; highlights.push(first + k); } });
  if (flagged.length > 0) {
    if (input.recomputeFlagged === false) {
      // Without recomputation a flagged pixel keeps the kernel's values where they are finite (its bound then does not hold).
      for (const i of flagged) {
        const o = i * DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS;
        let finite = true;
        for (let k = 0; k < DISPLAY_VIEW_QUALITY_OUTPUT_FLOATS && finite; k++) if (!Number.isFinite(moments[o + k]!)) finite = false;
        if (!finite) continue;
        const rx = i % region.width, ry = (i - rx) / region.width, pixels = columnSums[rx]!.ww * rowSums[ry]!.ww / (area * area);
        finishDisplayViewPixel(moments.subarray(o, o + 9), pixels, setup.seed, (region.y + ry) * setup.viewWidth + region.x + rx, step, maximum, samples, expected, noiseStd, i * 3);
        meanBound[i] = MARGIN * moments[o + 9]!; varianceBound[i] = MARGIN * moments[o + 10]! + quantizationBound(moments, o, meanBound[i]!, pixels, step);
      }
    } else await recompute(setup, signalInput, flagged, abort, (first, run, part) => {
      // The run's counts are the sums of its pixels' counts.
      samples.set(part.samples, first * 3); expected.set(part.expected, first * 3); noiseStd.set(part.noiseStd, first * 3); saturated.set(part.saturated, first);
      for (let k = 0; k < run; k++) { meanBound[first + k] = 0; varianceBound[first + k] = 0; recomputed.push(first + k); }
      sampleCount += part.sampleCount; siteCount += part.siteCount;
    });
  }
  timings.recompute = now() - t0;
  const relative = MARGIN * CPU_RELATIVE;
  const expectedValueBound: ImageKernelRelativeErrorBound = { kind: "relative-to-reference", relative, absolute: largestMean };
  const uncertain = flagged.length - recomputed.length + undecided.length - highlights.length;
  let saturatedPixelCount = 0;
  for (let i = 0; i < pixelCount; i++) saturatedPixelCount += saturated[i]!;
  return { samples, expected, noiseStd, sampleCount, siteCount, detailPixelCount: pixelCount, uniformPixelCount: 0, estimation: "exact-area-mean", saturated, saturatedPixelCount,
    execution: webGpuExecution(expectedValueBound, uncertain), expectedValueBound, varianceBound: { kind: "relative-to-reference", relative, absolute: largestVariance },
    expectedValueAbsoluteBound: meanBound, varianceAbsoluteBound: varianceBound, flaggedPixelIndices: Uint32Array.from(flagged), hostRecomputedPixelIndices: Uint32Array.from(recomputed),
    pixelFlags, highlightRecomputedPixelIndices: Uint32Array.from(highlights), tapsPerSite: lens ? lens.tapsPerSite : gather.tapCount, blockedSum: blocked, siteSumRelativeBound: floats[50]!, latticePointsResolved, stageMilliseconds: timings };
}

/**
 * The GPU setup the material modules read for a Quality render (#491's `createDisplayViewMaterialModules`). The composite module
 * recovers the exact lattice point from the kernel's float32 point with the request's query offsets and the scale of its own
 * query points. With diffraction kernels the reference has no query points: it evaluates each lattice group's points with the
 * lattice formula (p + 0.5 + f − W/2)·g, −(q + 0.5 + f − H/2)·g (`createDisplayViewExpectedSignal`). The lattice pass forms
 * exactly that point per group, so the module is given the groups as its offsets and that formula as the query points; the
 * module's own checks (the model at the frame's corners within 2⁻⁴⁸, the offsets' separation, at most 16 offsets) then apply to
 * them as to a Speed lattice. Without diffraction the request's own offsets and query points are the lattice already (each
 * group member's point is checked to be its offset's, `displayViewQualityGpuUnsupportedReason`).
 */
export function qualityMaterialSetup(gpu: DisplayViewGpuSetup): DisplayViewGpuSetup {
  const input = gpu.signalInput;
  if (!input.kernels) return gpu;
  const groups = displayViewSignalTables(input).groups, W = input.nativeWidth, H = input.nativeHeight, g = 2 / input.outputWidth;
  const offsets = groups.map((group) => ({ x: group.fx, y: group.fy, weight: 1 / groups.length }));
  const queryPoint = (x: number, y: number, o: number, out: Float64Array): void => {
    const group = groups[o]!;
    out[0] = latticeCoordinate(x, group.fx, W, g); out[1] = -latticeCoordinate(y, group.fy, H, g);
  };
  const { kernels: _kernels, ...rest } = input;
  void _kernels;
  return { ...gpu, signalInput: { ...rest, offsets, queryPoint } };
}

/** The material module of a Quality render's scene (see `qualityMaterialSetup`). */
export function qualityMaterialModule(modules: DisplayViewMaterialModules, gpu: DisplayViewGpuSetup, signal: AbortSignal): Promise<DisplayViewGpuMaterialModule> {
  return modules.moduleFor(qualityMaterialSetup(gpu), signal);
}

/** A normalized, symmetric site kernel of radius R for the self-check (a binned Gaussian of width `sigma` sites). */
function syntheticKernel(radius: number, sigma: number): Float64Array {
  const size = 2 * radius + 1, kernel = new Float64Array(size * size);
  let sum = 0;
  for (let v = -radius; v <= radius; v++) for (let u = -radius; u <= radius; u++) { const w = Math.exp(-0.5 * (u * u + v * v) / (sigma * sigma)); kernel[(v + radius) * size + u + radius] = w; sum += w; }
  for (let t = 0; t < kernel.length; t++) kernel[t] = kernel[t]! / sum;
  return kernel;
}

/**
 * The renderer's run-time self-checks (`DisplayViewGpuRenderer.conformanceCases`): a 38 × 26 checkerboard frame of 6 µm sites
 * shown at 13 × 9 (2.9 real pixels per display pixel) with the 2 × 2 box and a four-spot filter (16 offsets, four lattice groups),
 * the GPU against `renderDisplayView` within the a-priori bounds, every flagged pixel recomputed:
 *
 * - `display-view:quality:checkerboard-13x9-diffraction-ahd` (#479): synthetic radius-1 diffraction kernels at three spectral
 *   nodes, the AHD candidates at few electrons per site, the tap-list site pass;
 * - `display-view:quality:checkerboard-13x9-defocus-blocked` (#492): the engine's own defocus disc of 6.3 sites (radius 3) at
 *   every node, the bilinear demosaic (a defocused Speed request's route), the blocked site sum, and a tap budget that splits
 *   each band's site pass over several dispatches.
 */
async function runQualityConformance(handle: DisplayViewGpuRuntimeHandle, signal: AbortSignal | undefined, defocus: boolean): Promise<true | string> {
  const runtime = handle as WebGpuRuntime, { nativeWidth, nativeHeight, frameWidth, nodes } = CONFORMANCE_FRAME, { chart, scene } = conformanceChart();
  const offsets: { x: number; y: number; weight: number }[] = [];
  for (const [nx, ny] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] as const) for (const [ax, ay] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) offsets.push({ x: nx - ax, y: ny - ay, weight: 1 / 16 });
  const disc = defocus ? createDefocusDiscSiteKernel(6.3)! : null;
  const kernels = disc ? { radius: disc.radius, perNode: nodes.map(() => disc.weights) } : { radius: 1, perNode: [syntheticKernel(1, 0.6), syntheticKernel(1, 0.7), syntheticKernel(1, 0.8)] };
  const signalInput: DisplayViewExpectedSignalInput = { nativeWidth, nativeHeight, outputWidth: frameWidth, wavelengthsNm: nodes, electronsPerRadiance: conformanceResponses(defocus ? 1 : 0.1),
    offsets, kernels, scene, channelAt: conformanceChannelAt };
  const setup = conformanceSetup(signalInput, { perElectron: defocus ? 1 / 40000 : 1 / 4000, darkElectrons: 0.07, constantVariance: 2.5e-7 }, 479, 5 + (disc ? disc.radius : 0), signal,
    defocus ? {} : { candidates: [0, 1, 2, 3].map((p) => ahdCandidateKernels(p % 2, Math.floor(p / 2))),
      ahdChoice: { labMatrix: [[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]].map((row) => row.map((v, c) => v * [1.1, 1, 1.6][c]!)) } });
  const reference = await renderDisplayView(setup);
  return await withConformanceAbort(runtime, signal, async (abort, pipelines) => {
    const gather = defocus ? { blockedSum: true, maximumSiteTapsPerDispatch: 64 * 4 * (2 * 3 + 2) ** 2 } : {};
    const gpu = await renderDisplayViewQualityOnGpu(runtime, 1 << 20, { setup, signalInput, material: chartPresetMaterialModule(chart), ...gather }, abort, undefined, pipelines);
    if (defocus && (!gpu.blockedSum || gpu.stageMilliseconds.siteDispatches < 2)) return "the self-check did not run the blocked site sum.";
    // #533: the verdict includes the saturated-pixel count (the light squares sit at the white clip).
    return conformanceVerdict(reference, gpu);
  });
}
/** #479's self-check (see `runQualityConformance`). */
export const DISPLAY_VIEW_QUALITY_CONFORMANCE_CASE: DisplayViewGpuConformanceCase = { id: "display-view:quality:checkerboard-13x9-diffraction-ahd",
  run: (handle, signal) => runQualityConformance(handle, signal, false) };
/** #492's self-check of the defocus disc's blocked site sum (see `runQualityConformance`). */
export const DISPLAY_VIEW_QUALITY_DEFOCUS_CONFORMANCE_CASE: DisplayViewGpuConformanceCase = { id: "display-view:quality:checkerboard-13x9-defocus-blocked",
  run: (handle, signal) => runQualityConformance(handle, signal, true) };
/** #594: the Quality kernels' self-check cases, run before the first render that takes the Quality passes (`onDemandConformanceCases`). */
export const DISPLAY_VIEW_QUALITY_CONFORMANCE_CASES: readonly DisplayViewGpuConformanceCase[] = Object.freeze([DISPLAY_VIEW_QUALITY_CONFORMANCE_CASE, DISPLAY_VIEW_QUALITY_DEFOCUS_CONFORMANCE_CASE]);
/**
 * #661: loads the catalogue-lens passes (their own chunk, `display-view-lens-gpu.ts`) and hands them what they take from this chunk
 * and the session's (`DisplayViewLensHost`, in its order), so the lens chunk imports neither chunk's modules statically.
 */
export const loadDisplayViewLensGpu = (): Promise<DisplayViewLensGpu> => import("./display-view-lens-gpu.js").then((lens) => lens.bindDisplayViewLensHost([
  renderDisplayViewQualityOnGpu, [DISPLAY_VIEW_QUALITY_COMMON_WGSL, DISPLAY_VIEW_QUALITY_SITE_TAIL_WGSL, EXACT_SUM_WGSL, DISPLAY_VIEW_QUALITY_GROUP_WORDS, DISPLAY_VIEW_QUALITY_MAXIMUM_NODES,
    DISPLAY_VIEW_QUALITY_WORKGROUP_SIZE, chartCompositeMaterialWgsl], DISPLAY_VIEW_LATTICE, dwSplit, packChartScene, CONFORMANCE_FRAME, conformanceChannelAt, conformanceChart,
  conformanceResponses, conformanceSetup, conformanceVerdict, withConformanceAbort, ImageKernelExecutionError, BUFFER_USAGE, GpuResourceScope, linearDispatch, runComputePass, checkAbort, renderDisplayView, displayViewSignalTables, prepareEnvironmentLensFieldMapping]));
/** #658: what the renderer reads, as one tuple (no export names in the chunk); #661: and the catalogue-lens passes' loader. */
export const QUALITY_GPU_KIT = [DISPLAY_VIEW_QUALITY_CONFORMANCE_CASES, qualityMaterialModule, renderDisplayViewQualityOnGpu, loadDisplayViewLensGpu] as const;
