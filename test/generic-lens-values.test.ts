// SPDX-License-Identifier: Apache-2.0
/**
 * #810: a request's values for a catalogue lens, merged over its own record (`resolveGenericLensRecord(id)`) and checked with it once.
 * Each value changes the resolved lens; the lens's own values passed back resolve as the id alone; refusals name the option. The
 * capture, display-view, GPU and layered paths take the values through the facade wiring (group W, 2.30.0), which adds their pixel tests
 * (test/lens-catalogue-values.test.ts).
 */
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError } from "../src/index.js";
import { GENERIC_LENS_RECORD_RANGES, resolveGenericLens, resolveGenericLensRecord, type GenericLensCharacterValues, type ResolvedGenericLens } from "../src/equipment/generic-lens-catalogue.js";
import { catalogueRecord } from "../src/equipment/generic-lens-catalogue-record.js";
import { checkedGenericLens, mergeGenericLensValues } from "../src/equipment/generic-lens-record-check.js";
import { resolveGenericLensRecordFor } from "../src/equipment/generic-lens-record.js";

const FULL_FRAME = { widthMm: 36, heightMm: 24 };
const LENS = "pv-50-1.8";
/** The resolution at f/2.8 and a close focus, where every term (the close-focus factor and the breathing included) shows. */
const at = { activeImagingArea: FULL_FRAME, fNumber: 2.8, focusDistanceM: 0.6 };
const own = resolveGenericLensRecord(LENS);
/** One changed value per character term, each inside its range and different from the lens's own. */
const CHANGED: { [K in keyof GenericLensCharacterValues]: number } = { sphericalWaves: 0.9, comaWaves: 0.4, astigmatismWaves: 0.3, fieldCurvatureWaves: 0.2, axialColorWaves: 0.9,
  lateralColorFraction: 0.0008, distortionMagnitude: 0.02, naturalVignettingStops: 0.2, opticalVignettingStops: 0.5, veilingGlareFraction: 0.1, ghostFraction: 0.05,
  breathingFraction: 0.1, focusScatterDepthOfFocusFraction: 1, closeFocusFactor: 0.9 };
/** The resolved figure each value sets. */
const FIGURE: { [K in keyof GenericLensCharacterValues]: (lens: ResolvedGenericLens) => unknown } = {
  sphericalWaves: (l) => l.character.aberrations.sphericalWaves, comaWaves: (l) => l.character.aberrations.comaWaves, astigmatismWaves: (l) => l.character.aberrations.astigmatismWaves,
  fieldCurvatureWaves: (l) => l.character.aberrations.fieldCurvatureWaves, axialColorWaves: (l) => l.character.aberrations.axialColorWaves,
  lateralColorFraction: (l) => l.character.lateralColor.fraction, distortionMagnitude: (l) => l.character.distortion.corner, naturalVignettingStops: (l) => l.character.vignetting.cornerStops,
  opticalVignettingStops: (l) => l.character.vignetting.cornerStops, veilingGlareFraction: (l) => l.character.strayLight.veilingGlareFraction,
  ghostFraction: (l) => l.character.strayLight.ghostFraction, breathingFraction: (l) => l.character.breathing.fieldOfViewChange,
  focusScatterDepthOfFocusFraction: (l) => l.character.focusScatterDepthOfFocusFraction, closeFocusFactor: (l) => l.character.closeFocusGain };
/** Everything but the first limitation, which says whose values the lens has. */
const rendered = (lens: ResolvedGenericLens): ResolvedGenericLens => ({ ...lens, limitations: lens.limitations.slice(1) });

