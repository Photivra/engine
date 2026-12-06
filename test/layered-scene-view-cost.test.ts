// SPDX-License-Identifier: Apache-2.0
/**
 * #807 (2.30.0, group P1): a layered display view's CPU cost, estimated before any lattice is built, and the refusal above
 * LAYERED_VIEW_CPU_SECONDS_BOUND (600 s). The request is #807's: the large preset focused at 0.6333 m on a 6000 × 4000 sensor of 6 µm
 * sites with a 2 × 2 box aperture. Measured on a whole-frame 384 px view (fast), it took 218 s of CPU at f/8 and 10,178 s at f/2; the
 * estimate is fitted within 21 % of seven such renders, so at f/8 it lies within 150 to 300 s.
 *
 * The estimate is read the way the prepared view's estimate reads a render's signal (`setupOf`, display-view-estimate.ts), as the
 * signal's `cpuSeconds`; nothing is rendered. A region costs its share of the frame, so a small region at f/2 is accepted and the
 * whole frame refused, with a message naming the estimate, the aperture and the largest kernel's radius.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { estimateDisplayViewRender, LAYERED_VIEW_CPU_SECONDS_BOUND, prepareDisplayView, prepareLayeredChartScenes, resolveLayeredChartPreset, type PreparedDisplayView, type SimulateCaptureOptions } from "../src/index.js";
import { preparedDisplayViewParts } from "../src/facade/simulate-display-view.js";
import { parseDisplayViewOption } from "../src/facade/simulate-capture.js";
import type { DisplayViewExpectedSignal } from "../src/facade/expected-signal.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

type Region = { x: number; y: number; width: number; height: number };
const issue807 = (fNumber: number): SimulateCaptureOptions => ({
  scene: resolveLayeredChartPreset({ scale: "large", focusDistanceM: 0.6333, lens: { focalLengthMm: 50 }, aspect: 2 / 3 }), subjectDistanceM: 0.6333,
  lens: { ideal: { focalLengthMm: 50 }, fNumber, focusDistanceM: 0.6333 } as never, sensor: { pixelPitchMicrometers: 6, pixelAperture: { kind: "box", samplesPerAxis: 2 } },
  output: { width: 6000, height: 4000, maximumPixels: 6002 * 4002 }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } });

/** The signal of a render of `view`, formed as `estimateDisplayViewRender` forms the render's setup; its `cpuSeconds` is the estimate. */
function signalOf(prepared: PreparedDisplayView, view: { width: number; height: number; region?: Region }): DisplayViewExpectedSignal & { cpuSeconds: number; lattice?: unknown } {
  const [parts] = preparedDisplayViewParts(prepared, "test"), context = parts.context;
  const { signal } = parts.setupOf(parseDisplayViewOption(view, context.width, context.height),
    { started: 0, viewStarted: 0, checkAbort: (): void => {}, yieldControl: (): Promise<void> => Promise.resolve() });
  return signal as typeof signal & { cpuSeconds: number };
}
const cpuSecondsOf = (prepared: PreparedDisplayView, view: { width: number; height: number; region?: Region }): number => signalOf(prepared, view).cpuSeconds;

