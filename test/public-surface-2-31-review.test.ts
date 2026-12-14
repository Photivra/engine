// SPDX-License-Identifier: Apache-2.0
/**
 * 2.31.0 release review: hostile and boundary input against the release's new public surface, through the root exports only. Each
 * outcome below was probed on the release branch (0bb9a104) and is a refusal by name or a correct result; the probes' bugs are not
 * pinned here.
 *
 * - Lens records (#842, #867, #868, #882, #883): a record is read once, so a getter that changes or throws on a later read cannot reach
 *   a result; an own `__proto__` key, an inherited or non-enumerable field and an id that is not a catalogue id are refused under the
 *   caller's option in every entry that takes a record.
 * - `resolveGenericLensById` (#854): ids named like `Object.prototype`'s members and ids that are not strings are not lenses; a record
 *   or values are unknown fields; every catalogue id gives `resolveGenericLens`'s lens.
 * - `lens.catalogue` in the pixel query and the framing functions (#838, #884): the same refusal as the capture's, under each entry's
 *   own option name.
 * - The layered preset (#830 to #834, #876, #878, #881): `calculateLayeredChartPresetFocusLimit` returns a refused focus distance as
 *   `depthRange: null` with the refusal; every bound one ulp inside and outside; the limit's answer is a focus distance the preset takes.
 * - `focusMask()` (#840): every option of a capture or a render is an unknown field; its own options at their ends.
 * - Caller camera presets (#879, #886, #906): values read once; ranges of one value; the exposure reference by field; every range end
 *   one ulp inside and outside, and fixed settings one ulp outside the camera's range.
 * - Light levels and spectral steps (#828, #880, #885, #891, #892, #909): 1e-80 and the double below it, 1e-320, 0 and `-0`; steps
 *   at both ends of 1 to 100 nm, two of the 23 counts whose ⌈400/step⌉ is N + 1, and one ulp outside.
 * - `lens.psf` and `lens.vignetting` (#908): a profile that changes after the check is refused by name; the refusal that holds whatever
 *   the profile is comes first.
 * - Camera rotation (#908, #929): past 90° by yaw and pitch together, with a rolling shutter, `lens.defocus`, a projection lens, a
 *   catalogue lens and a layered scene; rates at their ends; the refusal is at the sampled instants, so a turn of exactly 90° over the
 *   exposure renders and the first refused rate depends on `sensor.temporalSampleCount`.
 * - The release review's fixes (#916, #919, #923 to #928): program mode on a preset without the program line's ends, a
 *   `lens.vignetting` that does not cover the frame or has unknown fields, distances above 1e7 m, pitches outside 0.5 to 1000 µm in
 *   the pixel query, and a caller preset's profile refusals under `camera.…`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { calculateChartFraming, calculateLayeredChartPresetFocusLimit, calculateLayeredChartSurfaceAt, calculateLayeredChartSurfaceAtPixel, calculateLayeredChartSurfaceAtPixelWithCatalogueLens,
  calculateSubjectDistanceForFraming, GENERIC_LENS_IDS, InvalidConfigurationError, InvalidScientificInputError, parseGenericLensRecord, prepareDisplayView,
  prepareLayeredChartScenes, resolveGenericEquipmentTierCatalog, resolveGenericLens, resolveGenericLensById, resolveGenericLensFromRecord, resolveGenericLensRecord,
  resolveLayeredChartPreset, simulateCapture, simulateDisplayView, simulateExposureBuildUp, simulateGenericLensFocusError, simulateIdealReference,
  type GenericEquipmentTierPreset, type LayeredChartScene, type SimulateCaptureOptions, type SimulateCaptureResult } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const exposure = { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } as const;
const refusal = async (run: () => unknown): Promise<string> => {
  try { await run(); } catch (error) { if (error instanceof InvalidConfigurationError) return error.message; throw error; }
  return "accepted";
};
const step = (x: number, by: 1n | -1n): number => { const f = new Float64Array([x]), i = new BigInt64Array(f.buffer); i[0]! += by; return f[0]!; };
/** The next double above and below a positive x. */
const up = (x: number): number => step(x, 1n), down = (x: number): number => step(x, -1n);
const FULL = { widthMm: 36, heightMm: 24 };
const ID = 'must be a generic lens catalogue id (GENERIC_LENS_IDS), for example "pv-50-1.2-pro" or "pv-50-1.8".';
const record = (): Record<string, unknown> & { values: Record<string, unknown> } => JSON.parse(JSON.stringify(resolveGenericLensRecord("pv-50-1.8"))) as never;
const small = (lens: unknown, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ scene: { preset: "siemens-star" }, output: { width: 8, height: 8 },
  sensor: { pixelPitchMicrometers: 1000 }, lens: lens as never, exposure, ...more });
const scene: LayeredChartScene = { kind: "layered-chart", cards: [{ distanceM: 1, centerU: 0, centerV: 0, width: 0.5, height: 0.5, scene: { preset: "slanted-edge" } }],
  backPlane: { distanceM: 3, reflectance: 0.5 } };
const pixel = (lens: unknown): unknown => calculateLayeredChartSurfaceAtPixelWithCatalogueLens({ scene, output: { width: 8, height: 8 }, pixel: { x: 4, y: 4 },
  sensor: { pixelPitchMicrometers: 1000 }, lens: lens as never, subjectDistanceM: 2 });
const framing = (catalogue: unknown): unknown => calculateChartFraming({ sensor: FULL, catalogue, chart: { widthM: 1 }, subjectDistanceM: 2 } as never);
const subject = (catalogue: unknown): unknown => calculateSubjectDistanceForFraming({ sensor: FULL, catalogue, chart: { widthM: 1 }, fit: "width" } as never);

