// SPDX-License-Identifier: Apache-2.0

/**
 * The registry of every speed-versus-accuracy choice (#395, owner rule of 2.20.0): one entry per choice that has a fast and an
 * exact (full) method, and per option record that accepts `fast` without a fast method yet. Every entry resolves through
 * `resolveFast` and `fastFormatDefault` (fast-resolution.ts): an option record's `fast`, else the top-level `fast`, else the
 * format default (fast for "srgb-8", "srgb-16" and the display view; exact for "dng", "jpeg", "png" and `simulateIdealReference`).
 *
 * Data only (a root export, so developers can read which choices exist), read by `test/fast-methods-registry.test.ts`, which
 * fails when an option accepts `fast` without an entry here, an entry lacks its resolver or its report, or a format's default
 * leaves the rule. Captures and display views do not import this module (tree-shaking leaves it out of their bundles). A new
 * fast method adds its entry here and to docs/API_STYLE.md, "Exact and fast modes".
 * @see docs/API_STYLE.md, "Exact and fast modes".
 */

import { freezeOwnedData } from "../core/owned-data.js";
/** One speed-versus-accuracy choice of {@link SIMULATE_CAPTURE_FAST_METHODS} (2.20.0). */
export interface SimulateCaptureFastMethod {
  /** A short id: the option path and, where one option has several fast methods, the method. */
  id: string;
  /**
   * The request path whose record takes the `fast` override (`allowKeys` path in simulate-capture.ts), or "fast" when only the
   * top-level flag sets it (a choice with no option record of its own).
   */
  override: string;
  /** "fast-and-exact": both methods exist; "exact-only": the record takes `fast`, but there is no fast method yet (reports false). */
  methods: "fast-and-exact" | "exact-only";
  /** Where it applies. */
  runs: readonly ("simulateCapture" | "simulateDisplayView" | "prepareDisplayView" | "developDngStageImage" | "developDngImage" | "simulateTypicalProcessing")[];
  /** The fast method and the exact one, in words (empty for exact-only). */
  fast: string;
  exact: string;
  /** Always true: no choice keeps its own default (the test checks it). */
  followsFormatDefault: true;
  /**
   * The resolver call in the source (`resolveFast(<record flag>, fastTop)`, or `fastTop` itself for a top-level choice), which the
   * test finds in the named file.
   */
  resolver: { file: string; call: string };
  /**
   * How the result reports it: the `diagnostics.fast.applied` key (true where the fast method ran), an assumption id the fast
   * method adds, or another result field. At least one; the test finds each assumption id in the source.
   */
  report: { applied?: string; assumption?: string; field?: string };
}

const CAPTURE = "src/facade/simulate-capture.ts", VIEW = "src/facade/simulate-display-view.ts";

