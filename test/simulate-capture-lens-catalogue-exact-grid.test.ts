// SPDX-License-Identifier: Apache-2.0
/**
 * #855: the field grid of an exact request (`fast: false` with `lens.catalogue.fast`) against each site's exact kernels, at every site
 * of the parts where whole-frame runs put the largest difference (docs/LENS_CATALOGUE.md, "Accuracy against the exact method"). The
 * bound: at every site at most 1e-3 of the peak P of the sites read, hence at most 0.5 % of a site's own value at the sites at or
 * above 0.2 × P.
 */
import { loadavg } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRepresentativeLightSourceIlluminant, GENERIC_LENS_CATALOGUE, resolveGenericLensRecord, resolveSensorProfile, type SimulateCaptureOptions } from "../src/index.js";
import { CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS, catalogueFastGridAxes, createCatalogueLensSignal, loadCatalogueExactGrid, setCatalogueLensSignalTestHook,
  type CatalogueLensSignalInput } from "../src/facade/catalogue-lens-signal.js";
import { CATALOGUE_EXACT_GRID_TOLERANCE, catalogueEdgeDifference, catalogueExactGrid, catalogueKinkLines } from "../src/facade/catalogue-lens-grid-exact.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { catalogueSignalInput, describeDifference, exactValues, exactValuesTogether, gridDifference, partSites, type SitePart } from "./helpers/catalogue-grid-bound.js";

/** The recorded measurement's switch (see its describe block); unset, the suite runs as usual. */
const MEASURE = process.env.PHOTIVRA_EXACT_GRID_MEASURE;
// The recorded measurement only: the exact kernels do not depend on the scene, so the second chart's exact pass reads each site's kernels from
// a small memo of the last ones resolved (the two inputs of one case build equal profiles). Without MEASURE the module is the real one.
vi.mock("../src/optics/lens-psf-profile.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/optics/lens-psf-profile.js")>();
  if (!process.env.PHOTIVRA_EXACT_GRID_MEASURE) return original;
  const memo = new Map<string, ReturnType<typeof original.resolveLensSampledPsfKernel>>();
  return { ...original, resolveLensSampledPsfKernel: (input: Parameters<typeof original.resolveLensSampledPsfKernel>[0]): ReturnType<typeof original.resolveLensSampledPsfKernel> => {
    const key = [input.fieldPointMm.x, input.fieldPointMm.y, input.wavelengthNm, input.apertureFNumber, input.focalLengthMm, input.signedDefocusImagePlaneMicrometers, JSON.stringify(input.focus), input.profile.profileId, input.profile.axes.fieldXmm.join(","),
      input.profile.nodes.length, input.profile.nodes[0]!.kernel.widthSamples].join(":");
    let kernel = memo.get(key);
    if (!kernel) { kernel = original.resolveLensSampledPsfKernel(input); if (memo.size > 512) memo.clear(); memo.set(key, kernel); }
    return kernel;
  } };
});

afterEach(() => setCatalogueLensSignalTestHook(undefined));

const SCENES = {
  fine: { preset: "checkerboard" as const, squaresAcross: 256, darkReflectance: 0.05, lightReflectance: 0.6 },
  check64: { preset: "checkerboard" as const, squaresAcross: 64, darkReflectance: 0.02, lightReflectance: 0.9 }
};
/** A full frame (36 × 24 mm) W pixels wide, an exact request with the lens's field grid; a 16 × 16 region renders it (the grid's input is the frame's). */
function exactRequest(lensId: string, fNumber: number, W: number, scene: SimulateCaptureOptions["scene"], values?: Record<string, number>, subjectDistanceM = 3): SimulateCaptureOptions {
  return { scene, subjectDistanceM, fast: false, output: { width: W, height: W * 2 / 3, format: "srgb-16", maximumPixels: 2 ** 27, region: { x: 0, y: 0, width: 16, height: 16 } },
    sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 50 }, lens: { catalogue: { kind: lensId, ...(values ? { values } : {}), fast: true }, fNumber } as never,
    exposure: { mode: "manual", shutterSeconds: (fNumber / 8) ** 2 / 125, iso: 100 } };
}
/** Native columns 560 to 612 and rows 100 to 140 of a 768 × 512 frame: the lines where the 2.30.0 grid's largest differences lay. */
const PARTS_768: SitePart[] = [{ x0: 560, y0: 0, x1: 613, y1: 1 << 20 }, { x0: 0, y0: 100, x1: 1 << 20, y1: 141 }];

