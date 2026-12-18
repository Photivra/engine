// SPDX-License-Identifier: Apache-2.0
/**
 * #568: `lens.catalogue`'s fast method (`fast: true`). Its sum without the field-grid blend is the exact chain's (checked against
 * the environment PSF quadrature at run-time verification sites to 1e-9); the blend's error is measured site by site against the
 * exact kernels; and the flag follows the #395 convention. The chart measures (edge rise, coma, lateral color, distortion,
 * vignetting) are compared with the exact method in test/simulate-capture-lens-catalogue.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import { resolveGenericLensRecord, simulateCapture, simulateDisplayView, InvalidConfigurationError, type SimulateCaptureOptions, type SimulateCaptureResult } from "../src/index.js";
import { CATALOGUE_FAST_VERIFICATION_TOLERANCE, catalogueFastGridSubdivisions, createCatalogueLensSignal, setCatalogueLensSignalTestHook, type CatalogueLensSignalInput } from "../src/facade/catalogue-lens-signal.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { electrons, sceneEvaluator } from "./helpers/display-view-lens-catalogue.js";
import { catalogueSignalInput, describeDifference, exactValues, gridDifference, partSites, type GridDifference, type SitePart } from "./helpers/catalogue-grid-bound.js";

const exposureAt = (fNumber: number): NonNullable<SimulateCaptureOptions["exposure"]> => ({ mode: "manual", shutterSeconds: (fNumber / 8) ** 2 / 125, iso: 100 });
/** A whole full frame (36 × 24 mm) W pixels wide, optionally a region of it. */
const fullFrame = (id: string, fNumber: number, W: number, scene: SimulateCaptureOptions["scene"], extra: Partial<SimulateCaptureOptions> = {},
  region?: { x: number; y: number; width: number; height: number }): SimulateCaptureOptions => ({ scene, subjectDistanceM: 5,
  output: { width: W, height: W * 2 / 3, format: "srgb-16", maximumPixels: 2 ** 27, ...(region ? { region } : {}) }, sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50 },
  lens: { catalogue: id, fNumber }, exposure: exposureAt(fNumber), ...extra });
const expected = (r: SimulateCaptureResult): { method: string; verificationRelativeDifference?: number } =>
  r.assumptions.find((a) => a.id === "raw.expectedSignal")!.value as { method: string; verificationRelativeDifference?: number };
const star = { preset: "siemens-star" as const };
/** Squares 23 pixels wide on a 6000-pixel frame: edges in every region. */
const fine = { preset: "checkerboard" as const, squaresAcross: 256, darkReflectance: 0.05, lightReflectance: 0.6 };

afterEach(() => setCatalogueLensSignalTestHook(undefined));

