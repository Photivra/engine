// SPDX-License-Identifier: Apache-2.0
/**
 * 2.30.0 release review: hostile and boundary input against the release's new public surface, through the root exports only.
 *
 * - Lens records (#809) and a request's values (#810): `GENERIC_LENS_RECORD_RANGES` cannot be changed; a record from untrusted JSON
 *   cannot reach `Object.prototype`; ids named like `Object.prototype`'s members are not lenses; a record whose values change after the
 *   check (a proxy) cannot put an unchecked value into a capture, since `lens.catalogue.record` is copied when the request is read. From 2.31.0 (#868) the `__proto__` values case is a refusal.
 * - The layered fisheye refusal (#797): a framing accepted with a still camera is refused when rotation or hand shake turns its rays
 *   past 75° at a later temporal midpoint, whatever the direction; a roll about the axis and a negligible rotation are not.
 * - `PreparedDisplayView.focusMask` (#821): each bad option is refused by name, a returned mask is the caller's own, and a region is
 *   the whole mask's crop.
 * - `DisplayViewRenderEstimate.cpuSeconds` and `LAYERED_VIEW_CPU_SECONDS_BOUND` (#807): null for a scene of one plane; finite and
 *   falling with the f-number; a render is refused exactly when its estimate is above the bound, with the estimate in the message.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { estimateDisplayViewRender, GENERIC_LENS_IDS, GENERIC_LENS_RECORD_RANGES, InvalidConfigurationError, LAYERED_VIEW_CPU_SECONDS_BOUND, parseGenericLensRecord, prepareDisplayView,
  prepareLayeredChartScenes, resolveGenericLensRecord, resolveLayeredChartPreset, simulateCapture, type GenericLensRecord, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const exposure = { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } as const;
const refusal = async (run: () => unknown): Promise<string> => {
  try { await run(); } catch (error) { if (error instanceof InvalidConfigurationError) return error.message; throw error; }
  return "accepted";
};

describe("2.30.0 release review: lens records and values under hostile input (#809, #810)", () => {
  const copy = (): GenericLensRecord => JSON.parse(JSON.stringify(resolveGenericLensRecord("pv-50-1.8"))) as GenericLensRecord;

  it("keeps the ranges from being changed, in strict code", () => {
    const ranges = GENERIC_LENS_RECORD_RANGES as unknown as Record<string, number[]>;
    expect(() => { ranges["widestFNumber"]![0] = -5; }).toThrow(TypeError);
    expect(() => { ranges["widestFNumber"] = [0, 1e9]; }).toThrow(TypeError);
    expect(() => { ranges["extra"] = [0, 1]; }).toThrow(TypeError);
    expect(GENERIC_LENS_RECORD_RANGES.widestFNumber).toEqual([0.7, 32]);
  });

  it("refuses untrusted JSON that names __proto__, and numbers that are not plain finite numbers", () => {
    const polluted = JSON.parse(JSON.stringify(copy()).replace("{", '{"__proto__":{"polluted":1},')) as unknown;
    expect(() => parseGenericLensRecord(polluted)).toThrow('record has unknown field "__proto__".');
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    for (const bad of [NaN, Infinity, -Infinity, "0.1", true, null, [0.1], { valueOf: (): number => 0.1 }, 1n]) {
      const record = copy() as unknown as { values: Record<string, unknown> };
      record.values["comaWaves"] = bad;
      expect(() => parseGenericLensRecord(record), String(bad)).toThrow("record.values.comaWaves must be a number from 0 to 2.");
    }
    for (const notARecord of [null, undefined, 5, "pv-50-1.8", [], (): void => {}]) expect(() => parseGenericLensRecord(notARecord), String(notARecord)).toThrow(InvalidConfigurationError);
  });

  it("does not take Object.prototype's member names as lens ids", () => {
    for (const id of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", ""]) {
      expect(GENERIC_LENS_IDS as readonly string[]).not.toContain(id);
      expect(() => resolveGenericLensRecord(id as never), id).toThrow(/lensId must be a generic lens catalogue id/u);
    }
  });

  it("copies lens.catalogue.record when the request is read: values that change after the check do not reach the capture", async () => {
    const request = (catalogue: unknown): SimulateCaptureOptions => ({ scene: { preset: "siemens-star" }, output: { width: 24, height: 16 }, sensor: { pixelPitchMicrometers: 375 }, lens: { catalogue, fNumber: 4 } as never });
    const byId = await simulateCapture(request("pv-50-1.8"));
    for (const validReads of [1, 2, 5]) {
      const record = copy();
      let reads = 0;
      (record as { values: object }).values = new Proxy(record.values, { get: (target, key, receiver): unknown => key === "comaWaves" && reads++ >= validReads ? NaN : Reflect.get(target, key, receiver) });
      const result = await simulateCapture(request({ record }));
      expect(Array.from(result.image.samples), `valid for ${validReads} reads`).toEqual(Array.from(byId.image.samples));
    }
    // From 2.31.0 (#868): an own "__proto__" key in JSON values is refused as an unknown field, so nothing under it reaches the capture.
    expect(await refusal(() => simulateCapture(request({ kind: "pv-50-1.8", values: JSON.parse('{"__proto__":{"comaWaves":2}}') as object }))))
      .toBe('lens.catalogue.values has unknown field "__proto__".');
    expect(({} as Record<string, unknown>)["comaWaves"]).toBeUndefined();
  }, scaledTimeout(120_000));
});

describe("2.30.0 release review: the layered fisheye refusal through the public calls (#797)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });
  const scene: LayeredChartScene = { kind: "layered-chart", cards: [
    { distanceM: 1.6, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } },
    { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 } }], backPlane: { distanceM: 3, reflectance: 0.5 } };
  /** A 36 × 24 mm frame of 96 × 64 pixels behind an equisolid fisheye: at 19 mm the still request reads just inside 75°. */
  const fisheye = (focalLengthMm: number, extra: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ scene, subjectDistanceM: 2,
    lens: { ideal: { focalLengthMm, widestFNumber: 1.2 }, fNumber: 4, focusDistanceM: 2, projection: "fisheye-equisolid-angle" } as never,
    sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 40 }, output: { width: 96, height: 64 }, exposure, ...extra });
  const angle = async (request: SimulateCaptureOptions): Promise<number | "accepted"> => {
    const message = await refusal(() => simulateCapture(request));
    return message === "accepted" ? message : Number(/only within 75° of the axis .* reads points (?:.* and )?(\d+\.\d)° (?:off the axis|as the camera moves)/u.exec(message)![1]);
  };

  it("refuses a framing that is inside 75° when still once rotation turns it past 75°, in either direction and on either axis", async () => {
    expect(await angle(fisheye(19))).toBe("accepted");
    for (const angularVelocityRadPerSec of [{ yaw: 5 }, { yaw: -5 }, { pitch: 5 }, { pitch: -5 }])
      expect(await angle(fisheye(19, { motion: { angularVelocityRadPerSec } })), JSON.stringify(angularVelocityRadPerSec)).toBeGreaterThanOrEqual(75);
    expect(await angle(fisheye(19, { motion: { angularVelocityRadPerSec: { yaw: -5 }, shutter: "rolling" } as never }))).toBeGreaterThanOrEqual(75);
    // One temporal sample: its one instant, half the exposure in, is already past 75°.
    expect(await angle(fisheye(19, { motion: { angularVelocityRadPerSec: { yaw: 5 } }, sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 40, temporalSampleCount: 1 } }))).toBeGreaterThanOrEqual(75);
    // A roll about the axis keeps every ray's angle off the axis; a negligible yaw stays inside.
    expect(await angle(fisheye(19, { motion: { angularVelocityRadPerSec: { roll: 5 } } }))).toBe("accepted");
    expect(await angle(fisheye(19, { motion: { angularVelocityRadPerSec: { yaw: 0.001 } } }))).toBe("accepted");
  }, scaledTimeout(180_000));

  it("refuses it for hand shake, and in the prepared display view", async () => {
    const slow = { mode: "manual", shutterSeconds: 1, iso: 100 } as const;
    expect(await angle(fisheye(18.9, { exposure: slow }))).toBe("accepted");
    for (const seed of [0, 1]) expect(await angle(fisheye(18.9, { exposure: slow, motion: { handheld: { seed } } })), `seed ${seed}`).toBeGreaterThanOrEqual(75);
    expect(await refusal(() => prepareDisplayView(fisheye(19, { motion: { angularVelocityRadPerSec: { yaw: 5 } } }), { gpu: "off" }))).toMatch(/only within 75° of the axis/u);
    const still = await prepareDisplayView(fisheye(19), { gpu: "off" });
    expect((await still.render({ width: 24, height: 16 })).view.width).toBe(24);
    still.dispose();
  }, scaledTimeout(120_000));
});