/** The capture's own grid (20 cells) and, with the exact-grid chunk the capture passes on an exact request, the grid with the kink lines. */
async function bound(name: string, options: SimulateCaptureOptions, parts: SitePart[]): Promise<void> {
  const input = await catalogueSignalInput(options), sites = partSites(parts, input.nativeWidth, input.nativeHeight), exact = exactValues(input, sites);
  for (const [grid, change] of [["", {}], [", kink lines", { exactGrid: catalogueExactGrid }]] as const) {
    const d = gridDifference(input, sites, exact, 0.2, change);
    console.log(describeDifference(name + grid, d));
    expect(d.ofPeak, name + grid).toBeLessThanOrEqual(1e-3);
    expect(d.relative, name + grid).toBeLessThanOrEqual(0.005);
  }
  // C0.3: no case of the bound is over the edge check's tolerance.
  const check = createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid }).grid.exact!;
  expect(check.over, name).toBe(false);
  expect(check.value.edgeDifference, name).toBeLessThanOrEqual(CATALOGUE_EXACT_GRID_TOLERANCE);
}

describe("#855: the exact requests' field grid holds 1e-3 of the peak at every site of the stated parts", () => {
  for (const fNumber of [1.8, 4]) it(`PV 50 1.8 at f/${fNumber}, lateralColorFraction 0.0008, 0.0009 and 0.001, both charts`, async () => {
    for (const value of [0.0008, 0.0009, 0.001]) for (const [scene, chart] of Object.entries(SCENES))
      await bound(`pv-50-1.8 f/${fNumber} lateralColorFraction ${value} ${scene}`, exactRequest("pv-50-1.8", fNumber, 768, chart, { lateralColorFraction: value }), PARTS_768);
  }, scaledTimeout(300_000));

  it("PV 800 9 at f/9 and PV 20 2 at f/2, their own values, both charts", async () => {
    for (const [lensId, fNumber, distance] of [["pv-800-9", 9, 20], ["pv-20-2", 2, 3]] as const) for (const [scene, chart] of Object.entries(SCENES))
      await bound(`${lensId} f/${fNumber} own values ${scene}`, exactRequest(lensId, fNumber, 768, chart, undefined, distance), PARTS_768);
  }, scaledTimeout(300_000));
});

describe("#855: grid lines at the kinks (catalogue-lens-grid-exact.ts)", () => {
  it("puts a line at each kink predicted for PV 50 1.8 at lateralColorFraction 0.001, keeps every regular line, and adds none without spectral nodes", async () => {
    const input = await catalogueSignalInput(exactRequest("pv-50-1.8", 1.8, 768, SCENES.fine, { lateralColorFraction: 0.001 }));
    expect(input.gridSubdivisions).toBe(CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS);
    const regular = catalogueFastGridAxes(input.psf, input.gridSubdivisions), lines = catalogueKinkLines(input.psf, input.wavelengthsNm, regular);
    const x = input.psf.profile.axes.fieldXmm, near = (x[x.length - 1]! - x[0]!) * 1e-3;
    // The kinks found in the exact kernel's second difference along x at y = −6.117 mm (455, 555, 755 and 405 nm; December 12, 2026).
    for (const mm of [9.376, 9.882, 10.301, 10.879]) expect(Math.min(...lines.x.map((v) => Math.abs(v - mm))), mm + " mm").toBeLessThan(near);
    for (const axis of ["x", "y"] as const) {
      for (const v of regular[axis]) expect(lines[axis]).toContain(v);
      expect(lines[axis].length, axis).toBeGreaterThan(regular[axis].length);
      for (let i = 1; i < lines[axis].length; i++) expect(lines[axis][i]!, axis).toBeGreaterThan(lines[axis][i - 1]!);
    }
    expect(catalogueKinkLines(input.psf, [], regular)).toEqual(regular);
    // A spectral node on a profile wavelength has its kinks on the field nodes: no line.
    expect(catalogueKinkLines(input.psf, input.psf.profile.axes.wavelengthNm, regular)).toEqual(regular);
  }, scaledTimeout(120_000));

  it("reads the profile, not the id: a record copied from PV 50 1.8 with a new id gets the same exact grid and report", async () => {
    const own = resolveGenericLensRecord("pv-50-1.8"), request = exactRequest("pv-50-1.8", 1.8, 768, SCENES.fine, { lateralColorFraction: 0.001 });
    const copied = { ...request, lens: { catalogue: { record: { ...own, lensId: "my-50", name: "My 50", values: { ...own.values, lateralColorFraction: 0.001 } }, fast: true }, fNumber: 1.8 } } as SimulateCaptureOptions;
    const [a, b] = [await catalogueSignalInput(request), await catalogueSignalInput(copied)];
    const grid = (input: CatalogueLensSignalInput): ReturnType<typeof createCatalogueLensSignal>["grid"] => createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid }).grid;
    const ga = grid(a), gb = grid(b);
    expect(gb.columns).toBe(ga.columns);
    expect(gb.rows).toBe(ga.rows);
    expect(gb.exact!.value).toEqual(ga.exact!.value);
    expect(catalogueKinkLines(b.psf, b.wavelengthsNm, catalogueFastGridAxes(b.psf, b.gridSubdivisions))).toEqual(catalogueKinkLines(a.psf, a.wavelengthsNm, catalogueFastGridAxes(a.psf, a.gridSubdivisions)));
  }, scaledTimeout(120_000));
});

