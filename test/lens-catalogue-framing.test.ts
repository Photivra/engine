// SPDX-License-Identifier: Apache-2.0
/**
 * #631: chart fit and coverage through the catalogue fisheyes (equisolid projection with the lens's distortion), and #632's focus
 * breathing in the framing helpers and the capture. The rendered chart's edges are measured on the developed image and compared with
 * the predicted image size.
 */
import { describe, expect, it } from "vitest";
import { calculateChartFraming, calculateSubjectDistanceForFraming, resolveGenericLens, resolveGenericLensRecord, simulateCapture, simulateIdealReference, InvalidConfigurationError,
  type SimulateCaptureOptions, type SimulateCaptureResult } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const fullFrame = { widthMm: 36, heightMm: 24 };
const close = (actual: number, expected: number, relative = 1e-12): void => { expect(Math.abs(actual / expected - 1)).toBeLessThan(relative); };
const FISHEYES = ["pv-8-3.5-fisheye-pro", "pv-15-2.8-fisheye-pro"] as const;

/** The chart's width in pixels along the image's centre row: the outermost crossings of the level halfway between surround and chart (green). */
function centreRowWidth(r: SimulateCaptureResult): number {
  const { width, height, samples } = r.image, row = Math.floor(height / 2), g = (x: number): number => samples[(row * width + x) * 3 + 1]!;
  let lo = Infinity, hi = -Infinity;
  for (let x = 0; x < width; x++) { lo = Math.min(lo, g(x)); hi = Math.max(hi, g(x)); }
  const mid = (lo + hi) / 2;
  let left = NaN, right = NaN;
  for (let x = 0; x + 1 < width; x++) if (g(x) < mid && g(x + 1) >= mid) { left = x + (mid - g(x)) / (g(x + 1) - g(x)); break; }
  for (let x = width - 1; x > 0; x--) if (g(x) < mid && g(x - 1) >= mid) { right = x - (mid - g(x)) / (g(x - 1) - g(x)); break; }
  return right - left;
}

