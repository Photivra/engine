// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { calculateThinLensChartFraming, calculateThinLensSubjectDistanceForFraming, InvalidConfigurationError, resolveGenericPrimeLens, simulateCapture,
  type SimulateCaptureOptions } from "../src/index.js";
import { formatDistance } from "../src/core/distance-text.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

/*
 * #820: one form for distances in texts a person may read (whole millimeters under 1 m, tenths under 10 mm; meters with three
 * significant figures from 1 m; whole meters from 100 m; never centimeters), and the distance as data (`details`) on each error
 * whose message states one. The messages that use the helper: the generic prime's and the catalogue lens's close-focus refusals
 * and the lens.focusScatter assumption; the chart framing's focal-length refusal.
 */
const thrown = async (options: SimulateCaptureOptions): Promise<InvalidConfigurationError> => {
  try { await simulateCapture(options); } catch (error) { if (error instanceof InvalidConfigurationError) return error; throw error; }
  throw new Error("expected a refusal");
};

describe("formatDistance (#820)", () => {
  it("writes each side of every boundary in the rule's form", () => {
    expect([0.00995, 0.01, 0.0099949, 0.009949, 0.9994, 0.9996, 1, 9.9949, 10, 99.949, 99.95, 100, 1e6].map(formatDistance)).toEqual(
      ["10 mm", "10 mm", "10 mm", "9.9 mm", "999 mm", "1.00 m", "1.00 m", "9.99 m", "10.0 m", "99.9 m", "100 m", "100 m", "1000000 m"]);
    expect(formatDistance(0.0004)).toBe("0.4 mm");
    // One step below 0.9995 m: the millimeters round to 1000 while three significant figures of the meters would read "0.999".
    expect(formatDistance(0.9994999999999999)).toBe("1.00 m");
    expect(formatDistance(0)).toBe("0.0 mm");
    expect(formatDistance(0.385)).toBe("385 mm");
    expect(formatDistance(2.5)).toBe("2.50 m");
    expect(formatDistance(12.345)).toBe("12.3 m");
    for (const m of [1e-4, 0.005, 0.05, 0.5, 5, 50, 500]) expect(formatDistance(m)).not.toMatch(/cm|e[+-]/);
  });
});

