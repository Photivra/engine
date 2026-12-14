// SPDX-License-Identifier: Apache-2.0

/**
 * 2.31.0 (size pass 2): three sharings that take code out of the capture worker's fast chunks without changing a result.
 * `equivalentFocalLength35MmOf` stands for `calculateEquivalentFocalLength35Mm(...).value.equivalentFocalLength35Mm` in a capture's
 * metadata; `parseEnumList` (sensor/capture-mode.ts) is the one list check of the focus-control, release-capability and capture-mode
 * parsers; `interpolateInlKnots` (sensor/raw-readout.ts) is the INL interpolation of the readout and of the RAW white level. 2.31.0
 * (release review): `photoSignalOnly` (sensor/dark-current.ts) is the photo-signal-only check of the dark-current and the
 * accumulated-charge composition. Every expectation here holds on the tree before the sharing too.
 */

import { describe, expect, it } from "vitest";
import { calculateEquivalentFocalLength35Mm, calculateSensorDarkCurrentCharge, composeSensorAccumulatedCharge, parseCaptureModeProfile, parseFocusControlProfile, parseGenericReleaseCapabilityProfile } from "../src/index.js";
import { equivalentFocalLength35MmOf } from "../src/camera/equivalent-focal-length.js";
import { calculateEffectiveSaturationCode } from "../src/capture/raw-white-level.js";

const outcome = (run: () => unknown): unknown => {
  try { return run(); } catch (error) { return [(error as Error).constructor.name, (error as Error).name, (error as Error).message, (error as { code?: string }).code]; }
};
const evidence = [{ sourceOrigin: "photivra", sourceReference: "test:size-pass-shared-cores", reuseStatus: "photivra-owned" }];
const fact = (value: unknown): unknown => ({ value, evidence });

describe("equivalentFocalLength35MmOf", () => {
  it("gives calculateEquivalentFocalLength35Mm's equivalent focal length, or its refusal", () => {
    const lengths: unknown[] = [50, 35, 4.2, 800, 1, 1e-3, 1e-160, 5e-324, 1e155, 1e300, 1e306, 1.7976931348623157e308, 0, -0, -1, NaN, Infinity, undefined, null, "50", {}];
    const sides: unknown[] = [36, 24, 23.5, 15.6, 6.17, 4.55, 1e7, 1e-7, 1e-160, 1e-200, 5e-324, 1e154, 1e200, 1.7976931348623157e308, 0, -1, NaN, Infinity, undefined, null, "36", {}];
    let numbers = 0, refusals = 0;
    for (const f of lengths) for (const w of sides) for (const h of sides) {
      const expected = outcome(() => calculateEquivalentFocalLength35Mm({ focalLengthMm: f as number, activeImagingArea: { widthMm: w as number, heightMm: h as number } }).value.equivalentFocalLength35Mm);
      const actual = outcome(() => equivalentFocalLength35MmOf(f as number, w as number, h as number));
      expect(actual, String(f) + " mm on " + String(w) + " × " + String(h)).toStrictEqual(expected);
      if (typeof expected === "number") { numbers++; expect(Object.is(actual, expected)).toBe(true); } else refusals++;
    }
    expect(numbers).toBeGreaterThan(500);
    expect(refusals).toBeGreaterThan(500);
    // The focal length's own refusal, a side's, and the envelope's finite check of the product (f × crop factor overflows).
    expect(outcome(() => equivalentFocalLength35MmOf(0, 36, 24))).toStrictEqual(["InvalidScientificInputError", "InvalidScientificInputError", "focalLengthMm must be a finite number greater than zero.", "INVALID_SCIENTIFIC_INPUT"]);
    expect(outcome(() => equivalentFocalLength35MmOf(50, 36, 0))).toStrictEqual(["InvalidScientificInputError", "InvalidScientificInputError", "imagingArea.heightMm must be a finite number greater than zero.", "INVALID_SCIENTIFIC_INPUT"]);
    expect(outcome(() => equivalentFocalLength35MmOf(1.7976931348623157e308, 6.17, 4.55))).toStrictEqual(["InvalidScientificResultError", "InvalidScientificResultError", "Calculation produced a non-finite number at value.equivalentFocalLength35Mm.", "INVALID_SCIENTIFIC_RESULT"]);
    expect(equivalentFocalLength35MmOf(50, 36, 24)).toBe(50);
  });
});

