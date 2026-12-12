// SPDX-License-Identifier: Apache-2.0
// #844 (2.31.0, group B2): the refusal texts and error classes of the parsers that the size candidates touch, recorded on
// 9a6f199 before any of them was built. Each pair below has the same shape and a different number check, so its texts
// differ; a shared helper has to keep both. Every case lists the error class and the exact message (or "accepted").

import { describe, expect, it } from "vitest";
import { parseRange as parseCapabilityRange } from "../src/equipment/exposure-capabilities.js";
import { parseRange as parseFilterRange } from "../src/optics/front-of-lens-filter.js";
import { parseUncertainty as parseLensPsfUncertainty } from "../src/optics/lens-psf-profile.js";
import { parseNonNegativeFact, parsePositiveFact } from "../src/sensor/raw-readout.js";
import { parseGenericBodyExposureCapabilityProfile, parseGenericLensExposureCapabilityProfile, parseSceneRadianceProviderProfile } from "../src/index.js";

const refusal = (run: () => unknown): string => {
  try {
    run();
    return "accepted";
  } catch (error) {
    return `${(error as Error).constructor.name}: ${(error as Error).message}`;
  }
};
const table = (cases: readonly (readonly [string, unknown])[], parse: (value: unknown) => unknown): string[] =>
  cases.map(([name, value]) => `${name} -> ${refusal(() => parse(value))}`);

const evidence = [{ sourceOrigin: "photivra", sourceReference: "b2", reuseStatus: "photivra-owned" }];

const RANGES: readonly (readonly [string, unknown])[] = [
  ["valid", { minimum: 1, maximum: 1 }],
  ["number", 5],
  ["null", null],
  ["array", []],
  ["string", "1"],
  ["unknown key", { minimum: 1, maximum: 2, step: 1 }],
  ["minimum NaN", { minimum: Number.NaN, maximum: 2 }],
  ["minimum Infinity", { minimum: Number.POSITIVE_INFINITY, maximum: 2 }],
  ["minimum string", { minimum: "1", maximum: 2 }],
  ["minimum 0", { minimum: 0, maximum: 2 }],
  ["minimum negative", { minimum: -1, maximum: 2 }],
  ["maximum missing", { minimum: 1 }],
  ["maximum NaN", { minimum: 1, maximum: Number.NaN }],
  ["maximum 0", { minimum: 1, maximum: 0 }],
  ["minimum > maximum", { minimum: 3, maximum: 2 }],
  ["two fields wrong", { minimum: Number.NaN, maximum: "x" }],
  ["unknown key and a bad bound", { minimum: 0, maximum: 2, step: 1 }]
];

const FACTS: readonly (readonly [string, unknown])[] = [
  ["valid", { value: 22, evidence }],
  ["number", 5],
  ["null", null],
  ["array", []],
  ["unknown key", { value: 22, evidence, note: "x" }],
  ["value NaN", { value: Number.NaN, evidence }],
  ["value Infinity", { value: Number.POSITIVE_INFINITY, evidence }],
  ["value string", { value: "2", evidence }],
  ["value 0", { value: 0, evidence }],
  ["value negative", { value: -1, evidence }],
  ["empty evidence list", { value: 22, evidence: [] }],
  ["evidence missing", { value: 22 }],
  ["two fields wrong", { value: Number.NaN, evidence: [] }]
];

const UNCERTAINTIES: readonly (readonly [string, unknown])[] = [
  ["relative", { kind: "relative", fraction: 0.1, basis: "b" }],
  ["not quantified", { kind: "not-quantified", limitation: "l" }],
  ["number", 5],
  ["null", null],
  ["unknown key", { kind: "relative", fraction: 0.1, basis: "b", note: "x" }],
  ["fraction NaN", { kind: "relative", fraction: Number.NaN, basis: "b" }],
  ["fraction Infinity", { kind: "relative", fraction: Number.POSITIVE_INFINITY, basis: "b" }],
  ["fraction string", { kind: "relative", fraction: "0.1", basis: "b" }],
  ["fraction 0", { kind: "relative", fraction: 0, basis: "b" }],
  ["fraction negative", { kind: "relative", fraction: -0.1, basis: "b" }],
  ["basis empty", { kind: "relative", fraction: 0.1, basis: " " }],
  ["kind invalid", { kind: "absolute", fraction: 0.1, basis: "b" }],
  ["two fields wrong", { kind: "relative", fraction: Number.NaN, basis: "" }]
];

const AVAILABILITIES: readonly (readonly [string, unknown])[] = [
  ["valid", { value: "supported", evidence }],
  ["number", 5],
  ["unknown key", { value: "supported", evidence, note: "x" }],
  ["value invalid", { value: "maybe", evidence }],
  ["value number", { value: 1, evidence }],
  ["empty evidence list", { value: "supported", evidence: [] }],
  ["two fields wrong", { value: "maybe", evidence: [] }]
];