describe("2.31.0 release review: lens records under hostile input (#842, #867, #868, #882, #883)", () => {
  /** A record whose `values.comaWaves` is 0.7 on its first read and NaN on every later one. */
  const changing = (): ReturnType<typeof record> => {
    const r = record();
    let reads = 0;
    Object.defineProperty(r.values, "comaWaves", { enumerable: true, get: (): number => (reads++ === 0 ? 0.7 : NaN) });
    return r;
  };

  it("reads a record once: a getter that changes or throws after the first read does not reach the lens, the framing, the pixel query or the capture", async () => {
    const parsed = parseGenericLensRecord(changing()) as unknown as { values: { comaWaves: number } };
    expect(parsed.values.comaWaves).toBe(0.7);
    expect(Object.isFrozen(parsed) && Object.isFrozen(parsed.values)).toBe(true);
    expect(resolveGenericLens({ record: changing() as never, activeImagingArea: FULL })).toStrictEqual(resolveGenericLens({ record: record() as never, activeImagingArea: FULL }));
    expect(resolveGenericLensFromRecord({ record: changing() as never, activeImagingArea: FULL })).toStrictEqual(resolveGenericLensFromRecord({ record: record() as never, activeImagingArea: FULL }));
    expect(framing({ record: changing() })).toStrictEqual(framing({ record: record() }));
    expect(pixel({ catalogue: { record: changing() } })).toStrictEqual(pixel({ catalogue: "pv-50-1.8" }));
    const reference = Array.from((await simulateCapture(small({ catalogue: "pv-50-1.8", fNumber: 4 }))).image.samples);
    expect(Array.from((await simulateCapture(small({ catalogue: { record: changing() }, fNumber: 4 }))).image.samples)).toEqual(reference);
    const throwing = record();
    let reads = 0;
    Object.defineProperty(throwing, "widestFNumber", { enumerable: true, get: (): number => { if (reads++ > 0) throw new Error("second read"); return 1.8; } });
    expect(Array.from((await simulateCapture(small({ catalogue: { record: throwing }, fNumber: 4 }))).image.samples)).toEqual(reference);
  }, scaledTimeout(60_000));

  it("refuses an own __proto__ key, and inherited or non-enumerable fields, in every entry that takes a record", async () => {
    const proto = (json: string, at: string): Record<string, unknown> => JSON.parse(json.replace(at, at + '"__proto__":{"comaWaves":2},')) as never;
    const top = (): Record<string, unknown> => proto(JSON.stringify(record()), "{"), values = (): Record<string, unknown> => proto(JSON.stringify(record()), '"values":{');
    expect(await refusal(() => parseGenericLensRecord(top()))).toBe('record has unknown field "__proto__".');
    expect(await refusal(() => parseGenericLensRecord(values()))).toBe('record.values has unknown field "__proto__".');
    expect(await refusal(() => simulateCapture(small({ catalogue: { record: top() } })))).toBe('lens.catalogue.record has unknown field "__proto__".');
    expect(await refusal(() => simulateCapture(small({ catalogue: { record: values() } })))).toBe('lens.catalogue.record.values has unknown field "__proto__".');
    for (const key of ["values", "bokeh"]) expect(await refusal(() => simulateCapture(small({ catalogue: { kind: "pv-50-1.8", [key]: JSON.parse('{"__proto__":{"x":2}}') as object } }))))
      .toBe(`lens.catalogue.${key} has unknown field "__proto__".`);
    expect(await refusal(() => resolveGenericLens({ lensId: "pv-50-1.8", activeImagingArea: FULL, values: JSON.parse('{"__proto__":{"comaWaves":2}}') as never })))
      .toBe('resolveGenericLens.values has unknown field "__proto__".');
    expect(await refusal(() => framing({ record: values() }))).toBe('catalogue.record.values has unknown field "__proto__".');
    expect(await refusal(() => pixel({ catalogue: { record: values() } }))).toBe('lens.catalogue.record.values has unknown field "__proto__".');
    expect(({} as Record<string, unknown>)["comaWaves"]).toBeUndefined();

    const inherited = (): object => Object.create(record()) as object;
    const inheritedValues = (): object => { const r = record(); r.values = Object.create(r.values) as never; return r; };
    const hidden = (): object => { const r = record(); Object.defineProperty(r, "projection", { enumerable: false, value: r["projection"] }); return r; };
    expect(await refusal(() => parseGenericLensRecord(inherited()))).toBe("record.lensId is required.");
    expect(await refusal(() => parseGenericLensRecord(inheritedValues()))).toBe("record.values.sphericalWaves is required.");
    expect(await refusal(() => parseGenericLensRecord(hidden()))).toBe("record.projection is required.");
    expect(await refusal(() => resolveGenericLens({ record: inherited() as never, activeImagingArea: FULL }))).toBe("record.lensId is required.");
    expect(await refusal(() => resolveGenericLensFromRecord({ record: inheritedValues() as never, activeImagingArea: FULL }))).toBe("record.values.sphericalWaves is required.");
    expect(await refusal(() => simulateGenericLensFocusError({ record: inherited(), activeImagingArea: FULL, focusDistanceM: 2 } as never))).toBe("record.lensId is required.");
    expect(await refusal(() => simulateCapture(small({ catalogue: { record: inherited() } })))).toBe("lens.catalogue.record.lensId is required.");
    expect(await refusal(() => framing({ record: inherited() }))).toBe("catalogue.record.lensId is required.");
    expect(await refusal(() => subject({ record: inherited() }))).toBe("catalogue.record.lensId is required.");
    expect(await refusal(() => pixel({ catalogue: { record: inherited() } }))).toBe("lens.catalogue.record.lensId is required.");
  }, scaledTimeout(30_000));

  it("refuses an id that is not a catalogue id under the caller's option, in the capture, the framing functions and the pixel query", async () => {
    for (const id of [5, null, {}, "pv-1-1"]) {
      const label = JSON.stringify(id), unknown = id === "pv-1-1";
      expect(await refusal(() => simulateCapture(small({ catalogue: id }))), label).toBe(id !== null && typeof id === "object" ? "lens.catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS)." : "lens.catalogue " + ID);
      expect(await refusal(() => simulateCapture(small({ catalogue: { kind: id } }))), label).toBe(unknown ? "lens.catalogue.kind " + ID : "lens.catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS).");
      expect(await refusal(() => framing({ kind: id })), label).toBe(unknown ? "catalogue.kind " + ID : "catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS).");
      expect(await refusal(() => pixel({ catalogue: { kind: id } })), label).toBe(unknown ? "lens.catalogue.kind " + ID : "lens.catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS).");
      expect(await refusal(() => resolveGenericLensRecord(id as never)), label).toBe("lensId " + ID);
    }
    for (const id of [5, null, "pv-1-1"]) {
      expect(await refusal(() => framing(id))).toBe("catalogue " + ID);
      expect(await refusal(() => pixel({ catalogue: id }))).toBe("lens.catalogue " + ID);
    }
    expect(await refusal(() => simulateCapture(small({ catalogue: ["pv-50-1.8"] })))).toBe("lens.catalogue must be an object.");
    expect(await refusal(() => framing(["pv-50-1.8"]))).toBe("catalogue must be an object.");
    expect(await refusal(() => pixel({ catalogue: ["pv-50-1.8"] }))).toBe("lens.catalogue must be an object.");
  }, scaledTimeout(30_000));
});

