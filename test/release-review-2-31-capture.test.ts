// SPDX-License-Identifier: Apache-2.0
/**
 * 2.31.0 release review, the capture request (rule 12: a refusal names the caller's option and the way out). One describe per issue.
 */
import { describe, expect, it } from "vitest";
import { calculateChartFraming, calculateLayeredChartSurfaceAtPixelWithCatalogueLens, calculateSubjectDistanceForFraming, GENERIC_ND_FILTER_PROFILES,
  InvalidConfigurationError, prepareLayeredChartScenes, resolveGenericEquipmentTierCatalog, resolveGenericLensRecord, simulateCapture, simulateDisplayView,
  simulateExposureBuildUp, simulateIdealReference, type SimulateCaptureOptions } from "../src/index.js";
import type { Json } from "./helpers/rejection-table.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const small: SimulateCaptureOptions = { scene: { preset: "uniform" }, output: { width: 8, height: 8 } };
/** The double `steps` units in the last place above `value` (below for a negative count). */
const ulps = (value: number, steps: number): number => {
  const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, value); view.setBigUint64(0, view.getBigUint64(0) + BigInt(steps)); return view.getFloat64(0);
};
/** The text of the refusal `attempt` rejects with, checked to be an InvalidConfigurationError. */
const refusal = async (attempt: Promise<unknown>): Promise<string> => {
  const error = await attempt.then(() => undefined, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(InvalidConfigurationError);
  return (error as Error).message;
};

describe("#915: a caller callback that throws null or undefined rejects with that value", () => {
  it("onProgress throwing null, a radiance scene's evaluate throwing undefined, and the display view", async () => {
    await expect(simulateCapture({ ...small, onProgress: () => { throw null; } })).rejects.toBeNull();
    await expect(simulateCapture({ ...small, scene: { kind: "radiance-function", sceneId: "rr-915", evaluate: () => { throw undefined; } } }))
      .rejects.toBeUndefined();
    await expect(simulateDisplayView({ ...small, scene: { kind: "radiance-function", sceneId: "rr-915", evaluate: () => { throw null; } } }, { width: 8, height: 8 }))
      .rejects.toBeNull();
  }, scaledTimeout(30_000));
});

describe("#917: a fixed ISO is one of the body's settings exactly, or refused naming exposure.iso", () => {
  const manual = (iso: number): SimulateCaptureOptions => ({ ...small, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso } });
  it("ISO 1 and 32 ulp from ISO 100, 125, 200 and 25600 is refused by exposure.iso with the camera's settings; the settings themselves render", async () => {
    for (const [setting, steps] of [[100, 1], [200, -1], [100, 32], [125, 1], [25600, -1], [25600, -32]] as const) {
      const iso = ulps(setting, steps), text = await refusal(simulateCapture(manual(iso)));
      expect(text, String(iso)).toMatch(new RegExp("^exposure\\.iso " + String(iso).replace(".", "\\.") + " is not one of the camera's settings: [0-9, ]*\\b" + setting + "\\b"));
    }
    for (const iso of [100, 125, 200, 25600]) await expect(simulateCapture(manual(iso)), String(iso)).resolves.toBeDefined();
  }, scaledTimeout(30_000));
});