describe("2.30.0 release review: focusMask() options and results (#821)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });
  const options: SimulateCaptureOptions = { scene: resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, aspect: 2 / 3 }), subjectDistanceM: 1,
    lens: { ideal: { focalLengthMm: 50 }, fNumber: 2, focusDistanceM: 1 } as never, sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure };

  it("refuses each bad option by name, hands out its own array each time, and gives a region as the whole mask's crop", async () => {
    const prepared = await prepareDisplayView(options, { gpu: "off" });
    const mask = (view: unknown): unknown => prepared.focusMask(view as never);
    for (const width of [0, -24, 24.5, NaN, Infinity, "24", 1e9, 97, undefined]) expect(() => mask({ width, height: 16 }), String(width)).toThrow("focusMask.width must be an integer from 1 to 96.");
    for (const view of [undefined, null, {}]) expect(() => mask(view), String(view)).toThrow(InvalidConfigurationError);
    expect(() => mask({ width: 24, height: 16, extra: 1 })).toThrow("Unknown focusMask field: extra.");
    for (const region of [{ x: -1, y: 0, width: 8, height: 8 }, { x: NaN, y: 0, width: 8, height: 8 }, { x: 0.5, y: 0, width: 8, height: 8 }, { x: 20, y: 0, width: 8, height: 8 }, { x: 0, y: 0, width: 0, height: 8 }, null, { x: 0, y: 0, width: 8, height: 8, z: 1 }])
      expect(() => mask({ width: 24, height: 16, region }), JSON.stringify(region)).toThrow(/^(focusMask\.region|Unknown focusMask\.region field)/u);
    for (const circleOfConfusionMm of [0, -1, NaN, Infinity, "0.03", null]) expect(() => mask({ width: 24, height: 16, circleOfConfusionMm }), String(circleOfConfusionMm)).toThrow("focusMask.circleOfConfusionMm must be a positive finite number.");
    // The extremes of a valid circle of confusion: finite scores within [0, 1].
    for (const circleOfConfusionMm of [1e-300, 1e300]) for (const score of prepared.focusMask({ width: 24, height: 16, circleOfConfusionMm }).score) expect(score >= 0 && score <= 1).toBe(true);
    const whole = prepared.focusMask({ width: 24, height: 16 }), expected = Array.from(whole.score);
    whole.score.fill(123);
    expect(Array.from(prepared.focusMask({ width: 24, height: 16 }).score)).toEqual(expected);
    const region = prepared.focusMask({ width: 24, height: 16, region: { x: 4, y: 2, width: 8, height: 8 } });
    expect([region.width, region.height]).toEqual([8, 8]);
    expect(Array.from(region.score)).toEqual(Array.from({ length: 64 }, (_, i) => expected[(2 + Math.floor(i / 8)) * 24 + 4 + i % 8]));
    // Called without its object, after dispose.
    const { focusMask } = prepared;
    prepared.dispose();
    expect(Array.from(focusMask({ width: 24, height: 16 }).score)).toEqual(expected);
  }, scaledTimeout(60_000));
});