describe("2.31.0 release review: resolveGenericLensById (#854)", () => {
  it("takes no Object.prototype member, non-string or record input, and gives resolveGenericLens's lens for every id", async () => {
    for (const lensId of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf", "", 5, null, undefined, ["pv-50-1.8"], { lensId: "pv-50-1.8" }])
      expect(await refusal(() => resolveGenericLensById({ lensId, activeImagingArea: FULL } as never)), String(lensId)).toBe("lensId " + ID);
    for (const input of [null, []]) expect(await refusal(() => resolveGenericLensById(input as never))).toBe("resolveGenericLensById input must be an object.");
    expect(await refusal(() => resolveGenericLensById(JSON.parse('{"lensId":"pv-50-1.8","activeImagingArea":{"widthMm":36,"heightMm":24},"__proto__":{"fNumber":1}}') as never)))
      .toBe('resolveGenericLensById input has unknown field "__proto__".');
    for (const key of ["record", "values"]) expect(await refusal(() => resolveGenericLensById({ lensId: "pv-50-1.8", activeImagingArea: FULL, [key]: {} } as never)))
      .toBe(`resolveGenericLensById input has unknown field "${key}".`);
    // The f-number's range ends, as resolveGenericLens gives them.
    for (const fNumber of [1.8, 22]) expect(await refusal(() => resolveGenericLensById({ lensId: "pv-50-1.8", activeImagingArea: FULL, fNumber }))).toBe("accepted");
    for (const fNumber of [down(1.8), up(22)]) expect(() => resolveGenericLensById({ lensId: "pv-50-1.8", activeImagingArea: FULL, fNumber }), String(fNumber))
      .toThrow(new InvalidScientificInputError("fNumber " + fNumber + " is outside the PV 50 1.8 range f/1.8–f/22."));
    for (const fNumber of [NaN, -0, Infinity, "4"]) expect(() => resolveGenericLensById({ lensId: "pv-50-1.8", activeImagingArea: FULL, fNumber } as never), String(fNumber))
      .toThrow(new InvalidScientificInputError("fNumber must be a positive finite number."));
    for (const lensId of GENERIC_LENS_IDS) {
      const activeImagingArea = lensId.endsWith("-phone") ? { widthMm: 9.8, heightMm: 7.35 } : FULL;
      expect(resolveGenericLensById({ lensId, activeImagingArea }), lensId).toStrictEqual(resolveGenericLens({ lensId, activeImagingArea }));
    }
  });
});

describe("2.31.0 release review: lens.catalogue in the pixel query and the framing functions (#838, #884)", () => {
  it("refuses what a capture refuses, with the capture's text under each entry's option name", async () => {
    const outOfRange = record();
    outOfRange.values["sphericalWaves"] = 3;
    const cases: [unknown, string][] = [[{ kind: "pv-50-1.8", extra: 1 }, "Unknown {}catalogue field: extra."], [{ kind: "pv-50-1.8", record: record() }, "{}catalogue takes kind or record, not both."],
      [{}, "{}catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS)."], [{ kind: "pv-50-1.8", values: { sphericalWaves: 3 } }, "{}catalogue.values.sphericalWaves must be a number from 0 to 2."],
      [{ kind: "pv-50-1.8", values: { sphericalWaves: NaN } }, "{}catalogue.values.sphericalWaves must be a number from 0 to 2."],
      [{ kind: "pv-50-1.8", values: { foo: 1 } }, '{}catalogue.values has unknown field "foo".'],
      [{ kind: "pv-50-1.8", values: { ghostFraction: 0.5 } }, "{}catalogue.values.ghostFraction is not rendered on any path (ghosts are reported numbers only). Omit it, or give the lens's own."],
      [{ record: outOfRange }, "{}catalogue.record.values.sphericalWaves must be a number from 0 to 2."], [{ record: { ...record(), extra: 1 } }, '{}catalogue.record has unknown field "extra".'],
      [{ kind: "pv-50-1.8", fast: "yes" }, "{}catalogue.fast must be true or false."], [{ record: "pv-50-1.8" }, "{}catalogue.record must be an object."]];
    for (const [catalogue, text] of cases) {
      const label = JSON.stringify(catalogue).slice(0, 60);
      expect(await refusal(() => simulateCapture(small({ catalogue }))), label).toBe(text.replace("{}", "lens."));
      expect(await refusal(() => pixel({ catalogue })), label).toBe(text.replace("{}", "lens."));
      expect(await refusal(() => framing(catalogue)), label).toBe(text.replace("{}", ""));
      expect(await refusal(() => subject(catalogue)), label).toBe(text.replace("{}", ""));
    }
    // -0 is a value in range; the pixel query takes the lens's optics only from the catalogue.
    const zero = { kind: "pv-50-1.8", values: { comaWaves: -0 } };
    expect(await refusal(() => simulateCapture(small({ catalogue: zero })))).toBe("accepted");
    expect(await refusal(() => pixel({ catalogue: zero }))).toBe("accepted");
    expect(await refusal(() => framing(zero))).toBe("accepted");
    expect(await refusal(() => subject(zero))).toBe("accepted");
    expect(await refusal(() => pixel({ catalogue: "pv-50-1.8", focalLengthMm: 50 }))).toBe("lens.catalogue cannot be combined with lens.focalLengthMm: the catalogue lens sets its own optics.");
    expect(await refusal(() => pixel({ catalogue: "pv-50-1.8", foo: 1 }))).toBe('lens has unknown field "foo".');
  }, scaledTimeout(30_000));
});

describe("2.31.0 release review: the layered preset's focus limit and bounds (#830 to #834, #876, #878, #881)", () => {
  const lens = { focalLengthMm: 50 };
  const limit = (more: object): ReturnType<typeof calculateLayeredChartPresetFocusLimit> =>
    calculateLayeredChartPresetFocusLimit({ scale: "tabletop", cards: 3, lens, nearestCardDistanceM: 0.5, ...more } as never);

  it("returns a refused focus distance as depthRange null with the refusal, refuses each bound one ulp outside, and answers a focus distance the preset takes", async () => {
    for (const [focusDistanceM, start] of [[1e-4, "The nearest card (0.1 mm) is within the lens's focal length"], [1e-320, "The nearest card (0.0 mm) is within the lens's focal length"],
      [1e6, "focusDistanceM puts the preset's back plane beyond 1000000 m"]] as const) {
      const answer = limit({ focusDistanceM });
      expect(answer.depthRange, String(focusDistanceM)).toBeNull();
      expect(answer.refusal!.message.startsWith(start), answer.refusal!.message).toBe(true);
      expect(Number.isFinite(answer.minimumFocusDistanceM)).toBe(true);
    }
    for (const [more, text] of [[{ focusDistanceM: -0 }, "focusDistanceM must be a finite number above 0 to 1000000."], [{ focusDistanceM: NaN }, "focusDistanceM must be a finite number above 0 to 1000000."],
      [{ focusDistanceM: up(1e6) }, "focusDistanceM must be a finite number above 0 to 1000000."], [{ nearestCardDistanceM: -0 }, "nearestCardDistanceM must be a finite number above 0 to 1000000."],
      [{ nearestCardDistanceM: up(1e6) }, "nearestCardDistanceM must be a finite number above 0 to 1000000."],
      [{ nearestCardDistanceM: down(1e6) }, "nearestCardDistanceM 1000000 m needs a focus distance beyond 1000000 m."],
      [{ cards: 0 }, "cards must be an integer from 1 to 9."], [{ cards: 10 }, "cards must be an integer from 1 to 9."], [{ cards: 1.5 }, "cards must be an integer from 1 to 9."],
      [{ spacing: { firstStepM: 0.1, stepRatio: down(1) } }, "spacing.stepRatio must be a finite number from 1 to 100."], [{ spacing: { firstStepM: 0.1, stepRatio: 1e308 } }, "spacing.stepRatio must be a finite number from 1 to 100."],
      [{ spacing: { firstStepM: 1e-320 } }, "spacing.firstStepM is too small for the focus distance: two of the preset's surfaces fall at one distance (500 mm)."],
      [{ lens: { focalLengthMm: 1e308 } }, "lens.focalLengthMm must be a finite number above 0 to 100000."], [{ foo: 1 }, 'calculateLayeredChartPresetFocusLimit input has unknown field "foo".'],
      [JSON.parse('{"__proto__":{"cards":9}}') as object, 'calculateLayeredChartPresetFocusLimit input has unknown field "__proto__".']] as [object, string][])
      expect(await refusal(() => limit(more)), JSON.stringify(more)).toBe(text);
    for (const more of [{ nearestCardDistanceM: 1e-320 }, { cards: 9 }, { spacing: { firstStepM: 0.1, stepRatio: 1 } }]) {
      const answer = limit(more);
      expect(answer.depthRange, JSON.stringify(more)).not.toBeNull();
      expect(Number.isFinite(answer.minimumFocusDistanceM)).toBe(true);
    }
    for (const scale of ["macro", "tabletop", "large"] as const) for (const cards of [1, 2, 9]) for (const nearestCardDistanceM of [1e-9, 1e5]) {
      const { minimumFocusDistanceM } = calculateLayeredChartPresetFocusLimit({ scale, cards, lens, nearestCardDistanceM });
      expect(resolveLayeredChartPreset({ scale, cards, lens, focusDistanceM: minimumFocusDistanceM }).kind, `${scale} ${cards} ${nearestCardDistanceM}`).toBe("layered-chart");
    }
    const preset = (more: object): unknown => resolveLayeredChartPreset({ scale: "tabletop", cards: 3, lens, focusDistanceM: 1, ...more } as never);
    for (const aspect of [1e-320, 1e308, NaN]) expect(await refusal(() => preset({ aspect }))).toBe("aspect must be a finite number from 0.1 to 10.");
    for (const focusDistanceM of [-0, 1e308]) expect(await refusal(() => preset({ focusDistanceM }))).toBe("focusDistanceM must be a finite number above 0 to 1000000.");
    expect(await refusal(() => preset({ focusDistanceM: 1e5, spacing: { firstStepM: 1e-13 } })))
      .toBe("spacing.firstStepM is too small for the focus distance: two of the preset's surfaces fall at one distance (100000 m).");
    // A card's centerU and centerV within ±10 (#830).
    const card = (centerU: number): LayeredChartScene => ({ ...scene, cards: [{ ...scene.cards[0]!, centerU }] });
    for (const centerU of [10, -10]) expect(calculateLayeredChartSurfaceAt({ scene: card(centerU), aspect: 1, u: 0, v: 0 })?.kind).toBe("back-plane");
    for (const centerU of [up(10), -up(10), NaN]) expect(await refusal(() => calculateLayeredChartSurfaceAt({ scene: card(centerU), aspect: 1, u: 0, v: 0 })), String(centerU))
      .toBe("scene.cards[0].centerU must be a finite number from -10 to 10.");
  });
});

describe("2.31.0 release review: focusMask() takes only its own options (#840)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("refuses every capture and render option as an unknown field, and takes its own at their ends", async () => {
    const prepared = await prepareDisplayView({ scene: resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, aspect: 2 / 3 }), subjectDistanceM: 1,
      lens: { ideal: { focalLengthMm: 50 }, fNumber: 2, focusDistanceM: 1 } as never, sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure }, { gpu: "off" });
    const mask = (view: object): ReturnType<typeof prepared.focusMask> => prepared.focusMask(view as never);
    for (const [key, value] of [["samplesPerAxis", 2], ["samplesPerAxis", undefined], ["format", "srgb-8"], ["exposure", exposure], ["lens", {}], ["scene", {}], ["output", {}], ["sensor", {}],
      ["motion", {}], ["fast", true], ["signal", new AbortController().signal]] as const)
      expect(await refusal(() => mask({ width: 24, height: 16, [key]: value })), key).toBe("Unknown focusMask field: " + key + ".");
    expect(await refusal(() => mask(JSON.parse('{"width":24,"height":16,"__proto__":{"width":1}}') as object))).toBe("Unknown focusMask field: __proto__.");
    expect(await refusal(() => mask({ width: -0, height: 16 }))).toBe("focusMask.width must be an integer from 1 to 96.");
    expect(await refusal(() => mask({ width: 96, height: 65 }))).toBe("focusMask.height must be an integer from 1 to 64.");
    expect(await refusal(() => mask({ width: 24, height: 16, region: { x: 17, y: 8, width: 8, height: 8 } }))).toBe("focusMask.region.width must be an integer from 1 to 7.");
    expect(await refusal(() => mask({ width: 24, height: 16, circleOfConfusionMm: -0 }))).toBe("focusMask.circleOfConfusionMm must be a positive finite number.");
    const whole = mask({ width: 96, height: 64 });
    expect([whole.width, whole.height]).toEqual([96, 64]);
    expect([mask({ width: 24, height: 16, region: { x: 16, y: 8, width: 8, height: 8 } }).width, mask({ width: 1, height: 1 }).width]).toEqual([8, 1]);
    expect(Array.from(mask({ width: 24, height: 16, region: { x: -0, y: 0, width: 8, height: 8 } }).score)).toEqual(Array.from(mask({ width: 24, height: 16, region: { x: 0, y: 0, width: 8, height: 8 } }).score));
    for (const circleOfConfusionMm of [1e-320, 1e308]) for (const score of mask({ width: 24, height: 16, circleOfConfusionMm }).score) expect(score >= 0 && score <= 1).toBe(true);
    prepared.dispose();
  }, scaledTimeout(60_000));
});