const lensProfile = (focalLengthMmRange: unknown, narrowestAvailableFNumber: unknown): unknown => ({
  schemaVersion: "0.1.0", profileId: "lens-b2", profileVersion: "1.0.0", scientificStatus: "approximation", evidence,
  focalLengthMmRange,
  aperture: {
    narrowestAvailableFNumber,
    widestAvailableFNumber: { kind: "constant", fNumber: { value: 2.8, evidence } },
    settingGrid: { kind: "discrete-values", values: { value: [2.8, 22], evidence } }
  }
});
const bodyProfile = (durationSecondsRange: unknown, autoIso: unknown): unknown => ({
  schemaVersion: "0.1.0", profileId: "body-b2", profileVersion: "1.0.0", scientificStatus: "approximation", evidence,
  shutter: { durationSecondsRange, settingGrid: { kind: "discrete-values", values: { value: [0.001, 1], evidence } } },
  iso: { range: { value: { minimum: 100, maximum: 200 }, evidence }, settingGrid: { kind: "discrete-values", values: { value: [100, 200], evidence } }, autoIso }
});
const providerProfile = (uncertainty: unknown): unknown => ({
  schemaVersion: "0.1.0", outputQuantity: "outgoing-spectral-radiance", outputUnit: "W/m^2/sr/nm", scientificStatus: "approximation",
  wavelengthChangingTransportModeled: false, volumetricTransportModeled: false, polarizationModeled: false,
  profileId: "p", sceneId: "s", illuminationProfileId: "i", materialResponseProfileId: "m", uncertainty
});

describe("parseRange (#844, B2): the capability range and the filter range keep their own texts", () => {
  it("equipment/exposure-capabilities.ts (requireConfigPositiveFinite)", () => {
    expect(table(RANGES, (v) => parseCapabilityRange(v, "range"))).toMatchInlineSnapshot(`
      [
        "valid -> accepted",
        "number -> InvalidConfigurationError: range must be an object.",
        "null -> InvalidConfigurationError: range must be an object.",
        "array -> InvalidConfigurationError: range must be an object.",
        "string -> InvalidConfigurationError: range must be an object.",
        "unknown key -> InvalidConfigurationError: range has unknown field "step".",
        "minimum NaN -> InvalidConfigurationError: range.minimum must be finite and greater than zero.",
        "minimum Infinity -> InvalidConfigurationError: range.minimum must be finite and greater than zero.",
        "minimum string -> InvalidConfigurationError: range.minimum must be finite and greater than zero.",
        "minimum 0 -> InvalidConfigurationError: range.minimum must be finite and greater than zero.",
        "minimum negative -> InvalidConfigurationError: range.minimum must be finite and greater than zero.",
        "maximum missing -> InvalidConfigurationError: range.maximum must be finite and greater than zero.",
        "maximum NaN -> InvalidConfigurationError: range.maximum must be finite and greater than zero.",
        "maximum 0 -> InvalidConfigurationError: range.maximum must be finite and greater than zero.",
        "minimum > maximum -> InvalidConfigurationError: range.minimum must be less than or equal to maximum.",
        "two fields wrong -> InvalidConfigurationError: range.minimum must be finite and greater than zero.",
        "unknown key and a bad bound -> InvalidConfigurationError: range has unknown field "step".",
      ]
    `);
  });
  it("optics/front-of-lens-filter.ts (requireConfigFiniteAboveZero)", () => {
    expect(table(RANGES, (v) => parseFilterRange(v, "range"))).toMatchInlineSnapshot(`
      [
        "valid -> accepted",
        "number -> InvalidConfigurationError: range must be an object.",
        "null -> InvalidConfigurationError: range must be an object.",
        "array -> InvalidConfigurationError: range must be an object.",
        "string -> InvalidConfigurationError: range must be an object.",
        "unknown key -> InvalidConfigurationError: range has unknown field "step".",
        "minimum NaN -> InvalidConfigurationError: range.minimum must be finite.",
        "minimum Infinity -> InvalidConfigurationError: range.minimum must be finite.",
        "minimum string -> InvalidConfigurationError: range.minimum must be finite.",
        "minimum 0 -> InvalidConfigurationError: range.minimum must be greater than zero.",
        "minimum negative -> InvalidConfigurationError: range.minimum must be greater than zero.",
        "maximum missing -> InvalidConfigurationError: range.maximum must be finite.",
        "maximum NaN -> InvalidConfigurationError: range.maximum must be finite.",
        "maximum 0 -> InvalidConfigurationError: range.maximum must be greater than zero.",
        "minimum > maximum -> InvalidConfigurationError: range.minimum must be less than or equal to maximum.",
        "two fields wrong -> InvalidConfigurationError: range.minimum must be finite.",
        "unknown key and a bad bound -> InvalidConfigurationError: range has unknown field "step".",
      ]
    `);
  });
});

