// SPDX-License-Identifier: Apache-2.0
/**
 * #809: a lens record. Every catalogue entry written as a record and passed back resolves as its id does (the same lens, the same PSF,
 * the same focus error and framing); records round-trip through JSON; out-of-range and inconsistent fields are refused by name; the
 * record's resolution does not bundle the catalogue's data. The capture, display-view, GPU and layered paths take the record through the
 * facade wiring (group W, 2.30.0), which adds their pixel tests.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { rolldown } from "rolldown";
import { calculateChartFraming, calculateSubjectDistanceForFraming, InvalidConfigurationError, InvalidScientificInputError, resolveSensorProfile } from "../src/index.js";
import { GENERIC_LENS_CATALOGUE, GENERIC_LENS_EVIDENCE, GENERIC_LENS_IDS, GENERIC_LENS_RECORD_RANGES, genericLensResolver, parseGenericLensRecord, resolveGenericLens, resolveGenericLensFromRecord,
  resolveGenericLensRecord, simulateGenericLensFocusError, type GenericLensRecord, type ResolvedGenericLens } from "../src/equipment/generic-lens-catalogue.js";
import { resolveGenericLensRecordFor } from "../src/equipment/generic-lens-record.js";
import { mergeGenericLensValues } from "../src/equipment/generic-lens-record-check.js";
import { openPupilAreaRatio, resolveDefocusBokehOptions } from "../src/optics/defocus-bokeh-kernel.js";
import { createGenericLensPsfProfile } from "../src/optics/generic-lens-psf.js";
import { scaledTimeout as testTimeout } from "./helpers/test-timeout.js";

const FULL_FRAME = { widthMm: 36, heightMm: 24 }, APS_C = { widthMm: 23.5, heightMm: 15.6 };
const PHONE_PROFILE = resolveSensorProfile("phone-50mp-stacked"), PHONE = { widthMm: PHONE_PROFILE.sensorWidthMm, heightMm: PHONE_PROFILE.sensorHeightMm };
const EVIDENCE = [{ sourceOrigin: "photivra" as const, sourceReference: "test:generic-lens-record", reuseStatus: "photivra-owned" as const }];
const areaOf = (id: string): { widthMm: number; heightMm: number }[] => (id.endsWith("-phone") ? [PHONE] : [FULL_FRAME, APS_C]);
/** A caller's record resolves to the id's lens with the model evidence only and its own first limitation; everything else is equal. */
const asCatalogue = (lens: ResolvedGenericLens): ResolvedGenericLens => ({ ...lens, evidence: GENERIC_LENS_EVIDENCE, limitations: lens.limitations.map((line, i) => (i === 0 ? "-" : line)) });
const sameLens = (fromRecord: ResolvedGenericLens, fromId: ResolvedGenericLens): void => {
  expect(fromRecord.evidence).toEqual(GENERIC_LENS_EVIDENCE.slice(1));
  expect(fromRecord.limitations[0]).toMatch(/caller's lens record/u);
  expect(asCatalogue(fromRecord)).toStrictEqual(asCatalogue(fromId));
};
const settingsOf = (lens: ResolvedGenericLens): { fNumber?: number; focusDistanceM?: number }[] => [{}, { fNumber: lens.narrowestFNumber },
  { fNumber: Math.min(lens.narrowestFNumber, lens.widestFNumber * 2), focusDistanceM: lens.minimumFocusDistanceM * 1.5 }, { focusDistanceM: lens.minimumFocusDistanceM }];

describe("lens records (#809)", () => {
  it("resolve every catalogue lens written as a record exactly as its id, on each sensor, f-number and focus", () => {
    expect(GENERIC_LENS_IDS).toHaveLength(33);
    for (const id of GENERIC_LENS_IDS) {
      const record = resolveGenericLensRecord(id);
      expect(Object.keys(record).sort()).toEqual(["bokeh", "equivalentFocalLengthMm", "fisheyeImage", "kind", "lensId", "maximumMagnification", "name", "narrowestFNumber", "note",
        "projection", "set", "summary", "values", "widestFNumber"]);
      // #842: the parser returns a frozen plain-data copy of the record it checked, never the caller's object.
      expect(parseGenericLensRecord(record)).toStrictEqual(record);
      expect(parseGenericLensRecord(record)).not.toBe(record);
      for (const activeImagingArea of areaOf(id)) {
        for (const settings of settingsOf(resolveGenericLens({ lensId: id, activeImagingArea }))) {
          const fromId = resolveGenericLens({ lensId: id, activeImagingArea, ...settings });
          sameLens(resolveGenericLens({ record, activeImagingArea, ...settings }), fromId);
          expect(resolveGenericLensFromRecord({ record, activeImagingArea, ...settings })).toStrictEqual(resolveGenericLens({ record, activeImagingArea, ...settings }));
        }
      }
    }
  });

  it("carry the catalogue's values, bokeh rule and cat's eye", () => {
    const pro = resolveGenericLensRecord("pv-35-1.2-pro"), consumer = resolveGenericLensRecord("pv-85-1.8"), fisheye = resolveGenericLensRecord("pv-8-3.5-fisheye-pro");
    expect(pro.bokeh).toEqual({ blades: { count: 9, curvature: 0.7, circularAtOrBelowFNumber: 1.2 }, catsEye: true });
    expect(consumer.bokeh).toEqual({ blades: { count: 7, curvature: 0.3, circularAtOrBelowFNumber: 1.8 }, catsEye: false });
    expect(fisheye).toMatchObject({ kind: "fisheye", projection: "fisheye-equisolid-angle", fisheyeImage: "circular", bokeh: { catsEye: false } });
    expect(resolveGenericLensRecord("pv-50-1.8").fisheyeImage).toBeNull();
    // The signed corner distortion: barrel −, pincushion +.
    expect(resolveGenericLensRecord("pv-10-3.2-pro").values.distortionMagnitude).toBeCloseTo(-0.025, 15);
    expect(consumer.values.distortionMagnitude).toBeGreaterThan(0);
    // The catalogue's data is not changed by building a record from it.
    expect(GENERIC_LENS_CATALOGUE.find((e) => e.lensId === "pv-50-1.8")!.adjustments).toEqual({ distortion: -0.3, spherical: 0.7, coma: 0.7, astigmatism: 0.7, fieldCurvature: 0.7,
      axialColor: 0.8, lateralColor: 0.6, vignetting: 0.8 });
  });

  it("round-trip through JSON and give the same lens and the same PSF", () => {
    for (const id of ["pv-50-1.2-pro", "pv-15-2.8-fisheye-pro", "pv-100-2.8-macro-pro", "pv-16-2.8", "pv-77-2.8-phone"]) {
      const record = JSON.parse(JSON.stringify(resolveGenericLensRecord(id))) as GenericLensRecord, area = areaOf(id)[0]!;
      expect(record).toEqual(resolveGenericLensRecord(id));
      const settings = { fNumber: resolveGenericLensRecord(id).widestFNumber, focusDistanceM: 3 };
      const fromRecord = resolveGenericLens({ record, activeImagingArea: area, ...settings }), fromId = resolveGenericLens({ lensId: id, activeImagingArea: area, ...settings });
      sameLens(fromRecord, fromId);
      const frameHalfMm = { x: area.widthMm / 2, y: area.heightMm / 2 }, field = { fieldHalfExtentMm: { x: frameHalfMm.x + 0.2, y: frameHalfMm.y + 0.2 }, frameHalfMm, evidence: EVIDENCE };
      const pitch = id.endsWith("-phone") ? 2 : 6;
      expect(createGenericLensPsfProfile({ lens: fromRecord, focusDistanceM: 3, sitePitchMicrometers: pitch, ...field }))
        .toStrictEqual(createGenericLensPsfProfile({ lens: fromId, focusDistanceM: 3, sitePitchMicrometers: pitch, ...field }));
    }
  }, testTimeout(120_000));

  it("give the same focus error and framing as the id", () => {
    for (const id of ["pv-50-1.8", "pv-100-2.8-macro-pro", "pv-8-3.5-fisheye-pro"]) {
      const record = resolveGenericLensRecord(id), common = { activeImagingArea: FULL_FRAME, fNumber: record.widestFNumber, focusDistanceM: 2, seed: 7, shotIndex: 3 };
      expect(simulateGenericLensFocusError({ record, ...common })).toStrictEqual(simulateGenericLensFocusError({ lensId: id, ...common }));
      for (const breathing of [false, true]) {
        const input = { sensor: FULL_FRAME, chart: { widthM: 0.6 } };
        expect(calculateSubjectDistanceForFraming({ ...input, catalogue: { record, breathing } })).toStrictEqual(calculateSubjectDistanceForFraming({ ...input, catalogue: { kind: id, breathing } }));
        expect(calculateChartFraming({ ...input, subjectDistanceM: 1.5, catalogue: { record, breathing } }))
          .toStrictEqual(calculateChartFraming({ ...input, subjectDistanceM: 1.5, catalogue: { kind: id, breathing } }));
      }
    }
  });

  it("change the lens when a value changes, and resolve a caller's own lens", () => {
    const base = resolveGenericLensRecord("pv-50-1.8");
    const own: GenericLensRecord = { ...base, lensId: "my-lens-58", name: "My 58 mm f/1.4", equivalentFocalLengthMm: 58, widestFNumber: 1.4, narrowestFNumber: 16,
      values: { ...base.values, comaWaves: 1.6, distortionMagnitude: 0.02, breathingFraction: 0.1 }, bokeh: { blades: { count: 6, curvature: 0, circularAtOrBelowFNumber: 1.4 }, catsEye: true },
      note: "A caller's lens.", summary: "Coma wide open; pincushion" };
    const lens = resolveGenericLensFromRecord({ record: own, activeImagingArea: FULL_FRAME, focusDistanceM: 1 });
    expect(lens).toMatchObject({ lensId: "my-lens-58", name: "My 58 mm f/1.4", focalLengthMm: 58, widestFNumber: 1.4, fNumbers: [1.4, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16] });
    expect(lens.character.aberrations.comaWaves).toBeCloseTo(1.6 * lens.character.closeFocusGain, 14);
    expect(lens.character.distortion.corner).toBe(0.02);
    expect(lens.character.bokeh.blades).toEqual({ count: 6, firstBladeEdgeAngleDegrees: 0, curvature: 0, circularAtOrBelowFNumber: 1.4 });
    expect(lens.character.bokeh.catsEye?.apertures).toHaveLength(1);
    expect(lens.character.breathing.atMinimumFocus).toBe(0.1);
    // The range checks of the resolution apply to a record as to an id.
    expect(() => resolveGenericLensFromRecord({ record: own, activeImagingArea: FULL_FRAME, fNumber: 1.2 })).toThrow(InvalidScientificInputError);
    expect(() => resolveGenericLensFromRecord({ record: own, activeImagingArea: FULL_FRAME, focusDistanceM: 0.2 })).toThrow(/closer than the My 58 mm f\/1.4 minimum focus distance/u);
  });

  it("refuse an out-of-range value naming the field and its range", () => {
    const base = resolveGenericLensRecord("pv-24-1.4-pro");
    const at = (path: string, value: unknown): GenericLensRecord => {
      const copy = JSON.parse(JSON.stringify(base)) as Record<string, unknown>, keys = path.split(".");
      let node = copy;
      for (const key of keys.slice(0, -1)) node = node[key] as Record<string, unknown>;
      node[keys.at(-1)!] = value;
      return copy as unknown as GenericLensRecord;
    };
    for (const [path, [minimum, maximum]] of Object.entries(GENERIC_LENS_RECORD_RANGES)) {
      const span = maximum - minimum, message = "lens.catalogue.record." + path + " must be a number from " + minimum + " to " + maximum + ".";
      for (const value of [maximum + span / 100, minimum - span / 100, Number.NaN, "1"]) {
        expect(() => parseGenericLensRecord(at(path, value), "lens.catalogue.record"), path + " = " + String(value)).toThrow(new InvalidConfigurationError(message));
      }
      // Each bound itself is in range for the field's own check (the cross-field checks may still refuse the record).
      for (const value of [minimum, maximum]) {
        try { parseGenericLensRecord(at(path, value)); } catch (error) { expect(String(error)).not.toMatch(new RegExp("record\\." + path.replace(/\./gu, "\\.") + " must be a number", "u")); }
      }
    }
    const refused: [GenericLensRecord, RegExp][] = [
      [{ ...base, extra: 1 } as GenericLensRecord, /^record has unknown field "extra"\.$/u],
      [{ ...base, values: { ...base.values, extra: 1 } } as GenericLensRecord, /^record\.values has unknown field "extra"\.$/u],
      [{ ...base, bokeh: { ...base.bokeh, blades: { ...base.bokeh.blades, extra: 1 } } } as GenericLensRecord, /^record\.bokeh\.blades has unknown field "extra"\.$/u],
      [{ ...base, values: { ...base.values, opticalVignettingStops: 1.36 } }, /^record\.bokeh\.catsEye needs values\.opticalVignettingStops of at most 1\.35\.$/u],
      [without(base, "summary"), /record\.summary is required\./u],
      [{ ...base, values: without(base.values, "ghostFraction") }, /record\.values\.ghostFraction is required\./u],
      [{ ...base, lensId: "has space" }, /record\.lensId is invalid\./u],
      [{ ...base, lensId: "x".repeat(101) }, /record\.lensId is invalid\./u],
      [{ ...base, summary: "x".repeat(41) }, /record\.summary is invalid\./u],
      [{ ...base, set: "cine" as never }, /record\.set must be professional or consumer or phone\./u],
      [{ ...base, projection: "fisheye-stereographic" as never }, /record\.projection must be rectilinear or fisheye-equisolid-angle\./u],
      [at("bokeh.blades.count", 7.5), /record\.bokeh\.blades\.count must be a whole number\./u],
      [{ ...base, widestFNumber: 8, narrowestFNumber: 4 }, /record\.widestFNumber must not exceed narrowestFNumber\./u],
      [{ ...base, kind: "fisheye" }, /kind "fisheye" and a fisheyeImage go exactly with the fisheye projection/u],
      [{ ...base, fisheyeImage: "circular" }, /kind "fisheye" and a fisheyeImage go exactly with the fisheye projection/u],
      [{ ...resolveGenericLensRecord("pv-15-2.8-fisheye-pro"), fisheyeImage: null }, /kind "fisheye" and a fisheyeImage go exactly with the fisheye projection/u],
      [{ ...base, values: { ...base.values, naturalVignettingStops: 1.5, opticalVignettingStops: 1.2 } }, /naturalVignettingStops \+ opticalVignettingStops must not exceed 2\.5/u],
      [{ ...resolveGenericLensRecord("pv-15-2.8-fisheye-pro"), bokeh: { blades: base.bokeh.blades, catsEye: true } }, /record\.bokeh\.catsEye applies to rectilinear lenses only\./u],
      [null as unknown as GenericLensRecord, /record/u]
    ];
    for (const [record, message] of refused) {
      expect(() => parseGenericLensRecord(record), String(message)).toThrow(InvalidConfigurationError);
      expect(() => parseGenericLensRecord(record), String(message)).toThrow(message);
    }
    // resolveGenericLens takes exactly one of an id and a record; its record is checked the same way.
    expect(() => resolveGenericLens({ lensId: "pv-50-1.8", record: base, activeImagingArea: FULL_FRAME })).toThrow(/exactly one lens/u);
    expect(() => resolveGenericLens({ activeImagingArea: FULL_FRAME })).toThrow(/exactly one lens/u);
    expect(() => resolveGenericLens({ record: at("values.comaWaves", 3), activeImagingArea: FULL_FRAME })).toThrow("record.values.comaWaves must be a number from 0 to 2.");
    expect(() => calculateChartFraming({ sensor: FULL_FRAME, chart: { widthM: 1 }, subjectDistanceM: 2, catalogue: { record: at("maximumMagnification", 2) } }))
      .toThrow("catalogue.record.maximumMagnification must be a number from 0.01 to 1.");
  });

  // #854 (E2.4): every refusal text of the record check and of the values merge, whole and byte for byte, pinned before the check was
  // built from shared fragments and equal after it.
  it("keep every refusal text of the record check and the values merge (#854)", () => {
    const base = resolveGenericLensRecord("pv-24-1.4-pro"), fisheye = resolveGenericLensRecord("pv-15-2.8-fisheye-pro");
    const texts: [unknown, string][] = [
      [null, "lens.catalogue.record must be an object."],
      [[], "lens.catalogue.record must be an object."],
      [{ ...base, extra: 1 }, "lens.catalogue.record has unknown field \"extra\"."],
      [{ ...base, values: { ...base.values, extra: 1 } }, "lens.catalogue.record.values has unknown field \"extra\"."],
      [{ ...base, bokeh: { ...base.bokeh, extra: 1 } }, "lens.catalogue.record.bokeh has unknown field \"extra\"."],
      [{ ...base, bokeh: { ...base.bokeh, blades: { ...base.bokeh.blades, extra: 1 } } }, "lens.catalogue.record.bokeh.blades has unknown field \"extra\"."],
      [{ ...base, values: [1] }, "lens.catalogue.record.values has unknown field \"0\"."],
      [{ ...base, values: [] }, "lens.catalogue.record.values must be an object."],
      [{ ...base, bokeh: 1 }, "lens.catalogue.record.bokeh must be an object."],
      [{ ...base, bokeh: { ...base.bokeh, blades: null } }, "lens.catalogue.record.bokeh.blades must be an object."],
      [without(base, "lensId"), "lens.catalogue.record.lensId is required."],
      [{ ...base, values: without(base.values, "closeFocusFactor") }, "lens.catalogue.record.values.closeFocusFactor is required."],
      [{ ...base, bokeh: { ...base.bokeh, blades: without(base.bokeh.blades, "curvature") } }, "lens.catalogue.record.bokeh.blades.curvature is required."],
      [{ ...base, lensId: "-x" }, "lens.catalogue.record.lensId is invalid."],
      [{ ...base, name: "" }, "lens.catalogue.record.name is invalid."],
      [{ ...base, note: "x".repeat(401) }, "lens.catalogue.record.note is invalid."],
      [{ ...base, summary: 3 }, "lens.catalogue.record.summary is invalid."],
      [{ ...base, set: "cine" }, "lens.catalogue.record.set must be professional or consumer or phone."],
      [{ ...base, kind: "zoom" }, "lens.catalogue.record.kind must be standard or macro or fisheye."],
      [{ ...base, projection: "fisheye-stereographic" }, "lens.catalogue.record.projection must be rectilinear or fisheye-equisolid-angle."],
      [{ ...base, fisheyeImage: "cropped" }, "lens.catalogue.record.fisheyeImage must be null or circular or full-frame."],
      [{ ...base, bokeh: { ...base.bokeh, catsEye: 1 } }, "lens.catalogue.record.bokeh.catsEye must be true or false."],
      [{ ...base, equivalentFocalLengthMm: 0 }, "lens.catalogue.record.equivalentFocalLengthMm must be a number from 1 to 4000."],
      [{ ...base, values: { ...base.values, distortionMagnitude: "0" } }, "lens.catalogue.record.values.distortionMagnitude must be a number from -0.1 to 0.1."],
      [{ ...base, bokeh: { ...base.bokeh, blades: { ...base.bokeh.blades, circularAtOrBelowFNumber: 200 } } },
        "lens.catalogue.record.bokeh.blades.circularAtOrBelowFNumber must be a number from 0.5 to 128."],
      [{ ...base, bokeh: { ...base.bokeh, blades: { ...base.bokeh.blades, count: 7.5 } } }, "lens.catalogue.record.bokeh.blades.count must be a whole number."],
      [{ ...base, widestFNumber: 8, narrowestFNumber: 4 }, "lens.catalogue.record.widestFNumber must not exceed narrowestFNumber."],
      [{ ...base, kind: "fisheye" }, "lens.catalogue.record: kind \"fisheye\" and a fisheyeImage go exactly with the fisheye projection."],
      [{ ...fisheye, fisheyeImage: null }, "lens.catalogue.record: kind \"fisheye\" and a fisheyeImage go exactly with the fisheye projection."],
      [{ ...base, values: { ...base.values, naturalVignettingStops: 1.5, opticalVignettingStops: 1.2 } },
        "lens.catalogue.record.values: naturalVignettingStops + opticalVignettingStops must not exceed 2.5."],
      [{ ...fisheye, bokeh: { ...fisheye.bokeh, catsEye: true } }, "lens.catalogue.record.bokeh.catsEye applies to rectilinear lenses only."],
      [{ ...base, values: { ...base.values, opticalVignettingStops: 1.4 } }, "lens.catalogue.record.bokeh.catsEye needs values.opticalVignettingStops of at most 1.35."]
    ];
    for (const [record, text] of texts) {
      expect(() => parseGenericLensRecord(record, "lens.catalogue.record"), text).toThrow(new InvalidConfigurationError(text));
      // The default path is "record".
      expect(() => parseGenericLensRecord(record), text).toThrow(new InvalidConfigurationError(text.replace("lens.catalogue.record", "record")));
    }
    const merged: [unknown, unknown, boolean, string][] = [
      [0.4, undefined, false, "lens.catalogue.values must be an object."],
      [undefined, { blades: 7 }, false, "lens.catalogue.bokeh.blades must be an object."],
      [{ comaWaves: 3 }, undefined, false, "lens.catalogue.values.comaWaves must be a number from 0 to 2."],
      [{ extra: 1 }, undefined, false, "lens.catalogue.values has unknown field \"extra\"."],
      [undefined, { blades: { count: 2 } }, false, "lens.catalogue.bokeh.blades.count must be a number from 3 to 32."],
      [{ ghostFraction: 0.5 }, undefined, true,
        "lens.catalogue.values.ghostFraction is not rendered on any path (ghosts are reported numbers only). Omit it, or give the lens's own."]
    ];
    for (const [values, bokeh, render, text] of merged) {
      expect(() => mergeGenericLensValues(base, values, bokeh, "lens.catalogue", render), text).toThrow(new InvalidConfigurationError(text));
    }
  });

  // #842: the parser read the caller's record and returned it, and the resolution read it again, so a getter or a Proxy could give the
  // check a valid value and the resolution another (NaN in the issue). Each field is now read once, into the copy that is resolved.
  it("read each field of a caller's record once and resolve the values checked (#842)", () => {
    const base = resolveGenericLensRecord("pv-50-1.8"), plain = resolveGenericLensFromRecord({ record: base, activeImagingArea: FULL_FRAME });
    /** The issue's record: comaWaves is 0.1 for its first two reads and NaN after. */
    const getterRecord = (): { record: GenericLensRecord; reads: () => number } => {
      let reads = 0;
      const values = { ...base.values };
      Object.defineProperty(values, "comaWaves", { enumerable: true, get: () => (++reads <= 2 ? 0.1 : Number.NaN) });
      return { record: { ...base, values }, reads: () => reads };
    };
    const resolvers: [string, (record: GenericLensRecord) => ResolvedGenericLens][] = [
      ["resolveGenericLens", (record): ResolvedGenericLens => resolveGenericLens({ record, activeImagingArea: FULL_FRAME })],
      ["resolveGenericLensFromRecord", (record): ResolvedGenericLens => resolveGenericLensFromRecord({ record, activeImagingArea: FULL_FRAME })],
      // The layered pixel query and the framing functions resolve a record through genericLensResolver.
      ["genericLensResolver", (record): ResolvedGenericLens => genericLensResolver(undefined, record, "lens.catalogue.record")(FULL_FRAME)]
    ];
    for (const [name, resolveRecord] of resolvers) {
      const { record, reads } = getterRecord(), lens = resolveRecord(record);
      expect(reads(), name).toBe(1);
      expect(lens.character.aberrations.comaWaves, name).toBe(0.1);
      expect(lens, name).toStrictEqual(resolveRecord({ ...base, values: { ...base.values, comaWaves: 0.1 } }));
      // A getter that gives an invalid value on its one read is refused by name.
      let first = true;
      const values = { ...base.values };
      Object.defineProperty(values, "comaWaves", { enumerable: true, get: () => (first ? (first = false, Number.NaN) : 0.1) });
      expect(() => resolveRecord({ ...base, values }), name).toThrow(new InvalidConfigurationError(
        (name === "genericLensResolver" ? "lens.catalogue.record" : "record") + ".values.comaWaves must be a number from 0 to 2."));
    }
    // A Proxy record (and Proxy values and bokeh): every field is read once, and the copy resolves as the plain record does.
    const gets = new Map<string, number>();
    const counted = <T extends object>(target: T, at: string): T => new Proxy(target, { get: (t, key, receiver): unknown => {
      if (typeof key === "string") gets.set(at + key, (gets.get(at + key) ?? 0) + 1);
      return Reflect.get(t, key, receiver) as unknown;
    } });
    const proxied = counted({ ...base, values: counted({ ...base.values }, "values."), bokeh: counted({ ...base.bokeh, blades: counted({ ...base.bokeh.blades }, "bokeh.blades.") },
      "bokeh.") }, "");
    expect(resolveGenericLensFromRecord({ record: proxied, activeImagingArea: FULL_FRAME })).toStrictEqual(plain);
    expect([...gets.keys()].sort()).toEqual(Object.keys(GENERIC_LENS_RECORD_RANGES).concat(["lensId", "name", "set", "kind", "projection", "fisheyeImage", "values", "bokeh",
      "bokeh.blades", "bokeh.catsEye", "note", "summary"]).sort());
    expect([...gets.values()].every((n) => n === 1)).toBe(true);
    // The returned record is a copy, frozen all the way down; the caller's record is not frozen or changed.
    const caller = JSON.parse(JSON.stringify(base)) as GenericLensRecord, parsed = parseGenericLensRecord(caller);
    expect(parsed).not.toBe(caller);
    expect(parsed.values).not.toBe(caller.values);
    expect(parsed.bokeh.blades).not.toBe(caller.bokeh.blades);
    for (const part of [parsed, parsed.values, parsed.bokeh, parsed.bokeh.blades]) expect(Object.isFrozen(part)).toBe(true);
    expect(Object.isFrozen(caller) || Object.isFrozen(caller.values)).toBe(false);
    expect(parsed).toStrictEqual(base);
    // A field named like Object.prototype's own accessor is still refused as unknown, and not read.
    const proto = JSON.parse("{\"__proto__\": 1}") as object;
    expect(() => parseGenericLensRecord({ ...base, ...proto })).toThrow(new InvalidConfigurationError("record has unknown field \"__proto__\"."));
  });

  // #842: a request's values are read once too: the merge reads each of its fields into new objects, and the check reads those.
  it("read each of a request's values once and resolve the values checked (#842)", () => {
    const base = resolveGenericLensRecord("pv-50-1.8");
    let reads = 0;
    const values = {};
    Object.defineProperty(values, "comaWaves", { enumerable: true, get: () => (++reads <= 1 ? 0.1 : Number.NaN) });
    const gets = new Map<string, number>();
    const blades = new Proxy({ count: 6, curvature: 0.5 }, { get: (t, key, receiver): unknown => {
      if (typeof key === "string") gets.set(key, (gets.get(key) ?? 0) + 1);
      return Reflect.get(t, key, receiver) as unknown;
    } });
    const lens = resolveGenericLens({ lensId: "pv-50-1.8", values, bokeh: { blades }, activeImagingArea: FULL_FRAME });
    expect(reads).toBe(1);
    expect([...gets.entries()].sort()).toEqual([["count", 1], ["curvature", 1]]);
    expect(lens.character.aberrations.comaWaves).toBe(0.1);
    expect(lens.character.bokeh.blades).toMatchObject({ count: 6, curvature: 0.5, circularAtOrBelowFNumber: base.bokeh.blades.circularAtOrBelowFNumber });
    expect(lens).toStrictEqual(resolveGenericLens({ lensId: "pv-50-1.8", values: { comaWaves: 0.1 }, bokeh: { blades: { count: 6, curvature: 0.5 } }, activeImagingArea: FULL_FRAME }));
  });

  // #868: an own "__proto__" key in a request's values is refused as an unknown field; the merge's copy took it as its prototype.
  it("refuse an own __proto__ key in a request's values and bokeh (#868)", () => {
    const proto = (inner: object): object => JSON.parse("{\"__proto__\":" + JSON.stringify(inner) + "}") as object;
    const refused: [object, string][] = [
      [{ values: proto({ comaWaves: 3, extra: 1 }) }, "resolveGenericLens.values has unknown field \"__proto__\"."],
      [{ bokeh: proto({ catsEye: true }) }, "resolveGenericLens.bokeh has unknown field \"__proto__\"."],
      [{ bokeh: { blades: proto({ count: 5 }) } }, "resolveGenericLens.bokeh.blades has unknown field \"__proto__\"."]
    ];
    for (const [over, text] of refused) {
      expect(() => resolveGenericLens({ lensId: "pv-50-1.8", activeImagingArea: FULL_FRAME, ...over }), text).toThrow(new InvalidConfigurationError(text));
    }
  });

  // #882: the parser read a schema field through the prototype, so a record whose fields are inherited or not enumerable was accepted
  // here and refused by the capture, whose copy of lens.catalogue.record takes the own enumerable fields only. Both now read only those;
  // the texts are the capture's (test/lens-catalogue-record-capture.test.ts) after the path.
  it("read only a record's own enumerable fields, as a capture does (#882)", () => {
    const base = resolveGenericLensRecord("pv-24-1.8"), hidden = { ...base };
    Object.defineProperty(hidden, "lensId", { enumerable: false, value: base.lensId });
    const refused: [object, string][] = [
      [Object.create(base) as object, "lensId is required."],
      [{ ...base, values: Object.create(base.values) as object }, "values.sphericalWaves is required."],
      [{ ...base, bokeh: Object.create(base.bokeh) as object }, "bokeh.blades is required."],
      [{ ...base, bokeh: { ...base.bokeh, blades: Object.create(base.bokeh.blades) as object } }, "bokeh.blades.count is required."],
      [hidden, "lensId is required."]
    ];
    const parsers: [string, (record: GenericLensRecord) => unknown][] = [
      ["parseGenericLensRecord", (record): unknown => parseGenericLensRecord(record)],
      ["resolveGenericLens", (record): unknown => resolveGenericLens({ record, activeImagingArea: FULL_FRAME })],
      ["resolveGenericLensFromRecord", (record): unknown => resolveGenericLensFromRecord({ record, activeImagingArea: FULL_FRAME })],
      ["simulateGenericLensFocusError", (record): unknown => simulateGenericLensFocusError({ record, activeImagingArea: FULL_FRAME, fNumber: 4, focusDistanceM: 3, seed: 1 })]
    ];
    for (const [name, parse] of parsers) {
      for (const [record, text] of refused) expect(() => parse(record as GenericLensRecord), name + ": " + text).toThrow(new InvalidConfigurationError("record." + text));
    }
    // Own fields are read wherever they come from: a class instance whose fields are its own, and an own enumerable getter (read once, #842).
    class OwnFields { constructor(record: GenericLensRecord) { Object.assign(this, record); } }
    let reads = 0;
    const getter = { ...base };
    Object.defineProperty(getter, "lensId", { enumerable: true, get: () => (++reads, base.lensId) });
    for (const record of [new OwnFields(base) as GenericLensRecord, getter]) {
      expect(parseGenericLensRecord(record)).toStrictEqual(base);
      for (const [name, parse] of parsers.slice(1)) expect(parse(record), name).toStrictEqual(parse(base));
    }
    expect(reads).toBe(4);
  });

  it("scale the spherical and coma coefficients by a⁴ and a³ as products, the same bits on every Node line (#861)", () => {
    const bits = (x: number): string => { const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, x); return view.getBigUint64(0).toString(16).padStart(16, "0"); };
    const aberrations = (lensId: string, fNumber: number, focusDistanceM?: number): string[] => {
      const a = resolveGenericLens({ lensId, activeImagingArea: FULL_FRAME, fNumber, ...(focusDistanceM === undefined ? {} : { focusDistanceM }) }).character.aberrations;
      return [bits(a.sphericalWaves), bits(a.comaWaves)];
    };
    // a = 0.45. Before (a ** 4): spherical 3f8d64adff822bc0 on Node 22, 3f8d64adff822bbe on Node 24; coma the same on both.
    expect(aberrations("pv-50-1.8", 4)).toEqual(["3f8d64adff822bc0", "3fb05460aa64c2f9"]);
    // The figure locks' lens (a = 1.2 / 1.4, focused at 2 m). Before: spherical 3fc707c88e728326 on both lines; coma unchanged.
    expect(aberrations("pv-50-1.2-pro", 1.4, 2)).toEqual(["3fc707c88e728327", "3fccef85d3caf38b"]);
  });

  it("keep a cat's eye open over the frame at every f-number up to its 1.35-stop limit, and the caller's evidence frozen", () => {
    // The frame corner's open-area ratio of the pupil, stopped down to the narrowest f-number (the smallest centered stop).
    const cornerOpen = (record: GenericLensRecord): number => {
      const lens = resolveGenericLensRecordFor(record, FULL_FRAME, record.narrowestFNumber, undefined), f = lens.focalLengthMm;
      return openPupilAreaRatio(resolveDefocusBokehOptions(lens.character.bokeh, "bokeh"), record.narrowestFNumber, f, { x: 18 / f, y: 12 / f });
    };
    const base = resolveGenericLensRecord("pv-24-1.4-pro"), at = (stops: number, widest = base.widestFNumber, narrowest = base.narrowestFNumber): GenericLensRecord =>
      ({ ...base, widestFNumber: widest, narrowestFNumber: narrowest, values: { ...base.values, naturalVignettingStops: 0, opticalVignettingStops: stops } });
    // The catalogue's largest cat's-eye vignetting is 1.27 stops (PV 20 2).
    expect(Math.max(...GENERIC_LENS_IDS.map(resolveGenericLensRecord).filter((r) => r.bokeh.catsEye).map((r) => r.values.opticalVignettingStops))).toBeCloseTo(1.265, 9);
    for (const [widest, narrowest] of [[base.widestFNumber, base.narrowestFNumber], [0.7, 32]] as const) {
      expect(parseGenericLensRecord(at(1.35, widest, narrowest))).toBeDefined();
      expect(cornerOpen(at(1.35, widest, narrowest))).toBeGreaterThan(0);
    }
    // Above the limit the clipping circle closes the stopped-down pupil at the corner; the parser refuses it by field name first.
    expect(cornerOpen(at(1.6))).toBe(0);
    expect(() => parseGenericLensRecord(at(1.6), "lens.catalogue.record")).toThrow(new InvalidConfigurationError("lens.catalogue.record.bokeh.catsEye needs values.opticalVignettingStops of at most 1.35."));
    const own = resolveGenericLensFromRecord({ record: base, activeImagingArea: FULL_FRAME });
    expect(Object.isFrozen(own.evidence)).toBe(true);
    expect(own.evidence).not.toBe(resolveGenericLensFromRecord({ record: base, activeImagingArea: FULL_FRAME }).evidence);
  });

  it("render the range's extremes: a PSF builds with every aberration and color term at its maximum, at minimum focus", () => {
    const base = recordAtRangeLimits();
    // The largest transforms are at f/0.7 (1 and 2 µm); one full-frame case at f/1.4.
    for (const [pitch, area, widest] of [[1, PHONE, 0.7], [2, FULL_FRAME, 0.7], [6, FULL_FRAME, 1.4]] as const) {
      const record = { ...base, widestFNumber: widest, bokeh: { ...base.bokeh, blades: { ...base.bokeh.blades, circularAtOrBelowFNumber: widest } } };
      const focusDistanceM = resolveGenericLensFromRecord({ record, activeImagingArea: area }).minimumFocusDistanceM;
      const lens = resolveGenericLensFromRecord({ record, activeImagingArea: area, focusDistanceM }), frameHalfMm = { x: area.widthMm / 2, y: area.heightMm / 2 };
      const psf = createGenericLensPsfProfile({ lens, focusDistanceM, sitePitchMicrometers: pitch, fieldHalfExtentMm: { x: frameHalfMm.x + 0.1, y: frameHalfMm.y + 0.1 }, frameHalfMm, evidence: EVIDENCE });
      expect(psf.transformSize.maximum).toBeLessThanOrEqual(2048);
      expect(psf.profile.nodes.every((n) => n.kernel.normalizedIntensity.every((v) => Number.isFinite(v) && v >= 0))).toBe(true);
      // The vignetting stays positive and the distortion monotonic to the profiles' reach.
      const { vignetting, distortion } = lens.character, reach = distortion.profile.maximumNormalizedRadius, c = vignetting.profile.coefficients;
      const e = (r: number): number => 1 + c.r2 * r * r + c.r4 * r ** 4;
      expect(e(vignetting.profile.maximumNormalizedRadius)).toBeGreaterThan(0);
      expect(1 + 3 * distortion.corner * reach * reach).toBeGreaterThan(0);
    }
  }, testTimeout(240_000));

  it("resolve without bundling the catalogue's data", async () => {
    const dir = mkdtempSync(join(tmpdir(), "photivra-lens-record-"));
    try {
      const entry = join(dir, "entry.mjs");
      writeFileSync(entry, `import { resolveGenericLensFromRecord } from ${JSON.stringify(resolve("src/equipment/generic-lens-from-record.ts"))};\nglobalThis.keep = resolveGenericLensFromRecord;\n`);
      const build = await rolldown({ input: entry, logLevel: "silent", resolve: { extensionAlias: { ".js": [".ts", ".js"] } } });
      const { output } = await build.generate({ format: "esm", minify: true });
      await build.close();
      const modules = output.flatMap((c) => (c.type === "chunk" ? Object.keys(c.modules) : [])).map((id) => id.replace(/\\/gu, "/").replace(/^.*\/src\//u, ""));
      expect(modules).toContain("equipment/generic-lens-record.ts");
      expect(modules).toContain("equipment/generic-lens-record-check.ts");
      expect(modules.filter((id) => /generic-lens-catalogue/u.test(id))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, testTimeout(120_000));
});

describe("the by-id path apart from the lens record check (#968)", () => {
  // An application that resolves catalogue lenses by id on its page and checks its own lenses in a chunk loaded later (Photivra/apps'
  // camera): bundled with code splitting from the package root, the page's chunks must hold no copy of the check.
  it("leaves the check out of a page's chunks when only a lazy chunk parses a record", async () => {
    const dir = mkdtempSync(join(tmpdir(), "photivra-lens-by-id-"));
    try {
      const root = JSON.stringify(resolve("src/index.ts"));
      const page = join(dir, "page.mjs"), own = join(dir, "own.mjs");
      writeFileSync(page, `import { GENERIC_LENS_CATALOGUE, GENERIC_LENS_RECORD_RANGES, resolveGenericLensById } from ${root};\nglobalThis.keep = [GENERIC_LENS_CATALOGUE, GENERIC_LENS_RECORD_RANGES, resolveGenericLensById];\nglobalThis.later = () => import("./own.mjs");\n`);
      writeFileSync(own, `import { parseGenericLensRecord, resolveGenericLensFromRecord } from ${root};\nglobalThis.own = [parseGenericLensRecord, resolveGenericLensFromRecord];\n`);
      const build = await rolldown({ input: page, logLevel: "silent", resolve: { extensionAlias: { ".js": [".ts", ".js"] } } });
      const { output } = await build.generate({ format: "esm", minify: true });
      await build.close();
      const chunks = output.flatMap((c) => (c.type === "chunk" ? [c] : []));
      const byName = new Map(chunks.map((c) => [c.fileName, c]));
      const loaded = new Set<string>();
      const visit = (file: string): void => {
        if (loaded.has(file)) return;
        loaded.add(file);
        for (const next of byName.get(file)?.imports ?? []) visit(next);
      };
      visit(chunks.find((c) => c.isEntry)!.fileName);
      const CHECK = "naturalVignettingStops + opticalVignettingStops must not exceed 2.5";
      expect(chunks.some((c) => c.code.includes(CHECK))).toBe(true);
      for (const file of loaded) expect(byName.get(file)!.code.includes(CHECK), file).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, testTimeout(120_000));
});

/** A copy of a record without one field. */
function without<T extends object>(value: T, key: keyof T): T {
  const copy = { ...value };
  delete copy[key];
  return copy;
}

/** A rectilinear record with every aberration and color term, the close-focus factor, the (barrel) distortion and the vignetting at the range's limits. */
function recordAtRangeLimits(): GenericLensRecord {
  const base = resolveGenericLensRecord("pv-24-1.4-pro"), r = GENERIC_LENS_RECORD_RANGES;
  return { ...base, values: { ...base.values, sphericalWaves: r["values.sphericalWaves"][1], comaWaves: r["values.comaWaves"][1], astigmatismWaves: r["values.astigmatismWaves"][1],
    fieldCurvatureWaves: r["values.fieldCurvatureWaves"][1], axialColorWaves: r["values.axialColorWaves"][1], lateralColorFraction: r["values.lateralColorFraction"][1],
    distortionMagnitude: r["values.distortionMagnitude"][0], naturalVignettingStops: 1.5, opticalVignettingStops: 1, closeFocusFactor: r["values.closeFocusFactor"][1] } };
}
