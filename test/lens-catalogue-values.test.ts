// SPDX-License-Identifier: Apache-2.0
/**
 * #810 (with #809's record): `lens.catalogue.values` and `.bokeh` on every render path. Per term: a changed value changes the pixels;
 * the lens's own values passed back give the id's pixels bit for bit; fast stays within the path's bounds of exact (the fast capture's
 * run-time check, the field grid's blend against the exact kernels site by site, the fake GPU within its a-priori bounds). Small frames,
 * and regions of large ones (a region is bit-equal to the whole frame), keep it short.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { InvalidConfigurationError, prepareLayeredChartScenes, resolveGenericLensRecord, simulateCapture, simulateDisplayView, type LayeredChartScene, type SimulateCaptureOptions,
  type SimulateCaptureResult } from "../src/index.js";
import { CATALOGUE_FAST_VERIFICATION_TOLERANCE, createCatalogueLensSignal, setCatalogueLensSignalTestHook, type CatalogueLensSignalInput } from "../src/facade/catalogue-lens-signal.js";
import { createFakeGpu } from "./helpers/fake-webgpu.js";
import { compareDisplayViews, runtimeOf } from "./helpers/display-view-gpu-fixture.js";
import { displayViewLensGpuFixture, renderLensOnGpu } from "./helpers/display-view-lens-gpu-fixture.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

afterEach(() => setCatalogueLensSignalTestHook(undefined));

const LENS = "pv-50-1.8", own = resolveGenericLensRecord(LENS);
const OWN = { values: { ...own.values }, bokeh: { blades: { ...own.bokeh.blades }, catsEye: own.bokeh.catsEye } };
type Catalogue = { values?: Record<string, number>; bokeh?: Record<string, unknown>; flare?: boolean | undefined; breathing?: boolean | undefined; fast?: boolean };
const star = { preset: "siemens-star" as const }, fine = { preset: "checkerboard" as const, squaresAcross: 256, darkReflectance: 0.05, lightReflectance: 0.6 }, board = { preset: "checkerboard" as const, squaresAcross: 7, darkReflectance: 0.02, lightReflectance: 0.9 };
/** A full frame (36 × 24 mm) W pixels wide at f/N, the lens `lens.catalogue` with `catalogue`'s fields, optionally a region. */
function frame(W: number, N: number, catalogue: Catalogue, extra: { scene?: SimulateCaptureOptions["scene"]; lens?: Record<string, unknown>; subjectDistanceM?: number;
  region?: { x: number; y: number; width: number; height: number }; fast?: boolean } = {}): SimulateCaptureOptions {
  return { scene: extra.scene ?? star, subjectDistanceM: extra.subjectDistanceM ?? 3, fast: extra.fast ?? false,
    output: { width: W, height: W * 2 / 3, format: "srgb-16", maximumPixels: 2 ** 27, ...(extra.region ? { region: extra.region } : {}) },
    sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50 }, lens: { catalogue: { kind: LENS, ...catalogue }, fNumber: N, ...extra.lens } as never,
    exposure: { mode: "manual", shutterSeconds: (N / 8) ** 2 / 125, iso: 100 } };
}
/** One request per term that shows it, and the term's changed value(s). */
const corner = { x: 1480, y: 0, width: 16, height: 16 };
const TERMS: { term: string; catalogue: Catalogue; request: (c: Catalogue) => SimulateCaptureOptions; psf: boolean }[] = [
  ...(["sphericalWaves", "comaWaves", "astigmatismWaves", "fieldCurvatureWaves"] as const).map((k) => ({ term: "values." + k, catalogue: { values: { [k]: own.values[k] + 0.6 } },
    request: (c: Catalogue) => frame(1536, 1.8, c, { scene: fine, region: corner }), psf: true })),
  { term: "values.closeFocusFactor", catalogue: { values: { closeFocusFactor: 1 } }, request: (c) => frame(1536, 1.8, c, { scene: fine, region: corner, subjectDistanceM: 0.5, lens: { focusDistanceM: 0.5 } }), psf: true },
  { term: "values.axialColorWaves", catalogue: { values: { axialColorWaves: 1.5 } }, request: (c) => frame(1536, 1.8, c, { scene: fine, region: corner }), psf: true },
  { term: "values.lateralColorFraction", catalogue: { values: { lateralColorFraction: 0.001 } }, request: (c) => frame(1536, 4, c, { scene: fine, region: corner }), psf: true },
  { term: "values.distortionMagnitude", catalogue: { values: { distortionMagnitude: 0.05 } }, request: (c) => frame(96, 8, c, { scene: board }), psf: false },
  { term: "values.naturalVignettingStops", catalogue: { values: { naturalVignettingStops: 1.5 } }, request: (c) => frame(96, 8, c, { scene: board }), psf: false },
  { term: "values.opticalVignettingStops", catalogue: { values: { opticalVignettingStops: 0.2 } }, request: (c) => frame(96, 1.8, c, { scene: board }), psf: false },
  { term: "values.veilingGlareFraction", catalogue: { values: { veilingGlareFraction: 0.2 }, flare: true }, request: (c) => frame(96, 8, c, { scene: board }), psf: false },
  { term: "values.breathingFraction", catalogue: { values: { breathingFraction: 0.3 }, breathing: true }, request: (c) => frame(96, 8, c, { scene: board, subjectDistanceM: 0.5, lens: { focusDistanceM: 0.5 } }), psf: false },
  { term: "values.focusScatterDepthOfFocusFraction", catalogue: { values: { focusScatterDepthOfFocusFraction: 5 } },
    request: (c) => frame(384, 2, c, { subjectDistanceM: 2, lens: { focusDistanceM: 2, defocus: { model: "geometric-disc" }, focusScatter: { seed: 7 } }, region: { x: 180, y: 120, width: 24, height: 16 } }), psf: false },
  ...([["count", 5], ["curvature", 0], ["circularAtOrBelowFNumber", 8]] as const).map(([k, v]) => ({ term: "bokeh.blades." + k, catalogue: { bokeh: { blades: { [k]: v } } },
    request: (c: Catalogue) => frame(384, 4, c, { subjectDistanceM: 2, lens: { focusDistanceM: 1.2, defocus: { model: "geometric-disc" } }, region: { x: 176, y: 112, width: 32, height: 32 } }), psf: false })),
  { term: "bokeh.catsEye", catalogue: { bokeh: { catsEye: false } },
    request: (c) => frame(384, 1.8, c, { scene: board, subjectDistanceM: 2, lens: { focusDistanceM: 1.2, defocus: { model: "geometric-disc" } }, region: { x: 344, y: 0, width: 32, height: 24 } }), psf: false }
];
const samples = (r: SimulateCaptureResult): Uint16Array => r.image.samples as Uint16Array;
const differs = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true; return false; };
const expectedSignal = (r: SimulateCaptureResult): { method: string; verificationRelativeDifference?: number } =>
  r.assumptions.find((a) => a.id === "raw.expectedSignal")!.value as { method: string; verificationRelativeDifference?: number };
