# equipment/generic-lens-record-check.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## GenericLensValues

#810: the values a request may give in place of a catalogue lens's own: any of its character values and its bokeh, each optional.
Merged over the lens's record (`resolveGenericLensRecord(id)`) and checked with it as one record, so each value has the record's range
({@link GENERIC_LENS_RECORD_RANGES}) and the record's rules. `distortionMagnitude` is the signed corner k1, as in the record.

```ts
export interface GenericLensValues {
  values?: Partial<GenericLensCharacterValues>;
  bokeh?: { blades?: Partial<GenericLensRecord["bokeh"]["blades"]>; catsEye?: boolean };
}
```

## parseGenericLensRecord

The lens record checked strictly (#809): every field present, no unknown field, each value in its range
({@link GENERIC_LENS_RECORD_RANGES}), a whole blade count, the widest f-number no larger than the narrowest, `kind` "fisheye" and a
`fisheyeImage` exactly with the fisheye projection, at most 2.5 stops of vignetting in all, and a cat's eye only on a rectilinear lens with
at most 1.35 stops of optical vignetting.
Refusals are `InvalidConfigurationError`s naming the field. A field that is inherited or not enumerable is treated as missing (#882).
Returns a plain-data copy of the record it checked, frozen all the way down (#683): each field of the caller's record is read once
(#842), so a getter or a Proxy cannot give the check one value and the resolution another.

```ts
export function parseGenericLensRecord(value: unknown, path = "record"): GenericLensRecord;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.