describe("2.31.0 release review: caller camera presets (#879, #886, #906)", () => {
  type Preset = { body: { exposure: { shutter: { durationSecondsRange: { value: { minimum: number; maximum: number } }; settingGrid: object };
    iso: { range: { value: { minimum: number; maximum: number } }; settingGrid: { kind: string; values?: { value: number[] } } }; evidence: unknown } };
    lens: { exposure: { aperture: { widestAvailableFNumber: { fNumber: { value: number } }; narrowestAvailableFNumber: { value: number } } }; matchedReference: { transmission: unknown } } };
  const professional = resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" })[2]!;
  const preset = (change: (p: Preset) => void): GenericEquipmentTierPreset => { const p = structuredClone(professional) as unknown as Preset; change(p); return p as unknown as GenericEquipmentTierPreset; };
  const at = (camera: GenericEquipmentTierPreset | "professional", given: object = exposure, more: Partial<SimulateCaptureOptions> = {}): Promise<{ exposure: { settings: object } }> =>
    simulateCapture({ camera, subjectDistanceM: 2, scene: { preset: "uniform" }, output: { width: 8, height: 8 }, exposure: given as never, ...more });
  const settings = async (run: Promise<{ exposure: { settings: object } }>): Promise<object> => (await run).exposure.settings;

  it("reads a preset's ranges once, renders ranges of one value, and refuses a preset without the exposure reference by its field", async () => {
    /** A preset whose `get` gives `first` on the first read of `key` and `later` after it. */
    const changing = (target: (p: Preset) => object, key: string, first: number, later: number): GenericEquipmentTierPreset => preset((p) => {
      let reads = 0;
      Object.defineProperty(target(p), key, { enumerable: true, get: (): number => (reads++ === 0 ? first : later) });
    });
    expect(await settings(at(changing((p) => p.body.exposure.shutter.durationSecondsRange.value, "minimum", 1 / 8000, 1e-300), { mode: "program" }, { illuminanceLux: 1e7 })))
      .toEqual({ fNumber: 16, shutterSeconds: 0.0005, iso: 100 });
    expect(await settings(at(changing((p) => p.body.exposure.iso.range.value, "maximum", 25600, 1e300), { mode: "program", iso: "auto" }, { illuminanceLux: 1e-3 })))
      .toEqual({ fNumber: 4, shutterSeconds: 1.024, iso: 25600 });
    expect(await settings(at(changing((p) => p.lens.exposure.aperture.narrowestAvailableFNumber, "value", 16, 1e300), { mode: "program", iso: 100 }, { illuminanceLux: 1e7 })))
      .toEqual({ fNumber: 16, shutterSeconds: 0.0005, iso: 100 });
    const one = preset((p) => { p.body.exposure.iso.range.value = { minimum: 100, maximum: 100 }; p.body.exposure.iso.settingGrid.values!.value = [100];
      p.body.exposure.shutter.durationSecondsRange.value = { minimum: 0.008, maximum: 0.008 };
      p.lens.exposure.aperture.widestAvailableFNumber.fNumber.value = 8; p.lens.exposure.aperture.narrowestAvailableFNumber.value = 8; });
    expect(await settings(at(one, exposure, { lens: { fNumber: 8 } }))).toEqual({ fNumber: 8, shutterSeconds: 0.008, iso: 100 });
    expect(await refusal(() => at(preset((p) => { p.body.exposure.iso.range.value.minimum = 125; p.body.exposure.iso.settingGrid.values!.value.shift(); }), { ...exposure, iso: 125 })))
      .toBe("camera.body.exposure.iso must offer ISO 100, the capture's exposure reference.");
    for (const change of [(p: Preset): void => { p.lens.exposure.aperture.widestAvailableFNumber.fNumber.value = 9; }, (p: Preset): void => { p.lens.exposure.aperture.narrowestAvailableFNumber.value = 7; }])
      expect(await refusal(() => at(preset(change), exposure, { lens: { fNumber: 7 } }))).toBe("camera.lens.exposure.aperture must offer f/8, the capture's exposure reference.");
    const shutter = "camera.body.exposure.shutter must offer 1/125 s (0.008 s), the capture's exposure reference.";
    expect(await refusal(() => at(preset((p) => { p.body.exposure.shutter.durationSecondsRange.value.maximum = down(0.008); }), { ...exposure, shutterSeconds: 0.004 }))).toBe(shutter);
    expect(await refusal(() => at(preset((p) => { p.body.exposure.shutter.settingGrid = { kind: "discrete-values", values: { value: [0.004, 0.01, 0.02], evidence: p.body.exposure.evidence } }; }),
      { ...exposure, shutterSeconds: 0.01 }))).toBe(shutter);
  }, scaledTimeout(60_000));

  it("takes each range end of a preset and refuses one ulp past it; refuses a fixed setting one ulp outside the camera's range, for a tier and a preset", async () => {
    const range = (change: (p: Preset) => void): Promise<string> => refusal(() => at(preset(change)));
    const shutter = (minimum: number, maximum: number) => (p: Preset): void => { p.body.exposure.shutter.durationSecondsRange.value = { minimum, maximum }; };
    const aperture = (widest: number, narrowest: number) => (p: Preset): void => { p.lens.exposure.aperture.widestAvailableFNumber.fNumber.value = widest; p.lens.exposure.aperture.narrowestAvailableFNumber.value = narrowest; };
    const iso = (minimum: number, maximum: number) => (p: Preset): void => { p.body.exposure.iso.range.value = { minimum, maximum }; p.body.exposure.iso.settingGrid = { kind: "continuous-within-range" }; };
    for (const change of [shutter(1e-9, 30), shutter(1 / 8000, 1e12), aperture(0.5, 16), aperture(4, 1000), iso(1, 25600), iso(100, 1e9)]) expect(await range(change)).toBe("accepted");
    expect(await range(shutter(down(1e-9), 30))).toBe("camera.body.exposure.shutter.durationSecondsRange.value.minimum must be at least 1e-9 s.");
    expect(await range(shutter(1 / 8000, up(1e12)))).toBe("camera.body.exposure.shutter.durationSecondsRange.value.maximum must be at most 1e12 s.");
    expect(await range(aperture(down(0.5), 16))).toBe("camera.lens.exposure.aperture.widestAvailableFNumber must be at least 0.5.");
    expect(await range(aperture(4, up(1000)))).toBe("camera.lens.exposure.aperture.narrowestAvailableFNumber.value must be at most 1000.");
    expect(await range(iso(down(1), 25600))).toBe("camera.body.exposure.iso.range.value.minimum must be at least 1.");
    expect(await range(iso(100, up(1e9)))).toBe("camera.body.exposure.iso.range.value.maximum must be at most 1e9.");
    expect(await range((p) => { p.lens.matchedReference.transmission = { ...(p.lens.matchedReference.transmission as object), value: up(1) }; }))
      .toBe("camera.lens.matchedReference.transmission must be a number from 0 to 1.");
    for (const camera of ["professional", professional] as const) {
      const label = typeof camera === "string" ? camera : "preset";
      expect(await settings(at(camera, exposure, { lens: { fNumber: 4 } })), label).toEqual({ fNumber: 4, shutterSeconds: 0.008, iso: 100 });
      expect(await settings(at(camera, { ...exposure, shutterSeconds: 30 })), label).toEqual({ fNumber: 8, shutterSeconds: 30, iso: 100 });
      for (const [given, more, text] of [[exposure, { lens: { fNumber: down(4) } }, "lens.fNumber 3.9999999999999996 is outside the camera's lens range f/4–f/16."],
        [exposure, { lens: { fNumber: up(16) } }, "lens.fNumber 16.000000000000004 is outside the camera's lens range f/4–f/16."],
        [{ ...exposure, shutterSeconds: down(1 / 8000) }, {}, "exposure.shutterSeconds 0.00012499999999999998 is outside the body's shutter range, 0.000125 s to 30 s."],
        [{ ...exposure, shutterSeconds: up(30) }, {}, "exposure.shutterSeconds 30.000000000000004 is outside the body's shutter range, 0.000125 s to 30 s."],
        [{ ...exposure, iso: down(100) }, {}, "exposure.iso 99.99999999999999 is outside the body's ISO range, ISO 100 to 25600."],
        [{ ...exposure, iso: up(25600) }, {}, "exposure.iso 25600.000000000004 is outside the body's ISO range, ISO 100 to 25600."],
        [{ ...exposure, shutterSeconds: -0 }, {}, "exposure.shutterSeconds must be a positive finite number."], [{ ...exposure, iso: -0 }, {}, "exposure.iso must be a positive finite number."]] as const)
        expect(await refusal(() => at(camera, given, more)), label).toBe(text);
      // #917: a fixed ISO matches the body's settings exactly.
      expect(await refusal(() => at(camera, { ...exposure, iso: up(100) })), label).toMatch(/^exposure\.iso 100\.00000000000001 is not one of the camera's settings: 100, 125, /u);
    }
  }, scaledTimeout(60_000));
});

describe("2.31.0 release review: the review's fixes to caller camera presets (#916, #927)", () => {
  const professional = resolveGenericEquipmentTierCatalog({ presetVersion: "2.1.0" })[2]!;
  type Loose = { body: Record<string, Record<string, Record<string, Record<string, unknown>>>>; lens: { exposure: { aperture: { widestAvailableFNumber: { fNumber: { value: number } };
    narrowestAvailableFNumber: { value: number } } } } };
  const preset = (change: (p: Loose) => void): GenericEquipmentTierPreset => { const p = structuredClone(professional) as unknown as Loose; change(p); return p as unknown as GenericEquipmentTierPreset; };
  const at = (camera: GenericEquipmentTierPreset, given: object = exposure): Promise<unknown> => simulateCapture({ camera, subjectDistanceM: 2, scene: { preset: "uniform" }, output: { width: 8, height: 8 }, exposure: given as never });
  const shutterRange = (p: Loose): { minimum: number; maximum: number } => p.body["exposure"]!["shutter"]!["durationSecondsRange"]!["value"] as { minimum: number; maximum: number };

  it("refuses program mode by the preset's ranges when they leave out an end of the program line, and refuses malformed profiles under camera.…", async () => {
    const program = 'exposure.mode "program" needs camera.lens.exposure.aperture to offer f/4 to f/16 and camera.body.exposure.shutter 1/2000 s to 1.024 s, the program line\'s ends; use another exposure.mode.';
    for (const minimum of [1 / 1000, 1 / 100]) {
      const camera = preset((p) => { shutterRange(p).minimum = minimum; });
      for (const iso of [100, "auto"]) expect(await refusal(() => at(camera, { mode: "program", iso })), `${minimum} ${iso}`).toBe(program);
      expect(await refusal(() => at(camera, { mode: "manual", shutterSeconds: 0.01, iso: 100 })), String(minimum)).toBe("accepted");
    }
    expect(await refusal(() => at(preset((p) => { shutterRange(p).minimum = 1 / 2000; }), { mode: "program", iso: 100 }))).toBe("accepted");
    expect(await refusal(() => at(preset((p) => { shutterRange(p).maximum = 0.5; }), { mode: "program", iso: 100 }))).toBe(program);
    expect(await refusal(() => at(preset((p) => { p.lens.exposure.aperture.narrowestAvailableFNumber.value = 11; }), { mode: "program", iso: 100 }))).toBe(program);
    const body = "camera.body.exposure: genericBodyExposureCapabilityProfile.", lens = "camera.lens.exposure: genericLensExposureCapabilityProfile.";
    for (const [change, text] of [[(p: Loose): void => { p.body["exposure"]!["shutter"]!["durationSecondsRange"]!["value"] = { minimum: 31, maximum: 30 }; }, body + "shutter.durationSecondsRange.value.minimum must be less than or equal to maximum."],
      [(p: Loose): void => { shutterRange(p).minimum = -0; }, body + "shutter.durationSecondsRange.value.minimum must be finite and greater than zero."],
      [(p: Loose): void => { p.body["exposure"]!["iso"]!["range"]!["value"] = { minimum: 200, maximum: 150 }; }, body + "iso.range.value.minimum must be less than or equal to maximum."],
      [(p: Loose): void => { (p.body["exposure"]!["iso"]!["settingGrid"]!["values"] as { value: number[] }).value.push(51200); }, body + "iso.settingGrid.values.value values must lie inside the declared capability range."],
      [(p: Loose): void => { p.body["exposure"]!["shutter"]!["foo"] = {}; }, body + 'shutter has unknown field "foo".'],
      [(p: Loose): void => { p.lens.exposure.aperture.widestAvailableFNumber.fNumber.value = 20; }, lens + "aperture.widestAvailableFNumber.fNumber must not exceed narrowestAvailableFNumber."],
      [(p: Loose): void => { p.lens.exposure.aperture.widestAvailableFNumber.fNumber.value = NaN; }, lens + "aperture.widestAvailableFNumber.fNumber.value must be finite and greater than zero."],
      [(p: Loose): void => { (p.body["iso"]!["standard"]!["exposureIndexRange"] as { minimum: number }).minimum = -1; }, "camera.body.iso: isoCapabilityProfile.standard.exposureIndexRange.minimum must be finite and greater than zero."]] as const)
      expect(await refusal(() => at(preset(change))), text).toBe(text);
    // A Proxy whose ISO grid gives 1e-300 after its first read: the grid is read once.
    const proxied = preset((p) => {
      const values = p.body["exposure"]!["iso"]!["settingGrid"]!["values"] as { value: number[] }, grid = values.value;
      let reads = 0;
      values.value = new Proxy(grid, { get: (target, key, receiver): unknown => (key === "0" && reads++ > 0 ? 1e-300 : Reflect.get(target, key, receiver)) });
    });
    expect(await refusal(() => at(proxied))).toBe("accepted");
  }, scaledTimeout(60_000));
});

describe("2.31.0 release review: distances and pixel pitches at their ends (#923 to #926)", () => {
  const plainPixel = (more: object): unknown => calculateLayeredChartSurfaceAtPixel({ scene, output: { width: 8, height: 8 }, pixel: { x: 4, y: 4 }, sensor: { pixelPitchMicrometers: 1000 },
    lens: { focalLengthMm: 50 }, subjectDistanceM: 2, ...more } as never);
  const cataloguePixel = (lens: object, more: object = {}): unknown => calculateLayeredChartSurfaceAtPixelWithCatalogueLens({ scene, output: { width: 8, height: 8 }, pixel: { x: 4, y: 4 },
    sensor: { pixelPitchMicrometers: 1000 }, lens: { catalogue: "pv-50-1.8", ...lens }, subjectDistanceM: 2, ...more } as never);

  it("takes distances up to 1e7 m and pitches of 0.5 to 1000 µm in the capture, the pixel query and the framing functions, and refuses one ulp past them by name", async () => {
    const plain = (more: object): Promise<unknown> => simulateCapture({ scene: { preset: "uniform" }, output: { width: 8, height: 8 }, ...more });
    const subjectText = "subjectDistanceM must be a positive finite number, at most 1e7.", focusText = "lens.focusDistanceM must be a positive finite number, at most 1e7.";
    expect(await refusal(() => plain({ subjectDistanceM: 1e7 }))).toBe("accepted");
    for (const subjectDistanceM of [up(1e7), 1e308]) {
      expect(await refusal(() => plain({ subjectDistanceM })), String(subjectDistanceM)).toBe(subjectText);
      expect(await refusal(() => plainPixel({ subjectDistanceM })), String(subjectDistanceM)).toBe(subjectText);
      expect(await refusal(() => cataloguePixel({}, { subjectDistanceM })), String(subjectDistanceM)).toBe(subjectText);
      expect(await refusal(() => plain({ lens: { focusDistanceM: subjectDistanceM } })), String(subjectDistanceM)).toBe(focusText);
      expect(await refusal(() => cataloguePixel({ focusDistanceM: subjectDistanceM })), String(subjectDistanceM)).toBe(focusText);
      expect(await refusal(() => calculateChartFraming({ sensor: FULL, catalogue: "pv-50-1.8", chart: { widthM: 1 }, subjectDistanceM } as never))).toBe(subjectText);
    }
    expect(await refusal(() => plainPixel({ subjectDistanceM: 1e7 }))).toBe("accepted");
    expect(await refusal(() => calculateChartFraming({ sensor: FULL, catalogue: "pv-50-1.8", chart: { widthM: 1 }, subjectDistanceM: 1e7 } as never))).toBe("accepted");
    expect(await refusal(() => calculateSubjectDistanceForFraming({ sensor: FULL, catalogue: "pv-50-1.8", chart: { widthM: 1e308 }, fit: "width" } as never)))
      .toBe("chart.widthM must be a positive finite number, at most 1e7.");
    const pitchText = "sensor.pixelPitchMicrometers must be 0.5-1000.";
    for (const pixelPitchMicrometers of [0.5, 1000]) {
      expect(await refusal(() => plainPixel({ sensor: { pixelPitchMicrometers } }))).toBe("accepted");
      expect(await refusal(() => cataloguePixel({}, { sensor: { pixelPitchMicrometers } }))).toBe("accepted");
    }
    for (const pixelPitchMicrometers of [down(0.5), up(1000), 1e-320]) {
      expect(await refusal(() => plainPixel({ sensor: { pixelPitchMicrometers } })), String(pixelPitchMicrometers)).toBe(pitchText);
      expect(await refusal(() => cataloguePixel({}, { sensor: { pixelPitchMicrometers } })), String(pixelPitchMicrometers)).toBe(pitchText);
    }
    expect(await refusal(() => simulateCapture(small({ catalogue: "pv-50-1.8" }, { sensor: { pixelPitchMicrometers: 1e-320 } })))).toBe(pitchText);
  }, scaledTimeout(30_000));
});

describe("2.31.0 release review: light levels and spectral steps (#828, #880, #885, #891, #892, #909)", () => {
  const uniform = (more: object): Promise<SimulateCaptureResult> => simulateCapture({ scene: { preset: "uniform" }, subjectDistanceM: 2, output: { width: 8, height: 8 }, ...more } as SimulateCaptureOptions);
  const position = { xM: 0, yM: 0, heightM: 1 };

  it("takes every light quantity from 1e-80 and refuses the double below it, 1e-320, 0 and -0 by name", async () => {
    const lights: [string, (v: number) => object, string][] = [
      ["illuminanceLux", (v): object => ({ illuminanceLux: v }), "illuminanceLux must be at least 1e-80 lux."],
      ["candela", (v): object => ({ illumination: { points: [{ illuminant: "cie-a", position, intensity: { candela: v } }] } }), "illumination.points[0].intensity.candela must be positive, up to 1000000000, and at least 1e-80."],
      ["guideNumberM", (v): object => ({ illumination: { flash: { output: { guideNumberM: v }, position } } }), "illumination.flash.output.guideNumberM must be positive, up to 10000, and at least 1e-80."],
      ["candelaSeconds", (v): object => ({ illumination: { flash: { output: { candelaSeconds: v }, position } } }), "illumination.flash.output.candelaSeconds must be positive, up to 1000000000, and at least 1e-80."],
      ["powerFraction", (v): object => ({ illumination: { flash: { output: { guideNumberM: 10 }, powerFraction: v, position } } }), "illumination.flash.powerFraction must be positive, up to 1, and at least 1e-80."]];
    for (const [name, light, text] of lights) {
      const least = await uniform(light(1e-80));
      expect(Number.isFinite(least.exposure.greyCardDeviationStops), name).toBe(true);
      for (const value of [down(1e-80), 1e-320, Number.MIN_VALUE]) expect(await refusal(() => uniform(light(value))), name + " " + value).toBe(text);
      for (const value of [0, -0]) expect(await refusal(() => uniform(light(value))), name + " " + value).toBe(name === "illuminanceLux" ? "illuminanceLux must be a positive finite number." : text);
    }
    for (const [name, light] of [["points[0]", (heightM: number): object => ({ illumination: { points: [{ illuminant: "cie-a", position: { ...position, heightM }, intensity: { candela: 100 } }] } })],
      ["flash", (heightM: number): object => ({ illumination: { flash: { output: { guideNumberM: 10 }, position: { ...position, heightM } } } })]] as const) {
      for (const heightM of [1e-3, 1e4]) expect(await refusal(() => uniform(light(heightM))), name + " " + heightM).toBe("accepted");
      for (const heightM of [down(1e-3), up(1e4), -0]) expect(await refusal(() => uniform(light(heightM))), name + " " + heightM).toBe("illumination." + name + ".position.heightM must be at least 1 mm, up to 10 km.");
    }
    expect(await refusal(() => uniform({ scene: { preset: "uniform", reflectance: 1e-303 } }))).toMatch(/^The scene's metered luminance \(6\.8376637629\d*e-300 cd\/m²\) is below 1e-290 cd\/m²/u);
    for (const reflectance of [0, -0]) expect(Array.from((await uniform({ scene: { preset: "uniform", reflectance }, exposure })).image.samples).every(Number.isFinite), String(reflectance)).toBe(true);
    expect(await refusal(() => uniform({ scene: { preset: "uniform", reflectance: 0 }, exposure: { ...exposure, iso: "auto" } })))
      .toMatch(/^The scene meters 0 cd\/m², so exposure\.mode "manual" with exposure\.iso "auto" has nothing to set the exposure from/u);
  }, scaledTimeout(60_000));

  it("runs steps from 1 to 100 nm, 400/N at both ends and two counts whose ⌈400/step⌉ is N + 1, and refuses one ulp outside by name", async () => {
    const run = (step: unknown): Promise<unknown> => simulateCapture({ scene: { preset: "uniform", reflectance: 0.5 }, sensor: { spectralStepNanometers: step as number, noiseSeed: 7 }, output: { width: 2, height: 2 } });
    for (const step of [1, 100, 400 / 400, 400 / 4, 400 / 29, 400 / 398, 1.6, 3.2]) expect(await refusal(() => run(step)), String(step)).toBe("accepted");
    expect(await refusal(() => simulateIdealReference({ scene: { preset: "uniform", reflectance: 0.5 }, sensor: { spectralStepNanometers: 400 / 29 }, output: { width: 2, height: 2 } }))).toBe("accepted");
    for (const step of [down(1), up(100), 400 / 3]) expect(await refusal(() => run(step)), String(step)).toBe("sensor.spectralStepNanometers must be 1-100.");
    for (const step of [0, -0, NaN, "4"]) expect(await refusal(() => run(step)), String(step)).toBe("sensor.spectralStepNanometers must be a positive finite number.");
  }, scaledTimeout(60_000));
});

describe("2.31.0 release review: lens.psf and lens.vignetting at the request (#908)", () => {
  type Psf = { configuration: { psf: { profile: Record<string, unknown> & { nodes: { kernel: Record<string, unknown> }[] } } } };
  const request = (lens: object, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, scene: { preset: "slanted-edge" },
    output: { width: 8, height: 8 }, exposure: { mode: "manual", shutterSeconds: 30, iso: 100 }, lens: { ideal: { focalLengthMm: 1 }, fNumber: 8, ...lens },
    sensor: { pixelPitchMicrometers: 100 }, ...more } as SimulateCaptureOptions);
  /** A copy whose `key` on `target` gives its own value on the first read and `later` after it. */
  const changing = <T extends object>(value: T, target: (v: T) => Record<string, unknown>, key: string, later: unknown): T => {
    const copy = structuredClone(value), object = target(copy), first = object[key];
    let reads = 0;
    Object.defineProperty(object, key, { enumerable: true, get: (): unknown => (reads++ === 0 ? first : later) });
    return copy;
  };

  it("reads a lens.psf profile once (#920), refuses a malformed one by name, and keeps the refusals that hold whatever the profile is first", async () => {
    const psf = structuredClone((await simulateCapture(request({ diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }))).request.diffraction!.psf) as unknown as Psf;
    const reference = Array.from((await simulateCapture(request({ psf }))).image.samples);
    const grid = "lens.psf: lensPsfProfile.nodes must contain exactly one node for every regular-grid coordinate.";
    // A value that changes after the first read: the first value is used, so the capture is the plain profile's.
    for (const later of [5, []]) expect(Array.from((await simulateCapture(request({ psf: changing(psf, (p) => p.configuration.psf.profile, "nodes", later) }))).image.samples), JSON.stringify(later)).toEqual(reference);
    expect(Array.from((await simulateCapture(request({ psf: changing(psf, (p) => p.configuration.psf.profile.nodes[0]!.kernel, "samplePitchMicrometersX", NaN) }))).image.samples)).toEqual(reference);
    const empty = structuredClone(psf);
    empty.configuration.psf.profile.nodes = [];
    expect(await refusal(() => simulateCapture(request({ psf: empty })))).toBe(grid);
    expect(await refusal(() => simulateCapture(request({ psf: null })))).toBe("lens.psf must be an object.");
    expect(await refusal(() => simulateCapture(request({ psf: JSON.parse(JSON.stringify(psf).replace("{", '{"__proto__":{"x":1},')) as object })))).toBe("Unknown lens.psf field: __proto__.");
    const bad = structuredClone(psf) as unknown as { configuration: { psf: { profile?: unknown } } };
    delete bad.configuration.psf.profile;
    const viewRefusal = "simulateDisplayView does not support lens.psf: only the engine-built diffraction kernels (lens.diffraction) are tabulated.";
    expect(await refusal(() => simulateCapture(request({ psf: bad, focusDistanceM: 3, defocus: { model: "geometric-disc" } }))))
      .toBe("lens.defocus cannot be combined with lens.psf: a caller PSF declares its own defocus, so it could be counted twice.");
    expect(await refusal(() => simulateCapture(request({ psf: bad, diffraction: { kind: "circular-aperture", kernelRadiusSamples: 2 } }))))
      .toBe("lens.diffraction cannot be combined with lens.psf: diffraction would be counted twice.");
    expect(await refusal(() => simulateDisplayView(request({ psf: bad }), { width: 8, height: 8 }))).toBe(viewRefusal);
    expect(await refusal(() => prepareDisplayView(request({ psf: bad }), { gpu: "off" }))).toBe(viewRefusal);
    expect(await refusal(() => simulateExposureBuildUp(request({ psf: bad }), { fractions: [0.5, 1] }))).toBe("lens.psf: lensPsfProfile must be an object.");
    expect(await refusal(() => simulateIdealReference(request({ psf: bad })))).toBe("lens.psf: lensPsfProfile must be an object.");
    await prepareLayeredChartScenes();
    expect(await refusal(() => simulateCapture({ ...request({ psf: bad }), scene })))
      .toBe("scene.kind \"layered-chart\" does not support lens.psf in 2.29.0: a caller PSF declares its own defocus. Omit it, or use a single-plane scene.");
    expect(await refusal(() => simulateCapture({ ...request({ psf: bad, defocus: { model: "geometric-disc" } }), scene })))
      .toBe("lens.defocus cannot be combined with lens.psf: a caller PSF declares its own defocus, so it could be counted twice.");
  }, scaledTimeout(60_000));

  it("reads a lens.vignetting profile once (#928), refuses unknown fields (#928), a profile short of the frame (#919) and malformed profiles by name", async () => {
    const valid = { normalizationRadiusMm: 21.6, maximumNormalizedRadius: 1.2, coefficients: { r2: -0.2, r4: 0, r6: 0 } };
    const at = (vignetting: unknown, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, output: { width: 8, height: 8 },
      scene: { preset: "slanted-edge" }, exposure, lens: { vignetting } as never, ...more });
    const reference = Array.from((await simulateCapture(at(valid))).image.samples);
    expect(Array.from((await simulateCapture(at(changing(valid, (v) => v.coefficients, "r2", -5)))).image.samples)).toEqual(reference);
    expect(Array.from((await simulateCapture(at(changing(valid, (v) => v as unknown as Record<string, unknown>, "coefficients", "x")))).image.samples)).toEqual(reference);
    for (const [vignetting, text] of [[{ ...valid, foo: 1 }, "Unknown lens.vignetting field: foo."], [{ ...valid, kind: "cos4" }, "Unknown lens.vignetting field: kind."],
      [{ ...valid, coefficients: { ...valid.coefficients, r8: -100 } }, "Unknown lens.vignetting.coefficients field: r8."],
      [{ ...valid, coefficients: JSON.parse('{"r2":-0.2,"r4":0,"r6":0,"__proto__":{"r8":1}}') as object }, "Unknown lens.vignetting.coefficients field: __proto__."],
      [JSON.parse(JSON.stringify(valid).replace("{", '{"__proto__":{"x":1},')) as object, "Unknown lens.vignetting field: __proto__."]] as const)
      expect(await refusal(() => simulateCapture(at(vignetting))), text).toBe(text);
    for (const [normalizationRadiusMm, covers] of [[0.01, "0.012"], [0.001, "0.0012"], [1e-320, "1.2e-320"]] as const) {
      const text = "lens.vignetting covers " + covers + " mm from the axis (normalizationRadiusMm × maximumNormalizedRadius), and the capture reads the lens 0.0382 mm from the axis: " +
        "extend the profile, or narrow the frame (output.width, output.height, sensor.pixelPitchMicrometers or output.region).";
      expect(await refusal(() => simulateCapture(at({ ...valid, normalizationRadiusMm }))), String(normalizationRadiusMm)).toBe(text);
      expect(await refusal(() => simulateExposureBuildUp(at({ ...valid, normalizationRadiusMm }), { fractions: [0.5, 1] })), String(normalizationRadiusMm)).toBe(text);
    }
    for (const vignetting of [null, []]) expect(await refusal(() => simulateCapture(at(vignetting)))).toBe("lens.vignetting must be an object.");
    for (const [vignetting, text] of [[{ ...valid, normalizationRadiusMm: -0 }, "profile.normalizationRadiusMm must be a finite number greater than zero."],
      [{ ...valid, maximumNormalizedRadius: 1e308 }, "Illumination vignetting profile must keep relative linear throughput strictly greater than zero over maximumNormalizedRadius."],
      [{ ...valid, coefficients: { r2: 1e308, r4: 0, r6: 0 } }, "Illumination vignetting profile must not amplify relative linear throughput above the optical-axis value of 1."],
      [{ ...valid, coefficients: { r2: -0.2, r6: 0 } }, "profile.coefficients.r4 must be finite."]] as const)
      expect(await refusal(() => simulateCapture(at(vignetting))), text).toBe("lens.vignetting: " + text);
    await prepareLayeredChartScenes();
    const malformed = "lens.vignetting: profile.coefficients must be an object.";
    expect(await refusal(() => simulateCapture(at({}, { scene })))).toBe(malformed);
    expect(await refusal(() => simulateIdealReference(at({})))).toBe(malformed);
    expect(await refusal(() => simulateExposureBuildUp(at({}), { fractions: [0.5, 1] }))).toBe(malformed);
  }, scaledTimeout(60_000));
});