describe("#807: a layered view's CPU estimate and its bound", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("estimates #807's frame at f/8 near its measured 218 s, a region by its share, under the bound", async () => {
    expect(LAYERED_VIEW_CPU_SECONDS_BOUND).toBe(600);
    const prepared = await prepareDisplayView(issue807(8), { gpu: "off" });
    const whole = cpuSecondsOf(prepared, { width: 384, height: 256 });
    expect(whole).toBeGreaterThan(150);
    expect(whole).toBeLessThan(300);
    const quarter = cpuSecondsOf(prepared, { width: 384, height: 256, region: { x: 0, y: 0, width: 192, height: 128 } });
    expect(quarter).toBeGreaterThan(0.2 * whole);
    expect(quarter).toBeLessThan(0.3 * whole);
    prepared.dispose();
  }, scaledTimeout(60_000));

  it("refuses #807's whole frame at f/2 before building a lattice, naming the estimate, the aperture and the largest kernel; accepts a small region", async () => {
    const prepared = await prepareDisplayView(issue807(2), { gpu: "off" });
    const region = cpuSecondsOf(prepared, { width: 384, height: 256, region: { x: 0, y: 0, width: 8, height: 8 } });
    expect(region).toBeGreaterThan(0);
    expect(region).toBeLessThan(LAYERED_VIEW_CPU_SECONDS_BOUND);
    const message = /^scene\.kind "layered-chart": this render is estimated at (\d+) CPU seconds, above the bound of 600: at f\/2 the largest defocus kernel has a radius of 136 sites\. Render a region, or use a larger f-number\.$/u;
    // The refusal is the CPU render's first window (a render the GPU covers reads the lattice and opens none): the signal and its lattice exist.
    const whole = signalOf(prepared, { width: 384, height: 256 });
    expect(whole.cpuSeconds).toBeGreaterThan(LAYERED_VIEW_CPU_SECONDS_BOUND);
    expect(whole.lattice).toBeDefined();
    expect(() => whole.window(0, 0, 1, 1)).toThrow(message);
    // Both sides of the bound: regions of growing width, the last accepted and the first refused.
    let accepted = 0, refused = 0;
    for (let width = 8; width <= 384 && !refused; width += 8) {
      const signal = signalOf(prepared, { width: 384, height: 256, region: { x: 0, y: 0, width, height: 64 } });
      if (signal.cpuSeconds <= LAYERED_VIEW_CPU_SECONDS_BOUND) { expect(() => signal.window(0, 0, 1, 1)).not.toThrow(); accepted = signal.cpuSeconds; }
      else { expect(() => signal.window(0, 0, 1, 1)).toThrow(message); refused = signal.cpuSeconds; }
    }
    expect(accepted).toBeGreaterThan(0.75 * LAYERED_VIEW_CPU_SECONDS_BOUND);
    expect(refused).toBeLessThan(1.25 * LAYERED_VIEW_CPU_SECONDS_BOUND);
    let estimate = 0;
    await prepared.render({ width: 384, height: 256 }).catch((error: Error) => { estimate = Number(message.exec(error.message)?.[1]); });
    // Within the fit's 21 % of the measured 10,178 s.
    expect(estimate).toBeGreaterThan(8000);
    expect(estimate).toBeLessThan(12_400);
    prepared.dispose();
  }, scaledTimeout(60_000));

  it("scales with the sensor: a 600 × 400 frame's estimate is near its measured cost, not the 24 MP frame's", async () => {
    // Measured (96 × 64 px whole frame, fast, under load): 18.7 CPU s at f/8 and 64.9 s at f/4.
    const small = (fNumber: number, extra: Partial<SimulateCaptureOptions> = {}, sensor: Record<string, unknown> = {}): SimulateCaptureOptions => {
      const request = issue807(fNumber);
      return { ...request, sensor: { ...request.sensor, ...sensor }, output: { width: 600, height: 400 }, ...extra } as SimulateCaptureOptions;
    };
    for (const [fNumber, low, high] of [[8, 9, 37], [4, 32, 130]] as const) {
      const prepared = await prepareDisplayView(small(fNumber), { gpu: "off" });
      const estimate = cpuSecondsOf(prepared, { width: 96, height: 64 });
      expect(estimate, "f/" + fNumber).toBeGreaterThan(low);
      expect(estimate, "f/" + fNumber).toBeLessThan(high);
      prepared.dispose();
    }
    // A request can reach the rolling shutter's lattice-frame bound (midpoints × the pixel aperture's shifts): the refusal names the option.
    const rolling = await prepareDisplayView(small(8, { motion: { angularVelocityRadPerSec: { yaw: 0.2 }, shutter: "rolling" } } as never,
      { temporalSampleCount: 64, pixelAperture: { kind: "box", samplesPerAxis: 6 } }), { gpu: "off" });
    await expect(rolling.render({ width: 96, height: 64, region: { x: 40, y: 30, width: 2, height: 2 } })).rejects.toThrow(
      /^scene\.kind "layered-chart": a rolling shutter's row reads more than 2048 lattice frames\. Use fewer midpoints \(sensor\.temporalSampleCount\)\.$/u);
    rolling.dispose();
  }, scaledTimeout(60_000));

  it("reports the estimate in estimateDisplayViewRender: the signal's value for a region, the refusal's number for the whole frame", async () => {
    const prepared = await prepareDisplayView(issue807(2), { gpu: "off" });
    const view = { width: 384, height: 256, region: { x: 0, y: 0, width: 8, height: 8 } }, region = estimateDisplayViewRender(prepared, view).cpuSeconds;
    expect(region).toBe(cpuSecondsOf(prepared, view));
    expect(region).toBeGreaterThan(0);
    expect(region).toBeLessThan(LAYERED_VIEW_CPU_SECONDS_BOUND);
    const whole = estimateDisplayViewRender(prepared, { width: 384, height: 256 }).cpuSeconds!;
    expect(whole).toBeGreaterThan(LAYERED_VIEW_CPU_SECONDS_BOUND);
    await expect(prepared.render({ width: 384, height: 256 })).rejects.toThrow("this render is estimated at " + Math.round(whole) + " CPU seconds");
    prepared.dispose();
  }, scaledTimeout(60_000));
});