describe("lens.catalogue fast method (#568)", () => {
  it("without the grid blend its sum is the exact chain's: verification sites agree to 1e-9 (rectilinear, fisheye, defocus, regions)", async () => {
    setCatalogueLensSignalTestHook({ exactKernels: true });
    const cases: [string, SimulateCaptureOptions][] = [
      ["PV 24 1.8 wide open, whole frame", fullFrame("pv-24-1.8", 1.8, 96, star, { fast: true })],
      ["PV 24 1.8, spokes at the center", fullFrame("pv-24-1.8", 1.8, 192, star, { fast: true }, { x: 95, y: 63, width: 4, height: 4 })],
      ["PV 50 1.8, 6 µm corner region", fullFrame("pv-50-1.8", 1.8, 6000, { preset: "slanted-edge", angleDegrees: 5 }, { fast: true }, { x: 5800, y: 120, width: 8, height: 8 })],
      ["PV 15 2.8 fisheye, edge of the frame", fullFrame("pv-15-2.8-fisheye-pro", 2.8, 96, { preset: "checkerboard", squaresAcross: 16 }, { fast: true }, { x: 30, y: 0, width: 4, height: 4 })],
      ["PV 8 3.5 fisheye, inside the circle", fullFrame("pv-8-3.5-fisheye-pro", 3.5, 96, { preset: "checkerboard", squaresAcross: 16 }, { fast: true }, { x: 50, y: 30, width: 4, height: 4 })],
      ["PV 50 1.8 with lens.defocus", { ...fullFrame("pv-50-1.8", 4, 384, star, { fast: true }, { x: 190, y: 126, width: 4, height: 4 }),
        subjectDistanceM: 2, lens: { catalogue: "pv-50-1.8", fNumber: 4, focusDistanceM: 1.8, defocus: { model: "geometric-disc" } } }]
    ];
    for (const [name, options] of cases) {
      const r = await simulateCapture(options);
      expect(r.diagnostics.fast.applied["lens.catalogue"], name).toBe(true);
      expect(expected(r).method, name).toBe("per-site-integrated-electrons-catalogue-psf-field-grid");
      expect(expected(r).verificationRelativeDifference!, name).toBeLessThanOrEqual(1e-9);
    }
  }, scaledTimeout(120_000));

  it("the grid blend's error, at every site of the stated parts against the exact kernels, stays within its stated bound", async () => {
    // #855: the bound's form (docs/LENS_CATALOGUE.md, "Accuracy against the exact method"): the largest difference as a share of the peak P
    // of the sites read, and as a share of a site's own value at the sites at or above a floor times P. The exact requests' grid
    // (catalogueFastGridSubdivisions(fisheye, false)): 1e-3 and 0.5 % from 0.2 × P; the fast requests' 4-cell grid: 2e-3 and 3 % from 1/15 × P.
    // Every site of native columns 560 to 612 and rows 100 to 140 of a 768-wide frame (where whole-frame runs put the largest difference),
    // and every site of 44 × 44 blocks of a 6000-wide frame (6 µm, the #549 charts' pixels).
    const measure = async (options: SimulateCaptureOptions, parts: SitePart[], gridSubdivisions: number, floor: number): Promise<GridDifference> => {
      const input = await catalogueSignalInput(options), sites = partSites(parts, input.nativeWidth, input.nativeHeight);
      return gridDifference(input, sites, exactValues(input, sites), floor, { gridSubdivisions });
    };
    const parts768: SitePart[] = [{ x0: 560, y0: 0, x1: 613, y1: 1 << 20 }, { x0: 0, y0: 100, x1: 1 << 20, y1: 141 }];
    const block = (x0: number, y0: number, n: number): SitePart[] => [{ x0, y0, x1: x0 + n, y1: y0 + n }];
    const exactGrid = catalogueFastGridSubdivisions(false, false);
    const results = {
      consumerWide768: await measure(fullFrame("pv-24-1.8", 1.8, 768, star, { fast: true }), parts768, exactGrid, 0.2),
      appDefault768: await measure(fullFrame("pv-50-1.8", 8, 768, star, { fast: true }), parts768, exactGrid, 0.2),
      consumerCorner6um: await measure(fullFrame("pv-24-1.8", 1.8, 6000, fine, { fast: true }, { x: 5832, y: 120, width: 48, height: 48 }), block(5834, 122, 44), exactGrid, 0.2),
      consumerMidField6um: await measure(fullFrame("pv-24-1.8", 1.8, 6000, fine, { fast: true }, { x: 4476, y: 1176, width: 48, height: 48 }), block(4478, 1178, 44), exactGrid, 0.2),
      fisheye768: await measure(fullFrame("pv-15-2.8-fisheye-pro", 2.8, 768, star, { fast: true }), parts768, exactGrid, 0.2)
    };
    for (const [name, v] of Object.entries(results)) {
      console.log(describeDifference(name, v));
      expect(v.ofPeak, name).toBeLessThanOrEqual(1e-3);
      expect(v.relative, name).toBeLessThanOrEqual(CATALOGUE_FAST_VERIFICATION_TOLERANCE);
    }
    // #603: the fast requests' grid (at least 4 cells, 2.20.0's); where its run-time check fails (PV 15 2.8 fisheye at f/2.8 on 192
    // pixels) the exact method runs.
    for (const [name, v] of Object.entries({ consumerWide768: await measure(fullFrame("pv-24-1.8", 1.8, 768, star, { fast: true }), parts768, 4, 1 / 15),
      appDefault768: await measure(fullFrame("pv-50-1.8", 8, 768, star, { fast: true }), parts768, 4, 1 / 15) })) {
      console.log(describeDifference(name + ", 4 cells", v));
      expect(v.ofPeak, name).toBeLessThanOrEqual(2e-3);
      expect(v.relative, name).toBeLessThanOrEqual(0.03);
    }
  }, scaledTimeout(300_000));

  it("#629: takes the box pixel aperture, within its stated bound of the exact chain site by site", async () => {
    // The grid blend with one kernel per site and the box folded into each lattice point, against the environment PSF quadrature itself
    // (each aperture node with its own kernel and tap points) on the capture's own site records. Measured November 15, 2026 (fast request,
    // 4-cell grid): see docs/LENS_CATALOGUE.md, "Fast method".
    for (const [lens, fNumber, n] of [["pv-24-1.8", 1.8, 2], ["pv-50-1.8", 8, 4]] as const) {
      const o = fullFrame(lens, fNumber, 192, star, { fast: true });
      const options: SimulateCaptureOptions = { ...o, sensor: { pixelPitchMicrometers: 36000 / 192, spectralStepNanometers: 80, pixelAperture: { kind: "box", samplesPerAxis: n } } };
      let captured: CatalogueLensSignalInput | undefined;
      setCatalogueLensSignalTestHook({ onInput: (input) => { captured ??= input; } });
      const r = await simulateCapture(options);
      setCatalogueLensSignalTestHook(undefined);
      expect(r.diagnostics.fast.applied["lens.catalogue"], lens).toBe(true);
      expect(expected(r).method, lens).toBe("per-site-integrated-electrons-catalogue-psf-field-grid");
      expect(expected(r).verificationRelativeDifference!, lens).toBeLessThan(CATALOGUE_FAST_VERIFICATION_TOLERANCE);
      expect(r.assumptions.find((a) => a.id === "fast.lens.catalogue")!.value, lens).toMatchObject({ boxSamplesPerAxis: n });
      expect(captured!.queryOffsets, lens).toHaveLength(n * n);
      const fast = createCatalogueLensSignal(captured!), evaluate = sceneEvaluator(options, r), W = captured!.nativeWidth;
      let peak = 0, worst = 0, relative = 0;
      const pairs: [number, number][] = [];
      for (let k = 0; k < 40; k++) {
        const x = k === 0 ? 0 : (k * 7919 + 13) % W, y = k === 0 ? 0 : (k * 3571 + 7) % captured!.nativeHeight, e = electrons(r.request.siteInput(y * W + x).environment, evaluate);
        peak = Math.max(peak, e); pairs.push([e, fast.site(x, y)]);
      }
      for (const [e, f] of pairs) { worst = Math.max(worst, Math.abs(f - e)); if (e > 0) relative = Math.max(relative, Math.abs(f - e) / e); }
      expect(worst / peak, lens).toBeLessThan(2e-3);
      expect(relative, lens).toBeLessThan(0.03);
    }
  }, scaledTimeout(900_000));

  it("follows the exact-or-fast convention: the format default (fast for sRGB, 2.20.0), the top-level flag, the record's kind and fast, and the report", async () => {
    const options = (lens: Record<string, unknown>, fast?: boolean): SimulateCaptureOptions => ({ ...fullFrame("pv-50-1.8", 8, 96, star), lens: { ...lens, fNumber: 8 } as never,
      ...(fast === undefined ? {} : { fast }) });
    const exact = await simulateCapture(options({ catalogue: "pv-50-1.8" }, false));
    expect(exact.diagnostics.fast).toEqual({ requested: false, defaultedFrom: "request", applied: { "lens.catalogue": false }, assurance: "engine-reference" });
    expect(exact.assumptions.some((a) => a.id === "raw.expectedSignal")).toBe(false);
    expect(exact.assumptions.some((a) => a.id === "fast.lens.catalogue")).toBe(false);
    const top = await simulateCapture(options({ catalogue: "pv-50-1.8" }, true)), record = await simulateCapture(options({ catalogue: { kind: "pv-50-1.8", fast: true } }));
    for (const r of [top, record]) {
      expect(r.diagnostics.fast).toMatchObject({ requested: true, applied: { "lens.catalogue": true }, assurance: "approximation-with-a-priori-bound" });
      const assumption = r.assumptions.find((a) => a.id === "fast.lens.catalogue")!;
      expect((assumption.value as { method: string }).method).toBe("field-grid-bilinear-psf");
      expect(assumption.explanation).toMatch(/approximation/);
    }
    expect(Array.from(record.image.samples)).toEqual(Array.from(top.image.samples));
    // The record's fast: false overrides the top-level flag; the record without fast is the shorthand.
    const overridden = await simulateCapture(options({ catalogue: { kind: "pv-50-1.8", fast: false } }, true));
    expect(overridden.diagnostics.fast).toEqual({ requested: true, defaultedFrom: "request", applied: { "lens.catalogue": false }, assurance: "engine-reference" });
    expect(Array.from(overridden.image.samples)).toEqual(Array.from(exact.image.samples));
    expect(Array.from((await simulateCapture(options({ catalogue: { kind: "pv-50-1.8" } }, false))).image.samples)).toEqual(Array.from(exact.image.samples));
    const byDefault = await simulateCapture(options({ catalogue: "pv-50-1.8" }));
    expect(byDefault.diagnostics.fast).toMatchObject({ requested: true, defaultedFrom: "format", applied: { "lens.catalogue": true } });
    expect(Array.from(byDefault.image.samples)).toEqual(Array.from(top.image.samples));
    // The fast image differs from the exact one only where the blend's tiny error moves a Poisson draw by an electron (most codes are equal).
    let worst = 0, differing = 0;
    top.image.samples.forEach((v, i) => { const d = Math.abs(v - exact.image.samples[i]!); worst = Math.max(worst, d); if (d > 0) differing++; });
    // #603: a fast request takes the 4-cell grid; the record's fast: true on an exact request takes the exact requests' grid (#855: 20 cells, 0.025 site).
    expect(top.assumptions.find((a) => a.id === "fast.lens.catalogue")!.value).toMatchObject({ minimumSubdivisions: 4, centroidStepSites: 0.05 });
    const full = await simulateCapture(options({ catalogue: { kind: "pv-50-1.8", fast: true } }, false));
    expect(full.assumptions.find((a) => a.id === "fast.lens.catalogue")!.value).toMatchObject({ minimumSubdivisions: 20, centroidStepSites: 0.025 });
    let fullWorst = 0, fullDiffering = 0;
    full.image.samples.forEach((v, i) => { const d = Math.abs(v - exact.image.samples[i]!); fullWorst = Math.max(fullWorst, d); if (d > 0) fullDiffering++; });
    // #589: with the full grid 3.9 % of the codes differ here (96 × 64 at 375 µm: the blend of the aligned narrow kernels), by at most 91.
    expect(fullDiffering / full.image.samples.length).toBeLessThan(0.05);
    expect(fullWorst).toBeLessThan(512);
    // #603: with the 4-cell grid 15.5 % differ (each by a Poisson draw's electron or so), within the same largest difference.
    expect(differing / top.image.samples.length).toBeLessThan(0.2);
    expect(worst).toBeLessThan(512);
  }, scaledTimeout(120_000));

  it("keeps the 10-cell grid on screen for a fisheye, by its projection, and 20 cells on every exact request (#603, #839)", async () => {
    expect(catalogueFastGridSubdivisions(true, true)).toBe(10);
    expect(catalogueFastGridSubdivisions(false, true)).toBe(4);
    for (const fisheye of [true, false]) expect(catalogueFastGridSubdivisions(fisheye, false)).toBe(20);
    // Both catalogue fisheyes and a copy of each record under a new id: the grid reads the lens's projection, not its id, so the copy gets
    // the id's grid and samples.
    const grid = (r: SimulateCaptureResult): Record<string, unknown> => r.assumptions.find((x) => x.id === "fast.lens.catalogue")!.value as Record<string, unknown>;
    for (const [id, fNumber] of [["pv-15-2.8-fisheye-pro", 2.8], ["pv-8-3.5-fisheye-pro", 3.5]] as const) {
      const own = resolveGenericLensRecord(id), byId = fullFrame(id, fNumber, 192, star, { fast: true });
      const copied = { ...byId, lens: { catalogue: { record: { ...own, lensId: "my-fisheye", name: "My fisheye" } }, fNumber } } as SimulateCaptureOptions;
      const [a, b] = [await simulateCapture(byId), await simulateCapture(copied)];
      for (const r of [a, b]) {
        expect(r.diagnostics.fast.applied["lens.catalogue"], id).toBe(true);
        expect(grid(r), id).toMatchObject({ minimumSubdivisions: 10 });
      }
      expect(grid(b), id).toEqual(grid(a));
      expect(b.image.samples, id).toEqual(a.image.samples);
    }
    const rectilinear = await simulateCapture(fullFrame("pv-50-1.8", 1.8, 192, star, { fast: true }));
    expect(grid(rectilinear)).toMatchObject({ minimumSubdivisions: 4 });
  }, scaledTimeout(120_000));

  it("runs exact where the fast method does not apply, and refuses malformed records", async () => {
    for (const catalogue of [{ kind: 50 }, { kind: "pv-50-1.8", fast: "yes" }, { kind: "pv-50-1.8", extra: 1 }, { fast: true }])
      await expect(simulateCapture({ ...fullFrame("pv-50-1.8", 8, 48, star), lens: { catalogue, fNumber: 8 } as never })).rejects.toThrow(InvalidConfigurationError);
    // The display view renders the record form with #569's per-zone PSF (one site per zone on this frame). 2.27.0: the record's fast
    // takes the view's uniform-window method (#655, lens.catalogue/view-uniform-window), so it reports true; with fast: false, false.
    const view = await simulateDisplayView({ ...fullFrame("pv-50-1.8", 8, 48, star), lens: { catalogue: { kind: "pv-50-1.8", fast: true } } }, { width: 12, height: 8 });
    expect(view.diagnostics.fast).toMatchObject({ requested: true, applied: { "lens.catalogue": true }, assurance: "approximation-with-a-priori-bound" });
    const exactView = await simulateDisplayView({ ...fullFrame("pv-50-1.8", 8, 48, star), lens: { catalogue: { kind: "pv-50-1.8", fast: false } } }, { width: 12, height: 8 });
    expect(exactView.diagnostics.fast.applied).toMatchObject({ "lens.catalogue": false });
  }, scaledTimeout(120_000));
});

