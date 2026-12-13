// SPDX-License-Identifier: Apache-2.0

/**
 * The lens record's check (#809): its field ranges and `parseGenericLensRecord`, and (#810) a request's values merged over a lens's own
 * record and checked with it, in a module of their own (2.30.0) so that `simulateCapture` loads them with the opt-in kit only when
 * `lens.catalogue.record`, `.values` or `.bokeh` is given; a capture with a catalogue id alone never carries them. It imports no code
 * from the record or the catalogue (types only), so the kit's chunk does not reach the catalogue lens's. The parser is re-exported
 * unchanged from `generic-lens-record.ts` and the package root.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { rejectUnknownFields, requireInputObject } from "../core/record-validation.js";
import { checkFieldRanges, fieldsAt, type FieldRange } from "../core/field-ranges.js";
import type { GenericLensCharacterValues, GenericLensRecord } from "./generic-lens-record.js";

/**
 * #809: the numeric ranges of a lens record's fields, [minimum, maximum], by path. Design bounds, not measurements: each holds every
 * catalogue lens with room to spare (its largest aberration is 1.2 waves, its lateral color 0.0006, its close-focus factor 0.5, its
 * f-numbers f/1.2–f/32) and keeps the models valid: the vignetting E = (1 − bρ²)² positive and the distortion monotonic out to the
 * profiles' reach, the breathing scale positive, and the PSF builder's transform within its 2048 limit with every aberration and color
 * term at its maximum at minimum focus (checked at 1, 2 and 6 µm pitch, f/0.7 and f/1.4, in test/generic-lens-record.test.ts). Large
 * values on fine pitches leave energy outside the PSF's 12-site window, as the slow consumer telephotos already do (up to 59 % for
 * PV 800 9 wide open at 2 µm); the capture reports that fraction. The natural and optical vignetting together may not exceed 2.5 stops.
 * Frozen all the way down, each range too (#683).
 */
export const GENERIC_LENS_RECORD_RANGES = /* @__PURE__ */ (<T extends object>(ranges: T): Readonly<T> => {
  for (const range of Object.values(ranges)) Object.freeze(range);
  return Object.freeze(ranges);
})({
  equivalentFocalLengthMm: [1, 4000], widestFNumber: [0.7, 32], narrowestFNumber: [0.7, 32], maximumMagnification: [0.01, 1],
  "values.sphericalWaves": [0, 2], "values.comaWaves": [0, 2], "values.astigmatismWaves": [0, 2], "values.fieldCurvatureWaves": [0, 2], "values.axialColorWaves": [0, 2],
  "values.lateralColorFraction": [0, 0.001], "values.distortionMagnitude": [-0.1, 0.1], "values.naturalVignettingStops": [0, 2.5], "values.opticalVignettingStops": [0, 2.5],
  "values.veilingGlareFraction": [0, 1], "values.ghostFraction": [0, 1], "values.breathingFraction": [-0.5, 0.5], "values.focusScatterDepthOfFocusFraction": [0, 5],
  "values.closeFocusFactor": [0, 1], "bokeh.blades.count": [3, 32], "bokeh.blades.curvature": [0, 1], "bokeh.blades.circularAtOrBelowFNumber": [0.5, 128]
} as const satisfies Readonly<Record<string, readonly [number, number]>>);

const text = (limit: number) => (v: unknown): boolean => typeof v === "string" && v.length > 0 && v.length <= limit;
const SCHEMA: Readonly<Record<string, FieldRange>> = /* @__PURE__ */ Object.assign<Record<string, FieldRange>, object>({ lensId: (v) => typeof v === "string" && /^[A-Za-z0-9][\w.:-]{0,99}$/.test(v), name: text(400),
  set: ["professional", "consumer", "phone"], kind: ["standard", "macro", "fisheye"], projection: ["rectilinear", "fisheye-equisolid-angle"], fisheyeImage: [null, "circular", "full-frame"],
  values: 0, bokeh: 0, "bokeh.blades": 0, "bokeh.catsEye": [true, false], note: text(400), summary: text(40) }, GENERIC_LENS_RECORD_RANGES);