describe("texts and details that state a distance (#820)", () => {
  const ff = { scene: { preset: "uniform" as const }, output: { width: 1000, height: 8, region: { x: 0, y: 0, width: 2, height: 2 } }, sensor: { pixelPitchMicrometers: 36 } };

  it("the generic prime's close-focus refusal: millimeters under 1 m, meters from 1 m, and the option, value and limit as data", async () => {
    // This frame (36 × 0.288 mm) resolves the 200 mm prime to about 1.28 m of close focus and the 50 mm to about 0.32 m.
    const far = await thrown({ ...ff, lens: { prime: 200 }, subjectDistanceM: 1 });
    expect(far.details).toMatchObject({ option: "subjectDistanceM", valueM: 1 });
    expect(far.details!.limitM).toBeGreaterThan(1);
    expect(far.message).toContain("focuses no closer than " + formatDistance(far.details!.limitM!) + " (max(100 mm, f·(1 + 1/0.15)))");
    expect(far.message).toMatch(/no closer than \d\.\d\d m /);
    const near = await thrown({ ...ff, lens: { prime: 50, focusDistanceM: 0.2 }, subjectDistanceM: 2 });
    expect(near.details).toMatchObject({ option: "lens.focusDistanceM", valueM: 0.2 });
    expect(near.details!.limitM).toBeLessThan(1);
    expect(near.message).toContain("focuses no closer than " + formatDistance(near.details!.limitM!) + " (");
    expect(near.message).toMatch(/no closer than \d{3} mm /);
  }, scaledTimeout(60_000));

  it("the catalogue lens's close-focus refusal", async () => {
    const near = await thrown({ ...ff, subjectDistanceM: 0.3, lens: { catalogue: "pv-50-1.8", fNumber: 2 } });
    expect(near.details).toMatchObject({ option: "subjectDistanceM", valueM: 0.3 });
    expect(near.message).toBe("The PV 50 1.8 focuses no closer than " + formatDistance(near.details!.limitM!) +
      " (max(100 mm, f·(1 + 1/0.15))); subjectDistanceM and lens.focusDistanceM must be at least that.");
    expect(near.message).toMatch(/no closer than \d{3} mm /);
    const far = await thrown({ ...ff, subjectDistanceM: 1, lens: { catalogue: "pv-200-5.6", fNumber: 8 } });
    expect(far.details).toMatchObject({ option: "subjectDistanceM", valueM: 1 });
    expect(far.message).toMatch(/no closer than \d\.\d\d m /);
  }, scaledTimeout(60_000));

  it("the lens.focusScatter assumption", async () => {
    for (const [focusDistanceM, pattern] of [[0.5, /The focus distance 500 mm becomes \d{3} mm/], [3, /The focus distance 3\.00 m becomes \d\.\d\d m/]] as const) {
      const r = await simulateCapture({ ...ff, lens: { catalogue: "pv-50-1.8", fNumber: 2, focusDistanceM, focusScatter: { seed: 3 } } });
      const a = r.assumptions.find((x) => x.id === "lens.focusScatter")!;
      expect(a.explanation).toMatch(pattern);
      expect(a.explanation).toContain(" becomes " + formatDistance((a.value as { focusDistanceM: number }).focusDistanceM));
    }
  }, scaledTimeout(60_000));

  it("the lens.prime and lens.catalogue assumptions state the close-focus floor as 100 mm", async () => {
    for (const [lens, id] of [[{ prime: 50 }, "lens.prime"], [{ catalogue: "pv-50-1.8", fNumber: 2 }, "lens.catalogue"]] as const) {
      const r = await simulateCapture({ ...ff, lens });
      const text = r.assumptions.find((x) => x.id === id)!.explanation;
      expect(text, id).toContain("minimum focus max(100 mm, f·(1 + 1/0.15))");
      expect(text, id).not.toMatch(/0\.10 m/);
    }
  }, scaledTimeout(60_000));

  it("no details on an error that states no distance", async () => {
    expect((await thrown({ ...ff, lens: { prime: 55 } })).details).toBeUndefined();
  }, scaledTimeout(60_000));
  it("the chart framing names the nearer distance below the focal length, in mm, with details; its rule and the prime's limitation say 100 mm", () => {
    const base = { sensor: { widthMm: 36, heightMm: 24 }, focalLengthMm: 50, chart: { widthM: 0.42, heightM: 0.28 }, subjectDistanceM: 2 };
    const refusal = (patch: object): InvalidConfigurationError => {
      try { calculateThinLensChartFraming({ ...base, ...patch }); } catch (error) { if (error instanceof InvalidConfigurationError) return error; throw error; }
      throw new Error("expected a refusal");
    };
    const focus = refusal({ focusDistanceM: 0.04 });
    expect(focus.message).toBe("focusDistanceM must be more than the focal length (50 mm).");
    expect(focus.details).toEqual({ option: "focusDistanceM", valueM: 0.04, limitM: 0.05 });
    // Equal distances (the default focus) and both too near name the subject distance.
    expect(refusal({ subjectDistanceM: 0.03 }).details).toEqual({ option: "subjectDistanceM", valueM: 0.03, limitM: 0.05 });
    expect(refusal({ subjectDistanceM: 0.03, focusDistanceM: 0.04 }).details!.option).toBe("subjectDistanceM");
    expect(refusal({ focalLengthMm: 4.3, subjectDistanceM: 0.004 }).message).toContain("(4.3 mm)");
    for (const r of [calculateThinLensChartFraming(base), calculateThinLensSubjectDistanceForFraming({ sensor: base.sensor, focalLengthMm: 50, chart: base.chart })])
      expect(r.assumptions.find((a) => a.id === "minimumFocus")!.value).toMatchObject({ rule: "max(100 mm, f·(1 + 1/0.15))" });
    expect(resolveGenericPrimeLens({ equivalentFocalLengthMm: 50, activeImagingArea: { widthMm: 36, heightMm: 24 } }).limitations[1]).toContain("max(100 mm,");
  });
});
