// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";

import * as engine from "../src/index.js";
import {
  InvalidConfigurationError,
  InvalidScientificInputError,
  InvalidScientificResultError
} from "../src/index.js";
import { probeSubObjects } from "./helpers/sub-object-probe.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

/** Domain error classes a caller can handle; anything else escaping a root function is a defect. */
function isDomainError(error: unknown): boolean {
  return error instanceof InvalidConfigurationError ||
    error instanceof InvalidScientificInputError ||
    error instanceof InvalidScientificResultError;
}

const MALFORMED_INPUTS: readonly [string, unknown][] = [
  ["null", null], ["undefined", undefined], ["{}", {}], ["42", 42], ["\"x\"", "x"], ["[]", []]
];

const rootFunctions = Object.entries(engine)
  .filter((entry): entry is [string, (...args: unknown[]) => unknown] => typeof entry[1] === "function")
  // Exported error classes are constructors, not calculations.
  .filter(([, value]) => !/^class\b/u.test(Function.prototype.toString.call(value)));

describe("root exports reject malformed input with domain errors (API review #4)", () => {
  it("covers every root function", () => {
    expect(rootFunctions.length).toBeGreaterThan(250);
  });

  it("never lets a raw TypeError or RangeError escape for null, undefined, {}, 42, \"x\" or []", async () => {
    const escaped: string[] = [];
    for (const [name, fn] of rootFunctions) {
      for (const [label, input] of MALFORMED_INPUTS) {
        try {
          const result = fn(input);
          if (result instanceof Promise) await result;
        } catch (error) {
          if (!isDomainError(error)) {
            escaped.push(`${name}(${label}): ${error instanceof Error ? `${error.constructor.name}: ${error.message}` : String(error)}`);
          }
        }
      }
    }
    expect(escaped).toEqual([]);
  });

  it("rejects unknown fields on the simple scalar calculators", () => {
    const strict = ["calculateEquivalentFocalLength35Mm", "calculateSensorEquivalence", "calculateBlurShareOfFrame", "calculateFieldOfView", "calculateFieldOfViewBounds", "calculateProjectedObjectSize",
      "calculateDepthOfField", "calculateDefocusCircle", "calculateDefocusDiscKernelRadius", "estimateEquivalentViewingCircleOfConfusion", "calculateAiryDisk",
      "calculateExposureValue100", "calculateRelativeOpticalExposure", "calculateRelativeRenderedExposure", "calculateEquivalentIso",
      "calculateThinLensImageDistance", "calculateIdealApertureGeometry", "calculatePixelPitch", "calculatePlanckianSpectralRadiance",
      "estimatePlanckianLocusChromaticity", "prepareBt1886Eotf", "calculateFilteredExposureTime", "calculateApertureDiameter", "calculateCropToMatchFocalLength",
      "calculateDetailLimit",
      "calculateSignalToNoise", "calculateProjectedMotionBlur"] as const;
    for (const name of strict) {
      const fn = engine[name] as (input: unknown) => unknown;
      expect(() => fn({ unexpectedField: 1 }), name).toThrow(new InvalidConfigurationError(`${name} input has unknown field "unexpectedField".`));
    }
  });

  it("rejects a misspelled or wrong-unit field next to valid fields (2.0.0: every calculator is strict)", () => {
    const cases: readonly [string, () => unknown, string][] = [
      ["calculateSignalToNoise", (): unknown => engine.calculateSignalToNoise({ signalElectrons: 100, readNoiseElectrons: 2,
        darkCurrentElectrons: 5 } as never), "darkCurrentElectrons"],
      ["calculateProjectedMotionBlur", (): unknown => engine.calculateProjectedMotionBlur({ focalLengthMm: 50, shutterSeconds: 1 / 100,
        positionM: { x: 0, y: 0, z: 10 }, velocityMps: { x: 1, y: 0, z: 0 }, focusDistanceMm: 10_000 } as never), "focusDistanceMm"],
      ["calculatePhotoelectrons", (): unknown => engine.calculatePhotoelectrons({ incidentPhotons: 100, quantumEfficiency: 0.5,
        quantumEfficiencyPercent: 50 } as never), "quantumEfficiencyPercent"],
      ["estimateCameraShakeBlur", (): unknown => engine.estimateCameraShakeBlur({ focalLengthMm: 50, shutterSeconds: 1 / 30,
        angularVelocityRadPerSec: { yaw: 0.01, pitch: 0 }, stabilizationStopsEquivalent: 0, pixelPitchMm: 0.004 } as never), "pixelPitchMm"],
      ["calculateCenteredCrop", (): unknown => engine.calculateCenteredCrop({ pixelWidth: 6000, pixelHeight: 4000, cropFactor: 1.5,
        cropFactorPercent: 150 } as never), "cropFactorPercent"]
    ];
    for (const [name, call, field] of cases) {
      expect(call, name).toThrow(new InvalidConfigurationError(`${name} input has unknown field ${JSON.stringify(field)}.`));
    }
    // The same calls without the extra field still succeed, so the extra field alone causes the rejection.
    expect(engine.calculateSignalToNoise({ signalElectrons: 100, readNoiseElectrons: 2 }).value.snrLinear).toBeCloseTo(100 / Math.sqrt(104), 12);
    expect(engine.calculateProjectedMotionBlur({ focalLengthMm: 50, shutterSeconds: 1 / 100, positionM: { x: 0, y: 0, z: 10 },
      velocityMps: { x: 1, y: 0, z: 0 } }).value.distanceMm).toBeGreaterThan(0);
  });

  /*
   * Every root function is classified. Functions that take an input object must reject an unknown
   * field. Most use the shared message "<name> input has unknown field ...". The others are listed
   * below with the reason, so a new root export must be classified here before it ships.
   */
  const STRICT_WITH_DOMAIN_MESSAGE = new Set([
    // Reject unknown fields through their own allowlist parser, with a domain message.
    "importDngRawImage", "applyDngProfileGainTableMap", "applyDngRgbTables",
    "calculateCaptureColorTransform", "calculateCaptureCorrectedSdr", "calculateCaptureSdr", "calculateIdealPolygonDiffractionPsf",
    "calculateChartRadianceBatch", "calculateChartRadianceBatchPlan", "calculateIrradianceConvolution", "calculateIrradianceConvolutionPlan", "calculatePackedSensorRawPlan", "calculateTemporalExposureSum",
    "calculateTemporalExposureSumPlan", "calculateLinearCaptureEncoding", "calculateNativeCaptureSdrPlan",
    "calculateNativeRawPlan", "calculatePrintContrastReference", "calculatePrintPlan", "calculatePrintRegionDetail",
    "calculatePrintRegionDifference", "calculatePrintRegionNoise", "calculatePrintSizeLimit", "calculateProcessedSensorRaw",
    "calculateSdrRendering", "createAhdDemosaicTask", "createBilateralFilterTask", "createCaptureExportMetadataPair",
    "createCfaPlaneReconstructionTask", "createDiffractionLimitedPsfProfile", "createDurandDorseyToneMappingTask", "createExposureFusionTask", "createFocusStackTask",
    "createGenericEquipmentTierSelection", "createHdrBracketMergeTask", "createHdrImageEncodingTask", "createImageKernelAccelerator",
    "createIsoGainReadoutRegimes", "createNativeCaptureSdrTask", "createNativeEnvironmentRawPartitionTask", "createNativeEnvironmentRawTask", "createNativeEnvironmentSensorStageTask",
    "createNativeRawDevelopmentTask", "createNativeRawTask", "composeNativeEnvironmentRawPartitions", "createNonLocalMeansTask", "createPanoramaTask", "createPhotographicExportPair",
    "createPrintJpegStrip", "createPrintJpegTask", "composePrintJpegStrips", "createReinhardGlobalToneMappingTask", "createSensorRawFrame", "createSimulatedCapture",
    "createSyntheticFilmGrainTask", "mapEnvironmentDirectionsToChartPoints", "createUnsharpMaskTask", "resolveCaptureIlluminant", "resolveLensPsfConvolutionKernels", "resolveGenericEquipmentTierCatalog",
    "resolveGenericEquipmentTierLensProfiles", "resolveRawFrameReconstruction", "serializeNativeRawDng", "serializePngImage",
    "prepareDisplayView", "serializeSimulatedCaptureDngFromParts", "simulateCapture", "simulateCaptureFromParts", "simulateDisplayView", "simulateExposureBuildUp", "simulateIdealReference", "simulatePackedSensorRaw", "simulateSensorRawFrame",
    // 2.25 (#620): serializeRewrittenDng's own allowlist ("serializeRewrittenDng: unknown input field ...").
    "serializeRewrittenDng",
    // 2.25 (#635): a whole sensor profile record, checked by parseSensorProfile as a capture checks it (2.32.0, #938: "profile has unknown field ...").
    "resolveSensorProfileIsoSettings",
    // #739 (2.28.0): the capture request, checked as simulateCapture checks it; its second argument has its own allowlist ("measure").
    "simulateFalseColor",
    // #740 (2.29.0): the input record's own allowlist ("simulateTypicalProcessing: unknown option ..."); a processing provider second.
    "simulateTypicalProcessing"
  ]);
  const NO_INPUT_OBJECT = new Set([
    // Positional scalars or bound objects, a string id, raw bytes, result factories or no argument at all.
    "approximationResult", "composeRelativeErrorBounds", "assessShutterAngleRule", "calculateCieIlluminantARelativeSpectralPower", "calculateGenericPrimeMinimumFocusDistanceM", "calculateHighlightPriorityPlacementSignal",
    "calculateShutterAngleExposureSeconds", "calculateShutterAngleFromExposureSeconds", "calculatedResult", "calibratedResult",
    "createCieIlluminantASpectrum", "createSrgbIccProfile", "estimateCie1931ColorMatchingFunctions", "estimatedResult",
    "evaluateBt709InverseOetf", "evaluateBt709Oetf", "evaluateHlgInverseOetf", "evaluateHlgOetf", "evaluatePqEotf", "evaluatePqInverseEotf",
    "evaluateSrgbDecoding", "evaluateSrgbEncoding", "evaluateZernikePolynomial", "getImageFormationContract", "getPsfFoundationContract",
    "resolveCaptureColorModel", "resolveChromaticAdaptationConeMatrix", "resolveRgbColorSpace", "resolveZernikeNollOrder",
    // Parsers of a string, an array or raw bytes rather than a record.
    "parseColorimetricQuadratureNodes", "parseLensProjectionModel", "parseLosslessJpeg", "parseSpectralWavelengthBasis",
    // #447: the AHD correction states of the display view: no argument, and an array of { key, gridKeys, values } entries.
    "serializeDisplayViewCorrectionStates", "bindDisplayViewCorrectionStates",
    // #660 (2.28.0): a view returned by prepareDisplayView first (refused otherwise), then the view record, checked as render checks it.
    "estimateDisplayViewRender",
    // #474: the realm's WebGPU switch: no argument, and one boolean. #948: the realm's backends, no argument (setBackends takes a
    // record and refuses an unknown field with the shared message).
    "getWebGpuEnabled", "setWebGpuEnabled", "getBackends",
    // #388: the text writers take a file's raw bytes and the text; the text rejects unknown fields as output.metadata does.
    "addJpegTextMetadata", "addPngTextMetadata",
    // 2.14: the built-in colour-patch set, a static contract with no argument.
    "getColorPatchSet",
    // #554: a sensor profile by its string id.
    "resolveSensorProfile",
    // 2.30.0 (#809): a catalogue lens written as a record, by its string id.
    "resolveGenericLensRecord",
    // 2.21 (#581): loads the image-plane scene's module; no argument.
    "prepareImagePlaneScenes",
    // 2.27.0 (#652): loads the layered chart scene's code; no argument.
    "prepareLayeredChartScenes",
    // 2.22 (#594): loads the on-demand full-quality code; no argument.
    "prepareQualityPaths",
    // 2.22 (#598, #600): positional DNG-import helpers (a stage image with an opcode list and options, tag or file bytes, an
    // imported raw, the decoder module).
    "applyDngOpcodes", "parseDngOpcodeList", "parseDngProfileGainTableMap", "parseDngRgbTables", "parseLossyJpeg", "developDngStageImage", "createJxlOxideDngDecoder",
    // 2.24 (#607): positional helpers of an imported raw (the raw, then an options or request record that rejects unknown fields).
    "calculateDngRawClipping", "estimateDngRawNoise", "assessDngRawWhatIf", "simulateDngRawWhatIf", "developDngImage", "resolveDngGainSwitch",
    // #557: the built-in representative light-source set, a static contract with no argument.
    "getRepresentativeLightSourceSet",
    // 2.25 (#621): JPEG bytes first, then a settings record that rejects keys outside JPEG_EXIF_CAPTURE_SETTING_KEYS (checked below);
    // and a reader of an engine-produced ExifCaptureFields record (parsePhotoMetadata, parseDngRawImage's exif) that takes five of its
    // fields and by design ignores the record's others.
    "setJpegExifCaptureSettings", "resolveJpegExifCaptureSettings",
    // 2.25 (#626): a look first, then an options record that rejects unknown options (checked below).
    "resolveMidGrayPinnedLook"
  ]);
  /*
   * 2.0.0: the parse*() record parsers and the functions that take a whole engine or versioned record
   * are strict too. They name the path of the record and the field, for example
   * `sceneIlluminationProfile has unknown field "unexpectedField".` (or, where an existing domain
   * message is kept, `<message> Unknown field "unexpectedField".`).
   */
  const RECORD_FUNCTIONS = new Set([
    "assessMtfOnlyPsfRenderability", "assessRadiometryReadiness", "assessSceneMaterialResponseFidelity",
    "calculateNativeRawRowBands", "createRollingShutterCaptureExposureSchedule", "createTtlScaledFlashProfile", "integrateDiscreteSpectralLineMeasure",
    "prepareColorMatchingFunctions", "prepareColorimetricSpectrum", "resolveAntiAliasingSpatialKernel",
    "resolveSceneIlluminationDiscreteLineMeasure", "serializeProductionImageFormationPlan", "validateCalculationQuality"
  ]);
  const namesUnknownField = (message: string | undefined): boolean => /unknown field "unexpectedField"/iu.test(message ?? "");

  it("classifies every root function, and every input-object function outside the lists rejects unknown fields", async () => {
    const unclassified: string[] = [];
    const misclassified: string[] = [];
    const lenientRecords: string[] = [];
    for (const [name, fn] of rootFunctions) {
      let message: string | undefined;
      let isConfiguration = false;
      try {
        const result = fn({ unexpectedField: 1 });
        if (result instanceof Promise) await result;
      } catch (error) {
        isConfiguration = error instanceof InvalidConfigurationError;
        message = error instanceof Error ? error.message : undefined;
      }
      const shared = isConfiguration && message === `${name} input has unknown field "unexpectedField".`;
      const takesRecord = (name.startsWith("parse") || RECORD_FUNCTIONS.has(name)) && !NO_INPUT_OBJECT.has(name);
      const listed = STRICT_WITH_DOMAIN_MESSAGE.has(name) || NO_INPUT_OBJECT.has(name) || RECORD_FUNCTIONS.has(name);
      if (takesRecord && !(isConfiguration && namesUnknownField(message))) lenientRecords.push(`${name}: ${message ?? "no error"}`);
      if (shared && listed) misclassified.push(name);
      if (!shared && !listed && !takesRecord) unclassified.push(`${name}: ${message ?? "no error"}`);
    }
    expect(unclassified).toEqual([]);
    expect(misclassified).toEqual([]);
    expect(lenientRecords).toEqual([]);
  });

  it("checks the records of the positional 2.25 functions (#620, #621, #626): unknown fields are domain errors, extra record fields are ignored where documented", async () => {
    expect(() => engine.serializeRewrittenDng({ bytes: new Uint8Array(8), unexpectedField: 1 } as never)).toThrow(new InvalidConfigurationError("serializeRewrittenDng: unknown input field \"unexpectedField\"."));
    expect(() => engine.resolveMidGrayPinnedLook(engine.STANDARD_LOOK, { linearMidGray: 0.18, unexpectedField: 1 } as never))
      .toThrow(new InvalidConfigurationError("resolveMidGrayPinnedLook: unknown option \"unexpectedField\"."));
    expect(() => engine.resolveMidGrayPinnedLook({ unexpectedField: 1 } as never, { linearMidGray: 0.18 })).toThrow(InvalidConfigurationError);
    const capture = await engine.simulateCapture({ scene: { preset: "uniform" }, output: { width: 8, height: 8, format: "jpeg" } });
    const jpeg = (capture.image as { jpeg?: Uint8Array }).jpeg!;
    expect(jpeg[0]).toBe(0xff);
    expect(() => engine.setJpegExifCaptureSettings(jpeg, { iso: 100, unexpectedField: 1 } as never))
      .toThrow(new InvalidConfigurationError("setJpegExifCaptureSettings: settings must be an object with only the documented keys. Unknown field \"unexpectedField\"."));
    expect(engine.setJpegExifCaptureSettings(jpeg, { iso: 100 })).toBeInstanceOf(Uint8Array);
    expect(() => engine.setJpegExifCaptureSettings({ unexpectedField: 1 } as never, {})).toThrow(new InvalidConfigurationError("setJpegExifCaptureSettings: jpeg must be a Uint8Array."));
    expect(engine.resolveJpegExifCaptureSettings({ exposureTimeSeconds: 0.01, fNumber: 2.8, iso: 200, focalLengthMillimeters: 50, focalLengthIn35mmFilmMillimeters: 50,
      make: "x", unexpectedField: 1 } as never)).toEqual({ exposureTimeSeconds: 0.01, fNumber: 2.8, iso: 200, focalLengthMillimeters: 50, focalLengthIn35mmFilmMillimeters: 50 });
    expect(() => engine.resolveJpegExifCaptureSettings(null as never)).toThrow(InvalidConfigurationError);
  });
});