describe("calculateChartFraming with a catalogue fisheye (#631)", () => {
  it("images the chart through the equisolid projection and the lens's distortion (worked example, PV 15 2.8 Fisheye Pro on full frame)", () => {
    // 1 m chart at 1 m: θ = atan(0.5) = 26.57°, v = 15·1000/985 mm, r_i = 2v·sin(θ/2), r = r_i·(1 + 0.005·(r_i/21.63)²).
    const r = calculateChartFraming({ sensor: fullFrame, catalogue: "pv-15-2.8-fisheye-pro", chart: { widthM: 1, heightM: 1 }, subjectDistanceM: 1 });
    const v = 15 * 1000 / 985, ideal = 2 * v * Math.sin(Math.atan(0.5) / 2), halfDiagonal = Math.hypot(18, 12), k1 = 0.01 * 0.5;
    close(r.chartImageMm.width, 2 * ideal * (1 + k1 * (ideal / halfDiagonal) ** 2));
    close(r.coverage.frameWidthFraction, r.chartImageMm.width / 36);
    close(r.coverage.frameHeightFraction, r.chartImageMm.width / 24);
    // The thin lens would put the edge at v·tan θ = 7.6 mm from the centre, against the fisheye's 7.4 mm.
    expect(r.chartImageMm.width).toBeLessThan(2 * v * 0.5);
    expect(r.lens!.projection).toBe("fisheye-equisolid-angle");
    expect(r.lens!.breathingScale).toBe(1);
    expect(r.prime).toBeNull();
    expect(r.minimumFocusDistanceM).toBe(resolveGenericLens({ lensId: "pv-15-2.8-fisheye-pro", activeImagingArea: fullFrame }).minimumFocusDistanceM);
    // The frame's width edge (18 mm) looks out at θ = 2·asin(r_i/2v) from the axis, r_i its undistorted radius (72.2° at this focus).
    let edge = 18;
    for (let i = 0; i < 50; i++) edge = 18 / (1 + k1 * (edge / halfDiagonal) ** 2);
    const theta = 2 * Math.asin(edge / (2 * v));
    close(r.lens!.fieldOfViewDegrees.width!, 2 * theta * 180 / Math.PI, 1e-12);
    close(r.lens!.framedWidthM!, 2 * Math.tan(theta), 1e-12);
    expect(r.assumptions.map((a) => a.id)).toContain("model.catalogue-lens-framing");
  });

  it("reports no framed plane where the frame edge lies outside the circular fisheye's image circle", () => {
    const r = calculateChartFraming({ sensor: fullFrame, catalogue: "pv-8-3.5-fisheye-pro", chart: { widthM: 1 }, subjectDistanceM: 1 });
    // The 8 mm's image circle has radius 2·8·sin 45° ≈ 11.3 mm: the 18 mm and 12 mm edges are outside it.
    expect(r.lens!.framedWidthM).toBeNull();
    expect(r.lens!.framedHeightM).toBeNull();
    expect(r.lens!.fieldOfViewDegrees).toEqual({ width: null, height: null });
    expect(r.coverage.frameWidthFraction).toBeLessThan(11.4 / 18);
  });

  it("keeps the thin-lens framing for a rectilinear catalogue lens", () => {
    const lens = resolveGenericLens({ lensId: "pv-50-1.8", activeImagingArea: fullFrame });
    const a = calculateChartFraming({ sensor: fullFrame, catalogue: "pv-50-1.8", chart: { widthM: 0.42, heightM: 0.28 }, subjectDistanceM: 2 });
    const b = calculateChartFraming({ sensor: fullFrame, focalLengthMm: lens.focalLengthMm, chart: { widthM: 0.42, heightM: 0.28 }, subjectDistanceM: 2 });
    close(a.coverage.frameWidthFraction, b.coverage.frameWidthFraction, 1e-14);
    close(a.framedWidthM, b.framedWidthM, 1e-14);
    close(a.lens!.framedWidthM!, b.framedWidthM, 1e-14);
  });

  it("fits every fit mode so that the fitted side's coverage is 1, for both fisheyes and on a crop sensor", () => {
    for (const sensor of [fullFrame, { widthMm: 23.5, heightMm: 15.6 }]) for (const id of FISHEYES) for (const fit of ["contain", "width", "height", "cover"] as const) {
      const chart = { widthM: 0.6, heightM: 0.4 };
      const target = calculateSubjectDistanceForFraming({ sensor, catalogue: id, chart, fit });
      const r = calculateChartFraming({ sensor, catalogue: id, chart, subjectDistanceM: target.subjectDistanceM });
      const { frameWidthFraction: w, frameHeightFraction: h } = r.coverage;
      close(fit === "width" ? w : fit === "height" ? h : fit === "contain" ? Math.max(w, h) : Math.min(w, h), 1, 1e-9);
      close(w, target.coverage.frameWidthFraction, 1e-12);
      expect(target.lens!.lensId).toBe(id);
      expect(target.belowMinimumFocus).toBe(target.subjectDistanceM < target.minimumFocusDistanceM);
    }
  });

  it("refuses a focal length together with a catalogue lens, and unknown catalogue fields", () => {
    expect(() => calculateChartFraming({ sensor: fullFrame, focalLengthMm: 15, catalogue: "pv-15-2.8-fisheye-pro", chart: { widthM: 1 }, subjectDistanceM: 1 }))
      .toThrow(InvalidConfigurationError);
    // #884: `fast` is a field of a capture's lens.catalogue, so the framing functions take it; an unknown field is still refused.
    expect(() => calculateSubjectDistanceForFraming({ sensor: fullFrame, catalogue: { kind: "pv-15-2.8-fisheye-pro", fNumber: 8 } as never, chart: { widthM: 1 } }))
      .toThrow(/Unknown catalogue field/);
    expect(() => calculateSubjectDistanceForFraming({ sensor: fullFrame, catalogue: "pv-15", chart: { widthM: 1 } })).toThrow(/catalogue id/);
  });
});