/**
 * The lens record checked strictly (#809): every field present, no unknown field, each value in its range
 * ({@link GENERIC_LENS_RECORD_RANGES}), a whole blade count, the widest f-number no larger than the narrowest, `kind` "fisheye" and a
 * `fisheyeImage` exactly with the fisheye projection, at most 2.5 stops of vignetting in all, and a cat's eye only on a rectilinear lens with
 * at most 1.35 stops of optical vignetting.
 * Refusals are `InvalidConfigurationError`s naming the field. A field that is inherited or not enumerable is treated as missing (#882).
 * Returns a plain-data copy of the record it checked, frozen all the way down (#683): each field of the caller's record is read once
 * (#842), so a getter or a Proxy cannot give the check one value and the resolution another.
 */
export function parseGenericLensRecord(value: unknown, path = "record"): GenericLensRecord {
  requireInputObject(value, path);
  return checkGenericLensRecord(plainRecord(value as object, "", path), path);
}

/**
 * @internal The check of {@link parseGenericLensRecord} on a record that is already a private plain-data copy, so no copy is made and it is
 * returned as given. Its callers pass such a copy: `simulateCapture` (through the opt-in kit), the layered pixel query and the framing
 * functions their `callerDataCopy` of `lens.catalogue.record`, and {@link mergeGenericLensValues} the record it builds from the lens's
 * own and the request's values, each read once. A caller's own object goes through `parseGenericLensRecord`.
 */
export function checkGenericLensRecord(value: unknown, path: string): GenericLensRecord {
  requireInputObject(value, path);
  knownFields(value as Record<string, unknown>, "", path);
  checkFieldRanges(value as Record<string, unknown>, Object.keys(value as object), "", SCHEMA, path + ".", true);
  const r = value as GenericLensRecord, v = r.values, fisheye = r.projection !== "rectilinear", fail = (message: string): never => { throw new InvalidConfigurationError(path + message); };
  if (!Number.isInteger(r.bokeh.blades.count)) fail(".bokeh.blades.count must be a whole number.");
  if (r.widestFNumber > r.narrowestFNumber) fail(".widestFNumber must not exceed narrowestFNumber.");
  if ((r.kind === "fisheye") !== fisheye || (r.fisheyeImage !== null) !== fisheye) fail(": kind \"fisheye\" and a fisheyeImage go exactly with the fisheye projection.");
  if (v.naturalVignettingStops + v.opticalVignettingStops > 2.5) fail(".values: naturalVignettingStops + opticalVignettingStops must not exceed 2.5.");
  if (r.bokeh.catsEye && fisheye) fail(".bokeh.catsEye applies to rectilinear lenses only.");
  // Above 1.35 stops the clipping circle's centre leaves the pupil's at the frame corner, so stopped down it closes the pupil there.
  if (r.bokeh.catsEye && v.opticalVignettingStops > 1.35) fail(".bokeh.catsEye needs values.opticalVignettingStops of at most 1.35.");
  return r;
}

/** Unknown fields refused as the other record parsers refuse them (`<path> has unknown field "x".`), at each level of the record. */
function knownFields(record: Record<string, unknown>, prefix: string, path: string): void {
  const keys = fieldsAt(SCHEMA, prefix);
  rejectUnknownFields(record, keys, path);
  for (const key of keys) {
    const child = record[key];
    if (SCHEMA[prefix + key] === 0 && typeof child === "object" && child !== null) knownFields(child as Record<string, unknown>, prefix + key + ".", path + "." + key);
  }
}