describe("#921: the light-level refusals of a radiance-function scene name the scene's radiance", () => {
  const radiance = (value: number): SimulateCaptureOptions["scene"] => ({ kind: "radiance-function", sceneId: "rr-921", evaluate: () => value });
  it("the dim scene (#885) with and without illuminanceLux, and the scene that meters 0 (#909) in program mode", async () => {
    for (const more of [{}, { illuminanceLux: 1e7 }]) {
      const text = await refusal(simulateCapture({ ...small, scene: radiance(1e-295), ...more }));
      expect(text).toMatch(/^The scene's metered luminance \([^)]* cd\/m²\) is below 1e-290 cd\/m²: raise the scene's radiance; a radiance of 0 renders black in manual mode with a fixed ISO\.$/);
    }
    const filtered = await refusal(simulateCapture({ ...small, scene: radiance(1e-295), lens: { filter: GENERIC_ND_FILTER_PROFILES[10] } }));
    expect(filtered).toMatch(/^The scene's metered luminance \([^)]* cd\/m², through lens\.filter\) is below 1e-290 cd\/m²: raise the scene's radiance, or lessen lens\.filter; a radiance of 0/);
    expect(await refusal(simulateCapture({ ...small, scene: radiance(0), exposure: { mode: "program" } }))).toBe('The scene meters 0 cd/m², so exposure.mode "program" ' +
      'has nothing to set the exposure from: raise the scene\'s radiance, or use exposure.mode "manual" with a fixed exposure.iso, which renders black.');
    expect(await refusal(simulateCapture({ ...small, scene: radiance(0), exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: "auto" } })))
      .toBe('The scene meters 0 cd/m², so exposure.mode "manual" with exposure.iso "auto" has nothing to set the exposure from: raise the scene\'s radiance, ' +
        'or use exposure.mode "manual" with a fixed exposure.iso, which renders black.');
  }, scaledTimeout(30_000));
});

