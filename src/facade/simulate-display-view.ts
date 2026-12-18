// SPDX-License-Identifier: Apache-2.0

/**
 * The public entry point of the display view (`simulateDisplayView`) and its renderer. `simulate-capture.ts` resolves the
 * request (`runCapture`) and calls the renderer it is given, so a bundle that imports only `simulateCapture` or
 * `simulateIdealReference` does not contain the display view (`display-view.ts`) or the portable evaluations it uses.
 * The design and its error analysis are in docs/DISPLAY_VIEW.md.
 */

// Types only: the coupled rendering steps (#593, #601) are loaded on demand, when a view asks for them.
import type { DisplayViewCoupledRendering, DisplayViewRenderingChoice } from "./display-view-rendering.js";
import type { SdrToneCurveParameters } from "../output/sdr-rendering.js";
import { ENGINE_API_VERSION } from "../core/version.js";
import { resolvePortableColorTemperatureWhiteBalance } from "../color/white-balance.js";
import { resolveCaptureColorModel } from "../color/capture-color.js";
import { prepareSensorColorDevelopment } from "../color/sensor-color-development.js";
import { buildExpectedSignalInput } from "./expected-signal-setup.js";
import { regroupedDefocusCheaper, type DisplayViewExpectedSignalInput } from "./expected-signal.js";
import { resolveSensorReadoutRegime } from "../sensor/raw-readout.js";
import { resolvePortableChartScene, type ChartScene } from "./chart-scenes.js";
import { resolvePortableCaptureIlluminant, calculateIlluminantIrradianceScale } from "./scene-radiance.js";
import { ahdCandidateKernels, checkDeprecatedGridKeys, createDisplayViewExpectedSignal, drawDisplayPixel, overlaps, renderDisplayView, unsharpNoiseGain, type DisplayViewChannelReadout, type DisplayViewCorrection,
  type DisplayViewCorrectionStateKeys, type DisplayViewCorrectionStateSet, type DisplayViewExpectedSignal, type DisplayViewRenderResult, type DisplayViewSetup,
  EXACT_AREA_MEAN_MAX_PIXELS } from "./display-view.js";
import { runCapture, apertureNodeOffsets, bilinearPhaseProfiles, clockMs, fail, sceneIlluminantWhiteBalance, CAMERA_TO_XYZ, CHANNELS, DARK_CURRENT_ELECTRONS_PER_SECOND, FACADE_EVIDENCE,
  SIMULATE_CAPTURE_FACADE_VERSION, DISPLAY_VIEW_WITHOUT_VIEW, allowKeys, parseDisplayViewOption, type DisplayViewResult, type DisplayViewRunContext, type ParsedDisplayView,
  type SimulateCaptureAssumption, type SimulateCaptureOptions, type SimulateDisplayViewOptions } from "./simulate-capture.js";
import { createHostYield } from "./host-yield.js";
import { OK_RENDER_DISPLAY_VIEW_DETAIL, optInKit, QK_CREATE_DISPLAY_VIEW_COUPLED_RENDERING, qualityKit } from "./on-demand-kits.js";
import { createDefocusDiscSiteKernel } from "../optics/defocus-disc-kernel.js";
import { calculateDefocusCircle } from "../optics/depth-of-field.js";
import { FOCUS_MASK_LABEL, focusMaskScore, type DisplayViewFocusMask } from "./focus-mask.js";
import { siteKernelRuns } from "../optics/site-kernel-runs.js";
import { loadKernels, resolveKernels } from "../core/backends.js";
import { cpuDisplayViewExecution, parsePrepareDisplayViewOptions, type DisplayViewExecution, type DisplayViewGpuRequest, type PrepareDisplayViewOptions } from "./display-view-gpu.js";
import type { DisplayViewGpuSession } from "./display-view-gpu-session.js";

export { serializeDisplayViewCorrectionStates, bindDisplayViewCorrectionStates, type DisplayViewCorrectionStateKeys, type DisplayViewCorrectionStateSet } from "./display-view.js";

/**
 * The display view of a capture request: the image the real full-resolution capture (`simulateCapture(options)`) would
 * give after it is resized to `view.width` × `view.height` by area averaging in linear light, estimated at a cost that
 * follows the display pixels, not the capture's. Optics (lens diffraction, the anti-aliasing filter, the pixel aperture)
 * act at the real pixel pitch; the colour mosaic, demosaic and development are those of the real pixels; the noise is
 * that of the average of the real pixels, demosaic correlation included; exposure, white balance and tone are the
 * capture's. The result is labelled `kind: "display-view"`; it is not a capture.
 * @see docs/DISPLAY_VIEW.md and docs/QUICK_START.md, "Display view".
 */
export async function simulateDisplayView(options: SimulateCaptureOptions, view: SimulateDisplayViewOptions): Promise<DisplayViewResult> {
  return await runCapture(options, "display-view", view, (context) => renderDisplayViewResult(context)) as DisplayViewResult;
}
/** Options of one {@link PreparedDisplayView} render. */
export interface PreparedDisplayViewRenderOptions {
  /** Aborting cancels this render only; the promise rejects with a domain error. The request's own `signal` applies to preparing only. */
  signal?: AbortSignal;
}
/**
 * 2.7: a display-view request resolved once (`prepareDisplayView`). `render(view)` gives the same result as
 * `simulateDisplayView(options, view)` for the prepared options, byte for byte (samples, view, exposure, scene, diagnostics
 * and assumptions; only `diagnostics.timingsMs` differ, and they cover the render only), without repeating the request's
 * setup: use it to render one view in many regions, for example on each worker of a progressive display.
 */
