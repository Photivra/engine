// SPDX-License-Identifier: Apache-2.0

/**
 * A lens record (#809): a whole lens described by the catalogue's fields, checked strictly as `sensor.profile` is
 * (`sensor-profile-record.ts`), and the resolution of a record for a sensor, an f-number and a focus distance. This module
 * imports none of the catalogue's data: a catalogue id resolves to a record (`resolveGenericLensRecord`, in
 * `generic-lens-catalogue.ts`) and then takes the same path, so a catalogue lens and a caller's record are one code path, and a
 * caller that resolves only its own records (`resolveGenericLensFromRecord`) does not carry the 33 entries or the set baselines.
 * The models are the catalogue's (see `generic-lens-catalogue.ts` and docs/LENS_CATALOGUE.md): every value is an approximation.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { InvalidScientificInputError, InvalidScientificResultError } from "../core/validation.js";
import { rejectUnknownFields, requireInputKeys, requireInputObject } from "../core/record-validation.js";
import type { EvidenceProvenance } from "../core/evidence-provenance.js";
import { calculateEquivalentFocalLength35Mm } from "../camera/equivalent-focal-length.js";
import type { LensProjectionModel } from "../camera/lens-projection.js";
import type { RadialDistortionProfile } from "../optics/radial-distortion.js";
import type { IlluminationVignettingProfile } from "../optics/illumination-vignetting.js";
import type { DefocusBokehOptions } from "../optics/defocus-bokeh-kernel.js";
import { portableAsin } from "../core/portable-math.js";
import { checkFieldRanges, type FieldRange } from "../sensor/sensor-characteristics.js";
import { GENERIC_PRIME_MINIMUM_FOCUS, GENERIC_PRIME_THIRD_STOP_F_NUMBERS } from "./generic-prime-lenses.js";
import { createDeterministicUniformStream, deriveNativeSiteStreamSeedUint32, sampleDeterministicStandardNormal } from "../sensor/stochastic-seed.js";

/** #554: "phone", the three fixed lenses of a phone sensor profile (`sensor.profile` with `fixedLenses: "phone"`). */
export type GenericLensSet = "professional" | "consumer" | "phone";
export type GenericLensKind = "standard" | "macro" | "fisheye";

/** The character of a set, at each lens's widest aperture. Aberrations are in waves at 550 nm at the frame corner. */
export interface GenericLensCharacterValues {
  /** Spherical aberration W040 (balanced by W020 = −W040): centre sharpness. */
  sphericalWaves: number;
  /** Coma W131 at H = 1: the comet-shaped point images of night photography. */
  comaWaves: number;
  /** Astigmatism W222 at H = 1: edge and corner sharpness. */
  astigmatismWaves: number;
  /** Field curvature W220 at H = 1: edge and corner sharpness. */
  fieldCurvatureWaves: number;
  /** Axial colour: the F-to-C difference of the defocus W020, waves at 550 nm. */
  axialColorWaves: number;
  /** Lateral colour: the F-to-C difference of the image radius at the corner, as a fraction of the half-diagonal. */
  lateralColorFraction: number;
  /**
   * Corner distortion magnitude |k1| (fraction); each lens gives the sign (barrel −, pincushion +). In a lens record
   * ({@link GenericLensRecord}) it is the signed corner k1 itself.
   */
  distortionMagnitude: number;
  /** Corner fall-off in stops that stays when stopped down (natural vignetting). */
  naturalVignettingStops: number;
  /** Extra corner fall-off in stops at the widest aperture (optical vignetting); gone four stops down (N = 4·N0). */
  opticalVignettingStops: number;
  /** Veiling glare: the fraction of the image's mean irradiance spread as a uniform veil. */
  veilingGlareFraction: number;
  /** Peak ghost power as a fraction of a bright source's power on the axis. */
  ghostFraction: number;
  /** Field-of-view change between infinity and minimum focus as a fraction (negative: narrower), beyond thin-lens unit focusing. */
  breathingFraction: number;
  /** Standard deviation of the autofocus error as a fraction of the depth of focus 2·N·c. */
  focusScatterDepthOfFocusFraction: number;
  /** c in the close-focus factor 1 + c·m/m_max. */
  closeFocusFactor: number;
}

