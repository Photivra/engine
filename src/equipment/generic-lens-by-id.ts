// SPDX-License-Identifier: Apache-2.0

/**
 * A catalogue lens resolved by its id alone (#854). `resolveGenericLens` takes an id or a lens record in one function, so a bundle
 * that calls it carries the record check (`generic-lens-record-check.ts`: the parser, its ranges and the merge of a request's values)
 * even when it only ever passes ids: a bundler cannot remove one branch of a function. This module resolves an id through the
 * catalogue's record (`resolveCatalogueLens`) and imports nothing of the check, so a caller that only has ids (a lens picker, a
 * worker that resolves catalogue lenses) does not carry it. The result is `resolveGenericLens({ lensId, ... })`'s, value for value.
 */

import { requireInputKeys } from "../core/record-validation.js";
import { resolveCatalogueLens } from "./generic-lens-catalogue-record.js";
import type { ResolvedGenericLens } from "./generic-lens-record.js";

/** The input of {@link resolveGenericLensById}: `resolveGenericLens`'s, with a catalogue id and no record or per-request values. */
export interface ResolveGenericLensByIdInput {
  /** A catalogue id (`GENERIC_LENS_IDS`). */
  lensId: string;
  /** The sensor's active capture area, mm. */
  activeImagingArea: { widthMm: number; heightMm: number };
  /** Default: the widest aperture. Must lie in the lens's range. */
  fNumber?: number;
  /** Default: infinity. At least the minimum focus distance. */
  focusDistanceM?: number;
}

/**
 * #854: resolves a catalogue lens by its id for a sensor, at an f-number and focus distance, as `resolveGenericLens({ lensId, ... })`
 * does (the same `ResolvedGenericLens`, value for value; every value a labelled approximation of a generic lens), without the lens
 * record check: a bundle that calls only this carries no record parser. A lens record, or values and bokeh in place of the lens's own,
 * go through `resolveGenericLens` (or `resolveGenericLensFromRecord`); any other key is refused by name.
 */
export function resolveGenericLensById(input: ResolveGenericLensByIdInput): ResolvedGenericLens {
  requireInputKeys(input, "resolveGenericLensById", ["lensId", "activeImagingArea", "fNumber", "focusDistanceM"]);
  return resolveCatalogueLens(input.lensId, input.activeImagingArea, input.fNumber, input.focusDistanceM);
}