const fisheyeCapture = (id: string, chartWidthM: number, extra: Partial<SimulateCaptureOptions> = {}, values?: object): SimulateCaptureOptions => ({
  scene: { preset: "uniform", reflectance: 0.8 }, chartSize: { widthM: chartWidthM, heightM: chartWidthM, surroundReflectance: 0.05 }, subjectDistanceM: 1,
  output: { width: 96, height: 64, format: "srgb-16" }, sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 50 },
  lens: { catalogue: { kind: id, fast: true, ...(values ? { values } : {}) }, fNumber: 8 }, exposure: { mode: "manual", shutterSeconds: 1 / 30, iso: 100 }, ...extra });

describe("simulateCapture's chart coverage through a catalogue fisheye (#631)", () => {
  it("reports calculateChartFraming's coverage, and the rendered chart has that width", async () => {
    // #884: the third case gives the capture and the helper the same lens.catalogue with the request's distortion (k1 0.05, the lens's own 0.005).
    for (const [id, chartWidthM, values] of [["pv-15-2.8-fisheye-pro", 1.6, undefined], ["pv-8-3.5-fisheye-pro", 2, undefined],
      ["pv-15-2.8-fisheye-pro", 1.6, { distortionMagnitude: 0.05 }]] as const) {
      const r = await simulateCapture(fisheyeCapture(id, chartWidthM, {}, values));
      const helper = calculateChartFraming({ sensor: fullFrame, catalogue: values ? { kind: id, values } : id, chart: { widthM: chartWidthM, heightM: chartWidthM }, subjectDistanceM: 1 });
      const chart = r.scene.chart!;
      close(chart.frameWidthFraction, helper.coverage.frameWidthFraction, 1e-12);
      close(chart.frameHeightFraction, helper.coverage.frameHeightFraction, 1e-12);
      close(chart.imageWidthPixels, helper.chartImageMm.width / 0.375, 1e-12);
      // The rendered width along the centre row, within a pixel (the PSF and the demosaic blur both edges alike).
      expect(Math.abs(centreRowWidth(r) - chart.imageWidthPixels)).toBeLessThan(1);
      // The thin-lens framing (2.25.0 before #631) put the edges several pixels farther out.
      const thin = chartWidthM * 1e6 * chart.magnification / 375;
      expect(thin - chart.imageWidthPixels).toBeGreaterThan(4);
    }
  }, scaledTimeout(240_000));
});