/**
 * #809: a whole lens as a record: the catalogue's basics, its character values and its bokeh, every field required. A catalogue
 * lens as a record is `resolveGenericLensRecord(id)`; a record passed back resolves and renders as its id does. The ranges are
 * {@link GENERIC_LENS_RECORD_RANGES}; see docs/LENS_CATALOGUE.md, "Lens records".
 */
export interface GenericLensRecord {
  /** A public opaque id: a letter or digit, then letters, digits, ".", "_", ":" or "-", at most 100 characters. */
  lensId: string;
  /** Display name, 1–400 characters. */
  name: string;
  /** The set label. "phone" pairs the lens with a phone sensor profile (`fixedLenses: "phone"`), which takes only phone lenses; otherwise a label. */
  set: GenericLensSet;
  /** "fisheye" exactly when `projection` is the equisolid fisheye. */
  kind: GenericLensKind;
  /** Full-frame-equivalent focal length (36 × 24 mm reference), mm: the physical focal length is this ÷ the sensor's crop factor. */
  equivalentFocalLengthMm: number;
  widestFNumber: number;
  narrowestFNumber: number;
  /** Largest magnification: minimum focus is max(0.10 m, f·(1 + 1/m)). */
  maximumMagnification: number;
  projection: "rectilinear" | "fisheye-equisolid-angle";
  /** Fisheyes: a circular image inside the frame, or one that fills it; null for a rectilinear lens. */
  fisheyeImage: "circular" | "full-frame" | null;
  /** The character at the widest aperture and infinity focus; `distortionMagnitude` is the signed corner k1 (negative: barrel). */
  values: GenericLensCharacterValues;
  /**
   * The bokeh (#567): rounded blades (`lens.defocus.blades`' meaning: the count, the roundness κ, and the f-number at or below which
   * the opening is a circle), and whether the lens has the catalogue's cat's eye (one clipping circle of the widest pupil's radius
   * whose shift leaves 2^−s_o of the pupil open at the frame corner wide open, s_o the optical vignetting; rectilinear lenses only).
   */
  bokeh: { blades: { count: number; curvature: number; circularAtOrBelowFNumber: number }; catsEye: boolean };
  /** Why the lens has its character, 1–400 characters. */
  note: string;
  /** A short summary for lists and pickers, 1–40 characters. */
  summary: string;
}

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

/** A catalogue lens's or a lens record's character resolved for a sensor, an f-number and a focus distance. Aberrations in waves at 550 nm. */
export interface GenericLensCharacter {
  fNumber: number;
  focusDistanceM: number | null;
  /** Thin-lens magnification at the focus distance (0 at infinity). */
  magnification: number;
  /** 1 + c·m/m_max. */
  closeFocusGain: number;
  /** Pupil-radius ratio N0/N. */
  pupilScale: number;
  /** Resolved Seidel coefficients at the frame corner (H = 1), waves at 550 nm; `balancingDefocusWaves` = −spherical. */
  aberrations: { sphericalWaves: number; balancingDefocusWaves: number; comaWaves: number; astigmatismWaves: number; fieldCurvatureWaves: number; axialColorWaves: number };
  /** Lateral colour: F-to-C image-radius difference at the corner, fraction of the half-diagonal and micrometres on this sensor. */
  lateralColor: { fraction: number; cornerMicrometers: number };
  /** Radial distortion profile (normalised to the half-diagonal, valid to 1.25 of it, beyond the corner) and its corner value (fraction; negative = barrel). */
  distortion: { profile: RadialDistortionProfile; corner: number };
  /** Relative illumination profile (normalised to the half-diagonal, valid to 1.25 of it) and the corner fall-off in stops. */
  vignetting: { profile: IlluminationVignettingProfile; cornerStops: number };
  strayLight: { veilingGlareFraction: number; ghostFraction: number };
  /** Field-of-view change at this focus and at minimum focus, beyond thin-lens unit focusing (fraction, negative = narrower). */
  breathing: { fieldOfViewChange: number; atMinimumFocus: number };
  /** Standard deviation of the autofocus error as a fraction of the depth of focus 2·N·c. */
  focusScatterDepthOfFocusFraction: number;
  /**
   * Bokeh character (#567) at this f-number, focus and sensor, as the options of `lens.defocus` and `calculateDefocusBokehKernel`
   * (#553): blades, the resolved W040 as `sphericalAberration` (µm at this f-number) and, for fast wides and normals, `catsEye`.
   */
  bokeh: DefocusBokehOptions;
}

