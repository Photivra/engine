// SPDX-License-Identifier: Apache-2.0

/**
 * What `simulateCapture` needs for `lens.catalogue` (#549), loaded on demand: a capture without a catalogue lens (and a bundle
 * that never asks for one) does not load the catalogue's data or its PSF builder. It also holds the developed-image lens
 * corrections (`output.lensCorrections`, #570) and their DNG opcodes (`output.dng.lensCorrectionOpcodes`, #587), which need a catalogue lens.
 */

// #810: not generic-lens-catalogue.ts, whose resolveGenericLens imports the record check; the capture loads that with the opt-in kit.
import { genericLensEntry, resolveCatalogueLens, resolveGenericLensRecord } from "../equipment/generic-lens-catalogue-record.js";
import { callerLensRecord, callerLensValues, GENERIC_LENS_EVIDENCE, genericLensDistortionProfile, genericLensFocusErrorFor, genericLensVignettingProfile, resolveGenericLensRecordFor, type GenericLensRecord,
  type ResolvedGenericLens } from "../equipment/generic-lens-record.js";
import { fisheyeChartImageMm, genericLensBreathingScale, genericLensVeilStep } from "../equipment/generic-lens-framing.js";
import { createGenericLensPsfProfile, genericLensBokehKernel, genericLensPsfKernelRadius, GENERIC_LENS_PSF_MAXIMUM_COMBINED_RADIUS_SITES, pupilGeometry } from "../optics/generic-lens-psf.js";
import { catalogueFastGridSubdivisions, CATALOGUE_FAST_VERIFICATION_TOLERANCE, catalogueFastAssumptions, createCatalogueLensSignal, loadCatalogueExactGrid } from "./catalogue-lens-signal.js";
import { applyDevelopedLensCorrection, channelEffectiveDispersion, createDisplayViewLensCorrection, developedLensCorrectionSourceRect, prepareDevelopedLensCorrection } from "../output/developed-lens-corrections.js";
import { createDngLensCorrectionOpcodes } from "../capture/dng-lens-correction-opcodes.js";

type Area = { widthMm: number; heightMm: number };
/**
 * #809, #810: the capture's one lens path: a catalogue id resolved through its record without the record parser; or the caller's record,
 * already checked by the capture (`lens.catalogue.record`, through the opt-in kit's `parseGenericLensRecord`), with its evidence and
 * limitation; or (`given`) the id's record with the request's values, merged and checked by the kit's `mergeGenericLensValues`, with a
 * limitation that names them. One closure per capture; it resolves on a sensor at an f-number and focus distance (undefined: widest, infinity).
 */
type LensAt = (area: Area, fNumber?: unknown, focusDistanceM?: unknown) => ResolvedGenericLens;
export function genericLensResolver(id: unknown, checked: GenericLensRecord | undefined, given?: readonly string[]): LensAt {
  return checked ? (area, fNumber, focusDistanceM): ResolvedGenericLens => (given ? callerLensValues(resolveGenericLensRecordFor(checked, area, fNumber, focusDistanceM), given) :
    callerLensRecord(resolveGenericLensRecordFor(checked, area, fNumber, focusDistanceM))) :
    (area, fNumber, focusDistanceM): ResolvedGenericLens => resolveCatalogueLens(id, area, fNumber, focusDistanceM);
}

/**
 * The chunk's one export besides genericLensResolver: a tuple read by position (the `LK_*` constants of src/facade/on-demand-kits.ts),
 * as the CPU kits are (#658), so the capture's uses carry no export names. New entries go at the end; test/on-demand-kits.test.ts checks every position.
 */
export const LENS_KIT = [
  GENERIC_LENS_EVIDENCE,
  genericLensDistortionProfile,
  genericLensVignettingProfile,
  resolveGenericLensRecord,
  fisheyeChartImageMm,
  genericLensBreathingScale,
  genericLensVeilStep,
  createGenericLensPsfProfile,
  genericLensBokehKernel,
  genericLensPsfKernelRadius,
  GENERIC_LENS_PSF_MAXIMUM_COMBINED_RADIUS_SITES,
  pupilGeometry,
  catalogueFastGridSubdivisions,
  CATALOGUE_FAST_VERIFICATION_TOLERANCE,
  catalogueFastAssumptions,
  createCatalogueLensSignal,
  applyDevelopedLensCorrection,
  channelEffectiveDispersion,
  createDisplayViewLensCorrection,
  developedLensCorrectionSourceRect,
  prepareDevelopedLensCorrection,
  createDngLensCorrectionOpcodes,
  genericLensFocusErrorFor,
  genericLensResolver,
  genericLensEntry,
  loadCatalogueExactGrid
] as const;
