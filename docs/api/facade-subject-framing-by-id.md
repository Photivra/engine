# facade/subject-framing-by-id.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## calculateChartFramingById

{@link calculateChartFraming } for a thin lens or a catalogue lens given by its id alone (#945): the same result, without the lens
record check in a bundle. A `catalogue` with `record`, `values` or `bokeh` is refused with an `InvalidConfigurationError`.

```ts
export function calculateChartFramingById(input: CalculateChartFramingInput): ChartFraming;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## calculateSubjectDistanceForFramingById

{@link calculateSubjectDistanceForFraming } for a thin lens or a catalogue lens given by its id alone (#945): the same result, without
the lens record check in a bundle. A `catalogue` with `record`, `values` or `bokeh` is refused with an `InvalidConfigurationError`.

```ts
export function calculateSubjectDistanceForFramingById(input: CalculateSubjectDistanceForFramingInput): SubjectFraming;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.
