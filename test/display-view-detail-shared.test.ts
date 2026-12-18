// SPDX-License-Identifier: Apache-2.0
/**
 * #649: the display view with lens corrections and sharpening renders its passes in bands of rows that share one per-call site store
 * and one per-call store of real pixels' recorded terms, skips the view-size passes that the sharpening discards and draws no noise
 * for the passes whose samples are not used. Every step forms the same values from the same operands, so #649 alone keeps the samples,
 * expected values and noise of 2.26.0. The hashes were first recorded on 2.26.0 (94f56f3) before the change; every case uses a
 * catalogue lens, which #655 (one kernel pass, uniform windows) moves by rounding, so they were re-recorded for 2.27.0 (see LOCKS
 * below: samples unchanged) and now lock 2.27.0's own results, on x64 and arm64 alike (#508), with the default bands and with bands
 * of a few rows. The scene-lookup, sample and site-evaluation counts are left out: they count the work done, which the change reduces.
 */
import { describe, expect, it } from "vitest";
import { simulateDisplayViewWithInternals } from "../src/facade/simulate-display-view.js";
import { createDisplayViewCallStore, createDisplayViewSiteStore, displayViewDetailBand } from "../src/facade/display-view-detail.js";
import type { DisplayViewExpectedSignal } from "../src/facade/display-view.js";
import type { SimulateCaptureOptions, SimulateDisplayViewOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { hashLockOnThisArchitecture } from "./helpers/architecture-hash-locks.js";
import { displayViewDigests, type DisplayViewDigests } from "./helpers/display-view-digests.js";

const W = 192, H = 128, all = { distortion: true, lateralColor: true, vignetting: true }, sharpening = { radiusPixels: 1, amount: 1 };
const request = (output: SimulateCaptureOptions["output"], fast = true): SimulateCaptureOptions => ({ scene: { preset: "slanted-edge", angleDegrees: 20 }, subjectDistanceM: 2,
  lens: { catalogue: "pv-24-1.8", fNumber: 1.8 }, fast, sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 40 }, output: { width: W, height: H, ...output },
  exposure: { mode: "manual", shutterSeconds: 1 / 2000, iso: 100 } });
/** 8, 2 and 1 real pixels per display pixel per axis. */
const views: Record<string, SimulateDisplayViewOptions> = { "8x": { width: 24, height: 16 }, "2x": { width: 96, height: 64 }, "1x": { width: W, height: H } };
const requests: Record<string, SimulateCaptureOptions["output"]> = { plain: {}, corrections: { lensCorrections: all }, sharpening: { sharpening }, both: { lensCorrections: all, sharpening } };

async function digest(options: SimulateCaptureOptions, view: SimulateDisplayViewOptions): Promise<DisplayViewDigests> {
  const { result, internals } = await simulateDisplayViewWithInternals(options, view);
  return displayViewDigests(result.image.samples, [internals.expected, internals.noiseStd, internals.saturated],
    JSON.stringify([internals.saturatedPixelCount, internals.detailPixelCount, internals.uniformPixelCount, internals.estimation, result.diagnostics.highlight]));
}