describe("a missing, null or non-object sub-object fails with a domain error (2.0.0 pre-release review)", () => {
  const ev = (reference: string): { sourceOrigin: "photivra"; sourceReference: string; reuseStatus: "photivra-owned" }[] =>
    [{ sourceOrigin: "photivra", sourceReference: "test:" + reference, reuseStatus: "photivra-owned" }];
  const raster = { pixelWidth: 60, pixelHeight: 40 };
  const bounds = { left: -18, right: 18, top: -12, bottom: 12 };
  const meteringProfile = engine.parseExposureMeteringProfile({ schemaVersion: "0.1.0", profileId: "ttl-meter", scientificStatus: "approximation",
    inputDomain: "relative-pre-exposure-linear-signal", captureRegion: "oriented-active-capture", policy: { kind: "multi-zone-uniform" },
    target: { kind: "relative-signal-reference", targetRelativeSignal: 0.18, evidence: ev("target") }, evidence: ev("meter"), limitations: ["test"] });
  const captureGeometry = engine.resolveCaptureGeometry({ imagingArea: { widthMm: 36, heightMm: 24 }, nativeRaster: raster, orientation: "landscape" }).value;
  const zones = (signals: readonly number[], id: string): Record<string, unknown> => ({ measurementId: id, sceneStateId: "scene",
    inputDomain: "relative-pre-exposure-linear-signal", captureRegion: "oriented-active-capture", captureGeometry,
    processingState: { exposureSettingsApplied: false, whiteBalanceApplied: false, toneMappingApplied: false, displayGammaApplied: false, sharpeningApplied: false },
    samples: signals.map((value, i) => ({ sampleId: "z" + i, positionOrientedCaptureUv: { u: 0.25 + 0.5 * (i % 2), v: 0.25 + 0.5 * Math.floor(i / 2) },
      relativeLinearSignal: value, areaWeight: 1 })) });
  const rollingReadout = { readoutMode: "rolling", captureReadoutDurationSeconds: { value: 0.01, unit: "s", evidence: ev("r") },
    scanDirectionNative: { value: "top-to-bottom", evidence: ev("d") }, spatialSamplingSkewSeconds: { value: 0.01, unit: "s", evidence: ev("s") } };
  const video = { sequenceId: "clip-1", opticalState: { bodyId: "generic-body", bodyVersion: "1", lensId: "generic-50", lensVersion: "1", focalLengthMm: 50,
    aperture: 4, focusDistanceM: 5, captureMode: "video", outputWidth: 1920, outputHeight: 1080, frameRateHz: 24, stabilizationMode: "off" },
    shutterAngleDegrees: 180, frameCount: 3, sequenceSeedUint32: 1, iso: 400, automation: { ae: "locked", af: "manual", awb: "locked" }, timingEvidence: ev("t"),
    rollingShutter: { readout: rollingReadout, linkageEvidence: ev("l") } };
  const ttl = { meteringProfile, ambientSampleSet: zones([0.02, 0.02, 0.04, 0.04], "a"), preFlashSampleSet: zones([0.12, 0.12, 0.06, 0.06], "p"),
    preFlashPowerFraction: 1 / 32, ambientScaleToMainExposure: 0.5, flashExposureCompensationStops: 0, minimumPowerFraction: 1 / 128,
    guideNumber: { fullPowerGuideNumberMetersIso100: 40, iso: 100, apertureFNumber: 4 } };
  const rotation = { focalLengthMm: 50, imagePointMm: { x: 1, y: 2 }, timeSecondsFromExposureStart: 0.01,
    angularVelocityRadPerSec: { pitch: 0.1, yaw: 0.1, roll: 0.1 }, samplingPitchMicrometers: { x: 4, y: 4 } };
  const cases: readonly [string, Record<string, unknown>][] = [
    ["estimateCameraShakeBlur", { focalLengthMm: 50, shutterSeconds: 1 / 30, angularVelocityRadPerSec: { yaw: 0.01, pitch: 0 }, stabilizationStopsEquivalent: 0 }],
    ["calculateProjectedMotionBlur", { focalLengthMm: 50, shutterSeconds: 1 / 100, positionM: { x: 0, y: 0, z: 10 }, velocityMps: { x: 1, y: 0, z: 0 } }],
    ["calculateCameraRotationImageMapping", rotation],
    ["calculateInverseCameraRotationImageMapping", rotation],
    ["transformNativeRasterPointToOriented", { point: { x: 1, y: 1 }, nativeRaster: raster, orientation: "portrait-clockwise" }],
    ["transformOrientedRasterPointToNative", { point: { x: 1, y: 1 }, nativeRaster: raster, orientation: "portrait-clockwise" }],
    ["transformNativeRasterVectorToOriented", { vector: { x: 1, y: 1 }, orientation: "portrait-clockwise" }],
    ["transformOrientedRasterVectorToNative", { vector: { x: 1, y: 1 }, orientation: "portrait-clockwise" }],
    ["transformNativeRasterRectToOriented", { rect: { x: 1, y: 1, width: 4, height: 2 }, nativeRaster: raster, orientation: "portrait-clockwise" }],
    ["transformOrientedRasterRectToNative", { rect: { x: 1, y: 1, width: 4, height: 2 }, nativeRaster: raster, orientation: "portrait-clockwise" }],
    ["mapOrientedPhysicalUvToImagePlanePoint", { uv: { u: 0.25, v: 0.5 }, orientedPhysicalBoundsFromOpticalAxisMm: bounds, orientation: "landscape" }],
    ["mapImagePlanePointToOrientedPhysicalUv", { imagePlanePointMm: { x: 1, y: 1 }, orientedPhysicalBoundsFromOpticalAxisMm: bounds, orientation: "landscape" }],
    ["resolveCaptureGeometry", { imagingArea: { widthMm: 36, heightMm: 24 }, nativeRaster: raster, orientation: "landscape",
      activeCaptureRect: { x: 0, y: 0, width: 60, height: 40 }, outputCropRect: { x: 0, y: 0, width: 60, height: 40 }, outputRaster: { pixelWidth: 30, pixelHeight: 20 } }],
    ["calculateActiveCaptureFieldOfView", { imagingArea: { widthMm: 36, heightMm: 24 }, nativeRaster: raster, orientation: "landscape",
      activeCaptureRect: { x: 0, y: 0, width: 60, height: 40 }, focalLengthMm: 50 }],
    ["calculateOutputFieldOfView", { imagingArea: { widthMm: 36, heightMm: 24 }, nativeRaster: raster, orientation: "landscape",
      activeCaptureRect: { x: 0, y: 0, width: 60, height: 40 }, outputCropRect: { x: 0, y: 0, width: 60, height: 40 }, focalLengthMm: 50 }],
    ["resolveVideoFrameSequence", video],
    ["resolveTtlFlashExposure", ttl],
    ["meterRelativeExposure", { profile: meteringProfile, sampleSet: zones([0.1, 0.2, 0.3, 0.4], "m") }]
  ];

  it.each(cases)("%s: the valid input succeeds and every sub-object variant fails with a domain error", async (name, input) => {
    const fn = engine[name as keyof typeof engine] as (value: unknown) => unknown;
    expect(() => fn(input), name).not.toThrow();
    const { probedPaths, escaped } = await probeSubObjects(fn, input);
    expect(probedPaths).toBeGreaterThan(0);
    expect(escaped).toEqual([]);
  });

  it("simulateCapture: a camera preset object with a missing, null or non-object part fails with a domain error", async () => {
    const camera = structuredClone(engine.resolveGenericEquipmentTierCatalog({ presetVersion: "2.0.0" })[2]!);
    const run = (options: unknown): unknown => engine.simulateCapture(options as never);
    await expect(engine.simulateCapture({ camera, scene: { preset: "uniform" }, output: { width: 1, height: 1 } })).resolves.toBeDefined();
    await expect(engine.simulateCapture({ camera: { body: 1, lens: 1 } as never, scene: { preset: "uniform" } }))
      .rejects.toThrow(InvalidConfigurationError);
    const { probedPaths, escaped } = await probeSubObjects(run, { camera, scene: { preset: "uniform" }, output: { width: 1, height: 1 } },
      { include: (path) => /^camera\.(body|lens)(\.[^.]+)?$/u.test(path) });
    expect(probedPaths).toBeGreaterThan(15);
    expect(escaped).toEqual([]);
    await expect(engine.simulateCapture({ scene: { preset: "uniform" }, output: { width: 1, height: 1, whiteBalance: { channelGains: null } as never } }))
      .rejects.toThrow(new InvalidConfigurationError("output.whiteBalance.channelGains must be an object."));
  });
});

