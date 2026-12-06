// SPDX-License-Identifier: Apache-2.0
/**
 * #821 (2.30.0, group P2): the in-focus mask of a prepared display view without rendering its pixels. For a layered scene the mask
 * depends only on geometry (each display pixel's chief-ray surface and its blur against the circle of confusion), so the setup's
 * `focusMask` (`layered-scene-setup.ts`) gives it from the prepared request alone. It equals, value for value, the `view.focusMask`
 * that `render` returns for the same view and region: per preset scale, with a region, through a catalogue lens, and for a scene of
 * one surface (one uniform score). `render` takes the same mask on the GPU route (it is computed before the renderer is chosen), so
 * a view prepared with `gpu: "auto"` gives the same values.
 *
 * `maskWithoutRender` reads `PreparedDisplayView.focusMask` once the facade has it (group W's wiring), and until then forms the
 * same call: the view parsed as `render` parses it, the circle of confusion defaulting to the frame's diagonal / 1500.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prepareDisplayView, prepareLayeredChartScenes, resolveLayeredChartPreset, type LayeredChartScene, type PreparedDisplayView, type SimulateCaptureOptions } from "../src/index.js";
import { preparedDisplayViewParts } from "../src/facade/simulate-display-view.js";
import { parseDisplayViewOption } from "../src/facade/simulate-capture.js";
import type { DisplayViewFocusMask } from "../src/facade/layered-chart-query.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

type MaskOptions = { width: number; height: number; region?: { x: number; y: number; width: number; height: number }; circleOfConfusionMm?: number };

function maskWithoutRender(prepared: PreparedDisplayView, options: MaskOptions): DisplayViewFocusMask {
  const wired = (prepared as PreparedDisplayView & { focusMask?: (o: MaskOptions) => DisplayViewFocusMask }).focusMask;
  if (typeof wired === "function") return wired.call(prepared, options);
  const [{ context }] = preparedDisplayViewParts(prepared, "focusMask"), { circleOfConfusionMm, ...view } = options;
  const v = parseDisplayViewOption({ ...view, focusMask: circleOfConfusionMm === undefined ? true : { circleOfConfusionMm } }, context.width, context.height);
  const coc = v.focusMask || Math.hypot(context.width, context.height) * context.pitch / 1000 / 1500;
  return context.layered!.focusMask(context, { width: v.width, height: v.height, region: v.region ?? { x: 0, y: 0, width: v.width, height: v.height } }, coc);
}

async function expectMasksEqual(options: SimulateCaptureOptions, view: MaskOptions, gpu: "off" | "auto" = "off"): Promise<DisplayViewFocusMask> {
  const prepared = await prepareDisplayView(options, { gpu });
  const mask = maskWithoutRender(prepared, view), { circleOfConfusionMm, ...rest } = view;
  const rendered = (await prepared.render({ ...rest, samplesPerAxis: 1, focusMask: circleOfConfusionMm === undefined ? true : { circleOfConfusionMm } })).view.focusMask!;
  expect(mask.width).toBe(rendered.width);
  expect(mask.height).toBe(rendered.height);
  expect(mask.circleOfConfusionMm).toBe(rendered.circleOfConfusionMm);
  expect(mask.label).toBe(rendered.label);
  expect(Array.from(mask.score)).toEqual(Array.from(rendered.score));
  prepared.dispose();
  return mask;
}

const exposure = { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } as const;
const preset = (scale: "macro" | "tabletop" | "large", focusDistanceM: number): SimulateCaptureOptions => ({
  scene: resolveLayeredChartPreset({ scale, focusDistanceM, lens: { focalLengthMm: 50 }, aspect: 2 / 3 }), subjectDistanceM: focusDistanceM,
  lens: { ideal: { focalLengthMm: 50 }, fNumber: 2, focusDistanceM } as never, sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure });

describe("#821: a prepared layered view's focus mask without a render", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("equals render's mask for each preset scale, whole and in a region, at the default and a given circle of confusion", async () => {
    for (const [scale, s] of [["macro", 0.2], ["tabletop", 1], ["large", 5]] as const) {
      const whole = await expectMasksEqual(preset(scale, s), { width: 24, height: 16 });
      expect(new Set(whole.score).size, scale).toBeGreaterThan(1);
      await expectMasksEqual(preset(scale, s), { width: 24, height: 16, region: { x: 7, y: 3, width: 10, height: 9 }, circleOfConfusionMm: 0.05 });
    }
  }, scaledTimeout(120_000));

  it("equals render's mask through a catalogue lens, and on a view prepared for the GPU", async () => {
    const scene = resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, aspect: 2 / 3 });
    await expectMasksEqual({ scene, subjectDistanceM: 1, lens: { catalogue: "pv-50-1.8", fNumber: 1.8, focusDistanceM: 1 } as never, sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 },
      output: { width: 96, height: 64 }, exposure }, { width: 24, height: 16, region: { x: 2, y: 2, width: 12, height: 8 } });
    await expectMasksEqual(preset("tabletop", 1), { width: 24, height: 16 }, "auto");
  }, scaledTimeout(120_000));

  it("gives the uniform mask render gives for a scene of one surface", async () => {
    const card: LayeredChartScene = { kind: "layered-chart", cards: [{ distanceM: 1.6, centerU: 0.2, centerV: 0, width: 1, height: 0.8, scene: { preset: "slanted-edge" } }] };
    const mask = await expectMasksEqual({ scene: card, subjectDistanceM: 2, lens: { focalLengthMm: 50, fNumber: 4, focusDistanceM: 2 }, sensor: { spectralStepNanometers: 80 },
      output: { width: 48, height: 32 }, exposure }, { width: 12, height: 8 });
    expect(new Set(mask.score).size).toBe(1);
  }, scaledTimeout(60_000));
});