describe("2.30.0 release review: cpuSeconds and its bound (#807)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });
  /** #807's frame: the large preset focused at 0.6333 m on 6000 × 4000 sites of 6 µm. */
  const frame = (fNumber: number): SimulateCaptureOptions => ({
    scene: resolveLayeredChartPreset({ scale: "large", focusDistanceM: 0.6333, lens: { focalLengthMm: 50 }, aspect: 2 / 3 }), subjectDistanceM: 0.6333,
    lens: { ideal: { focalLengthMm: 50 }, fNumber, focusDistanceM: 0.6333 } as never, sensor: { pixelPitchMicrometers: 6, pixelAperture: { kind: "box", samplesPerAxis: 2 } },
    output: { width: 6000, height: 4000, maximumPixels: 6002 * 4002 }, exposure });
  const view = { width: 384, height: 256 };

  it("is null for a scene of one plane, and finite, positive and falling with the f-number for a layered one", async () => {
    const plane = await prepareDisplayView({ scene: { preset: "siemens-star" }, output: { width: 600, height: 400 } }, { gpu: "off" });
    expect(estimateDisplayViewRender(plane, { width: 60, height: 40 }).cpuSeconds).toBeNull();
    plane.dispose();
    let last = Infinity;
    for (const fNumber of [2.8, 8]) {
      const prepared = await prepareDisplayView(frame(fNumber), { gpu: "off" });
      const { cpuSeconds } = estimateDisplayViewRender(prepared, view);
      prepared.dispose();
      expect(Number.isFinite(cpuSeconds) && cpuSeconds! > 0, `f/${fNumber}: ${cpuSeconds}`).toBe(true);
      expect(cpuSeconds!, `f/${fNumber}`).toBeLessThan(last);
      last = cpuSeconds!;
    }
  }, scaledTimeout(120_000));

  it("refuses a render exactly when its estimate is above the bound, with the estimate in the message; fast: false is bounded too", async () => {
    const prepared = await prepareDisplayView(frame(2), { gpu: "off" });
    const region = (width: number): { x: number; y: number; width: number; height: number } => ({ x: 0, y: 0, width, height: 256 });
    const estimate = (width: number): number => estimateDisplayViewRender(prepared, { ...view, region: region(width) }).cpuSeconds!;
    // The widest region of full height under the bound, by bisection (the estimate grows with the region; a 16-pixel column is over).
    let under = 1, over = 16;
    expect(estimate(under)).toBeLessThanOrEqual(LAYERED_VIEW_CPU_SECONDS_BOUND);
    expect(estimate(over)).toBeGreaterThan(LAYERED_VIEW_CPU_SECONDS_BOUND);
    while (over - under > 1) { const middle = (under + over) >> 1; if (estimate(middle) > LAYERED_VIEW_CPU_SECONDS_BOUND) over = middle; else under = middle; }
    const message = await refusal(() => prepared.render({ ...view, region: region(over) }));
    expect(message).toBe(`scene.kind "layered-chart": this render is estimated at ${Math.round(estimate(over))} CPU seconds, above the bound of 600: at f/2 the largest defocus kernel has a radius of 136 sites. Render a region, or use a larger f-number.`);
    // A small region of the refused view renders.
    const small = { x: 190, y: 126, width: 2, height: 2 };
    expect(estimateDisplayViewRender(prepared, { ...view, region: small }).cpuSeconds!).toBeLessThan(LAYERED_VIEW_CPU_SECONDS_BOUND);
    const rendered = await prepared.render({ ...view, region: small });
    for (const sample of rendered.image.samples) expect(Number.isFinite(sample)).toBe(true);
    prepared.dispose();
    const exact = await prepareDisplayView({ ...frame(2), fast: false }, { gpu: "off" });
    expect(await refusal(() => exact.render(view))).toMatch(/above the bound of 600/u);
    exact.dispose();
  }, scaledTimeout(180_000));
});
