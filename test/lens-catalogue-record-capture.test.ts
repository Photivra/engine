// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, prepareDisplayView, prepareLayeredChartScenes, resolveGenericLensRecord, simulateCapture, simulateDisplayView, simulateIdealReference, type GenericLensRecord,
  type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { createFakeGpu } from "./helpers/fake-webgpu.js";
import { SMALL_FRAME, SMALL_VIEW } from "./helpers/display-view-gpu-fixture.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

/*
 * #809 wiring (2.30.0, group W): `lens.catalogue.record`. A catalogue id's own record (`resolveGenericLensRecord(id)`) passed as
 * the record gives the id's pixels on every path (the capture fast and exact, with focus scatter, defocus and DNG opcodes; the
 * display view on the CPU and on the GPU lens passes; a layered scene); a record out of range is refused naming its field; the
 * record is copied when the request is read, so a change the caller makes while the capture runs does not reach it.
 */
const record = (id: string): SimulateCaptureOptions["lens"] => ({ catalogue: { record: resolveGenericLensRecord(id) } });
const withRecord = (options: SimulateCaptureOptions): SimulateCaptureOptions => {
  const { catalogue, ...lens } = options.lens as Record<string, unknown>;
  const id = typeof catalogue === "string" ? catalogue : (catalogue as { kind: string }).kind, rest = typeof catalogue === "string" ? {} : { ...(catalogue as object), kind: undefined };
  return { ...options, lens: { ...lens, catalogue: { ...rest, record: resolveGenericLensRecord(id) } } as never };
};
const samples = (r: { image: { samples: ArrayLike<number> } }): number[] => Array.from(r.image.samples);
const exposure = { mode: "manual", shutterSeconds: 1 / 250, iso: 100 } as const;
const small = (lens: Record<string, unknown>, extra: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ scene: { preset: "siemens-star" }, subjectDistanceM: 2,
  lens: { fNumber: 2.8, ...lens } as never, sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure, ...extra });