export interface ResolvedGenericLens {
  lensId: string;
  name: string;
  set: GenericLensSet;
  kind: GenericLensKind;
  equivalentFocalLengthMm: number;
  /** Physical focal length on this sensor: equivalent ÷ crop factor. */
  focalLengthMm: number;
  cropFactor35Mm: number;
  /** Half-diagonal of the sensor, mm: field height H = 1 and ρ = 1 of the profiles. */
  halfDiagonalMm: number;
  widestFNumber: number;
  narrowestFNumber: number;
  /** Marked third-stop f-numbers within the range. */
  fNumbers: readonly number[];
  /** max(0.10 m, f·(1 + 1/m_max)), metres from the lens (thin lens). */
  minimumFocusDistanceM: number;
  maximumMagnification: number;
  projection: LensProjectionModel;
  fisheyeImage: "circular" | "full-frame" | null;
  /** Fisheyes: the radius of the 180° image circle on this sensor, 2·f·sin 45° (equisolid), mm. Null otherwise. */
  imageCircleRadiusMm: number | null;
  character: GenericLensCharacter;
  note: string;
  /** The catalogue entry's or the record's `summary`: a short plain-English description of the lens's character (at most 40 characters). */
  summary: string;
  /** A catalogue lens: `GENERIC_LENS_EVIDENCE`. A caller's record: its two model references only (the values are the caller's). */
  evidence: readonly EvidenceProvenance[];
  scientificStatus: "approximation";
  limitations: readonly string[];
}

/** @internal E(ρ) = (1 − bρ²)² with E(1) = 2^−stops, valid to `maximumNormalizedRadius` (which must stay inside the first zero). */
export function genericLensVignettingProfile(cornerStops: number, halfDiagonalMm: number, maximumNormalizedRadius = 1): IlluminationVignettingProfile {
  const b = 1 - 2 ** (-cornerStops / 2);
  return { normalizationRadiusMm: halfDiagonalMm, maximumNormalizedRadius, coefficients: { r2: -2 * b, r4: b * b, r6: 0 } };
}
/** @internal r_d = r(1 + k1 ρ²) normalised to the half-diagonal. */
export function genericLensDistortionProfile(corner: number, halfDiagonalMm: number, maximumNormalizedRadius = 1): RadialDistortionProfile {
  return { normalizationRadiusMm: halfDiagonalMm, maximumNormalizedRadius, coefficients: { k1: corner, k2: 0, k3: 0 } };
}

/**
 * @internal How far the profiles `resolveGenericLens` returns reach, in units of the half-diagonal. A request that reads the scene
 * through them (`simulateCapture`, `simulateDisplayView`) needs them beyond the frame's corner: the outer site centres plus the
 * kernel radius and the query offsets. 1.25 covers a kernel reaching a quarter of the half-diagonal past the corner (on full
 * frame 5.4 mm, beyond the 512-site disc at 6 µm). Every catalogue lens stays valid there: its vignetting E = (1 − bρ²)² keeps
 * bρ² ≤ 0.83 (b ≤ 0.53, the 2.16-stop corner of PV 16 2.8), and its distortion stays monotonic (1 + 3k1ρ² ≥ 0.75 at k1 = −0.045).
 * #809: a lens record's ranges keep both: at 2.5 stops b = 0.58 and bρ² = 0.91; at k1 = −0.1 the barrel reach below is 1.50 and
 * 1 + 3k1ρ² = 0.33 there. Only the operating range grows; the coefficients, and so every value inside the frame, are unchanged.
 */
export const GENERIC_LENS_RESOLVED_PROFILE_REACH = 1.25;
/** The distortion profile's range for that reach: with barrel distortion an image point at ρ_d comes from ρ_d/(1 + k1ρ²), farther out. */
function resolvedDistortionReach(k1: number): number {
  const r = GENERIC_LENS_RESOLVED_PROFILE_REACH;
  return k1 < 0 ? r / (1 + k1 * r * r) * 1.01 : r;
}

/**
 * The centre shift d (pupil radii) of a clipping circle of the pupil's radius that leaves the open fraction `open` of the pupil:
 * the lens of two unit circles, (2/π)(acos(d/2) − (d/2)·√(1 − d²/4)) = open, by bisection (acos u = π/2 − asin u, portable).
 */