/** 2.20.0: every speed-versus-accuracy choice of the capture facade and the display view (see the module comment); #683: frozen all the way down. */
export const SIMULATE_CAPTURE_FAST_METHODS: readonly SimulateCaptureFastMethod[] = /* @__PURE__ */ freezeOwnedData([
  { id: "lens.catalogue/field-grid", override: "lens.catalogue", methods: "fast-and-exact", runs: ["simulateCapture"],
    fast: "#568: the PSF blended over a field grid, with each site's expected electrons integrated from its taps' material spectra at use, verified per CFA phase against the exact chain; #629: with the box pixel aperture, each lattice point's box-integrated spectral radiance and one kernel per site; #825 (2.31.0): with sensor.antiAliasing on fast requests only, the filter's spots as query offsets beside the box's nodes (an exact request with the filter takes the exact method); #855 (2.31.0): on an exact request, the grid's edge check (tolerance 1e-3) sends a grid over it to the exact chain",
    exact: "the environment PSF quadrature with the PSF resolved at each query point", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(catalogueFast, fastTop)" }, report: { applied: "lens.catalogue", assumption: "fast.lens.catalogue" } },
  { id: "lens.catalogue/field-grid-cells", override: "fast", methods: "fast-and-exact", runs: ["simulateCapture"],
    fast: "#603: when the field-grid method runs on a fast request, at least 4 grid cells per field interval (2.20.0's grid); #839 (2.31.0): 10 for a lens with the fisheye projection, whose fallbacks made 4 cells slower",
    exact: "#855 (2.31.0): at least 20 cells per field interval, with a grid line at each kink and the edge check, when the field-grid method runs on an exact request (lens.catalogue fast: true with an export or fast: false); 10 cells from 2.22.0 to 2.30.0", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "lensKit![LK_CATALOGUE_FAST_GRID_SUBDIVISIONS](catalogue!.kind === \"fisheye\", fastTop)" }, report: { assumption: "fast.lens.catalogue" } },
  { id: "lens.catalogue/cats-eye", override: "lens.catalogue", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#567: with lens.defocus, the lens's bokeh without its cat's eye (the axis kernel everywhere); #741 (2.29.0): on a layered chart scene, each surface's bokeh kernel without its cat's eye",
    exact: "the cat's eye shaped at each field point (fast wides and normals)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(catalogueFast, fastTop)" }, report: { applied: "lens.catalogue", assumption: "fast.lens.catalogue.catsEye" } },
  { id: "lens.catalogue/view-psf-zones", override: "lens.catalogue", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#569 (H1): 64 field zones along the longer side, each with the PSF at its center; #741 (2.29.0): also the PSF that follows a layered chart scene's sum, in its captures and views",
    exact: "one zone per site: the PSF at each site centre", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(catalogueFast, fastTop)" }, report: { applied: "lens.catalogue", assumption: "view.lensPsf" } },
  { id: "lens.catalogue/view-uniform-window", override: "lens.catalogue", methods: "fast-and-exact", runs: ["simulateDisplayView", "prepareDisplayView"],
    fast: "#655: on the CPU, with a chart or material scene, a site whose every kernel tap reads one material takes the field factor to second order about the site (its zone kernel's sum and first and second moments per spectral node; measured within 2.7·10⁻⁸ relative of the full method on every catalogue lens)",
    exact: "every kernel tap with its own field factor", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "catalogueFastRequested && provider.chartMaterialAt !== undefined" }, report: { applied: "lens.catalogue", assumption: "view.lensPsf" } },
  { id: "lens.catalogue/view-offset-expansion", override: "lens.catalogue", methods: "fast-and-exact", runs: ["simulateDisplayView", "prepareDisplayView"],
    fast: "#685: on the CPU, with a chart or material scene and more than one query offset (the box pixel aperture, the four-spot filter), each offset's plane point and field factor to second order about its nearest site centre (from the 3 × 3 mapped site centres) instead of one lens mapping per offset, and a lattice point whose offsets read one material takes (Σ w·F)·L once; not for fisheyes",
    exact: "each query offset through the lens (one mapping per offset), its spectrum added in offset order", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "catalogueFastRequested && provider.chartMaterialAt !== undefined" }, report: { applied: "lens.catalogue", assumption: "view.lensPsf" } },
  { id: "lens.catalogue/flare-veil-mean", override: "lens.catalogue", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#632: with flare, the veiling glare's frame mean read on every n-th site per axis, n = ⌈√(W·H / 65,536)⌉ (at most about 65,536 lattice points); #826 (2.31.0): with sensor.antiAliasing too, the mean read through the filter's spots",
    exact: "the mean over every native site; with flare an exact capture's per-site signal takes each site's exact kernels", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(catalogueFast, fastTop)" }, report: { assumption: "lens.catalogue.flare" } },
  { id: "lens.diffraction/kernel-window", override: "lens.diffraction", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#732: without kernelRadiusSamples, the Airy kernel window reaches the second dark ring at the longest spectral node (where that is fewer sites than the third), within an a-priori bound",
    exact: "the window reaches the third dark ring at the longest node (capped at 32 sites); an explicit kernelRadiusSamples always wins", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(diffractionFast, fastTop)" }, report: { applied: "lens.diffraction", assumption: "fast.lens.diffraction" } },
  { id: "lens.diffraction/rolling-shutter-taps", override: "lens.diffraction", methods: "fast-and-exact", runs: ["simulateCapture"],
    fast: "#565: under rolling-shutter rotation (#551: or subject motion), each PSF tap reads the scene at its own source point",
    exact: "each tap reads the scene at its site-lattice point (ties on chart boundaries resolve as on the lattice)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(diffractionFast, fastTop)" }, report: { applied: "lens.diffraction", assumption: "fast.lens.diffraction" } },
  { id: "lens.catalogue/rolling-shutter-taps", override: "lens.catalogue", methods: "fast-and-exact", runs: ["simulateCapture"],
    fast: "#588: under rolling-shutter rotation, each catalogue PSF tap reads the scene at its own source point",
    exact: "each tap reads the scene at its site-lattice point (ties on chart boundaries resolve as on the lattice)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(catalogueFast, fastTop)" }, report: { applied: "lens.catalogue", assumption: "fast.lens.catalogue" } },
  { id: "output.lensCorrections/view-footprint", override: "fast", methods: "fast-and-exact", runs: ["simulateDisplayView", "prepareDisplayView"],
    fast: "#628, #808: each display pixel reads the developed rectangle its corrected rectangle maps to, each developed pixel with the vignetting gain at its " +
      "center: area-averaged on the exact area mean; on the stratified estimate each sampled output pixel reads the four developed pixels around its source " +
      "point on the rectangle's linear map, with the capture's bilinear weights; within mean 0.04 and worst 2 ΔE00 of the exact method on #808's band (AHD), " +
      "worst 4.7 with the bilinear demosaic on the same band at 1536 x 1024; 30 to 60 % more CPU time than 2.29.0 where the stratified estimate runs",
    exact: "each output pixel reads its source point's four developed pixels with the capture's bilinear weights and gain, rendered from their combined moments (bilinear demosaic, per-component tone curves)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "{ fast: fastTop, ...(sharpening ? { sharpening } : {})" }, report: { assumption: "view.lensCorrections" } },
  { id: "view.uniform-pixel-sampling", override: "fast", methods: "fast-and-exact", runs: ["simulateDisplayView", "prepareDisplayView"],
    fast: "(H2) a quarter of the samples per axis in display pixels whose pilot finds no detail",
    exact: "the full samples per axis in every display pixel", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "uniformSampling: fastTop" }, report: { assumption: "view.estimation" } },
  { id: "motion.shutter.rolling/view-row-bands", override: "fast", methods: "fast-and-exact", runs: ["simulateDisplayView", "prepareDisplayView"],
    fast: "#651: on the CPU, with camera rotation under a rolling shutter and the defocus disc regrouped, rows in fixed bands of at most 63 (odd) that read the scene, for every render of the request, at their middle row's instants (the in-focus image shifts by at most 1/128 site; view.defocus rollingBands)",
    exact: "every row at its own instants, regrouped by rows: the same sum as each tap at the site's instants", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "rollingBands: fastTop" }, report: { assumption: "view.defocus" } },
  { id: "prepareDisplayView.gpu", override: "fast", methods: "fast-and-exact", runs: ["prepareDisplayView"],
    fast: "gpu \"auto\": WebGPU float32 where a conforming device supports the request (a bounded approximation), else the CPU reference; and (2.29.0, #750) layered chart scenes on the planar map: the layered sum's taps and sites in float32 within an a-priori bound, each tap's visibility the CPU reference's",
    exact: "gpu \"off\": the CPU reference; an explicit gpu wins", followsFormatDefault: true,
    resolver: { file: VIEW, call: "parsePrepareDisplayViewOptions(prepareOptions, (options as { fast?: unknown } | null | undefined)?.fast !== false)" },
    report: { field: "diagnostics.fast.execution" } },
  { id: "illumination/image-plane-gpu", override: "fast", methods: "fast-and-exact", runs: ["prepareDisplayView"],
    fast: "#597: gpu \"auto\": an image-plane print under mixed lighting on WebGPU (float32, a bounded approximation): the print's Quality passes light each lattice " +
      "point per spectral node from the light's spectra and parts (Speed requests too, without site kernels); flagged points resolved on the host",
    exact: "gpu \"off\": the CPU reference integrates each site from the lit radiance per spectral node in float64; an explicit gpu wins", followsFormatDefault: true,
    resolver: { file: VIEW, call: "parsePrepareDisplayViewOptions(prepareOptions, (options as { fast?: unknown } | null | undefined)?.fast !== false)" },
    report: { field: "diagnostics.fast.execution" } },
  { id: "sensor.spectralStepNanometers", override: "fast", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#590: the default spectral step is 20 nm under any light; under a spiky one (R(20) > 0.01) sensor.spectralSpikiness notes the possible cast",
    exact: "5 nm under a spiky light, else 20 nm (an explicit sensor.spectralStepNanometers always wins)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "fastTop || !spiky" }, report: { applied: "sensor.spectralStepNanometers", assumption: "sensor.spectralSpikiness" } },
  { id: "sensor.midGrey", override: "fast", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#535: the mid-gray noise figure is not computed (about 0.3 ms)", exact: "result.sensor.midGrey is computed", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "fastTop ? undefined : 0" }, report: { field: "sensor.midGrey" } },
  { id: "motion.subject/temporal-midpoints", override: "motion.subject", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#551: with the default count and a still camera, one temporal midpoint per site of the subject's streak plus one, when that is fewer than the default (8 fast, 16 exact)",
    exact: "the default temporal midpoints: 8 on a fast request, 16 on an exact one (sensor.temporalSampleCount; an explicit count always wins)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(subjectFast, fastTop)" }, report: { applied: "motion.subject", assumption: "fast.motion.subject" } },
  { id: "dngImport.warpRectilinear", override: "fast", methods: "fast-and-exact", runs: ["developDngStageImage", "simulateTypicalProcessing"],
    fast: "#600: an imported DNG's WarpRectilinear opcode resampled bilinearly", exact: "cubic convolution (Keys, a = −0.75, the DNG SDK's kernel); default fast unless format names an export", followsFormatDefault: true,
    resolver: { file: "src/capture/dng-stage-image.ts", call: "resolveFast(options.fast, fastFormatDefault(format, \"capture\"))" }, report: { field: "fast" } },
  { id: "developDngImage/demosaic", override: "fast", methods: "fast-and-exact", runs: ["developDngImage", "simulateTypicalProcessing"],
    fast: "#607 (2.24.0): an imported DNG's mosaic demosaiced with the built-in bilinear kernels, and WarpRectilinear resampled bilinearly",
    exact: "adaptive homogeneity-directed demosaicing (AHD, Hirakawa & Parks 2005) and cubic-convolution WarpRectilinear; default fast for srgb-8 and srgb-16", followsFormatDefault: true,
    resolver: { file: "src/capture/dng-development.ts", call: "resolveFast(options.fast, fastFormatDefault(format, \"capture\"))" }, report: { field: "fast" } },
  { id: "developDngImage/size.half", override: "fast", methods: "fast-and-exact", runs: ["developDngImage"],
    fast: "#622 (2.25.0): with size \"half\", each 2 × 2 CFA repeat binned into one RGB pixel (the mean of its sites of each color) instead of a full-size demosaic",
    exact: "the full-size exact development (AHD) averaged over each 2 × 2 block in linear light before the tone curve; default fast for srgb-8 and srgb-16", followsFormatDefault: true,
    resolver: { file: "src/capture/dng-development.ts", call: "resolveFast(options.fast, fastFormatDefault(format, \"capture\"))" }, report: { field: "demosaic" } },
  { id: "simulateTypicalProcessing/local-tone-mapping", override: "localToneMapping", methods: "fast-and-exact", runs: ["simulateTypicalProcessing"],
    fast: "#740: the Durand-Dorsey base layer by the paper's piecewise-linear bilateral filter with spatial downsampling",
    exact: "the direct bilateral filter of log10 luminance over each pixel's window of radius ceil(3 sigma), refused above 2e11 tap evaluations; default fast for srgb-8 and srgb-16",
    followsFormatDefault: true,
    resolver: { file: "src/facade/typical-processing.ts", call: "resolveFast(ltm.fast as boolean | undefined, fast)" },
    report: { assumption: "fast.simulateTypicalProcessing.localToneMapping", field: "fast.applied.localToneMapping" } },
  { id: "output.toneCurve/view-luminance-moments", override: "fast", methods: "fast-and-exact", runs: ["simulateDisplayView", "prepareDisplayView"],
    fast: "#593: a luminance tone curve's moments by an 8-point Gauss–Hermite rule in luminance where its range stays clear of L = 0 (else the full rule)",
    exact: "a composite 4 × 16-point Gauss–Legendre rule over the luminance's ±8.5σ, split at L = 0", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "rendering: fastTop" }, report: { assumption: "view.rendering" } },
  { id: "output.highlightMode.reconstruct/view-moments", override: "fast", methods: "fast-and-exact", runs: ["simulateDisplayView", "prepareDisplayView"],
    fast: "#593, #601: where the reconstruct blend or the desaturation is within reach, the development chain integrated with 6 Gauss–Hermite points per axis (216 nodes); #656: 3 points per axis (27 nodes) where every channel's standard deviation is below 0.01 and no kink of the chain (an output clip, the desaturation's start, zero luminance) lies within 8.5σ of the mean",
    exact: "16 points per axis (4,096 nodes)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "rendering: fastTop" }, report: { assumption: "view.rendering" } },
  { id: "prepareDisplayView.gpu/view-coupled-moments", override: "fast", methods: "fast-and-exact", runs: ["prepareDisplayView"],
    fast: "#593, #601: the WebGPU Speed and Quality kernels' coupled steps with the fast rules (8-point Gauss–Hermite in luminance; 3 or 6 points per axis for the chain, #656), float32 within the a-priori bound",
    exact: "the same kernels with the full rules (4 × 16 Gauss–Legendre; 16 points per axis), fast: false with an explicit gpu", followsFormatDefault: true,
    resolver: { file: "src/gpu/wgsl-display-view-coupled.ts", call: "out[L_FAST] = r.fast ? 1 : 0" }, report: { assumption: "view.rendering" } },
  { id: "output.highlightMode.reconstruct-neighbors/region-ratios", override: "fast", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#602: each clipped region takes the mean color ratios of the unclipped pixels within 2 pixels of it; #605: on the WebGPU display view too (the host's ratios, the rebuild in float32 within the a-priori bound)",
    exact: "the ratios' harmonic (Laplace) interpolation inward from the region's unclipped neighbors (successive over-relaxation), on the CPU and the WebGPU display view alike", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "const neighborFast = fastTop" }, report: { assumption: "output.highlightMode.reconstructNeighbors" } },
  { id: "scene.layers/occlusion-samples", override: "fast", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "#652: a layered chart scene's occlusion at card edges integrated in 4 rows of Py per site of each pupil region's footprint (exact along each row)",
    exact: "16 rows per site of footprint (the default of DNG, JPEG and PNG exports, simulateIdealReference and fast: false)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "layers: fastTop" }, report: { assumption: "scene.layers" } },
  { id: "lens.diffraction", override: "lens.diffraction", methods: "exact-only", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "", exact: "the diffraction kernels (a fast method only under rolling-shutter rotation, above)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "resolveFast(diffractionFast, fastTop)" }, report: { applied: "lens.diffraction" } },
  { id: "sensor.antiAliasing", override: "sensor.antiAliasing", methods: "exact-only", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "", exact: "the point-splitting filter", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "fastInUse" }, report: { applied: "sensor.antiAliasing" } },
  { id: "sensor.pixelAperture.box", override: "sensor.pixelAperture", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "2.24.0: the default N × N midpoint rule takes N = 4 samples per axis", exact: "N = 8 samples per axis (an explicit sensor.pixelAperture.samplesPerAxis always wins)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "boxDefaultSamples(resolveFast(boxFast, fastTop))" }, report: { applied: "sensor.pixelAperture.box", assumption: "sensor.pixelAperture" } },
  { id: "sensor.temporalSampleCount", override: "fast", methods: "fast-and-exact", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "2.24.0: with camera rotation or subject motion, the default count is 8 temporal midpoints",
    exact: "16 temporal midpoints (an explicit sensor.temporalSampleCount always wins)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "fastTop ? ROTATING_TEMPORAL_SAMPLE_COUNT : EXACT_MOTION_TEMPORAL_SAMPLE_COUNT" }, report: { applied: "sensor.temporalSampleCount", assumption: "sensor.temporalSampleCount" } },
  { id: "output.demosaic.ahd", override: "output.demosaic", methods: "exact-only", runs: ["simulateCapture", "simulateDisplayView", "prepareDisplayView"],
    fast: "", exact: "the AHD demosaic of the capture; in the display view, AHD's two linear candidates and its choice on the noise-free mosaic (2.22.0: no low-signal correction, so no fast method)", followsFormatDefault: true,
    resolver: { file: CAPTURE, call: "[\"output.demosaic.ahd\", ahd, demosaicFast]" }, report: { applied: "output.demosaic.ahd" } }
] as const satisfies readonly SimulateCaptureFastMethod[]);
