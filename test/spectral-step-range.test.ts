// SPDX-License-Identifier: Apache-2.0
/**
 * #891 (2.31.0): every accepted `sensor.spectralStepNanometers` (1 to 100 nm) runs. The response breakpoints over 380–780 nm depend on
 * the step only through the subinterval count N = ceil(400 / step), 4 to 400, so one step per N covers the whole range: every integer
 * step, and 400 / (N − 0.5) for the counts no integer gives. On 96fc3ff 39 of the 100 integer steps and 191 of the 397 counts threw
 * "Requested wavelength range must remain inside the usable spectral-response range".
 *
 * #892 (2.31.0): every step gets ceil(400 / step) spectral nodes per channel, one per subinterval. Before, a step equal to 400 / N that is
 * not exact in binary had some subintervals split in two (1.6 nm: 499 nodes for 250), because the sum that places the breakpoints rounds.
 * The node count is read from the channel response the capture paths use (calculateChannelElectronsPerRadiance, as in channel-response.test.ts).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prepareDisplayView, prepareLayeredChartScenes, simulateCapture, simulateIdealReference, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const audit = vi.hoisted(() => ({ nodes: [] as number[][] }));
vi.mock("../src/facade/channel-response.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/facade/channel-response.js")>();
  return { ...actual, calculateChannelElectronsPerRadiance: (...args: Parameters<typeof actual.calculateChannelElectronsPerRadiance>): Map<number, number> => {
    const result = actual.calculateChannelElectronsPerRadiance(...args);
    audit.nodes.push([...result.keys()]);
    return result;
  } };
});

const RANGE = 400;
/** Subinterval counts N whose step 400 / N rounds below the quotient, so that ceil(400 / step) is N + 1 (arithmetic, not a split). */
const ONE_MORE = [29, 31, 58, 62, 97, 116, 124, 167, 193, 194, 195, 199, 232, 248, 334, 335, 369, 385, 386, 387, 388, 390, 398];
const single = (step: number): SimulateCaptureOptions => ({ scene: { preset: "uniform", reflectance: 0.5 }, sensor: { spectralStepNanometers: step, noiseSeed: 7 }, output: { width: 2, height: 2 } });
const steps = (): number[] => {
  const out: number[] = [], counts = new Set<number>();
  for (let step = 1; step <= 100; step++) { out.push(step); counts.add(Math.ceil(RANGE / step)); }
  for (let count = 4; count <= 400; count++) if (!counts.has(count)) out.push(RANGE / (count - 0.5));
  return out;
};

describe("every accepted spectral step runs (#891)", () => {
  it("covers every subinterval count from 4 to 400 with steps inside 1–100 nm", () => {
    const list = steps();
    expect(list.every((step) => step >= 1 && step <= 100)).toBe(true);
    expect(new Set(list.map((step) => Math.ceil(RANGE / step))).size).toBe(397);
  });

  const sweep = async (list: readonly number[], run: (step: number) => Promise<number>): Promise<string[]> => {
    const failed: string[] = [];
    for (const step of list) {
      try { if (!(await run(step) > 0)) failed.push(step + ": empty result"); }
      catch (error) { failed.push(step + ": " + (error as Error).message); }
    }
    return failed;
  };

  it("captures at every integer step from 1 to 100 nm", async () => {
    expect(await sweep(steps().slice(0, 100), async (step) => (await simulateCapture(single(step))).raw.codes.length)).toEqual([]);
  }, scaledTimeout(30_000));

  it("3 nm and 7 nm, refused before, agree with 1 nm on a uniform gray", async () => {
    const mean = async (step: number): Promise<number[]> => {
      const s = (await simulateIdealReference({ ...single(step), output: { width: 4, height: 4, format: "srgb-16" } })).image.samples, m = [0, 0, 0];
      for (let i = 0; i < s.length; i++) m[i % 3]! += s[i]! / (s.length / 3);
      return m;
    };
    const fine = await mean(1);
    // Measured in 16-bit codes: 3 nm differs from 1 nm by at most 1, 7 nm by at most 4 (of about 41,740).
    for (const [step, codes] of [[3, 2], [7, 8]] as const) (await mean(step)).forEach((value, c) => { expect(Math.abs(value - fine[c]!), step + " nm, channel " + c).toBeLessThanOrEqual(codes); });
  }, scaledTimeout(30_000));
});

