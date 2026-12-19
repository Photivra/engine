// SPDX-License-Identifier: Apache-2.0

/*
 * #809: a caller's lens record resolved as a catalogue id is. Its own module from 2.32.1 (#968): it imports the record check, which the
 * by-id path (generic-lens-by-id.ts) must not reach.
 */

import { requireInputKeys, requireInputObject } from "../core/record-validation.js";
import { parseGenericLensRecord } from "./generic-lens-record-check.js";
import { callerLensRecord, resolveGenericLensRecordFor, type GenericLensRecord, type ResolvedGenericLens } from "./generic-lens-record.js";

/** The input of {@link resolveGenericLensFromRecord}: a lens record in place of `resolveGenericLens`'s `lensId`. */
export interface ResolveGenericLensFromRecordInput {
  /** A lens record ({@link GenericLensRecord}), checked by {@link parseGenericLensRecord}. */
  record: GenericLensRecord;
  /** The sensor's active capture area, mm. */
  activeImagingArea: { widthMm: number; heightMm: number };
  /** Default: the widest aperture. Must lie in the lens's range. */
  fNumber?: number;
  /** Default: infinity. At least the minimum focus distance. */
  focusDistanceM?: number;
}

/**
 * #809: resolves a caller's lens record as `resolveGenericLens` resolves a catalogue id, without the catalogue's data (a bundle that
 * calls only this does not carry the 33 entries). `resolveGenericLens({ record, ... })` gives the same result.
 */
export function resolveGenericLensFromRecord(input: ResolveGenericLensFromRecordInput): ResolvedGenericLens {
  requireInputObject(input, "resolveGenericLensFromRecord input");
  requireInputKeys(input, "resolveGenericLensFromRecord", ["record", "activeImagingArea", "fNumber", "focusDistanceM"]);
  return callerLensRecord(resolveGenericLensRecordFor(parseGenericLensRecord(input.record), input.activeImagingArea, input.fNumber, input.focusDistanceM));
}