/**
 * #842: `record` at `prefix` (refusals name `path`) as plain data, each field read once. Unknown fields are refused first, as the other
 * record parsers refuse them (`<path> has unknown field "x".`), then the schema's fields are read in its order (only the record's own
 * enumerable fields, #882) and a nested record of the schema is copied likewise, so the refusals come in the order they always have. The
 * copy keeps the record's own field order, then the schema's fields it does not own; an array stays an array (refused as one by the
 * check). Every level is frozen, so the record returned is frozen all the way down (#683).
 */
function plainRecord(record: object, prefix: string, path: string): Record<string, unknown> {
  const known = fieldsAt(SCHEMA, prefix), own = Object.keys(record), out: Record<string, unknown> = Array.isArray(record) ? ([] as unknown as Record<string, unknown>) : {};
  rejectUnknownFields(record, known, path);
  // The record's own field order, kept by placeholders that the reads below overwrite (no field outside the schema is left: refused above).
  for (const key of own) out[key] = 0;
  for (const key of known) {
    // #882: only the record's own enumerable fields count, as in a capture's copy of lens.catalogue.record.
    const value = own.includes(key) ? (record as Record<string, unknown>)[key] : undefined;
    out[key] = SCHEMA[prefix + key] === 0 && typeof value === "object" && value !== null ? plainRecord(value, prefix + key + ".", path + "." + key) : value;
  }
  return Object.freeze(out);
}

/**
 * #810: the values a request may give in place of a catalogue lens's own: any of its character values and its bokeh, each optional.
 * Merged over the lens's record (`resolveGenericLensRecord(id)`) and checked with it as one record, so each value has the record's range
 * ({@link GENERIC_LENS_RECORD_RANGES}) and the record's rules. `distortionMagnitude` is the signed corner k1, as in the record.
 */
export interface GenericLensValues {
  values?: Partial<GenericLensCharacterValues>;
  bokeh?: { blades?: Partial<GenericLensRecord["bokeh"]["blades"]>; catsEye?: boolean };
}

/**
 * @internal #810: `values` and `bokeh` (a {@link GenericLensValues}) merged over `base` (a catalogue lens's record) and checked once, as
 * one record, by {@link checkGenericLensRecord} (the merge reads each of the request's fields once, into new objects): refusals name `path` + ".values.<field>" or ".bokeh.<field>". An undefined field keeps
 * the lens's own value. With `render` (a capture or a view), a `values.ghostFraction` other than the lens's own is refused: ghosts are
 * reported numbers, rendered on no path (the lens's own value passed back is accepted, so its whole record can be). Returns the merged
 * record and the paths of the values given ("values.comaWaves", "bokeh.blades.count", "bokeh.catsEye"), in the order given.
 */
export function mergeGenericLensValues(base: GenericLensRecord, values: unknown, bokeh: unknown, path: string, render: boolean): { record: GenericLensRecord; given: string[] } {
  const given: string[] = [];
  // `over` (the request's object at `at`) laid over the lens's own: an undefined field keeps the lens's, `bokeh.blades` is laid over likewise.
  const merge = (own: object, over: unknown, at: string): object => {
    if (over === undefined) return own;
    requireInputObject(over, path + "." + at);
    // #868: built without a prototype, so a request's own "__proto__" key is an own field here, then spread (which defines fields) into an
    // ordinary object, where it stays an own field that the check refuses as unknown.
    const out: Record<string, unknown> = { __proto__: null, ...own };
    for (const key of Object.keys(over as object)) {
      const value = (over as Record<string, unknown>)[key], to = at + "." + key;
      if (value !== undefined) out[key] = to === "bokeh.blades" ? merge(out[key] as object, value, to) : (given.push(to), value);
    }
    return { ...out };
  };
  const record = checkGenericLensRecord({ ...base, values: merge(base.values, values, "values"), bokeh: merge(base.bokeh, bokeh, "bokeh") }, path);
  if (render && record.values.ghostFraction !== base.values.ghostFraction)
    throw new InvalidConfigurationError(path + ".values.ghostFraction is not rendered on any path (ghosts are reported numbers only). Omit it, or give the lens's own.");
  return { record, given };
}