describe("the capture's catalogue lines for #855, #825 and #826 (2.31.0)", () => {
  const GRID = "per-site-integrated-electrons-catalogue-psf-field-grid";
  /** The expected-signal method, or undefined where the exact chain ran (it reports none). */
  const method = (r: SimulateCaptureResult): string | undefined => (r.assumptions.find((a) => a.id === "raw.expectedSignal")?.value as { method?: string } | undefined)?.method;
  const fourSpot = (W: number) => ({ pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50, antiAliasing: { kind: "four-spot" } }) as const;
  /** Rows y0 to y0 + h and columns x0 to x0 + w of an RGB image `width` wide. */
  const crop = (r: SimulateCaptureResult, width: number, x0: number, y0: number, w: number, h: number): number[] =>
    Array.from({ length: h }, (_, y) => Array.from(r.image.samples.subarray(((y0 + y) * width + x0) * 3, ((y0 + y) * width + x0 + w) * 3))).flat();

  it("#825, #907: a request with sensor.antiAliasing takes the fast method where the run-time check passes, fast or exact (each spot with its own kernel)", async () => {
    // PV 50 1.8 on the Siemens star at 192 × 128: the check passes (a fisheye at 96 × 64 and PV 800 9 on a fiducial fall back).
    const fast = fullFrame("pv-50-1.8", 1.8, 192, star, { fast: true, sensor: fourSpot(192) });
    const whole = await simulateCapture(fast);
    expect(whole.diagnostics.fast.applied).toEqual({ "lens.catalogue": true, "sensor.antiAliasing": false });
    expect(expected(whole).method).toBe(GRID);
    expect(expected(whole).verificationRelativeDifference!).toBeLessThanOrEqual(CATALOGUE_FAST_VERIFICATION_TOLERANCE);
    // A region takes the frame's method and renders the frame's samples.
    const part = await simulateCapture({ ...fast, output: { ...fast.output, region: { x: 64, y: 32, width: 32, height: 32 } } });
    expect(part.diagnostics.fast.applied["lens.catalogue"]).toBe(true);
    expect(Array.from(part.image.samples)).toEqual(crop(whole, 192, 64, 32, 32, 32));
    // #907: an exact request with lens.catalogue.fast and the filter: the exact grid, each spot with its own kernel, within the check;
    // lens.catalogue.fast: false keeps the exact method.
    const exactOf = (catalogueFast: boolean): SimulateCaptureOptions => ({ ...fullFrame("pv-50-1.8", 8, 48, star, { fast: false, sensor: { ...fourSpot(48), spectralStepNanometers: 80 } }),
      lens: { catalogue: { kind: "pv-50-1.8", fast: catalogueFast }, fNumber: 8 } });
    const [exact, plain] = [await simulateCapture(exactOf(true)), await simulateCapture(exactOf(false))];
    expect(exact.diagnostics.fast.applied["lens.catalogue"]).toBe(true);
    expect(expected(exact).method).toBe(GRID);
    expect(expected(exact).verificationRelativeDifference!).toBeLessThanOrEqual(CATALOGUE_FAST_VERIFICATION_TOLERANCE);
    expect(plain.diagnostics.fast.applied["lens.catalogue"]).toBe(false);
    expect(method(plain)).not.toBe(GRID);
    // Here the grid's electrons round to the exact method's samples.
    expect(Array.from(exact.image.samples)).toEqual(Array.from(plain.image.samples));
    expect(exact.assumptions.find((a) => a.id === "fast.lens.catalogue")!.explanation).toContain("each spot takes its own grid kernel (#907)");
  }, scaledTimeout(180_000));

  it("#825: a one-spot point-splitting filter (0.4 site in x) takes the fast method within the run-time check (768 × 512, a region)", async () => {
    const W = 768, pitch = 36000 / W;
    const r = await simulateCapture(fullFrame("pv-50-1.8", 1.8, W, { preset: "checkerboard", squaresAcross: 3 }, {
      fast: true, sensor: { pixelPitchMicrometers: pitch, spectralStepNanometers: 50, antiAliasing: { kind: "point-splitting", components: [{ offsetMicrometers: { x: 0.4 * pitch, y: 0 }, normalizedWeight: 1 }] } }
    }, { x: 240, y: 100, width: 32, height: 32 }));
    expect(r.diagnostics.fast.applied["lens.catalogue"]).toBe(true);
    expect(expected(r).method).toBe(GRID);
    expect(expected(r).verificationRelativeDifference!).toBeLessThanOrEqual(CATALOGUE_FAST_VERIFICATION_TOLERANCE);
  }, scaledTimeout(180_000));

  it("#826: lens.catalogue.flare with the four-spot filter renders on fast and exact requests", async () => {
    for (const fast of [true, false]) {
      const request = (flare: boolean): SimulateCaptureOptions => ({ ...fullFrame("pv-50-1.8", 8, 48, star, { fast, sensor: { ...fourSpot(48), spectralStepNanometers: 80 } }),
        lens: { catalogue: { kind: "pv-50-1.8", flare }, fNumber: 8 } });
      const [flared, plain] = [await simulateCapture(request(true)), await simulateCapture(request(false))];
      expect(Array.from(flared.image.samples), "fast " + fast).not.toEqual(Array.from(plain.image.samples));
    }
    // #907: an exact request with flare and lens.catalogue.fast keeps each spot's exact kernels (no grid kernel per spot with the veil).
    const exactFlare = (catalogueFast: boolean): SimulateCaptureOptions => ({ ...fullFrame("pv-50-1.8", 8, 48, star, { fast: false, sensor: { ...fourSpot(48), spectralStepNanometers: 80 } }),
      lens: { catalogue: { kind: "pv-50-1.8", flare: true, fast: catalogueFast }, fNumber: 8 } });
    const [grid, exact] = [await simulateCapture(exactFlare(true)), await simulateCapture(exactFlare(false))];
    expect(grid.diagnostics.fast.applied["lens.catalogue"]).toBe(false);
    expect(Array.from(grid.image.samples)).toEqual(Array.from(exact.image.samples));
  }, scaledTimeout(180_000));

  it("#855: an exact request whose grid is over the edge check's tolerance takes the exact chain", async () => {
    // PV 50 1.8 at lateralColorFraction 0.001 forced to 4 cells through the test hook: over (measured 1.38e-3 at the signal's level).
    const request = (catalogueFast: boolean): SimulateCaptureOptions => ({ ...fullFrame("pv-50-1.8", 1.8, 768, { preset: "checkerboard", squaresAcross: 256, darkReflectance: 0.05, lightReflectance: 0.6 },
      { fast: false, subjectDistanceM: 3 }, { x: 0, y: 0, width: 16, height: 16 }),
      lens: { catalogue: { kind: "pv-50-1.8", values: { lateralColorFraction: 0.001 }, fast: catalogueFast }, fNumber: 1.8 } } as SimulateCaptureOptions);
    let forced = 0;
    setCatalogueLensSignalTestHook({ onInput: (input) => { if (!input.exactKernels) { (input as { gridSubdivisions: number }).gridSubdivisions = 4; forced++; } } });
    const coarse = await simulateCapture(request(true));
    setCatalogueLensSignalTestHook(undefined);
    expect(forced).toBeGreaterThan(0);
    expect(coarse.diagnostics.fast.applied["lens.catalogue"]).toBe(false);
    expect(method(coarse)).not.toBe(GRID);
    expect(Array.from(coarse.image.samples)).toEqual(Array.from((await simulateCapture(request(false))).image.samples));
  }, scaledTimeout(180_000));
});