/** The fast capture's bound: its run-time check within the tolerance, or the exact method ran (the check failed and fell back). */
function withinFastBound(r: SimulateCaptureResult, name: string): void {
  const e = expectedSignal(r);
  if (r.diagnostics.fast.applied["lens.catalogue"] && e.method === "per-site-integrated-electrons-catalogue-psf-field-grid")
    expect(e.verificationRelativeDifference!, name).toBeLessThanOrEqual(CATALOGUE_FAST_VERIFICATION_TOLERANCE);
}

describe("lens.catalogue values (#810): capture, exact and fast", () => {
  it("per term: a changed value changes the pixels, the lens's own passed back gives the id's pixels, fast within its bound", async () => {
    const own = OWN;
    for (const { term, catalogue, request } of TERMS) {
      for (const fast of term === "bokeh.catsEye" ? [false] : [false, true]) {
        const name = term + (fast ? " fast" : " exact"), flags = { flare: catalogue.flare, breathing: catalogue.breathing, fast };
        const id = await simulateCapture(request({ ...flags }));
        const back = await simulateCapture(request({ ...flags, ...own }));
        const changed = await simulateCapture(request({ ...flags, values: { ...catalogue.values }, ...(catalogue.bokeh ? { bokeh: catalogue.bokeh } : {}) }));
        expect(differs(samples(back), samples(id)), name + ": own values passed back").toBe(false);
        expect(differs(samples(changed), samples(id)), name + ": changed").toBe(true);
        const model = changed.assumptions.find((a) => a.id === "lens.catalogue")!.value as { callerValues?: unknown };
        expect(model.callerValues, name).toEqual([term]);
        if (fast) for (const r of [id, back, changed]) withinFastBound(r, name);
      }
    }
  }, scaledTimeout(900_000));

  it("sharpness and color terms: the rebuilt field grid's blend stays within the fast method's bounds of the exact kernels", async () => {
    // The bounds of test/simulate-capture-lens-catalogue-fast.test.ts and docs/LENS_CATALOGUE.md ("Fast method") for the lens's own values:
    // the full grid (at least 10 cells: lens.catalogue.fast on an exact request) 1e-3 of the frame's peak and 5e-3 of a site's own value;
    // the fast requests' grid (at least 4 cells) 2e-3 and 3 %.
    const measure = async (options: SimulateCaptureOptions, sites: (W: number, H: number) => [number, number][], gridSubdivisions: number): Promise<{ ofPeak: number; relative: number }> => {
      let captured: CatalogueLensSignalInput | undefined;
      setCatalogueLensSignalTestHook({ onInput: (input) => { captured ??= input; } });
      await simulateCapture(options);
      setCatalogueLensSignalTestHook(undefined);
      const input = { ...captured!, gridSubdivisions }, grid = createCatalogueLensSignal(input), exact = createCatalogueLensSignal({ ...input, exactKernels: true });
      let peak = 0, worst = 0, relative = 0;
      for (const [x, y] of sites(input.nativeWidth, input.nativeHeight)) {
        const e = exact.site(x, y), f = grid.site(x, y); peak = Math.max(peak, e); worst = Math.max(worst, Math.abs(f - e)); if (e > 0) relative = Math.max(relative, Math.abs(f - e) / e);
      }
      return { ofPeak: worst / peak, relative };
    };
    const stride = (W: number, H: number): [number, number][] => { const out: [number, number][] = []; for (let y = 0; y < H; y += 7) for (let x = 0; x < W; x += 7) out.push([x, y]); return out; };
    const block = (): [number, number][] => { const out: [number, number][] = []; for (let y = 122; y < 166; y++) for (let x = 5834; x < 5878; x++) out.push([x, y]); return out; };
    // At 768 × 512 (the interactive size): each term's changed value (lateral color at 0.0008: see docs/LENS_CATALOGUE.md for 0.001).
    // In a 6 µm corner region: each term at its range's maximum.
    const MAXIMUM: Record<string, number> = { sphericalWaves: 2, comaWaves: 2, astigmatismWaves: 2, fieldCurvatureWaves: 2, axialColorWaves: 2, lateralColorFraction: 0.001, closeFocusFactor: 1 };
    for (const { term, catalogue } of TERMS.filter((t) => t.psf)) {
      const key = term.slice("values.".length), close = key === "closeFocusFactor" ? { subjectDistanceM: 0.5, lens: { focusDistanceM: 0.5 } } : {};
      const values = key === "lateralColorFraction" ? { lateralColorFraction: 0.0008 } : catalogue.values!;
      const interactive = frame(768, 1.8, { values, fast: true }, { ...close, fast: true });
      const full = await measure(interactive, stride, 10), quick = await measure(interactive, stride, 4);
      const corner = await measure(frame(6000, 1.8, { values: { [key]: MAXIMUM[key]! }, fast: true }, { scene: fine, ...close, fast: true,
        region: { x: 5832, y: 120, width: 48, height: 48 } }), block, 10);
      for (const [name, v] of [["768, full grid", full], ["6 µm corner, full grid", corner]] as const) {
        expect(v.ofPeak, term + ", " + name).toBeLessThan(1e-3);
        expect(v.relative, term + ", " + name).toBeLessThan(CATALOGUE_FAST_VERIFICATION_TOLERANCE);
      }
      expect(quick.ofPeak, term + ", 768, fast grid").toBeLessThan(2e-3);
      expect(quick.relative, term + ", 768, fast grid").toBeLessThan(0.03);
    }
  }, scaledTimeout(600_000));

  it("refuses by option name: ghosts, values with a record, out-of-range values", async () => {
    const base = frame(48, 8, {});
    const withCatalogue = (catalogue: Record<string, unknown>): SimulateCaptureOptions => ({ ...base, lens: { catalogue, fNumber: 8 } as never });
    await expect(simulateCapture(withCatalogue({ kind: LENS, values: { ghostFraction: 0.01 } }))).rejects.toThrow(/^lens\.catalogue\.values\.ghostFraction is not rendered on any path/u);
    await expect(simulateCapture(withCatalogue({ record: own, values: { comaWaves: 0.4 } }))).rejects.toThrow(InvalidConfigurationError);
    await expect(simulateCapture(withCatalogue({ record: own, bokeh: { catsEye: false } }))).rejects.toThrow(/^lens\.catalogue\.values and \.bokeh change a catalogue lens \(kind\); a record gives its own\.$/u);
    await expect(simulateCapture(withCatalogue({ kind: LENS, values: { comaWaves: 9 } }))).rejects.toThrow(/^lens\.catalogue\.values\.comaWaves /u);
    await expect(simulateCapture(withCatalogue({ kind: LENS, values: null }))).rejects.toThrow(/^lens\.catalogue\.values must be an object\.$/u);
    await expect(simulateCapture(withCatalogue({ values: { comaWaves: 0.4 } }))).rejects.toThrow(/^lens\.catalogue\.kind must be a catalogue lens id/u);
    await expect(simulateCapture(withCatalogue({ kind: LENS, bokeh: { blades: { count: 2 } } }))).rejects.toThrow(/^lens\.catalogue\.bokeh\.blades\.count /u);
    await expect(simulateCapture(withCatalogue({ record: { ...own, values: { ...own.values, comaWaves: 9 } } }))).rejects.toThrow(/^lens\.catalogue\.record\.values\.comaWaves /u);
    // #809: the lens's own record in place of the id renders the id's pixels.
    const id = await simulateCapture(base), record = await simulateCapture(withCatalogue({ record: own }));
    expect(differs(samples(record), samples(id))).toBe(false);
    // A record is named by the assumption's text (#809), not by callerValues; an id alone has neither.
    expect((record.assumptions.find((a) => a.id === "lens.catalogue")!.value as { callerValues?: unknown }).callerValues).toBeUndefined();
    expect((id.assumptions.find((a) => a.id === "lens.catalogue")!.value as { callerValues?: unknown }).callerValues).toBeUndefined();
  }, scaledTimeout(120_000));
});

