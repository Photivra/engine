// SPDX-License-Identifier: Apache-2.0

/**
 * The lens record's check (#809), a catalogue lens written as a record, and a request's values merged over a lens's own record (#810).
 * Its own module: `simulateCapture` loads it on demand (`catalogueLens` in `generic-lens-capture.ts`) only with `lens.catalogue.record`,
 * `.values` or `.bokeh`, so a capture with a catalogue id alone does not carry it. The capture passes it the catalogue's functions it
 * needs, so this chunk imports nothing from the capture's catalogue chunk.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { rejectUnknownFields, requireInputKeys, requireInputObject } from "../core/record-validation.js";
import { checkFieldRanges, type FieldRange } from "../sensor/sensor-characteristics.js";
import { resolveGenericLensRecordFor, type GenericLensCharacterValues, type GenericLensRecord, type ResolvedGenericLens } from "./generic-lens-record.js";
import { catalogueRecord } from "./generic-lens-catalogue-record.js";

/**
 * #809: the numeric ranges of a lens record's fields, [minimum, maximum], by path. Design bounds, not measurements: each holds every
 * catalogue lens with room to spare (its largest aberration is 1.2 waves, its lateral color 0.0006, its close-focus factor 0.5, its
 * f-numbers f/1.2–f/32) and keeps the models valid: the vignetting E = (1 − bρ²)² positive and the distortion monotonic out to the
 * profiles' reach, the breathing scale positive, and the PSF builder's transform within its 2048 limit with every aberration and color
 * term at its maximum at minimum focus (checked at 1, 2 and 6 µm pitch, f/0.7 and f/1.4, in test/generic-lens-record.test.ts). Large
 * values on fine pitches leave energy outside the PSF's 12-site window, as the slow consumer telephotos already do (up to 59 % for
 * PV 800 9 wide open at 2 µm); the capture reports that fraction. The natural and optical vignetting together may not exceed 2.5 stops.
 */
export const GENERIC_LENS_RECORD_RANGES = /* @__PURE__ */ Object.freeze({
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
 * Refusals are `InvalidConfigurationError`s naming the field. Returns the record.
 */
export function parseGenericLensRecord(value: unknown, path = "record"): GenericLensRecord {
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
  const keys = Object.keys(SCHEMA).filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes(".")).map((k) => k.slice(prefix.length));
  rejectUnknownFields(record, keys, path);
  for (const key of keys) {
    const child = record[key];
    if (SCHEMA[prefix + key] === 0 && typeof child === "object" && child !== null) knownFields(child as Record<string, unknown>, prefix + key + ".", path + "." + key);
  }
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
 * @internal #810: `values` and `bokeh` (a {@link GenericLensValues}) merged over `base` and checked once as a record (refusals name
 * `path` + ".values.<field>" or ".bokeh.<field>"). An undefined field keeps the lens's own value. Returns the merged record and the
 * paths of the values given ("values.comaWaves", "bokeh.blades.count", "bokeh.catsEye"), in the order given.
 */
export function mergeGenericLensValues(base: GenericLensRecord, values: unknown, bokeh: unknown, path: string): { record: GenericLensRecord; given: string[] } {
  const given: string[] = [];
  const pick = (value: unknown, at: string): Record<string, unknown> => {
    if (value === undefined) return {};
    requireInputObject(value, path + "." + at);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object)) if ((value as Record<string, unknown>)[key] !== undefined) {
      out[key] = (value as Record<string, unknown>)[key];
      if (at + "." + key !== "bokeh.blades") given.push(at + "." + key);
    }
    return out;
  };
  const v = pick(values, "values"), b = pick(bokeh, "bokeh"), blades = pick(b.blades, "bokeh.blades");
  const record = parseGenericLensRecord({ ...base, values: { ...base.values, ...v }, bokeh: { ...base.bokeh, ...b, blades: { ...base.bokeh.blades, ...blades } } }, path);
  return { record, given };
}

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

/**
 * @internal #809: a caller's record resolved: the same lens with only the model evidence (its values are the caller's, not Photivra's
 * choices; a resolved lens carries `GENERIC_LENS_EVIDENCE`, whose first entry is Photivra's choice of values) and a first limitation that says so. Every other field, and so every rendered value, is the resolution's.
 */
