// SPDX-License-Identifier: Apache-2.0

/**
 * #838 (2.31.0): a request's `lens.catalogue`, read in one place for `simulateCapture` and the layered pixel query, so that the two
 * accept and refuse the same inputs with the same texts: an id, or `{ kind, record, values, bokeh, fast, flare, breathing }` (the
 * `SimulateCaptureLensCatalogueRecord` of `simulateCapture`). `calculateLayeredChartSurfaceAtPixelWithCatalogueLens`, `simulateCapture`
 * and (#884) `calculateChartFraming` and `calculateSubjectDistanceForFraming` read it here. The capture's refusal helpers (`fail`, `allowKeys`, `fastOverride`) are defined here too, one
 * copy for both.
 *
 * The module imports no lens catalogue, record check or merge: {@link catalogueLensRecord} takes them as arguments, so that the capture
 * can pass the ones of its on-demand kits.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { requireInputObject } from "../core/record-validation.js";
import type { BackendsOption } from "../core/backends.js";
import type { DistanceErrorDetails } from "../core/distance-text.js";
import type { GenericLensRecord } from "../equipment/generic-lens-record.js";
import type { checkGenericLensRecord, mergeGenericLensValues } from "../equipment/generic-lens-record-check.js";

/** Throws the facade's InvalidConfigurationError; #820: with `details` when the message states a distance. */
export function fail(message: string, details?: DistanceErrorDetails): never { throw Object.assign(new InvalidConfigurationError(message), details && { details }); }
/** An option record with only the named keys (an absent one is `{}`). */
export function allowKeys(value: unknown, name: string, keys: readonly string[]): Record<string, unknown> {
  if (value === undefined) return {};
  requireInputObject(value, name);
  for (const key of Object.keys(value as object)) if (!keys.includes(key)) fail("Unknown " + name + " field: " + key + ".");
  return value as Record<string, unknown>;
}
/** Internal (#948): a call's `backends` (`name` is the caller's name for it): each field left out or `"off"`, `"auto"` or `"require"`. */
export function parseBackendsOption(value: unknown, name: string): BackendsOption {
  const record = allowKeys(value, name, ["webgpu", "wasm"]);
  for (const key in record) if (![undefined, "off", "auto", "require"].includes(record[key] as string)) fail(name + "." + key + " must be \"off\", \"auto\" or \"require\".");
  return record;
}
/** #395: the `fast` override of an option record (undefined when absent), which must be a Boolean. */
export function fastOverride(record: Record<string, unknown>, path: string): boolean | undefined {
  const value = record.fast;
  if (value !== undefined && typeof value !== "boolean") fail(path + ".fast must be true or false.");
  return value as boolean | undefined;
}

/**
 * A private plain-data copy of a caller's value: arrays and objects copied level by level (own enumerable fields, each read once, an own
 * `"__proto__"` key kept as an own field), other values as they are. Taken when the request is read, so a caller's later change (or a
 * getter's next answer) cannot reach the check or the resolution. #913: `depth` levels only (3: a lens record's deepest object,
 * `bokeh.blades`, is at level 2); a value still an object below that sits where the record takes a number, a string or a Boolean, and
 * the record check refuses it by name without reading into it, so a cyclic or deeply nested value is refused, not a RangeError.
 */
export const callerDataCopy = (value: unknown, depth = 3): unknown => !depth || value === null || typeof value !== "object" ? value :
  Array.isArray(value) ? value.map((item) => callerDataCopy(item, depth - 1)) :
  Object.fromEntries(Object.keys(value).map((key) => [key, callerDataCopy((value as Record<string, unknown>)[key], depth - 1)]));

/**
 * `lens.catalogue` as read by {@link parseCatalogueLensOption}: the id (`kind`, or the shorthand id as given; unchecked, the resolution
 * checks it), the copied lens record, the copied `values` and `bokeh` (undefined when neither is given), the `fast`, `flare` and
 * `breathing` flags, and the id's option name for a refusal of an unknown id (#883: the option's path for the shorthand, its path and
 * `.kind` for the object form). A tuple, so that the minified code carries no field names for it.
 */
export type CatalogueLensOption = readonly [kind: unknown, record: unknown, over: readonly [values: unknown, bokeh: unknown] | undefined, fast: boolean | undefined,
  flare: boolean, breathing: boolean, idName: string];

/**
 * `lens.catalogue` read and checked as `simulateCapture` reads it: a value that is not an object is the shorthand id; an object has only
 * the keys `kind`, `record`, `values`, `bokeh`, `fast`, `flare` and `breathing`, each read once. `record`, `values` and `bokeh` are copied
 * ({@link callerDataCopy}); a record takes no `kind`, `values` or `bokeh`; without a record `kind` is a string; the flags are Booleans.
 * Refusals are `InvalidConfigurationError`s naming the option's `path` (`lens.catalogue` by default). The record and the values are
 * checked by {@link catalogueLensRecord}, the id by the resolution.
 */
export function parseCatalogueLensOption(value: unknown, path = "lens.catalogue"): CatalogueLensOption {
  if (typeof value !== "object" || value === null) return [value, undefined, undefined, undefined, false, false, path];
  const option = allowKeys(value, path, ["kind", "record", "values", "bokeh", "fast", "flare", "breathing"]), given = option.record, values = option.values, bokeh = option.bokeh, id = option.kind;
  const record = callerDataCopy(given), over = values !== undefined || bokeh !== undefined ? [callerDataCopy(values), callerDataCopy(bokeh)] as const : undefined;
  if (record !== undefined && over) fail(path + ".values and .bokeh change a catalogue lens (kind); a record gives its own.");
  if (record !== undefined ? id !== undefined : typeof id !== "string")
    fail(record !== undefined ? path + " takes kind or record, not both." : path + ".kind must be a catalogue lens id (GENERIC_LENS_IDS).");
  const fast = fastOverride(option, path), flags = [option.flare, option.breathing];
  ["flare", "breathing"].forEach((key, i) => { if (flags[i] !== undefined && typeof flags[i] !== "boolean") fail(path + "." + key + " must be a boolean."); });
  return [id, record, over, fast, flags[0] === true, flags[1] === true, path + ".kind"];
}

/**
 * The lens record of a parsed `lens.catalogue` and the paths of the values it was given: the caller's record checked by `check`
 * (`checkGenericLensRecord`; refusals name `<path>.record.<field>`); or the id's record (`recordOf`, `resolveGenericLensRecord`)
 * with the request's `values` and `bokeh` merged over it and checked by `merge` (`mergeGenericLensValues` as a render takes them: a
 * `values.ghostFraction` other than the lens's own is refused; refusals name `<path>.values.<field>` and `.bokeh.<field>`); or, for an
 * id alone, neither. `path` is the option's name, `lens.catalogue` by default. The record goes to the resolution, and in the capture the
 * paths too.
 */
export function catalogueLensRecord(option: CatalogueLensOption, check: typeof checkGenericLensRecord, merge: typeof mergeGenericLensValues,
  recordOf: (id: string) => GenericLensRecord, path = "lens.catalogue"): readonly [record: GenericLensRecord | undefined, given: readonly string[] | undefined] {
  const [id, record, over] = option;
  if (record !== undefined) return [check(record, path + ".record"), undefined];
  if (!over) return [undefined, undefined];
  const merged = merge(recordOf(id as string), over[0], over[1], path, true);
  return [merged.record, merged.given];
}