describe("lens.catalogue.record (#809)", () => {
  it("a catalogue id's record gives the id's capture, fast and exact, with focus scatter, defocus and DNG opcodes", async () => {
    const cases: SimulateCaptureOptions[] = [
      small({ catalogue: "pv-50-1.8" }),
      small({ catalogue: "pv-50-1.8" }, { fast: false }),
      small({ catalogue: "pv-24-1.4-pro", focusDistanceM: 1.5, defocus: { model: "geometric-disc" }, focusScatter: { seed: 5, shotIndex: 1 } }),
      small({ catalogue: { kind: "pv-15-2.8-fisheye-pro", fast: false } }),
      small({ catalogue: "pv-100-2.8-macro-pro", focusDistanceM: 0.5 }, { subjectDistanceM: 0.5 })
    ];
    for (const options of cases) {
      const [id, rec] = [await simulateCapture(options), await simulateCapture(withRecord(options))];
      expect(samples(rec), JSON.stringify(options.lens)).toEqual(samples(id));
      expect(Array.from(rec.raw.codes)).toEqual(Array.from(id.raw.codes));
      expect(rec.diagnostics.fast).toEqual(id.diagnostics.fast);
      for (const key of ["lens.catalogue.character", "lens.focusScatter"]) expect(rec.assumptions.find((a) => a.id === key)).toEqual(id.assumptions.find((a) => a.id === key));
      expect(rec.assumptions.find((a) => a.id === "lens.catalogue")!.explanation).toMatch(/^The caller's lens record /);
    }
    const dng = small({ catalogue: "pv-24-1.4-pro" }, { output: { width: 96, height: 64, format: "dng", dng: { lensCorrectionOpcodes: { distortion: true, lateralColor: true, vignetting: true } } } });
    const [id, rec] = [await simulateCapture(dng), await simulateCapture(withRecord(dng))];
    expect(Buffer.from(rec.image.dng!).equals(Buffer.from(id.image.dng!))).toBe(true);
  }, scaledTimeout(240_000));

  it("a catalogue id's record gives the id's display view on the CPU and on the GPU lens passes", async () => {
    const view = { scene: { preset: "siemens-star" }, subjectDistanceM: 2, lens: { catalogue: "pv-50-1.2-pro", fNumber: 8 }, sensor: { pixelPitchMicrometers: 6 },
      output: { ...SMALL_FRAME, format: "srgb-8" } } as SimulateCaptureOptions;
    const region = { ...SMALL_VIEW, region: { x: 90, y: 60, width: 16, height: 12 } };
    expect(samples(await simulateDisplayView(withRecord(view), region))).toEqual(samples(await simulateDisplayView(view, region)));
    const [id, rec] = [await prepareDisplayView(view, { gpu: "auto", gpuDevice: createFakeGpu().gpu }), await prepareDisplayView(withRecord(view), { gpu: "auto", gpuDevice: createFakeGpu().gpu })];
    const [a, b] = [await id.render(region), await rec.render(region)];
    expect(b.diagnostics.fast.execution.backend).toBe("webgpu-f32");
    expect(samples(b)).toEqual(samples(a));
    id.dispose(); rec.dispose();
  }, scaledTimeout(240_000));

  it("a catalogue id's record gives the id's layered scene", async () => {
    const scene: LayeredChartScene = { kind: "layered-chart", cards: [
      { distanceM: 1, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } },
      { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 } }], backPlane: { distanceM: 4, reflectance: 0.5 } };
    await prepareLayeredChartScenes();
    const options = small({ catalogue: "pv-50-1.8", fNumber: 1.8, focusDistanceM: 2, focusScatter: { seed: 7 } }, { scene });
    expect(samples(await simulateCapture(withRecord(options)))).toEqual(samples(await simulateCapture(options)));
  }, scaledTimeout(240_000));

  it("refuses a record out of range by its field, kind with record, and neither", async () => {
    const bad = { ...resolveGenericLensRecord("pv-50-1.8") } as GenericLensRecord;
    const values = { ...bad.values, sphericalWaves: 3 };
    await expect(simulateCapture(small({ catalogue: { record: { ...bad, values } } }))).rejects.toThrow(/lens\.catalogue\.record\.values\.sphericalWaves/);
    await expect(simulateCapture(small({ catalogue: { record: { ...bad, extra: 1 } } }))).rejects.toThrow(/lens\.catalogue\.record has unknown field "extra"/);
    await expect(simulateCapture(small({ catalogue: { kind: "pv-50-1.8", record: bad } }))).rejects.toThrow("lens.catalogue takes kind or record, not both.");
    await expect(simulateCapture(small({ catalogue: { fast: true } }))).rejects.toThrow("lens.catalogue.kind must be a catalogue lens id");
    await expect(simulateCapture(small({ catalogue: { record: "pv-50-1.8" } }))).rejects.toThrow(InvalidConfigurationError);
  }, scaledTimeout(60_000));

  it("copies the record when the request is read: a change while the capture runs does not reach it", async () => {
    const options = small({ catalogue: "pv-50-1.8" }), lens = record("pv-50-1.8") as { catalogue: { record: GenericLensRecord } };
    const running = simulateCapture({ ...options, lens: { ...lens, fNumber: 2.8 } as never });
    (lens.catalogue.record.values as { sphericalWaves: number }).sphericalWaves = 1.9;
    lens.catalogue.record.equivalentFocalLengthMm = 24;
    expect(samples(await running)).toEqual(samples(await simulateCapture(options)));
  }, scaledTimeout(60_000));
  // #868: an own "__proto__" key (as JSON.parse makes it) is refused as an unknown field at its level, and no copy takes a prototype
  // from the caller's data (the capture's copy read a field through it, so a record missing "summary" was accepted).
  it("refuses an own __proto__ key in the record, values and bokeh as an unknown field (#868)", async () => {
    const base = resolveGenericLensRecord("pv-50-1.8"), { summary, ...rest } = base;
    /** `json` (an object's JSON) with an own "__proto__" key holding `inner` added at its end. */
    const withProto = (value: object, inner: object): unknown => JSON.parse(JSON.stringify(value).slice(0, -1) + (Object.keys(value).length ? "," : "") +
      "\"__proto__\":" + JSON.stringify(inner) + "}") as unknown;
    const refused: [Record<string, unknown>, string][] = [
      [{ record: withProto(rest, { summary }) }, "lens.catalogue.record has unknown field \"__proto__\"."],
      [{ record: { ...base, values: withProto(base.values, {}) } }, "lens.catalogue.record.values has unknown field \"__proto__\"."],
      [{ record: { ...base, bokeh: withProto(base.bokeh, {}) } }, "lens.catalogue.record.bokeh has unknown field \"__proto__\"."],
      [{ record: { ...base, bokeh: { ...base.bokeh, blades: withProto(base.bokeh.blades, {}) } } }, "lens.catalogue.record.bokeh.blades has unknown field \"__proto__\"."],
      [{ kind: "pv-50-1.8", values: withProto({}, { comaWaves: 3 }) }, "lens.catalogue.values has unknown field \"__proto__\"."],
      [{ kind: "pv-50-1.8", bokeh: withProto({}, { catsEye: true }) }, "lens.catalogue.bokeh has unknown field \"__proto__\"."],
      [{ kind: "pv-50-1.8", bokeh: { blades: withProto({}, { count: 5 }) } }, "lens.catalogue.bokeh.blades has unknown field \"__proto__\"."]
    ];
    for (const [catalogue, text] of refused) await expect(simulateCapture(small({ catalogue })), text).rejects.toThrow(new InvalidConfigurationError(text));
  });

  // #882: the capture's copy takes the record's own enumerable fields only, so an inherited or non-enumerable field counts as missing;
  // parseGenericLensRecord gives the same texts under its own path (test/generic-lens-record.test.ts).
  it("refuses a record whose fields are inherited or not enumerable as missing them (#882)", async () => {
    const base = resolveGenericLensRecord("pv-24-1.8"), hidden = { ...base };
    Object.defineProperty(hidden, "lensId", { enumerable: false, value: base.lensId });
    const refused: [object, string][] = [
      [Object.create(base) as object, "lensId is required."],
      [{ ...base, values: Object.create(base.values) as object }, "values.sphericalWaves is required."],
      [{ ...base, bokeh: Object.create(base.bokeh) as object }, "bokeh.blades is required."],
      [{ ...base, bokeh: { ...base.bokeh, blades: Object.create(base.bokeh.blades) as object } }, "bokeh.blades.count is required."],
      [hidden, "lensId is required."]
    ];
    for (const [record, text] of refused) {
      await expect(simulateIdealReference(small({ catalogue: { record } })), text).rejects.toThrow(new InvalidConfigurationError("lens.catalogue.record." + text));
    }
  });
});