// capture-20 (#698): the release-sequence and focus-control functions an app calls on every shutter press. The {} probe above
// passes for them only because their first check is on a scalar; here each starts from a valid input and loses one sub-object.
describe("release and focus root functions: a missing sub-object fails with a domain error (capture-20)", () => {
  const ev = (ref: string): { sourceOrigin: "photivra"; sourceReference: string; reuseStatus: "photivra-owned" }[] =>
    [{ sourceOrigin: "photivra", sourceReference: "test:" + ref, reuseStatus: "photivra-owned" }];
  const tier = engine.resolveGenericEquipmentTierCatalog({ presetVersion: "2.0.0" }).find((p) => p.tier === "professional")!;
  const exposureCapabilities = engine.resolveGenericEquipmentExposureCapabilities({ bodyProfile: tier.body.exposure, lensProfile: tier.lens.exposure,
    selectedFocalLengthMm: tier.lens.exposure.focalLengthMmRange.value.minimum });
  const baseState = { exposure: { aperture: 8, shutterSeconds: 1 / 125, iso: 400 }, focus: { kind: "finite", distanceM: 5 },
    automation: { ae: "locked", af: "locked", awb: "locked" } };
  const profile = engine.parseFocusControlProfile({ schemaVersion: "0.1.0", profileId: "focus", profileVersion: "1.0.0", scientificStatus: "approximation",
    supportedModes: ["manual", "single-af", "continuous-af"], actuator: { kind: "ideal-instantaneous", evidence: ev("actuator") },
    continuousTargetLossPolicy: "hold-last-focus-require-explicit-reacquisition", supportedReleasePriorities: ["focus-priority", "release-priority", "balanced"],
    evidence: ev("profile"), limitations: ["test"] });
  const state = engine.createFocusControlState({ stateId: "s", profile, mode: "single-af", initialFocus: { kind: "finite", distanceM: 5 } });
  const observation = { kind: "finite-surface", targetId: "t", focusAreaId: "a", observedAtSeconds: 1, longitudinalDistanceM: 2 };
  const cases: readonly [string, Record<string, unknown>][] = [
    ["resolveReleaseSequence", { sequenceId: "r", releaseRequestTimeSeconds: 0, sequenceSeedUint32: 1, drive: { kind: "single" },
      bracket: { kind: "exposure", axis: "shutter", offsetsStops: [0] }, baseState, releaseCapabilities: tier.body.release, exposureCapabilities }],
    ["resolveFocusTargetObservation", { state, stateId: "s2", event: "acquire", observation }],
    ["setFocusLock", { state, stateId: "s3", locked: true, eventTimeSeconds: 1 }],
    ["setManualFocusState", { state: engine.createFocusControlState({ stateId: "m", profile, mode: "manual", initialFocus: { kind: "infinity" } }), stateId: "s4", focus: { kind: "finite", distanceM: 3 }, eventTimeSeconds: 1, commandId: "c" }],
    ["assessFocusReleaseGate", { state, profile, priority: "focus-priority" }],
    // capture-32 (#698): the cancel function takes the scheduled sequence the resolver returns.
    ["createCancelledReleaseSequence", { sequence: engine.resolveReleaseSequence({ sequenceId: "r", releaseRequestTimeSeconds: 0, sequenceSeedUint32: 1,
      drive: { kind: "single" }, bracket: { kind: "none" }, baseState: baseState as never, releaseCapabilities: tier.body.release, exposureCapabilities }), completedFrameCount: 1, cancelledAtSeconds: 1 }]
  ];
  it.each(cases)("%s: the valid input succeeds and every sub-object variant fails with a domain error", async (name, input) => {
    const fn = engine[name as keyof typeof engine] as (value: unknown) => unknown;
    expect(() => fn(input), name).not.toThrow();
    const { probedPaths, escaped } = await probeSubObjects(fn, input);
    expect(probedPaths).toBeGreaterThan(0);
    expect(escaped).toEqual([]);
  });
});

