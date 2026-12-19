// SPDX-License-Identifier: Apache-2.0

/**
 * Generic lens catalogue (#549): two sets of primes, Professional and Consumer, named "PV <focal length> <maximum aperture>"
 * ("Pro" for the professional set, "Macro" or "Fisheye" before it for special lenses). Every lens is Photivra's own generic
 * design, not modelled on any manufacturer's product, and every number in this file is a labelled approximation chosen by
 * Photivra to reproduce the typical behaviour that openly published optics texts describe for each class of lens. No
 * measured, branded or paid lens data is used.
 *
 * The data here are the lens definitions and their character as numbers (a set baseline and per-lens adjustments); the
 * PSF built from them lives in `optics/generic-lens-psf.ts`, so other models (for example bokeh, #553) can read the same
 * data. Each lens's numbers are resolved for a sensor (focal lengths scale by the crop factor as for `lens.prime`), an
 * f-number and a focus distance by {@link resolveGenericLens}.
 *
 * Models (each an approximation):
 * - Primary (Seidel) wave aberrations at the lens's widest aperture and at the frame corner (normalised field H = 1):
 *   spherical W040, coma W131, astigmatism W222 and field curvature W220, in waves at 550 nm (Hopkins 1950; Wyant & Creath
 *   1992, Applied Optics and Optical Engineering XI ch. 1, free author copy). Stopping down from N0 to N scales the pupil
 *   radius by a = N0/N and so each term W_klm·ρ^l by a^l (a⁴, a³, a², a²). Spherical aberration is balanced by defocus
 *   W020 = −W040, the focus of minimum RMS wavefront error (Wyant & Creath 1992, sec. on balanced aberrations).
 * - Close focus: every aberration is multiplied by 1 + c·m/m_max, where m is the thin-lens magnification at the focus
 *   distance and c the lens's close-focus factor (a generic stand-in for the change of aberrations with conjugate).
 * - Axial (longitudinal) colour: an extra defocus W020(λ) = W_ax·a²·D(λ), and lateral colour: a radial image displacement
 *   Δr(λ) = L·R·H·D(λ) (R the frame's half-diagonal), both with the normalised Cauchy dispersion
 *   D(λ) = (1/λ² − 1/λ_d²)/(1/λ_F² − 1/λ_C²) (Fraunhofer d, F and C lines; `calculateCauchyRefractiveIndex`).
 * - Distortion: radial r_d = r·(1 + k1·ρ²), ρ normalised to the frame's half-diagonal, so k1 is the corner distortion.
 * - Vignetting: relative illumination E(ρ) = (1 − b·ρ²)² with E(1) = 2^−s, s the corner fall-off in stops: a natural part,
 *   plus an optical part that fades over the first four stops of stopping down (log2(N/N0) = 2 is four stops, since a
 *   stop is a factor √2 in N).
 * - Bokeh (#567), the options of `lens.defocus` (#553) that `simulateCapture` folds into the PSF with `lens.defocus`: rounded
 *   aperture blades (9 at curvature 0.7 for the professional set, 7 at 0.3 for the consumer set, open to a circle at the widest
 *   aperture), the lens's own W040 as `sphericalAberration`, and, for the fast (f/2 or faster) rectilinear wides and normals
 *   (at most 50 mm equivalent), a cat's eye: one clipping circle of the widest pupil's radius whose shift leaves the open area
 *   2^−s_o of the pupil at the frame corner wide open, s_o the lens's optical vignetting in stops (the light it removes is the
 *   optical part of the relative illumination above; the kernel is a shape only).
 * - `simulateCapture` renders veiling glare and focus breathing only on request (`lens.catalogue.flare`, `.breathing`) and
 *   focus scatter only with `lens.focusScatter`; ghosts are reported numbers only.
 * @see docs/LENS_CATALOGUE.md for the tables, the adjustments and why each lens has them.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { requireInputKeys, requireInputObject } from "../core/record-validation.js";
import { catalogueRecord, resolveCatalogueLens, resolveGenericLensRecord } from "./generic-lens-catalogue-record.js";
import { mergeGenericLensValues, parseGenericLensRecord, type GenericLensValues } from "./generic-lens-record-check.js";
import { callerLensRecord, callerLensValues, genericLensFocusErrorFor, positiveFinite, resolveGenericLensRecordFor, type GenericLensFocusError,
  type GenericLensRecord, type ResolvedGenericLens } from "./generic-lens-record.js";

export { GENERIC_LENS_CATALOGUE, GENERIC_LENS_IDS, GENERIC_LENS_SET_BASELINES, type GenericLensAdjustments, type GenericLensCatalogueEntry } from "./generic-lens-catalogue-data.js";
// #810: a catalogue lens as a record, without the record check (the capture's catalogue chunk imports that module directly).
export { genericLensAdjustedValues, genericLensEntry, resolveCatalogueLens, resolveGenericLensRecord } from "./generic-lens-catalogue-record.js";
// #809: the record, the resolution and the types shared with it live in generic-lens-record.ts, which imports none of the catalogue's data;
// the record check and (#810) the merge of a request's values in generic-lens-record-check.ts.
export type { GenericLensCharacter, GenericLensCharacterValues, GenericLensFocusError, GenericLensKind, GenericLensRecord, GenericLensSet, ResolvedGenericLens } from "./generic-lens-record.js";
export type { GenericLensValues } from "./generic-lens-record-check.js";
export { GENERIC_LENS_EVIDENCE, GENERIC_LENS_RESOLVED_PROFILE_REACH, genericLensDistortionProfile, genericLensVignettingProfile } from "./generic-lens-record.js";
// 2.32.1 (#968): the ranges, the parser and the resolution from a record each from the module that defines it.
export { GENERIC_LENS_RECORD_RANGES } from "./generic-lens-record-ranges.js";
export { parseGenericLensRecord } from "./generic-lens-record-check.js";
export { resolveGenericLensFromRecord, type ResolveGenericLensFromRecordInput } from "./generic-lens-from-record.js";

// #854: a catalogue lens resolved by id without the record check; its own module, so a bundle that calls only it carries no record parser.
export { resolveGenericLensById, type ResolveGenericLensByIdInput } from "./generic-lens-by-id.js";

// #765 (2.29.0): the dispersion is generic-lens-dispersion.ts, so a module that needs only it does not import the catalogue.
export { genericLensDispersion } from "./generic-lens-dispersion.js";

export interface ResolveGenericLensInput {
  /** A catalogue id (`GENERIC_LENS_IDS`). Exactly one of `lensId` and `record`. */
  lensId?: string;
  /** #809: a lens record ({@link GenericLensRecord}, checked by `parseGenericLensRecord`) in place of `lensId`. */
  record?: GenericLensRecord;
  /**
   * #810, with `lensId` only: values in place of the lens's own, merged over its record (`resolveGenericLensRecord(lensId)`) and checked
   * with it ({@link GENERIC_LENS_RECORD_RANGES}); `distortionMagnitude` is the signed corner k1. See docs/LENS_CATALOGUE.md, "A request's values".
   */
  values?: GenericLensValues["values"];
  /** #810, with `lensId` only: blades (count, curvature, circularAtOrBelowFNumber) and the cat's eye in place of the lens's own. */
  bokeh?: GenericLensValues["bokeh"];
  /** The sensor's active capture area, mm. */
  activeImagingArea: { widthMm: number; heightMm: number };
  /** Default: the widest aperture. Must lie in the lens's range. */
  fNumber?: number;
  /** Default: infinity. At least the minimum focus distance. */
  focusDistanceM?: number;
}