describe("focus breathing (#632, lens.catalogue.breathing)", () => {
  const macro = (breathing: boolean, values?: object): SimulateCaptureOptions => ({ scene: { preset: "uniform", reflectance: 0.8 },
    chartSize: { widthM: 0.05, heightM: 0.05, surroundReflectance: 0.05 }, subjectDistanceM: 0.3, output: { width: 384, height: 256, format: "srgb-16" },
    sensor: { pixelPitchMicrometers: 36000 / 384, spectralStepNanometers: 50 }, lens: { catalogue: { kind: "pv-100-2.8-macro-pro", fast: true, breathing, ...(values ? { values } : {}) }, fNumber: 8 },
    exposure: { mode: "manual", shutterSeconds: 1 / 250, iso: 100 } });

  it("narrows the field by the lens's breathing at the focus distance: the chart is 1/(1 + Δ) times larger, as the helpers report", async () => {
    const lens = resolveGenericLens({ lensId: "pv-100-2.8-macro-pro", activeImagingArea: fullFrame, focusDistanceM: 0.3 });
    const delta = lens.character.breathing.fieldOfViewChange;
    expect(delta).toBeLessThan(-0.015);
    const off = await simulateCapture(macro(false)), on = await simulateCapture(macro(true));
    const report = on.assumptions.find((a) => a.id === "lens.catalogue.breathing")!.value as { breathingScale: number; fieldOfViewChange: number };
    close(report.breathingScale, 1 + delta, 1e-14);
    close(on.scene.framedWidthM, off.scene.framedWidthM * (1 + delta), 1e-14);
    close(on.scene.chart!.frameWidthFraction, off.scene.chart!.frameWidthFraction / (1 + delta), 1e-14);
    const helper = calculateChartFraming({ sensor: fullFrame, catalogue: { kind: "pv-100-2.8-macro-pro", breathing: true }, chart: { widthM: 0.05, heightM: 0.05 }, subjectDistanceM: 0.3 });
    close(helper.coverage.frameWidthFraction, on.scene.chart!.frameWidthFraction, 1e-12);
    close(helper.lens!.breathingScale, 1 + delta, 1e-14);
    // Rendered: the chart's width grows by 1/(1 + Δ), within a quarter of a pixel.
    // Rendered: at f/8 the PSF is far inside a site, so the chart's image is its site centres inside the chart: on the centre row, the
    // sites whose plane point d·(1 + Δ)·s/v lies within the chart (s the site's sensor position). Counted within an edge site on each side.
    const v = 100 * 300 / 200, pitchMm = 36 / 384;
    const predicted = (k: number): number => { let n = 0; for (let x = 0; x < 384; x++) if (Math.abs(300 * k * (x + 0.5 - 192) * pitchMm / v) <= 25) n++; return n; };
    expect(Math.abs(centreRowWidth(off) - predicted(1))).toBeLessThan(2);
    expect(Math.abs(centreRowWidth(on) - predicted(1 + delta))).toBeLessThan(2);
    expect(predicted(1 + delta) - predicted(1)).toBeGreaterThan(5);
    expect(off.assumptions.some((a) => a.id === "lens.catalogue.breathing")).toBe(false);
    // #884: the request's breathingFraction in lens.catalogue, as the helper takes it: the same coverage and breathing scale, and the rendered width.
    const values = { breathingFraction: -0.2 }, valued = await simulateCapture(macro(true, values));
    const valuedScale = (valued.assumptions.find((a) => a.id === "lens.catalogue.breathing")!.value as { breathingScale: number }).breathingScale;
    expect(Math.abs(valuedScale - (1 + delta))).toBeGreaterThan(1e-3);
    const valuedHelper = calculateChartFraming({ sensor: fullFrame, catalogue: { kind: "pv-100-2.8-macro-pro", breathing: true, values }, chart: { widthM: 0.05, heightM: 0.05 },
      subjectDistanceM: 0.3 });
    close(valuedHelper.coverage.frameWidthFraction, valued.scene.chart!.frameWidthFraction, 1e-12);
    close(valuedHelper.lens!.breathingScale, valuedScale, 1e-14);
    expect(Math.abs(centreRowWidth(valued) - predicted(valuedScale))).toBeLessThan(2);
  }, scaledTimeout(240_000));

  it("finds the fit distance with breathing included", () => {
    const chart = { widthM: 0.05, heightM: 0.05 };
    const fit = calculateSubjectDistanceForFraming({ sensor: fullFrame, catalogue: { kind: "pv-100-2.8-macro-pro", breathing: true }, chart });
    const plain = calculateSubjectDistanceForFraming({ sensor: fullFrame, catalogue: "pv-100-2.8-macro-pro", chart });
    close(Math.max(fit.coverage.frameWidthFraction, fit.coverage.frameHeightFraction), 1, 1e-9);
    // A narrower field at close focus: the chart fills the frame from farther away.
    expect(fit.subjectDistanceM).toBeGreaterThan(plain.subjectDistanceM);
    expect(fit.lens!.breathingScale).toBeLessThan(1);
  });

  it("is refused with motion.subject", async () => {
    await expect(simulateCapture({ ...macro(true), motion: { subject: { velocityMPerSec: { x: 0.01, y: 0 } } } })).rejects.toThrow(/breathing cannot be combined with motion.subject/);
    await expect(simulateCapture({ ...macro(true), lens: { catalogue: { kind: "pv-100-2.8-macro-pro", breathing: 1 as never } } })).rejects.toThrow(/must be a boolean/);
  });
});