describe("#916: program mode is refused by the camera's ranges when they leave out an end of the program line", () => {
  type Preset = ReturnType<typeof resolveGenericEquipmentTierCatalog>[number];
  const tier = (change: (preset: Preset) => void): Preset => { const preset = structuredClone(resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" })[2]!); change(preset); return preset; };
  const TEXT = 'exposure.mode "program" needs camera.lens.exposure.aperture to offer f/4 to f/16 and camera.body.exposure.shutter 1/2000 s to 1.024 s, ' +
    "the program line's ends; use another exposure.mode.";
  const narrowLens = tier((p) => { (p.lens.exposure.aperture.widestAvailableFNumber as { fNumber: { value: number } }).fNumber.value = 5.6; p.lens.exposure.aperture.narrowestAvailableFNumber.value = 11; });
  const shutter = (minimum: number, maximum: number): Preset => tier((p) => { p.body.exposure.shutter.durationSecondsRange.value = { minimum, maximum }; });
  const program = (camera: Preset | "professional", more: Partial<SimulateCaptureOptions> = {}, autoIso = false): SimulateCaptureOptions =>
    ({ ...small, camera, ...more, exposure: { mode: "program", ...(autoIso ? { iso: "auto" } : {}) } });
  it("a lens of f/5.6 to f/11, a shutter of 1/1000 s to 1 s and a longest shutter of 1 s, with a fixed ISO and Auto ISO", async () => {
    for (const autoIso of [false, true]) for (const [label, camera] of [["f/5.6 to f/11", narrowLens], ["1/1000 s to 1 s", shutter(1 / 1000, 1)], ["1/8000 s to 1 s", shutter(1 / 8000, 1)]] as const)
      expect(await refusal(simulateCapture(program(camera, {}, autoIso))), label + (autoIso ? ", Auto ISO" : "")).toBe(TEXT);
  }, scaledTimeout(30_000));
  it("renders a tier, the tier's own preset as a caller preset, ranges that just hold the ends, and lens.prime, with a fixed ISO and Auto ISO", async () => {
    for (const autoIso of [false, true]) {
      for (const camera of ["professional", tier(() => undefined), shutter(1 / 2000, 128 / 125)] as const) await expect(simulateCapture(program(camera, {}, autoIso))).resolves.toBeDefined();
      await expect(simulateCapture(program("professional", { lens: { prime: 50 } }, autoIso))).resolves.toBeDefined();
    }
  }, scaledTimeout(30_000));
});

describe("#919: lens.vignetting must cover the image points the capture reads", () => {
  // The default 8 × 8 frame at 6 µm reads its outer sites' centres (3.5 sites from the axis along x and y) and the default query offsets,
  // up to 1 site beyond them: 4.5 × 6 µm along x and y, 0.0382 mm along the diagonal.
  const reach = Math.hypot(4.5, 4.5) * 0.006;
  const profile = (normalizationRadiusMm: number, maximumNormalizedRadius = 1.2): Json => ({ normalizationRadiusMm, maximumNormalizedRadius, coefficients: { r2: -0.2, r4: 0, r6: 0 } });
  const text = (covers: number): string => "lens.vignetting covers " + covers + " mm from the axis (normalizationRadiusMm × maximumNormalizedRadius), and the capture reads the lens " +
    "0.0382 mm from the axis: extend the profile, or narrow the frame (output.width, output.height, sensor.pixelPitchMicrometers or output.region).";
  it("refuses radii of 0.02, 0.01 and 0.001 mm, and a profile 0.1 % short of the reach, in the capture and the build-up by name", async () => {
    for (const radius of [0.02, 0.01, 0.001, reach / 1.2 * 0.999]) {
      const options = { ...small, lens: { vignetting: profile(radius) } };
      expect(await refusal(simulateCapture(options)), String(radius)).toBe(text(radius * 1.2));
      expect(await refusal(simulateExposureBuildUp(options, { fractions: [0.5, 1] })), String(radius) + " build-up").toBe(text(radius * 1.2));
    }
  }, scaledTimeout(30_000));
  it("renders a profile 2^-39 beyond the reach (the check takes 2^-40), and a region inside a profile short of the frame", async () => {
    await expect(simulateCapture({ ...small, lens: { vignetting: profile(reach * (1 + 2 ** -39), 1) } })).resolves.toBeDefined();
    await expect(simulateCapture({ ...small, output: { width: 8, height: 8, region: { x: 2, y: 2, width: 4, height: 4 } }, lens: { vignetting: profile(0.02) } })).resolves.toBeDefined();
  }, scaledTimeout(30_000));
});

describe("#928: lens.vignetting refuses unknown fields and is read once", () => {
  const valid = { normalizationRadiusMm: 20, maximumNormalizedRadius: 1.2, coefficients: { r2: -0.2, r4: 0, r6: 0 } };
  const layered = { kind: "layered-chart", cards: [{ distanceM: 1.6, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } }],
    backPlane: { distanceM: 3, reflectance: 0.5 } } as SimulateCaptureOptions["scene"];
  const cases: [unknown, string][] = [
    [{ ...valid, foo: 1 }, "Unknown lens.vignetting field: foo."],
    [{ ...valid, kind: "cos4" }, "Unknown lens.vignetting field: kind."],
    [{ ...valid, coefficients: { ...valid.coefficients, r8: -100 } }, "Unknown lens.vignetting.coefficients field: r8."],
    [JSON.parse('{"normalizationRadiusMm":20,"maximumNormalizedRadius":1.2,"coefficients":{"r2":-0.2,"r4":0,"r6":0},"__proto__":{"x":1}}'), "Unknown lens.vignetting field: __proto__."],
    [JSON.parse('{"normalizationRadiusMm":20,"maximumNormalizedRadius":1.2,"coefficients":{"r2":-0.2,"r4":0,"r6":0,"__proto__":{"r8":1}}}'), "Unknown lens.vignetting.coefficients field: __proto__."]];
  it("refuses foo, kind, coefficients.r8 and an own __proto__ by name in the capture, the ideal reference, the build-up and a layered scene", async () => {
    await prepareLayeredChartScenes();
    for (const [vignetting, text] of cases) {
      const options = { ...small, lens: { vignetting } } as SimulateCaptureOptions;
      expect(await refusal(simulateCapture(options)), text).toBe(text);
      expect(await refusal(simulateIdealReference(options)), text + " ideal").toBe(text);
      expect(await refusal(simulateExposureBuildUp(options, { fractions: [0.5, 1] })), text + " build-up").toBe(text);
      expect(await refusal(simulateCapture({ ...options, scene: layered })), text + " layered").toBe(text);
    }
    await expect(simulateCapture({ ...small, lens: { vignetting: valid } })).resolves.toBeDefined();
  }, scaledTimeout(60_000));
  it("reads each field once: a coefficient that changes after its first read is not seen again", async () => {
    let reads = 0;
    const coefficients = { r4: 0, r6: 0, get r2(): number { reads++; return reads === 1 ? -0.2 : Number.NaN; } };
    await expect(simulateCapture({ ...small, lens: { vignetting: { ...valid, coefficients } } })).resolves.toBeDefined();
    expect(reads).toBe(1);
  }, scaledTimeout(30_000));
});

describe("#913: a cyclic or deeply nested lens.catalogue record, values or bokeh is refused by name", () => {
  const deep = (n: number): unknown => JSON.parse('{"values":'.repeat(n) + "1" + "}".repeat(n));
  const deepArray = (n: number): unknown => JSON.parse("[".repeat(n) + "1" + "]".repeat(n));
  it("in the capture, both framing functions and the pixel query", async () => {
    const record = JSON.parse(JSON.stringify(resolveGenericLensRecord("pv-50-1.8"))) as Record<string, unknown>;
    const cyclic: Record<string, unknown> = { ...record }; cyclic.values = cyclic;
    const loop: Record<string, unknown> = {}; loop.self = loop;
    const options: [string, Record<string, unknown>][] = [["cyclic record", { record: cyclic }], ["record.values 10,000 deep", { record: { ...record, values: deep(10_000) } }],
      ["values cyclic", { kind: "pv-50-1.8", values: loop }], ["values 10,000 deep", { kind: "pv-50-1.8", values: deep(10_000) }],
      ["bokeh cyclic", { kind: "pv-50-1.8", bokeh: loop }], ["bokeh.blades 10,000 arrays deep", { kind: "pv-50-1.8", bokeh: { blades: deepArray(10_000) } }]];
    for (const [label, catalogue] of options) {
      await expect(simulateCapture({ scene: { preset: "siemens-star" }, output: { width: 8, height: 8 }, lens: { catalogue } } as SimulateCaptureOptions), label + ", capture")
        .rejects.toThrow(InvalidConfigurationError);
      expect(() => calculateChartFraming({ chart: { widthM: 1, heightM: 1 }, sensor: { widthMm: 36, heightMm: 24 }, subjectDistanceM: 3, catalogue } as never), label + ", chart framing")
        .toThrow(InvalidConfigurationError);
      expect(() => calculateSubjectDistanceForFraming({ chart: { widthM: 1 }, sensor: { widthMm: 36, heightMm: 24 }, catalogue } as never), label + ", subject framing")
        .toThrow(InvalidConfigurationError);
      expect(() => calculateLayeredChartSurfaceAtPixelWithCatalogueLens({ scene: {}, output: { width: 8, height: 8 }, pixel: { x: 1, y: 1 }, subjectDistanceM: 3,
        sensor: { pixelPitchMicrometers: 6 }, lens: { catalogue } } as never), label + ", pixel query").toThrow(InvalidConfigurationError);
    }
  }, scaledTimeout(60_000));
});

describe("#920: lens.psf and a caller camera preset are read once, when the request is read", () => {
  type Preset = ReturnType<typeof resolveGenericEquipmentTierCatalog>[number];
  /** `target[key]` reads as each of `values` in turn, the last from then on; `reads()` counts the reads. */
  const sequence = (target: Record<string, unknown>, key: string, values: unknown[]): (() => number) => {
    let n = 0; Object.defineProperty(target, key, { enumerable: true, configurable: true, get: () => values[Math.min(n++, values.length - 1)] }); return () => n;
  };
  const ideal = (lens: object): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, scene: { preset: "slanted-edge" }, output: { width: 8, height: 8 },
    exposure: { mode: "manual", shutterSeconds: 30, iso: 100 }, lens: { ideal: { focalLengthMm: 1 }, fNumber: 8, ...lens }, sensor: { pixelPitchMicrometers: 100 } } as SimulateCaptureOptions);
  it("lens.psf: a nodes getter that answers 5 after three valid reads is read once, and the capture equals the plain profile's", async () => {
    const built = (await simulateCapture(ideal({ diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }))).request.diffraction!.psf;
    const plain = await simulateCapture(ideal({ psf: structuredClone(built) }));
    const psf = structuredClone(built) as Json, profile = psf.configuration.psf.profile, nodes = profile.nodes;
    const reads = sequence(profile, "nodes", [nodes, nodes, nodes, 5]);
    const read = await simulateCapture(ideal({ psf }));
    expect(reads()).toBe(1);
    expect(Array.from(read.image.samples)).toEqual(Array.from(plain.image.samples));
    const cyclic: Record<string, unknown> = { kind: "sampled-local", configuration: {} }; (cyclic.configuration as Record<string, unknown>).psf = cyclic;
    await expect(simulateCapture(ideal({ psf: cyclic }))).rejects.toThrow(InvalidConfigurationError);
  }, scaledTimeout(60_000));
  it("a preset whose shutter minimum reads 1/8000 s and then 1e-320 s: read once, 1/8000 s used, exposure.shutterSeconds 1e-320 refused by name", async () => {
    const camera = structuredClone(resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" })[2]!) as Preset;
    const reads = sequence(camera.body.exposure.shutter.durationSecondsRange.value as unknown as Record<string, unknown>, "minimum", [1 / 8000, 1e-320]);
    expect(await refusal(simulateCapture({ ...small, camera, lens: { fNumber: 8 }, exposure: { mode: "manual", shutterSeconds: 1e-320, iso: 100 } })))
      .toMatch(/^exposure\.shutterSeconds 1e-320 is outside the body's shutter range, 0\.000125 s to /);
    expect(reads()).toBe(1);
    const cyclic = structuredClone(resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" })[2]!) as Json;
    cyclic.body.exposure.shutter.durationSecondsRange.value = cyclic;
    await expect(simulateCapture({ ...small, camera: cyclic as never })).rejects.toThrow(InvalidConfigurationError);
  }, scaledTimeout(60_000));
});

describe("#924: the pixel pitch is checked before a catalogue lens or a prime is resolved on the frame", () => {
  it("refuses 1e-320, 0.4 and 2000 µm with the pitch's own text, with lens.catalogue, with lens.prime and without a lens option", async () => {
    for (const pixelPitchMicrometers of [1e-320, 0.4, 2000]) for (const lens of [{ catalogue: "pv-50-1.8" }, { prime: 50 }, {}])
      expect(await refusal(simulateCapture({ scene: { preset: "siemens-star" }, output: { width: 8, height: 8 }, sensor: { pixelPitchMicrometers }, lens } as SimulateCaptureOptions)),
        pixelPitchMicrometers + " " + JSON.stringify(lens)).toBe("sensor.pixelPitchMicrometers must be 0.5-1000.");
  }, scaledTimeout(30_000));
});

describe("#923: subjectDistanceM and lens.focusDistanceM are at most 1e7 m, as in the framing functions", () => {
  it("refuses 1e308 and the double above 1e7 by name, and renders 1e7", async () => {
    for (const distance of [1e308, ulps(1e7, 1)]) {
      expect(await refusal(simulateCapture({ ...small, subjectDistanceM: distance }))).toBe("subjectDistanceM must be a positive finite number, at most 1e7.");
      expect(await refusal(simulateCapture({ ...small, lens: { focusDistanceM: distance } }))).toBe("lens.focusDistanceM must be a positive finite number, at most 1e7.");
    }
    await expect(simulateCapture({ ...small, subjectDistanceM: 1e7 })).resolves.toBeDefined();
    await expect(simulateCapture({ ...small, subjectDistanceM: 1e7, lens: { focusDistanceM: 1e7 } })).resolves.toBeDefined();
  }, scaledTimeout(30_000));
});

describe("#927: a caller camera preset's profile refusals start with the caller's option", () => {
  type Preset = ReturnType<typeof resolveGenericEquipmentTierCatalog>[number];
  const preset = (): Json => structuredClone(resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" })[2]!) as Json;
  const parts: [string, (p: Json) => Record<string, unknown>][] = [
    ["camera.body.exposure", (p): Json => p.body.exposure], ["camera.body.iso", (p): Json => p.body.iso], ["camera.body.signalChain", (p): Json => p.body.signalChain],
    ["camera.body.readout[0].profile", (p): Json => p.body.readout[0].profile], ["camera.body.fixedPatternNoise.profile", (p): Json => p.body.fixedPatternNoise.profile],
    ["camera.body.release", (p): Json => p.body.release], ["camera.body.focus", (p): Json => p.body.focus], ["camera.body.stabilization", (p): Json => p.body.stabilization],
    ["camera.body.whiteBalance", (p): Json => p.body.whiteBalance], ["camera.body.metering[0].profile", (p): Json => p.body.metering[0].profile],
    ["camera.body.meteringCapabilities", (p): Json => p.body.meteringCapabilities], ["camera.body.flashSync", (p): Json => p.body.flashSync], ["camera.lens.exposure", (p): Json => p.lens.exposure]];
  it("each of the 13 profiles with an unknown field is refused with a text that starts with its path", async () => {
    for (const [path, part] of parts) {
      const camera = preset(); part(camera).unknownField = 1;
      const error = await simulateCapture({ ...small, camera: camera as Preset }).then(() => undefined, (thrown: unknown) => thrown);
      expect(error, path).toBeInstanceOf(Error);
      expect((error as Error).message, path).toMatch(new RegExp("^" + path.replace(/[.[\]]/g, "\\$&") + ": "));
    }
  }, scaledTimeout(60_000));
  it("the issue's shutter range: camera.body.exposure names the parser's field", async () => {
    const camera = preset(); camera.body.exposure.shutter.durationSecondsRange.value.minimum = 31;
    expect(await refusal(simulateCapture({ ...small, camera: camera as Preset })))
      .toBe("camera.body.exposure: genericBodyExposureCapabilityProfile.shutter.durationSecondsRange.value.minimum must be less than or equal to maximum.");
  }, scaledTimeout(30_000));
  it("reads each value of a Proxy ISO grid once", async () => {
    const camera = preset(), grid = camera.body.exposure.iso.settingGrid.values, reads = new Map<string, number>();
    grid.value = new Proxy(grid.value as number[], { get: (target, key, receiver): unknown => {
      if (typeof key === "string" && /^\d+$/.test(key)) reads.set(key, (reads.get(key) ?? 0) + 1);
      return Reflect.get(target, key, receiver);
    } });
    await expect(simulateCapture({ ...small, camera: camera as Preset })).resolves.toBeDefined();
    expect(Math.max(...reads.values())).toBe(1);
  }, scaledTimeout(30_000));
});

describe("#931: lens.psf's configuration around the profile is checked when the request is read, by name", () => {
  const ideal = (lens: object): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, scene: { preset: "slanted-edge" }, output: { width: 8, height: 8 },
    exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 }, lens: { ideal: { focalLengthMm: 1 }, fNumber: 8, ...lens }, sensor: { pixelPitchMicrometers: 100 } } as SimulateCaptureOptions);
  const SPATIAL = 'lens.psf.configuration.spatialModel needs kind "destination-local-shift-invariant-approximation" and a limitation.';
  const BASIS = 'lens.psf.configuration.psfWavelengthBasis.value must be "vacuum".';
  const cases: [string, (configuration: Json) => void, string][] = [
    ["spatialModel null", (c): void => { c.spatialModel = null; }, SPATIAL],
    ["only psf", (c): void => { delete c.spatialModel; delete c.psfWavelengthBasis; }, SPATIAL],
    ["spatialModel.kind", (c): void => { c.spatialModel.kind = "global"; }, SPATIAL],
    ["spatialModel.limitation blank", (c): void => { c.spatialModel.limitation = " "; }, SPATIAL],
    ["spatialModel.evidence empty", (c): void => { c.spatialModel.evidence = []; }, "lens.psf.configuration.spatialModel.evidence must be a non-empty array."],
    ["configuration extra", (c): void => { c.extra = 1; }, "Unknown lens.psf.configuration field: extra."],
    ["psf.wavelengthNm", (c): void => { c.psf.wavelengthNm = Number.NaN; }, "Unknown lens.psf.configuration.psf field: wavelengthNm."],
    ["basis air", (c): void => { c.psfWavelengthBasis.value = "air"; }, BASIS],
    ["basis null", (c): void => { c.psfWavelengthBasis = null; }, BASIS],
    ["basis evidence empty", (c): void => { c.psfWavelengthBasis.evidence = []; }, "lens.psf.configuration.psfWavelengthBasis.evidence must be a non-empty array."],
    ["kernel pitch 1e308", (c): void => { for (const node of c.psf.profile.nodes) node.kernel.samplePitchMicrometersX = 1e308; },
      "lens.psf: a kernel's taps must lie a finite distance from its centre."]];
  it("refuses each malformed part with a text that names it", async () => {
    const built = (await simulateCapture(ideal({ diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }))).request.diffraction!.psf;
    await expect(simulateCapture(ideal({ psf: structuredClone(built) }))).resolves.toBeDefined();
    for (const [label, change, text] of cases) {
      const psf = structuredClone(built) as unknown as { configuration: Json }; change(psf.configuration);
      expect(await refusal(simulateCapture(ideal({ psf }))), label).toBe(text);
    }
  }, scaledTimeout(60_000));
});