export function callerLensRecord(lens: ResolvedGenericLens): ResolvedGenericLens {
  return Object.freeze({ ...lens, evidence: Object.freeze(lens.evidence.slice(1)),
    limitations: Object.freeze(["A caller's lens record: the caller's values through the catalogue's generic models.", ...lens.limitations.slice(1)]) });
}

/**
 * #809: a catalogue lens as a lens record: its basics, its set's baseline times its adjustments (the distortion signed), and its set's
 * bokeh rule (9 blades at curvature 0.7 for the professional set, 7 at 0.3 otherwise, open to a circle at the widest aperture; the cat's
 * eye on the f/2-or-faster rectilinear wides and normals of at most 50 mm equivalent). Passed back to `resolveGenericLens` (or
 * `lens.catalogue`), it resolves and renders as the id does. A domain error names the ids for an unknown one.
 */
export function resolveGenericLensRecord(lensId: string): GenericLensRecord {
  return asLensRecord(catalogueRecord(lensId));
}
/** The record fields of a catalogue entry with its record's values (`catalogueRecord`): without `adjustments`, `fisheyeImage` null when absent. */
function asLensRecord(r: GenericLensRecord): GenericLensRecord {
  return { lensId: r.lensId, name: r.name, set: r.set, kind: r.kind, equivalentFocalLengthMm: r.equivalentFocalLengthMm, widestFNumber: r.widestFNumber,
    narrowestFNumber: r.narrowestFNumber, maximumMagnification: r.maximumMagnification, projection: r.projection, fisheyeImage: r.fisheyeImage ?? null, values: r.values,
    bokeh: r.bokeh, note: r.note, summary: r.summary };
}

type Area = { widthMm: number; heightMm: number };
/** @internal #810: a checked lens: its resolution on a sensor at an f-number and focus distance, and whose values it renders. */
export interface CheckedGenericLens {
  resolve(area: Area, fNumber?: unknown, focusDistanceM?: unknown): ResolvedGenericLens;
  /** null: the catalogue lens's own values; "record": a caller's record; else the paths of the request's values ("values.comaWaves", ...). */
  readonly given: readonly string[] | "record" | null;
}

/**
 * @internal #809, #810: the lens of `id` (a catalogue id) with `values` and `bokeh` merged over its record (`resolveGenericLensRecord`), or
 * the caller's `record`; checked once (refusals name `path`: `path.values.<field>`, `path.bokeh.<field>`, `path.record.<field>`). The values
 * go with an id only (a record carries its own). With `render` (a capture or a view), a `values.ghostFraction` other than the lens's own is
 * refused: ghosts are reported numbers, rendered on no path (the lens's own value passed back is accepted, so its whole record can be). `entryOf` and `resolveFor` are `catalogueRecord` and `resolveGenericLensRecordFor`, passed by the capture so
 * that this chunk imports nothing from its catalogue chunk.
 */
export function checkedGenericLens(id: unknown, record: unknown, values: unknown, bokeh: unknown, path: string, render: boolean,
  entryOf: (id: unknown) => GenericLensRecord, resolveFor: typeof resolveGenericLensRecordFor): CheckedGenericLens {
  if (record !== undefined) {
    if (values !== undefined || bokeh !== undefined) throw new InvalidConfigurationError(path + ".values and .bokeh change a catalogue lens (an id); a record gives its own.");
    const lens = parseGenericLensRecord(record, path + ".record");
    return { resolve: (area, fNumber, focus) => callerLensRecord(resolveFor(lens, area, fNumber, focus)), given: "record" };
  }
  const base = asLensRecord(entryOf(id)), { record: lens, given } = mergeGenericLensValues(base, values, bokeh, path);
  if (render && lens.values.ghostFraction !== base.values.ghostFraction)
    throw new InvalidConfigurationError(path + ".values.ghostFraction is not rendered on any path (ghosts are reported numbers only). Omit it, or give the lens's own.");
  return { resolve: !given.length ? (area, fNumber, focus): ResolvedGenericLens => resolveFor(lens, area, fNumber, focus) : (area, fNumber, focus): ResolvedGenericLens => {
    const resolved = resolveFor(lens, area, fNumber, focus);
    return Object.freeze({ ...resolved, limitations: Object.freeze(["A catalogue lens with the caller's values for " + given.join(", ") +
      "; its other values are Photivra's choices, not measurements.", ...resolved.limitations.slice(1)]) });
  }, given: given.length ? given : null };
}