describe("a request's values for a catalogue lens (#810)", () => {
  it("each value changes the resolved lens, and only through the lens's own models", () => {
    const fromId = resolveGenericLens({ lensId: LENS, ...at });
    for (const key of Object.keys(CHANGED) as (keyof GenericLensCharacterValues)[]) {
      expect(CHANGED[key], key).not.toBe(own.values[key]);
      const lens = resolveGenericLens({ lensId: LENS, values: { [key]: CHANGED[key] }, ...at });
      expect(FIGURE[key](lens), key).not.toEqual(FIGURE[key](fromId));
      // The same lens as a caller's record with that value: one resolution.
      expect(rendered(lens), key).toStrictEqual(rendered(resolveGenericLensRecordFor({ ...own, values: { ...own.values, [key]: CHANGED[key] } }, FULL_FRAME, at.fNumber, at.focusDistanceM)));
      expect(lens.limitations[0], key).toBe("A catalogue lens with the caller's values for values." + key + "; its other values are Photivra's choices, not measurements.");
      expect(lens.evidence, key).toBe(fromId.evidence);
    }
    const blades = resolveGenericLens({ lensId: LENS, bokeh: { blades: { count: 5, curvature: 0.9, circularAtOrBelowFNumber: 4 } }, ...at }).character.bokeh.blades!;
    expect(blades).toMatchObject({ count: 5, curvature: 0.9, circularAtOrBelowFNumber: 4 });
    expect(fromId.character.bokeh.catsEye).toBeDefined();
    expect(resolveGenericLens({ lensId: LENS, bokeh: { catsEye: false }, ...at }).character.bokeh.catsEye).toBeUndefined();
    expect(resolveGenericLens({ lensId: "pv-85-1.8", bokeh: { catsEye: true }, activeImagingArea: FULL_FRAME }).character.bokeh.catsEye).toBeDefined();
  });

  it("the lens's own values passed back resolve as the id alone, on every lens", () => {
    for (const id of ["pv-50-1.8", "pv-35-1.2-pro", "pv-8-3.5-fisheye-pro", "pv-100-2.8-macro-pro"]) {
      const r = resolveGenericLensRecord(id), settings = { activeImagingArea: FULL_FRAME, fNumber: r.widestFNumber * 2 };
      const fromId = resolveGenericLens({ lensId: id, ...settings });
      const all = resolveGenericLens({ lensId: id, values: { ...r.values }, bokeh: { blades: { ...r.bokeh.blades }, catsEye: r.bokeh.catsEye }, ...settings });
      expect(rendered(all), id).toStrictEqual(rendered(fromId));
      // An empty or all-undefined request is the lens's own: the same result, limitations included.
      expect(resolveGenericLens({ lensId: id, values: {}, bokeh: { blades: {} }, ...settings }), id).toStrictEqual(fromId);
      expect(resolveGenericLens({ lensId: id, values: { comaWaves: undefined } as never, ...settings }), id).toStrictEqual(fromId);
    }
  });

  it("merges over the record, not the catalogue entry, and lists the values given in order", () => {
    const merged = mergeGenericLensValues(own, { comaWaves: 0.4, sphericalWaves: undefined }, { catsEye: false, blades: { count: 6 } }, "lens.catalogue");
    expect(merged.given).toEqual(["values.comaWaves", "bokeh.catsEye", "bokeh.blades.count"]);
    expect(merged.record).toStrictEqual({ ...own, values: { ...own.values, comaWaves: 0.4 }, bokeh: { blades: { ...own.bokeh.blades, count: 6 }, catsEye: false } });
    expect("adjustments" in catalogueRecord(LENS) && !("adjustments" in merged.record)).toBe(true);
  });

  it("refuses values out of range, unknown fields, values with a record and ghosts on a render, by option name", () => {
    const refused = (values: unknown, bokeh: unknown, message: RegExp): void => {
      expect(() => checkedGenericLens(LENS, undefined, values, bokeh, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor)).toThrow(InvalidConfigurationError);
      expect(() => checkedGenericLens(LENS, undefined, values, bokeh, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor)).toThrow(message);
    };
    const [, comaMaximum] = GENERIC_LENS_RECORD_RANGES["values.comaWaves"];
    refused({ comaWaves: comaMaximum + 0.1 }, undefined, /^lens\.catalogue\.values\.comaWaves /u);
    refused({ distortionMagnitude: -0.2 }, undefined, /^lens\.catalogue\.values\.distortionMagnitude /u);
    refused({ coma: 0.4 }, undefined, /^lens\.catalogue\.values has unknown field "coma"\.$/u);
    refused(undefined, { blades: { count: 6.5 } }, /^lens\.catalogue\.bokeh\.blades\.count must be a whole number\.$/u);
    refused(undefined, { roundness: 1 }, /^lens\.catalogue\.bokeh has unknown field "roundness"\.$/u);
    refused(undefined, { blades: { edges: 6 } }, /^lens\.catalogue\.bokeh\.blades has unknown field "edges"\.$/u);
    refused(0.4, undefined, /^lens\.catalogue\.values must be an object\.$/u);
    refused(null, undefined, /^lens\.catalogue\.values must be an object\.$/u);
    refused(undefined, { blades: 7 }, /^lens\.catalogue\.bokeh\.blades must be an object\.$/u);
    // The record's rules hold for the merged record: the vignetting total, and the cat's eye's optical vignetting.
    refused({ naturalVignettingStops: 2, opticalVignettingStops: 1 }, undefined, /^lens\.catalogue\.values: naturalVignettingStops \+ opticalVignettingStops must not exceed 2\.5\.$/u);
    refused({ opticalVignettingStops: 1.4 }, undefined, /^lens\.catalogue\.bokeh\.catsEye needs values\.opticalVignettingStops of at most 1\.35\.$/u);
    expect(() => checkedGenericLens("pv-8-3.5-fisheye-pro", undefined, undefined, { catsEye: true }, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor))
      .toThrow(/^lens\.catalogue\.bokeh\.catsEye applies to rectilinear lenses only\.$/u);
    refused({ ghostFraction: 0.01 }, undefined, /^lens\.catalogue\.values\.ghostFraction is not rendered on any path/u);
    expect(checkedGenericLens(LENS, undefined, { ghostFraction: own.values.ghostFraction }, undefined, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor).given)
      .toEqual(["values.ghostFraction"]);
    // Resolving (not rendering) reports a ghost value.
    expect(resolveGenericLens({ lensId: LENS, values: { ghostFraction: 0.05 }, ...at }).character.strayLight.ghostFraction).toBe(0.05);
    expect(() => checkedGenericLens(undefined, own, { comaWaves: 0.4 }, undefined, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor))
      .toThrow(/^lens\.catalogue\.values and \.bokeh change a catalogue lens \(an id\); a record gives its own\.$/u);
    expect(() => checkedGenericLens(undefined, { ...own, values: { ...own.values, comaWaves: 3 } }, undefined, undefined, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor))
      .toThrow(/^lens\.catalogue\.record\.values\.comaWaves /u);
    expect(() => checkedGenericLens("pv-1-1", undefined, { comaWaves: 0.4 }, undefined, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor)).toThrow(/GENERIC_LENS_IDS/u);
    // resolveGenericLens: values go with lensId alone.
    expect(() => resolveGenericLens({ record: own, values: { comaWaves: 0.4 }, activeImagingArea: FULL_FRAME })).toThrow(/give lensId without record/u);
    expect(() => resolveGenericLens({ lensId: LENS, record: own, bokeh: { catsEye: false }, activeImagingArea: FULL_FRAME })).toThrow(/give lensId without record/u);
    expect(() => resolveGenericLens({ lensId: LENS, values: { comaWaves: -1 }, activeImagingArea: FULL_FRAME })).toThrow(/^resolveGenericLens\.values\.comaWaves /u);
  });

  it("a caller's record through the capture's path resolves as resolveGenericLens({ record })", () => {
    const record = { ...own, lensId: "my-lens", values: { ...own.values, comaWaves: 0.7 } };
    const checked = checkedGenericLens(undefined, record, undefined, undefined, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor);
    expect(checked.given).toBe("record");
    expect(checked.resolve(FULL_FRAME, 2.8, 0.6)).toStrictEqual(resolveGenericLens({ record, ...at }));
    const id = checkedGenericLens(LENS, undefined, { comaWaves: 0.4 }, undefined, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor);
    expect(id.given).toEqual(["values.comaWaves"]);
    expect(id.resolve(FULL_FRAME, 2.8, 0.6)).toStrictEqual(resolveGenericLens({ lensId: LENS, values: { comaWaves: 0.4 }, ...at }));
    expect(checkedGenericLens(LENS, undefined, {}, undefined, "lens.catalogue", true, catalogueRecord, resolveGenericLensRecordFor).given).toBeNull();
  });

  it("state the close-focus refusal's distances in mm under 1 m and m from 1 m (#820)", () => {
    const area = { widthMm: 36, heightMm: 24 }, own = resolveGenericLensRecord("pv-50-1.8");
    const at = (record: typeof own, focusDistanceM: number) => (): ResolvedGenericLens => resolveGenericLensRecordFor(record, area, undefined, focusDistanceM);
    const name = own.name.replace(/[.*+?^${}()|[\]\\/]/gu, "\\$&");
    // 50 mm at 0.15×: minimum focus 0.05 · (1 + 1/0.15) = 0.3833 m.
    expect(at(own, 0.2)).toThrow(new RegExp("^focusDistanceM 200 mm is closer than the " + name + " minimum focus distance 383 mm\\.$", "u"));
    expect(at({ ...own, equivalentFocalLengthMm: 1200 }, 5)).toThrow(new RegExp("^focusDistanceM 5\\.00 m is closer than the " + name + " minimum focus distance 9\\.20 m\\.$", "u"));
    expect(at({ ...own, equivalentFocalLengthMm: 4, maximumMagnification: 1 }, 0.0055)).toThrow(/^focusDistanceM 5\.5 mm is closer than .* minimum focus distance 100 mm\.$/u);
  });
});