describe("lens.catalogue values (#810): display view, GPU and layered scenes", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("the display view: changed values change the view, the lens's own give the id's view, region and whole agree", async () => {
    const options = (c: Catalogue): SimulateCaptureOptions => frame(384, 1.8, c, { scene: board });
    const view = { width: 96, height: 64 };
    const id = await simulateDisplayView(options({}), view), back = await simulateDisplayView(options(OWN), view);
    expect(differs(back.image.samples, id.image.samples)).toBe(false);
    for (const values of [{ comaWaves: 1 }, { lateralColorFraction: 0.001 }, { distortionMagnitude: 0.05 }, { naturalVignettingStops: 1.5 }]) {
      const changed = await simulateDisplayView(options({ values }), view);
      expect(differs(changed.image.samples, id.image.samples), JSON.stringify(values)).toBe(true);
    }
    const flare = await simulateDisplayView(frame(96, 8, { flare: true, values: { veilingGlareFraction: 0.2 } }, { scene: board }), { width: 48, height: 32 });
    expect(differs(flare.image.samples, (await simulateDisplayView(frame(96, 8, { flare: true }, { scene: board }), { width: 48, height: 32 })).image.samples)).toBe(true);
  }, scaledTimeout(300_000));

  it("the GPU lens passes (float32 emulation) stay within their bounds of the CPU with changed values", async () => {
    const options: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, subjectDistanceM: 2, lens: { catalogue: { kind: LENS, values: { comaWaves: 1, lateralColorFraction: 0.001, distortionMagnitude: -0.04 } }, fNumber: 4 } as never,
      sensor: { pixelPitchMicrometers: 6 }, output: { width: 600, height: 400, format: "srgb-8" } };
    const fixture = await displayViewLensGpuFixture(options, { width: 203, height: 135, region: { x: 60, y: 40, width: 48, height: 32 } }), runtime = await runtimeOf(createFakeGpu().gpu);
    try {
      const { gpu } = await renderLensOnGpu(runtime, fixture, undefined, true);
      const a = compareDisplayViews(fixture.cpu, gpu);
      expect(a.outsideExpectedBound).toBe(0);
      expect(a.outsideVarianceBound).toBe(0);
      expect(a.largestCodeDifference).toBeLessThanOrEqual(1);
    } finally { runtime.destroy(); }
  }, scaledTimeout(300_000));

  it("layered scenes: changed values change the capture, the lens's own give the id's capture", async () => {
    const scene: LayeredChartScene = { kind: "layered-chart", cards: [
      { distanceM: 1, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } },
      { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 } }], backPlane: { distanceM: 4, reflectance: 0.5 } };
    const layered = (c: Catalogue): SimulateCaptureOptions => ({ scene, subjectDistanceM: 2, lens: { catalogue: { kind: LENS, ...c }, fNumber: 1.8, focusDistanceM: 2 } as never,
      sensor: { pixelPitchMicrometers: 187.5, spectralStepNanometers: 80 }, output: { width: 192, height: 128, format: "srgb-16" }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } });
    const id = await simulateCapture(layered({})), back = await simulateCapture(layered(OWN));
    expect(differs(samples(back), samples(id))).toBe(false);
    for (const c of [{ bokeh: { blades: { count: 3, curvature: 0, circularAtOrBelowFNumber: 0.5 } } }, { values: { naturalVignettingStops: 1.5 } }, { values: { breathingFraction: 0.3 }, breathing: true }]) {
      const base = c.breathing ? await simulateCapture(layered({ breathing: true })) : id;
      expect(differs(samples(await simulateCapture(layered(c as Catalogue))), samples(base)), JSON.stringify(c)).toBe(true);
    }
    await expect(simulateCapture(layered({ flare: true, values: { veilingGlareFraction: 0.2 } }))).rejects.toThrow(/does not support lens\.catalogue\.flare/u);
  }, scaledTimeout(300_000));
});
