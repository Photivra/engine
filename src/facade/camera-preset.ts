// SPDX-License-Identifier: Apache-2.0

/**
 * Validation of a caller-supplied camera preset for simulateCapture(). A preset object (for example a
 * modified copy of a resolveGenericEquipmentTierCatalog() entry) must have exactly the preset shape:
 * unknown fields at the top level, in `body`, in `lens` or in `lens.matchedReference` are rejected,
 * and every profile is re-checked with its own strict parser, so a misspelled or stale field fails
 * instead of being silently ignored.
 * @see docs/QUICK_START.md for the facade contract.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { parseEvidenceList } from "../core/evidence-provenance.js";
import { rejectUnknownFields, requireInputObject, requirePublicOpaqueId } from "../core/record-validation.js";
import type { GenericEquipmentTierPreset } from "../equipment/generic-tier-assets.js";
import { parseGenericBodyExposureCapabilityProfile, parseGenericLensExposureCapabilityProfile } from "../equipment/exposure-capabilities.js";
import { parseIsoCapabilityProfile } from "../equipment/iso-capabilities.js";
import { parseGenericReleaseCapabilityProfile } from "../equipment/release-capabilities.js";
import { parseGenericBodyMeteringCapabilityProfile } from "../equipment/metering-capabilities.js";
import { parseFocusControlProfile } from "../capture/focus-control.js";
import { parseWhiteBalanceProfile } from "../color/white-balance.js";
import { parseStabilizationSystemProfile } from "../stabilization/system.js";
import { parseSensorReadoutConversionProfile } from "../sensor/raw-readout.js";
import { parseGenericIsoSignalChainProfile } from "../sensor/iso-signal-chain.js";
import { parseSensorFixedPatternNoiseProfile } from "../sensor/fixed-pattern-noise.js";
import { parseExposureMeteringProfile } from "../exposure/metering.js";
import { parseFlashSyncCapabilityProfile } from "../exposure/flash.js";

const PRESET_FIELDS = ["tier", "label", "presetId", "presetVersion", "scientificStatus", "evidence", "body", "lens", "tradeoffs"] as const;
const BODY_FIELDS = ["exposure", "iso", "signalChain", "readout", "readoutTiming", "rollingReadoutTiming", "fixedPatternNoise", "release", "focus",
  "stabilization", "whiteBalance", "metering", "meteringCapabilities", "flashSync"] as const;
const LENS_FIELDS = ["form", "exposure", "matchedReference", "profileReferences", "limitations"] as const;
const MATCHED_REFERENCE_FIELDS = ["focalLengthMm", "aperture", "focusDistanceM", "wavelengthNm", "normalizationRadiusMm", "distortionK1",
  "lateralCaK1Offset", "vignettingR2", "breathingProjectionScale", "transmission", "correctionGainStrength", "correctionCaFraction",
  "ghostPowerFraction", "veilPowerFraction", "pupilAmplitudeByField", "pupilOpdMicrometersByDefocus", "pupilThroughputByField"] as const;
const VERSIONED_ASSET_FIELDS = ["assetId", "assetVersion", "profile"] as const;

function objectWithFields(value: unknown, fields: readonly string[], path: string): Record<string, unknown> {
  requireInputObject(value, path);
  rejectUnknownFields(value as object, fields, path);
  return value as Record<string, unknown>;
}
function stringList(value: unknown, path: string): void {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) throw new InvalidConfigurationError(path + " must be an array of strings.");
}
/** #927: a profile's parser, its refusal prefixed with the caller's option (the parsers name their own profile type). */
function profile<T>(value: unknown, path: string, parse: (profile: unknown) => T): T {
  try { return parse(value); } catch (error) { if (error instanceof Error) error.message = path + ": " + error.message; throw error; }
}
function versionedAsset(value: unknown, path: string, parse?: (profile: unknown) => unknown): void {
  const asset = objectWithFields(value, VERSIONED_ASSET_FIELDS, path);
  requirePublicOpaqueId(asset.assetId, path + ".assetId is invalid.");
  if (typeof asset.assetVersion !== "string" || asset.assetVersion.length === 0) throw new InvalidConfigurationError(path + ".assetVersion must be a non-empty string.");
  requireInputObject(asset.profile, path + ".profile");
  if (parse) profile(asset.profile, path + ".profile", parse);
}
function versionedAssetList(value: unknown, path: string, parse: (profile: unknown) => unknown): void {
  if (!Array.isArray(value) || value.length === 0) throw new InvalidConfigurationError(path + " must be a non-empty array.");
  value.forEach((asset, index) => versionedAsset(asset, path + "[" + index + "]", parse));
}