describe("the list check shared by the focus-control, release-capability and capture-mode parsers", () => {
  const focus = (supportedModes: unknown, supportedReleasePriorities: unknown = ["focus-priority", "release-priority", "balanced"]): unknown =>
    outcome(() => parseFocusControlProfile({ schemaVersion: "0.1.0", profileId: "generic-focus", profileVersion: "1.0.0", scientificStatus: "approximation", supportedModes,
      actuator: { kind: "ideal-instantaneous", evidence }, continuousTargetLossPolicy: "hold-last-focus-require-explicit-reacquisition", supportedReleasePriorities,
      evidence, limitations: ["Generic ideal focus-control test profile."] } as never).supportedModes);
  const release = (driveModes: unknown, axes: unknown = ["shutter", "iso", "aperture"]): unknown => outcome(() => {
    const parsed = parseGenericReleaseCapabilityProfile({ schemaVersion: "0.1.0", profileId: "generic-release", profileVersion: "1.0.0", scientificStatus: "approximation", evidence,
      supportedDriveModes: fact(driveModes), maximumLogicalFramesPerSequence: fact(20), maximumCadenceFps: fact(10), minimumInterFrameGapSeconds: fact(0.01),
      overlappingOrdinaryStillExposures: false, exposureBracketing: { availability: fact(Array.isArray(axes) && axes.length === 0 ? "unsupported" : "supported"), supportedAxes: axes },
      focusBracketing: { availability: fact("unknown") } } as never);
    return [parsed.supportedDriveModes.value, parsed.exposureBracketing.supportedAxes];
  });
  const modes = (dependencies: unknown): unknown => outcome(() => parseCaptureModeProfile({ schemaVersion: "0.1.0", modes: [
    { modeId: "single", evidence, acquisition: { kind: "single-frame" }, perFrameSampling: { kind: "native-effective-raster" },
      processedImageRaster: fact({ pixelWidth: 60, pixelHeight: 40 }), dependencies }] } as never).modes[0]!.dependencies);
  const refusal = (message: string): unknown => ["InvalidConfigurationError", "InvalidConfigurationError", message, "INVALID_CONFIGURATION"];

  it("returns the list, in order, as a new array", () => {
    expect(focus(["continuous-af", "manual"])).toStrictEqual(["continuous-af", "manual"]);
    expect(release(["burst", "single"], ["iso"])).toStrictEqual([["burst", "single"], ["iso"]]);
    expect(release(["single"], [])).toStrictEqual([["single"], []]);
    expect(modes(["inter-frame-registration"])).toStrictEqual(["inter-frame-registration"]);
    expect(modes([])).toStrictEqual([]);
    const given = ["manual"];
    expect(parseFocusControlProfile({ schemaVersion: "0.1.0", profileId: "p", profileVersion: "1", scientificStatus: "approximation", supportedModes: given,
      actuator: { kind: "ideal-instantaneous", evidence }, continuousTargetLossPolicy: "hold-last-focus-require-explicit-reacquisition", supportedReleasePriorities: ["balanced"],
      evidence, limitations: ["A test profile."] } as never).supportedModes).not.toBe(given);
  });

  it("refuses a value that is not an array, and an empty list where one member is required", () => {
    for (const bad of [undefined, null, "manual", { 0: "manual", length: 1 }, 1]) {
      expect(focus(bad)).toStrictEqual(refusal("focusControlProfile.supportedModes must be a non-empty array."));
      if (bad !== undefined) expect(focus(["manual"], bad)).toStrictEqual(refusal("focusControlProfile.supportedReleasePriorities must be a non-empty array."));
      expect(release(bad)).toStrictEqual(refusal("genericReleaseCapabilityProfile.supportedDriveModes.value must be a non-empty array."));
      if (bad !== undefined) expect(release(["single"], bad)).toStrictEqual(refusal("genericReleaseCapabilityProfile.exposureBracketing.supportedAxes must be an array."));
      if (bad !== undefined) expect(modes(bad)).toStrictEqual(refusal("captureModes.modes[0].dependencies must be an array."));
    }
    expect(focus([])).toStrictEqual(refusal("focusControlProfile.supportedModes must be a non-empty array."));
    expect(focus(["manual"], [])).toStrictEqual(refusal("focusControlProfile.supportedReleasePriorities must be a non-empty array."));
    expect(release([])).toStrictEqual(refusal("genericReleaseCapabilityProfile.supportedDriveModes.value must be a non-empty array."));
  });

  it("refuses a member outside the set by its index, then a repeated member", () => {
    expect(focus(["manual", "zone"])).toStrictEqual(refusal("focusControlProfile.supportedModes[1] is invalid."));
    expect(focus(["manual", 1])).toStrictEqual(refusal("focusControlProfile.supportedModes[1] is invalid."));
    expect(focus(["manual"], ["balanced", "speed"])).toStrictEqual(refusal("focusControlProfile.supportedReleasePriorities[1] is invalid."));
    expect(release(["single", "single", "video"])).toStrictEqual(refusal("genericReleaseCapabilityProfile.supportedDriveModes.value[2] is invalid."));
    expect(release(["single"], [null])).toStrictEqual(refusal("genericReleaseCapabilityProfile.exposureBracketing.supportedAxes[0] is invalid."));
    expect(modes(["inter-frame-registration", "lens-calibration"])).toStrictEqual(refusal("captureModes.modes[0].dependencies[1] is invalid."));
    expect(focus(["manual", "manual"])).toStrictEqual(refusal("focusControlProfile.supportedModes must not contain duplicates."));
    expect(focus(["manual"], ["balanced", "balanced"])).toStrictEqual(refusal("focusControlProfile.supportedReleasePriorities must not contain duplicates."));
    expect(release(["single", "single"])).toStrictEqual(refusal("genericReleaseCapabilityProfile.supportedDriveModes.value must not contain duplicates."));
    expect(release(["single"], ["iso", "iso"])).toStrictEqual(refusal("genericReleaseCapabilityProfile.exposureBracketing.supportedAxes must not contain duplicates."));
    expect(modes(["inter-frame-registration", "inter-frame-registration"])).toStrictEqual(refusal("captureModes.modes[0].dependencies must not contain duplicates."));
  });
});