describe("nested objects reject unknown fields (2.0.0 pre-release review)", () => {
  const ev = [{ sourceOrigin: "photivra", sourceReference: "test:e", reuseStatus: "photivra-owned" }];
  it("estimateCameraShakeBlur angularVelocityRadPerSec, calculateProjectedMotionBlur positionM/velocityMps and the rotation mappings", () => {
    expect(() => engine.estimateCameraShakeBlur({ focalLengthMm: 50, shutterSeconds: 1 / 30, angularVelocityRadPerSec: { yaw: 0, pitch: 0, roll: 5 },
      stabilizationStopsEquivalent: 0 } as never)).toThrow(new InvalidConfigurationError("angularVelocityRadPerSec has unknown field \"roll\"."));
    expect(() => engine.calculateProjectedMotionBlur({ focalLengthMm: 50, shutterSeconds: 0.01, positionM: { x: 0, y: 0, z: 10, w: 1 },
      velocityMps: { x: 1, y: 0, z: 0 } } as never)).toThrow(new InvalidConfigurationError("positionM has unknown field \"w\"."));
    expect(() => engine.calculateProjectedMotionBlur({ focalLengthMm: 50, shutterSeconds: 0.01, positionM: { x: 0, y: 0, z: 10 },
      velocityMps: { x: 1, y: 0, z: 0, speed: 1 } } as never)).toThrow(new InvalidConfigurationError("velocityMps has unknown field \"speed\"."));
    expect(() => engine.calculateCameraRotationImageMapping({ focalLengthMm: 50, imagePointMm: { x: 0, y: 0 }, timeSecondsFromExposureStart: 0,
      angularVelocityRadPerSec: { pitch: 0, yaw: 0, roll: 0, tilt: 1 } } as never)).toThrow(new InvalidConfigurationError("angularVelocityRadPerSec has unknown field \"tilt\"."));
  });

  it("resolveVideoFrameSequence automation and rollingShutter, and the TTL guideNumber", () => {
    const optical = { bodyId: "generic-body", bodyVersion: "1", lensId: "generic-50", lensVersion: "1", focalLengthMm: 50, aperture: 4, focusDistanceM: 5,
      captureMode: "video", outputWidth: 1920, outputHeight: 1080, frameRateHz: 24, stabilizationMode: "off" };
    const base = { sequenceId: "clip-1", opticalState: optical, shutterAngleDegrees: 180, frameCount: 3, sequenceSeedUint32: 1, iso: 400,
      automation: { ae: "locked", af: "manual", awb: "locked" }, timingEvidence: ev };
    expect(() => engine.resolveVideoFrameSequence({ ...base, automation: { ...base.automation, awbb: "continuous" } } as never))
      .toThrow(new InvalidConfigurationError("resolveVideoFrameSequence automation has unknown field \"awbb\"."));
    expect(() => engine.resolveVideoFrameSequence({ ...base, rollingShutter: { readout: {}, linkageEvidence: ev, skewSeconds: 99 } } as never))
      .toThrow(new InvalidConfigurationError("resolveVideoFrameSequence rollingShutter has unknown field \"skewSeconds\"."));
    expect(() => engine.resolveVideoFrameSequence({ ...base, rollingShutter: null } as never))
      .toThrow(new InvalidConfigurationError("resolveVideoFrameSequence rollingShutter must be an object."));
    expect(() => engine.resolveTtlFlashExposure({ guideNumber: { fullPowerGuideNumberMetersIso100: 40, iso: 100, apertureFNumber: 4, isoo: 400 },
      ambientSampleSet: {}, preFlashSampleSet: {} } as never))
      .toThrow(new InvalidConfigurationError("resolveTtlFlashExposure guideNumber has unknown field \"isoo\"."));
  });

  it("simulateCapture rejects unknown fields in a camera preset object and jpegQuantizationStep outside JPEG", async () => {
    const preset = engine.resolveGenericEquipmentTierCatalog({ presetVersion: "2.0.0" })[2]!;
    const withTop = { ...structuredClone(preset), bogusField: 1 };
    await expect(engine.simulateCapture({ camera: withTop as never, scene: { preset: "uniform" } }))
      .rejects.toThrow(new InvalidConfigurationError("camera has unknown field \"bogusField\"."));
    const withBody = structuredClone(preset) as unknown as { body: Record<string, unknown>; lens: Record<string, unknown> & { matchedReference: Record<string, unknown> } };
    withBody.body.bogus = 2;
    await expect(engine.simulateCapture({ camera: withBody as never, scene: { preset: "uniform" } }))
      .rejects.toThrow(new InvalidConfigurationError("camera.body has unknown field \"bogus\"."));
    const withLens = structuredClone(preset) as unknown as typeof withBody;
    withLens.lens.matchedReference.transmissionPercent = 90;
    await expect(engine.simulateCapture({ camera: withLens as never, scene: { preset: "uniform" } }))
      .rejects.toThrow(new InvalidConfigurationError("camera.lens.matchedReference has unknown field \"transmissionPercent\"."));
    const withProfileField = structuredClone(preset) as unknown as { body: { whiteBalance: Record<string, unknown> } };
    withProfileField.body.whiteBalance.bogus = 3;
    await expect(engine.simulateCapture({ camera: withProfileField as never, scene: { preset: "uniform" } })).rejects.toThrow(InvalidConfigurationError);
    await expect(engine.simulateCapture({ scene: { preset: "uniform" }, output: { width: 2, height: 2, format: "png", jpegQuantizationStep: 9999 } }))
      .rejects.toThrow(new InvalidConfigurationError("output.jpegQuantizationStep applies only to output.format \"jpeg\"."));
    await expect(engine.simulateCapture({ scene: { preset: "uniform" }, output: { width: 2, height: 2, jpegQuantizationStep: 2 } }))
      .rejects.toThrow(InvalidConfigurationError);
  });
});

describe("a caller camera preset's ranges are checked when the request is read (#906)", () => {
  type Preset = { body: { exposure: { shutter: { durationSecondsRange: { value: { minimum: number; maximum: number } } } } };
    lens: { exposure: { focalLengthMmRange: { value: { maximum: number } }; aperture: { widestAvailableFNumber: unknown; narrowestAvailableFNumber: { value: number } } };
      matchedReference: Record<string, unknown>; evidence?: unknown } };
  const tiers = engine.resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" });
  const copy = (change: (preset: Preset) => void = () => undefined): engine.GenericEquipmentTierPreset => {
    const preset = structuredClone(tiers[2]!) as unknown as Preset;
    change(preset);
    return preset as unknown as engine.GenericEquipmentTierPreset;
  };
  const at = (camera: engine.GenericEquipmentTierPreset, more: Partial<engine.SimulateCaptureOptions> = {}): Promise<unknown> =>
    engine.simulateCapture({ camera, scene: { preset: "uniform" }, output: { width: 8, height: 8 }, ...more });
  const manual = (shutterSeconds: number, fNumber = 8): Partial<engine.SimulateCaptureOptions> => ({ lens: { fNumber }, exposure: { mode: "manual", shutterSeconds, iso: 100 } });
  const refused = (camera: engine.GenericEquipmentTierPreset, text: string): Promise<void> => expect(at(camera)).rejects.toThrow(new InvalidConfigurationError(text));
  const next = (value: number, direction: 1 | -1): number => {
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    view.setBigUint64(0, view.getBigUint64(0) + BigInt(direction));
    return view.getFloat64(0);
  };

  it("renders each end and refuses the next double outside it with the field's name", async () => {
    await expect(at(copy((p) => { p.body.exposure.shutter.durationSecondsRange.value.maximum = 1e12; }), manual(1e12))).resolves.toBeDefined();
    await refused(copy((p) => { p.body.exposure.shutter.durationSecondsRange.value.maximum = next(1e12, 1); }),
      "camera.body.exposure.shutter.durationSecondsRange.value.maximum must be at most 1e12 s.");
    await expect(at(copy((p) => { p.lens.exposure.aperture.narrowestAvailableFNumber.value = 1000; }), manual(1 / 125, 1000))).resolves.toBeDefined();
    await refused(copy((p) => { p.lens.exposure.aperture.narrowestAvailableFNumber.value = next(1000, 1); }),
      "camera.lens.exposure.aperture.narrowestAvailableFNumber.value must be at most 1000.");
    const widest = (fNumber: number) => (p: Preset): void => {
      p.lens.exposure.aperture.widestAvailableFNumber = { kind: "constant", fNumber: { value: fNumber, evidence: (p.lens.exposure.aperture.narrowestAvailableFNumber as { evidence?: unknown }).evidence } };
    };
    await expect(at(copy(widest(0.5)), manual(1 / 125, 0.5))).resolves.toBeDefined();
    await refused(copy(widest(next(0.5, -1))), "camera.lens.exposure.aperture.widestAvailableFNumber must be at least 0.5.");
    for (const transmission of [0, 1]) await expect(at(copy((p) => { p.lens.matchedReference.transmission = transmission; }))).resolves.toBeDefined();
    const transmissionText = "camera.lens.matchedReference.transmission must be a number from 0 to 1.";
    for (const transmission of [next(1, 1), -0.5, Number.NaN, "0.9"]) await refused(copy((p) => { p.lens.matchedReference.transmission = transmission; }), transmissionText);
    await refused(copy((p) => { delete p.lens.matchedReference.transmission; }), transmissionText);
  }, scaledTimeout(60_000));

  it("refuses a piecewise widest f-number with a sample below 0.5, and renders the three shipped tier presets copied", async () => {
    const piecewise = (a: number) => (p: Preset): void => {
      p.lens.exposure.focalLengthMmRange.value.maximum = 51;
      p.lens.exposure.aperture.widestAvailableFNumber = { kind: "piecewise-linear-by-focal-length",
        samples: { value: [{ focalLengthMm: 50, fNumber: a }, { focalLengthMm: 51, fNumber: 0.5 }], evidence: (p.lens.exposure.aperture.narrowestAvailableFNumber as { evidence?: unknown }).evidence } };
    };
    await refused(copy(piecewise(0.4)), "camera.lens.exposure.aperture.widestAvailableFNumber must be at least 0.5.");
    await expect(at(copy(piecewise(0.5)), { lens: { fNumber: 0.5 } })).resolves.toBeDefined();
    for (const tier of tiers) await expect(at(structuredClone(tier) as engine.GenericEquipmentTierPreset), tier.tier).resolves.toBeDefined();
  }, scaledTimeout(60_000));

  it("renders one request with every end at its limit (1 ns to 1e12 s, f/0.5 to f/1000, the least flash, Auto ISO)", async () => {
    const camera = copy((p) => {
      p.body.exposure.shutter.durationSecondsRange.value = { minimum: 1e-9, maximum: 1e12 };
      p.lens.exposure.aperture.narrowestAvailableFNumber.value = 1000;
      p.lens.exposure.aperture.widestAvailableFNumber = { kind: "constant", fNumber: { value: 0.5, evidence: (p.lens.exposure.aperture.narrowestAvailableFNumber as { evidence?: unknown }).evidence } };
    });
    const leastFlash = { flash: { output: { guideNumberM: 1e-80 }, powerFraction: 1e-80, position: { xM: 1e6, yM: 1e6, heightM: 1e-3 } } };
    for (const [shutterSeconds, fNumber] of [[1e-9, 0.5], [1e12, 1000], [1e-9, 1000], [1e12, 0.5]] as const)
      await expect(at(camera, { scene: { preset: "uniform", reflectance: 1 }, illumination: leastFlash, lens: { fNumber }, exposure: { mode: "manual", shutterSeconds, iso: "auto" } }),
        shutterSeconds + " s, f/" + fNumber).resolves.toBeDefined();
  }, scaledTimeout(60_000));
});

