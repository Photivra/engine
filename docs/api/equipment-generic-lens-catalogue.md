# equipment/generic-lens-catalogue.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## resolveGenericLens

Resolves a catalogue lens (or, #809, a lens record) for a sensor: its focal length (equivalent ÷ the diagonal crop factor), f-number
range, close focus and projection, and its character (aberrations, colour, distortion, vignetting, flare, breathing and focus scatter)
at the given f-number and focus distance. Every value is a labelled approximation of a generic lens, not a measured product. A
catalogue id is resolved through its record (`resolveGenericLensRecord`), so an id and its record give the same lens; a caller's
record differs only in `evidence` and the first `limitations` line, which say the values are the caller's.

```ts
export function resolveGenericLens(input: ResolveGenericLensInput): ResolvedGenericLens;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## ResolveGenericLensInput

The exact contract is declared below; use the domain guide for assumptions and staged integration.

```ts
export interface ResolveGenericLensInput {
  /** A catalogue id (`GENERIC_LENS_IDS`). Exactly one of `lensId` and `record`. */
  lensId?: string;
  /** #809: a lens record ({@link GenericLensRecord}, checked by `parseGenericLensRecord`) in place of `lensId`. */
  record?: GenericLensRecord;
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

## simulateGenericLensFocusError

Focus consistency (#549): a seeded, reproducible autofocus error for one shot. The image-side error is z·σ·2Nc, with z a
standard normal draw from (seed, shotIndex) (MurmurHash3 stream seed, xorshift32 and Box–Muller, the generators of the
capture's sensor noise), σ the lens's focus scatter as a fraction of the depth of focus 2·N·c, and
c the circle of confusion. The thin-lens image distance of the intended focus moves by that error and the focus distance is
read back from it. An approximation of autofocus variation; off unless called (or `simulateCapture`'s `lens.focusScatter`).
#809: the lens is a catalogue id or a lens record.

```ts
export function simulateGenericLensFocusError(input: SimulateGenericLensFocusErrorInput): GenericLensFocusError;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## SimulateGenericLensFocusErrorInput

The exact contract is declared below; use the domain guide for assumptions and staged integration.

```ts
export interface SimulateGenericLensFocusErrorInput {
  /** A catalogue id. Exactly one of `lensId` and `record`. */
  lensId?: string;
  /** #809: a lens record in place of `lensId`. */
  record?: GenericLensRecord;
  activeImagingArea: { widthMm: number; heightMm: number };
  fNumber: number;
  /** The intended focus distance, m. */
  focusDistanceM: number;
  /** uint32 seed of the shooting session. */
  seed: number;
  /** uint32 index of the shot in the session. Default 0. */
  shotIndex?: number;
  /** Circle of confusion for the depth of focus, mm. Default: the sensor diagonal / 1500. */
  circleOfConfusionMm?: number;
}
```
