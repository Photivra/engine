// SPDX-License-Identifier: Apache-2.0

/**
 * The field-range checker shared by the record parsers (#554: the sensor characteristics, the sensor profile record and the lens
 * record). Its own module (#854) so that a parser that needs only the checker (the lens record check) does not bundle the sensor
 * characteristics' module and its ranges table. `sensor-characteristics.ts` re-exports both names and uses `fail`.
 */

import { InvalidConfigurationError } from "./configuration-error.js";
import { rejectUnknownFields, requireInputObject } from "./record-validation.js";

/**
 * A field's check: [minimum, maximum] (a number), the values allowed, 0 (a nested record) or a predicate. #554 shares the checker
 * with the sensor profile parser.
 */
export type FieldRange = readonly [number, number] | readonly unknown[] | 0 | ((value: unknown) => boolean);

/** @internal Throws an `InvalidConfigurationError` with `message`. */
export function fail(message: string): never { throw new InvalidConfigurationError(message); }
/** The field names `ranges` lists at one level (`prefix`: "" or "a." or "a.b."). */
export const fieldsAt = (ranges: Readonly<Record<string, FieldRange>>, prefix: string): string[] => Object.keys(ranges).filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes(".")).map((k) => k.slice(prefix.length));
/**
 * Checks `keys` of `record` against `ranges` (by path below `root`; nested records by "a.b"). An undefined field is skipped, or
 * with `required` refused, and with `required` every field `ranges` lists at that level is checked.
 */
export function checkFieldRanges(record: Record<string, unknown>, keys: readonly string[], prefix: string, ranges: Readonly<Record<string, FieldRange>>, root: string, required = false): void {
  const all = required ? [...new Set([...keys, ...fieldsAt(ranges, prefix)])] : keys;
  for (const key of all) {
    const path = prefix + key, value = record[key], range = ranges[path]!;
    if (value === undefined && !required) continue;
    // Own entries only: a key named like an Object.prototype member is unknown (foundation-04, sensor-02).
    if (!Object.hasOwn(ranges, path)) fail("Unknown " + (root + prefix).slice(0, -1) + " field: " + key + ".");
    if (value === undefined) fail(root + path + " is required.");
    if (range === 0) {
      requireInputObject(value, root + path);
      checkFieldRanges(value as Record<string, unknown>, Object.keys(value as object), path + ".", ranges, root, required);
    } else if (typeof range === "function") {
      if (!range(value)) fail(root + path + " is invalid.");
    } else {
      const choice = range.length > 2 || typeof range[0] !== "number", [minimum, maximum] = range as readonly [number, number];
      if (choice ? !(range as readonly unknown[]).includes(value) : typeof value !== "number" || !(value >= minimum && value <= maximum)) {
        fail(root + path + " must be " + (choice ? range.map(String).join(" or ") : "a number from " + minimum + " to " + maximum) + ".");
      }
    }
  }
}

/**
 * #842, #940: `value` as plain data, frozen at every level, for a record parser to check: only its own enumerable fields, each read
 * once (an inherited or non-enumerable field is missing, #882), kept as own data fields (a "__proto__" key stays a key). A record of
 * `ranges` (`prefix` "" or "a." …; refusals name `path`) refuses an unknown field first, as the record parsers do
 * (`<path> has unknown field "x".`), and its nested records of `ranges` are copied likewise; any other object or array in it is
 * copied one level (a list of strings, a map of notes), its entries as read. The copy keeps the record's own field order.
 */
export function plainFieldsCopy(ranges: Readonly<Record<string, FieldRange>>, value: unknown, prefix: string | undefined, path: string): unknown {
  if (typeof value !== "object" || value === null) return value;
  const out: object = Array.isArray(value) ? [] : {};
  if (prefix !== undefined) rejectUnknownFields(value, fieldsAt(ranges, prefix), path);
  for (const key of Object.keys(value)) {
    const child = (value as Record<string, unknown>)[key];
    Object.defineProperty(out, key, { enumerable: true, value: prefix === undefined ? child :
      plainFieldsCopy(ranges, child, ranges[prefix + key] === 0 ? prefix + key + "." : undefined, path + "." + key) });
  }
  return Object.freeze(out);
}