describe("a caller camera preset's ISO descriptions must agree (#906)", () => {
  type IsoPreset = { body: {
    exposure: { iso: { range: { value: { minimum: number; maximum: number } }; settingGrid: { kind: string; values?: { value: number[] } } } };
    iso: { standard: { exposureIndexRange: { minimum: number; maximum: number }; settingGrid: { kind: string; values?: number[] } }; autoIso: { standardExposureIndexRange: { minimum: number; maximum: number } } };
    signalChain: { captureModeBindings: { standardRegimeBands: Record<string, unknown>[] }[] };
    readout: { profile: { regimes: Record<string, unknown>[] } }[] } };
  const professional = engine.resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" })[2]!;
  const preset = (change: (p: IsoPreset) => void): engine.GenericEquipmentTierPreset => {
    const p = structuredClone(professional) as unknown as IsoPreset;
    change(p);
    return p as unknown as engine.GenericEquipmentTierPreset;
  };
  /** Adds `iso` below 100 or above the top to body.exposure.iso. */
  const exposureIso = (p: IsoPreset, iso: number): void => {
    const i = p.body.exposure.iso;
    if (iso < 100) { i.range.value.minimum = iso; i.settingGrid.values!.value.unshift(iso); } else { i.range.value.maximum = iso; i.settingGrid.values!.value.push(iso); }
  };
  /** The same in body.iso. */
  const profileIso = (p: IsoPreset, iso: number): void => {
    const s = p.body.iso.standard, auto = p.body.iso.autoIso.standardExposureIndexRange;
    if (iso < 100) { s.exposureIndexRange.minimum = iso; s.settingGrid.values!.unshift(iso); auto.minimum = iso; } else { s.exposureIndexRange.maximum = iso; s.settingGrid.values!.push(iso); auto.maximum = iso; }
  };
  /** A regime band and a readout regime for `iso`, cloned from the nearest ones. */
  const regimes = (p: IsoPreset, iso: number): void => {
    const bands = p.body.signalChain.captureModeBindings[0]!.standardRegimeBands, low = iso < 100;
    const band = { ...structuredClone(low ? bands[0]! : bands[bands.length - 1]!), minimumExposureIndex: iso, maximumExposureIndex: iso, readoutRegimeId: "iso-x" };
    if (low) bands.unshift(band); else bands.push(band);
    for (const asset of p.body.readout) {
      const list = asset.profile.regimes, regime = { ...structuredClone(low ? list[0]! : list[list.length - 1]!), regimeId: "iso-x" };
      if (low) list.unshift(regime); else list.push(regime);
    }
  };
  const at = (camera: engine.GenericEquipmentTierPreset, exposure: NonNullable<engine.SimulateCaptureOptions["exposure"]>, illuminanceLux?: number): Promise<engine.SimulateCaptureResult> =>
    engine.simulateCapture({ camera, subjectDistanceM: 2, scene: { preset: "uniform" }, output: { width: 8, height: 8 }, exposure, ...(illuminanceLux === undefined ? {} : { illuminanceLux }) });
  const manual = (iso: number): NonNullable<engine.SimulateCaptureOptions["exposure"]> => ({ mode: "manual", shutterSeconds: 1 / 125, iso });
  const unresolved = (iso: number, cause: string): InvalidConfigurationError => new InvalidConfigurationError("camera.body.exposure.iso offers ISO " + iso +
    ", which camera.body.iso, camera.body.signalChain and camera.body.readout do not resolve: " + cause);

  it("refuses an offered ISO the preset's ISO profile, signal chain or readout cannot resolve, by those fields", async () => {
    const unsupported = "Requested standard exposure index is not supported by the selected ISO capability/mode.";
    for (const iso of [50, 51200]) {
      await expect(at(preset((p) => exposureIso(p, iso)), manual(iso)), "exposure only " + iso).rejects.toThrow(unresolved(iso, unsupported));
      await expect(at(preset((p) => { exposureIso(p, iso); profileIso(p, iso); }), manual(iso)), "and the ISO profile " + iso)
        .rejects.toThrow(unresolved(iso, "Standard ISO setting must match exactly one signal-chain regime band."));
      await expect(at(preset((p) => { exposureIso(p, iso); profileIso(p, iso); regimes(p, iso); }), manual(iso)), "and the regimes " + iso)
        .rejects.toThrow(unresolved(iso, "The bound readout regime declares an ISO-gain derivation for a different exposure index."));
    }
    await expect(at(preset((p) => { p.body.exposure.iso.settingGrid = { kind: "continuous-within-range" }; }), manual(110))).rejects.toThrow(unresolved(110, unsupported));
    await expect(at(preset((p) => { p.body.exposure.iso.settingGrid.values!.value.splice(1, 0, 110); }), manual(110))).rejects.toThrow(unresolved(110, unsupported));
  }, scaledTimeout(60_000));

  it("refuses a preset that does not offer ISO 100, the capture's exposure reference", async () => {
    const text = new InvalidConfigurationError("camera.body.exposure.iso must offer ISO 100, the capture's exposure reference.");
    const without = preset((p) => { const i = p.body.exposure.iso; i.range.value.minimum = 125; i.settingGrid.values!.value.splice(i.settingGrid.values!.value.indexOf(100), 1); });
    await expect(at(without, manual(125))).rejects.toThrow(text);
    await expect(at(preset((p) => { p.body.exposure.iso.settingGrid = { kind: "continuous-within-range" }; p.body.exposure.iso.range.value.minimum = 125; }), manual(125))).rejects.toThrow(text);
    await expect(at(preset((p) => { p.body.exposure.iso.settingGrid = { kind: "continuous-within-range" }; }), manual(100))).resolves.toBeDefined();
  }, scaledTimeout(60_000));

  it("Auto ISO on a lowest ISO of 64 steps over every setting; the tiers' Auto ISO choices are unchanged", async () => {
    // The whole stops from ISO 64 (64, 125, 250, ...) leave out ISO 100; the grid is kept whole, so Auto ISO can pick ISO 2000.
    const result = await at(preset((p) => exposureIso(p, 64)), { mode: "manual", shutterSeconds: 1 / 125, iso: "auto" }, 1000);
    expect(result.exposure.settings.iso).toBe(2000);
    // Measured on the parent commit (w3/p906l-before.txt) and unchanged.
    for (const tier of ["consumer", "prosumer", "professional"] as const) for (const [lux, settings] of [[1, { fNumber: 4, shutterSeconds: 1.024, iso: 3200 }],
      [1000, { fNumber: 4, shutterSeconds: 0.04296159314856946, iso: 100 }], [1e6, { fNumber: 16, shutterSeconds: 0.0006873854903771105, iso: 100 }]] as const) {
      const r = await engine.simulateCapture({ camera: tier, subjectDistanceM: 2, scene: { preset: "uniform" }, output: { width: 8, height: 8 }, illuminanceLux: lux, exposure: { mode: "program", iso: "auto" } });
      expect({ fNumber: r.exposure.settings.fNumber, shutterSeconds: r.exposure.settings.shutterSeconds, iso: r.exposure.settings.iso }, tier + " " + lux + " lux").toEqual(settings);
    }
  }, scaledTimeout(60_000));

  /** The ISOs added to all four ISO descriptions (range and grid, ISO profile, regime band, readout regime), every other range at its end. */
  const consistent = (isos: number[]): engine.GenericEquipmentTierPreset => preset((p) => {
    for (const iso of isos) {
      exposureIso(p, iso); profileIso(p, iso);
      const bands = p.body.signalChain.captureModeBindings[0]!.standardRegimeBands, low = iso < 100;
      const band = { ...structuredClone(low ? bands[0]! : bands[bands.length - 1]!), minimumExposureIndex: iso, maximumExposureIndex: iso, readoutRegimeId: "iso-x" + iso };
      if (low) bands.unshift(band); else bands.push(band);
      for (const asset of p.body.readout) {
        const list = asset.profile.regimes, regime = structuredClone(low ? list[0]! : list[list.length - 1]!) as { regimeId: string; exposureIndexGain: { analogGain: number; exposureIndex: number } };
        regime.exposureIndexGain.analogGain = regime.exposureIndexGain.analogGain * iso / regime.exposureIndexGain.exposureIndex;
        regime.regimeId = "iso-x" + iso; regime.exposureIndexGain.exposureIndex = iso;
        if (low) list.unshift(regime); else list.push(regime);
      }
    }
    const q = p as unknown as { body: { exposure: { shutter: { durationSecondsRange: { value: object } } } }; lens: { exposure: { aperture: Record<string, unknown> & { narrowestAvailableFNumber: { value: number; evidence: unknown } } } } };
    q.body.exposure.shutter.durationSecondsRange.value = { ...q.body.exposure.shutter.durationSecondsRange.value, minimum: 1e-9, maximum: 1e12 };
    const aperture = q.lens.exposure.aperture;
    aperture.narrowestAvailableFNumber.value = 1000;
    aperture.widestAvailableFNumber = { kind: "constant", fNumber: { value: 0.5, evidence: aperture.narrowestAvailableFNumber.evidence } };
  });

  it("refuses a lowest ISO below 1 and a highest ISO above 1e9 by name", async () => {
    const minimum = new InvalidConfigurationError("camera.body.exposure.iso.range.value.minimum must be at least 1.");
    const maximum = new InvalidConfigurationError("camera.body.exposure.iso.range.value.maximum must be at most 1e9.");
    // The next doubles below 1 and above 1e9; each rendered ISO 100 on the parent commit.
    await expect(at(preset((p) => { p.body.exposure.iso.range.value.minimum = 0.9999999999999999; }), manual(100))).rejects.toThrow(minimum);
    await expect(at(preset((p) => { p.body.exposure.iso.range.value.maximum = 1000000000.0000001; }), manual(100))).rejects.toThrow(maximum);
    // ISO 1e-300 added to body.exposure.iso only was refused with #885's strong-light text, a false cause.
    await expect(at(preset((p) => exposureIso(p, 1e-300)), manual(1e-300))).rejects.toThrow(minimum);
    await expect(at(preset((p) => exposureIso(p, 1e-300)), { mode: "shutter-priority", shutterSeconds: 1 / 125, iso: 1e-300 })).rejects.toThrow(minimum);
  }, scaledTimeout(60_000));

  describe("Auto ISO reads the ISO profile's availability and range (#906)", () => {
    type Profile = { autoIso: Record<string, unknown> & { standardExposureIndexRange?: { minimum: number; maximum: number } }; captureModePolicies: unknown[];
      standard: { exposureIndexRange: { maximum: number }; settingGrid: { values: number[] } } };
    const profile = (change: (iso: Profile) => void): engine.GenericEquipmentTierPreset => preset((p) => change(p.body.iso as unknown as Profile));
    const evidence = (professional as unknown as { body: { iso: { autoIso: { evidence: unknown } } } }).body.iso.autoIso.evidence;
    const policy = (captureModeId: string, autoIso: Record<string, unknown>): Record<string, unknown> => ({ captureModeId, standardExposureIndexRange: { minimum: 100, maximum: 25600 },
      expandedSettingIds: [], autoIso: { ...autoIso, evidence }, evidence });
    const range = (minimum: number, maximum: number) => (iso: Profile): void => { iso.autoIso.standardExposureIndexRange = { minimum, maximum }; };
    const modes: [string, NonNullable<engine.SimulateCaptureOptions["exposure"]>][] = [["manual", { mode: "manual", shutterSeconds: 1 / 125, iso: "auto" }],
      ["program", { mode: "program", iso: "auto" }], ["aperture-priority", { mode: "aperture-priority", iso: "auto", autoIso: { slowestPreferredShutterSeconds: 1 / 60 } }],
      ["shutter-priority", { mode: "shutter-priority", shutterSeconds: 1 / 125, iso: "auto" }]];
    const unavailable = (path: string, availability: string): InvalidConfigurationError =>
      new InvalidConfigurationError('exposure.iso "auto" needs a body with Auto ISO; ' + path + '.availability is "' + availability + '".');
    const empty = (minimum: number, maximum: number): InvalidConfigurationError => new InvalidConfigurationError("camera.body.iso.autoIso.standardExposureIndexRange (ISO " + minimum +
      " to " + maximum + ") holds none of camera.body.exposure.iso's settings.");

    it("keeps Auto ISO inside the profile's range in every mode, and reports the narrowed range", async () => {
      // [preset, ISO at 1e7 lux, ISO at 1e-3 lux]; on the parent commit every row gave 100 and 25600 (the whole body.exposure.iso range).
      const rows: [string, engine.GenericEquipmentTierPreset, number, number, number, number][] = [["200 to 25600", profile(range(200, 25600)), 200, 25600, 200, 25600],
        ["100 to 800", profile(range(100, 800)), 100, 800, 100, 800], ["150 to 900", profile(range(150, 900)), 200, 800, 150, 900],
        ["120 to 180, no whole stop inside", profile(range(120, 180)), 125, 160, 120, 180],
        ["a native-still policy, 400 to 1600", profile((iso) => { iso.captureModePolicies = [policy("native-still", { availability: "supported", standardExposureIndexRange: { minimum: 400, maximum: 1600 } })]; }),
          400, 1600, 400, 1600]];
      for (const [label, camera, bright, dim] of rows) for (const [mode, exposure] of modes) {
        expect((await at(camera, exposure, 1e7)).exposure.settings.iso, label + ", " + mode + ", 1e7 lux").toBe(bright);
        expect((await at(camera, exposure, 1e-3)).exposure.settings.iso, label + ", " + mode + ", 1e-3 lux").toBe(dim);
      }
      for (const [label, camera, , , minimum, maximum] of rows) {
        const result = await at(camera, modes[0]![1], 1e7);
        expect({ minimum: result.exposure.autoIso!.autoIsoMinimum, maximum: result.exposure.autoIso!.autoIsoMaximum }, label).toEqual({ minimum, maximum });
        expect(result.assumptions.find((a) => a.id === "exposure.autoIso")!.value, label).toMatchObject({ minimum, maximum });
      }
    }, scaledTimeout(120_000));

    it("refuses Auto ISO where the profile has none, or none of the body's settings in its range; a fixed ISO renders", async () => {
      const rows: [string, engine.GenericEquipmentTierPreset, InvalidConfigurationError][] = [
        ["unsupported", profile((iso) => { iso.autoIso = { availability: "unsupported", evidence }; }), unavailable("camera.body.iso.autoIso", "unsupported")],
        ["unknown", profile((iso) => { iso.autoIso = { availability: "unknown", evidence }; }), unavailable("camera.body.iso.autoIso", "unknown")],
        ["a native-still policy without Auto ISO", profile((iso) => { iso.captureModePolicies = [policy("native-still", { availability: "unsupported" })]; }),
          unavailable("camera.body.iso.captureModePolicies[0].autoIso", "unsupported")],
        ["101 to 120", profile(range(101, 120)), empty(101, 120)],
        ["standard to 51200, Auto ISO 32000 to 51200", profile((iso) => { iso.standard.exposureIndexRange.maximum = 51200; iso.standard.settingGrid.values.push(32000, 40000, 51200);
          range(32000, 51200)(iso); }), empty(32000, 51200)]];
      for (const [label, camera, text] of rows) {
        for (const [mode, exposure] of modes) await expect(at(camera, exposure), label + ", " + mode).rejects.toThrow(text);
        expect((await at(camera, manual(100))).exposure.settings.iso, label + ", fixed ISO").toBe(100);
      }
    }, scaledTimeout(60_000));

    it("holds exposure.autoIso.limits to the narrowed range with the existing text", async () => {
      const camera = profile(range(200, 25600)), limited = (minimum: number, maximum: number): NonNullable<engine.SimulateCaptureOptions["exposure"]> =>
        ({ mode: "manual", shutterSeconds: 1 / 125, iso: "auto", autoIso: { limits: { minimum, maximum } } });
      await expect(at(camera, limited(100, 6400), 1e7)).rejects.toThrow(
        new InvalidConfigurationError("exposure.autoIso.limits.minimum (ISO 100) must be within the body's Auto ISO range, ISO 200 to 25600."));
      expect((await at(camera, limited(200, 800), 1e7)).exposure.settings.iso).toBe(200);
    }, scaledTimeout(30_000));

    it("leaves what rendered or was refused before: the exposure field's refusal, a wider profile, a whole-stop grid, another mode's policy", async () => {
      const exposureField = preset((p) => { (p.body.exposure.iso as unknown as { autoIso: { value: string } }).autoIso.value = "unsupported"; });
      for (const [mode, exposure] of modes) await expect(at(exposureField, exposure), mode).rejects.toThrow(
        new InvalidConfigurationError('exposure.iso "auto" needs a body with Auto ISO; this camera\'s Auto ISO is unsupported.'));
      const same: [string, engine.GenericEquipmentTierPreset][] = [["wider", profile((iso) => { iso.standard.exposureIndexRange.maximum = 51200; iso.standard.settingGrid.values.push(32000, 40000, 51200);
        iso.autoIso.standardExposureIndexRange!.maximum = 51200; })],
      ["whole stops", profile((iso) => { iso.standard.settingGrid.values = iso.standard.settingGrid.values.filter((v) => Math.log2(v / 100) % 1 === 0); })],
      ["another mode's policy", profile((iso) => { iso.captureModePolicies = [policy("video", { availability: "supported", standardExposureIndexRange: { minimum: 400, maximum: 1600 } })]; })]];
      for (const [label, camera] of same) for (const [mode, exposure] of modes) {
        expect((await at(camera, exposure, 1e7)).exposure.settings.iso, label + ", " + mode).toBe(100);
        expect((await at(camera, exposure, 1e-3)).exposure.settings.iso, label + ", " + mode).toBe(25600);
      }
    }, scaledTimeout(60_000));
  });

  it("renders ISO 1 to 1e9 with every other range at its end; only a 2e-294 reflectance at ISO 1, f/1000 and 1 ns is refused, by #885", async () => {
    const camera = consistent([1, 1e9]);
    const DEEP_RED = { kind: "spectrum", spectrum: { kind: "tabulated", samples: [{ wavelengthNanometers: 380, value: 1e-9 }, { wavelengthNanometers: 770, value: 1e-9 },
      { wavelengthNanometers: 771, value: 1 }, { wavelengthNanometers: 780, value: 1 }] } } as const;
    const near = { xM: 0, yM: 0, heightM: 0.001 };
    const brightest = { flash: { illuminant: DEEP_RED, output: { candelaSeconds: 1e9 }, position: near },
      points: Array.from({ length: 8 }, () => ({ illuminant: "cie-a" as const, position: near, intensity: { candela: 1e9 } })) };
    const leastFlash = { flash: { output: { guideNumberM: 1e-80 }, powerFraction: 1e-80, position: { xM: 1e6, yM: 1e6, heightM: 1e-3 } } };
    const scenes: [string, Partial<engine.SimulateCaptureOptions>][] = [["dim", { scene: { preset: "uniform", reflectance: 2e-294 } }], ["18 %", {}],
      ["brightest", { scene: { preset: "uniform", reflectance: 1 }, illumination: brightest }], ["least flash", { scene: { preset: "uniform", reflectance: 1 }, illumination: leastFlash }]];
    const requests: [string, engine.SimulateCaptureOptions][] = [];
    const base = { camera, subjectDistanceM: 2, scene: { preset: "uniform" }, output: { width: 8, height: 8 } } as const;
    for (const iso of [1, 1e9, "auto"] as const) {
      for (const [fNumber, shutterSeconds] of [[1000, 1e-9], [0.5, 1e12], [1000, 1e12], [0.5, 1e-9]] as const) for (const [name, more] of scenes)
        requests.push(["ISO " + iso + " f/" + fNumber + " " + shutterSeconds + " s " + name, { ...base, ...more, lens: { fNumber }, exposure: { mode: "manual", shutterSeconds, iso } }]);
      // Aperture priority with Auto ISO needs exposure.autoIso.slowestPreferredShutterSeconds; it is left out.
      for (const mode of ["program", "aperture-priority", "shutter-priority"] as const) if (!(mode === "aperture-priority" && iso === "auto")) for (const [name, more] of scenes.slice(0, 3))
        requests.push([mode + " ISO " + iso + " " + name, { ...base, ...more, exposure: { mode, iso, ...(mode === "shutter-priority" ? { shutterSeconds: 1 / 125 } : {}) } }]);
    }
    const refused: string[] = [];
    for (const [label, options] of requests) {
      try { expect((await engine.simulateCapture(options)).image.samples.length, label).toBe(8 * 8 * 3); }
      catch (error) {
        expect(error, label).toBeInstanceOf(InvalidConfigurationError);
        expect((error as Error).message, label).toMatch(/^The scene's metered luminance \(.* cd\/m²\) is too low for exposure\.standardExposureIlluminanceLux: raise the scene's reflectance/u);
        refused.push(label);
      }
    }
    expect(requests.length).toBe(72);
    expect(refused).toEqual(["ISO 1 f/1000 1e-9 s dim"]);
  }, scaledTimeout(120_000));
});