export interface PreparedDisplayView {
  /**
   * Renders a view of the prepared request. Renders may run concurrently; they share no state except read-only setup. With `gpu: "auto"`
   * or `"require"` (#481) GPU renders of one prepared view run one at a time on its device, and `diagnostics.fast.execution`
   * says whether the GPU or the CPU reference rendered the view, and why.
   */
  render(view: SimulateDisplayViewOptions, renderOptions?: PreparedDisplayViewRenderOptions): Promise<DisplayViewResult>;
  /**
   * 2.11 (#481): releases the WebGPU device the view acquired (none with `gpu: "off"`, or when `gpuDevice` gave an accelerator,
   * whose device its owner keeps). Later renders run the CPU reference labelled `fallbackReason: "disposed"` (`"auto"`) or fail
   * with that reason (`"require"`). Idempotent.
   */
  dispose(): void;
  /**
   * 2.30.0 (#821): the in-focus mask of a view without rendering it: the `view.focusMask` that `render` returns for
   * `{ width, height, region, focusMask: { circleOfConfusionMm } }`, value for value, on every renderer (the mask is analytic and
   * computed before the renderer is chosen). `circleOfConfusionMm` defaults to the frame's diagonal / 1500, as in `render`. The view
   * is checked as `render` checks it, under this method's names (`focusMask.width`, `focusMask.region.x`, ...); any other key is refused
   * with `InvalidConfigurationError` (#840). It reads no pixels and uses no GPU, so it costs a few milliseconds where a render costs
   * seconds, and it still answers after `dispose()`.
   */
  focusMask(options: { width: number; height: number; region?: { x: number; y: number; width: number; height: number }; circleOfConfusionMm?: number }): DisplayViewFocusMask;
  /**
   * 2.10 (#447), deprecated in 2.22.0: was the key of this request's AHD low-signal correction states. The view has no such
   * states since 2.22.0 (docs/DISPLAY_VIEW.md, "AHD at low signal"), so this returns null for every request.
   * @deprecated Since 2.22.0: always null. Removed in 3.0.0.
   */
  correctionKey(): string | null;
  /**
   * 2.10 (#447), deprecated in 2.22.0: was the grid keys of the correction states a render of `view` read. Since 2.22.0 it checks
   * `view` as `render` does and returns `{ key: "", gridKeys }` with no grid keys, for every request; it renders nothing.
   * @deprecated Since 2.22.0: returns no grid keys. Removed in 3.0.0.
   */
  collectCorrectionStates(view: SimulateDisplayViewOptions, renderOptions?: PreparedDisplayViewRenderOptions): Promise<DisplayViewCorrectionStateKeys>;
  /**
   * 2.10 (#447), deprecated in 2.22.0: computed correction states. Since 2.22.0 it checks that `gridKeys` is an Int32Array of
   * grid keys (integers in [0, 97³)) and returns `{ key: "", gridKeys, values }` with no states, for every request; it computes nothing.
   * @deprecated Since 2.22.0: returns no states. Removed in 3.0.0.
   */
  computeCorrectionStates(gridKeys: Int32Array, renderOptions?: PreparedDisplayViewRenderOptions): Promise<DisplayViewCorrectionStateSet>;
}
/**
 * 2.7 (#387): resolves a {@link simulateDisplayView} request once, without a view, and returns a handle whose `render(view)`
 * renders its views. The setup it does once (request validation, the camera, lens, scene, chart and illuminant, the channel
 * responses through the environment chain, the diffraction kernels, readout moments, demosaic tables and colour matrix) costs
 * about 0.3–1.3 s per call on a 24 MP request; a region costs only its own pixels. Errors in the request are raised here;
 * errors in the view by `render`.
 *
 * 2.11 (#481): `prepareOptions.gpu` chooses the renderer: `"off"` is the CPU reference, today's bytes; `"auto"` renders
 * on WebGPU when a conforming device is available and the request is supported, else on the CPU, labelled; `"require"` fails
 * instead of falling back (`ImageKernelExecutionError`, acquisition failures here, later ones from `render`). 2.20.0: the default is
 * `"auto"` when the request resolves to fast (the view's default) and `"off"` with `fast: false`. `gpuDevice` is a
 * WebGPU entry point or an `ImageKernelAccelerator` whose device the view shares; without it the engine acquires one device
 * for the prepared view (the request's `signal` aborts the acquisition) and `dispose()` releases it. The realm's
 * `setWebGpuEnabled(false)` vetoes both GPU modes (`webgpu-disabled`). See docs/DISPLAY_VIEW.md, "Rendering on the GPU".
 * @see docs/QUICK_START.md, "Display view".
 */
export async function prepareDisplayView(options: SimulateCaptureOptions, prepareOptions?: PrepareDisplayViewOptions): Promise<PreparedDisplayView> {
  // 2.20.0: the GPU follows the request's fast (the display view's default is fast): "auto" when fast, "off" when exact.
  const gpuOptions = parsePrepareDisplayViewOptions(prepareOptions, (options as { fast?: unknown } | null | undefined)?.fast !== false);
  // #948: the view's WebAssembly decision, read once when it is prepared.
  const kernels = resolveKernels(gpuOptions.wasm, true);
  let frameWidth = 0, frameHeight = 0;
  const prepared = await runCapture(options, "display-view", DISPLAY_VIEW_WITHOUT_VIEW, (context) => {
    frameWidth = context.width; frameHeight = context.height;
    return prepareView(context, kernels);
  }) as PreparedViewParts;
  // The GPU code is loaded only when a GPU mode asks for it, so bundles on the default stay without it.
  const session: DisplayViewGpuSession | null = gpuOptions.gpu === "off" ? null :
    await (await import("./display-view-gpu-session.js")).openDisplayViewGpuSession(gpuOptions, prepared.gpuRequest, (options as { signal?: AbortSignal }).signal);
  /** One call's start times, cancellation (its own signal) and yielding. */
  const runOf = (renderOptions: PreparedDisplayViewRenderOptions | undefined): ViewRun => {
    const started = Date.now(), viewStarted = clockMs();
    const signal = renderOptions === undefined ? undefined : allowKeys(renderOptions, "render options", ["signal"]).signal as AbortSignal | undefined;
    if (signal !== undefined && (typeof signal !== "object" || signal === null || typeof signal.aborted !== "boolean")) fail("signal must be an AbortSignal.");
    const checkAbort = (): void => { if (signal?.aborted) fail("simulateCapture aborted."); };
    checkAbort();
    return { started, viewStarted, checkAbort, yieldControl: createHostYield().yieldControl, signal };
  };
  const handle: PreparedDisplayView = Object.freeze({
    async render(view: SimulateDisplayViewOptions, renderOptions?: PreparedDisplayViewRenderOptions): Promise<DisplayViewResult> {
      const run = runOf(renderOptions);
      return prepared.render(parseDisplayViewOption(view, frameWidth, frameHeight), run, undefined, session);
    },
    dispose(): void { session?.dispose(); },
    focusMask(options: Parameters<PreparedDisplayView["focusMask"]>[0]): DisplayViewFocusMask {
      return prepared.focusMask(parseDisplayViewOption(options ?? {}, frameWidth, frameHeight, "focusMask"));
    },
    // Deprecated since 2.22.0 (no correction states); kept until 3.0.0.
    correctionKey(): string | null { return null; },
    // async: a failed check rejects the promise, as before.
    async collectCorrectionStates(view: SimulateDisplayViewOptions, renderOptions?: PreparedDisplayViewRenderOptions): Promise<DisplayViewCorrectionStateKeys> {
      runOf(renderOptions);
      parseDisplayViewOption(view, frameWidth, frameHeight);
      return { key: "", gridKeys: new Int32Array(0) };
    },
    async computeCorrectionStates(gridKeys: Int32Array, renderOptions?: PreparedDisplayViewRenderOptions): Promise<DisplayViewCorrectionStateSet> {
      runOf(renderOptions);
      checkDeprecatedGridKeys(gridKeys, "computeCorrectionStates");
      return { key: "", gridKeys: new Int32Array(0), values: new Float64Array(0) };
    }
  });
  PREPARED_PARTS.set(handle, [prepared, session, runOf]);
  return handle;
}
/** #660: each prepared view's parts (its request-level parts, GPU session and per-call run), for the functions that are not methods of the handle. */
const PREPARED_PARTS = new WeakMap<PreparedDisplayView, readonly [PreparedViewParts, DisplayViewGpuSession | null, (renderOptions: PreparedDisplayViewRenderOptions | undefined) => ViewRun]>();
/** Internal (#660): the parts of a view returned by `prepareDisplayView`. */
export function preparedDisplayViewParts(prepared: PreparedDisplayView, caller: string): readonly [PreparedViewParts, DisplayViewGpuSession | null, (renderOptions: PreparedDisplayViewRenderOptions | undefined) => ViewRun] {
  const parts = PREPARED_PARTS.get(prepared);
  if (!parts) fail(caller + " needs a view returned by prepareDisplayView.");
  return parts;
}
/**
 * Internal (not exported from the package): renders a view of a prepared view as `render` does (the same GPU session and labels)
 * and also returns the renderer's noise-free expected linear values and noise standard deviations, whichever renderer ran (#480's
 * GPU producer, `scripts/lib/display-view-gpu-page.mjs`).
 */