describe("#855 C0.3: the edge check", () => {
  const report = (input: CatalogueLensSignalInput): NonNullable<ReturnType<typeof createCatalogueLensSignal>["grid"]["exact"]> => createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid }).grid.exact!;
  /** The scene with its white radiance kept at spectral node n only (n < 0: unchanged). */
  const lightAt = (input: CatalogueLensSignalInput, n: number): CatalogueLensSignalInput =>
    ({ ...input, scene: { ...input.scene, whiteRadiance: Float64Array.from(input.scene.whiteRadiance, (w, m) => (n < 0 || m === n ? w : 0)) } });

  it("takes the largest rectangle sum from the kernel's first tap per channel and node, weighted by each of the scene's spectra", () => {
    // One cell, 3 × 3 taps, two spectral nodes; the cell's four corners share one kernel, so the blend at the center is that kernel. In
    // channel 0 at node 0 the blend exceeds the resolved kernel by 0.1 at the first tap and falls short by 0.1 at the last: every rectangle
    // from the first tap that leaves out the last tap sums to 0.1, the whole kernel to 0 (its L1 difference is 0.2). All else is equal.
    const taps = 9, nodes = 2, resolved = new Float64Array(3 * taps * nodes), blend = new Float64Array(3 * taps * nodes);
    for (let c = 0; c < 3; c++) for (let tap = 0; tap < taps; tap++) for (let n = 0; n < nodes; n++) resolved[(c * taps + tap) * nodes + n] = blend[(c * taps + tap) * nodes + n] = 1 / taps;
    blend[0] = 1 / taps + 0.1; blend[(taps - 1) * nodes] = 1 / taps - 0.1;
    const fold = (x: number): Float64Array => (x === 0 ? resolved : blend);
    const input = (white: number[], materials: CatalogueLensSignalInput["scene"]["materials"] = [{ neutral: 0.5 }]): Parameters<typeof catalogueEdgeDifference>[0] =>
      ({ nativeWidth: 20, nativeHeight: 20, pitch: 100, wavelengthsNm: [450, 550], psf: { profile: { nodes: [{ kernel: { widthSamples: 3 } }] } } as never,
        scene: { kind: "materials", materialAt: () => 0, materials, whiteRadiance: Float64Array.from(white) } });
    const figure = (white: number[], materials?: CatalogueLensSignalInput["scene"]["materials"]): number => catalogueEdgeDifference(input(white, materials), [-1, 1], [-1, 1], fold);
    // Broadband light: 0.1 of node 0's signal over both nodes' signal. Light at node 0 alone gives that node's figure; at node 1 alone, 0.
    expect(figure([1, 1])).toBeCloseTo(0.05, 12);
    expect(figure([1, 0])).toBeCloseTo(0.1, 12);
    expect(figure([0, 1])).toBe(0);
    // A material with its own spectrum counts as well as the illuminant; a neutral one is the illuminant's to a factor.
    expect(figure([0, 1], [{ neutral: 0.2 }, { radiance: Float64Array.from([3, 0]) }])).toBeCloseTo(0.1, 12);
    expect(figure([0, 1], [{ neutral: 0.2 }, { neutral: 0.9 }])).toBe(0);
  });

  it("is over the tolerance on coarse grids whose sites are over the bound, and follows the bound, not the cell count (768 × 512)", async () => {
    // Forced to 4 cells, with the kink lines (measured December 12, 2026; their sites read over 1e-3 of the peak where marked).
    const figure = async (lensId: string, fNumber: number, values: Record<string, number> | undefined, distance: number): Promise<ReturnType<typeof report>> =>
      report({ ...await catalogueSignalInput(exactRequest(lensId, fNumber, 768, SCENES.fine, values, distance)), gridSubdivisions: 4 });
    for (const [lensId, fNumber, values, distance, measured] of [["pv-50-1.8", 1.8, { lateralColorFraction: 0.001 }, 3, 1.38e-3], ["pv-50-1.8", 4, { lateralColorFraction: 0.001 }, 3, 1.32e-3],
      ["pv-800-9", 9, undefined, 20, 2.63e-3 /* sites 1.72e-3 */]] as const) {
      const r = await figure(lensId, fNumber, values, distance), name = `${lensId} f/${fNumber}`;
      console.log(`edge check, ${name}, 4 cells: ${r.value.edgeDifference.toExponential(3)}`);
      expect(r.over, name).toBe(true);
      expect(r.value.edgeDifference, name).toBeGreaterThan(CATALOGUE_EXACT_GRID_TOLERANCE);
      expect(r.value.edgeDifference / measured, name).toBeCloseTo(1, 1);
      expect(r.value.tolerance).toBe(CATALOGUE_EXACT_GRID_TOLERANCE);
      expect(r.text).toContain("edgeDifference");
    }
    // PV 50 1.8 at its own values on 4 cells: not over (measured 7.71e-4), and its sites are inside the bound (3.65e-4 over the whole
    // frame; here the parts of the suite's bound).
    const input = { ...await catalogueSignalInput(exactRequest("pv-50-1.8", 1.8, 768, SCENES.fine)), gridSubdivisions: 4 }, r = report(input);
    console.log(`edge check, pv-50-1.8 f/1.8 own, 4 cells: ${r.value.edgeDifference.toExponential(3)}`);
    expect(r.over).toBe(false);
    expect(r.value.edgeDifference).toBeGreaterThan(5e-4);
    const sites = partSites(PARTS_768, input.nativeWidth, input.nativeHeight), d = gridDifference(input, sites, exactValues(input, sites), 0.2, { exactGrid: catalogueExactGrid });
    console.log(describeDifference("pv-50-1.8 f/1.8 own, 4 cells with kink lines", d));
    expect(d.ofPeak).toBeLessThanOrEqual(1e-3);
    expect(d.ofPeak).toBeLessThan(r.value.edgeDifference);
  }, scaledTimeout(300_000));

  it("gives a region, the whole frame and the same materials in another layout one figure (it reads no scene geometry)", async () => {
    const region = exactRequest("pv-24-1.8", 1.8, 384, SCENES.check64), whole = { ...region, output: { ...region.output, region: { x: 0, y: 0, width: 384, height: 256 } } };
    const moved = { ...region, scene: { ...SCENES.check64, squaresAcross: 24 }, output: { ...region.output, region: { x: 200, y: 120, width: 16, height: 16 } } } as SimulateCaptureOptions;
    const figures = [];
    for (const options of [region, whole, moved]) figures.push(report(await catalogueSignalInput(options)).value);
    expect(figures[1]).toEqual(figures[0]);
    expect(figures[2]).toEqual(figures[0]);
  }, scaledTimeout(120_000));

  it("reads the light: PV 50 1.8 at lateralColorFraction 0.001 on 6000 × 4000 is inside under the request's light and over with it at 405 nm only", async () => {
    const input = await catalogueSignalInput(exactRequest("pv-50-1.8", 1.8, 6000, SCENES.fine, { lateralColorFraction: 0.001 }));
    expect(input.wavelengthsNm[0]).toBe(405);
    const broadband = report(input), narrow = report(lightAt(input, 0));
    // Measured December 12, 2026: 5.30e-4 and 1.81e-3 (the sites of a 300 × 300 block: 1.88e-4 and 1.12e-3 of the peak).
    console.log(`edge check, 6000 × 4000: ${broadband.value.edgeDifference.toExponential(3)}, at 405 nm only ${narrow.value.edgeDifference.toExponential(3)}`);
    expect(broadband.over).toBe(false);
    expect(narrow.over).toBe(true);
    expect(narrow.value.edgeDifference / 1.81e-3).toBeCloseTo(1, 1);
    // The memo keeps one figure per light: the request's light again reads its own figure.
    expect(report(input).value).toEqual(broadband.value);
  }, scaledTimeout(300_000));
});

