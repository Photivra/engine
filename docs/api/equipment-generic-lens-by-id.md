# equipment/generic-lens-by-id.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## resolveGenericLensById

#854: resolves a catalogue lens by its id for a sensor, at an f-number and focus distance, as `resolveGenericLens({ lensId, ... })`
does (the same `ResolvedGenericLens`, value for value; every value a labelled approximation of a generic lens), without the lens
record check: a bundle that calls only this carries no record parser. A lens record, or values and bokeh in place of the lens's own,
go through `resolveGenericLens` (or `resolveGenericLensFromRecord`); any other key is refused by name.

```ts
export function resolveGenericLensById(input: ResolveGenericLensByIdInput): ResolvedGenericLens;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## ResolveGenericLensByIdInput

The input of {@link resolveGenericLensById}: `resolveGenericLens`'s, with a catalogue id and no record or per-request values.

```ts
export interface ResolveGenericLensByIdInput {
  /** A catalogue id (`GENERIC_LENS_IDS`). */
  lensId: string;
  /** The sensor's active capture area, mm. */
  activeImagingArea: { widthMm: number; heightMm: number };
  /** Default: the widest aperture. Must lie in the lens's range. */
  fNumber?: number;
  /** Default: infinity. At least the minimum focus distance. */
  focusDistanceM?: number;
}
```