/**
 * @internal #809: the one lens path. A catalogue id (`id`) resolves to its record, or a caller's record is checked once (refusals name
 * `recordPath`); exactly one of the two is given. The returned function resolves that record on a sensor at an f-number and focus distance
 * (undefined: the widest aperture, infinity). #810 merges its per-request values over the record here, before the one check.
 */
export function genericLensResolver(id: unknown, record: unknown, recordPath: string): (area: { widthMm: number; heightMm: number }, fNumber?: unknown, focusDistanceM?: unknown) => ResolvedGenericLens {
  if ((id === undefined) === (record === undefined)) throw new InvalidConfigurationError("Give exactly one lens: a catalogue id or a record.");
  const lens = record === undefined ? catalogueRecord(id) : parseGenericLensRecord(record, recordPath);
  return (area, fNumber, focusDistanceM) => {
    const resolved = resolveGenericLensRecordFor(lens, area, fNumber, focusDistanceM);
    return record === undefined ? resolved : callerLensRecord(resolved);
  };
}

/**
 * Resolves a catalogue lens (or, #809, a lens record) for a sensor: its focal length (equivalent ÷ the diagonal crop factor), f-number
 * range, close focus and projection, and its character (aberrations, colour, distortion, vignetting, flare, breathing and focus scatter)
 * at the given f-number and focus distance. Every value is a labelled approximation of a generic lens, not a measured product. A
 * catalogue id is resolved through its record (`resolveGenericLensRecord`), so an id and its record give the same lens; a caller's
 * record differs only in `evidence` and the first `limitations` line, which say the values are the caller's. A bundle that calls this
 * carries the record check even when it passes ids only; `resolveGenericLensById` (#854) resolves an id without it.
 */