// Re-recorded for 2.27.0 on the integration branch (x64 Node 24.1.0 under Rosetta 2 and arm64, the same hashes): samples of all 17
// cases unchanged. The two exact cases (fast: false) differ from 2.26.0 by rounding (#655's one kernel pass, #653): site electrons
// within 6.6·10⁻¹⁶ and expected values within 2.3·10⁻¹⁵ relative. The fast cases also take #655's uniform-window fast method
// (lens.catalogue/view-uniform-window, new fast default): site electrons within 5.8·10⁻⁹, expected values within 6.1·10⁻⁹ relative.
// 2.28.0 (#697): each case also locks `samples` (the image bytes only) and `internals` (expected values, noise, the saturation flags
// and the counts), recorded at main (99782e7, 2.27.0's results) on x64 (Node 24.1.0 under Rosetta 2) and arm64. A change that claims
// "samples unchanged" leaves the `samples` locks as they are. 2.29.0 (#742): the `combined` lock, kept for 2.28.0 only, is removed.
// 2.28.0 (#674, the catalogue PSF's exact cell integration): every case re-recorded on x64 (Node 24.1.0 under Rosetta 2) and arm64,
// the same on both: the internals of all 17 and the samples of the 12 at 2 and 1 real pixels per display pixel moved (the 8x cases'
// samples hold).
// 2.30.0 (#808, the fast correction's stratified samples read the exact method's output pixels bilinearly): corrections-8x (samples and
// internals) and both-8x (internals; the sharpened expected values and the samples hold) re-recorded on x64 (Node 24.1.0 under Rosetta 2)
// and arm64, the same on both; the other 15 hold. Against the exact method (fast: false) on the same view, corrections-8x's expected
// values are now within 0.077 code RMS and 1.34 at most (2.29.0: 0.16 and 2.18), and both cases' noise within 0.94 % (2.29.0: 1.8 %).
/** [case, x64 locks]; the arm64 hash of a lock whose bytes differ there is in ARM64_HASHES (none: every case is the same on both). */
const LOCKS: readonly [string, Readonly<DisplayViewDigests>][] = [
  ["plain-8x", { samples: "4e00f7dfe336d9f44cff2cce44bade10819f31345ed973e4e2877a0023debdb0", internals: "6415da938159c6cdd4ea1775c585e8133eed61e04f4ad2a4d0d9378d972e0ef0" }],
  ["plain-2x", { samples: "d577f0c4e231378e8e739384cd70a5290a350621a33acf0fbe48d03db2dcd7d6", internals: "b01840747b733c93321e08ca817229c9d4088bdf30e5a1405a26c092e5754ec3" }],
  ["plain-1x", { samples: "e983ef8f0982e2327819e46bef7002b1514fb41f67efb1f490423260799fb350", internals: "4635134db49147442008a516ee4b2471343fe075085c8aef1bc7cc9afeee51da" }],
  ["corrections-8x", { samples: "553deef7a4313cff0b6f00030b8e7cafd46b7928dee5855afdba8a1640228337", internals: "826b6821882addcc1a57d4457340c211c8e220adfa0c06118d335c0b0281ef32" }],
  ["corrections-2x", { samples: "f5dc82b63d16a28e07530cb342d31b449571b0d30618c9ef1cc333132c03f45a", internals: "002a961037d974e525a9c7ef126c43a2bc72f41f5fcdccd6d2c190b2ae59bc11" }],
  ["corrections-1x", { samples: "002b19a1d4fc17214d182e35cc6f391f0b26e9b8f1853463117f7d4821ab7fde", internals: "83a23fbdaeaeceb695bc14994a10b0db2aa22f6900dc95c727cc7c7781ef7998" }],
  ["sharpening-8x", { samples: "14a8d1937ed6726aea562310011a433e2274736c8b50d568e97760504fe07c35", internals: "298467de543605f3e9744a24115bdba5ff08efd814e85b99a54a08b4e2a60165" }],
  ["sharpening-2x", { samples: "d457538d79d367ee30500f5f5a4240bb06ab15498cba0e4991c3611f0d379615", internals: "905dc5d32171f379ce5fc31faa7e733bc6da86bea60444f7c1b5a7b218a5a8e9" }],
  ["sharpening-1x", { samples: "a10c4e870bd89ea1f0cf6ff22db6ea55d3f7759589aa7ba6ae97860cd37299a4", internals: "42c08398f0274ed1753ea482d4d79329fd74b678f1892b2581040b7d0c15046c" }],
  ["both-8x", { samples: "44b5b68f20f9a4eacf0b44b6317179b487af2c4e8db5087f05845bc638b0bec3", internals: "def86b5eebc64add3c02023619c949a42c9604ebedf608b6a73af86d00162efe" }],
  ["both-2x", { samples: "3feac9723d40c329c69e637751f4de5486ea9b5eb1b5bb87a8a1c411a4285d8a", internals: "fd50a83024a1bf0d719dede1a5e0af176eff510ab2fb7cd8126c1c3f05126a70" }],
  ["both-1x", { samples: "47630fa5a6eb8145b6ff78ebbd5759eae03f25c3f9c2ee7941d086ba734fecea", internals: "42df5ae4a78810707cfeb49415249aeef081952a8626f74d708030a4b38c0c1f" }],
  ["corrections-exact-8x", { samples: "f56d2d7acd282ee1c36332873041fa2ffac3333662e7e1df9faeee38bd0c2d2e", internals: "1d74fdec8438b32585ab2fa82cb72caa75a9b8be3bf1822c66a614d1c5c29928" }],
  ["both-exact-2x", { samples: "08e50045ab3b57e3272deacb3e8c1766ea71fc11c5f6e2bfc14fae29ff8d59fb", internals: "7f272b8e708b332e6de217a5452995d18e8cca8e2dfbec8f1af7a1843cc65119" }],
  ["both-ahd-2x", { samples: "5ca20ef55e1c8c29d91cbe1e4a68c2adeb12295072d2bdee37a23c68a48387c6", internals: "afb3d3a59eb0be8decc9b8b9c9666dbf2c675ed772a52bf225fe1f44a784f56e" }],
  ["both-region-2x", { samples: "a5867550c717e50fdd3c58528d8cb325cd3fdb726f1784431396c410490ff591", internals: "7dd3ebf23a4777c68eb43e076f998fa55cbf470784cf78a571971e33509ce5c3" }],
  ["neighbors-2x", { samples: "30de61195e49160acb7350ee3439b004556d9c8390fcf43e28b611ef9776645f", internals: "de9cac5000904c6cf9e785d871ebcd2d99af56e1911285f3c48b767a350499e9" }],
];
const ARM64_HASHES: Readonly<Record<string, string>> = {
};
type Case = [SimulateCaptureOptions, SimulateDisplayViewOptions];
const CASES: Record<string, Case> = {};
for (const [r, output] of Object.entries(requests)) for (const [v, view] of Object.entries(views)) CASES[r + "-" + v] = [request(output), view];
CASES["corrections-exact-8x"] = [request({ lensCorrections: all }, false), views["8x"]!];
CASES["both-exact-2x"] = [request({ lensCorrections: all, sharpening }, false), views["2x"]!];
CASES["both-ahd-2x"] = [request({ lensCorrections: all, sharpening, demosaic: "ahd" }), views["2x"]!];
CASES["both-region-2x"] = [request({ lensCorrections: all, sharpening }), { ...views["2x"]!, region: { x: 37, y: 9, width: 41, height: 30 } }];
CASES["neighbors-2x"] = [request({ lensCorrections: { distortion: true, lateralColor: true }, highlightMode: "reconstruct-neighbors" }), views["2x"]!];