describe("lens.vignetting's profile is checked when the request is read (#908)", () => {
  it("refuses a profile without coefficients, a kind of its own, wrong types or no throughput, in the capture and the display view; a valid profile renders", async () => {
    // Before: the capture failed with InvalidScientificInputError "Radial throughput requires a declared profile and coefficients." (or the
    // profile's own text), the display view with "profile.coefficients must be an object.", neither naming the option.
    const valid = { normalizationRadiusMm: 21.6, maximumNormalizedRadius: 1.2, coefficients: { r2: -0.2, r4: 0, r6: 0 } };
    const request = (vignetting: unknown): engine.SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, output: { width: 8, height: 8 },
      scene: { preset: "slanted-edge" }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 }, lens: { vignetting } } as engine.SimulateCaptureOptions);
    for (const [label, vignetting, text] of [
      ["{}", {}, "profile.coefficients must be an object."],
      // #928: the profile's fields only, by name (before, a kind was refused only for its missing coefficients).
      ["kind cos4", { kind: "cos4" }, "Unknown lens.vignetting field: kind."],
      ["coefficients a string", { ...valid, coefficients: "r2" }, "lens.vignetting.coefficients must be an object."],
      ["r2 a string", { ...valid, coefficients: { r2: "-0.2", r4: 0, r6: 0 } }, "profile.coefficients.r2 must be finite."],
      ["throughput reaching zero", { ...valid, coefficients: { r2: -1, r4: 0, r6: 0 } },
        "Illumination vignetting profile must keep relative linear throughput strictly greater than zero over maximumNormalizedRadius."]] as const) {
      const error = new InvalidConfigurationError(/lens\.vignetting/.test(text) ? text : "lens.vignetting: " + text);
      await expect(engine.simulateCapture(request(vignetting)), label).rejects.toThrow(error);
      await expect(engine.simulateDisplayView(request(vignetting), { width: 8, height: 8 }), "view, " + label).rejects.toThrow(error);
    }
    await expect(engine.simulateCapture(request(valid))).resolves.toBeDefined();
    await expect(engine.simulateDisplayView(request(valid), { width: 8, height: 8 })).resolves.toBeDefined();
  }, scaledTimeout(60_000));
});