/**
 * Checks a caller-supplied camera preset object and returns it unchanged. Throws InvalidConfigurationError
 * (or the profile parser's domain error) for a missing or malformed part or an unknown field.
 * Readout-timing declarations have no standalone parser; they are checked for shape only. simulateCapture()
 * reads `body.rollingReadoutTiming` (#787): `motion.shutter: "rolling"` takes its readout timing, and its spatial
 * sampling skew is the result's `sensor.readoutSeconds` when the request gives no `sensor.readoutSeconds`. It
 * does not read `body.readoutTiming`. The ranges the capture takes are checked here: shortest shutter at least 1e-9 s (#879), longest
 * at most 1e12 s, widest f-number at least 0.5, narrowest at most 1000, ISO from 1 to 1e9, `lens.matchedReference.transmission` from 0 to 1 (#906).
 * Auto ISO needs both `body.exposure.iso.autoIso` and the ISO profile's Auto ISO (`body.iso.autoIso`, or its policy for the capture's
 * mode) to be "supported", and stays inside the profile's `standardExposureIndexRange`; the capture checks both at the request.
 */
export function parseCallerCameraPreset(value: unknown): GenericEquipmentTierPreset {
  const preset = objectWithFields(value, PRESET_FIELDS, "camera");
  if (typeof preset.tier !== "string" || typeof preset.label !== "string") throw new InvalidConfigurationError("camera.tier and camera.label must be strings.");
  requirePublicOpaqueId(preset.presetId, "camera.presetId is invalid.");
  if (typeof preset.presetVersion !== "string" || preset.presetVersion.length === 0) throw new InvalidConfigurationError("camera.presetVersion must be a non-empty string.");
  if (preset.scientificStatus !== "approximation") throw new InvalidConfigurationError("camera.scientificStatus must be \"approximation\".");
  parseEvidenceList(preset.evidence, "camera.evidence");
  stringList(preset.tradeoffs, "camera.tradeoffs");

  const body = objectWithFields(preset.body, BODY_FIELDS, "camera.body");
  // #879: the capture takes the light as steady over the exposure, and declares its sensor's range for a shutter of at least 1 ns.
  const bodyExposure = profile(body.exposure, "camera.body.exposure", parseGenericBodyExposureCapabilityProfile), shutterRange = bodyExposure.shutter.durationSecondsRange.value;
  if (shutterRange.minimum < 1e-9) throw new InvalidConfigurationError("camera.body.exposure.shutter.durationSecondsRange.value.minimum must be at least 1e-9 s.");
  // #906: past these ends a request passed validation and failed in the calculation. 1e12 s is the longest shutter at which the flash
  // check's least metered luminance (1e-302 cd/m² times the longest shutter) is the 1e-290 cd/m² its refusal states.
  if (shutterRange.maximum > 1e12) throw new InvalidConfigurationError("camera.body.exposure.shutter.durationSecondsRange.value.maximum must be at most 1e12 s.");
  // #906: the capture measures exposure from ISO 100 and failed in the calculation when the preset did not offer it.
  const isoGrid = bodyExposure.iso.settingGrid, isoRange = bodyExposure.iso.range.value;
  if (!(isoGrid.kind === "discrete-values" ? isoGrid.values.value.includes(100) : isoRange.minimum <= 100 && isoRange.maximum >= 100))
    throw new InvalidConfigurationError("camera.body.exposure.iso must offer ISO 100, the capture's exposure reference.");
  // With every other range at its end, a lowest ISO of 1e-3 failed in the calculation at f/1000, 1 ns and 1.37e-290 cd/m² (0.01 rendered
  // or was refused by name), and a highest ISO of 1e300 at f/0.5 and 1e12 s (1e280 rendered). A discrete grid lies inside the range.
  if (isoRange.minimum < 1) throw new InvalidConfigurationError("camera.body.exposure.iso.range.value.minimum must be at least 1.");
  if (isoRange.maximum > 1e9) throw new InvalidConfigurationError("camera.body.exposure.iso.range.value.maximum must be at most 1e9.");
  profile(body.iso, "camera.body.iso", parseIsoCapabilityProfile);
  profile(body.signalChain, "camera.body.signalChain", parseGenericIsoSignalChainProfile);
  versionedAssetList(body.readout, "camera.body.readout", parseSensorReadoutConversionProfile);
  versionedAsset(body.readoutTiming, "camera.body.readoutTiming");
  versionedAsset(body.rollingReadoutTiming, "camera.body.rollingReadoutTiming");
  versionedAsset(body.fixedPatternNoise, "camera.body.fixedPatternNoise", parseSensorFixedPatternNoiseProfile);
  profile(body.release, "camera.body.release", parseGenericReleaseCapabilityProfile);
  profile(body.focus, "camera.body.focus", parseFocusControlProfile);
  profile(body.stabilization, "camera.body.stabilization", parseStabilizationSystemProfile);
  profile(body.whiteBalance, "camera.body.whiteBalance", parseWhiteBalanceProfile);
  versionedAssetList(body.metering, "camera.body.metering", parseExposureMeteringProfile);
  profile(body.meteringCapabilities, "camera.body.meteringCapabilities", parseGenericBodyMeteringCapabilityProfile);
  profile(body.flashSync, "camera.body.flashSync", parseFlashSyncCapabilityProfile);

  const lens = objectWithFields(preset.lens, LENS_FIELDS, "camera.lens");
  if (lens.form !== "prime") throw new InvalidConfigurationError("camera.lens.form must be \"prime\".");
  const aperture = profile(lens.exposure, "camera.lens.exposure", parseGenericLensExposureCapabilityProfile).aperture, widest = aperture.widestAvailableFNumber;
  // #906: in air the working f-number is at least 0.5; at f/1000 the least metered luminance (1e-290 cd/m²) at 1 ns still resolves.
  if ((widest.kind === "constant" ? widest.fNumber.value : Math.min(...widest.samples.value.map((sample) => sample.fNumber))) < 0.5)
    throw new InvalidConfigurationError("camera.lens.exposure.aperture.widestAvailableFNumber must be at least 0.5.");
  if (aperture.narrowestAvailableFNumber.value > 1000) throw new InvalidConfigurationError("camera.lens.exposure.aperture.narrowestAvailableFNumber.value must be at most 1000.");
  const transmission = objectWithFields(lens.matchedReference, MATCHED_REFERENCE_FIELDS, "camera.lens.matchedReference").transmission;
  if (!(typeof transmission === "number" && transmission >= 0 && transmission <= 1)) throw new InvalidConfigurationError("camera.lens.matchedReference.transmission must be a number from 0 to 1.");
  if (!Array.isArray(lens.profileReferences)) throw new InvalidConfigurationError("camera.lens.profileReferences must be an array.");
  lens.profileReferences.forEach((reference, index) => {
    const r = objectWithFields(reference, ["profileId", "profileVersion"], "camera.lens.profileReferences[" + index + "]");
    if (typeof r.profileId !== "string" || typeof r.profileVersion !== "string") throw new InvalidConfigurationError("camera.lens.profileReferences[" + index + "] needs string profileId and profileVersion.");
  });
  stringList(lens.limitations, "camera.lens.limitations");
  return value as GenericEquipmentTierPreset;
}