describe("one spectral node per subinterval (#892)", () => {
  // The channel response is kept across calls for one sensor state, so each step is run once, on a pitch no other test here uses.
  const counted = new Map<number, string>();
  const nodesAt = async (step: number): Promise<string> => {
    if (!counted.has(step)) {
      audit.nodes.length = 0;
      await simulateIdealReference({ ...single(step), sensor: { spectralStepNanometers: step, pixelPitchMicrometers: 4.1 } });
      const inside = audit.nodes.every((nodes) => nodes[0]! > 380 && nodes[nodes.length - 1]! < 780);
      counted.set(step, audit.nodes.length === 3 && inside ? audit.nodes.map((nodes) => nodes.length).join("/") : "no channel response inside 380-780 nm");
    }
    return counted.get(step)!;
  };
  /** Lists every step whose three channels do not have `count(step)` nodes each. */
  const wrong = async (list: readonly number[], count: (step: number) => number): Promise<string[]> => {
    const failed: string[] = [];
    for (const step of list) {
      const expected = count(step);
      try { const seen = await nodesAt(step); if (seen !== [expected, expected, expected].join("/")) failed.push(step + ": " + seen + " nodes, expected " + expected); }
      catch (error) { failed.push(step + ": " + (error as Error).message); }
    }
    return failed;
  };
  const divisors = Array.from({ length: 397 }, (_, i) => RANGE / (i + 4));

  it("ceil(400 / (400 / N)) is N for 374 counts and N + 1 for 23", () => {
    expect(divisors.map((step, i) => [i + 4, Math.ceil(RANGE / step)] as const).filter(([n, count]) => count !== n).map(([n, count]) => [n, count - n])).toEqual(ONE_MORE.map((n) => [n, 1]));
  });

  it("a step of 400 / N has N nodes per channel, for every N from 4 to 400 (N + 1 for the 23 above)", async () => {
    expect(await wrong(divisors, (step) => Math.round(RANGE / step) + (ONE_MORE.includes(Math.round(RANGE / step)) ? 1 : 0))).toEqual([]);
  }, scaledTimeout(60_000));

  // This also runs every step of #891's sweep: a refused step is listed with its message.
  it("every integer step, and one step for every other subinterval count, has ceil(400 / step) nodes per channel", async () => {
    expect(await wrong(steps(), (step) => Math.ceil(RANGE / step))).toEqual([]);
  }, scaledTimeout(60_000));

  it("1.6 nm and 3.2 nm have 250 and 125 nodes, and agree with 1 nm on a uniform gray", async () => {
    expect(await wrong([1.6, 3.2], (step) => (step === 1.6 ? 250 : 125))).toEqual([]);
    const first = async (step: number): Promise<number[]> => Array.from((await simulateIdealReference({ ...single(step), output: { width: 2, height: 2, format: "srgb-16" } })).image.samples.slice(0, 3));
    const fine = await first(1);
    // Measured in 16-bit codes: 0 at 1.6 nm, 1 at 3.2 nm (of about 41,740).
    for (const step of [1.6, 3.2]) (await first(step)).forEach((value, c) => { expect(Math.abs(value - fine[c]!), step + " nm, channel " + c).toBeLessThanOrEqual(2); });
  }, scaledTimeout(30_000));

  it("steps of 400 / N above 20 nm run on the capture, with one node per subinterval", async () => {
    // The sensor's operating range takes bins up to max(step, 20) nm wide: a subinterval wider than the step by rounding has to pass it.
    for (const n of [4, 6, 7, 9, 11, 12, 13, 14, 15, 17, 18, 19]) expect((await simulateCapture(single(RANGE / n))).raw.codes.length, "400 / " + n).toBeGreaterThan(0);
  }, scaledTimeout(30_000));
});

describe("the other readers (#891)", () => {
  const scene: LayeredChartScene = { kind: "layered-chart", cards: [{ distanceM: 2, centerU: 0, centerV: 0, width: 0.9, height: 0.6, scene: { preset: "slanted-edge" } }], backPlane: { distanceM: 3, reflectance: 0.5 } };
  const layered = (step: number): SimulateCaptureOptions => ({ scene, subjectDistanceM: 2, lens: { focalLengthMm: 50, fNumber: 4, focusDistanceM: 2 }, sensor: { pixelPitchMicrometers: 3, spectralStepNanometers: step },
    output: { width: 96, height: 64, region: { x: 44, y: 28, width: 4, height: 4 } }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } });
  beforeAll(async () => { await prepareLayeredChartScenes(); });
  it("the DNG capture, the ideal reference, the display view and a layered chart run at 3 nm and 7 nm", async () => {
    for (const step of [3, 7]) {
      expect((await simulateCapture({ ...single(step), output: { width: 2, height: 2, format: "dng" } })).image.dng!.length).toBeGreaterThan(0);
      expect((await simulateIdealReference(single(step))).image.samples.length).toBe(12);
      expect((await (await prepareDisplayView(single(step), { gpu: "off" })).render({ width: 2, height: 2 })).image.samples.length).toBe(12);
      expect((await simulateCapture(layered(step))).raw.codes.length).toBeGreaterThan(0);
      expect((await simulateIdealReference(layered(step))).image.samples.length).toBe(48);
      expect((await (await prepareDisplayView({ ...layered(step), output: { width: 96, height: 64 } }, { gpu: "off" })).render({ width: 4, height: 4 })).image.samples.length).toBe(48);
    }
  }, scaledTimeout(60_000));
});
