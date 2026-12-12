// SPDX-License-Identifier: Apache-2.0
/**
 * #855: the field grid of an exact request (`fast: false` with `lens.catalogue.fast`) against each site's exact kernels, at every site
 * of the parts where whole-frame runs put the largest difference (docs/LENS_CATALOGUE.md, "Accuracy against the exact method"). The
 * bound: at every site at most 1e-3 of the peak P of the sites read, hence at most 0.5 % of a site's own value at the sites at or
 * above 0.2 × P.
 */
import { loadavg } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GENERIC_LENS_CATALOGUE, resolveGenericLensRecord, resolveSensorProfile, type SimulateCaptureOptions } from "../src/index.js";
import { CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS, catalogueFastGridAxes, createCatalogueLensSignal, loadCatalogueExactGrid, setCatalogueLensSignalTestHook,
  type CatalogueLensSignalInput } from "../src/facade/catalogue-lens-signal.js";
import { catalogueExactGrid, catalogueKinkLines } from "../src/facade/catalogue-lens-grid-exact.js";
import { resolveLensSampledPsfKernel } from "../src/optics/lens-psf-profile.js";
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

describe("#855 C0.3: the kernel check's figure (reported)", () => {
  const report = (input: CatalogueLensSignalInput): NonNullable<ReturnType<typeof createCatalogueLensSignal>["grid"]["exact"]> => createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid }).grid.exact!;
  it("reports a larger figure for a 4-cell grid than for the 20-cell grid with kink lines (PV 50 1.8 wide open, 768 × 512)", async () => {
    const input = await catalogueSignalInput(exactRequest("pv-50-1.8", 1.8, 768, SCENES.fine));
    const own = report(input), coarse = report({ ...input, gridSubdivisions: 4 });
    // Measured December 12, 2026: 2.83e-4 and 3.85e-3.
    expect(own.value.kernelDifference).toBeLessThan(5e-4);
    expect(coarse.value.kernelDifference).toBeGreaterThan(2e-3);
    expect(coarse.text).toContain("kernelDifference");
  }, scaledTimeout(120_000));

  it("gives a region the whole frame's figure (it reads no scene)", async () => {
    const region = exactRequest("pv-24-1.8", 1.8, 384, SCENES.check64), whole = { ...region, output: { ...region.output, region: { x: 0, y: 0, width: 384, height: 256 } } };
    const moved = { ...region, scene: SCENES.fine, output: { ...region.output, region: { x: 200, y: 120, width: 16, height: 16 } } } as SimulateCaptureOptions;
    const figures = [];
    for (const options of [region, whole, moved]) figures.push(report(await catalogueSignalInput(options)).value);
    expect(figures[1]).toEqual(figures[0]);
    expect(figures[2]).toEqual(figures[0]);
  }, scaledTimeout(120_000));
});

describe("#855: the exact-grid chunk loads on demand", () => {
  it("loadCatalogueExactGrid returns the chunk's catalogueExactGrid", async () => {
    expect((await loadCatalogueExactGrid()).catalogueExactGrid).toBe(catalogueExactGrid);
  });
});

/**
 * #855 C0.2b/C0.3: the recorded measurement (opt-in: PHOTIVRA_EXACT_GRID_MEASURE=1; it does not run in the suite). Every site of whole
 * 768-wide frames (and of 300 × 300 blocks of 6000 × 4000 frames), "fine" and check64, the exact requests' grid with the kink lines
 * against each site's exact kernels; one line per case, then the largest figures. PHOTIVRA_EXACT_GRID_MEASURE names the groups to run
 * ("1" or "all": every group; else a comma list of lenses, values, step20, blocks6000).
 */
/**
 * C0.3's reference: at every site of the frame, per spectral node, the L1 difference between the bilinear blend of the four grid kernels
 * around the site and the kernel resolved at the site, as a share of the latter's sum; the largest.
 */