describe("the framing functions take a capture's whole lens.catalogue as catalogue (#884)", () => {
  const macroChart = { widthM: 0.05, heightM: 0.05 }, MACRO = "pv-100-2.8-macro-pro", FISHEYE = "pv-15-2.8-fisheye-pro";
  /** The id's record with `values` laid over its own. */
  const withValues = (id: string, values: object): object => { const record = resolveGenericLensRecord(id); return { ...record, values: { ...record.values, ...values } }; };
  /** A result without its assumptions (the assumption of the request's values is the only part that differs from a record's). */
  const numbers = <T extends { assumptions: unknown }>(r: T): Omit<T, "assumptions"> => { const { assumptions, ...rest } = r; void assumptions; return rest; };

  it("frames with the request's values as with a record that holds them", () => {
    for (const [id, values, extra] of [[MACRO, { breathingFraction: -0.2 }, { breathing: true }], [FISHEYE, { distortionMagnitude: 0.05 }, {}]] as const) {
      const sensor = fullFrame, chart = id === MACRO ? macroChart : { widthM: 1, heightM: 1 }, subjectDistanceM = id === MACRO ? 0.3 : 1;
      const byValues = { kind: id, ...extra, values }, byRecord = { record: withValues(id, values) as never, ...extra }, alone = { kind: id, ...extra };
      const at = calculateChartFraming({ sensor, chart, subjectDistanceM, catalogue: byValues });
      expect(numbers(at)).toStrictEqual(numbers(calculateChartFraming({ sensor, chart, subjectDistanceM, catalogue: byRecord })));
      expect(numbers(calculateSubjectDistanceForFraming({ sensor, chart, catalogue: byValues })))
        .toStrictEqual(numbers(calculateSubjectDistanceForFraming({ sensor, chart, catalogue: byRecord })));
      const own = calculateChartFraming({ sensor, chart, subjectDistanceM, catalogue: alone });
      if (id === MACRO) expect(Math.abs(at.lens!.breathingScale - own.lens!.breathingScale)).toBeGreaterThan(1e-3);
      else expect(Math.abs(at.coverage.frameWidthFraction / own.coverage.frameWidthFraction - 1)).toBeGreaterThan(1e-3);
    }
  });

  it("checks fast, flare, bokeh and the values that do not frame, and ignores them", () => {
    for (const [id, extra] of [[MACRO, { breathing: true }], [FISHEYE, {}]] as const) {
      const sensor = fullFrame, chart = id === MACRO ? macroChart : { widthM: 1 }, subjectDistanceM = id === MACRO ? 0.3 : 1;
      const plain = { kind: id, ...extra }, full = { ...plain, fast: true, flare: true, bokeh: { blades: { count: 5 }, catsEye: false }, values: { comaWaves: 0.5 } };
      const strip = (assumptions: readonly { id: string; value: unknown; explanation: string }[]): unknown => assumptions.map((a) => a.id !== "model.catalogue-lens-framing" ? a :
        { ...a, value: { ...(a.value as object), values: undefined }, explanation: a.explanation.replace(/ With the request's values for [^]*$/u, "") });
      const a = calculateChartFraming({ sensor, chart, subjectDistanceM, catalogue: full }), b = calculateChartFraming({ sensor, chart, subjectDistanceM, catalogue: plain });
      expect(numbers(a)).toStrictEqual(numbers(b));
      expect(strip(a.assumptions)).toStrictEqual(strip(b.assumptions));
      const c = calculateSubjectDistanceForFraming({ sensor, chart, catalogue: full }), d = calculateSubjectDistanceForFraming({ sensor, chart, catalogue: plain });
      expect(numbers(c)).toStrictEqual(numbers(d));
      expect(strip(c.assumptions)).toStrictEqual(strip(d.assumptions));
    }
  });

  it("names the request's values in the model.catalogue-lens-framing assumption, and is unchanged without them", () => {
    const input = { sensor: fullFrame, chart: { widthM: 0.42, heightM: 0.28 }, subjectDistanceM: 2 };
    const model = (catalogue: unknown): { value: Record<string, unknown>; explanation: string } =>
      calculateChartFraming({ ...input, catalogue: catalogue as never }).assumptions.find((a) => a.id === "model.catalogue-lens-framing") as never;
    const alone = model("pv-50-1.8");
    expect(Object.keys(alone.value)).toEqual(["lensId", "projection", "magnification", "imageDistanceMm", "breathingScale"]);
    expect(alone.explanation).toBe("Rectilinear: the thin-lens framing (m = v/d), as simulateCapture's; the lens's distortion is not included. Minimum focus is the lens's own. " +
      "Distances are from the lens (thin lens).");
    for (const same of [{ kind: "pv-50-1.8" }, { kind: "pv-50-1.8", values: {} }, { kind: "pv-50-1.8", fast: true, flare: false }]) expect(model(same)).toStrictEqual(alone);
    const valued = model({ kind: "pv-50-1.8", values: { comaWaves: 0.5, distortionMagnitude: 0.01 }, bokeh: { catsEye: false } });
    expect(valued.value).toStrictEqual({ ...alone.value, values: ["values.comaWaves", "values.distortionMagnitude", "bokeh.catsEye"] });
    expect(valued.explanation).toBe(alone.explanation + " With the request's values for values.comaWaves, values.distortionMagnitude, bokeh.catsEye.");
  });

  it("reads each field of the caller's catalogue and its values once (a Proxy)", () => {
    const counted = <T extends object>(target: T, log: string[]): T => new Proxy(target, { get: (t, key, r): unknown => { log.push(String(key)); return Reflect.get(t, key, r) as unknown; } });
    const optionReads: string[] = [], valueReads: string[] = [], input = { sensor: fullFrame, chart: macroChart, subjectDistanceM: 0.3 };
    const expected = calculateChartFraming({ ...input, catalogue: { kind: MACRO, breathing: true, values: { breathingFraction: -0.2 } } });
    const given = counted({ kind: MACRO, breathing: true, flare: false, values: counted({ breathingFraction: -0.2 }, valueReads) }, optionReads);
    expect(calculateChartFraming({ ...input, catalogue: given })).toStrictEqual(expected);
    for (const log of [optionReads, valueReads]) expect(log.length).toBe(new Set(log).size);
    expect(valueReads).toEqual(["breathingFraction"]);
  });

  // Rule 12 of the 2.31.0 plan: the framing functions accept every catalogue a capture accepts as lens.catalogue, and refuse the others with the
  // capture's texts, lens.catalogue read as catalogue. The inputs of the pixel query's table (test/layered-chart-pixel-catalogue.test.ts).
  it("accepts and refuses every catalogue as a capture does its lens.catalogue, with the capture's refusal texts", async () => {
    const record = resolveGenericLensRecord("pv-24-1.8"), { summary, ...noSummary } = record;
    /** `value`'s JSON with an own "__proto__" key holding `inner` added at its end (as JSON.parse makes it, #868). */
    const withProto = (value: object, inner: object): unknown => JSON.parse(JSON.stringify(value).slice(0, -1) + (Object.keys(value).length ? "," : "") +
      "\"__proto__\":" + JSON.stringify(inner) + "}") as unknown;
    const cases: [string, unknown][] = [
      ["id", "pv-24-1.8"], ["kind", ({ kind: "pv-24-1.8" })], ["fast", ({ kind: "pv-24-1.8", fast: true })], ["exact", ({ kind: "pv-24-1.8", fast: false })],
      ["flare", ({ kind: "pv-24-1.8", flare: true })], ["breathing", ({ kind: "pv-24-1.8", breathing: true, flare: false })],
      ["values", ({ kind: "pv-24-1.8", values: { distortionMagnitude: -0.05, breathingFraction: 0.1, comaWaves: 0.3 } })],
      ["bokeh", ({ kind: "pv-24-1.8", bokeh: { blades: { count: 5 }, catsEye: false } })], ["own ghost", ({ kind: "pv-24-1.8", values: { ghostFraction: record.values.ghostFraction } })],
      ["record", ({ record })], ["record, flags", ({ record, breathing: true, fast: false, kind: undefined })],
      ["undefined fields", ({ kind: "pv-24-1.8", record: undefined, values: undefined, bokeh: undefined, fast: undefined, flare: undefined, breathing: undefined })],
      ["unknown field", ({ kind: "pv-24-1.8", fNumber: 2 })], ["array", []], ["no kind", ({})], ["number kind", ({ kind: 24 })],
      ["unknown id", "pv-no-such-lens"], ["unknown kind", ({ kind: "pv-no-such-lens" })], ["unknown kind, values", ({ kind: "pv-no-such-lens", values: { comaWaves: 1 } })],
      ["null", null], ["number", 24],
      ["kind and record", ({ kind: "pv-24-1.8", record })], ["record and values", ({ record, values: { comaWaves: 1 } })], ["record and bokeh", ({ record, bokeh: {} })],
      ["fast text", ({ kind: "pv-24-1.8", fast: "yes" })], ["flare number", ({ kind: "pv-24-1.8", flare: 1 })], ["breathing text", ({ kind: "pv-24-1.8", breathing: "yes" })],
      ["values range", ({ kind: "pv-24-1.8", values: { distortionMagnitude: 0.2 } })], ["values unknown", ({ kind: "pv-24-1.8", values: { k1: 0.01 } })],
      ["values array", ({ kind: "pv-24-1.8", values: [] })], ["blades", ({ kind: "pv-24-1.8", bokeh: { blades: { count: 6.5 } } })],
      ["other ghost", ({ kind: "pv-24-1.8", values: { ghostFraction: 0.5 } })],
      ["values __proto__", ({ kind: "pv-24-1.8", values: withProto({}, { comaWaves: 3 }) })], ["bokeh __proto__", ({ kind: "pv-24-1.8", bokeh: withProto({}, { catsEye: true }) })],
      ["blades __proto__", ({ kind: "pv-24-1.8", bokeh: { blades: withProto({}, { count: 5 }) } })],
      ["record __proto__", ({ record: withProto(noSummary, { summary }) })],
      // #882: a record's inherited fields count as missing, in a capture and in the framing functions.
      ["record inherited", ({ record: Object.create(record) as unknown })], ["record values inherited", ({ record: { ...record, values: Object.create(record.values) as unknown } })],
      ["record range", ({ record: { ...record, widestFNumber: 0.1 } })], ["record field", ({ record: { ...record, extra: 1 } })]
    ];
    const verdict = async (run: () => unknown): Promise<string> => {
      try { await run(); return "accepted"; } catch (error) { return (error as Error).constructor.name + ": " + (error as Error).message; }
    };
    // The capture's verdict as in the pixel query's table: simulateIdealReference, and simulateCapture for every refusal.
    const sensor = { widthMm: 8 * 0.75, heightMm: 6 * 0.75 };
    let accepted = 0;
    for (const [name, catalogue] of cases) {
      const request: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, subjectDistanceM: 2, lens: { fNumber: 8, catalogue } as never,
        sensor: { pixelPitchMicrometers: 750, spectralStepNanometers: 80 }, output: { width: 8, height: 6 }, exposure: { mode: "manual", shutterSeconds: 1 / 60, iso: 100 } };
      const reference = await verdict(() => simulateIdealReference(request));
      const capture = reference === "accepted" ? reference : await verdict(() => simulateCapture(request));
      expect.soft(reference, name).toBe(capture);
      const expected = capture.replaceAll("lens.catalogue", "catalogue");
      expect.soft(await verdict(() => calculateChartFraming({ sensor, chart: { widthM: 1 }, subjectDistanceM: 2, catalogue: catalogue as never })), name).toBe(expected);
      expect.soft(await verdict(() => calculateSubjectDistanceForFraming({ sensor, chart: { widthM: 1 }, catalogue: catalogue as never })), name).toBe(expected);
      if (capture === "accepted") accepted++; else expect(capture, name).toMatch(/^InvalidConfigurationError: /);
    }
    expect(accepted).toBe(12);
    // #883: an unknown id is refused by the framing option's own name (it was "lensId must be ...").
    const ids = 'must be a generic lens catalogue id (GENERIC_LENS_IDS), for example "pv-50-1.2-pro" or "pv-50-1.8".';
    for (const [catalogue, text] of [["pv-no-such-lens", "catalogue " + ids], [{ kind: "pv-no-such-lens" }, "catalogue.kind " + ids]] as const) {
      expect(() => calculateChartFraming({ sensor, chart: { widthM: 1 }, subjectDistanceM: 2, catalogue: catalogue as never })).toThrow(new InvalidConfigurationError(text));
      expect(() => calculateSubjectDistanceForFraming({ sensor, chart: { widthM: 1 }, catalogue: catalogue as never })).toThrow(new InvalidConfigurationError(text));
    }
  }, scaledTimeout(120_000));
});