export async function renderPreparedDisplayViewWithInternals(prepared: PreparedDisplayView, view: SimulateDisplayViewOptions, renderOptions?: PreparedDisplayViewRenderOptions):
  Promise<{ result: DisplayViewResult; internals: DisplayViewRenderResult }> {
  const [parts, session, runOf] = preparedDisplayViewParts(prepared, "renderPreparedDisplayViewWithInternals"), internals: ViewInternals = {};
  const result = await parts.render(parseDisplayViewOption(view, parts.context.width, parts.context.height), runOf(renderOptions), internals, session);
  return { result, internals: internals.value! };
}
/**
 * Internal (not exported from the package): the display view plus its noise-free expected linear values and noise standard
 * deviations, for the validation scripts and tests.
 */
export async function simulateDisplayViewWithInternals(options: SimulateCaptureOptions, view: SimulateDisplayViewOptions):
  Promise<{ result: DisplayViewResult; internals: DisplayViewRenderResult; signal: DisplayViewExpectedSignal; setup: DisplayViewSetup; signalInput: DisplayViewExpectedSignalInput }> {
  const internals: ViewInternals = {};
  const result = await runCapture(options, "display-view", view, (context) => renderDisplayViewResult(context, internals)) as DisplayViewResult;
  return { result, internals: internals.value!, signal: internals.signal!, setup: internals.setup!, signalInput: internals.signalInput! };
}

/**
 * 2.22.0: the measured shift of the AHD view's expected colour that the removed low-signal correction used to cancel, in 8-bit
 * codes (mean over a centred 32 × 32 block, f/8; see docs/DISPLAY_VIEW.md, "AHD at low signal"), reported in `view.demosaic`.
 */
const AHD_LOW_SIGNAL_BIAS_CODES = { phone1p4umIso6400Red: -4, fullFrame6umIso6400MaxAbs: 0.3, appRequest6umIso400MaxAbs: 0.01 } as const;

type ViewInternals = { value?: DisplayViewRenderResult; signal?: DisplayViewExpectedSignal;
  /** #478: the render's setup and the expected signal's input, for the GPU display view's tests. */
  setup?: DisplayViewSetup; signalInput?: DisplayViewExpectedSignalInput };
/** What one render of a prepared view needs from its call: its start times, cancellation and yielding. */
export interface ViewRun { started: number; viewStarted: number; checkAbort: () => void; yieldControl: () => Promise<void>; signal?: AbortSignal | undefined }
type RenderPreparedView = (view: ParsedDisplayView, run: ViewRun, viewInternals?: ViewInternals, gpu?: DisplayViewGpuSession | null) => Promise<DisplayViewResult>;
/** A prepared request: its render. */
export interface PreparedViewParts {
  render: RenderPreparedView;
  /** #660: what `estimateDisplayViewRender` (display-view-estimate.ts) reads: a view's setup, the detail passes and the resolved request. */
  setupOf(v: ParsedDisplayView, run: ViewRun): { setup: DisplayViewSetup; signal: DisplayViewExpectedSignal; regrouped: boolean };
  detail: { lens?: { hook(channel: number, viewWidth: number, viewHeight: number): DisplayViewCorrection; channels: readonly number[] }; sharpening?: { radiusPixels: number } } | undefined;
  context: DisplayViewRunContext;
  /** #481: what a GPU renderer is asked to support. */
  gpuRequest: DisplayViewGpuRequest;
  /** #752, #821: a view's in-focus mask (of its region, else the whole view), as `render` returns it with `view.focusMask`. */
  focusMask(v: ParsedDisplayView): DisplayViewFocusMask;
}

/** Renders the display view of a resolved request (the last step of `runCapture` for "display-view"). */
async function renderDisplayViewResult(context: DisplayViewRunContext, viewInternals?: ViewInternals): Promise<DisplayViewResult> {
  const viewStarted = clockMs();
  return await (await prepareView(context)).render(context.parsedView!, { started: context.started, viewStarted, checkAbort: context.checkAbort, yieldControl: context.yieldControl }, viewInternals);
}

/**
 * Internal (#387): the part of a display view that depends only on the request, done once (the portable illuminant, chart and
 * white balance, the channel responses, query offsets, diffraction kernels, readout moments, demosaic tables and colour
 * matrix). The returned function renders one view from it; it keeps no state between renders (each has its own expected-
 * signal caches, lookup count and assumptions), so its results are those of separate calls.
 */
