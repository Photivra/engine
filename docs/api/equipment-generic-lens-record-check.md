# equipment/generic-lens-record-check.ts public contracts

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

## resolveGenericLensRecord

#809: a catalogue lens as a lens record: its basics, its set's baseline times its adjustments (the distortion signed), and its set's
bokeh rule (9 blades at curvature 0.7 for the professional set, 7 at 0.3 otherwise, open to a circle at the widest aperture; the cat's
eye on the f/2-or-faster rectilinear wides and normals of at most 50 mm equivalent). Passed back to `resolveGenericLens` (or
`lens.catalogue`), it resolves and renders as the id does. A domain error names the ids for an unknown one.

```ts
export function resolveGenericLensRecord(lensId: string): GenericLensRecord;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.
