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
const { createLayeredSceneLattice } = await import("../src/facade/layered-scene-signal.js");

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
    // read as the first test reads them: S in the surface tiles' side fills 467 surface tiles, fewer than tiles of 8 fill. 464 before
    // #888 (2.31.0): the sum now reads each surface band by band, so the same tiles are read in another order and the store drops others.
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
    expect(rows).toBe(467);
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

  it("blocks of any shape have the bits of sumAt (#888)", async () => {
    // Heights above 1 and rows that are not tile-aligned: bands that hold none of a kernel's rows, and sums taken tap by tap (the card in focus).
    made.length = 0;
    await simulateCapture({ ...options, sensor: { pixelPitchMicrometers: 1, spectralStepNanometers: 40 } });
    const { input } = made[0]!, a = createLayeredSceneLattice({ ...input, capacityBytes: 1 << 20 }), b = createLayeredSceneLattice(input), N = a.nodes;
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
});