describe("the INL interpolation shared by the readout and the RAW white level", () => {
  const knots = [{ code: 0, offsetCodes: 0 }, { code: 1000, offsetCodes: 3.5 }, { code: 1001, offsetCodes: -2 }, { code: 9000, offsetCodes: 7.25 }, { code: 40000, offsetCodes: -20 }];
  /** The documented rule, written out: constant beyond the end knots, linear between the two knots around the code. */
  const reference = (code: number): number => {
    if (code <= knots[0]!.code) return knots[0]!.offsetCodes;
    if (code >= knots[knots.length - 1]!.code) return knots[knots.length - 1]!.offsetCodes;
    let i = 0;
    while (!(knots[i + 1]!.code > code)) i++;
    const a = knots[i]!, b = knots[i + 1]!;
    return a.offsetCodes + (code - a.code) / (b.code - a.code) * (b.offsetCodes - a.offsetCodes);
  };
  const readout = { physicalChargeCapacityElectrons: 20000, preAdcSaturationElectronEquivalent: 1e9, systemConversionGainElectronsPerCode: 1, blackLevelCode: 0, digitalSaturationCode: 65535,
    integralNonLinearity: { kind: "piecewise-linear-code-offset" as const, knots } };

  it("gives the white level round(input + offset(input)) at every input code, on and between the knots", () => {
    let checked = 0;
    for (const input of [1, 999, 999.5, 1000, 1000.25, 1000.5, 1001, 1001.5, 5000.5, 8999, 9000, 9000.5, 20512, 39999.5, 40000, 40000.5, 50000, 65000]) {
      expect(calculateEffectiveSaturationCode({ ...readout, physicalChargeCapacityElectrons: input }), "input code " + input).toBe(Math.min(65535, Math.round(input + reference(input))));
      checked++;
    }
    expect(checked).toBe(18);
    // One knot: the same offset everywhere.
    expect(calculateEffectiveSaturationCode({ ...readout, integralNonLinearity: { kind: "piecewise-linear-code-offset", knots: [{ code: 0, offsetCodes: 4 }] } })).toBe(20004);
  });

  it("still refuses a declaration without knots", () => {
    expect(outcome(() => calculateEffectiveSaturationCode({ ...readout, integralNonLinearity: { kind: "piecewise-linear-code-offset", knots: [] } })))
      .toStrictEqual(["InvalidConfigurationError", "InvalidConfigurationError", "calculateEffectiveSaturationCode input.integralNonLinearity.knots must contain 1 through 4096 knots.", "INVALID_CONFIGURATION"]);
  });
});