describe("#855: the exact-grid chunk loads on demand", () => {
  it("loadCatalogueExactGrid returns the chunk's catalogueExactGrid", async () => {
    expect((await loadCatalogueExactGrid()).catalogueExactGrid).toBe(catalogueExactGrid);
  });
});

/**
 * #855 C0.2b/C0.3: the recorded measurement (opt-in: PHOTIVRA_EXACT_GRID_MEASURE=1; it does not run in the suite). Every site of whole
 * 768-wide frames (and of 300 × 300 blocks of 6000 × 4000 frames), "fine" and check64, the exact requests' grid with the kink lines
 * against each site's exact kernels, with the edge check's figure beside it; one line per case, then the largest figures. PHOTIVRA_EXACT_GRID_MEASURE
 * names the groups to run ("1" or "all": every group; else a comma list of coarse, lenses, values, step20, blocks6000).
 */
describe.runIf(MEASURE)("#855: the recorded measurement of the exact requests' grid", () => {
  it("every site, whole frames", async () => {
    const groups = MEASURE === "1" || MEASURE === "all" ? ["coarse", "lights", "lenses", "values", "step20", "blocks6000"] : MEASURE!.split(",");
    // C0.3: the edge check against every site on coarse grids: 20, 10 and 4 cells with the kink lines, and 10 and 4 without them (the 2.30.0
    // exact grid and the fast grid); "fine", check64, and "fine" with the light kept at the first, a middle and the last spectral node.
    // Whole 768 × 512 frames; for 6000 × 4000, the block that holds the largest difference of the 20-cell grid.
    if (groups.includes("coarse")) for (const [lensId, N, values, W, distance, parts] of [["pv-50-1.8", 1.8, undefined, 768, 3, undefined],
      ["pv-50-1.8", 4, { lateralColorFraction: 0.001 }, 768, 3, undefined], ["pv-15-2.8-fisheye-pro", 2.8, undefined, 768, 3, undefined], ["pv-800-9", 9, undefined, 768, 20, undefined],
      ["pv-20-2", 2, undefined, 768, 3, undefined], ["pv-50-1.8", 1.8, { lateralColorFraction: 0.001 }, 6000, 3, [{ x0: 5670, y0: 0, x1: 5970, y1: 270 }]],
      ["pv-50-1.8", 1.8, undefined, 6000, 3, [{ x0: 4400, y0: 817, x1: 4700, y1: 1117 }]]] as const) {
      const t0 = performance.now(), name = `${lensId} f/${N} ${values ? "lateralColorFraction 0.001" : "own"} ${W}`, inputs: CatalogueLensSignalInput[] = [];
      for (const scene of Object.values(SCENES)) inputs.push(await catalogueSignalInput(exactRequest(lensId, N, W, scene, values, distance)));
      const base = inputs[0]!, last = base.wavelengthsNm.length - 1, names = ["fine", "check64"];
      for (const n of [0, Math.floor(last / 2), last]) {
        inputs.push({ ...base, scene: { ...base.scene, whiteRadiance: Float64Array.from(base.scene.whiteRadiance, (w, m) => (m === n ? w : 0)) } });
        names.push(`fine at ${base.wavelengthsNm[n]} nm`);
      }
      const sites = partSites(parts ?? [{ x0: 0, y0: 0, x1: 1 << 20, y1: 1 << 20 }], base.nativeWidth, base.nativeHeight), exact = exactValuesTogether(inputs, sites);
      for (const [grid, cells, kinks] of [["20 k", 20, true], ["10 k", 10, true], ["4 k", 4, true], ["10", 10, false], ["4", 4, false]] as const) {
        // The variant's axes; the figure is the chunk's catalogueEdgeDifference on them, under each light.
        const variant: CatalogueLensSignalInput["exactGrid"] = (regular, input, fold) => {
          const axes = kinks ? catalogueKinkLines(input.psf, input.wavelengthsNm, regular) : regular;
          return { ...axes, exact: { value: { kinkLines: 0, edgeDifference: catalogueEdgeDifference(input, axes.x, axes.y, fold), tolerance: CATALOGUE_EXACT_GRID_TOLERANCE }, over: false, text: "" } };
        };
        const line = inputs.map((input, k) => {
          const d = gridDifference(input, sites, exact[k]!, 0.2, { gridSubdivisions: cells, exactGrid: variant }), figure = createCatalogueLensSignal({ ...input, gridSubdivisions: cells, exactGrid: variant }).grid.exact!.value.edgeDifference;
          return `${names[k]} ${figure.toExponential(2)} / ${d.ofPeak.toExponential(2)}${figure > CATALOGUE_EXACT_GRID_TOLERANCE ? " over" : ""}${d.ofPeak > 1e-3 ? " sites-over" : ""}`;
        });
        console.log(`MEASURE coarse ${name} | ${grid} | edgeDifference / sites of peak: ${line.join(", ")}`);
      }
      console.log(`MEASURE time coarse ${name}: ${((performance.now() - t0) / 1000).toFixed(1)} s, load ${loadavg()[0]!.toFixed(1)}`);
    }
    // The fast requests' 4-cell grid under the built-in lights and narrow ones given through `illuminant` (kind "spectrum"; a Gaussian of
    // the stated half width): whole 768 × 512 frames of "fine", every site, against each site's exact kernels.
    if (groups.includes("lights")) {
      const narrow = (nm: number, width: number): unknown => ({ kind: "spectrum", label: `narrow ${nm} nm`, spectrum: { kind: "function",
        wavelengthRangeNanometers: { minimum: 380, maximum: 780 }, evaluate: (v: number) => Math.exp(-(((v - nm) / width) ** 2)) } });
      const lights: [string, unknown][] = [["default", undefined], ["cie-a", "cie-a"],
        ["tri-phosphor fluorescent 4000 K", createRepresentativeLightSourceIlluminant({ sourceId: "tri-phosphor-fluorescent-4000k" })],
        ["white LED low rendering 4000 K", createRepresentativeLightSourceIlluminant({ sourceId: "white-led-low-rendering-4000k" })],
        ["405 nm, 4 nm", narrow(405, 4)], ["455 nm, 15 nm", narrow(455, 15)], ["555 nm, 4 nm", narrow(555, 4)]];
      for (const [lensId, N, values, distance] of [["pv-800-9", 9, undefined, 20], ["pv-20-2", 2, undefined, 3], ["pv-50-1.8", 4, { lateralColorFraction: 0.001 }, 3]] as const) {
        const t0 = performance.now(), inputs: CatalogueLensSignalInput[] = [];
        for (const [, light] of lights) inputs.push(await catalogueSignalInput({ ...exactRequest(lensId, N, 768, SCENES.fine, values, distance), fast: true, ...(light ? { illuminant: light as never } : {}) }));
        const sites = partSites([{ x0: 0, y0: 0, x1: 1 << 20, y1: 1 << 20 }], inputs[0]!.nativeWidth, inputs[0]!.nativeHeight), exact = exactValuesTogether(inputs, sites);
        lights.forEach(([light], k) => console.log(`MEASURE lights ${describeDifference(`${lensId} f/${N}${values ? " lateralColorFraction 0.001" : ""} fast, ${light}`, gridDifference(inputs[k]!, sites, exact[k]!, 1 / 15))}`));
        console.log(`MEASURE time lights ${lensId}: ${((performance.now() - t0) / 1000).toFixed(1)} s, load ${loadavg()[0]!.toFixed(1)}`);
      }
    }
    const phone = resolveSensorProfile("phone-50mp-stacked");
    type Case = { name: string; options: (scene: SimulateCaptureOptions["scene"]) => SimulateCaptureOptions; parts?: SitePart[] };
    const cases: Case[] = [];
    if (groups.includes("lenses")) for (const entry of GENERIC_LENS_CATALOGUE) {
      const distance = entry.equivalentFocalLengthMm >= 380 ? 20 : 3;
      if (entry.set === "phone") {
        cases.push({ name: `${entry.lensId} f/${entry.widestFNumber} (phone sensor) own`, options: (scene) => ({ ...exactRequest(entry.lensId, entry.widestFNumber, 768, scene, undefined, distance),
          output: { width: 768, height: 576, format: "srgb-16", maximumPixels: 2 ** 27, region: { x: 0, y: 0, width: 16, height: 16 } }, sensor: { profile: phone, spectralStepNanometers: 50 },
          lens: { catalogue: { kind: entry.lensId, fast: true } } as never }) });
        continue;
      }
      for (const N of [...new Set([entry.widestFNumber, Math.max(8, entry.widestFNumber), entry.narrowestFNumber])])
        cases.push({ name: `${entry.lensId} f/${N} own`, options: (scene) => exactRequest(entry.lensId, N, 768, scene, undefined, distance) });
    }
    if (groups.includes("values")) for (const [key, value] of Object.entries({ sphericalWaves: 2, comaWaves: 2, astigmatismWaves: 2, fieldCurvatureWaves: 2, axialColorWaves: 2, lateralColorFraction: 0.001 }))
      for (const N of [1.8, 4]) cases.push({ name: `pv-50-1.8 f/${N} ${key} ${value}`, options: (scene) => exactRequest("pv-50-1.8", N, 768, scene, { [key]: value }) });
    if (groups.includes("step20")) for (const [lensId, N, values] of [["pv-50-1.8", 1.8, undefined], ["pv-50-1.8", 1.8, { lateralColorFraction: 0.001 }], ["pv-800-9", 9, undefined], ["pv-15-2.8-fisheye-pro", 2.8, undefined]] as const)
      cases.push({ name: `${lensId} f/${N} ${values ? "lateralColorFraction 0.001" : "own"}, 20 nm step`, options: (scene) => {
        const o = exactRequest(lensId, N, 768, scene, values, lensId === "pv-800-9" ? 20 : 3);
        return { ...o, sensor: { pixelPitchMicrometers: 36000 / 768 } };
      } });
    if (groups.includes("blocks6000")) for (const [lensId, N, values] of [["pv-50-1.8", 1.8, undefined], ["pv-50-1.8", 1.8, { lateralColorFraction: 0.001 }], ["pv-15-2.8-fisheye-pro", 2.8, undefined], ["pv-800-9", 9, undefined]] as const)
      for (const [cx, cy] of [[4550, 967], [3000, 2000], [3900, 1400], [5820, 120]] as const)
        cases.push({ name: `${lensId} f/${N} ${values ? "lateralColorFraction 0.001" : "own"}, 6000 × 4000, 300 × 300 block at (${cx}, ${cy})`,
          options: (scene) => exactRequest(lensId, N, 6000, scene, values, lensId === "pv-800-9" ? 20 : 3), parts: [{ x0: cx - 150, y0: cy - 150, x1: cx + 150, y1: cy + 150 }] });
    let worst = { ofPeak: 0, relative: 0, edge: 0, name: "" };
    for (const c of cases) {
      const t0 = performance.now(), inputs: CatalogueLensSignalInput[] = [];
      for (const scene of Object.values(SCENES)) inputs.push(await catalogueSignalInput(c.options(scene)));
      // The exact kernels do not depend on the scene: the second chart's exact pass reads them from the memo (MEASURE's mock).
      const sites = partSites(c.parts ?? [{ x0: 0, y0: 0, x1: 1 << 20, y1: 1 << 20 }], inputs[0]!.nativeWidth, inputs[0]!.nativeHeight);
      const exact = exactValuesTogether(inputs, sites);
      Object.keys(SCENES).forEach((scene, k) => {
        const d = gridDifference(inputs[k]!, sites, exact[k]!, 0.2, { exactGrid: catalogueExactGrid }), report = createCatalogueLensSignal({ ...inputs[k]!, exactGrid: catalogueExactGrid }).grid.exact!.value;
        console.log(`MEASURE ${describeDifference(c.name + " " + scene, d)}; kink lines ${report.kinkLines}, edgeDifference ${report.edgeDifference.toExponential(3)}, ` +
          `${(report.edgeDifference / d.ofPeak).toFixed(2)} times the sites`);
        if (d.ofPeak > worst.ofPeak) worst = { ...worst, ofPeak: d.ofPeak, name: c.name + " " + scene };
        worst.relative = Math.max(worst.relative, d.relative); worst.edge = Math.max(worst.edge, report.edgeDifference);
      });
      console.log(`MEASURE time ${c.name}: ${((performance.now() - t0) / 1000).toFixed(1)} s, load ${loadavg()[0]!.toFixed(1)}`);
    }
    if (cases.length > 0) console.log(`MEASURE largest: of peak ${worst.ofPeak.toExponential(2)} (${worst.name}), own value from the floor ${(worst.relative * 100).toFixed(3)} %, edgeDifference ${worst.edge.toExponential(3)}`);
  }, 86_400_000);
});