function catsEyeShift(open: number): number {
  let low = 0, high = 2;
  for (let k = 0; k < 52; k++) {
    const d = (low + high) / 2, u = d / 2;
    if ((Math.PI / 2 - portableAsin(u) - u * Math.sqrt(1 - u * u)) * 2 / Math.PI > open) low = d; else high = d;
  }
  return (low + high) / 2;
}

/** @internal */
export function positiveFinite(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new InvalidScientificInputError(name + " must be a positive finite number.");
  return value;
}

/**
 * @internal #809: the one resolution of a lens: a checked record (a catalogue id's from `resolveGenericLensRecord`, or a caller's from
 * {@link parseGenericLensRecord}) on a sensor of `widthMm` × `heightMm` (checked positive), at an f-number and focus distance
 * (undefined: the widest aperture, infinity), each checked here. The evidence and limitations are the catalogue's; a caller's record
 * takes {@link callerLensRecord}'s.
 */
export function resolveGenericLensRecordFor(lens: GenericLensRecord, area: { widthMm: number; heightMm: number }, fNumberInput: unknown, focusInput: unknown): ResolvedGenericLens {
  requireInputObject(area, "activeImagingArea");
  const widthMm = positiveFinite(area.widthMm, "activeImagingArea.widthMm"), heightMm = positiveFinite(area.heightMm, "activeImagingArea.heightMm");
  const crop = calculateEquivalentFocalLength35Mm({ focalLengthMm: 1, activeImagingArea: { widthMm, heightMm } }).value.cropFactor35Mm;
  const focalLengthMm = lens.equivalentFocalLengthMm / crop, f = focalLengthMm / 1000, halfDiagonalMm = Math.hypot(widthMm, heightMm) / 2;
  const minimumFocusDistanceM = Math.max(GENERIC_PRIME_MINIMUM_FOCUS.minimumDistanceM, f * (1 + 1 / lens.maximumMagnification));
  const fNumber = fNumberInput === undefined ? lens.widestFNumber : positiveFinite(fNumberInput, "fNumber");
  if (fNumber < lens.widestFNumber || fNumber > lens.narrowestFNumber)
    throw new InvalidScientificInputError("fNumber " + fNumber + " is outside the " + lens.name + " range f/" + lens.widestFNumber + "–f/" + lens.narrowestFNumber + ".");
  const focusDistanceM = focusInput === undefined ? null : positiveFinite(focusInput, "focusDistanceM");
  if (focusDistanceM !== null && focusDistanceM < minimumFocusDistanceM)
    throw new InvalidScientificInputError("focusDistanceM " + focusDistanceM + " m is closer than the " + lens.name + " minimum focus distance " + minimumFocusDistanceM + " m.");
  const values = lens.values, blades = lens.bokeh.blades, maximumMagnification = f / (minimumFocusDistanceM - f);
  const magnification = focusDistanceM === null ? 0 : f / (focusDistanceM - f), closeness = Math.min(1, magnification / maximumMagnification);
  const closeFocusGain = 1 + values.closeFocusFactor * closeness, a = lens.widestFNumber / fNumber, spherical = values.sphericalWaves * a ** 4 * closeFocusGain;
  const cornerStops = values.naturalVignettingStops + values.opticalVignettingStops * Math.min(1, Math.max(0, 1 - Math.log2(fNumber / lens.widestFNumber) / 2));
  // #567: the cat's eye, resolved on this sensor (see generic-lens-catalogue.ts's module comment).
  const pupilMm = focalLengthMm / lens.widestFNumber / 2;
  const bokeh: DefocusBokehOptions = { blades: { count: blades.count, firstBladeEdgeAngleDegrees: 0, curvature: blades.curvature, circularAtOrBelowFNumber: blades.circularAtOrBelowFNumber },
    sphericalAberration: { w040Micrometers: spherical * 0.55, atFNumber: fNumber },
    ...(lens.bokeh.catsEye ? { catsEye: { apertures: [{ radiusMm: pupilMm,
      shiftPerTanFieldMm: catsEyeShift(2 ** -values.opticalVignettingStops) * pupilMm * focalLengthMm / halfDiagonalMm }] } } : {}) };
  const character: GenericLensCharacter = { fNumber, focusDistanceM, magnification, closeFocusGain, pupilScale: a,
    aberrations: { sphericalWaves: spherical, balancingDefocusWaves: -spherical,
      comaWaves: values.comaWaves * a ** 3 * closeFocusGain, astigmatismWaves: values.astigmatismWaves * a * a * closeFocusGain,
      fieldCurvatureWaves: values.fieldCurvatureWaves * a * a * closeFocusGain, axialColorWaves: values.axialColorWaves * a * a * closeFocusGain },
    lateralColor: { fraction: values.lateralColorFraction, cornerMicrometers: values.lateralColorFraction * halfDiagonalMm * 1000 },
    distortion: { profile: genericLensDistortionProfile(values.distortionMagnitude, halfDiagonalMm, resolvedDistortionReach(values.distortionMagnitude)), corner: values.distortionMagnitude },
    vignetting: { profile: genericLensVignettingProfile(cornerStops, halfDiagonalMm, GENERIC_LENS_RESOLVED_PROFILE_REACH), cornerStops },
    strayLight: { veilingGlareFraction: values.veilingGlareFraction, ghostFraction: values.ghostFraction },
    breathing: { fieldOfViewChange: values.breathingFraction * closeness, atMinimumFocus: values.breathingFraction },
    focusScatterDepthOfFocusFraction: values.focusScatterDepthOfFocusFraction, bokeh };
  return Object.freeze({ lensId: lens.lensId, name: lens.name, set: lens.set, kind: lens.kind, equivalentFocalLengthMm: lens.equivalentFocalLengthMm, focalLengthMm,
    cropFactor35Mm: crop, halfDiagonalMm, widestFNumber: lens.widestFNumber, narrowestFNumber: lens.narrowestFNumber,
    fNumbers: Object.freeze(GENERIC_PRIME_THIRD_STOP_F_NUMBERS.filter((n) => n >= lens.widestFNumber && n <= lens.narrowestFNumber)),
    minimumFocusDistanceM, maximumMagnification, projection: lens.projection, fisheyeImage: lens.fisheyeImage ?? null,
    imageCircleRadiusMm: lens.kind === "fisheye" ? 2 * focalLengthMm * Math.SQRT1_2 : null, character, note: lens.note, summary: lens.summary, evidence: GENERIC_LENS_EVIDENCE,
    scientificStatus: "approximation" as const, limitations: Object.freeze([
      "A generic Photivra lens, not a real product: every coefficient is a Photivra choice that reproduces typical behaviour of its class, not a measurement.",
      "Primary (Seidel) aberrations only, scaled with the pupil radius and a generic close-focus factor; no higher-order terms, no zoom or focus-group design.",
      "Focal length, close focus and magnification are thin-lens values; the lens design is scaled to the sensor by the crop factor with its wavefront error in waves kept.",
      "Flare, focus breathing and focus scatter render in simulateCapture only on request (lens.catalogue.flare, .breathing, lens.focusScatter); ghosts are reported numbers."]) });
}

