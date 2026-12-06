// SPDX-License-Identifier: Apache-2.0

/**
 * A catalogue entry with its record's values and bokeh (#809), and an id resolved through it. Its own module (#810): the capture's
 * catalogue chunk imports this, not `generic-lens-catalogue.ts`, so it carries neither the record check nor the merge of a request's values
 * (`generic-lens-record-check.ts`), which the capture loads on demand. See `generic-lens-catalogue.ts` for the models.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { GENERIC_LENS_CATALOGUE, GENERIC_LENS_SET_BASELINES, type GenericLensAdjustments, type GenericLensCatalogueEntry } from "./generic-lens-catalogue-data.js";
import { resolveGenericLensRecordFor, type GenericLensCharacterValues, type GenericLensRecord, type ResolvedGenericLens } from "./generic-lens-record.js";

/** @internal The catalogue entry of an id, or a domain error naming the ids. */
export function genericLensEntry(lensId: unknown): GenericLensCatalogueEntry {
  const found = typeof lensId === "string" ? GENERIC_LENS_CATALOGUE.find((lens) => lens.lensId === lensId) : undefined;
  if (!found) throw new InvalidConfigurationError("lensId must be a generic lens catalogue id (GENERIC_LENS_IDS), for example \"pv-50-1.2-pro\" or \"pv-50-1.8\".");
  return found;
}

/** @internal The baseline with the lens's adjustments applied (at its widest aperture, infinity focus). */
export function genericLensAdjustedValues(lens: GenericLensCatalogueEntry): GenericLensCharacterValues {
  // Each value times its adjustment, named as the value without its unit (comaWaves: coma), apart from the five below; 1 where absent.
  const a: Partial<Record<string, number>> = lens.adjustments;
  return Object.fromEntries(Object.entries(GENERIC_LENS_SET_BASELINES[lens.set]).map(([key, value]) =>
    [key, value * (a[ADJUSTMENT_OF[key] ?? key.replace(/Waves|Fraction|Magnitude|Factor/u, "")] ?? 1)])) as unknown as GenericLensCharacterValues;
}
const ADJUSTMENT_OF: Partial<Record<string, keyof GenericLensAdjustments>> = { naturalVignettingStops: "vignetting", opticalVignettingStops: "vignetting",
  veilingGlareFraction: "strayLight", ghostFraction: "strayLight", focusScatterDepthOfFocusFraction: "focusScatter" };

/**
 * @internal #809: the catalogue entry with its record's values and bokeh (see `resolveGenericLensRecord`); it also carries the entry's
 * `adjustments`, and a rectilinear entry has no `fisheyeImage` (the resolution reads it as null).
 */
export function catalogueRecord(lensId: unknown): GenericLensRecord {
  const lens = genericLensEntry(lensId), pro = lens.set === "professional";
  return { ...lens, values: genericLensAdjustedValues(lens), bokeh: { blades: { count: pro ? 9 : 7, curvature: pro ? 0.7 : 0.3,
    circularAtOrBelowFNumber: lens.widestFNumber }, catsEye: lens.kind === "standard" && lens.equivalentFocalLengthMm <= 50 && lens.widestFNumber <= 2 } } as GenericLensRecord;
}

/** @internal #809: a catalogue id resolved through its record without the record check (the id branch of `genericLensResolver`; no record parser). */
export function resolveCatalogueLens(lensId: unknown, area: { widthMm: number; heightMm: number }, fNumber?: unknown, focusDistanceM?: unknown): ResolvedGenericLens {
  return resolveGenericLensRecordFor(catalogueRecord(lensId), area, fNumber, focusDistanceM);
}