describe("display view lens corrections and sharpening share their sites and pixels across passes (#649)", () => {
  it("keeps the recorded samples, expected values and noise", async () => {
    // Record all three digests of each case with RECORD_DETAIL_HASHES=1 (prints them; asserts nothing).
    if (process.env.RECORD_DETAIL_HASHES === "1") {
      for (const [name, c] of Object.entries(CASES)) console.log(JSON.stringify([process.arch, name, await digest(...c)]));
      return;
    }
    expect(LOCKS.map(([name]) => name).sort()).toEqual(Object.keys(CASES).sort());
    const pixels = displayViewDetailBand.pixels;
    try {
      // The default bands (one band for these views), then bands of a few rows (2,000 real pixels: 1 to 10 display rows).
      for (const band of [pixels, 2000]) {
        displayViewDetailBand.pixels = band;
        for (const [name, lock] of LOCKS) {
          const got = await digest(...CASES[name]!);
          for (const key of ["samples", "internals"] as const) expect(got[key], name + " " + band + " " + key).toBe(hashLockOnThisArchitecture(lock[key], ARM64_HASHES));
        }
      }
    } finally { displayViewDetailBand.pixels = pixels; }
  }, scaledTimeout(900_000));

  it("keeps each site's or real pixel's record until its tile is the least recently used one over the budget", () => {
    // Tiles of 4 × 4 sites, 2 values and a flag per site: 16·8·3 = 384 B per tile; a budget of 800 B holds two tiles.
    const store = createDisplayViewCallStore(2, 800), value = (x: number, y: number): number => x * 1000 + y;
    const write = (x: number, y: number): void => { expect(store.find(x, y, 2)).toBe(false); store.records[store.offset] = value(x, y); store.records[store.offset + 1] = -x; store.filled(); };
    const held = (x: number, y: number): boolean => store.find(x, y, 2) && store.records[store.offset] === value(x, y) && store.records[store.offset + 1] === -x;
    write(1, 1); write(2, 3); write(5, 0);
    expect([held(1, 1), held(2, 3), held(5, 0), held(3, 3)]).toEqual([true, true, true, false]);
    // Tile (0, 0) is the most recent after the reads above (held(3, 3) is in it), so a third tile drops tile (1, 0).
    write(9, 9);
    expect([held(9, 9), held(1, 1)]).toEqual([true, true]);
    // Tile (1, 0) comes back empty and drops tile (2, 2), now the least recently used.
    expect([held(5, 0), held(1, 1), held(9, 9)]).toEqual([false, true, false]);
    // Another record size starts over.
    expect(store.find(1, 1, 3)).toBe(false);
  });

  it("reads each site through the signal once per call, and again where materials become tracked", () => {
    let reads = 0, tracked = false;
    const signal = { window() { /* none */ }, site(x: number, y: number) { reads++; return x + y / 8; }, pilot: () => 0, lookups: 7, get uniformMaterial() { return tracked ? 3 : -1; },
      get tracksMaterial() { return tracked; }, cachesSites: true, marksReads: false, markReads() { /* none */ } } as DisplayViewExpectedSignal;
    const store = createDisplayViewSiteStore(signal);
    expect([store.site(3, 4), store.site(3, 4), store.site(70, 1), store.site(3, 4)]).toEqual([3.5, 3.5, 70.125, 3.5]);
    expect(reads).toBe(2);
    expect([store.lookups, store.cachesSites, store.marksReads, store.tracksMaterial, store.uniformMaterial]).toEqual([7, true, false, false, -1]);
    tracked = true;
    expect(store.site(3, 4)).toBe(3.5);
    expect([reads, store.uniformMaterial]).toEqual([3, 3]);
    expect(store.site(3, 4)).toBe(3.5);
    expect([reads, store.uniformMaterial]).toEqual([3, 3]);
  });
});
