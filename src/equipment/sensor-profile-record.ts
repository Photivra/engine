// SPDX-License-Identifier: Apache-2.0

/**
 * Sensor profiles (#554): the profile record, its third-stop ISO markings and its strict parser, in a module that imports neither the
 * generic tier assets nor the RAW readout (#646), so the framing helpers and `calculateSensorProfileFrame` stay small.
 * `sensor-profile-body.ts` re-exports them and builds the camera-body assets from a profile.
 * @see docs/SENSOR_PROFILES.md for every value's source or design basis.
 */

import { requireInputObject } from "../core/record-validation.js";
import { InvalidConfigurationError } from "../core/configuration-error.js";
import { checkFieldRanges, type FieldRange } from "../sensor/sensor-characteristics.js";
import { plainFieldsCopy } from "../core/field-ranges.js";
import { GENERIC_THIRD_STOP_ISO_SETTINGS } from "./generic-iso-settings.js";

/** How a profile value was obtained: copied from a source, calculated from sourced values, or Photivra's design value. */
export type SensorProfileValueKind = "published" | "derived" | "design";

/** One sensor profile. Every number is per photosite unless stated; see `provenance` for each value's kind. */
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

/** Third-stop ISO markings from ISO 32 to 102 400 (S = 100·2^(k/3), rounded; the tiers' list in the middle): a profile's ISO settings. */
export const SENSOR_PROFILE_ISO_MARKINGS: readonly number[] = /* @__PURE__ */ Object.freeze([32, 40, 50, 64, 80, ...GENERIC_THIRD_STOP_ISO_SETTINGS, 32000, 40000, 51200, 64000, 80000, 102400]);
const ISO_MARKINGS = SENSOR_PROFILE_ISO_MARKINGS;

const fail = (message: string): never => { throw new InvalidConfigurationError(message); };

const isoMarking = (v: unknown): boolean => ISO_MARKINGS.includes(v as number);
const text = (v: unknown): boolean => typeof v === "string" && v.length > 0 && v.length <= 400;
const FRACTION = [0, 1] as const, ELECTRONS = [0, 100] as const;
// #939: PRNU and DSNU have the fixed-pattern parser's limits (fixed-pattern-noise.ts: 0.5 and 5), which the capture applies to the body.
/** The record's fields, by path (#555's range checker: [minimum, maximum], the values allowed, 0 a nested record, or a predicate). */
const SCHEMA: Readonly<Record<string, FieldRange>> = { id: text, name: text, marketTag: ["consumer", "professional"], architecture: ["front-illuminated", "back-illuminated", "stacked"],
  sensorWidthMm: [1, 100], sensorHeightMm: [1, 100], pixelsWide: [1, 1e5], pixelsHigh: [1, 1e5], pixelPitchMicrometers: [0.5, 100], peakQuantumEfficiency: [0.05, 0.9],
  fullWellElectrons: [100, 1e10], readNoise: 0, "readNoise.lowGainElectrons": ELECTRONS, "readNoise.highGainElectrons": ELECTRONS, "readNoise.highGainFromIso": (v) => v === null || isoMarking(v),
  highGainFullWellElectrons: (v) => v === null || typeof v === "number" && v >= 1 && v <= 1e10, adcBitDepth: [12, 14, 16], baseIso: isoMarking, maximumIso: isoMarking,
  maximumAnalogGain: [1, 1024], readoutSeconds: [1e-6, 1], fixedPattern: 0, "fixedPattern.prnu": [0, 0.5], "fixedPattern.dsnu": [0, 5], "fixedPattern.hotPixelFraction": FRACTION,
  "fixedPattern.hotPixelMultiplier": [1, 1e4], "fixedPattern.rowElectrons": ELECTRONS, "fixedPattern.columnElectrons": ELECTRONS,
  goodFor: (v) => Array.isArray(v) && v.length <= 16 && v.every(text), description: text, fixedLenses: [null, "phone"],
  provenance: (v) => typeof v === "object" && v !== null && !Array.isArray(v) && Object.entries(v).every(([k, s]) => k.length <= 64 && text(s)) };
/**
 * The profile record checked strictly: every field present, no unknown field, each value in range, base ISO no higher than
 * the maximum, and a dual-gain switch above base ISO with its storage limit (no switch: one read noise, no storage limit).
 * 2.32.0 (#939): the record's ranges and rules are the ones the capture's body builder enforces, so a record accepted here is one
 * `simulateCapture`'s `sensor.profile` accepts (rules about the rest of a request, such as a phone profile's lenses, stay with the
 * capture): PRNU 0 to 0.5 and DSNU 0 to 5 (the fixed-pattern parser's limits), and with a switch at or below `maximumIso` a
 * `highGainFullWellElectrons` that holds the charge of the switch ISO, full well / min(switch ISO / base ISO, maximumAnalogGain).
 * Refusals are `InvalidConfigurationError`s naming the field (`path` and the field's path below it).
 * 2.32.0 (#940): returns a plain-data copy of the record it checked, frozen all the way down: each of the record's own enumerable
 * fields is read once, so a getter or a Proxy cannot give the check one value and the capture another, and a field that is
 * inherited or not enumerable is missing, as in `parseGenericLensRecord` (#842, #882).
 * Exported from the package root in 2.32.0 (#938), to check a caller's own record before a capture.
 */
export function parseSensorProfile(value: unknown, path = "sensor.profile"): SensorProfile {
  requireInputObject(value, path);
  const record = plainFieldsCopy(SCHEMA, value, "", path) as Record<string, unknown>;
  checkFieldRanges(record, Object.keys(record), "", SCHEMA, path + ".", true);
  const p = record as unknown as SensorProfile, n = p.readNoise;
  if (!Number.isInteger(p.pixelsWide) || !Number.isInteger(p.pixelsHigh)) fail(path + ".pixelsWide and pixelsHigh must be whole numbers.");
  if (p.baseIso > p.maximumIso) fail(path + ".baseIso must not exceed maximumIso.");
  // #939: with a switch at or below maximumIso, the storage must also hold the charge at the switch ISO, in the ISO gain builder's own
  // arithmetic (iso-gain.ts: q0 / min(ISO / base, maximum analog gain)) against the limit the body gives it (sensor-profile-body.ts:
  // × (1 + 1e-12)). Higher ISOs need no more (the gain only grows); a switch above maximumIso is never used (one conversion gain).
  const h = p.highGainFullWellElectrons!;
  if (n.highGainFromIso === null ? h !== null || n.highGainElectrons !== n.lowGainElectrons : h === null || n.highGainFromIso <= p.baseIso ||
    h > p.fullWellElectrons || n.highGainFromIso <= p.maximumIso && p.fullWellElectrons / Math.min(n.highGainFromIso / p.baseIso, p.maximumAnalogGain) > h * (1 + 1e-12))
    fail(path + ": a dual-gain switch above baseIso needs highGainFullWellElectrons from the charge at the switch ISO to the full well; without one, equal read noises and null.");
  return p;
}