/** Where the catalogue's numbers come from: Photivra's own choices, guided by openly published descriptions of lens behaviour. A caller's record has the last two. */
export const GENERIC_LENS_EVIDENCE: readonly EvidenceProvenance[] = /* @__PURE__ */ Object.freeze([
  /* @__PURE__ */ Object.freeze({ sourceOrigin: "photivra" as const, sourceReference: "photivra:generic-lens-catalogue:549", reuseStatus: "photivra-owned" as const,
    note: "Coefficients chosen by Photivra (#549); not measured, not modelled on any product." }),
  /* @__PURE__ */ Object.freeze({ sourceOrigin: "third-party" as const, sourceReference: "Wyant & Creath 1992, Basic Wavefront Aberration Theory for Optical Metrology, Applied Optics and Optical Engineering XI ch. 1 (free author copy)",
    reuseStatus: "factual-reference-only" as const, note: "Seidel wave-aberration expansion, pupil scaling and balanced spherical aberration; no data reproduced." }),
  /* @__PURE__ */ Object.freeze({ sourceOrigin: "third-party" as const, sourceReference: "Wikipedia: Vignetting; Distortion (optics); Chromatic aberration; Coma (optics); Lens flare; Focus breathing",
    reuseStatus: "factual-reference-only" as const, note: "Qualitative descriptions of how these effects vary with lens class and aperture; no data reproduced." })
]);

