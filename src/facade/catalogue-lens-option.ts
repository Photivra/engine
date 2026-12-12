// SPDX-License-Identifier: Apache-2.0

/**
 * #838 (2.31.0): a request's `lens.catalogue`, read in one place for every function that takes it, so that they accept and refuse the
 * same inputs with the same texts: an id, or `{ kind, record, values, bokeh, fast, flare, breathing }` (the
 * `SimulateCaptureLensCatalogueRecord` of `simulateCapture`). `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` reads it here;
 * `simulateCapture` reads the same keys and values (`simulate-capture.ts`, the `lens.catalogue` record).
 *
 * The module imports no lens catalogue, record check or merge: {@link catalogueLensRecord} takes them as arguments, so that the capture
 * can pass the ones of its on-demand kits.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { requireInputObject } from "../core/record-validation.js";
import type { GenericLensRecord } from "../equipment/generic-lens-record.js";
import type { checkGenericLensRecord, mergeGenericLensValues } from "../equipment/generic-lens-record-check.js";

const fail = (message: string): never => { throw new InvalidConfigurationError(message); };

/**
 * A private plain-data copy of a caller's value: arrays and objects copied level by level (own enumerable fields, each read once, an own
 * `"__proto__"` key kept as an own field), other values as they are. Taken when the request is read, so a caller's later change (or a
 * getter's next answer) cannot reach the check or the resolution.
 */
export const callerDataCopy = (value: unknown): unknown => Array.isArray(value) ? value.map(callerDataCopy) : value === null || typeof value !== "object" ? value :
  Object.fromEntries(Object.keys(value).map((key) => [key, callerDataCopy((value as Record<string, unknown>)[key])]));

/**
 * `lens.catalogue` as read by {@link parseCatalogueLensOption}: the id (`kind`, or the shorthand id as given; unchecked, the resolution
 * checks it), the copied lens record, the copied `values` and `bokeh` (undefined when neither is given), and the `fast`, `flare` and
 * `breathing` flags. A tuple, so that the minified code carries no field names for it.
 */
export type CatalogueLensOption = readonly [kind: unknown, record: unknown, over: readonly [values: unknown, bokeh: unknown] | undefined, fast: boolean | undefined,
  flare: boolean, breathing: boolean];

/**
 * `lens.catalogue` read and checked as `simulateCapture` reads it: a value that is not an object is the shorthand id; an object has only
 * the keys `kind`, `record`, `values`, `bokeh`, `fast`, `flare` and `breathing`, each read once. `record`, `values` and `bokeh` are copied
 * ({@link callerDataCopy}); a record takes no `kind`, `values` or `bokeh`; without a record `kind` is a string; the flags are Booleans.
 * Refusals are `InvalidConfigurationError`s naming `lens.catalogue`. The record and the values are checked by {@link catalogueLensRecord},
 * the id by the resolution.
 */
export function parseCatalogueLensOption(value: unknown): CatalogueLensOption {
  if (typeof value !== "object" || value === null) return [value, undefined, undefined, undefined, false, false];
  requireInputObject(value, "lens.catalogue");
  for (const key of Object.keys(value)) if (!["kind", "record", "values", "bokeh", "fast", "flare", "breathing"].includes(key)) fail("Unknown lens.catalogue field: " + key + ".");
  const option = value as Record<string, unknown>, given = option.record, values = option.values, bokeh = option.bokeh, id = option.kind;
  const record = callerDataCopy(given), over = values !== undefined || bokeh !== undefined ? [callerDataCopy(values), callerDataCopy(bokeh)] as const : undefined;
  if (record !== undefined && over) fail("lens.catalogue.values and .bokeh change a catalogue lens (kind); a record gives its own.");
  if (record !== undefined ? id !== undefined : typeof id !== "string")
    fail(record !== undefined ? "lens.catalogue takes kind or record, not both." : "lens.catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS).");
  const fast = option.fast, flags = [option.flare, option.breathing];
  if (fast !== undefined && typeof fast !== "boolean") fail("lens.catalogue.fast must be true or false.");
  ["flare", "breathing"].forEach((key, i) => { if (flags[i] !== undefined && typeof flags[i] !== "boolean") fail("lens.catalogue." + key + " must be a boolean."); });
  return [id, record, over, fast as boolean | undefined, flags[0] === true, flags[1] === true];
}

/**
 * The lens record of a parsed `lens.catalogue` and the paths of the values it was given: the caller's record checked by `check`
 * (`checkGenericLensRecord`; refusals name `lens.catalogue.record.<field>`); or the id's record (`recordOf`, `resolveGenericLensRecord`)
 * with the request's `values` and `bokeh` merged over it and checked by `merge` (`mergeGenericLensValues` as a render takes them: a
 * `values.ghostFraction` other than the lens's own is refused; refusals name `lens.catalogue.values.<field>` and `.bokeh.<field>`); or,
 * for an id alone, neither. The record and the paths go to the resolution (`genericLensResolver` of `generic-lens-capture.ts`).
 */
export function catalogueLensRecord(option: CatalogueLensOption, check: typeof checkGenericLensRecord, merge: typeof mergeGenericLensValues,
  recordOf: (id: string) => GenericLensRecord): readonly [record: GenericLensRecord | undefined, given: readonly string[] | undefined] {
  const [id, record, over] = option;
  if (record !== undefined) return [check(record, "lens.catalogue.record"), undefined];
  if (!over) return [undefined, undefined];
  const merged = merge(recordOf(id as string), over[0], over[1], "lens.catalogue", true);
  return [merged.record, merged.given];
}