describe("evidence-backed facts (#844, B2): the capability facts and the sensor facts keep their own texts", () => {
  // The fact cases with a number value reach the range parser's "must be an object"; the range cases follow.
  it("parseSourcedRange, through the lens profile's focal-length range", () => {
    const valid = { value: { minimum: 24, maximum: 70 }, evidence };
    const cases = [...FACTS.filter(([name]) => name !== "valid"), ["valid", valid], ...RANGES.map(([name, value]) => ["value: " + name, { value, evidence }] as const)] as const;
    expect(table(cases, (v) => parseGenericLensExposureCapabilityProfile(lensProfile(v, { value: 22, evidence })))).toMatchInlineSnapshot(`
      [
        "number -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange must be an object.",
        "null -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange must be an object.",
        "array -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange must be an object.",
        "unknown key -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange has unknown field "note".",
        "value NaN -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value Infinity -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value string -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value 0 -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value negative -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "empty evidence list -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "evidence missing -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "two fields wrong -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "valid -> accepted",
        "value: valid -> accepted",
        "value: number -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value: null -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value: array -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value: string -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value must be an object.",
        "value: unknown key -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value has unknown field "step".",
        "value: minimum NaN -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.minimum must be finite and greater than zero.",
        "value: minimum Infinity -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.minimum must be finite and greater than zero.",
        "value: minimum string -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.minimum must be finite and greater than zero.",
        "value: minimum 0 -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.minimum must be finite and greater than zero.",
        "value: minimum negative -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.minimum must be finite and greater than zero.",
        "value: maximum missing -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.maximum must be finite and greater than zero.",
        "value: maximum NaN -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.maximum must be finite and greater than zero.",
        "value: maximum 0 -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.maximum must be finite and greater than zero.",
        "value: minimum > maximum -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.minimum must be less than or equal to maximum.",
        "value: two fields wrong -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value.minimum must be finite and greater than zero.",
        "value: unknown key and a bad bound -> InvalidConfigurationError: genericLensExposureCapabilityProfile.focalLengthMmRange.value has unknown field "step".",
      ]
    `);
  });
  it("parseSourcedPositiveNumber, through the lens profile's narrowest f-number", () => {
    expect(table(FACTS, (v) => parseGenericLensExposureCapabilityProfile(lensProfile({ value: { minimum: 24, maximum: 70 }, evidence }, v)))).toMatchInlineSnapshot(`
      [
        "valid -> accepted",
        "number -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber must be an object.",
        "null -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber must be an object.",
        "array -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber must be an object.",
        "unknown key -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber has unknown field "note".",
        "value NaN -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.value must be finite and greater than zero.",
        "value Infinity -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.value must be finite and greater than zero.",
        "value string -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.value must be finite and greater than zero.",
        "value 0 -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.value must be finite and greater than zero.",
        "value negative -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.value must be finite and greater than zero.",
        "empty evidence list -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.evidence must be a non-empty array.",
        "evidence missing -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.evidence must be a non-empty array.",
        "two fields wrong -> InvalidConfigurationError: genericLensExposureCapabilityProfile.aperture.narrowestAvailableFNumber.value must be finite and greater than zero.",
      ]
    `);
  });
  it("parseSourcedAvailability, through the body profile's auto ISO", () => {
    expect(table(AVAILABILITIES, (v) => parseGenericBodyExposureCapabilityProfile(bodyProfile({ value: { minimum: 0.001, maximum: 1 }, evidence }, v)))).toMatchInlineSnapshot(`
      [
        "valid -> accepted",
        "number -> InvalidConfigurationError: genericBodyExposureCapabilityProfile.iso.autoIso must be an object.",
        "unknown key -> InvalidConfigurationError: genericBodyExposureCapabilityProfile.iso.autoIso has unknown field "note".",
        "value invalid -> InvalidConfigurationError: genericBodyExposureCapabilityProfile.iso.autoIso.value is invalid.",
        "value number -> InvalidConfigurationError: genericBodyExposureCapabilityProfile.iso.autoIso.value is invalid.",
        "empty evidence list -> InvalidConfigurationError: genericBodyExposureCapabilityProfile.iso.autoIso.evidence must be a non-empty array.",
        "two fields wrong -> InvalidConfigurationError: genericBodyExposureCapabilityProfile.iso.autoIso.value is invalid.",
      ]
    `);
  });
  it("sensor/raw-readout.ts parsePositiveFact (requireConfigFiniteAboveZero)", () => {
    expect(table(FACTS, (v) => parsePositiveFact(v, "fact"))).toMatchInlineSnapshot(`
      [
        "valid -> accepted",
        "number -> InvalidConfigurationError: fact must be an object.",
        "null -> InvalidConfigurationError: fact must be an object.",
        "array -> InvalidConfigurationError: fact must be an object.",
        "unknown key -> InvalidConfigurationError: fact has unknown field "note".",
        "value NaN -> InvalidConfigurationError: fact.value must be finite.",
        "value Infinity -> InvalidConfigurationError: fact.value must be finite.",
        "value string -> InvalidConfigurationError: fact.value must be finite.",
        "value 0 -> InvalidConfigurationError: fact.value must be greater than zero.",
        "value negative -> InvalidConfigurationError: fact.value must be greater than zero.",
        "empty evidence list -> InvalidConfigurationError: fact.evidence must be a non-empty array.",
        "evidence missing -> InvalidConfigurationError: fact.evidence must be a non-empty array.",
        "two fields wrong -> InvalidConfigurationError: fact.value must be finite.",
      ]
    `);
  });
  it("sensor/raw-readout.ts parseNonNegativeFact (requireConfigFiniteAtLeastZero)", () => {
    expect(table(FACTS, (v) => parseNonNegativeFact(v, "fact"))).toMatchInlineSnapshot(`
      [
        "valid -> accepted",
        "number -> InvalidConfigurationError: fact must be an object.",
        "null -> InvalidConfigurationError: fact must be an object.",
        "array -> InvalidConfigurationError: fact must be an object.",
        "unknown key -> InvalidConfigurationError: fact has unknown field "note".",
        "value NaN -> InvalidConfigurationError: fact.value must be finite.",
        "value Infinity -> InvalidConfigurationError: fact.value must be finite.",
        "value string -> InvalidConfigurationError: fact.value must be finite.",
        "value 0 -> accepted",
        "value negative -> InvalidConfigurationError: fact.value must be greater than or equal to zero.",
        "empty evidence list -> InvalidConfigurationError: fact.evidence must be a non-empty array.",
        "evidence missing -> InvalidConfigurationError: fact.evidence must be a non-empty array.",
        "two fields wrong -> InvalidConfigurationError: fact.value must be finite.",
      ]
    `);
  });
});

