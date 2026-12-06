# equipment/generic-lens-catalogue-data.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## GENERIC_LENS_CATALOGUE

The 33 lenses: 17 professional, 13 consumer and (#554) 3 phone lenses, each set by focal length.

```ts
GENERIC_LENS_CATALOGUE: readonly GenericLensCatalogueEntry[] = Object.freeze([...PRO.map((row) => entry("professional", row)),
  ...CONSUMER.map((row) => entry("consumer", row)), ...PHONE.map((row) => entry("phone", row))])
```

## GENERIC_LENS_IDS

The catalogue ids, in catalogue order.

```ts
GENERIC_LENS_IDS: readonly string[] = Object.freeze(GENERIC_LENS_CATALOGUE.map((lens) => lens.lensId))
```

## GENERIC_LENS_SET_BASELINES

The set baselines (owner's table, #549), each lens's starting point before its adjustments.

```ts
GENERIC_LENS_SET_BASELINES: Readonly<Record<GenericLensSet, Readonly<GenericLensCharacterValues>>> = Object.freeze({
  professional: Object.freeze({ sphericalWaves: 0.25, comaWaves: 0.35, astigmatismWaves: 0.3, fieldCurvatureWaves: 0.15, axialColorWaves: 0.15,
    lateralColorFraction: 0.00008, distortionMagnitude: 0.01, naturalVignettingStops: 0.4, opticalVignettingStops: 0.6, veilingGlareFraction: 0.005, ghostFraction: 0.002,
    breathingFraction: -0.03, focusScatterDepthOfFocusFraction: 0.1, closeFocusFactor: 0.15 }),
  consumer: Object.freeze({ sphericalWaves: 0.5, comaWaves: 1.0, astigmatismWaves: 0.8, fieldCurvatureWaves: 0.45, axialColorWaves: 0.4,
    lateralColorFraction: 0.0003, distortionMagnitude: 0.03, naturalVignettingStops: 0.7, opticalVignettingStops: 1.1, veilingGlareFraction: 0.02, ghostFraction: 0.008,
    breathingFraction: -0.08, focusScatterDepthOfFocusFraction: 0.3, closeFocusFactor: 0.5 }),
  // #554: design values (docs/LENS_CATALOGUE.md, "Phone lenses"): the consumer baseline with the stronger fall-off, flare and distortion
  // (corrected in software on phones) of small fixed-aperture phone lenses, and no optical-vignetting change (the aperture is fixed).
  phone: Object.freeze({ sphericalWaves: 0.5, comaWaves: 1.0, astigmatismWaves: 0.8, fieldCurvatureWaves: 0.5, axialColorWaves: 0.3,
    lateralColorFraction: 0.0004, distortionMagnitude: 0.03, naturalVignettingStops: 1.2, opticalVignettingStops: 0.5, veilingGlareFraction: 0.03, ghostFraction: 0.01,
    breathingFraction: -0.05, focusScatterDepthOfFocusFraction: 0.3, closeFocusFactor: 0.5 })
})
```

## GenericLensAdjustments

Per-lens multipliers of the set baseline (missing: 1). `distortion` is signed and required: −1 barrel, +1 pincushion at the baseline.

```ts
export type GenericLensAdjustments = { distortion: number } & Partial<Record<"spherical" | "coma" | "astigmatism" | "fieldCurvature" | "axialColor" | "lateralColor" |
  "vignetting" | "strayLight" | "breathing" | "focusScatter" | "closeFocus", number>>;
```

## GenericLensCatalogueEntry

The exact contract is declared below; use the domain guide for assumptions and staged integration.

```ts
export interface GenericLensCatalogueEntry {
  /** Catalogue id, for example "pv-50-1.2-pro". */
  lensId: string;
  /** Display name, for example "PV 50 1.2 Pro". */
  name: string;
  set: GenericLensSet;
  kind: GenericLensKind;
  /** Full-frame-equivalent focal length (36 × 24 mm reference). */
  equivalentFocalLengthMm: number;
  widestFNumber: number;
  narrowestFNumber: number;
  /** Largest magnification: 0.15 (the generic rule) or 1 for the professional macro. */
  maximumMagnification: number;
  projection: LensProjectionModel;
  /** Fisheyes only: a circular image inside the frame, or one that fills it. */
  fisheyeImage?: "circular" | "full-frame";
  adjustments: Readonly<GenericLensAdjustments>;
  /** Why this lens departs from its set's baseline. */
  note: string;
  /**
   * A short plain-English summary of the lens's character (at most 40 characters, US spelling), written from its adjustments and
   * `note`, for lists and pickers. It describes the lens's sharpness, color, distortion and falloff, not its bokeh (the same rule for every lens of a set).
   */
  summary: string;
}
```
