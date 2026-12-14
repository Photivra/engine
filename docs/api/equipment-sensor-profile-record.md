# equipment/sensor-profile-record.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## parseSensorProfile

The profile record checked strictly: every field present, no unknown field, each value in range, base ISO no higher than
the maximum, and a dual-gain switch above base ISO with its storage limit (no switch: one read noise, no storage limit).
2.32.0 (#939): the record's ranges and rules are the ones the capture's body builder enforces, so a record accepted here is one
`simulateCapture`'s `sensor.profile` accepts (rules about the rest of a request, such as a phone profile's lenses, stay with the
capture): PRNU 0 to 0.5 and DSNU 0 to 5 (the fixed-pattern parser's limits), and with a switch at or below `maximumIso` a
`highGainFullWellElectrons` that holds the charge of the switch ISO, full well / min(switch ISO / base ISO, maximumAnalogGain).
Refusals are `InvalidConfigurationError`s naming the field (`path` and the field's path below it).
2.32.0 (#940): returns a plain-data copy of the record it checked, frozen all the way down: each of the record's own enumerable
fields is read once, so a getter or a Proxy cannot give the check one value and the capture another, and a field that is
inherited or not enumerable is missing, as in `parseGenericLensRecord` (#842, #882).
Exported from the package root in 2.32.0 (#938), to check a caller's own record before a capture.

```ts
export function parseSensorProfile(value: unknown, path = "sensor.profile"): SensorProfile;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## SENSOR_PROFILE_ISO_MARKINGS

Third-stop ISO markings from ISO 32 to 102 400 (S = 100·2^(k/3), rounded; the tiers' list in the middle): a profile's ISO settings.

```ts
SENSOR_PROFILE_ISO_MARKINGS: readonly number[] = Object.freeze([32, 40, 50, 64, 80, ...GENERIC_THIRD_STOP_ISO_SETTINGS, 32000, 40000, 51200, 64000, 80000, 102400])
```

## SensorProfile

One sensor profile. Every number is per photosite unless stated; see `provenance` for each value's kind.

```ts
export interface SensorProfile {
  id: string;
  /** Format, resolution, architecture and era; no maker or product name. */
  name: string;
  /** A market category, not a specification: it is a label and changes nothing. */
  marketTag: "consumer" | "professional";
  architecture: "front-illuminated" | "back-illuminated" | "stacked";
  sensorWidthMm: number; sensorHeightMm: number;
  pixelsWide: number; pixelsHigh: number;
  pixelPitchMicrometers: number;
  /** The green channel's peak EQE (#555 `peakQuantumEfficiency`). */
  peakQuantumEfficiency: number;
  /** Full-well capacity, e⁻: the charge at the RAW white level at base ISO. */
  fullWellElectrons: number;
  /** Read noise, RMS e⁻; `highGainFromIso` null for one conversion gain throughout. */
  readNoise: { lowGainElectrons: number; highGainElectrons: number; highGainFromIso: number | null };
  /** Charge storage limit of the high conversion gain, e⁻ (null without one): full well × base ISO / switch ISO. */
  highGainFullWellElectrons: number | null;
  adcBitDepth: 12 | 14 | 16;
  /** Re-rated base ISO (see the module comment) and the highest ISO setting. */
  baseIso: number; maximumIso: number;
  /** Largest analog gain relative to base ISO; above it the gain is digital. */
  maximumAnalogGain: number;
  /** Rolling readout, s: the top-to-bottom skew with `motion.shutter: "rolling"`. */
  readoutSeconds: number;
  /** Fixed-pattern noise used with `sensor.fixedPatternNoise` (EMVA 1288 Release 4.0 non-uniformities). */
  fixedPattern: { prnu: number; dsnu: number; hotPixelFraction: number; hotPixelMultiplier: number; rowElectrons: number; columnElectrons: number };
  /** What the profile is good for (text only). */
  goodFor: readonly string[];
  description: string;
  /** "phone": the profile takes only the catalogue's phone lenses (`lens.catalogue`), which need it. */
  fixedLenses: "phone" | null;
  /**
   * Each value's kind and source key (S1–S10, docs/SENSOR_PROFILES.md "Sources"); a value not listed is a design value.
   * For example `fullWellElectrons: "published S1"` or `baseIso: "derived"`.
   */
  provenance: Readonly<Partial<Record<keyof SensorProfile | "sensorSize" | "pixels" | "highGainFromIso", string>>>;
}
```

## SensorProfileValueKind

How a profile value was obtained: copied from a source, calculated from sourced values, or Photivra's design value.

```ts
export type SensorProfileValueKind = "published" | "derived" | "design";
```