describe("parseUncertainty (#844, B2): the lens PSF profile and the scene radiance provider keep their own texts", () => {
  it("optics/lens-psf-profile.ts (requireConfigFiniteAtLeastZero)", () => {
    expect(table(UNCERTAINTIES, (v) => parseLensPsfUncertainty(v, "uncertainty"))).toMatchInlineSnapshot(`
      [
        "relative -> accepted",
        "not quantified -> accepted",
        "number -> InvalidConfigurationError: uncertainty must be an object.",
        "null -> InvalidConfigurationError: uncertainty must be an object.",
        "unknown key -> InvalidConfigurationError: uncertainty has unknown field "note".",
        "fraction NaN -> InvalidConfigurationError: uncertainty.fraction must be finite.",
        "fraction Infinity -> InvalidConfigurationError: uncertainty.fraction must be finite.",
        "fraction string -> InvalidConfigurationError: uncertainty.fraction must be finite.",
        "fraction 0 -> accepted",
        "fraction negative -> InvalidConfigurationError: uncertainty.fraction must be greater than or equal to zero.",
        "basis empty -> InvalidConfigurationError: uncertainty.basis must be a non-empty string.",
        "kind invalid -> InvalidConfigurationError: uncertainty.kind is invalid.",
        "two fields wrong -> InvalidConfigurationError: uncertainty.fraction must be finite.",
      ]
    `);
  });
  // The provider profile has no fidelity here, so an uncertainty the parser accepts ends at the next field's refusal.
  it("schema/scene-radiance.ts (requireConfigNumberAtLeastZero), through the provider profile", () => {
    expect(table(UNCERTAINTIES, (v) => parseSceneRadianceProviderProfile(providerProfile(v)))).toMatchInlineSnapshot(`
      [
        "relative -> InvalidConfigurationError: sceneRadianceProviderProfile.fidelity must be an object.",
        "not quantified -> InvalidConfigurationError: sceneRadianceProviderProfile.fidelity must be an object.",
        "number -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty must be an object.",
        "null -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty must be an object.",
        "unknown key -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty has unknown field "note".",
        "fraction NaN -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty.fraction must be a finite number.",
        "fraction Infinity -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty.fraction must be a finite number.",
        "fraction string -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty.fraction must be a finite number.",
        "fraction 0 -> InvalidConfigurationError: sceneRadianceProviderProfile.fidelity must be an object.",
        "fraction negative -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty.fraction must be greater than or equal to zero.",
        "basis empty -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty.basis must be a non-empty string.",
        "kind invalid -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty.kind is invalid.",
        "two fields wrong -> InvalidConfigurationError: sceneRadianceProviderProfile.uncertainty.fraction must be a finite number.",
      ]
    `);
  });
});