function siteKernelDifference(input: CatalogueLensSignalInput, axes: { x: readonly number[]; y: readonly number[] }): number {
  const W = input.nativeWidth, H = input.nativeHeight, mm = input.pitch / 1000, wl = input.wavelengthsNm, GX = axes.x.length, cache = new Map<number, (readonly number[])[]>();
  const resolve = (x: number, y: number): (readonly number[])[] => wl.map((nm) => resolveLensSampledPsfKernel({ ...input.psf, wavelengthNm: nm, fieldPointMm: { x, y } }).normalizedIntensity);
  const at = (i: number, j: number): (readonly number[])[] => { let t = cache.get(j * GX + i); if (!t) { t = resolve(axes.x[i]!, axes.y[j]!); cache.set(j * GX + i, t); } return t; };
  const cell = (axis: readonly number[], v: number): [number, number] => {
    let lo = 0, hi = axis.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (axis[mid]! <= v) lo = mid; else hi = mid - 1; }
    return [lo, Math.min(1, Math.max(0, (v - axis[lo]!) / (axis[lo + 1]! - axis[lo]!)))];
  };
  let worst = 0;
  for (let y = 0; y < H; y++) {
    const fy = -(y + 0.5 - H / 2) * mm, [j, v] = cell(axes.y, fy);
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5 - W / 2) * mm, [i, u] = cell(axes.x, fx), e = resolve(fx, fy), a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
      for (let n = 0; n < wl.length; n++) {
        const E = e[n]!, A = a[n]!, B = b[n]!, C = c[n]!, D = d[n]!;
        let difference = 0, sum = 0;
        for (let k = 0; k < E.length; k++) { difference += Math.abs((1 - v) * ((1 - u) * A[k]! + u * B[k]!) + v * ((1 - u) * C[k]! + u * D[k]!) - E[k]!); sum += E[k]!; }
        worst = Math.max(worst, difference / sum);
      }
    }
  }
  return worst;
}

describe.runIf(MEASURE)("#855: the recorded measurement of the exact requests' grid", () => {
  it("every site, whole frames", async () => {
    const groups = MEASURE === "1" || MEASURE === "all" ? ["kernels", "lenses", "values", "step20", "blocks6000"] : MEASURE!.split(",");
    // C0.3: the reported kernel difference against the largest over every site of the frame, on the exact requests' grid with the kink
    // lines and on the same request's grid forced to 4 cells.
    if (groups.includes("kernels")) for (const [lensId, N, values, distance] of [["pv-50-1.8", 1.8, undefined, 3], ["pv-50-1.8", 1.8, { lateralColorFraction: 0.001 }, 3],
      ["pv-15-2.8-fisheye-pro", 2.8, undefined, 3], ["pv-800-9", 9, undefined, 20]] as const) for (const cells of [CATALOGUE_FAST_GRID_EXACT_SUBDIVISIONS, 4]) {
      const t0 = performance.now(), input = { ...await catalogueSignalInput(exactRequest(lensId, N, 768, SCENES.fine, values, distance)), gridSubdivisions: cells };
      const axes = catalogueKinkLines(input.psf, input.wavelengthsNm, catalogueFastGridAxes(input.psf, cells));
      const reported = createCatalogueLensSignal({ ...input, exactGrid: catalogueExactGrid }).grid.exact!.value.kernelDifference, everySite = siteKernelDifference(input, axes);
      console.log(`MEASURE kernels ${lensId} f/${N} ${values ? "lateralColorFraction 0.001" : "own"}, ${cells} cells with kink lines (${axes.x.length} × ${axes.y.length}): reported ${reported.toExponential(3)}, ` +
        `every site ${everySite.toExponential(3)}, ratio ${(everySite / reported).toFixed(2)} (${((performance.now() - t0) / 1000).toFixed(1)} s, load ${loadavg()[0]!.toFixed(1)})`);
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
    let worst = { ofPeak: 0, relative: 0, kernel: 0, name: "" };
    for (const c of cases) {
      const t0 = performance.now(), inputs: CatalogueLensSignalInput[] = [];
      for (const scene of Object.values(SCENES)) inputs.push(await catalogueSignalInput(c.options(scene)));
      // The exact kernels do not depend on the scene: the second chart's exact pass reads them from the memo (MEASURE's mock).
      const sites = partSites(c.parts ?? [{ x0: 0, y0: 0, x1: 1 << 20, y1: 1 << 20 }], inputs[0]!.nativeWidth, inputs[0]!.nativeHeight);
      const exact = exactValuesTogether(inputs, sites);
      Object.keys(SCENES).forEach((scene, k) => {
        const d = gridDifference(inputs[k]!, sites, exact[k]!, 0.2, { exactGrid: catalogueExactGrid }), report = createCatalogueLensSignal({ ...inputs[k]!, exactGrid: catalogueExactGrid }).grid.exact!.value;
        console.log(`MEASURE ${describeDifference(c.name + " " + scene, d)}; kink lines ${report.kinkLines}, kernel difference ${report.kernelDifference.toExponential(3)}`);
        if (d.ofPeak > worst.ofPeak) worst = { ...worst, ofPeak: d.ofPeak, name: c.name + " " + scene };
        worst.relative = Math.max(worst.relative, d.relative); worst.kernel = Math.max(worst.kernel, report.kernelDifference);
      });
      console.log(`MEASURE time ${c.name}: ${((performance.now() - t0) / 1000).toFixed(1)} s, load ${loadavg()[0]!.toFixed(1)}`);
    }
    console.log(`MEASURE largest: of peak ${worst.ofPeak.toExponential(2)} (${worst.name}), own value from the floor ${(worst.relative * 100).toFixed(3)} %, kernel difference ${worst.kernel.toExponential(3)}`);
  }, 86_400_000);
});