describe("lens.psf's profile is checked when the request is read (#908)", () => {
  // Before: a malformed profile failed with a raw TypeError ("….nodes ?? []).map is not a function", "Cannot read properties of undefined")
  // or the parser's text without the option's name; a field grid short of the frame's sites failed in the calculation with
  // InvalidScientificInputError "fieldPointMm.x lies outside the declared PSF profile grid; extrapolation is not permitted."
  type Psf = { configuration: { psf: { profile: { interpolation: string; axes: { fieldXmm: number[]; fieldYmm: number[] };
    nodes: { coordinate: { fieldXmm: number; fieldYmm: number }; kernel: Record<string, unknown> }[] } } } };
  const request = (pitch: number, lens: object): engine.SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, scene: { preset: "slanted-edge" },
    output: { width: 8, height: 8 }, exposure: { mode: "manual", shutterSeconds: 30, iso: 100 }, lens: { ideal: { focalLengthMm: 1 }, fNumber: 8, ...lens },
    sensor: { pixelPitchMicrometers: pitch } } as engine.SimulateCaptureOptions);
  // The diffraction PSF of a 100 µm capture (8×8 sites, 10×10 native): its field grid spans ±0.5 mm, the outer site centres sit 0.45 mm from the axis.
  const source = async (projection?: string): Promise<Psf> => structuredClone((await engine.simulateCapture(request(100,
    { ...(projection ? { projection } : {}), diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }))).request.diffraction!.psf) as unknown as Psf;
  const GRID = "lens.psf: fieldPointMm.x lies outside the declared PSF profile grid; extrapolation is not permitted. The profile's field grid must cover the frame's sites (to ";

  it("refuses a malformed profile by name in the capture and the ideal reference, after the refusals of lens.psf with another option, the display view and a layered scene", async () => {
    const psf = await source();
    const viewRefusal = new InvalidConfigurationError("simulateDisplayView does not support lens.psf: only the engine-built diffraction kernels (lens.diffraction) are tabulated.");
    for (const [label, change, text] of [
      ["nodes 5", (p: Psf): void => { (p.configuration.psf.profile as { nodes: unknown }).nodes = 5; }, "lensPsfProfile.nodes must be an array."],
      ["no profile", (p: Psf): void => { delete (p.configuration.psf as { profile?: unknown }).profile; }, "lensPsfProfile must be an object."],
      ["no configuration.psf", (p: Psf): void => { delete (p.configuration as { psf?: unknown }).psf; }, "lensPsfProfile must be an object."],
      ["a kernel pitch a string", (p: Psf): void => { p.configuration.psf.profile.nodes[0]!.kernel.samplePitchMicrometersX = "100"; },
        "lensPsfProfile.nodes[0].kernel.samplePitchMicrometersX must be finite."]] as const) {
      const bad = structuredClone(psf);
      change(bad);
      const error = new InvalidConfigurationError("lens.psf: " + text);
      await expect(engine.simulateCapture(request(100, { psf: bad })), label).rejects.toThrow(error);
      await expect(engine.simulateDisplayView(request(100, { psf: bad }), { width: 8, height: 8 }), "view, " + label).rejects.toThrow(viewRefusal);
    }
    await expect(engine.simulateDisplayView(request(100, { psf }), { width: 8, height: 8 })).rejects.toThrow(viewRefusal);
    // A refusal that holds whatever the profile is comes first: the combinations with lens.diffraction and lens.defocus, and a
    // layered scene. The ideal reference checks the profile as the capture does.
    const bad = structuredClone(psf);
    delete (bad.configuration.psf as { profile?: unknown }).profile;
    await expect(engine.simulateCapture(request(100, { psf: bad, diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }))).rejects.toThrow(
      new InvalidConfigurationError("lens.diffraction cannot be combined with lens.psf: diffraction would be counted twice."));
    await expect(engine.simulateCapture(request(100, { psf: bad, defocus: { model: "geometric-disc" } }))).rejects.toThrow(
      new InvalidConfigurationError("lens.defocus cannot be combined with lens.psf: a caller PSF declares its own defocus, so it could be counted twice."));
    await engine.prepareLayeredChartScenes();
    await expect(engine.simulateCapture({ output: { width: 8, height: 8 }, scene: { kind: "layered-chart" }, lens: { psf: bad } } as unknown as engine.SimulateCaptureOptions)).rejects.toThrow(
      new InvalidConfigurationError("scene.kind \"layered-chart\" does not support lens.psf in 2.29.0: a caller PSF declares its own defocus. Omit it, or use a single-plane scene."));
    await expect(engine.simulateIdealReference(request(100, { psf: bad }))).rejects.toThrow(new InvalidConfigurationError("lens.psf: lensPsfProfile must be an object."));
  }, scaledTimeout(60_000));

  it("refuses a field grid that does not reach the frame's sites and their query offsets, 2-D and rotationally symmetric", async () => {
    const psf = await source();
    const scaled = (extentMm: number): Psf => {
      const p = structuredClone(psf), profile = p.configuration.psf.profile, f = extentMm / 0.5;
      profile.axes.fieldXmm = profile.axes.fieldXmm.map((v) => v * f);
      profile.axes.fieldYmm = profile.axes.fieldYmm.map((v) => v * f);
      for (const node of profile.nodes) { node.coordinate.fieldXmm *= f; node.coordinate.fieldYmm *= f; }
      return p;
    };
    // Threshold probe: the capture resolves the kernel at each site's centre plus its query offsets (a 2×2 box: ±0.25 site).
    await expect(engine.simulateCapture(request(100, { psf: scaled(0.4501) }))).resolves.toBeDefined();
    await expect(engine.simulateCapture(request(100, { psf: scaled(0.4499) }))).rejects.toThrow(new InvalidConfigurationError(GRID + "0.45 mm by 0.45 mm from the axis)."));
    const box = { pixelAperture: { kind: "box", samplesPerAxis: 2 } };
    await expect(engine.simulateCapture({ ...request(100, { psf: scaled(0.476) }), sensor: { pixelPitchMicrometers: 100, ...box } } as engine.SimulateCaptureOptions)).resolves.toBeDefined();
    await expect(engine.simulateCapture({ ...request(100, { psf: scaled(0.474) }), sensor: { pixelPitchMicrometers: 100, ...box } } as engine.SimulateCaptureOptions))
      .rejects.toThrow(new InvalidConfigurationError(GRID + "0.475 mm by 0.475 mm from the axis)."));
    // A rotationally symmetric profile: its field axis is the radius, so it must reach the corner, hypot(0.45, 0.45) = 0.6364 mm.
    const rotational = (radiusMm: number): Psf => {
      const p = structuredClone(psf), profile = p.configuration.psf.profile, [x0, x1] = profile.axes.fieldXmm as [number, number], y0 = profile.axes.fieldYmm[0];
      profile.interpolation = "rotationally-symmetric-radial-field-centroid-aligned";
      profile.nodes = profile.nodes.filter((node) => node.coordinate.fieldYmm === y0);
      for (const node of profile.nodes) { node.coordinate.fieldXmm = node.coordinate.fieldXmm === x0 ? 0 : radiusMm; node.coordinate.fieldYmm = 0; }
      profile.axes.fieldXmm = [0, radiusMm]; profile.axes.fieldYmm = [0];
      expect(x1).toBeGreaterThan(x0);
      return p;
    };
    await expect(engine.simulateCapture(request(100, { psf: rotational(0.64) }))).resolves.toBeDefined();
    await expect(engine.simulateCapture(request(100, { psf: rotational(0.63) }))).rejects.toThrow(/^lens\.psf: .* The profile's field grid must cover the frame's sites \(to 0\.45 mm by 0\.45 mm from the axis\)\.$/u);
    // With a filter whose offsets do not form a grid ((±60, 0) and (0, ±60) µm), the farthest point a corner site reads is
    // hypot(0.51, 0.45) = 0.680 mm from the axis, not hypot(0.51, 0.51) = 0.721 mm: radii 0.69 to 0.71 mm cover it.
    const cross = { antiAliasing: { kind: "point-splitting", components: [[60, 0], [-60, 0], [0, 60], [0, -60]].map(([x, y]) => ({ offsetMicrometers: { x, y }, normalizedWeight: 0.25 })) } };
    const crossed = (radiusMm: number): engine.SimulateCaptureOptions => ({ ...request(100, { psf: rotational(radiusMm) }), sensor: { pixelPitchMicrometers: 100, ...cross } } as engine.SimulateCaptureOptions);
    for (const radiusMm of [0.69, 0.7, 0.71]) await expect(engine.simulateCapture(crossed(radiusMm)), "cross filter, radius " + radiusMm).resolves.toBeDefined();
    await expect(engine.simulateCapture(crossed(0.67))).rejects.toThrow(/^lens\.psf: The field radius of fieldPointMm .* The profile's field grid must cover the frame's sites \(to 0\.51 mm by 0\.51 mm from the axis\)\.$/u);
    // A wavelength axis that stops short of the spectral nodes is refused with the resolver's text alone (no field grid sentence).
    const short = structuredClone(psf), wavelengths = (short.configuration.psf.profile.axes as unknown as { wavelengthNm: number[] }).wavelengthNm, last = wavelengths.pop()!;
    short.configuration.psf.profile.nodes = short.configuration.psf.profile.nodes.filter((node) => (node.coordinate as unknown as { wavelengthNm: number }).wavelengthNm !== last);
    await expect(engine.simulateCapture(request(100, { psf: short }))).rejects.toThrow(
      new InvalidConfigurationError("lens.psf: wavelengthNm lies outside the declared PSF profile grid; extrapolation is not permitted."));
    // The reproduction: the 1 mm equidistant fisheye's 100 µm diffraction PSF used as lens.psf at 200 µm (outer site centres 0.9 mm from the axis).
    await expect(engine.simulateCapture(request(200, { projection: "fisheye-equidistant", psf: await source("fisheye-equidistant") })))
      .rejects.toThrow(new InvalidConfigurationError(GRID + "0.9 mm by 0.9 mm from the axis)."));
  }, scaledTimeout(120_000));

  it("checks the points read farthest along x and from the axis, and nearest the axis", async () => {
    const psf = await source();
    // A 2-D grid of half extents x and y (mm), or a rotationally symmetric one with radii [inner, outer] (mm).
    const grid = (xMm: number, yMm: number): Psf => {
      const p = structuredClone(psf), profile = p.configuration.psf.profile;
      profile.axes.fieldXmm = profile.axes.fieldXmm.map((v) => v * xMm / 0.5);
      profile.axes.fieldYmm = profile.axes.fieldYmm.map((v) => v * yMm / 0.5);
      for (const node of profile.nodes) { node.coordinate.fieldXmm *= xMm / 0.5; node.coordinate.fieldYmm *= yMm / 0.5; }
      return p;
    };
    const rotational = (outerMm: number, innerMm = 0): Psf => {
      const p = structuredClone(psf), profile = p.configuration.psf.profile, x0 = profile.axes.fieldXmm[0], y0 = profile.axes.fieldYmm[0];
      profile.interpolation = "rotationally-symmetric-radial-field-centroid-aligned";
      profile.nodes = profile.nodes.filter((node) => node.coordinate.fieldYmm === y0);
      for (const node of profile.nodes) { node.coordinate.fieldXmm = node.coordinate.fieldXmm === x0 ? innerMm : outerMm; node.coordinate.fieldYmm = 0; }
      profile.axes.fieldXmm = [innerMm, outerMm]; profile.axes.fieldYmm = [0];
      return p;
    };
    const filtered = (p: Psf, offsets: readonly (readonly [number, number])[], size = 8): engine.SimulateCaptureOptions => ({ ...request(100, { psf: p }), output: { width: size, height: size },
      sensor: { pixelPitchMicrometers: 100, ...(offsets.length ? { antiAliasing: { kind: "point-splitting", components: offsets.map(([x, y]) => ({ offsetMicrometers: { x, y }, normalizedWeight: 1 / offsets.length })) } } : {}) } }) as engine.SimulateCaptureOptions;
    const RADIUS = /^lens\.psf: The field radius of fieldPointMm lies outside the declared PSF profile grid; extrapolation is not permitted\. The profile's field grid must cover the frame's sites/u;
    // The farthest point from the axis is neither the farthest along x nor along y: with (±60, 0), (0, ±60) and (±55, ±55) µm the corner site
    // reads (0.51, 0.45), (0.45, 0.51) and (0.505, 0.505) mm, radii 0.680 and 0.714 mm.
    const ring = [[60, 0], [-60, 0], [0, 60], [0, -60], [55, 55], [-55, -55], [55, -55], [-55, 55]] as const;
    await expect(engine.simulateCapture(filtered(rotational(0.72), ring)), "ring, 0.72 mm").resolves.toBeDefined();
    await expect(engine.simulateCapture(filtered(rotational(0.7), ring)), "ring, 0.70 mm").rejects.toThrow(RADIUS);
    // The farthest point along x is neither the farthest along y nor from the axis: with (80, 0) and (0, ±300) µm the left corner sites read
    // x = −0.53 mm at (−0.53, ±0.45) mm, 0.695 mm from the axis, and (−0.45, ±0.75) mm, 0.875 mm; a 2-D grid short of it only in x is
    // refused, the same grid 1 µm wider renders.
    const lopsided = [[80, 0], [0, 300], [0, -300]] as const;
    await expect(engine.simulateCapture(filtered(grid(0.5305, 0.9), lopsided)), "x to 0.5305 mm").resolves.toBeDefined();
    await expect(engine.simulateCapture(filtered(grid(0.5295, 0.9), lopsided)), "x to 0.5295 mm").rejects.toThrow(/^lens\.psf: fieldPointMm\.x lies outside the declared PSF profile grid/u);
    // A rotational profile whose radii start above zero: the sites nearest the axis read 0.071 mm from it on 8 × 8 sites (10 × 10 native),
    // 0 on 9 × 9 (11 × 11 native, a site on the axis).
    await expect(engine.simulateCapture(filtered(rotational(0.9, 0.05), [])), "8 × 8, from 0.05 mm").resolves.toBeDefined();
    for (const [size, innerMm] of [[8, 0.08], [8, 0.1], [8, 0.2], [9, 0.05], [9, 0.2]] as const) {
      await expect(engine.simulateCapture(filtered(rotational(0.9, innerMm), [], size)), size + " × " + size + ", from " + innerMm + " mm").rejects.toThrow(RADIUS);
    }
    // The nearest point uses every offset, the nearest over them, the nearest site by rounding, clamped to the raster (rows from the rule):
    // 9 × 9, (150, 150) and (250, 150) µm: 0.0707 mm; 9 × 9, (150, 150) and (100, 100) µm: the second reads the axis; 2 × 2 (4 × 4 native),
    // (400, 400) and (380, 390) µm: 0.3324 mm; 9 × 9, (60, 0) and (60, 60) µm: 0.04 mm.
    for (const [label, size, offsets, renders, refused] of [
      ["offsets", 9, [[150, 150], [250, 150]], 0.06, 0.08], ["nearest offset", 9, [[150, 150], [100, 100]], 0, 0.05],
      ["clamp", 2, [[400, 400], [380, 390]], 0.33, 0.335], ["rounding", 9, [[60, 0], [60, 60]], 0.03, 0.05]] as const) {
      if (renders > 0) await expect(engine.simulateCapture(filtered(rotational(1.2, renders), offsets, size)), label + ", from " + renders + " mm").resolves.toBeDefined();
      await expect(engine.simulateCapture(filtered(rotational(1.2, refused), offsets, size)), label + ", from " + refused + " mm").rejects.toThrow(RADIUS);
    }
    // output.region reads only its native rectangle: region (0, 0) 2 × 2 of 8 × 8 reads sites 0 to 3 on each axis (the demosaic margin),
    // centres 0.45 to 0.15 mm from the axis on each side, so its nearest point is 0.2121 mm from the axis and its x at most −0.15 mm.
    const corner = (p: Psf): engine.SimulateCaptureOptions => ({ ...filtered(p, []), output: { width: 8, height: 8, region: { x: 0, y: 0, width: 2, height: 2 } } }) as engine.SimulateCaptureOptions;
    await expect(engine.simulateCapture(corner(rotational(0.9, 0.21))), "region, from 0.21 mm").resolves.toBeDefined();
    await expect(engine.simulateCapture(corner(rotational(0.9, 0.215))), "region, from 0.215 mm").rejects.toThrow(RADIUS);
    const xs = (x1: number): Psf => {
      const p = grid(0.9, 0.9), profile = p.configuration.psf.profile, top = Math.max(...profile.axes.fieldXmm);
      profile.axes.fieldXmm = profile.axes.fieldXmm.map((v) => (v === top ? x1 : v));
      for (const node of profile.nodes) if (node.coordinate.fieldXmm === top) node.coordinate.fieldXmm = x1;
      return p;
    };
    await expect(engine.simulateCapture(corner(xs(-0.149))), "region, x to −0.149 mm").resolves.toBeDefined();
    await expect(engine.simulateCapture(corner(xs(-0.151))), "region, x to −0.151 mm").rejects.toThrow(/^lens\.psf: fieldPointMm\.x lies outside the declared PSF profile grid/u);
  }, scaledTimeout(120_000));
});
