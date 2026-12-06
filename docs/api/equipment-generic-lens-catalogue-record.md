# equipment/generic-lens-catalogue-record.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## resolveGenericLensRecord

#809: a catalogue lens as a lens record: its basics, its set's baseline times its adjustments (the distortion signed), and its set's
bokeh rule (9 blades at curvature 0.7 for the professional set, 7 at 0.3 otherwise, open to a circle at the widest aperture; the cat's
eye on the f/2-or-faster rectilinear wides and normals of at most 50 mm equivalent). Passed back to `resolveGenericLens` (or
`lens.catalogue`), it resolves and renders as the id does. A domain error names the ids for an unknown one.

```ts
export function resolveGenericLensRecord(lensId: string): GenericLensRecord;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.
