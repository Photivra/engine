# equipment/generic-lens-from-record.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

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
