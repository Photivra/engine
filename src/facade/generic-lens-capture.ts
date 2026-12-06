// SPDX-License-Identifier: Apache-2.0

/**
 * What `simulateCapture` needs for `lens.catalogue` (#549), loaded on demand: a capture without a catalogue lens (and a bundle
 * that never asks for one) does not load the catalogue's data or its PSF builder. It also holds the developed-image lens
 * corrections (`output.lensCorrections`, #570) and their DNG opcodes (`output.dng.lensCorrectionOpcodes`, #587), which need a catalogue lens.
 */

// #810: not generic-lens-catalogue.ts, which imports the record check (generic-lens-record-check.ts); the capture loads that on demand.
import { resolveCatalogueLens } from "../equipment/generic-lens-catalogue-record.js";
import { genericLensFocusErrorFor, type GenericLensFocusError, type ResolvedGenericLens } from "../equipment/generic-lens-record.js";

export { GENERIC_LENS_EVIDENCE, genericLensDistortionProfile, genericLensVignettingProfile } from "../equipment/generic-lens-record.js";
export { fisheyeChartImageMm, genericLensBreathingScale, genericLensVeilStep } from "../equipment/generic-lens-framing.js";
export { createGenericLensPsfProfile, genericLensBokehKernel, genericLensPsfKernelRadius, GENERIC_LENS_PSF_MAXIMUM_COMBINED_RADIUS_SITES, pupilGeometry } from "../optics/generic-lens-psf.js";
export { catalogueFastGridSubdivisions, CATALOGUE_FAST_VERIFICATION_TOLERANCE, catalogueFastAssumptions, createCatalogueLensSignal } from "./catalogue-lens-signal.js";
export { applyDevelopedLensCorrection, channelEffectiveDispersion, createDisplayViewLensCorrection, developedLensCorrectionSourceRect, prepareDevelopedLensCorrection } from "../output/developed-lens-corrections.js";
export { createDngLensCorrectionOpcodes } from "../capture/dng-lens-correction-opcodes.js";

type Area = { widthMm: number; heightMm: number };
/**
 * #809: the capture's catalogue id resolved through its record, without the record parser (the capture checks its own options). Until
 * `lens.catalogue.record` and #810's values are wired (group W), the capture takes ids only.
 */
export function resolveGenericLens(input: { lensId: string; activeImagingArea: Area; fNumber?: number; focusDistanceM?: number }): ResolvedGenericLens {
  return resolveCatalogueLens(input.lensId, input.activeImagingArea, input.fNumber, input.focusDistanceM);
}
/** #809: `simulateGenericLensFocusError` for the capture's catalogue id (its options are checked by the capture). */
export function simulateGenericLensFocusError(input: { lensId: string; activeImagingArea: Area; fNumber: number; focusDistanceM: number; seed: number; shotIndex?: number }): GenericLensFocusError {
  return genericLensFocusErrorFor(resolveCatalogueLens(input.lensId, input.activeImagingArea, input.fNumber, input.focusDistanceM), input.seed, input.shotIndex, undefined);
}