export function resolveGenericLens(input: ResolveGenericLensInput): ResolvedGenericLens {
  requireInputObject(input, "resolveGenericLens input");
  requireInputKeys(input, "resolveGenericLens", ["lensId", "record", "values", "bokeh", "activeImagingArea", "fNumber", "focusDistanceM"]);
  if (input.values !== undefined || input.bokeh !== undefined) {
    if (input.lensId === undefined || input.record !== undefined)
      throw new InvalidConfigurationError("resolveGenericLens values and bokeh change a catalogue lens: give lensId without record (a record gives its own values).");
    const merged = mergeGenericLensValues(resolveGenericLensRecord(input.lensId), input.values, input.bokeh, "resolveGenericLens", false);
    return callerLensValues(resolveGenericLensRecordFor(merged.record, input.activeImagingArea, input.fNumber, input.focusDistanceM), merged.given);
  }
  // #854: an id alone takes the id-only resolution (`resolveGenericLensById`'s), so the two give the same lens value for value.
  if (input.record === undefined && input.lensId !== undefined) return resolveCatalogueLens(input.lensId, input.activeImagingArea, input.fNumber, input.focusDistanceM);
  return genericLensResolver(input.lensId, input.record, "record")(input.activeImagingArea, input.fNumber, input.focusDistanceM);
}

export interface SimulateGenericLensFocusErrorInput {
  /** A catalogue id. Exactly one of `lensId` and `record`. */
  lensId?: string;
  /** #809: a lens record in place of `lensId`. */
  record?: GenericLensRecord;
  activeImagingArea: { widthMm: number; heightMm: number };
  fNumber: number;
  /** The intended focus distance, m. */
  focusDistanceM: number;
  /** uint32 seed of the shooting session. */
  seed: number;
  /** uint32 index of the shot in the session. Default 0. */
  shotIndex?: number;
  /** Circle of confusion for the depth of focus, mm. Default: the sensor diagonal / 1500. */
  circleOfConfusionMm?: number;
}

/**
 * Focus consistency (#549): a seeded, reproducible autofocus error for one shot. The image-side error is z·σ·2Nc, with z a
 * standard normal draw from (seed, shotIndex) (MurmurHash3 stream seed, xorshift32 and Box–Muller, the generators of the
 * capture's sensor noise), σ the lens's focus scatter as a fraction of the depth of focus 2·N·c, and
 * c the circle of confusion. The thin-lens image distance of the intended focus moves by that error and the focus distance is
 * read back from it. An approximation of autofocus variation; off unless called (or `simulateCapture`'s `lens.focusScatter`).
 * #809: the lens is a catalogue id or a lens record.
 */
export function simulateGenericLensFocusError(input: SimulateGenericLensFocusErrorInput): GenericLensFocusError {
  requireInputObject(input, "simulateGenericLensFocusError input");
  requireInputKeys(input, "simulateGenericLensFocusError", ["lensId", "record", "activeImagingArea", "fNumber", "focusDistanceM", "seed", "shotIndex", "circleOfConfusionMm"]);
  // #687: the type requires the intended focus; resolveGenericLens reads a missing one as infinity, which has no image distance here.
  const focusDistanceM = positiveFinite(input.focusDistanceM, "focusDistanceM");
  return genericLensFocusErrorFor(genericLensResolver(input.lensId, input.record, "record")(input.activeImagingArea, input.fNumber, focusDistanceM), input.seed, input.shotIndex,
    input.circleOfConfusionMm);
}