describe("the photo-signal-only check shared by the dark-current and the accumulated-charge composition", () => {
  const exposure = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({ kind: "eqe-expected-counts", colorSamplingProfileId: "color", channelId: "green", site: { x: 1, y: 0 },
    bindingId: "binding", stationarityProfileId: "stationarity", stationarityStatus: "established", timeReference: "first-opening-boundary-phase", startOffsetSecondsFromOpeningReference: 0.1,
    endOffsetSecondsFromOpeningReference: 0.6, localExposureDurationSeconds: 0.5, integrationMethod: "constant-rate-times-local-exposure-duration", timeStationarityEstablished: true,
    temporalIntegrationApplied: true, exposureDurationApplied: true, timeVaryingSignalIntegrated: false, multiFrameSequenceIntegrated: false, darkChargeIncluded: false, otherChargeIncluded: false,
    accumulatedSignalCompleteness: "photo-signal-only", physicalFullWellAssessmentAuthorized: false, cameraSaturationAssessmentAuthorized: false, saturationAssessed: false, shotNoiseApplied: false,
    readNoiseApplied: false, adcQuantizationApplied: false, rawCodeValueProduced: false,
    componentEvidence: { stationarity: evidence, exposureBinding: { binding: evidence, colorSamplingProfile: evidence, nominalExposureDuration: evidence, openingBoundary: [], closingBoundary: [] } },
    incidentPhotonRatePerSecond: 100, expectedGeneratedElectronRatePerSecond: 40, expectedIncidentPhotonCount: 50, expectedGeneratedElectronCount: 20, countsAreExpectationValues: true,
    integerPhotonCountSampled: false, integerElectronCountSampled: false, chargeCalculated: false, currentCalculated: false, ...overrides });
  const darkCurrentProfile = { schemaVersion: "0.1.0", profileId: "dark", colorSamplingProfileId: "color", channelId: "green", scientificStatus: "calibrated",
    uncertainty: { kind: "relative", fraction: 0.05, basis: "test" }, evidence, chargeMeaning: "pre-compensation-thermally-generated-electrons",
    siteApplicability: { kind: "exact-site", site: { x: 1, y: 0 } }, temperatureModel: { kind: "fixed-reference-temperature", referenceTemperatureC: 20, darkCurrentElectronsPerSecond: 4 },
    darkCurrentCompensationIncluded: false, spatialDarkCurrentNonuniformityModeled: true };
  const completenessProfile = { schemaVersion: "0.1.0", profileId: "complete", colorSamplingProfileId: "color", channelId: "green", site: { x: 1, y: 0 }, bindingId: "binding",
    timeReference: "first-opening-boundary-phase", startOffsetSecondsFromOpeningReference: 0.1, endOffsetSecondsFromOpeningReference: 0.6, darkCurrentProfileId: "dark",
    includedAdditionalComponentIds: [], coverageMeaning: "all-material-stored-electron-contributors-accounted-for", scientificStatus: "calibrated", evidence };
  const dark = (given: unknown): string => { calculateSensorDarkCurrentCharge({ exposure: given, darkCurrentProfile, operatingTemperatureC: 20 } as never); return "composed"; };
  const darkCharge = calculateSensorDarkCurrentCharge({ exposure: exposure(), darkCurrentProfile, operatingTemperatureC: 20 } as never).value;
  const compose = (given: unknown): string => { composeSensorAccumulatedCharge({ photoSignal: given, darkCharge, additionalChargeComponents: [], completenessProfile } as never); return "composed"; };
  /** The outcome and every field read of the exposure, in order. */
  const traced = (given: Record<string, unknown>, run: (exposure: unknown) => unknown): [unknown, string[]] => {
    const reads: string[] = [];
    const proxy = new Proxy(given, { get(target, key, receiver): unknown { if (typeof key === "string") reads.push(key); return Reflect.get(target, key, receiver) as unknown; } });
    return [outcome(() => run(proxy)), reads];
  };
  const DARK = ["InvalidScientificInputError", "InvalidScientificInputError", "Dark-current composition requires an unmodified photo-signal-only EQE exposure integration.", "INVALID_SCIENTIFIC_INPUT"];
  const CHARGE = ["InvalidScientificInputError", "InvalidScientificInputError", "Charge composition requires an unmodified photo-signal-only EQE exposure result.", "INVALID_SCIENTIFIC_INPUT"];
  const flags = ["accumulatedSignalCompleteness", "darkChargeIncluded", "otherChargeIncluded", "physicalFullWellAssessmentAuthorized"];
  const darkReads = ["site", "kind", "kind", "temporalIntegrationApplied", "exposureDurationApplied", ...flags];
  const chargeReads = ["kind", "kind", "temporalIntegrationApplied", ...flags];

  it("refuses each failing field with each caller's own text, after the same reads in the same order", () => {
    const failing: [string, unknown][] = [["temporalIntegrationApplied", false], ["exposureDurationApplied", false], ["accumulatedSignalCompleteness", "complete"],
      ["darkChargeIncluded", true], ["otherChargeIncluded", true], ["physicalFullWellAssessmentAuthorized", true], ["physicalFullWellAssessmentAuthorized", undefined]];
    for (const [field, value] of failing) {
      const upTo = (reads: string[]): string[] => reads.slice(0, reads.indexOf(field) + 1);
      expect(traced(exposure({ [field]: value }), dark), field).toStrictEqual([DARK, upTo(darkReads)]);
      if (field === "exposureDurationApplied") {
        // The accumulated-charge composition does not check the duration flag: it reads past it and composes.
        const [result, reads] = traced(exposure({ [field]: value }), compose);
        expect(result).toBe("composed");
        expect(reads.slice(0, chargeReads.length + 1)).toStrictEqual([...chargeReads, "expectedGeneratedElectronCount"]);
      } else expect(traced(exposure({ [field]: value }), compose), field).toStrictEqual([CHARGE, upTo(chargeReads)]);
    }
    // A kind outside the two is read a third time; a temporal kind is parsed as a temporal photo signal first, with that parser's refusal.
    expect(traced(exposure({ kind: "eqe-other" }), dark)).toStrictEqual([DARK, ["site", "kind", "kind", "kind"]]);
    expect(traced(exposure({ kind: "eqe-other" }), compose)).toStrictEqual([CHARGE, ["kind", "kind", "kind"]]);
    const temporal = ["InvalidConfigurationError", "InvalidConfigurationError", "Invalid temporal photo-signal fields. Unknown field \"stationarityProfileId\".", "INVALID_CONFIGURATION"];
    expect(traced(exposure({ kind: "eqe-temporal-photo-signal" }), dark)).toStrictEqual([temporal, ["site", "kind"]]);
    expect(traced(exposure({ kind: "eqe-temporal-photo-signal" }), compose)).toStrictEqual([temporal, ["kind"]]);
  });

  it("passes an unmodified photo-signal-only exposure after the same reads", () => {
    const [darkResult, darkSeen] = traced(exposure(), dark);
    expect(darkResult).toBe("composed");
    expect(darkSeen.slice(0, darkReads.length + 1)).toStrictEqual([...darkReads, "localExposureDurationSeconds"]);
    const [chargeResult, chargeSeen] = traced(exposure(), compose);
    expect(chargeResult).toBe("composed");
    expect(chargeSeen.slice(0, chargeReads.length + 1)).toStrictEqual([...chargeReads, "expectedGeneratedElectronCount"]);
  });
});