describe("2.31.0 release review: camera rotation past 90° (#908)", () => {
  // #929: the refusal states the sampled instants it checks.
  const TEXT = "motion.angularVelocityRadPerSec or motion.handheld turns part of the frame to or past 90° from where the exposure started at one of its sampled instants " +
    "(sensor.temporalSampleCount): lower the rotation or exposure.shutterSeconds.";
  const base = (more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ camera: "professional", subjectDistanceM: 2, scene: { preset: "slanted-edge" },
    output: { width: 8, height: 8 }, exposure: { mode: "manual", shutterSeconds: 1, iso: 100 }, ...more });
  const turning = (angularVelocityRadPerSec: object, more: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions =>
    base({ ...more, motion: { ...more.motion, angularVelocityRadPerSec } as never });

  it("refuses yaw and pitch that turn the frame past 90° together, with every lens and scene option; takes the rates' ends", async () => {
    for (const rates of [{ yaw: 1.2, pitch: 1.2 }, { yaw: Math.PI / 2, pitch: -Math.PI / 2 }]) expect(await refusal(() => simulateCapture(turning(rates))), JSON.stringify(rates)).toBe(TEXT);
    for (const rates of [{ yaw: 1, pitch: 1 }, { yaw: 1.5, pitch: 0.5 }, { yaw: 1.2, pitch: 1.2, roll: 3 }, { yaw: -0 }, { yaw: 1e-320 }])
      expect(await refusal(() => simulateCapture(turning(rates))), JSON.stringify(rates)).toBe("accepted");
    expect(await refusal(() => simulateCapture(turning({ yaw: 1.2, pitch: 1.2 }, { motion: { shutter: "rolling" } })))).toBe(TEXT);
    await prepareLayeredChartScenes();
    for (const [label, more] of [["lens.defocus", { lens: { focusDistanceM: 3, defocus: { model: "geometric-disc" } } }], ["lens.projection", { lens: { projection: "fisheye-equidistant" } }],
      ["lens.catalogue", { camera: undefined, lens: { catalogue: "pv-50-1.8" }, sensor: { pixelPitchMicrometers: 1000 } }], ["layered scene", { scene }]] as [string, Partial<SimulateCaptureOptions>][])
      expect(await refusal(() => simulateCapture(turning({ yaw: 3 }, more))), label).toBe(TEXT);
    for (const yaw of [1e308, NaN, up(100)]) expect(await refusal(() => simulateCapture(turning({ yaw }))), String(yaw)).toBe("motion.angularVelocityRadPerSec.yaw must be a finite number within ±100 rad/s.");
  }, scaledTimeout(60_000));

  it("renders a turn of exactly 90° over the exposure, and refuses from the first rate whose sampled instants reach 90° (#929)", async () => {
    for (const yaw of [down(Math.PI / 2), Math.PI / 2, up(Math.PI / 2)]) expect(await refusal(() => simulateCapture(turning({ yaw }))), String(yaw)).toBe("accepted");
    // The threshold yaw over 1 s on this 8 × 8 frame, by bisection on 0bb9a104 and again after the fixes, pinned with a 1e-6 relative
    // margin: about 180°, 120°, 96° and 93° for 1, 2, 8 (the default) and 16 samples.
    for (const [samples, rendered] of [[1, 3.140539653687091], [2, 2.0936931024580607], [8, 1.6749544819664486], [16, 1.6209236922255954]] as const) {
      const more: Partial<SimulateCaptureOptions> = samples === 8 ? {} : { sensor: { temporalSampleCount: samples } };
      expect(await refusal(() => simulateCapture(turning({ yaw: rendered * (1 - 1e-6) }, more))), samples + " samples").toBe("accepted");
      expect(await refusal(() => simulateCapture(turning({ yaw: rendered * (1 + 1e-6) }, more))), samples + " samples").toBe(TEXT);
    }
  }, scaledTimeout(60_000));
});
