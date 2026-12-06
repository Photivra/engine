# equipment/generic-lens-record.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## GENERIC_LENS_RECORD_RANGES

#809: the numeric ranges of a lens record's fields, [minimum, maximum], by path. Design bounds, not measurements: each holds every
catalogue lens with room to spare (its largest aberration is 1.2 waves, its lateral color 0.0006, its close-focus factor 0.5, its
f-numbers f/1.2–f/32) and keeps the models valid: the vignetting E = (1 − bρ²)² positive and the distortion monotonic out to the
profiles' reach, the breathing scale positive, and the PSF builder's transform within its 2048 limit with every aberration and color
term at its maximum at minimum focus (checked at 1, 2 and 6 µm pitch, f/0.7 and f/1.4, in test/generic-lens-record.test.ts). Large
values on fine pitches leave energy outside the PSF's 12-site window, as the slow consumer telephotos already do (up to 59 % for
PV 800 9 wide open at 2 µm); the capture reports that fraction. The natural and optical vignetting together may not exceed 2.5 stops.

```ts
GENERIC_LENS_RECORD_RANGES = Object.freeze({
  equivalentFocalLengthMm: [1, 4000], widestFNumber: [0.7, 32], narrowestFNumber: [0.7, 32], maximumMagnification: [0.01, 1],
  "values.sphericalWaves": [0, 2], "values.comaWaves": [0, 2], "values.astigmatismWaves": [0, 2], "values.fieldCurvatureWaves": [0, 2], "values.axialColorWaves": [0, 2],
  "values.lateralColorFraction": [0, 0.001], "values.distortionMagnitude": [-0.1, 0.1], "values.naturalVignettingStops": [0, 2.5], "values.opticalVignettingStops": [0, 2.5],
  "values.veilingGlareFraction": [0, 1], "values.ghostFraction": [0, 1], "values.breathingFraction": [-0.5, 0.5], "values.focusScatterDepthOfFocusFraction": [0, 5],
  "values.closeFocusFactor": [0, 1], "bokeh.blades.count": [3, 32], "bokeh.blades.curvature": [0, 1], "bokeh.blades.circularAtOrBelowFNumber": [0.5, 128]
} as const satisfies Readonly<Record<string, readonly [number, number]>>)
```

## GenericLensCharacter

A catalogue lens's or a lens record's character resolved for a sensor, an f-number and a focus distance. Aberrations in waves at 550 nm.

```ts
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
```

## GenericLensCharacterValues

The character of a set, at each lens's widest aperture. Aberrations are in waves at 550 nm at the frame corner.

```ts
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
```

## GenericLensFocusError

The exact contract is declared below; use the domain guide for assumptions and staged integration.

```ts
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
```

## GenericLensKind

The exact contract is declared below; use the domain guide for assumptions and staged integration.

```ts
export type GenericLensKind = "standard" | "macro" | "fisheye";
```

## GenericLensRecord

#809: a whole lens as a record: the catalogue's basics, its character values and its bokeh, every field required. A catalogue
lens as a record is `resolveGenericLensRecord(id)`; a record passed back resolves and renders as its id does. The ranges are
{@link GENERIC_LENS_RECORD_RANGES}; see docs/LENS_CATALOGUE.md, "Lens records".

```ts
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
```

## GenericLensSet

#554: "phone", the three fixed lenses of a phone sensor profile (`sensor.profile` with `fixedLenses: "phone"`).

```ts
export type GenericLensSet = "professional" | "consumer" | "phone";
```

## parseGenericLensRecord

The lens record checked strictly (#809): every field present, no unknown field, each value in its range
({@link GENERIC_LENS_RECORD_RANGES}), a whole blade count, the widest f-number no larger than the narrowest, `kind` "fisheye" and a
`fisheyeImage` exactly with the fisheye projection, at most 2.5 stops of vignetting in all, and a cat's eye only on a rectilinear lens with
at most 1.35 stops of optical vignetting.
Refusals are `InvalidConfigurationError`s naming the field. Returns the record.

```ts
export function parseGenericLensRecord(value: unknown, path = "record"): GenericLensRecord;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## ResolvedGenericLens

The exact contract is declared below; use the domain guide for assumptions and staged integration.

```ts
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
```

## resolveGenericLensFromRecord

#809: resolves a caller's lens record as `resolveGenericLens` resolves a catalogue id, without the catalogue's data (a bundle that
calls only this does not carry the 33 entries). `resolveGenericLens({ record, ... })` gives the same result.

```ts
export function resolveGenericLensFromRecord(input: ResolveGenericLensFromRecordInput): ResolvedGenericLens;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## ResolveGenericLensFromRecordInput

The input of {@link resolveGenericLensFromRecord}: a lens record in place of `resolveGenericLens`'s `lensId`.

```ts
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
```
