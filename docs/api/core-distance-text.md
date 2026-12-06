# core/distance-text.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## DistanceErrorDetails

From 2.30.0 (#820): an error that states a distance carries it as data in `details`, so a caller can word the message in its own
units: the option (or input) the distance belongs to, its value and, where the message states one, the limit it broke, in meters.

```ts
export interface DistanceErrorDetails {
  /** The option or input name, as the message names it (for example `"lens.focusDistanceM"`). */
  option: string;
  /** The distance the message states for that option, in meters. */
  valueM: number;
  /** The limit the message states, in meters, where it states one. */
  limitM?: number;
}
```