describe("size pass: the capture's integer refusals come from chart-scenes.ts's integerIn, unchanged", () => {
  it("names the option and its range", async () => {
    expect(await refusal(simulateCapture({ ...small, output: { width: 8, height: 8, format: "jpeg", jpegQuantizationStep: 256 } })))
      .toBe("output.jpegQuantizationStep must be an integer from 1 to 255.");
    expect(await refusal(simulateCapture({ ...small, sensor: { pixelAperture: { kind: "box", samplesPerAxis: 1.5 } } })))
      .toBe("sensor.pixelAperture.samplesPerAxis must be an integer from 1 to 16.");
    expect(await refusal(simulateCapture({ ...small, lens: { diffraction: { kind: "circular-aperture", kernelRadiusSamples: 33 } } })))
      .toBe("lens.diffraction.kernelRadiusSamples must be an integer from 0 to 32.");
  }, scaledTimeout(30_000));
});

describe("#933: a capture leaves the caller's lens.psf as it was", () => {
  const ideal = (lens: object, exposure: object = { mode: "manual", shutterSeconds: 30, iso: 100 }): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2,
    scene: { preset: "slanted-edge" }, output: { width: 8, height: 8 }, exposure, lens: { ideal: { focalLengthMm: 1 }, fNumber: 8, ...lens }, sensor: { pixelPitchMicrometers: 100 } } as SimulateCaptureOptions);
  /** Every object reachable from `value` that is frozen, by its path. */
  const frozen = (value: unknown, path = "lens.psf", seen = new Set<unknown>()): string[] => {
    if (value === null || typeof value !== "object" || seen.has(value)) return [];
    seen.add(value);
    return [...(Object.isFrozen(value) ? [path] : []), ...Object.entries(value).flatMap(([key, item]) => frozen(item, path + "." + key, seen))];
  };
  it("after a capture, a build-up and a refused request, nothing in it is frozen, its JSON is unchanged and it renders again", async () => {
    const psf = structuredClone((await simulateCapture(ideal({ diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }))).request.diffraction!.psf) as Json;
    const json = JSON.stringify(psf);
    const first = await simulateCapture(ideal({ psf }));
    await simulateExposureBuildUp(ideal({ psf }), { fractions: [0.5, 1] });
    expect(await refusal(simulateCapture(ideal({ psf }, { mode: "manual", shutterSeconds: 1e-320, iso: 100 })))).toMatch(/^exposure\.shutterSeconds 1e-320 /);
    expect(frozen(psf)).toEqual([]);
    expect(JSON.stringify(psf)).toBe(json);
    expect(Array.from((await simulateCapture(ideal({ psf }))).image.samples)).toEqual(Array.from(first.image.samples));
  }, scaledTimeout(60_000));
});
