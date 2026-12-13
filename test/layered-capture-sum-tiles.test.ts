// SPDX-License-Identifier: Apache-2.0
/**
 * #848 (2.31.0): the layered sum S's tile side per reader. 2.30.0 (#807) cut S's tiles from 32 lattice points a side to 8 for the
 * display view, which reads small clusters of sites; the capture reads whole rows of its region, and at 8 each block of S read the
 * surfaces' radiance tiles over its kernel reach again (a 96 × 72 region at f/2 of the `large` preset focused at 0.633 m (the issue's
 * "tabletop" scene) took 2.1 times 2.29.0's CPU time with the same bits). The capture's and the ideal reference's lattices keep S in
 * the surface tiles' side (`rows`, 2.29.0's), the view keeps 8, and the two give the same bits. A structural guard: the tile sides,
 * not a timing.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prepareDisplayView, prepareLayeredChartScenes, simulateCapture, simulateIdealReference, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import type { LayeredSceneLattice } from "../src/facade/layered-scene-signal.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { fixture, signalInputOf, type SurfaceSpec } from "./helpers/layered-scene-fixtures.js";

type LatticeInput = Parameters<typeof import("../src/facade/layered-scene-signal.js").createLayeredSceneLattice>[0];
const made: { input: LatticeInput; lattice: LayeredSceneLattice }[] = [];
vi.mock("../src/facade/layered-scene-signal.js", async (importOriginal): Promise<typeof import("../src/facade/layered-scene-signal.js")> => {
  const original = await importOriginal<typeof import("../src/facade/layered-scene-signal.js")>();
  return { ...original, createLayeredSceneLattice: (input): LayeredSceneLattice => {
    const lattice = original.createLayeredSceneLattice(input);
    made.push({ input, lattice });
    return lattice;
  } };
});
const { LAYERED_OCCLUSION_SAMPLES, createLayeredSceneLattice, createLayeredSceneSignal } = await import("../src/facade/layered-scene-signal.js");

const scene: LayeredChartScene = { kind: "layered-chart", cards: [
  { distanceM: 1.6, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" }, border: true },
  { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 }, depthLabel: true }],
backPlane: { distanceM: 3, reflectance: 0.5 } };
const options: SimulateCaptureOptions = { scene, subjectDistanceM: 2, lens: { focalLengthMm: 50, fNumber: 4, focusDistanceM: 2 },
  sensor: { pixelPitchMicrometers: 3, spectralStepNanometers: 40 }, output: { width: 96, height: 64, region: { x: 30, y: 18, width: 24, height: 16 } },
  exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } };

describe("layered sum tiles per reader (#848)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("the capture and the ideal reference keep S in the surface tiles' side, the view in tiles of 8, with the same bits", async () => {
    made.length = 0;
    await simulateCapture(options);
    const capture = [...made];
    expect(capture.length).toBeGreaterThan(0);
    for (const { input, lattice } of capture) {
      expect(input.rows).toBe(true);
      expect(lattice.tiles.sum.tile).toBe(lattice.tiles.surfaces.tile);
      expect(lattice.tiles.sum.tile).toBe(32);
    }
    made.length = 0;
    await simulateIdealReference(options);
    expect(made.length).toBeGreaterThan(0);
    for (const { input, lattice } of made) { expect(input.rows).toBe(true); expect(lattice.tiles.sum.tile).toBe(32); }
    made.length = 0;
    await (await prepareDisplayView({ ...options, output: { width: 96, height: 64 } }, { gpu: "off" })).render({ width: 24, height: 16 });
    const view = [...made];
    expect(view.length).toBeGreaterThan(0);
    for (const { input, lattice } of view) { expect(input.rows).toBeFalsy(); expect(lattice.tiles.sum.tile).toBe(8); }

    // The capture's lattice input read with S in tiles of 8: the same bits at every point of the region and its reach.
    const { input, lattice: rows } = capture[0]!, clusters = createLayeredSceneLattice({ ...input, rows: false }), N = rows.nodes;
    const a = new Float64Array(N), b = new Float64Array(N);
    let points = 0;
    for (const frame of rows.groups) if (frame) {
      const group = rows.groupOf(frame.fx, frame.fy), other = clusters.groupOf(frame.fx, frame.fy);
      for (let q = 10; q < 42; q++) for (let p = 22; p < 62; p++) {
        rows.spectrumAt(group, p, q, a);
        clusters.spectrumAt(other, p, q, b);
        for (let n = 0; n < N; n++) if (!Object.is(a[n], b[n])) throw new Error("point " + p + ", " + q + " of group " + group + " differs at node " + n);
        points++;
      }
    }
    expect(points).toBeGreaterThan(1000);
    expect(rows.tiles.sum.tilesComputed).toBeLessThan(clusters.tiles.sum.tilesComputed);
  }, scaledTimeout(120_000));

  it("the capture fills the surface tiles of this region 12 times: a pinned count of its read pattern", async () => {
    // The count is the read pattern's, not a timing: each surface tile the capture's sum reads is filled once while the store holds it and
    // again after it is dropped. At the issue's 96 × 72 region (the `large` preset at 0.633 m, 50 mm at f/2, 6 µm sites) the capture filled
    // 113,012 surface tiles with S in the surface tiles' side and 351,544 with S in tiles of 8 (2.30.0, d9aa1a2): the store dropped tiles
    // and filled them again for each 8 × 8 block. This region is small enough that nothing is dropped, so its count is the tiles the sum
    // reaches: 12 with S in tiles of 32 (2.30.0's tiles of 8 give 10 here). Any change of the read pattern changes the number; a change
    // that is meant updates it with its reason.
    made.length = 0;
    await simulateCapture(options);
    expect(made.length).toBe(1);
    const { lattice } = made[0]!;
    expect(lattice.tiles.surfaces.tilesComputed).toBe(12);
    expect(lattice.tiles.sum.tile).toBe(32);
  }, scaledTimeout(60_000));

  it("with tiles dropped, the capture's read pattern fills fewer surface tiles than tiles of 8 do: a pinned count and a growth guard", async () => {
    // The pinned 12 above is taken at the default capacity, where nothing is dropped, so it does not catch refills coming back: at that
    // size 2.30.0's tiles of 8 fill fewer tiles (10). Refills are what cost the issue's request its time (113,012 surface tiles filled
    // with S in the surface tiles' side against 351,544 with tiles of 8 at its 96 × 72 region). Here the capture's own lattice input is
    // given a capacity of 1 MiB, so the store drops tiles over this small region as it does over the issue's, and the region's rows are
    // read as the first test reads them: S in the surface tiles' side fills 465 surface tiles, fewer than tiles of 8 fill. 464 before
    // #888 (2.31.0), 467 with every block read in bands of 32 lattice rows. #888 reads a block in which every point's kernel fits the
    // store and the block's tiles do not in one band of 2^40 lattice rows, and that band is aligned at lattice row 0: a block whose
    // kernel rows cross row 0 is read in two passes (its kernel rows on lattice rows 0 and up, then those below 0), which is not 2.30.0's
    // order. That gives 465: read in one band without the split at row 0 it is 464, and with every block read in that band it is still
    // 465. The order of the reads decides which tiles the store drops.
    made.length = 0;
    await simulateCapture(options);
    expect(made.length).toBe(1);
    const { input, lattice: capture } = made[0]!, fills = (rows: boolean): number => {
      const lattice = createLayeredSceneLattice({ ...input, rows, capacityBytes: 1 << 20 }), out = new Float64Array(lattice.nodes);
      // The capture's frames (its live groups), as the first test reads them.
      for (const frame of capture.groups) if (frame) {
        const group = lattice.groupOf(frame.fx, frame.fy);
        for (let q = 10; q < 42; q++) for (let p = 22; p < 62; p++) lattice.spectrumAt(group, p, q, out);
      }
      return lattice.tiles.surfaces.tilesComputed;
    };
    const rows = fills(true), clusters = fills(false);
    expect(rows).toBe(465);
    expect(rows).toBeLessThan(clusters);
  }, scaledTimeout(60_000));

  it("a moving camera keeps tiles of 8 for the capture and the view; the ideal reference has no camera motion and keeps 32", async () => {
    const moving: SimulateCaptureOptions = { scene, subjectDistanceM: 2, lens: { ideal: { focalLengthMm: 50, widestFNumber: 1.2 }, fNumber: 5.6, focusDistanceM: 2 } as never,
      sensor: { pixelPitchMicrometers: 12, spectralStepNanometers: 80 }, output: { width: 48, height: 32 }, exposure: options.exposure!,
      motion: { angularVelocityRadPerSec: { yaw: 0.2 }, shutter: "rolling" } };
    const sides = async (run: () => Promise<unknown>): Promise<{ rows: boolean; sum: number; surfaces: number }[]> => {
      made.length = 0;
      await run();
      expect(made.length).toBeGreaterThan(0);
      return made.map(({ input, lattice }) => ({ rows: input.rows === true, sum: lattice.tiles.sum.tile, surfaces: lattice.tiles.surfaces.tile }));
    };
    for (const side of await sides(() => simulateCapture(moving))) expect(side).toEqual({ rows: true, sum: 8, surfaces: 8 });
    for (const side of await sides(async () => (await prepareDisplayView(moving, { gpu: "off" })).render({ width: 24, height: 16 }))) expect(side).toEqual({ rows: false, sum: 8, surfaces: 8 });
    for (const side of await sides(() => simulateIdealReference(moving))) expect(side).toEqual({ rows: true, sum: 32, surfaces: 32 });
  }, scaledTimeout(60_000));

  it("a row of S fills each surface tile once when the store holds a band but not a point's disc (#888)", async () => {
    // Radii 40, 0 and 53 sites: one point's disc of the back plane covers up to 16 tiles, a band of the row 5; a 1 MiB lattice keeps 5
    // surface tiles. Read point by point (2.30.0), the row filled 140 tiles; band by band it fills the 23 it reaches, as a 64 MiB lattice does.
    made.length = 0;
    const result = await simulateCapture({ ...options, sensor: { pixelPitchMicrometers: 1, spectralStepNanometers: 40 } });
    expect(result.assumptions.find((a) => a.id === "scene.layers")!.value).toMatchObject({ kernelRadiusSites: [40, 0, 53] });
    const { input } = made[0]!, row = (capacityBytes: number): { tiles: number; held: number; out: Float64Array } => {
      const lattice = createLayeredSceneLattice({ ...input, capacityBytes }), out = new Float64Array(32 * lattice.nodes);
      lattice.parts.edgeSum.sumRows(lattice.groupOf(0, 0), 22, 10, 32, 1, out);
      return { tiles: lattice.tiles.surfaces.tilesComputed, held: lattice.tiles.surfaces.bytesHeld, out };
    };
    const small = row(1 << 20), roomy = row(64 << 20);
    expect(roomy.tiles).toBe(23);
    expect(small.held).toBeLessThan(roomy.held); // the small store dropped tiles
    expect(small.tiles).toBe(roomy.tiles); // and filled none of them again
    for (let i = 0; i < roomy.out.length; i++) if (!Object.is(small.out[i], roomy.out[i])) throw new Error("value " + i + " differs");
  }, scaledTimeout(60_000));

  for (const [step, capacityBytes, nodes] of [[40, 1 << 20, 10], [5, 2 << 20, 22]] as const) it(`blocks of any shape have the bits of sumAt, ${step} nm, ${nodes} nodes per surface tile (#888)`, async () => {
    // Heights above 1 and rows that are not tile-aligned: bands that hold none of a kernel's rows, and sums taken tap by tap (the card in focus).
    // At 5 nm (80 nodes) the 2 MiB store holds the nodes in chunks of 22: a point's sum is complete only after the last chunk.
    made.length = 0;
    await simulateCapture({ ...options, sensor: { pixelPitchMicrometers: 1, spectralStepNanometers: step } });
    const { input } = made[0]!, a = createLayeredSceneLattice({ ...input, capacityBytes }), b = createLayeredSceneLattice(input), N = a.nodes;
    expect(a.tiles.surfaces.nodes).toBe(nodes);
    const one = new Float64Array(N);
    let points = 0, edge = 0;
    for (const [x0, y0, w, h] of [[17, 3, 40, 9], [30, 31, 7, 33], [0, 63, 32, 2], [-5, -40, 64, 3], [40, 20, 5, 70]] as const) {
      const out = new Float64Array(w * h * N);
      a.parts.edgeSum.sumRows(a.groupOf(0, 0), x0, y0, w, h, out);
      for (let j = 0, i = 0; j < h; j++) for (let c = 0; c < w; c++, i++) {
        one.fill(0);
        b.parts.edgeSum.sumAt(b.groupOf(0, 0), x0 + c, y0 + j, one, 0);
        if (b.surfaceOf(b.groupOf(0, 0), x0 + c, y0 + j) < 0) edge++;
        for (let n = 0; n < N; n++) if (!Object.is(one[n], out[i * N + n])) throw new Error(`point ${x0 + c}, ${y0 + j} differs at node ${n}`);
        points++;
      }
    }
    expect(points).toBe(1197);
    expect(edge).toBeGreaterThan(500);
  }, scaledTimeout(60_000));

  /** Four consecutive rows of 32 lattice points through sumRows (radii 40, 0 and 53 sites): the surface tiles filled after each row, and the values. */
  const fourRows = (input: LatticeInput, capacityBytes: number): { tiles: number[]; nodes: number; N: number; out: Float64Array[] } => {
    const lattice = createLayeredSceneLattice({ ...input, capacityBytes }), tiles: number[] = [], out: Float64Array[] = [];
    for (let j = 0; j < 4; j++) {
      const o = new Float64Array(32 * lattice.nodes);
      lattice.parts.edgeSum.sumRows(lattice.groupOf(0, 0), 0, 64 + j, 32, 1, o);
      tiles.push(lattice.tiles.surfaces.tilesComputed);
      out.push(o);
    }
    return { tiles, nodes: lattice.tiles.surfaces.nodes, N: lattice.nodes, out };
  };
  const sameValues = (a: Float64Array[], b: Float64Array[]): void => {
    for (let j = 0; j < a.length; j++) for (let i = 0; i < a[j]!.length; i++) if (!Object.is(a[j]![i], b[j]![i])) throw new Error(`row ${j} value ${i} differs`);
  };

  it("at a fine spectral step the surface tiles hold the nodes in chunks, and each chunk fills the band's tiles once (#888)", async () => {
    // 5 nm: 80 nodes. A 64 MiB lattice keeps every tile of the rows (23 filled in all). A 4 MiB or 2 MiB store cannot keep a band of
    // 80-node tiles, so its tiles hold 44 or 22 nodes and each row fills the band's 23 tiles once per chunk (46 and 92). With all 80 nodes
    // in each tile, the store dropped tiles within a point's kernel: 9,065 and 17,503 tiles for the first row.
    made.length = 0;
    await simulateCapture({ ...options, sensor: { pixelPitchMicrometers: 1, spectralStepNanometers: 5 } });
    const { input } = made[0]!, roomy = fourRows(input, 64 << 20);
    expect(roomy.N).toBe(80);
    expect(roomy.nodes).toBe(80);
    expect(roomy.tiles).toEqual([23, 23, 23, 23]);
    for (const [capacityBytes, nodes] of [[4 << 20, 44], [2 << 20, 22]] as const) {
      const r = fourRows(input, capacityBytes), chunks = Math.ceil(r.N / nodes);
      expect(r.nodes).toBe(nodes);
      expect(r.tiles).toEqual([1, 2, 3, 4].map((j) => j * chunks * 23));
      sameValues(r.out, roomy.out);
    }
  }, scaledTimeout(60_000));

  it("a block is summed point by point where every point's kernel fits the store and the block's tiles do not, in bands where they fit (#888)", async () => {
    // 40 nm: 10 nodes, four rows of 32 points (radii 40, 0 and 53 sites). A 3 MiB lattice keeps 16 surface tiles: every point's kernel
    // fits, and the blocks of the two blurred surfaces span 20 tiles each (5 tile columns × 4 tile rows), so they are summed point by
    // point and the next rows refill 7 tiles (23, 30, 30, 30 after each row; in bands of 32 rows they refilled 11: 23, 34, 34, 34). A
    // 4 MiB lattice keeps 22: every block's 20 tiles fit, so every block is summed in bands of 32 rows, which cost less CPU than point
    // order where no tile is dropped within a surface's pass; the tiles the other surfaces' passes leave in the store decide the 6
    // refills of each next row (23, 29, 29, 29; point by point they were 23, 26, 26, 26). A store of exactly 20 tiles (2 × 20 tiles of
    // 94,784 B) is the edge: the blocks' tiles fit, so bands (23, 32, 32, 32; point by point 23, 28, 28, 28).
    made.length = 0;
    await simulateCapture({ ...options, sensor: { pixelPitchMicrometers: 1, spectralStepNanometers: 40 } });
    const { input } = made[0]!, roomy = fourRows(input, 64 << 20);
    for (const [capacityBytes, tiles] of [[3 << 20, [23, 30, 30, 30]], [2 * 20 * 94_784, [23, 32, 32, 32]], [4 << 20, [23, 29, 29, 29]]] as const) {
      const r = fourRows(input, capacityBytes);
      expect(r.N).toBe(10);
      expect(r.tiles).toEqual(tiles);
      sameValues(r.out, roomy.out);
    }
  }, scaledTimeout(60_000));

  it("a capture's signal fills rows of S ahead where the store keeps the window's tiles of S: the same rows of S and values (#888)", async () => {
    // A 40 × 64 window in two bands of 32 rows, every site at a card edge; the 1 MiB store keeps 6 tiles of S, the window's sites read 4.
    // Each site fills the rows of S that the sites below it in its band read, so the surface tiles are read once for those rows: 70
    // surface tiles, against 653 for the same sites read one at a time. The rows of S filled are the same 128 either way.
    made.length = 0;
    await simulateCapture(options);
    const { input } = made[0]!, N = input.wavelengthsNm.length, Rd = input.diffraction ? input.diffraction.radius : 0;
    const ones = Float64Array.from({ length: N }, (_, n) => 1 + n / N);
    const a = createLayeredSceneLattice({ ...input, capacityBytes: 1 << 20 }), b = createLayeredSceneLattice({ ...input, capacityBytes: 1 << 20 });
    const signal = createLayeredSceneSignal({ ...input, offsets: [{ x: 0, y: 0, weight: 1 }], electronsPerRadiance: [ones, ones, ones], channelAt: () => 0 } as never, a);
    const group = b.groupOf(0, 0), out = new Float64Array(N);
    let sites = 0, edge = 0;
    for (let y0 = 3; y0 < 67; y0 += 32) {
      signal.window(22, y0, 62, Math.min(67, y0 + 32));
      for (let y = y0; y < Math.min(67, y0 + 32); y++) for (let x = 22; x < 62; x++) {
        const value = signal.site(x, y), k = b.siteSurface(group, x, y, 1 + Rd);
        sites++;
        if (k >= 0 && input.layers[k]!.signalInput) continue;
        edge++;
        b.spectrumAt(group, x, y, out);
        let v = 0;
        for (let n = 0; n < N; n++) v += ones[n]! * out[n]!;
        if (!Object.is(value, v)) throw new Error(`site ${x}, ${y} differs`);
      }
    }
    expect(sites).toBe(2560);
    expect(edge).toBe(2560);
    expect(a.tiles.sum.rowsComputed).toBe(128);
    expect(b.tiles.sum.rowsComputed).toBe(128);
    expect(a.tiles.surfaces.tilesComputed).toBe(70);
    expect(b.tiles.surfaces.tilesComputed).toBe(653);
  }, scaledTimeout(60_000));

  it("a signal over a window whose tiles of S the store cannot keep fills no rows of S ahead (#888)", async () => {
    // 5 nm (80 nodes), a 2 MiB store: S keeps one tile of 32 × 32 points, and a window 24 sites wide reads 2 tiles of S across. Filled
    // ahead, a tile of S would be dropped before the sites below read its rows, and filled again with the rest of its rows (648 rows of S
    // against 80 in the review's measurement). Read in bands of 32 rows, the window fills the rows of S that one-row windows fill.
    made.length = 0;
    await simulateCapture({ ...options, sensor: { pixelPitchMicrometers: 1, spectralStepNanometers: 5 } });
    const { input: lattice } = made[0]!, N = lattice.wavelengthsNm.length, ones = Float64Array.from({ length: N }, (_, n) => 1 + n / N);
    const input = { ...lattice, capacityBytes: 2 << 20, offsets: [{ x: 0, y: 0, weight: 1 }], electronsPerRadiance: [ones, ones, ones], channelAt: () => 0 } as never;
    const a = createLayeredSceneLattice(input), b = createLayeredSceneLattice(input), bands = createLayeredSceneSignal(input, a), rows = createLayeredSceneSignal(input, b);
    expect(N).toBe(80);
    for (let y0 = 20; y0 < 60; y0 += 32) {
      bands.window(22, y0, 46, Math.min(60, y0 + 32));
      for (let y = y0; y < Math.min(60, y0 + 32); y++) {
        rows.window(22, y, 46, y + 1);
        for (let x = 22; x < 46; x++) if (!Object.is(bands.site(x, y), rows.site(x, y))) throw new Error(`site ${x}, ${y} differs`);
      }
    }
    expect(bands.edgeSites).toBe(960);
    expect(b.tiles.sum.rowsComputed).toBe(80);
    expect(a.tiles.sum.rowsComputed).toBe(b.tiles.sum.rowsComputed);
  }, scaledTimeout(120_000));

  it("read-ahead stops at a site delegated to its surface's single-plane signal (#888)", async () => {
    // A card over the upper half of the raster, the back plane below: in each column, delegated sites inside the card, a run of edge
    // sites across its lower edge, then delegated sites again. The delegated sites below read no S, so the run's sites fill the rows of S
    // down to the run's last site and no further: the rows of S that one-row windows fill.
    const f = fixture(64, 48), specs: SurfaceSpec[] = [{ rect: { u0: -2, u1: 2, v0: 0, v1: 2 }, rho: -2.5, reflectances: [0.2, 0.7], materialAt: (u) => (u < 0 ? 0 : 1) },
      { rect: null, rho: 3, reflectances: [0.5] }];
    const input = { ...signalInputOf(f, specs, LAYERED_OCCLUSION_SAMPLES.full), rows: true }, a = createLayeredSceneLattice(input), b = createLayeredSceneLattice(input);
    const bands = createLayeredSceneSignal(input, a), rows = createLayeredSceneSignal(input, b);
    bands.window(0, 8, 64, 40);
    for (let y = 8; y < 40; y++) {
      rows.window(0, y, 64, y + 1);
      for (let x = 0; x < 64; x++) if (!Object.is(bands.site(x, y), rows.site(x, y))) throw new Error(`site ${x}, ${y} differs`);
    }
    expect([bands.edgeSites, bands.delegatedSites]).toEqual([640, 1408]);
    expect(b.tiles.sum.rowsComputed).toBe(20);
    expect(a.tiles.sum.rowsComputed).toBe(b.tiles.sum.rowsComputed);
  }, scaledTimeout(60_000));

  it("read-ahead runs where the S store keeps exactly the window's tiles of S, and not with one tile fewer (#888)", async () => {
    // Two fractional shifts (two lattice groups) at 40 nm (10 nodes), no diffraction kernel: the sites of the window [22, 62) × [3, 35)
    // read S over [21, 62] × [2, 35], 2 groups × 2 tile columns × 2 tile rows of 32 points a side: 8 tiles. A store of 8 such tiles fills
    // rows of S ahead (31 rows below the first row of the window); a store of 7 fills none ahead.
    made.length = 0;
    await simulateCapture({ ...options, sensor: { pixelPitchMicrometers: 1, spectralStepNanometers: 40 } });
    const { input: lattice } = made[0]!, N = lattice.wavelengthsNm.length, ones = Float64Array.from({ length: N }, (_, n) => 1 + n / N), tile = 32 * 32 * N * 8 + 32;
    const ahead = (tiles: number): number => {
      const input = { ...lattice, capacityBytes: 2 * tiles * tile, offsets: [{ x: 0, y: 0, weight: 0.5 }, { x: 0.5, y: 0, weight: 0.5 }], electronsPerRadiance: [ones, ones, ones],
        channelAt: () => 0 } as never;
      const a = createLayeredSceneLattice(input);
      let most = 0;
      const spy = Object.assign(Object.create(a) as LayeredSceneLattice, { spectrumAt(group: number, p: number, q: number, out: Float64Array, rows = 0): void { most = Math.max(most, rows); a.spectrumAt(group, p, q, out, rows); } });
      const signal = createLayeredSceneSignal(input, spy);
      signal.window(22, 3, 62, 35);
      for (let y = 3; y < 35; y++) for (let x = 22; x < 62; x++) signal.site(x, y);
      expect(a.groups.filter(Boolean).length).toBe(2);
      return most;
    };
    expect(lattice.diffraction).toBeUndefined();
    expect(ahead(8)).toBe(31);
    expect(ahead(7)).toBe(0);
  }, scaledTimeout(60_000));

  // 2.31.0 release review (pass C, probe p2): the band reads' equal bits on the paths the planar scene above does not take: a lens map
  // (fisheye), a cat's eye, a moving camera (time-dependent geometry, S in tiles of 8) and a catalogue lens. Each at the store size of the
  // probe's three where the surface tiles hold the nodes in chunks (fisheye, cat's eye, catalogue) or drop most tiles (moving camera).
  const lensOf = { focalLengthMm: 50, fNumber: 4, focusDistanceM: 2 };
  const pathCases: [string, SimulateCaptureOptions, number, { nodes: number; chunk: number; tile: number }][] = [
    ["a fisheye lens map", { lens: { ...lensOf, projection: "fisheye-equisolid-angle" } } as never, 2 << 20, { nodes: 80, chunk: 36, tile: 32 }],
    ["a cat's eye", { fast: false, lens: { ...lensOf, defocus: { model: "geometric-disc", blades: { count: 6 }, catsEye: { apertures: [{ radiusMm: 9, shiftPerTanFieldMm: 40 }] } } } } as never,
      2 << 20, { nodes: 80, chunk: 36, tile: 32 }],
    ["a moving camera", { sensor: { pixelPitchMicrometers: 3, spectralStepNanometers: 10 }, motion: { angularVelocityRadPerSec: { yaw: 0.2 } } } as never, 200 << 10, { nodes: 40, chunk: 40, tile: 8 }],
    ["a catalogue lens", { lens: { catalogue: "pv-50-1.8", fNumber: 1.8, focusDistanceM: 2 }, sensor: { pixelPitchMicrometers: 60, spectralStepNanometers: 5 } } as never, 600 << 10,
      { nodes: 80, chunk: 32, tile: 32 }]];
  for (const [name, change, capacityBytes, shape] of pathCases) it(`blocks have the bits of sumAt through ${name}`, async () => {
    made.length = 0;
    await simulateCapture({ ...options, subjectDistanceM: 2, lens: lensOf, sensor: { pixelPitchMicrometers: 2, spectralStepNanometers: 5 },
      output: { width: 96, height: 64, region: { x: 40, y: 24, width: 8, height: 8 } }, ...change });
    const { input } = made[0]!, a = createLayeredSceneLattice({ ...input, capacityBytes }), b = createLayeredSceneLattice(input), N = a.nodes;
    expect({ nodes: N, chunk: a.tiles.surfaces.nodes, tile: a.tiles.surfaces.tile }).toEqual(shape);
    // A moving camera's geometry depends on the instant: read one inside the exposure.
    const instant = a.parts.geometry.timeDependent ? 0.003 : undefined, ga = a.groupOf(0, 0, instant as never), gb = b.groupOf(0, 0, instant as never), one = new Float64Array(N);
    let points = 0;
    for (const [x0, y0, w, h] of [[20, 14, 9, 5], [44, 30, 5, 7], [-3, -2, 6, 5], [60, 28, 7, 9], [30, 60, 4, 6]] as const) {
      const out = new Float64Array(w * h * N);
      a.parts.edgeSum.sumRows(ga, x0, y0, w, h, out);
      for (let j = 0, i = 0; j < h; j++) for (let c = 0; c < w; c++, i++) {
        one.fill(0);
        b.parts.edgeSum.sumAt(gb, x0 + c, y0 + j, one, 0);
        for (let n = 0; n < N; n++) if (!Object.is(one[n], out[i * N + n])) throw new Error(`point ${x0 + c}, ${y0 + j} differs at node ${n}`);
        points++;
      }
    }
    expect(points).toBe(197);
  }, scaledTimeout(60_000));
});