/**
 * @internal #809: a caller's record resolved: the same lens with only the model evidence (its values are the caller's, not Photivra's
 * choices) and a first limitation that says so. Every other field, and so every rendered value, is the resolution's.
 */
export function callerLensRecord(lens: ResolvedGenericLens): ResolvedGenericLens {
  return Object.freeze({ ...lens, evidence: Object.freeze(GENERIC_LENS_EVIDENCE.slice(1)),
    limitations: Object.freeze(["A caller's lens record: the caller's values through the catalogue's generic models.", ...lens.limitations.slice(1)]) });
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

export interface GenericLensFocusError {
  lensId: string;
  /** The intended and the sampled focus distance, m (the sampled one held within minimum focus and a far limit). */
  intendedFocusDistanceM: number;
  focusDistanceM: number;
  /** The standard normal draw z and the image-side focus error z·σ·2Nc, µm (positive: a longer image distance, so focused nearer). */
  standardNormal: number;
  imageSideErrorMicrometers: number;
  /** σ (fraction of the depth of focus) and the depth of focus 2·N·c, µm. */
  depthOfFocusFraction: number;
  depthOfFocusMicrometers: number;
  /** True when the sampled image distance was held at the minimum-focus or the far (1000 m) limit. */
  held: "minimum-focus" | "far-limit" | null;
  scientificStatus: "approximation";
}

/** Stream id of the focus-scatter draw ("FOCS"), kept apart from the sensor noise streams 0 and 1. */
const FOCUS_SCATTER_STREAM_ID = 0x464f4353;
/** The far limit of a sampled focus distance, m. */
const FOCUS_SCATTER_FAR_LIMIT_M = 1000;

function uint32(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new InvalidScientificInputError(name + " must be a uint32 integer.");
  return value;
}

/**
 * @internal #809: the focus error of `simulateGenericLensFocusError` for a lens already resolved at the f-number and the intended
 * focus distance (see that function for the model). `shotIndex` and `circleOfConfusionMm` undefined take their defaults.
 */
export function genericLensFocusErrorFor(lens: ResolvedGenericLens, seedInput: unknown, shotInput: unknown, circleInput: unknown): GenericLensFocusError {
  const intendedFocusDistanceM = lens.character.focusDistanceM!;
  const seed = uint32(seedInput, "seed"), shot = shotInput === undefined ? 0 : uint32(shotInput, "shotIndex");
  const c = circleInput === undefined ? 2 * lens.halfDiagonalMm / 1500 : positiveFinite(circleInput, "circleOfConfusionMm");
  const z = sampleDeterministicStandardNormal(createDeterministicUniformStream(deriveNativeSiteStreamSeedUint32(seed, shot, FOCUS_SCATTER_STREAM_ID)));
  const sigma = lens.character.focusScatterDepthOfFocusFraction, depthOfFocusMm = 2 * lens.character.fNumber * c, errorMm = z * sigma * depthOfFocusMm;
  const f = lens.focalLengthMm, imageDistance = (d: number): number => 1 / (1 / f - 1 / (d * 1000));
  const nearest = imageDistance(lens.minimumFocusDistanceM), farthest = imageDistance(FOCUS_SCATTER_FAR_LIMIT_M);
  const imageSideErrorMicrometers = errorMm * 1000, depthOfFocusMicrometers = depthOfFocusMm * 1000;
  // #687: a huge circle of confusion overflows the depth of focus; never return an infinite error.
  if (!Number.isFinite(imageSideErrorMicrometers) || !Number.isFinite(depthOfFocusMicrometers)) {
    throw new InvalidScientificResultError("circleOfConfusionMm gives a non-finite focus error.");
  }
  const v = imageDistance(intendedFocusDistanceM) + errorMm, held = v > nearest ? "minimum-focus" as const : v < farthest ? "far-limit" as const : null;
  const vHeld = Math.min(nearest, Math.max(farthest, v));
  const focusDistanceM = held === "minimum-focus" ? lens.minimumFocusDistanceM : held === "far-limit" ? FOCUS_SCATTER_FAR_LIMIT_M : 1 / (1 / f - 1 / vHeld) / 1000;
  return Object.freeze({ lensId: lens.lensId, intendedFocusDistanceM, focusDistanceM, standardNormal: z, imageSideErrorMicrometers,
    depthOfFocusFraction: sigma, depthOfFocusMicrometers, held, scientificStatus: "approximation" as const });
}