async function prepareView(context: DisplayViewRunContext, requested = context.kernels): Promise<PreparedViewParts> {
  const { ahd, antiAliasing, aspect, axisChannelResponse, boxSamples, buildProvider, callerScene, chart, materialLayers, chartReport, chartSize, diffraction, diffractionPsf, fNumber, focalLengthMm, focusDistanceM, height, highlightMode, exposureGain, illuminanceLux, illuminant, illuminantOption, imagingArea, intentOf, metresPerFrameUnit, noiseSeed, outputOptions, pitch, preset, provider, regimeByChannel, resolvedIso, isoReport, standardExposureDeviationStops, standardExposureIlluminanceLux, greyCardDeviationStops, metering, sceneOption, scenePreset, shutterSeconds, subjectDistanceM, toneCurve, whiteBalanceOption, whiteBalanceState, width, margin, mode, nativeHeight, nativeWidth, sourceSha256, lensGpu } = context;
  const kelvinInput = context.kelvinWhiteBalanceInput;
  // The engine's illuminant formulas (Planckian, CIE A, daylight locus) evaluated with the portable power and e^x − 1, so
  // the view's radiances, irradiance scale and scene-illuminant white balance have the same bits in every JavaScript
  // engine; they differ from the capture's own by at most a few ulps (docs/DISPLAY_VIEW.md, "Same bytes in every engine").
  // #550: mixed lighting resolved with the same portable formulas; its strongest source at the frame center stands in for the illuminant.
  const viewMixed = context.mixedIllumination?.(resolvePortableCaptureIlluminant), viewStrongest = viewMixed?.sources[viewMixed.center.strongestSource];
  const viewIlluminant = viewStrongest ? viewStrongest.illuminant : resolvePortableCaptureIlluminant(illuminantOption);
  const viewIrradianceScale = viewStrongest ? viewStrongest.irradianceScale : calculateIlluminantIrradianceScale(viewIlluminant.shape, illuminanceLux);
  const stillViewProvider = buildProvider(viewIlluminant, viewIrradianceScale, viewMixed);
  // #551: a moving subject is read at each temporal midpoint as radiance (no material tables).
  const viewProvider = context.movingScene ? context.movingScene(stillViewProvider, viewIrradianceScale, (nm) => viewIlluminant.shape.evaluate(nm), viewMixed) : stillViewProvider;
  const { electronsPerRadiance, wavelengths, relativePerElectron } = axisChannelResponse("simulateDisplayView");
  const viewWhiteBalanceState = whiteBalanceOption === "scene-illuminant" ? sceneIlluminantWhiteBalance(viewIlluminant, axisChannelResponse("simulateDisplayView", true).electronsPerRadiance) : kelvinInput ? resolvePortableColorTemperatureWhiteBalance(kelvinInput) : whiteBalanceState;
  // The chart's materials likewise (a step wedge's geometric levels use the portable power); same geometry and order.
  const viewChart = chart ? resolvePortableChartScene({ scene: sceneOption as ChartScene, aspect: chartSize ? chartSize.heightM / chartSize.widthM : aspect }) : undefined;
  if (chart && viewChart!.materials.length !== chart.materials.length) fail("simulateDisplayView: the chart's materials could not be resolved portably.");
  const perNode = CHANNELS.map((c) => Float64Array.from(wavelengths, (nm) => electronsPerRadiance[c].get(nm) ?? 0)) as [Float64Array, Float64Array, Float64Array];
  // The tabulated expected signal's input (#394: shared with the capture's tabulated RAW path).
  const sceneMaterials = viewChart ? viewChart.materials : callerScene?.kind === "material-function" ? callerScene.materials : undefined;
  // Defocus (#492): the geometric disc on the site lattice, combined with the diffraction kernels in the tables (expected-signal-setup.ts).
  // #553: with bokeh options (blades, spherical aberration) the capture built the shaped kernel; it replaces the disc.
  const defocusDisc = context.defocus, defocusKernel = defocusDisc && defocusDisc.diameterSites > 0 ? defocusDisc.siteKernel ?? createDefocusDiscSiteKernel(defocusDisc.diameterSites) : null;
  const shaped = defocusDisc?.siteKernel !== undefined;
  // The combined radius is at most 32 + 512 sites (the diffraction and disc caps), as in the capture. #564: above 64 sites the kernel is
  // convolved by runs after the in-focus signal (expected-signal.ts), the same sums regrouped.
  const diffractionRadius = diffraction ? diffraction.kernelRadiusSamples : 0, combinedRadius = defocusKernel ? diffractionRadius + defocusKernel.radius : diffractionRadius;
  const setupInput: Parameters<typeof buildExpectedSignalInput>[0] = { nativeWidth, nativeHeight, width, wavelengths, perNode, apertureNodes: apertureNodeOffsets(boxSamples), boxSamples,
    antiAliasing, pitch, defocus: defocusKernel, ...(context.lensPsf ? { lensKernels: context.lensPsf.axisKernels(wavelengths) } : {}), diffraction: diffraction ? { radius: diffraction.kernelRadiusSamples, psf: diffractionPsf!.configuration.psf, profileWavelengths: diffraction.profile.axes.wavelengthNm } : undefined,
    materials: sceneMaterials && provider.chartMaterialAt && !context.movingScene ? { materialAt: provider.chartMaterialAt,
      list: [...sceneMaterials.map((m, index) => (m.kind === "neutral" ? { neutral: m.reflectance } : { radiance: (nm: number): number => viewProvider.materialRadiance!(index, nm) })),
        ...(chartSize ? [{ neutral: chartSize.surroundReflectance }] : [])],
      whiteRadiance: (nm: number): number => viewIrradianceScale * viewIlluminant.shape.evaluate(nm) / Math.PI } : undefined,
    radianceAt: viewProvider.radianceAt, imageSignalScene: viewProvider.imageSignalScene,
    imagingArea, focalLengthMm, focusDistanceM, subjectDistanceM, metresPerFrameUnit, caller: "simulateDisplayView" };
  // #643: a chart site whose kernel taps read several materials sums its taps in order (each integrated from its material's spectrum
  // per node), instead of forming per-material sums first; the same sum regrouped. #670 win 1 (2.28.0, 2026-11-21):
  // on every CPU render (fast and full quality), no longer a fast method.
  const built = buildExpectedSignalInput(setupInput), offsets = built.offsets;
  // #652: a layered scene's expected signal (the layered sum, a new one per render) and the reach of its largest surface kernel.
  const layeredView = context.layered?.multi ? context.layered.view(context, { wavelengths, perNode, offsets, channelAt: built.signalInput.channelAt,
    diffraction: diffraction ? built.signalInput.kernels : undefined, white: Float64Array.from(wavelengths, (nm) => viewIrradianceScale * viewIlluminant.shape.evaluate(nm) / Math.PI) }) : undefined;
  const perTapSum = built.signalInput.kernels !== undefined && built.signalInput.scene.kind === "materials" && !context.lensPsf && !layeredView;
  // #898, #903: the per-tap sums, a radiance scene's sites through the combined kernels and a disc convolved by runs (below) have
  // kernels; a view with none of them has none ("require" is refused here). A render on the GPU, or one that takes none of them, reports none.
  const radianceSites = built.signalInput.kernels !== undefined && built.signalInput.scene.kind === "radiance" && !context.lensPsf && !layeredView;
  // #612 (2.25.0 a fast method; #670 win 1, 2.28.0: on every CPU render, fast and full quality, 2026-11-21): on the CPU, a
  // geometric disc much wider than the diffraction kernel is applied after each channel's in-focus signal, by runs (#564's path above
  // 64 sites), instead of as each node's diffraction kernel convolved with it. Defocus of a plane is space-invariant and the same at
  // every node, so this is the same sum regrouped; only the rounding differs. The regrouped path computes the in-focus signal of
  // all three channels at every site (3·(2R_f + 1)² taps) and the disc by runs (about 2·(2R_d + 1) scalar additions); the direct
  // one reads (2R_c + 1)² combined taps, each per spectral node. It is chosen where (2R_c + 1)² > 4·(2R_f + 1)². The GPU keeps the
  // combined kernels (`signalInput`). #642: the regrouped path computes the in-focus signal in fixed
  // tiles around the render's sites (`regroupedDefocusCheaper`), which costs more than the combined taps for a small region, so
  // each render takes it only where its own cost is lower (a whole view or a large region; see setupOf).
  // #651: through the lens too (display-view-lens-regroup.ts); under a rolling shutter by row blocks (taken with fast: false too) for every
  // render whatever its size, so a request takes one method and a region equals the whole view (the cost rule acts under a global shutter only).
  const lensFactory = context.lens, lensRolling = lensFactory?.rolling;
  const regroupEligible = defocusKernel !== null && !shaped && !built.signalInput.largeKernel && !context.lensPsf &&
    (lensRolling === undefined || lensFactory!.bandRows !== undefined) &&
    (2 * combinedRadius + 1) ** 2 > 4 * (2 * diffractionRadius + 1) ** 2;
  // #903: a disc convolved by runs (#564's large kernel, the regrouped defocus) has a kernel too.
  const runsPath = built.signalInput.largeKernel !== undefined || regroupEligible, sitesPath = (perTapSum || radianceSites) && !built.signalInput.largeKernel;
  const { kit: kernelKit, kernels: viewKernels } = sitesPath || runsPath ? await loadKernels(requested.requested) : { kernels: resolveKernels(requested.requested) };
  const signalInput: typeof built.signalInput = perTapSum || radianceSites || built.signalInput.largeKernel ? { ...built.signalInput, perTapSum, kernelKit } : built.signalInput;
  const kernels = signalInput.kernels, largeDefocus = signalInput.largeKernel;
  const regroupedSignalInput = regroupEligible ? { ...buildExpectedSignalInput({ ...setupInput, largeDefocus: siteKernelRuns(defocusKernel!.weights, defocusKernel!.radius) }).signalInput, inFocusPerTap: true, kernelKit } : undefined;
  // Readout moments per channel: normalized value k·e with variance k²·(e + σ_read²) plus the ADC quantization (1/12 code², times d² before a digital gain d).
  // #556: a development exposure push G multiplies the normalized value before the per-site clip at white: k → G·k and the constant variance → G²·(…).
  // Without a push G = 1, and x·1 = x exactly in IEEE 754 arithmetic, so the moments are bit-identical to those without the push.
  const readout = CHANNELS.map((channel): DisplayViewChannelReadout => {
    const { readoutProfile, regimeId } = regimeByChannel[channel];
    const resolved = resolveSensorReadoutRegime({ profile: readoutProfile as Parameters<typeof resolveSensorReadoutRegime>[0]["profile"], regimeId });
    const k = relativePerElectron[channel], digitalGain = resolved.regime.adc.digitalGain ?? 1, gain = resolved.regime.systemConversionGainElectronsPerCode.value;
    const codeSpan = digitalGain / (gain * k), read = resolved.combinedReadNoiseRmsElectrons;
    const quantizationCodes = digitalGain * digitalGain / 12 + (digitalGain === 1 ? 0 : 1 / 12);
    return { perElectron: exposureGain * k, darkElectrons: DARK_CURRENT_ELECTRONS_PER_SECOND * shutterSeconds,
      constantVariance: exposureGain * exposureGain * (k * k * read * read + quantizationCodes / (codeSpan * codeSpan)) };
  }) as [DisplayViewChannelReadout, DisplayViewChannelReadout, DisplayViewChannelReadout];
  const phases = bilinearPhaseProfiles(), demosaicTable: { dx: number; dy: number; weight: number }[][][] = [];
  for (const phase of phases) demosaicTable[phase.phaseY * 2 + phase.phaseX] = CHANNELS.map((c) => phase.profile.kernels.find((k) => k.outputChannelId === c)!.contributions
    .map((t) => ({ dx: t.offsetX, dy: t.offsetY, weight: t.weight })));
  const viewIntent = intentOf(viewWhiteBalanceState), viewGains = viewIntent ? [viewIntent.channelGains.red, viewIntent.channelGains.green, viewIntent.channelGains.blue] : null;
  const colour = prepareSensorColorDevelopment(CAMERA_TO_XYZ as unknown as Parameters<typeof prepareSensorColorDevelopment>[0], viewGains, highlightMode === "reconstruct-neighbors" ? "clip" : highlightMode);
  const toSrgb = resolveCaptureColorModel().xyzToCameraRgb, m = colour.cameraToXyz;
  const matrix = [0, 1, 2].map((r) => [0, 1, 2].map((c) => toSrgb[r]![0]! * m[0]![c]! + toSrgb[r]![1]! * m[1]![c]! + toSrgb[r]![2]! * m[2]![c]!));
  // Reach of a footprint's pixels into the scene, in sites: the demosaic (1), the largest query offset and the kernel radius.
  const reachSites = (ahd ? 3 : 1) + Math.ceil(Math.max(0, ...offsets.map((o) => Math.max(Math.abs(o.x), Math.abs(o.y))))) + (kernels ? kernels.radius : 0) + (largeDefocus ? largeDefocus.radius : 0) +
    (layeredView ? layeredView.reach : 0);
  const gains = colour.appliedGains as [number, number, number], clipLevel = Math.min(...colour.appliedGains), viewToneCurve = toneCurve;
  // #593, #601: the coupled rendering steps (luminance curves, reconstruct, desaturation), with the fast rules when the request is fast.
  const coupledRendering = toneCurve === "extended-reinhard-luminance" || toneCurve === "naka-rushton-luminance" || highlightMode === "reconstruct" || highlightMode === "reconstruct-neighbors" || context.gamutHandling === "desaturate-to-luminance";
  const rendering: DisplayViewRenderingChoice | undefined = coupledRendering ? { toneCurve, ...(outputOptions.toneCurveParameters === undefined ? {} : { toneCurveParameters: outputOptions.toneCurveParameters as SdrToneCurveParameters }),
    highlightMode, gamutHandling: context.gamutHandling, fast: context.viewFast.rendering } : undefined;
  // The coupled steps' module is loaded only for a view that asks for them (the Quality kit, #594; the default path never imports it).
  const coupled: DisplayViewCoupledRendering | undefined = rendering ? (await qualityKit.load())[QK_CREATE_DISPLAY_VIEW_COUPLED_RENDERING](rendering, colour.appliedGains, Math.min(...colour.appliedGains), matrix)! : undefined;
  // #628: lens corrections and sharpening (their module loaded only for a view that asks for them; the CPU renders them).
  const detailOption = context.viewDetail, detailKit = detailOption ? await optInKit.load() : undefined, lensDetail = detailOption?.lens;
  const detail = detailOption ? { view: { render: renderDisplayView, draw: drawDisplayPixel, overlaps, noiseGain: unsharpNoiseGain }, ...(lensDetail ? { lens: { hook: (channel: number, vw: number, vh: number): DisplayViewCorrection => lensDetail.create(lensDetail.correction, lensDetail.cornerStops, channel, vw, vh, !detailOption.fast),
    channels: lensDetail.correction.scales.every((a) => a === lensDetail.correction.scales[1]) ? [1] : [1, 0, 2] } } : {}),
    ...(detailOption.sharpening ? { sharpening: detailOption.sharpening } : {}) } : undefined;
  // #457: AHD's homogeneity metric (the profile's camera → XYZ matrix times the white-balance gains) for its choice on the noise-free mosaic.
  const ahdChoice = ahd ? { labMatrix: CAMERA_TO_XYZ.map((row) => row.map((value, c) => value * (viewGains ? viewGains[c]! : 1))) } : undefined;
  // 2.20.0: a quarter of the samples per axis where the pilot finds no detail is the view's fast sampling; exact samples every pixel fully.
  const uniformSamplesOf = (k: number): number => context.viewFast.uniformSampling ? Math.max(1, Math.round(k / 4)) : k;
  const ahdCandidates = ahd ? [0, 1, 2, 3].map((p) => ahdCandidateKernels(p % 2, Math.floor(p / 2))) : undefined;
  // #491: a fixed-size chart's placement for the GPU material lookup (the provider's chart-local units cu = u·m/h and the surround beyond the chart).
  const placement = chartSize ? { chartUnitsPerFrameUnit: metresPerFrameUnit / (chartSize.widthM / 2), aspect: chartSize.heightM / chartSize.widthM } : null;
  /** The renderer's setup of one view, and its expected signal. */
  const setupOf = (v: ParsedDisplayView, { checkAbort, yieldControl }: ViewRun): { setup: DisplayViewSetup; signal: DisplayViewExpectedSignal; regrouped: boolean } => {
    const viewRegion = v.region ?? { x: 0, y: 0, width: v.width, height: v.height };
    // #642: the regrouped defocus where this render's sites cost less that way (the region's native footprint and reach, its samples).
    // The sites read: the region's native footprint widened by the reach, and at most 25 (AHD) or 9 (bilinear) per sampled real pixel (measured).
    const costArgs = [viewRegion.width * width / v.width + 2 * reachSites, viewRegion.height * height / v.height + 2 * reachSites,
      viewRegion.width * viewRegion.height * v.samplesPerAxis ** 2 * (ahd ? 25 : 9), combinedRadius, diffractionRadius, wavelengths.length] as const;
    const regrouped = regroupedSignalInput !== undefined && (lensFactory ? lensFactory.regroupedCheaper(...costArgs) : regroupedDefocusCheaper(...costArgs));
    const cpuSignalInput = regrouped ? regroupedSignalInput : signalInput;
    // The native columns the region's windows span, beyond one window's width: a filled band need not be wider (a speed hint).
    // #563: through the lens (projection, distortion, vignetting, rotation) when the request has them.
    const signal = layeredView ? layeredView.signal(costArgs, viewRegion, v) : (context.lens ?? createDisplayViewExpectedSignal)(cpuSignalInput, Math.ceil((viewRegion.width + 2) * nativeWidth / v.width));
    return { signal, regrouped, setup: { frameWidth: width, frameHeight: height, margin, nativeWidth, nativeHeight, viewWidth: v.width, viewHeight: v.height,
      region: viewRegion, samplesPerAxis: v.samplesPerAxis, uniformSamplesPerAxis: uniformSamplesOf(v.samplesPerAxis), reachSites, bitDepth: v.bitDepth, seed: noiseSeed, signal, readout, demosaic: demosaicTable,
      ...(ahdCandidates && ahdChoice ? { candidates: ahdCandidates, ahdChoice } : {}),
      gains, clipLevel, matrix, toneCurve: viewToneCurve, ...(rendering ? { rendering, coupled: coupled! } : {}), yieldControl, checkAbort, gpu: { signalInput, chart: viewChart ?? null, layers: materialLayers ?? null, placement, ...(defocusKernel && !largeDefocus ? { defocusRadius: defocusKernel.radius } : {}), reference: cpuSignalInput, ...(lensGpu ? { lens: lensGpu } : {}), ...layeredView?.gpu } } };
  };
  // #492: out of focus the view reads the defocus disc (its kernel in signalInput.kernels); the GPU Quality site pass gathers it (step 2c).
  // #661: a catalogue-lens view with a radial distortion describes its lens signal for the renderer (DisplayViewGpuRequest.lensView).
  const lensSetup = lensGpu?.lens.psf ? lensGpu.lens : undefined;
  const gpuRequest: DisplayViewGpuRequest = { ahd, lens: !!context.lens, ...(lensSetup ? { lensView: { catalogueZones: (lensSetup.psf?.zoneSites ?? 0) > 1,
    still: lensSetup.times.length === 1 && !lensSetup.timesAt && !lensGpu!.geometry.handShake && !context.movingScene, rectilinear: !lensSetup.zeroBeyondHorizon, flare: !!lensSetup.veil } } : {}), ...(layeredView ? { layered: true, ...layeredView.request } : {}), ...(viewMixed ? { mixedIllumination: true } : {}), defocus: defocusKernel !== null, ...(largeDefocus ? { largeDefocus: true } : {}), diffraction: diffraction !== undefined, antiAliasing: antiAliasing !== undefined, boxSamples, toneCurve: viewToneCurve, ...(highlightMode === "reconstruct" || highlightMode === "reconstruct-neighbors" || context.gamutHandling === "desaturate-to-luminance" ? { coupled: true } : {}),
    scene: chart ? "chart" : materialLayers ? "material-layers" : callerScene!.kind, ...(detail ? { detail: true } : {}) };
  // #752, #821: the in-focus mask of a view's rendered rectangle (analytic, the same on every route): a layered scene's per pixel, else one value.
  const focusMaskOf = (v: ParsedDisplayView): DisplayViewFocusMask => {
    const viewRegion = v.region ?? { x: 0, y: 0, width: v.width, height: v.height }, circleOfConfusionMm = v.focusMask || Math.hypot(width, height) * pitch / 1000 / 1500;
    return context.layered ? context.layered.focusMask(context, { width: v.width, height: v.height, region: viewRegion }, circleOfConfusionMm) :
      { width: viewRegion.width, height: viewRegion.height, circleOfConfusionMm, label: FOCUS_MASK_LABEL, score: new Float32Array(viewRegion.width * viewRegion.height).fill(focusMaskScore(
        calculateDefocusCircle({ focalLengthMm, aperture: fNumber, focusDistanceM, subjectDistanceM }).value.diameterMm, circleOfConfusionMm)) };
  };
  const render: RenderPreparedView = async (v, run, viewInternals, gpu) => {
    const { started, viewStarted } = run;
    const assumptions: SimulateCaptureAssumption[] = [...context.assumptions];
    const assume = (id: string, kind: SimulateCaptureAssumption["kind"], value: unknown, explanation: string): void => { assumptions.push({ id, kind, value, explanation }); };
    const { setup, signal, regrouped } = setupOf(v, run), viewRegion = setup.region;
    // #481: the GPU session renders on the device when it can, else through the CPU reference, and labels which ran.
    const cpu = (): Promise<DisplayViewRenderResult> => detail ? detailKit![OK_RENDER_DISPLAY_VIEW_DETAIL](setup, detail) : renderDisplayView(setup);
    const { rendered, execution }: { rendered: DisplayViewRenderResult; execution: DisplayViewExecution } = gpu ? await gpu.render(setup, run.signal, cpu)
      : { rendered: await cpu(), execution: cpuDisplayViewExecution("off", null, null, null) };
    if (viewInternals) { viewInternals.value = rendered; viewInternals.signal = signal; viewInternals.setup = setup; viewInternals.signalInput = signalInput; }
    const viewMs = clockMs() - viewStarted, scaleX = width / v.width, scaleY = height / v.height;
    assume("view.definition", "model", { resampling: "area-average-linear-light", width: v.width, height: v.height, frameWidth: width, frameHeight: height, scaleX, scaleY },
      "The image the full-resolution capture of this request would give after resizing to " + v.width + " × " + v.height + ": each display pixel is the area-weighted mean, in linear light (sRGB samples decoded with the sRGB EOTF), " +
      "of the real output pixels its rectangle covers (" + scaleX + " × " + scaleY + " real pixels), then sRGB-encoded and rounded. The real capture's own samples are rounded to the view's bit depth before averaging.");
    const uniformSamplesPerAxis = uniformSamplesOf(v.samplesPerAxis);
    const focusMask = v.focusMask !== undefined && focusMaskOf(v);
    const siteSentence = "the expected electrons of the real sites its demosaic reads are exact at the real pitch (the scene sampled at those sites through the pixel aperture, " +
      "anti-aliasing filter and diffraction kernels, with the capture's own query arithmetic, so the colour mosaic and its aliasing are the real sensor's), and the per-site clip at white, the highlight clip, the tone curve " +
      "and the clip to [0, 1] act on the pixel's own noise distribution, approximated as normal.";
    // 2.8 (#393): where a footprint holds at most 25 real pixels (and at most K²), every real pixel of it is evaluated once with its exact weight.
    if (rendered.estimation === "exact-area-mean") {
      assume("view.estimation", "model", { method: "exact-area-mean-over-real-pixels", samplesPerAxis: v.samplesPerAxis, realPixelsPerDisplayPixel: scaleX * scaleY,
        evaluatedRealPixels: rendered.sampleCount },
        "Each display pixel's expected value is the exact area mean of the real pixels its rectangle covers: every real pixel it touches is evaluated once and weighted by its overlap with the rectangle " +
        "(w_j / A, summing to 1), so there is no sampling error. This applies because each rectangle holds " + scaleX * scaleY + " real pixels (" + scaleX + " × " + scaleY + "), at most " + EXACT_AREA_MEAN_MAX_PIXELS + " and at most K² = " + v.samplesPerAxis * v.samplesPerAxis + "; coarser views use a stratified estimate, which costs less there. " +
        "For each real pixel " + siteSentence);
    } else {
      assume("view.estimation", "model", { method: "stratified-monte-carlo-over-real-pixels", samplesPerAxis: v.samplesPerAxis, uniformSamplesPerAxis,
        detailPixels: rendered.detailPixelCount, uniformPixels: rendered.uniformPixelCount },
        "Each display pixel's expected value is the mean over K × K strata of its rectangle, one seeded uniformly jittered real pixel in each, so it is unbiased; the error is zero where the rectangle is uniform " +
        "and falls as K^-3/2 at an edge. K = " + v.samplesPerAxis + " where a fixed pilot grid over the rectangle (widened by the demosaic, filter and kernel reach) or a neighbouring pixel's grid finds more than one scene value, " +
        "K = " + uniformSamplesPerAxis + " elsewhere. For each sampled pixel " + siteSentence);
    }
    assume("view.noise", "model", { method: "variance-of-the-area-mean", distribution: "normal" },
      "Noise of the mean of the real pixels: the covariance of the weighted sum of independent site noises (shot, dark, read and ADC), with the demosaic correlation (B_c = Σ β², in closed form from the rectangle) and the " +
      "expected slopes of the clips and the tone curve (Stein's lemma); the variance the linearization misses and the real pixels' output rounding are added per pixel. One correlated normal draw per display pixel, seeded " +
      "by sensor.noiseSeed: the same statistics as the resized capture, not the same realization.");
    assume("view.demosaic", "model", ahd ? { capture: "ahd", view: "ahd-candidates-with-noise-free-choice", lowSignalNoiseChoice: "not-modelled", scientificStatus: "approximation",
      measuredBias8BitCodes: AHD_LOW_SIGNAL_BIAS_CODES } : { capture: "bilinear", view: "bilinear" },
      ahd ? "AHD is non-linear only in its choice between two linear candidates (green along the rows or the columns, red and blue from colour differences). The view propagates both candidates' exact linear statistics " +
        "and averages them, or takes the candidate AHD chooses on the noise-free mosaic where the scene decides the choice. An approximation: at a few electrons per site the capture's choice also reacts to the noise " +
        "and shifts its colour, which the view does not model (measured: up to about 4 8-bit codes of red on average at ISO 6400 and 1.4 µm; docs/DISPLAY_VIEW.md, \"AHD at low signal\")." :
        "The bilinear demosaic's linear kernels, exactly.");
    if (defocusKernel) {
      assume("view.defocus", "model", { kernel: shaped ? (diffraction ? "diffraction-convolved-with-shaped-kernel" : "shaped-kernel") : diffraction ? "diffraction-convolved-with-disc" : "disc", defocusKernelRadiusSites: defocusKernel.radius,
        diffractionKernelRadiusSites: diffraction ? diffractionRadius : null, kernelRadiusSites: combinedRadius, scientificStatus: "approximation", ...(largeDefocus ? { convolution: "runs" } : {}),
        ...(regrouped && execution.backend !== "webgpu-f32" ? { convolution: "runs" } : {}),
        ...(regrouped && lensFactory?.bandRows !== undefined ? { rollingBands: { rows: lensFactory.bandRows, shiftSites: lensFactory.bandRows > 1 ? lensRolling!.bands.shiftSites : 0 } } : {}) },
        // #564: the lens.defocus assumption explains the run convolution above 64 sites (convolution: "runs").
        "The expected electrons of each real site read the scene on the site lattice through the defocus " + (shaped ? "kernel shaped by the lens (#553; see the lens.defocus assumption; " : "disc (") +
        defocusKernel.diameterSites + " sites across, a " + defocusKernel.width + " × " +
        defocusKernel.width + " window), as the capture's convolution does; the estimators then run unchanged on the blurred signal. " + (diffraction ?
          "With lens.diffraction each spectral node's kernel is its diffraction kernel convolved with the disc (" + (2 * combinedRadius + 1) + " × " + (2 * combinedRadius + 1) + " taps): " +
          "an approximation, because the PSF of a defocused wave is not the in-focus Airy pattern convolved with a geometric disc." :
          "The disc is the same at every spectral node (geometric optics).") + (regrouped && execution.backend !== "webgpu-f32" ? " The disc is applied after each channel's in-focus signal (under a rolling shutter each row's, at its own instants), by runs (#612, #651): the same sum regrouped." : "") +
        (regrouped && lensFactory?.bandRows !== undefined && lensFactory.bandRows > 1 ? " Fast method (#651): rows in bands of " + lensFactory.bandRows + " read their middle row's instants; fast: false reads each row's own." : ""));
    }
    // #643: the per-tap sum of chart sites read through kernels (the CPU reference; the regrouped defocus and #564's runs have their own).
    if (perTapSum && !regrouped && !largeDefocus && execution.backend !== "webgpu-f32") assume("view.signal", "model", { sum: "per-tap" },
      "A site whose kernel taps read several materials adds its taps in order (#643), the same sum regrouped.");
    if (detail) for (const a of displayViewDetailAssumptions(detailOption!, detail.lens?.channels.length ?? 0)) assume(a.id, "model", a.value, a.explanation);
    if (viewMixed) assume("view.illumination", "model", { method: "radiance-at-every-query-point" },
      "Mixed lighting (#550): the radiance at every query point, as in the capture (no material tables; exact). Not on the GPU.");
    if (execution.backend === "webgpu-f32") {
      assume("view.execution", "model", { backend: execution.backend, arithmetic: execution.arithmetic, errorBound: execution.errorBound, adapter: execution.adapter, ...(lensSetup?.offsetExpansion ? { offsetMapping: "lens-mapping-per-offset" } : {}) },
        "Estimated on the GPU: this view was rendered by the WebGPU float32 display-view renderer, a labelled approximation of the float64 CPU reference within the a-priori " +
        "error bound reported in diagnostics.fast.execution.errorBound; it is not bit-identical to the reference. The device passed the engine's run-time conformance check first.");
    }
    if (rendering) assume("view.rendering", "model", { toneCurve, highlightMode, gamutHandling: rendering.gamutHandling, method: "coupled-moments",
      luminanceTone: rendering.toneCurve === "extended-reinhard-luminance" || rendering.toneCurve === "naka-rushton-luminance" ? (rendering.fast ? "gauss-hermite-8-in-luminance-else-gauss-legendre-4x16" : "gauss-legendre-4x16-in-luminance") : null,
      chainPointsPerAxis: rendering.fast ? "3-or-6" : coupled!.chainPoints, fast: rendering.fast, scientificStatus: rendering.fast ? "approximation" : "exact-in-the-limit" },
      "The rendering steps that couple a pixel's components act on its normal camera-channel distribution: a luminance tone curve by conditioning each developed component on the luminance " +
      "(closed-form clipped-normal moments for each luminance, integrated over it" + (rendering.fast ? " with an 8-point Gauss–Hermite rule where the luminance stays positive" : " with a composite 4 × 16-point Gauss–Legendre rule") + "); " +
      "highlightMode \"reconstruct\" and the desaturation, where a pixel reaches them, by integrating the whole development chain over its camera channels with a " +
      (rendering.fast ? "3- or 6" : coupled!.chainPoints) + "-point-per-axis Gauss–Hermite rule (docs/DISPLAY_VIEW.md, \"Coupled rendering\"). " +
      (rendering.fast ? "The fast rules (the request resolves to fast) are a bounded approximation of the full ones." : "The full rules converge to the exact moments of the view's normal model."));
    assume("view.source", "model", { rendering: "srgb", format: v.format, ignoredCaptureOutput: ["format", "colorEncoding", "bitDepth", "gamutMapping", "jpegQuantizationStep", "dng", "metadata", "maximumPixels"].filter((k) => outputOptions[k] !== undefined) },
      "The view shows the capture's sRGB rendering (its tone curve, white balance and highlight mode); the capture's file-format options do not apply to it.");
    return Object.freeze({ kind: "display-view" as const, label: "Display view: the full-resolution capture resized to " + v.width + " × " + v.height + " (estimated); not a capture.",
      facadeVersion: SIMULATE_CAPTURE_FACADE_VERSION, engineApiVersion: ENGINE_API_VERSION,
      image: { width: viewRegion.width, height: viewRegion.height, format: v.format, samples: rendered.samples },
      view: { width: v.width, height: v.height, frameWidth: width, frameHeight: height, scaleX, scaleY, samplesPerAxis: v.samplesPerAxis, ...(v.region ? { region: { ...v.region } } : {}),
        ...(focusMask ? { focusMask } : {}) },
      exposure: { mode, settings: { fNumber, shutterSeconds, iso: resolvedIso }, ev100: Math.log2(fNumber ** 2 / shutterSeconds), ...isoReport, standardExposureDeviationStops, standardExposureIlluminanceLux, greyCardDeviationStops, metering },
      sensor: context.sensor,
      scene: { sceneId: chart ? "chart:" + chart.preset : callerScene!.sceneId, preset: scenePreset, parameters: (chart ?? callerScene as { parameters?: Readonly<Record<string, unknown>> }).parameters ?? {},
        illuminant: { id: illuminant.id, description: illuminant.description, illuminanceLux }, distanceM: subjectDistanceM,
        framedWidthM: context.framedWidthM, framedHeightM: context.framedWidthM * aspect, ...(chartReport ? { chart: chartReport } : {}), ...context.layered?.scene, sourceSha256 },
      diagnostics: { sampleCount: rendered.sampleCount, siteEvaluations: rendered.siteCount, sceneLookups: signal.lookups,
        kernels: execution.backend === "webgpu-f32" && rendered.kernels ? rendered.kernels : viewKernels.reason === null && (execution.backend === "webgpu-f32" || !(regrouped || largeDefocus || sitesPath)) ? { ...viewKernels, backend: "js" as const, reason: "no-kernel" as const } : viewKernels, detailPixelCount: rendered.detailPixelCount,
        uniformPixelCount: rendered.uniformPixelCount, ahdCorrectedPixelCount: 0, timingsMs: { view: viewMs, total: Date.now() - started },
        fast: Object.freeze({ ...context.fastReport, assurance: execution.backend === "webgpu-f32" ? "approximation-with-a-priori-bound" as const : context.fastReport.assurance, execution }),
        highlight: Object.freeze({ saturatedPixelCount: rendered.saturatedPixelCount, statistic: "expected-value" as const }) },
      provenance: { scientificStatus: "approximation" as const, cameraPresetId: preset.presetId, cameraPresetVersion: preset.presetVersion, evidence: [...FACADE_EVIDENCE, ...preset.evidence],
        composedContracts: ["calculateEnvironmentSensorPhotoSignal", "resolveSensorReadoutRegime", "calculateSiteEffectiveSaturationCode", ...(diffraction ? ["createDiffractionLimitedPsfProfile", "resolveLensPsfConvolutionKernels"] : []),
          ...(antiAliasing ? ["resolveAntiAliasingSpatialKernel"] : []), "prepareSensorColorDevelopment", "display view estimator"],
        limitations: ["Estimated display view of the full-resolution capture: its expected value is a stratified Monte Carlo estimate and its noise is drawn from the variance of the area mean, so it has the resized capture's statistics, not its exact pixels; not a capture and not a measurement."] },
      assumptions: Object.freeze(assumptions.map((a) => Object.freeze(a))) });
  };
  return { render, gpuRequest, setupOf, detail, context, focusMask: focusMaskOf };
}


/** #628: the view's `view.lensCorrections` and `view.sharpening` assumptions . */
function displayViewDetailAssumptions(detail: { fast: boolean; sharpening?: object; lens?: { selection: object } }, passes: number):
  { id: string; value: Record<string, unknown>; explanation: string }[] {
  const see = " An approximation (docs/DISPLAY_VIEW.md).", out = [];
  if (detail.lens) out.push({ id: "view.lensCorrections", value: { ...detail.lens.selection, method: detail.fast ? "developed-footprint" : "bilinear-sources", passes },
    explanation: "The capture's output.lensCorrections, read where its corrected pixels read the developed image, with the vignetting gain before the tone curve." + see });
  if (detail.sharpening) out.push({ id: "view.sharpening", value: { ...detail.sharpening, method: "real-pixel-mask" },
    explanation: "The capture's output.sharpening on the region's real pixels (a 1:1 render), area-averaged; the noise scaled by the mask's gain." + see });
  return out;
}
