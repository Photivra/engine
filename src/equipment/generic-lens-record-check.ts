// SPDX-License-Identifier: Apache-2.0

/**
 * The lens record's check (#809): its field ranges and `parseGenericLensRecord`, in a module of their own (2.30.0, group W) so that
 * `simulateCapture` loads them with the opt-in kit only when `lens.catalogue.record` is given; a capture with a catalogue id never
 * carries the parser. Re-exported unchanged from `generic-lens-record.ts` and the package root.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { rejectUnknownFields, requireInputObject } from "../core/record-validation.js";
import { checkFieldRanges, type FieldRange } from "../sensor/sensor-characteristics.js";
import type { GenericLensRecord } from "./generic-lens-record.js";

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
