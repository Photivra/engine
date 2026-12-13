// SPDX-License-Identifier: Apache-2.0
/**
 * #652, layered chart scenes: the scene module (`layered-chart-scene.ts`): validation, the surfaces' frame-unit prints and depth
 * labels, the seeded point lights and their lattice cells, the depth report and the staircase presets (geometric steps of ratio
 * 1.5 from the focus plane, symmetric in defocus, first steps 1 mm, 1 cm and 0.25 m).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { calculateDefocusCircle, calculateDepthOfField } from "../src/optics/depth-of-field.js";
import { InvalidConfigurationError, InvalidScientificInputError, calculateLayeredChartDepths, prepareLayeredChartScenes, simulateCapture, type SimulateCaptureOptions } from "../src/index.js";
import { createDefocusDiscSiteKernel, DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES } from "../src/optics/defocus-disc-kernel.js";
import { calculateDefocusBokehKernel, createDefocusBokehSiteKernel, defocusBokehKernelRadius, resolveDefocusBokehOptions, type DefocusBokehOptions } from "../src/optics/defocus-bokeh-kernel.js";
import { LAYERED_EDGE_MAXIMUM_KERNEL_RADIUS_SITES } from "../src/facade/layered-scene-signal.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { calculateIlluminantIrradianceScale, resolveCaptureIlluminant } from "../src/facade/scene-radiance.js";
import { LAYERED_CHART_LIMITS, calculateLayeredChartKernelRadii, layeredChartDepths, layeredSurfaceScene, resolveLayeredChartScene,
  type LayeredChartScene } from "../src/facade/layered-chart-scene.js";
import { LAYERED_CHART_PRESET_SCALES, LAYERED_CHART_PRESET_STEP_RATIO, calculateLayeredChartPresetFocusLimit, layeredDepthLabelTexts, resolveLayeredChartPreset } from "../src/facade/layered-chart-preset.js";
import { calculateLayeredChartSurfaceAt } from "../src/facade/layered-chart-query.js";
import { formatDistance } from "../src/core/distance-text.js";

const aspect = 2 / 3;
const card = (distanceM: number, extra: Record<string, unknown> = {}): LayeredChartScene["cards"][number] =>
  ({ distanceM, centerU: 0, centerV: 0, width: 0.5, height: 0.4, scene: { preset: "uniform", reflectance: 0.4 }, ...extra });

describe("layered chart scenes: validation", () => {
  it("refuses unknown fields, unordered cards, a back plane in front of a card and out-of-range values", () => {
    const resolve = (scene: unknown): unknown => resolveLayeredChartScene({ scene: scene as LayeredChartScene, aspect });
    expect(() => resolve({ kind: "layered-chart", cards: [card(1)], extra: 1 })).toThrow(/unknown field "extra"/);
    expect(() => resolve({ kind: "chart", cards: [card(1)] })).toThrow(/layered-chart/);
    expect(() => resolve({ kind: "layered-chart", cards: [] })).toThrow(/1 to 16 cards/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(2), card(1)] })).toThrow(/nearest first/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(1), card(1)] })).toThrow(/nearest first/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(1)], backPlane: { distanceM: 1 } })).toThrow(/beyond the farthest card/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(1, { width: 0 })] })).toThrow(/width/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(1, { depthLabel: "yes" })] })).toThrow(/depthLabel/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(1, { opacity: 0.5 })] })).toThrow(/unknown field "opacity"/);
    // A card that is not an object is refused as input, labeled or not (the labeled cards are read before each card is checked).
    for (const bad of [null, undefined, 5]) expect(() => resolve({ kind: "layered-chart", cards: [card(1, { depthLabel: true }), bad] })).toThrow(InvalidConfigurationError);
    expect(() => resolve({ kind: "layered-chart", cards: [null] })).toThrow(/scene\.cards\[0\] must be an object/);
    const lights = { seed: 1, columns: 4, rows: 3, luminousIntensityCandela: 1 };
    expect(() => resolve({ kind: "layered-chart", cards: [card(1)], backPlane: { distanceM: 2, pointLights: { ...lights, jitter: 1 } } })).toThrow(/jitter/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(1)], backPlane: { distanceM: 2, pointLights: { ...lights, columns: 0 } } })).toThrow(/columns/);
    expect(() => resolve({ kind: "layered-chart", cards: [card(1)], backPlane: { distanceM: 2, pointLights: { ...lights, luminousIntensityCandela: 0 } } })).toThrow(/Candela/i);
  });

  it("makes the farthest surface unbounded; one card and no back plane is a single plane", () => {
    const one = resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1)] } });
    expect(one.singlePlane).toBe(true);
    expect(one.surfaces[0]!.rect).toBeNull();
    const two = resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1), card(2)], backPlane: { distanceM: 3 } } });
    expect(two.singlePlane).toBe(false);
    expect(two.surfaces.map((s) => [s.kind, s.index, s.rect === null])).toEqual([["card", 0, false], ["card", 1, false], ["back-plane", -1, true]]);
    expect(two.surfaces[0]!.rect).toEqual({ u0: -0.25, v0: -0.2, u1: 0.25, v1: 0.2 });
    expect(two.surfaces[2]!.materials).toEqual([{ kind: "neutral", reflectance: 0.18 }]);
  });
});

describe("layered chart scenes: prints", () => {
  // 2.30.0 (L0): the cards' prints load with the layered sum, in a chunk of their own (layered-chart-preset.ts).
  beforeAll(async () => { await prepareLayeredChartScenes(); });
  it("places each card's chart in its own frame and draws its depth label", () => {
    const scene = resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [
      { distanceM: 1.25, centerU: 0.2, centerV: -0.1, width: 0.6, height: 0.6, scene: { preset: "slanted-edge", angleDegrees: 0 }, depthLabel: true }, card(2)] } });
    const s = scene.surfaces[0]!;
    // Card frame: u = ±1 at its left and right edges. The slanted edge (angle 0) splits it at its centre: dark left, light right.
    expect(s.materials.slice(0, 2)).toEqual([{ kind: "neutral", reflectance: 0.15 }, { kind: "neutral", reflectance: 0.6 }]);
    expect(s.materialAt(0.2 - 0.1, -0.2)).toBe(0);
    expect(s.materialAt(0.2 + 0.1, -0.2)).toBe(1);
    // The label "1250" in the top-right corner: plate and ink materials appended after the chart's.
    expect(s.materials.slice(2)).toEqual([{ kind: "neutral", reflectance: 0.8 }, { kind: "neutral", reflectance: 0.05 }]);
    const found = new Set<number>();
    for (let i = 0; i < 200; i++) for (let j = 0; j < 40; j++) found.add(s.materialAt(0.2 + 0.3 * (i / 200), -0.1 + 0.3 - 0.06 * (j / 40)));
    expect(found.has(2) && found.has(3)).toBe(true);
    // Nothing of the label at the bottom left.
    expect(s.materialAt(0.2 - 0.25, -0.1 - 0.25)).toBe(0);
  });

  it("seeds the point lights and gives each its lattice cell, with the light's power over the cell's area", () => {
    const scene = (seed: number): ReturnType<typeof resolveLayeredChartScene> => resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1)],
      backPlane: { distanceM: 4, reflectance: 0.2, pointLights: { seed, columns: 6, rows: 4, luminousIntensityCandela: 2, spectrum: { kind: "planckian", temperatureKelvin: 3000 } } } } });
    const a = scene(7).surfaces[1]!.lights!, b = scene(7).surfaces[1]!.lights!, c = scene(8).surfaces[1]!.lights!;
    expect([...a.u]).toEqual([...b.u]);
    expect([...a.u]).not.toEqual([...c.u]);
    // Within a quarter of a grid cell of each nominal centre (jitter 0.5).
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) {
      expect(Math.abs(a.u[j * 6 + i]! - (-1 + (i + 0.5) / 3))).toBeLessThanOrEqual(0.25 / 3);
      expect(Math.abs(a.v[j * 6 + i]! - (aspect - (j + 0.5) * aspect / 2))).toBeLessThanOrEqual(0.25 * aspect / 2);
    }
    const W = 120, g = 2 / W, white = Float64Array.of(1, 2), wavelengths = [500, 600];
    const plane = layeredSurfaceScene(scene(7).surfaces[1]!, { wavelengthsNm: wavelengths, whiteRadiance: white, siteFrameUnits: g, metresPerFrameUnit: 0.5, referenceDistanceM: 1 });
    expect(plane.materials.length).toBe(2);
    // Every light is found in exactly one lattice cell of the frame (lattice points at (p + ½ − W/2)·g).
    let lit = 0;
    for (let q = -10; q < 90; q++) for (let p = -10; p < 130; p++) lit += plane.materialAt((p + 0.5 - W / 2) * g, -(q + 0.5 - 40) * g) === 1 ? 1 : 0;
    expect(lit).toBe(24);
    // The lit cell's radiance: the plane's plus I_e / A, with A = (g · 0.5 m · 4 m / 1 m)².
    const shape = resolveCaptureIlluminant({ kind: "planckian", temperatureKelvin: 3000 }).shape, k = calculateIlluminantIrradianceScale(shape, 2), area = (g * 0.5 * 4) ** 2;
    const radiance = (plane.materials[1] as { radiance: Float64Array }).radiance;
    wavelengths.forEach((nm, n) => expect(radiance[n]).toBeCloseTo(0.2 * white[n]! + k * shape.evaluate(nm) / area, 12));
    expect(() => layeredSurfaceScene(scene(7).surfaces[1]!, { wavelengthsNm: wavelengths, whiteRadiance: white, siteFrameUnits: 0.5, metresPerFrameUnit: 0.5, referenceDistanceM: 1 }))
      .toThrow(/two lights/);
    // A card's lattice scene is its print: neutral materials and spectra at the nodes.
    const cardScene = layeredSurfaceScene(scene(7).surfaces[0]!, { wavelengthsNm: wavelengths, whiteRadiance: white, siteFrameUnits: g, metresPerFrameUnit: 0.5, referenceDistanceM: 1 });
    expect(cardScene.materials).toEqual([{ neutral: 0.4 }]);
  });
});

describe("layered chart scenes: depth report", () => {
  it("reports each surface's blur and whether it is within the depth of field", () => {
    const written: LayeredChartScene = { kind: "layered-chart", cards: [card(0.9), card(1), card(1.04)], backPlane: { distanceM: 3 } };
    const scene = resolveLayeredChartScene({ aspect, scene: written });
    const lens = { focalLengthMm: 50, aperture: 4, focusDistanceM: 1 }, coc = 0.03;
    const depths = layeredChartDepths(scene, { ...lens, circleOfConfusionMm: coc, pixelPitchMicrometers: 5 });
    // The root export takes the scene as a request writes it and resolves it itself (the depths do not depend on the aspect).
    expect(calculateLayeredChartDepths({ scene: written, ...lens, circleOfConfusionMm: coc, pixelPitchMicrometers: 5 })).toEqual(depths);
    expect(() => calculateLayeredChartDepths({ scene: { ...written, cards: [card(1), card(0.9)] }, ...lens, circleOfConfusionMm: coc, pixelPitchMicrometers: 5 }))
      .toThrow(InvalidConfigurationError);
    expect(() => calculateLayeredChartDepths({ scene: written, ...lens, circleOfConfusionMm: coc, pixelPitchMicrometers: 5, extra: 1 } as never)).toThrow(/unknown field "extra"/);
    const dof = calculateDepthOfField({ ...lens, circleOfConfusionMm: coc }).value;
    expect(depths.map((d) => d.withinDepthOfField)).toEqual([0.9, 1, 1.04, 3].map((d) => d >= dof.nearLimitM && d <= dof.farLimitM!));
    expect(depths.map((d) => d.withinDepthOfField)).toEqual([false, true, true, false]);
    for (const d of depths) {
      const c = d.distanceM === 1 ? 0 : calculateDefocusCircle({ ...lens, subjectDistanceM: d.distanceM }).value.diameterMm * 1000 / 5;
      expect(d.defocusDiameterSites).toBeCloseTo(c, 12);
      expect(d.signedBlurRadiusSites).toBe(Math.sign(d.distanceM - 1) * d.defocusDiameterSites / 2);
    }
  });
});

describe("layered chart scenes: staircase presets", () => {
  for (const scale of ["macro", "tabletop", "large"] as const) it(scale + ": geometric steps of 1.5 behind the focus plane, symmetric in defocus in front", () => {
    const s = { macro: 0.1, tabletop: 1, large: 5 }[scale], first = LAYERED_CHART_PRESET_SCALES[scale];
    const preset = resolveLayeredChartPreset({ scale, cards: 7, focusDistanceM: s, lens: { focalLengthMm: 50 } });
    const d = preset.cards.map((c) => c.distanceM);
    expect(d.length).toBe(7);
    expect(d[3]).toBe(s);
    // Behind: steps first, 1.5·first, 2.25·first.
    expect(d[4]! - s).toBeCloseTo(first, 12);
    expect((d[5]! - d[4]!) / (d[4]! - s)).toBeCloseTo(1.5, 9);
    expect((d[6]! - d[5]!) / (d[5]! - d[4]!)).toBeCloseTo(1.5, 9);
    // In front: the same blur as the card the same number of steps behind (c ∝ |s − d|/d).
    for (let i = 1; i <= 3; i++) expect((s - d[3 - i]!) / d[3 - i]!).toBeCloseTo((d[3 + i]! - s) / d[3 + i]!, 12);
    // A staircase: each card farther up and to the right than the one in front, overlapping it.
    for (let k = 1; k < 7; k++) {
      const a = preset.cards[k - 1]!, b = preset.cards[k]!;
      expect(b.centerU > a.centerU && b.centerV > a.centerV).toBe(true);
      expect(Math.abs(b.centerU - a.centerU) < a.width && Math.abs(b.centerV - a.centerV) < a.height).toBe(true);
    }
    expect(preset.backPlane!.distanceM).toBeGreaterThan(d[6]!);
    expect(preset.backPlane!.pointLights).toBeDefined();
    // The preset is a valid scene.
    expect(resolveLayeredChartScene({ scene: preset, aspect }).surfaces.length).toBe(8);
  });

  it("defaults to five cards, can leave out the lights and refuses a card inside the focal length", () => {
    const preset = resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, pointLights: false });
    expect(preset.cards.length).toBe(5);
    expect(preset.backPlane!.pointLights).toBeUndefined();
    expect(resolveLayeredChartPreset({ scale: "large", cards: 1, focusDistanceM: 5, lens: { focalLengthMm: 50 } }).cards.map((c) => c.distanceM)).toEqual([5]);
    expect(() => resolveLayeredChartPreset({ scale: "large", cards: 9, focusDistanceM: 0.1, lens: { focalLengthMm: 60 } })).toThrow(/focal length/);
    expect(() => resolveLayeredChartPreset({ scale: "huge" as "large", focusDistanceM: 1, lens: { focalLengthMm: 50 } })).toThrow(/scale/);
    expect(() => resolveLayeredChartPreset({ scale: "macro", cards: 10, focusDistanceM: 1, lens: { focalLengthMm: 50 } })).toThrow(/cards/);
  });
});

describe("layered chart preset: a caller-set spacing (#812)", () => {
  const lens = { focalLengthMm: 50 };
  it("is the default scene bit for bit when omitted or set to the defaults", () => {
    for (const scale of ["macro", "tabletop", "large"] as const) for (const cards of [1, 2, 5, 9]) {
      const focusDistanceM = { macro: 0.1, tabletop: 1, large: 5 }[scale], base = { scale, cards, focusDistanceM, lens };
      const omitted = resolveLayeredChartPreset(base);
      expect(resolveLayeredChartPreset({ ...base, spacing: {} })).toEqual(omitted);
      expect(resolveLayeredChartPreset({ ...base, spacing: { firstStepM: LAYERED_CHART_PRESET_SCALES[scale], stepRatio: LAYERED_CHART_PRESET_STEP_RATIO } })).toEqual(omitted);
    }
    // The tabletop preset at 1 m (five cards) as 2.29.0's arithmetic gives it (the same steps computed independently in double precision).
    const tabletop = resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens });
    expect(tabletop.cards.map((c) => c.distanceM)).toEqual([0.9761904761904763, 0.9901960784313726, 1, 1.01, 1.025]);
    expect(tabletop.backPlane!.distanceM).toBe(1.0812499999999998);
  });

  it("places the cards at the closed form of a set spacing, mirrored in defocus, with the back plane two steps beyond", () => {
    for (const [firstStepM, stepRatio] of [[0.05, 2], [0.02, 1], [0.3, 1.25]] as const) for (const cards of [1, 4, 7, 9]) {
      const s = 2, preset = resolveLayeredChartPreset({ scale: "tabletop", cards, focusDistanceM: s, lens, spacing: { firstStepM, stepRatio } });
      const front = Math.floor((cards - 1) / 2), behind = cards - 1 - front;
      // d_i = s + a·(1 + r + … + r^(i−1)).
      const at = (i: number): number => s + firstStepM * (stepRatio === 1 ? i : (stepRatio ** i - 1) / (stepRatio - 1));
      const expected = [...Array.from({ length: front }, (_, k) => { const b = at(front - k); return s * b / (2 * b - s); }), s, ...Array.from({ length: behind }, (_, i) => at(i + 1))];
      const got = preset.cards.map((c) => c.distanceM);
      expect(got.length).toBe(cards);
      got.forEach((d, k) => expect(d).toBeCloseTo(expected[k]!, 12));
      expect(preset.backPlane!.distanceM).toBeCloseTo(at(Math.max(behind, front) + 2), 12);
      for (let i = 1; i <= front; i++) expect((s - got[front - i]!) / got[front - i]!).toBeCloseTo((at(i) - s) / at(i), 12);
      expect(resolveLayeredChartScene({ scene: preset, aspect }).surfaces.length).toBe(cards + 1);
    }
  });

  it("refuses a non-positive step, a ratio under 1, a card within 1.01 focal lengths and steps rounding cannot tell apart, naming the option", () => {
    const base = { scale: "tabletop" as const, focusDistanceM: 1, lens };
    expect(() => resolveLayeredChartPreset({ ...base, spacing: { firstStepM: 0 } })).toThrow(/spacing\.firstStepM must be a finite number above 0/);
    expect(() => resolveLayeredChartPreset({ ...base, spacing: { firstStepM: -0.01 } })).toThrow(/spacing\.firstStepM/);
    expect(() => resolveLayeredChartPreset({ ...base, spacing: { firstStepM: Number.NaN } })).toThrow(/spacing\.firstStepM/);
    expect(() => resolveLayeredChartPreset({ ...base, spacing: { stepRatio: 0.99 } })).toThrow(/spacing\.stepRatio must be a finite number from 1 to 100/);
    expect(() => resolveLayeredChartPreset({ ...base, spacing: { stepRatio: 1.5, extra: 1 } as never })).toThrow(/spacing has unknown field "extra"/);
    expect(() => resolveLayeredChartPreset({ ...base, spacing: 2 as never })).toThrow(/spacing must be an object/);
    // The front card tends to s/2 as its mirrored card moves back, so a wide spacing puts it within 1.01 × 50 mm at s = 0.1 m.
    expect(() => resolveLayeredChartPreset({ scale: "tabletop", cards: 9, focusDistanceM: 0.1, lens, spacing: { firstStepM: 1, stepRatio: 2 } })).toThrow(/spacing\.firstStepM or spacing\.stepRatio/);
    expect(() => resolveLayeredChartPreset({ scale: "large", cards: 9, focusDistanceM: 0.1, lens: { focalLengthMm: 60 } })).toThrow(/use a smaller scale\.$/);
    expect(() => resolveLayeredChartPreset({ ...base, focusDistanceM: 1e5, spacing: { firstStepM: 1e-13 } })).toThrow(/spacing\.firstStepM is too small/);
    expect(() => resolveLayeredChartPreset({ ...base, cards: 9, spacing: { firstStepM: 1e5, stepRatio: 100 } })).toThrow(/back plane beyond 1000000 m/);
  });

  it("states the preset's refused distances with formatDistance and carries them in details (#820)", () => {
    const details = (run: () => unknown): unknown => { try { run(); } catch (error) { return (error as { details?: unknown }).details; } return "no error"; };
    const near = details(() => resolveLayeredChartPreset({ scale: "large", cards: 9, focusDistanceM: 0.1, lens: { focalLengthMm: 60 } })) as { option: string; valueM: number; limitM: number };
    expect(near.option).toBe("nearestCardDistanceM");
    expect(near.limitM).toBeCloseTo(1.01 * 0.06, 12);
    expect(near.valueM).toBeLessThanOrEqual(near.limitM);
    expect(() => resolveLayeredChartPreset({ scale: "large", cards: 9, focusDistanceM: 0.1, lens: { focalLengthMm: 60 } })).toThrow(/^The nearest card \(\d+ mm\)/);
    const back = details(() => resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens, cards: 9, spacing: { firstStepM: 1e5, stepRatio: 100 } })) as { option: string; valueM: number; limitM: number };
    expect(back).toMatchObject({ option: "backPlaneDistanceM", limitM: 1e6 });
    expect(back.valueM).toBeGreaterThan(1e6);
    expect(details(() => resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1e5, lens, spacing: { firstStepM: 1e-13 } }))).toMatchObject({ option: "spacing.firstStepM" });
    expect(details(() => calculateLayeredChartPresetFocusLimit({ scale: "large", lens, cards: 9, nearestCardDistanceM: 999_999 }))).toEqual({ option: "nearestCardDistanceM", valueM: 999_999, limitM: 1e6 });
    expect(() => calculateLayeredChartPresetFocusLimit({ scale: "large", lens, cards: 9, nearestCardDistanceM: 999_999 })).toThrow(/^nearestCardDistanceM 999999 m needs/);
  });

  it("gives calculateLayeredChartKernelRadii a wider scene: radii grow with the spacing, and past the bound they are reported, not rendered", () => {
    const optics = { focalLengthMm: 50, aperture: 1.4, focusDistanceM: 1, pixelPitchMicrometers: 1.5 }, spacing = { firstStepM: 0.5, stepRatio: 2 };
    const narrowScene = resolveLayeredChartPreset({ scale: "tabletop", cards: 7, focusDistanceM: 1, lens }), wideScene = resolveLayeredChartPreset({ scale: "tabletop", cards: 7, focusDistanceM: 1, lens, spacing });
    const narrow = calculateLayeredChartKernelRadii({ scene: narrowScene, ...optics }), wide = calculateLayeredChartKernelRadii({ scene: wideScene, ...optics });
    expect(narrow.every((r) => r.withinBound)).toBe(true);
    const distances = [...wideScene.cards.map((c) => c.distanceM), wideScene.backPlane!.distanceM];
    wide.forEach((r, k) => {
      expect(r.kernelRadiusSites).toBeGreaterThanOrEqual(narrow[k]!.kernelRadiusSites);
      const c = calculateDefocusCircle({ focalLengthMm: 50, aperture: 1.4, focusDistanceM: 1, subjectDistanceM: distances[k]! }).value.diameterMm * 1000 / 1.5;
      expect(r.kernelRadiusSites).toBe(c > 0 ? Math.ceil(c / 2 - 0.5) : 0);
      expect(r.withinBound).toBe(r.kernelRadiusSites <= LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites.disc);
    });
    // The back plane, 15.5 m behind the focus plane, needs a kernel beyond the disc bound (512 sites) at f/1.4 and 1.5 µm.
    expect(distances[7]).toBe(16.5);
    expect(wide[7]!.withinBound).toBe(false);
  });
});

describe("layered chart preset: every scene it returns is one the scene validation accepts (#830)", () => {
  const lens = { focalLengthMm: 50 };
  const depths = (scene: LayeredChartScene, focusDistanceM: number): unknown =>
    calculateLayeredChartDepths({ scene, focalLengthMm: 50, aperture: 2, focusDistanceM, circleOfConfusionMm: 0.03, pixelPitchMicrometers: 4 });

  it("holds far back planes' lights at the scene limit and reports it; tall frames' cards fit the wider bounds (the issue's rows)", () => {
    // Back plane at 14,002 m: 9.80e6 cd, under the limit, as before.
    const near = resolveLayeredChartPreset({ scale: "large", focusDistanceM: 14_000, lens }), nearLights = near.backPlane!.pointLights!;
    expect(nearLights.luminousIntensityCandela).toBe(0.05 * near.backPlane!.distanceM ** 2);
    expect(nearLights.luminousIntensityCandela).toBeCloseTo(9.80e6, -4);
    expect(nearLights).not.toHaveProperty("uncappedLuminousIntensityCandela");
    expect(depths(near, 14_000)).toHaveLength(6);
    // Back plane at 20,002 m: the rule gives 2.0e7 cd; held at the limit, reported, and accepted (refused before).
    const far = resolveLayeredChartPreset({ scale: "large", focusDistanceM: 20_000, lens }), farLights = far.backPlane!.pointLights!;
    expect(farLights.luminousIntensityCandela).toBe(LAYERED_CHART_LIMITS.maximumCandela);
    expect(farLights.uncappedLuminousIntensityCandela).toBe(0.05 * far.backPlane!.distanceM ** 2);
    expect(farLights.uncappedLuminousIntensityCandela).toBeGreaterThan(LAYERED_CHART_LIMITS.maximumCandela);
    expect(depths(far, 20_000)).toHaveLength(6);
    // The field is the only change: the same scene without it, and the lights' resolved intensity, are the limit's.
    const plain: Record<string, unknown> = { ...farLights };
    delete plain.uncappedLuminousIntensityCandela;
    const resolved = (lights: object): number => resolveLayeredChartScene({ aspect, scene: { ...far, backPlane: { ...far.backPlane!, pointLights: lights as typeof farLights } } }).surfaces[5]!.lights!.intensityAt(550);
    expect(resolved(farLights)).toBe(resolved(plain));
    // Tall frames: centerV from about −aspect to +aspect, within the scene's ±10 (refused above about 4.3 before).
    for (const frame of [4.3, 5]) {
      const tall = resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens, aspect: frame });
      expect(Math.max(...tall.cards.map((c) => Math.abs(c.centerV)))).toBeGreaterThan(frame - 0.5);
      expect(depths(tall, 1)).toHaveLength(6);
      expect(resolveLayeredChartScene({ scene: tall, aspect: frame }).surfaces).toHaveLength(6);
    }
    expect(() => resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1, { centerV: 10.001 })] } })).toThrow(/centerV must be a finite number from -10 to 10/);
    expect(() => resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1, { centerU: -10.001 })] } })).toThrow(/centerU must be a finite number from -10 to 10/);
  });

  // Rule 12: every input the preset accepts is accepted by what takes its scene, at the corners of its accepted ranges. The low end is the
  // smallest focus distance the preset accepts; 20,000 m puts the back plane past the lights' limit.
  const corners = (focus: "low" | number): { scale: "macro" | "tabletop" | "large"; cards: number; frame: number; focusDistanceM: number }[] =>
    (["macro", "tabletop", "large"] as const).flatMap((scale) => [1, 9].flatMap((cards) => [0.1, 10].map((frame) => ({ scale, cards, frame,
      focusDistanceM: focus === "low" ? calculateLayeredChartPresetFocusLimit({ scale, cards, lens, nearestCardDistanceM: 1e-9 }).minimumFocusDistanceM : focus }))));
  const accepted = ({ scale, cards, frame, focusDistanceM }: ReturnType<typeof corners>[number]): void => {
    const preset = resolveLayeredChartPreset({ scale, cards, lens, focusDistanceM, aspect: frame });
    expect(resolveLayeredChartScene({ scene: preset, aspect: frame }).surfaces).toHaveLength(cards + 1);
    expect(depths(preset, focusDistanceM)).toHaveLength(cards + 1);
    expect(calculateLayeredChartKernelRadii({ scene: preset, focalLengthMm: 50, aperture: 8, focusDistanceM, pixelPitchMicrometers: 4 })).toHaveLength(cards + 1);
    // #878: no two cards print one depth label.
    expect(new Set(preset.cards.map((c) => c.depthLabelText)).size).toBe(cards);
  };
  it.each([...corners("low"), ...corners(20_000)])("is accepted at $scale, $cards cards, focus $focusDistanceM m, aspect $frame", accepted);

  // #876: the largest focus distance the preset takes, found by bisecting on its acceptance between 999,990 m (accepted) and 1e6 m
  // (refused) until the two bounds are neighboring doubles. Beyond it the back plane would be beyond 1e6 m, which the scene refuses.
  const takes = (scale: "macro" | "tabletop" | "large", cards: number, focusDistanceM: number): boolean => {
    try { resolveLayeredChartPreset({ scale, cards, lens, focusDistanceM }); return true; } catch { return false; }
  };
  const largest = (scale: "macro" | "tabletop" | "large", cards: number): { accepted: number; refused: number } => {
    let accepted = 999_990, refused = 1e6;
    for (let mid = accepted + (refused - accepted) / 2; mid > accepted && mid < refused; mid = accepted + (refused - accepted) / 2)
      if (takes(scale, cards, mid)) accepted = mid; else refused = mid;
    return { accepted, refused };
  };
  const far = (["macro", "tabletop", "large"] as const).flatMap((scale) => [1, 9].flatMap((cards) => {
    const bounds = largest(scale, cards);
    return [0.1, 10].map((frame) => ({ scale, cards, frame, focusDistanceM: bounds.accepted, refused: bounds.refused }));
  }));
  it.each(far)("is accepted at the largest focus distance it takes, $focusDistanceM m, and refuses the next: $scale, $cards cards, aspect $frame (#876)",
    ({ scale, cards, frame, focusDistanceM, refused }) => {
      expect(takes(scale, cards, 999_990)).toBe(true);
      expect(refused).toBe(focusDistanceM + 2 ** (Math.floor(Math.log2(focusDistanceM)) - 52));
      accepted({ scale, cards, frame, focusDistanceM });
      const preset = resolveLayeredChartPreset({ scale, cards, lens, focusDistanceM, aspect: frame });
      expect(preset.backPlane!.distanceM).toBeLessThanOrEqual(1e6);
      expect(preset.backPlane!.pointLights!.luminousIntensityCandela).toBe(LAYERED_CHART_LIMITS.maximumCandela);
      let error: { message: string; details?: { option: string; valueM: number; limitM: number } } | undefined;
      try { resolveLayeredChartPreset({ scale, cards, lens, focusDistanceM: refused, aspect: frame }); } catch (thrown) { error = thrown as typeof error; }
      // #932: macro, the smallest scale, is offered no smaller one.
      expect(error!.message).toBe("focusDistanceM puts the preset's back plane beyond 1000000 m (1000000 m); focus closer" + (scale === "macro" ? "." : " or use a smaller scale."));
      expect(error).toBeInstanceOf(InvalidConfigurationError);
      expect(error!.details).toMatchObject({ option: "backPlaneDistanceM", limitM: 1e6 });
      expect(error!.details!.valueM).toBeGreaterThan(1e6);
      // The largest distance is 1e6 m less the back plane's distance behind the focus plane (2.5 mm for macro with 1 card, 5.1953125 m for large with 9).
      const behind = resolveLayeredChartPreset({ scale, cards, lens, focusDistanceM: 1 }).backPlane!.distanceM - 1;
      expect(Math.abs(focusDistanceM - (1e6 - behind))).toBeLessThanOrEqual(1e-9);
      if (scale === "macro" && cards === 1) expect(behind).toBeCloseTo(0.0025, 12);
      if (scale === "large" && cards === 9) expect(behind).toBe(5.1953125);
    });

  it("refuses focusDistanceM 1e6 m without spacing at every scale, naming focusDistanceM, and the focus limit reports it (#876)", () => {
    for (const scale of ["macro", "tabletop", "large"] as const) for (const cards of [1, 2, 9])
      expect(() => resolveLayeredChartPreset({ scale, cards, lens, focusDistanceM: 1e6 })).toThrow(new RegExp("^focusDistanceM puts the preset's back plane beyond 1000000 m \\(\\d+ m\\); focus closer" +
        (scale === "macro" ? "\\." : " or use a smaller scale\\.") + "$"));
    const large = calculateLayeredChartPresetFocusLimit({ scale: "large", cards: 9, lens, nearestCardDistanceM: 0.3, focusDistanceM: 1e6 });
    expect(large.depthRange).toBeNull();
    expect(large.refusal).toEqual({ message: "focusDistanceM puts the preset's back plane beyond 1000000 m (1000005 m); focus closer or use a smaller scale.",
      details: { option: "backPlaneDistanceM", valueM: 1000005.1953125, limitM: 1e6 } });
  });

  it("renders a tall frame's cards where the preset places them, beyond the former ±4 bound", async () => {
    await prepareLayeredChartScenes();
    const W = 16, H = 160, preset = resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens, aspect: H / W, pointLights: false });
    const result = await simulateCapture({ scene: preset, subjectDistanceM: 1, lens: { ideal: { focalLengthMm: 50 }, fNumber: 8, focusDistanceM: 1 },
      sensor: { pixelPitchMicrometers: 6, spectralStepNanometers: 80 }, output: { width: W, height: H }, exposure: { mode: "manual", shutterSeconds: 1 / 250, iso: 100 } });
    const samples = result.image.samples, channels = samples.length / (W * H);
    const pixel = (u: number, v: number): number => {
      const x = Math.floor((u + 1) / 2 * W), y = Math.floor((H / W - v) / (2 * H / W) * H);
      let sum = 0;
      for (let k = 0; k < channels; k++) sum += samples[(y * W + x) * channels + k]!;
      return sum;
    };
    // The nearest and the farthest card, at |centerV| above 9: each card's face (reflectance 0.6, left of and below its star) is far brighter
    // than the back plane (0.05) at the same height on the other side of the frame.
    for (const c of [preset.cards[0]!, preset.cards[4]!]) {
      expect(Math.abs(c.centerV)).toBeGreaterThan(9);
      const half = c.width / 2, v = c.centerV - 0.5 * (c.height / c.width) * half;
      expect(pixel(-c.centerU, v)).toBeLessThan(0.5 * pixel(c.centerU - 0.6 * half, v));
    }
  }, scaledTimeout(60_000));
});

describe("layered chart preset: the closest focus distance for a nearest card (#818)", () => {
  const lens = { focalLengthMm: 50 };
  it("round-trips with the preset at each scale, 1 to 9 cards, default and two spacings", () => {
    const targets = { macro: [0.06, 0.1, 0.25], tabletop: [0.3, 1, 2.5], large: [1, 5, 20] };
    let checked = 0;
    for (const scale of ["macro", "tabletop", "large"] as const) for (const spacing of [undefined, { firstStepM: 0.05, stepRatio: 2 }, { stepRatio: 1 }])
      for (let cards = 1; cards <= 9; cards++) for (const D of targets[scale]) {
        const shared = { scale, cards, lens, ...(spacing ? { spacing } : {}) };
        const { minimumFocusDistanceM: s, depthRange } = calculateLayeredChartPresetFocusLimit({ ...shared, nearestCardDistanceM: D });
        const preset = resolveLayeredChartPreset({ ...shared, focusDistanceM: s }), near = preset.cards[0]!.distanceM;
        expect(near).toBeGreaterThanOrEqual(D);
        expect((near - D) / D).toBeLessThan(1e-12);
        // Any smaller focus distance puts the nearest card closer.
        const closer = s * (1 - 1e-9);
        expect(resolveLayeredChartPreset({ ...shared, focusDistanceM: closer }).cards[0]!.distanceM).toBeLessThan(D);
        expect(depthRange).toEqual({ focusDistanceM: s, nearestCardDistanceM: near, farthestCardDistanceM: preset.cards[cards - 1]!.distanceM, backPlaneDistanceM: preset.backPlane!.distanceM });
        checked++;
      }
    expect(checked).toBe(3 * 3 * 9 * 3);
  });

  it("reports the depth range at a given focus distance", () => {
    const preset = resolveLayeredChartPreset({ scale: "tabletop", cards: 7, focusDistanceM: 1.5, lens });
    expect(calculateLayeredChartPresetFocusLimit({ scale: "tabletop", cards: 7, lens, nearestCardDistanceM: 0.5, focusDistanceM: 1.5 }).depthRange).toEqual(
      { focusDistanceM: 1.5, nearestCardDistanceM: preset.cards[0]!.distanceM, farthestCardDistanceM: preset.cards[6]!.distanceM, backPlaneDistanceM: preset.backPlane!.distanceM });
  });

  it("returns the limit with depthRange null and the preset's refusal at a focus distance the preset refuses (#834)", () => {
    const thrown = (run: () => unknown): { message: string; details: unknown } => {
      try { run(); } catch (error) { return { message: (error as Error).message, details: (error as { details?: unknown }).details }; }
      throw new Error("not refused");
    };
    // The issue's call: a 50 mm lens on the tabletop preset focused at 5 cm puts the nearest card at 38 mm.
    const issue = calculateLayeredChartPresetFocusLimit({ scale: "tabletop", lens, nearestCardDistanceM: 0.3, focusDistanceM: 0.05 });
    expect(issue.minimumFocusDistanceM).toBeCloseTo(0.3216, 4);
    expect(issue.minimumFocusDistanceM).toBe(calculateLayeredChartPresetFocusLimit({ scale: "tabletop", lens, nearestCardDistanceM: 0.3 }).minimumFocusDistanceM);
    expect(issue.depthRange).toBeNull();
    expect(issue.refusal!.message).toMatch(/^The nearest card \(38 mm\) is within the lens's focal length; focus farther or use a smaller scale\.$/);
    expect(issue.refusal).toEqual(thrown(() => resolveLayeredChartPreset({ scale: "tabletop", lens, focusDistanceM: 0.05 })));
    // Every scale, at a refused and an accepted focus distance; and a spacing the preset refuses at the given distance only: its answer,
    // 0.30005 m, prints "300.00 mm" to "300.10 mm", and at 999,999.9999 m its back plane is beyond 1e6 m. (2.31.0 replaced 1e-13 m from
    // 2 m: from #878 the preset refuses that answer's labels in meters.)
    const cases: { scale: "macro" | "tabletop" | "large"; at: number; spacing?: { firstStepM: number }; near?: number }[] = [
      ...(["macro", "tabletop", "large"] as const).flatMap((scale) => [{ scale, at: 0.05 }, { scale, at: { macro: 0.1, tabletop: 1, large: 5 }[scale] }]),
      { scale: "tabletop" as const, at: 999_999.9999, spacing: { firstStepM: 0.00002 }, near: 0.3 }];
    for (const { scale, at, spacing, near = 0.3 } of cases) {
      const shared = { scale, lens, ...(spacing ? { spacing } : {}) }, without = calculateLayeredChartPresetFocusLimit({ ...shared, nearestCardDistanceM: near });
      const result = calculateLayeredChartPresetFocusLimit({ ...shared, nearestCardDistanceM: near, focusDistanceM: at });
      expect(result.minimumFocusDistanceM).toBe(without.minimumFocusDistanceM);
      expect(without).not.toHaveProperty("refusal");
      let preset: ReturnType<typeof resolveLayeredChartPreset> | undefined;
      try { preset = resolveLayeredChartPreset({ ...shared, focusDistanceM: at }); } catch { preset = undefined; }
      if (preset) {
        expect(result).not.toHaveProperty("refusal");
        expect(result.depthRange).toEqual({ focusDistanceM: at, nearestCardDistanceM: preset.cards[0]!.distanceM, farthestCardDistanceM: preset.cards[4]!.distanceM,
          backPlaneDistanceM: preset.backPlane!.distanceM });
      } else {
        expect(result.depthRange).toBeNull();
        expect(result.refusal).toEqual(thrown(() => resolveLayeredChartPreset({ ...shared, focusDistanceM: at })));
        expect(result.refusal!.details).toMatchObject({ option: spacing ? "backPlaneDistanceM" : "nearestCardDistanceM" });
      }
    }
    const fine = { scale: "tabletop" as const, lens, spacing: { firstStepM: 0.00002 } }, answer = calculateLayeredChartPresetFocusLimit({ ...fine, nearestCardDistanceM: 0.3 }).minimumFocusDistanceM;
    expect(answer).toBeCloseTo(0.30005, 7);
    expect(resolveLayeredChartPreset({ ...fine, focusDistanceM: answer }).cards.map((c) => c.depthLabelText)).toEqual(["300.00 mm", "300.03 mm", "300.05 mm", "300.07 mm", "300.10 mm"]);
    expect(cases.filter(({ scale, at, spacing, near = 0.3 }) => calculateLayeredChartPresetFocusLimit({ scale, lens, nearestCardDistanceM: near, focusDistanceM: at, ...(spacing ? { spacing } : {}) }).refusal).length).toBe(4);
    // Without a focus distance, an answer the preset refuses is thrown, as before: here, the labels of that spacing under 1 m (#832).
    expect(() => calculateLayeredChartPresetFocusLimit({ scale: "tabletop", lens, spacing: { firstStepM: 1e-13 }, nearestCardDistanceM: 0.3 })).toThrow(/too small for the depth labels/);
    // Input that is not valid is still refused by throwing, as before.
    expect(() => calculateLayeredChartPresetFocusLimit({ scale: "tabletop", lens, nearestCardDistanceM: 0.3, focusDistanceM: 0 })).toThrow(/focusDistanceM must be a finite number above 0/);
  });

  it("checks its answer as the preset does, also with focusDistanceM, and reports a refusal for labels at the given distance (#881)", () => {
    const thrown = (run: () => unknown): { message: string; details: unknown } => {
      try { run(); } catch (error) { return { message: (error as Error).message, details: (error as { details?: unknown }).details }; }
      throw new Error("not refused");
    };
    // The issue's call returned an answer (0.29000249995689764 m) the preset refuses for its labels; it is thrown, with the preset's text.
    const issue = { scale: "tabletop" as const, lens, spacing: { firstStepM: 0.000001 }, nearestCardDistanceM: 0.29 };
    expect(() => calculateLayeredChartPresetFocusLimit({ ...issue, focusDistanceM: 2 })).toThrow(/^spacing\.firstStepM is too small for the depth labels: two cards near 290 mm print the same label at hundredths of a millimeter\.$/);
    expect(thrown(() => calculateLayeredChartPresetFocusLimit({ ...issue, focusDistanceM: 2 }))).toEqual(thrown(() => calculateLayeredChartPresetFocusLimit(issue)));
    // The 2.30.0 form: two surfaces at one distance at the answer, 0.3 m.
    expect(() => calculateLayeredChartPresetFocusLimit({ scale: "tabletop", lens, spacing: { firstStepM: 2e-17 }, nearestCardDistanceM: 0.3, focusDistanceM: 0.1 })).toThrow(/^spacing\.firstStepM is too small/);
    // Without spacing an answer the preset refuses names nearestCardDistanceM: here its back plane is beyond 1e6 m (#876).
    const far = { scale: "macro" as const, cards: 1, lens, nearestCardDistanceM: 1e6 - 1e-3 };
    expect(() => calculateLayeredChartPresetFocusLimit(far)).toThrow(new RegExp("^nearestCardDistanceM 1000000 m needs a focus distance \\(1000000 m\\) that the preset refuses: " +
      "focusDistanceM puts the preset's back plane beyond 1000000 m \\(1000000 m\\); focus closer\\.$")); // #932: macro has no smaller scale
    expect(thrown(() => calculateLayeredChartPresetFocusLimit({ ...far, focusDistanceM: 1 })).details).toEqual({ option: "nearestCardDistanceM", valueM: 1e6 - 1e-3 });
    expect(() => calculateLayeredChartPresetFocusLimit({ ...far, nearestCardDistanceM: 1e6 - 3e-3 })).not.toThrow();
    // A refusal for labels at the given distance, whose answer the preset accepts, is reported through refusal (#834), naming focusDistanceM.
    const labels = calculateLayeredChartPresetFocusLimit({ scale: "large", cards: 9, lens: { focalLengthMm: 2 }, nearestCardDistanceM: 0.006, focusDistanceM: 0.005 });
    expect(labels.depthRange).toBeNull();
    expect(labels.refusal!.details.option).toBe("focusDistanceM");
    expect(labels.refusal).toEqual(thrown(() => resolveLayeredChartPreset({ scale: "large", cards: 9, lens: { focalLengthMm: 2 }, focusDistanceM: 0.005 })));
    expect(resolveLayeredChartPreset({ scale: "large", cards: 9, lens: { focalLengthMm: 2 }, focusDistanceM: labels.minimumFocusDistanceM }).cards[0]!.distanceM).toBeGreaterThanOrEqual(0.006);
    // Without spacing an answer refused for its labels names nearestCardDistanceM too.
    const close = { scale: "large" as const, cards: 9, lens: { focalLengthMm: 2 }, nearestCardDistanceM: 0.003 };
    expect(() => calculateLayeredChartPresetFocusLimit(close)).toThrow(new RegExp("^nearestCardDistanceM 3\\.0 mm needs a focus distance \\(6\\.0 mm\\) that the preset refuses: " +
      "focusDistanceM is too close for the depth labels: two cards near 3\\.0 mm print the same label at hundredths of a millimeter; focus farther or use a smaller scale\\.$"));
    expect(thrown(() => calculateLayeredChartPresetFocusLimit(close)).details).toEqual({ option: "nearestCardDistanceM", valueM: 0.003 });
  });

  it("returns only answers the preset accepts, over the round-trip sweep and the refused cases (#881)", () => {
    const targets = { macro: [0.06, 0.1, 0.25], tabletop: [0.3, 1, 2.5], large: [1, 5, 20] };
    const inputs: { shared: { scale: "macro" | "tabletop" | "large"; cards: number; lens: typeof lens; spacing?: { firstStepM?: number; stepRatio?: number } };
      nearestCardDistanceM: number; focusDistanceM?: number }[] = [];
    for (const scale of ["macro", "tabletop", "large"] as const) for (const spacing of [undefined, { firstStepM: 0.05, stepRatio: 2 }, { stepRatio: 1 }, { firstStepM: 0.000001 }, { firstStepM: 0.00002 }])
      for (let cards = 1; cards <= 9; cards++) for (const D of [...targets[scale], 1e6 - 1e-3]) for (const at of [undefined, 0.005, 2, 1e6])
        inputs.push({ shared: { scale, cards, lens, ...(spacing ? { spacing } : {}) }, nearestCardDistanceM: D, ...(at === undefined ? {} : { focusDistanceM: at }) });
    let returned = 0, refusedAnswers = 0;
    for (const { shared, ...limit } of inputs) {
      let result: ReturnType<typeof calculateLayeredChartPresetFocusLimit>;
      try { result = calculateLayeredChartPresetFocusLimit({ ...shared, ...limit }); } catch (error) { expect(error).toBeInstanceOf(InvalidConfigurationError); refusedAnswers++; continue; }
      expect(() => resolveLayeredChartPreset({ ...shared, focusDistanceM: result.minimumFocusDistanceM })).not.toThrow();
      returned++;
    }
    expect(returned).toBeGreaterThan(1000);
    expect(refusedAnswers).toBeGreaterThan(100);
  });

  it("never answers a focus distance the preset refuses, and validates its input as the preset does", () => {
    // A limit below the focal-length refusal: the answer is the smallest focus distance the preset accepts.
    for (const cards of [1, 5, 9]) {
      const { minimumFocusDistanceM: s } = calculateLayeredChartPresetFocusLimit({ scale: "macro", cards, lens, nearestCardDistanceM: 0.001 });
      const preset = resolveLayeredChartPreset({ scale: "macro", cards, focusDistanceM: s, lens });
      expect(preset.cards[0]!.distanceM).toBeGreaterThan(1.01 * 0.05);
      expect((preset.cards[0]!.distanceM - 1.01 * 0.05) / 0.05).toBeLessThan(1e-12);
      expect(() => resolveLayeredChartPreset({ scale: "macro", cards, focusDistanceM: s * (1 - 1e-9), lens })).toThrow(/focal length/);
    }
    const base = { scale: "tabletop" as const, lens, nearestCardDistanceM: 1 };
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, nearestCardDistanceM: 0 })).toThrow(/nearestCardDistanceM must be a finite number above 0/);
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, scale: "huge" as "large" })).toThrow(/scale must be/);
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, cards: 10 })).toThrow(/cards must be an integer from 1 to 9/);
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, lens: { focalLengthMm: -1 } })).toThrow(/lens\.focalLengthMm/);
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, spacing: { stepRatio: 0.5 } })).toThrow(/spacing\.stepRatio/);
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, focusDistanceM: -1 })).toThrow(/focusDistanceM/);
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, extra: 1 } as never)).toThrow(/unknown field "extra"/);
    expect(() => calculateLayeredChartPresetFocusLimit({ ...base, scale: "large", cards: 9, nearestCardDistanceM: 999_999 })).toThrow(/beyond 1000000 m/);
  });
});

describe("layered chart preset: labels with units, borders, label text and star center (#813, #816, #819)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });
  const lens = { focalLengthMm: 50 };

  it("prints millimeters under 1 m and meters from 1 m, with decimals to tell the cards apart (#813)", () => {
    expect(layeredDepthLabelTexts([0.388])).toEqual(["388 mm"]);
    expect(layeredDepthLabelTexts([0.0095, 0.05])).toEqual(["9.5 mm", "50 mm"]);
    expect(layeredDepthLabelTexts([0.9994, 0.9996])).toEqual(["999 mm", "1.00 m"]);
    expect(layeredDepthLabelTexts([0.5, 1, 2])).toEqual(["500 mm", "1.00 m", "2.00 m"]);
    expect(layeredDepthLabelTexts([5.25, 12.34, 123.4])).toEqual(["5.25 m", "12.3 m", "123 m"]);
    // Neighbors that three significant figures print alike take the fewest extra decimals that tell them apart.
    expect(layeredDepthLabelTexts([1.0212, 1.0248])).toEqual(["1.021 m", "1.025 m"]);
    expect(layeredDepthLabelTexts([150.2, 150.6, 151.4])).toEqual(["150.2 m", "150.6 m", "151.4 m"]);
    // From 2.31.0 (#878) up to five decimals (three before, which printed "1000.000 m" twice here); past five a caller's scene still repeats.
    expect(layeredDepthLabelTexts([1000.0001, 1000.0002])).toEqual(["1000.0001 m", "1000.0002 m"]);
    expect(layeredDepthLabelTexts([2, 2.0000001])).toEqual(["2.00000 m", "2.00000 m"]);
    // The tabletop preset at 1 m.
    expect(resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens }).cards.map((c) => c.depthLabelText)).toEqual(["976 mm", "990 mm", "1.00 m", "1.01 m", "1.02 m"]);
  });

  /** The label as the test draws it from a text, independently of the engine's layout: the same glyph cells, sizes and inset. */
  function expectedLabel(text: string, a: number): (u: number, v: number) => number {
    const segments: Record<string, number[]> = { a: [0.08, 0.84, 0.52, 1], b: [0.44, 0.5, 0.6, 1], c: [0.44, 0, 0.6, 0.5], d: [0.08, 0, 0.52, 0.16], e: [0, 0, 0.16, 0.5], f: [0, 0.5, 0.16, 1],
      g: [0.08, 0.42, 0.52, 0.58] };
    const digits = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];
    const glyphs: { w: number; r: number[][] }[] = [...text].map((c) => c === "." ? { w: 0.16, r: [[0, 0, 0.16, 0.16]] } : c === "m" ? { w: 0.92, r: [[0, 0.42, 0.92, 0.58], [0, 0, 0.16, 0.58], [0.38, 0, 0.54, 0.58], [0.76, 0, 0.92, 0.58]] } :
      c === " " ? { w: 0.18, r: [] } : { w: 0.6, r: [...digits[+c]!].map((k) => segments[k]!) });
    const units = glyphs.reduce((t, g) => t + g.w, 0) + 0.22 * (glyphs.length - 1), inset = 0.08 * a, h = Math.min(0.24 * a, (2 - 2 * inset) / units);
    const u0 = 1 - inset - units * h, v0 = a - inset - h, pad = 0.15 * h;
    return (u, v) => {
      if (u < u0 - pad || u > 1 - inset + pad || v < v0 - pad || v > a - inset + pad) return -1;
      let x0 = 0;
      const x = (u - u0) / h, y = (v - v0) / h;
      for (const g of glyphs) { for (const [a0, b0, a1, b1] of g.r as [number, number, number, number][]) if (x - x0 >= a0 && x - x0 <= a1 && y >= b0 && y <= b1) return 1; x0 += g.w + 0.22; }
      return 0;
    };
  }

  it("draws exactly the characters depthLabelText reports, at every scale, for neighbors that need extra decimals (#813, #819)", () => {
    const cases = [{ scale: "macro" as const, focusDistanceM: 0.1 }, { scale: "tabletop" as const, focusDistanceM: 1 }, { scale: "large" as const, focusDistanceM: 5 },
      { scale: "large" as const, focusDistanceM: 150, spacing: { firstStepM: 0.0004 } }, { scale: "macro" as const, focusDistanceM: 0.2, cards: 9 }];
    for (const c of cases) {
      const preset = resolveLayeredChartPreset({ cards: 5, ...c, lens, border: false });
      const scene = resolveLayeredChartScene({ scene: preset, aspect });
      // #878: four decimals (three printed "150.000 m" for the three middle cards).
      if (c.spacing) expect(preset.cards.map((k) => k.depthLabelText)).toEqual(["149.9990 m", "149.9996 m", "150.0000 m", "150.0004 m", "150.0010 m"]);
      preset.cards.forEach((card, k) => {
        const a = card.height / card.width, half = card.width / 2, surface = scene.surfaces[k]!, base = surface.materials.length - 2;
        const expected = expectedLabel(card.depthLabelText, a);
        let ink = 0;
        for (let j = 0; j <= 60; j++) for (let i = 0; i <= 300; i++) {
          // Off the glyphs' exact edges (where the card's frame mapping can round either way).
          const u = -1 + 2 * (i + 0.3137) / 300, v = a - 0.4 * a * (j + 0.2718) / 60, want = expected(u, v);
          const got = surface.materialAt(card.centerU + u * half, card.centerV + v * half);
          if ((want < 0 ? got < base : got - base === want) === false) throw new Error(JSON.stringify({ text: card.depthLabelText, u, v, want, got: got - base }));
          ink += want === 1 ? 1 : 0;
        }
        expect(ink).toBeGreaterThan(50);
      });
    }
  });

  it("keeps the star clear of the border and the label at every frame aspect, sized to the card's shorter side where it would reach them (#831)", () => {
    const starElement = (card: { scene: unknown }): { width: number; height: number; centerU: number; centerV: number } =>
      (card.scene as { elements: readonly { width: number; height: number; centerU: number; centerV: number }[] }).elements[0]!;
    // Points of the star's disc (radius 0.45 of its element's width) that show the border or the label (plate or ink): none.
    const printsOnStar = (preset: ReturnType<typeof resolveLayeredChartPreset>, frame: number): number => {
      const scene = resolveLayeredChartScene({ scene: preset, aspect: frame });
      let hits = 0;
      preset.cards.forEach((card, k) => {
        const element = starElement(card), r = 0.45 * element.width;
        const surface = scene.surfaces[k]!, prints = surface.materials.length - 2, half = card.width / 2;
        for (let i = 0; i < 360; i++) for (const f of [0.3, 0.7, 0.95, 0.999]) {
          const u = element.centerU + f * r * Math.cos(2 * Math.PI * i / 360), v = element.centerV + f * r * Math.sin(2 * Math.PI * i / 360);
          if (surface.materialAt(card.centerU + u * half, card.centerV + v * half) >= prints) hits++;
        }
      });
      return hits;
    };
    const size = (card: { scene: unknown }): number => starElement(card).width;
    // The lowest aspect the preset takes, 1 and 9 cards: the star is half the card's shorter side wide, and clear of both prints.
    for (const cards of [1, 9]) for (const scale of ["macro", "tabletop", "large"] as const) {
      const preset = resolveLayeredChartPreset({ scale, cards, focusDistanceM: { macro: 0.1, tabletop: 1, large: 5 }[scale], lens, aspect: 0.1 });
      for (const card of preset.cards) {
        const a = card.height / card.width, element = starElement(card);
        expect([element.width, element.height]).toEqual([a, a]);
        // Its extent against the border's band (2 % of the shorter side, 0.04·a in the card's frame) on every side.
        const r = 0.45 * a, band = 0.04 * a;
        expect(element.centerV + r).toBeLessThan(a - band);
        expect(element.centerV - r).toBeGreaterThan(band - a);
        expect(element.centerU + r).toBeLessThan(1 - band);
      }
      expect(printsOnStar(preset, 0.1)).toBe(0);
    }
    // Over frame aspects and card counts: the star never meets a print; it keeps its element of 1.1 wherever that one is clear of them
    // (every card count from 2 at the default aspect, 2/3), which the thresholds of the border (#831's table) and of the label bound.
    for (let cards = 1; cards <= 9; cards++) for (const frame of [0.1, 0.13, 0.2, 0.3, 0.45, 2 / 3, 1, 3]) {
      const preset = resolveLayeredChartPreset({ scale: "tabletop", cards, focusDistanceM: 1, lens, aspect: frame });
      expect(printsOnStar(preset, frame)).toBe(0);
      const kept = preset.cards.every((card) => size(card) === 1.1);
      if (frame === 2 / 3 && cards >= 2) expect(kept).toBe(true);
      if (frame >= 1) expect(kept).toBe(true);
      // With the star of 1.1 restored, a card the preset sized shows a print on its star.
      if (!kept) {
        const today = { ...preset, cards: preset.cards.map((card) => ({ ...card, scene: { ...(card.scene as object), elements: [{ ...starElement(card), width: 1.1, height: 1.1 }] } })) };
        expect(printsOnStar(today as unknown as typeof preset, frame)).toBeGreaterThan(0);
      }
    }
    // One card at the default aspect: the 1.1 star reaches the label's plate, so it is sized.
    expect(size(resolveLayeredChartPreset({ scale: "tabletop", cards: 1, focusDistanceM: 1, lens }).cards[0]!)).toBeCloseTo(0.889, 3);
  });

  it("tells labels under 1 m apart with tenths, then hundredths, of a millimeter, and refuses a spacing they cannot tell apart (#832)", () => {
    // The issue's macro scene: a 0.2 mm first step at 0.3 m printed "300 mm" four times; now five different labels.
    const macro = resolveLayeredChartPreset({ scale: "macro", focusDistanceM: 0.3, lens, spacing: { firstStepM: 0.0002 } });
    expect(macro.cards.map((c) => +(c.distanceM * 1000).toFixed(3))).toEqual([299.502, 299.8, 300, 300.2, 300.5]);
    expect(macro.cards.map((c) => c.depthLabelText)).toEqual(["299.5 mm", "299.8 mm", "300.0 mm", "300.2 mm", "300.5 mm"]);
    // Hundredths where tenths repeat; under 10 mm (tenths already printed) hundredths; meters keep their own decimals.
    expect(layeredDepthLabelTexts([0.29951, 0.29954, 0.3])).toEqual(["299.51 mm", "299.54 mm", "300.00 mm"]);
    expect(layeredDepthLabelTexts([0.00951, 0.00954])).toEqual(["9.51 mm", "9.54 mm"]);
    expect(layeredDepthLabelTexts([0.5, 0.5002, 150, 2])).toEqual(["500.0 mm", "500.2 mm", "150 m", "2.00 m"]);
    expect(layeredDepthLabelTexts([0.5, 0.501, 1.001, 1.002])).toEqual(["500 mm", "501 mm", "1.001 m", "1.002 m"]);
    // Past hundredths a caller's scene can still repeat (it is drawn as given); the preset refuses the spacing, naming spacing.firstStepM.
    expect(layeredDepthLabelTexts([0.3, 0.300001])).toEqual(["300.00 mm", "300.00 mm"]);
    const tiny = { scale: "macro" as const, focusDistanceM: 0.3, lens, spacing: { firstStepM: 0.000001 } };
    expect(() => resolveLayeredChartPreset(tiny)).toThrow(/^spacing\.firstStepM is too small for the depth labels: two cards near 300 mm print the same label at hundredths of a millimeter\.$/);
    let details: unknown;
    try { resolveLayeredChartPreset(tiny); } catch (error) { details = (error as { details?: unknown }).details; }
    expect(details).toMatchObject({ option: "spacing.firstStepM" });
    expect((details as { valueM: number }).valueM).toBeCloseTo(0.3, 5);
    // The focus limit's answer for a nearest card at 290 mm is refused for its labels, so it is thrown, also with a focus distance (#881);
    // from 2.31.0 (#878) the same step from 1 m (labels in meters) is refused too.
    expect(() => calculateLayeredChartPresetFocusLimit({ ...tiny, nearestCardDistanceM: 0.29 })).toThrow(/^spacing\.firstStepM is too small for the depth labels: two cards near 290 mm/);
    let meters: { message: string; details?: { option: string; valueM: number } } | undefined;
    try { resolveLayeredChartPreset({ ...tiny, focusDistanceM: 2 }); } catch (error) { meters = error as typeof meters; }
    expect(meters!.message).toMatch(/^spacing\.firstStepM is too small for the depth labels: two cards near 2\.00 m print the same label at hundredths of a millimeter\.$/);
    expect(meters!.details!.option).toBe("spacing.firstStepM");
    expect(meters!.details!.valueM).toBeCloseTo(2, 5);
  });

  it("tells labels from 1 m apart with up to five decimals, and refuses labels that still repeat, with or without spacing (#878)", () => {
    const texts = (input: Parameters<typeof resolveLayeredChartPreset>[0]): string[] => resolveLayeredChartPreset(input).cards.map((c) => c.depthLabelText);
    // 0.1 mm and 0.03 mm steps at 999,000 m printed "999000.000 m" nine times; now nine different labels.
    expect(texts({ scale: "large", cards: 9, focusDistanceM: 999_000, lens, spacing: { firstStepM: 0.0001, stepRatio: 1 } })).toEqual(
      ["998999.9996 m", "998999.9997 m", "998999.9998 m", "998999.9999 m", "999000.0000 m", "999000.0001 m", "999000.0002 m", "999000.0003 m", "999000.0004 m"]);
    expect(texts({ scale: "large", cards: 9, focusDistanceM: 999_000, lens, spacing: { firstStepM: 0.00003, stepRatio: 1 } })).toEqual(
      ["998999.99988 m", "998999.99991 m", "998999.99994 m", "998999.99997 m", "999000.00000 m", "999000.00003 m", "999000.00006 m", "999000.00009 m", "999000.00012 m"]);
    // In ordinary reach: a 0.2 mm first step at 2 m printed "2.000 m" four times.
    expect(texts({ scale: "tabletop", focusDistanceM: 2, lens, spacing: { firstStepM: 0.0002 } })).toEqual(["1.9995 m", "1.9998 m", "2.0000 m", "2.0002 m", "2.0005 m"]);
    // Across 1 m: a distance whose millimeters round to 1000 is a meter label, and with four decimals it reads 0.9996 m.
    expect(texts({ scale: "large", cards: 9, focusDistanceM: 1.0005, lens, spacing: { firstStepM: 0.0003, stepRatio: 1 } })).toEqual(
      ["999 mm", "0.9996 m", "0.9999 m", "1.0002 m", "1.0005 m", "1.0008 m", "1.0011 m", "1.0014 m", "1.0017 m"]);
    // Without spacing: a focus distance far smaller than the scale's first step crowds the front cards toward half of it ("2.51 mm" twice).
    // The preset refuses it, naming focusDistanceM; with spacing the text is #832's (above, in both units).
    let error: { message: string; details?: { option: string; valueM: number } } | undefined;
    try { resolveLayeredChartPreset({ scale: "large", cards: 9, focusDistanceM: 0.005, lens: { focalLengthMm: 2 } }); } catch (thrown) { error = thrown as typeof error; }
    expect(error).toBeInstanceOf(InvalidConfigurationError);
    expect(error!.message).toMatch(/^focusDistanceM is too close for the depth labels: two cards near 2\.5 mm print the same label at hundredths of a millimeter; focus farther or use a smaller scale\.$/);
    expect(error!.details).toEqual({ option: "focusDistanceM", valueM: error!.details!.valueM });
    expect(formatDistance(error!.details!.valueM)).toBe("2.5 mm");
    // At the extreme four cards fell at exactly one distance, which the scene refused; the preset refuses it, naming focusDistanceM.
    expect(() => resolveLayeredChartPreset({ scale: "macro", cards: 9, focusDistanceM: 1e-300, lens: { focalLengthMm: 1e-305 } })).toThrow(/^focusDistanceM is too close for the depth labels/);
  });

  it("keeps the 2.30.0 labels wherever they did not repeat (#832, #878)", () => {
    // The 2.30.0 function: extra decimals for labels from 1 m only.
    const before = (distancesM: readonly number[]): string[] => {
      const meters = (d: number): boolean => Math.round(d * 1000) >= 1000, figures = (d: number): number => +d.toFixed(2) < 10 ? 2 : +d.toFixed(1) < 100 ? 1 : 0;
      const text = (d: number, extra: number): string => meters(d) && extra > figures(d) ? d.toFixed(extra) + " m" : formatDistance(d);
      let texts: string[] = [];
      for (let extra = 0; extra <= 3; extra++) {
        texts = distancesM.map((d) => text(d, extra));
        const printed = texts.filter((_, k) => meters(distancesM[k]!));
        if (new Set(printed).size === printed.length) break;
      }
      return texts;
    };
    let checked = 0;
    for (const scale of ["macro", "tabletop", "large"] as const) for (let cards = 1; cards <= 9; cards++)
      for (const focusDistanceM of [0.06, 0.1, 0.2, 0.3, 0.5, 0.8, 0.95, 0.999, 1, 1.5, 3, 10, 99.9, 150, 1000]) {
        let preset: ReturnType<typeof resolveLayeredChartPreset>;
        try { preset = resolveLayeredChartPreset({ scale, cards, focusDistanceM, lens }); } catch { continue; }
        const distances = preset.cards.map((c) => c.distanceM);
        // Every compared preset printed no label twice in 2.30.0; where one did, the labels change (below).
        expect(new Set(before(distances)).size).toBe(cards);
        expect(layeredDepthLabelTexts(distances)).toEqual(before(distances));
        expect(preset.cards.map((c) => c.depthLabelText)).toEqual(before(distances));
        checked++;
      }
    expect(checked).toBeGreaterThan(350);
    // With the default spacing too labels change where 2.30.0 repeated them: macro, 3 cards, focus 51.49 mm printed "51 mm|51 mm|52 mm".
    const macro = resolveLayeredChartPreset({ scale: "macro", cards: 3, focusDistanceM: 0.05149, lens }), distances = macro.cards.map((c) => c.distanceM);
    expect(before(distances)).toEqual(["51 mm", "51 mm", "52 mm"]);
    expect(macro.cards.map((c) => c.depthLabelText)).toEqual(["50.5 mm", "51.5 mm", "52.5 mm"]);
    // Near every half millimeter up to 1 m, and from 1 m (#878): macro, 3 cards at 511.5 mm and 2 cards at 1.0355 m.
    for (const [cards, focusDistanceM, labels] of [[3, 0.5115, ["510.5 mm", "511.5 mm", "512.5 mm"]], [2, 1.0355, ["1.0355 m", "1.0365 m"]]] as const) {
      const pinned = resolveLayeredChartPreset({ scale: "macro", cards, focusDistanceM, lens }), at = pinned.cards.map((c) => c.distanceM);
      expect(new Set(before(at)).size).toBeLessThan(cards);
      expect(pinned.cards.map((c) => c.depthLabelText)).toEqual(labels);
    }
  });

  it("keeps the plate inside the card and its border at 9 cards with the longest labels, over frame aspects (#813, #816)", () => {
    // #832: 0.03 mm steps at 0.3 m print hundredths of a millimeter ("299.88 mm"), the longest labels under 1 m.
    // #878: 0.03 mm steps at 999,000 m print five decimals ("998999.99988 m"), the longest labels there are.
    for (const frameAspect of [0.1, 2 / 3, 1, 3]) for (const [focusDistanceM, firstStepM] of [[0.3, 0.0001], [0.3, 0.00003], [999_000, 0.0001], [999_000, 0.00003]] as const) {
      const preset = resolveLayeredChartPreset({ scale: "large", cards: 9, focusDistanceM, lens, aspect: frameAspect, spacing: { firstStepM, stepRatio: 1 }, pointLights: false });
      if (firstStepM === 0.00003) expect(preset.cards.every((c) => (focusDistanceM < 1 ? /^\d{3}\.\d{2} mm$/u : /^\d{6}\.\d{5} m$/u).test(c.depthLabelText))).toBe(true);
      const scene = resolveLayeredChartScene({ scene: preset, aspect: frameAspect });
      preset.cards.forEach((card, k) => {
        const a = card.height / card.width, half = card.width / 2, surface = scene.surfaces[k]!, plate = surface.materials.length - 2, b = 0.04 * Math.min(1, a);
        // Every one of the 201 × 201 samples is checked; the plate samples outside the border are collected and asserted once per
        // card, because one expect() per plate sample (about 425,000 over the 16 cases) cost about two thirds of the test's time.
        let plates = 0;
        const outside: [number, number][] = [];
        for (let j = 0; j <= 200; j++) for (let i = 0; i <= 200; i++) {
          const u = -1 + 2 * i / 200, v = -a + 2 * a * j / 200;
          if (surface.materialAt(card.centerU + u * half, card.centerV + v * half) !== plate) continue;
          plates++;
          if (!(Math.abs(u) < 1 - b && Math.abs(v) < a - b)) outside.push([u, v]);
        }
        expect({ frameAspect, focusDistanceM, firstStepM, card: k, outside }).toEqual({ frameAspect, focusDistanceM, firstStepM, card: k, outside: [] });
        expect(plates).toBeGreaterThan(0);
      });
    }
  });

  it("prints a border on the preset's cards by default, off with border: false, and none on scenes that do not ask (#816)", () => {
    const preset = resolveLayeredChartPreset({ scale: "tabletop", cards: 3, focusDistanceM: 1, lens });
    expect(preset.cards.every((c) => c.border === true)).toBe(true);
    expect(resolveLayeredChartPreset({ scale: "tabletop", cards: 3, focusDistanceM: 1, lens, border: false }).cards.every((c) => c.border === undefined)).toBe(true);
    expect(() => resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens, border: 1 as never })).toThrow(/border must be a boolean/);
    expect(() => resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1, { border: "yes" })] } })).toThrow(/border must be a boolean/);
    const scene = resolveLayeredChartScene({ scene: preset, aspect }), c = preset.cards[1]!, s = scene.surfaces[1]!, ink = s.materials.length - 1;
    expect(s.materials[ink]).toEqual({ kind: "neutral", reflectance: 0.05 });
    const a = c.height / c.width, half = c.width / 2, b = 0.04 * Math.min(1, a), at = (u: number, v: number): number => s.materialAt(c.centerU + u * half, c.centerV + v * half);
    for (const t of [-0.9, -0.3, 0, 0.5]) {
      expect([at(-1 + b / 2, t * a), at(1 - b / 2, t * a), at(t, -a + b / 2), at(t, a - b / 2)]).toEqual([ink, ink, ink, ink]);
      expect(at(-1 + 1.5 * b, t * a)).not.toBe(ink);
    }
    // A card the scene does not border: its materials and print as before.
    const plain = resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1), card(2)] } }).surfaces[0]!;
    expect(plain.materials).toEqual([{ kind: "neutral", reflectance: 0.4 }]);
    expect(plain.materialAt(-0.25 + 0.001, 0)).toBe(0);
    // A border without a label adds only the ink.
    const bordered = resolveLayeredChartScene({ aspect, scene: { kind: "layered-chart", cards: [card(1, { border: true }), card(2)] } }).surfaces[0]!;
    expect(bordered.materials).toEqual([{ kind: "neutral", reflectance: 0.4 }, { kind: "neutral", reflectance: 0.05 }]);
    expect([bordered.materialAt(-0.25 + 0.001, 0), bordered.materialAt(0, 0)]).toEqual([1, 0]);
    // The surface under a border point is still the card.
    expect(calculateLayeredChartSurfaceAt({ scene: preset, aspect, u: c.centerU + (1 - b / 2) * half, v: c.centerV })).toMatchObject({ kind: "card", index: 1 });
  });

  it("renders a focused card's border darker than its face (#816)", async () => {
    const W = 576, H = 384, preset = resolveLayeredChartPreset({ scale: "tabletop", cards: 3, focusDistanceM: 1, lens, aspect: H / W, pointLights: false });
    const result = await simulateCapture({ scene: preset, subjectDistanceM: 1, lens: { ideal: { focalLengthMm: 50 }, fNumber: 8, focusDistanceM: 1 },
      sensor: { pixelPitchMicrometers: 6, spectralStepNanometers: 40 }, output: { width: W, height: H }, exposure: { mode: "manual", shutterSeconds: 1 / 250, iso: 100 } });
    const c = preset.cards[1]!, a = c.height / c.width, half = c.width / 2, b = 0.04 * Math.min(1, a), samples = result.image.samples, channels = samples.length / (W * H);
    const pixel = (u: number, v: number): number => {
      const x = Math.floor((u + 1) / 2 * W), y = Math.floor((H / W - v) / (2 * H / W) * H);
      let sum = 0;
      for (let k = 0; k < channels; k++) sum += samples[(y * W + x) * channels + k]!;
      return sum;
    };
    // The right border's darkest pixel against the face just inside it, below the label and right of the star (the border is
    // about 3.5 pixels wide here).
    const v = c.centerV - 0.6 * a * half, edge = c.centerU + half, step = 2 / W;
    const border = Math.min(...[0.5, 1.5, 2.5].map((k) => pixel(edge - k * step, v))), face = pixel(c.centerU + (1 - 6 * b) * half, v);
    expect(face).toBeLessThan(3 * 250);
    expect(border).toBeLessThan(0.3 * face);
  }, scaledTimeout(120_000));

  it("reports each card's star center where the print's star is centered (#819)", () => {
    for (const scale of ["macro", "tabletop", "large"] as const) for (const cards of [1, 5, 9]) {
      const focusDistanceM = { macro: 0.1, tabletop: 1, large: 5 }[scale], preset = resolveLayeredChartPreset({ scale, cards, focusDistanceM, lens });
      const scene = resolveLayeredChartScene({ scene: preset, aspect });
      preset.cards.forEach((card, k) => {
        const { u, v } = card.starCenter, s = scene.surfaces[k]!, r = 0.5 * 0.9 * 1.1 * card.width / 2;
        // A Siemens star of 36 cycles is symmetric through its center: points opposite each other show the same sector.
        for (let i = 0; i < 400; i++) {
          const angle = 2 * Math.PI * (i + 0.37) / 400, rho = r * (0.05 + 0.9 * ((i * 0.618) % 1)), du = rho * Math.cos(angle), dv = rho * Math.sin(angle);
          expect(s.materialAt(u + du, v + dv)).toBe(s.materialAt(u - du, v - dv));
        }
        // ...and a small circle around the center crosses all 72 sectors.
        let changes = 0;
        for (let i = 0; i < 720; i++) changes += s.materialAt(u + 0.02 * r * Math.cos(2 * Math.PI * i / 720), v + 0.02 * r * Math.sin(2 * Math.PI * i / 720)) !==
          s.materialAt(u + 0.02 * r * Math.cos(2 * Math.PI * (i + 1) / 720), v + 0.02 * r * Math.sin(2 * Math.PI * (i + 1) / 720)) ? 1 : 0;
        expect(changes).toBe(72);
        if (k === cards - 1) expect(calculateLayeredChartSurfaceAt({ scene: preset, aspect, u, v })).toMatchObject({ kind: "card", index: k });
      });
    }
  });
});

describe("layered chart scenes: kernel radius bound (#764)", () => {
  const bokehs: DefocusBokehOptions[] = [{ blades: { count: 7 } }, { blades: { count: 5, curvature: 0.4, firstBladeEdgeAngleDegrees: 12 } },
    { sphericalAberration: { w040Micrometers: 0.6, atFNumber: 2 } }, { sphericalAberration: { w040Micrometers: -0.8, atFNumber: 1.4 } },
    { blades: { count: 9 }, sphericalAberration: { w040Micrometers: 0.4, atFNumber: 2.8 }, catsEye: { apertures: [{ radiusMm: 9, shiftPerTanFieldMm: 40 }] } }];
  const scene: LayeredChartScene = { kind: "layered-chart", cards: [card(0.7), card(1), card(1.3)], backPlane: { distanceM: 4 } };

  it("exports the bounds the layered sum enforces", () => {
    expect(LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites).toBe(LAYERED_EDGE_MAXIMUM_KERNEL_RADIUS_SITES);
    expect(LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites).toEqual({ disc: DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES, shaped: 128 });
    expect(Object.isFrozen(LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites)).toBe(true);
  });

  // #866: one case per focal length, aperture and pixel pitch, so that no case carries the whole sweep's kernel builds.
  const sweep = [35, 85].flatMap((focalLengthMm) => [1.4, 2.8, 8].flatMap((aperture) => [2.5, 9].map((pixelPitchMicrometers) => ({ focalLengthMm, aperture, pixelPitchMicrometers }))));
  // Building the kernel costs time under coverage: build those within 96 sites (the layered bound and above), the radius alone for the rest.
  const BUILT_WITHIN_SITES = 96;

  it.each(sweep)("gives the radius of the kernel the facade builds, for discs and shaped kernels: $focalLengthMm mm, f/$aperture, $pixelPitchMicrometers µm", ({ focalLengthMm, aperture, pixelPitchMicrometers }) => {
    const lens = { focalLengthMm, aperture, focusDistanceM: 1, pixelPitchMicrometers };
    const depths = layeredChartDepths(resolveLayeredChartScene({ aspect, scene }), { ...lens, circleOfConfusionMm: 0.03 });
    const discs = calculateLayeredChartKernelRadii({ scene, ...lens });
    expect(discs.map((r) => [r.kind, r.index])).toEqual(depths.map((d) => [d.kind, d.index]));
    discs.forEach((r, k) => {
      const c = depths[k]!.defocusDiameterSites, built = c > 0 && r.kernelRadiusSites <= DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES ? createDefocusDiscSiteKernel(c) : null;
      expect(r.kernelRadiusSites).toBe(built ? built.radius : c > 0 ? Math.ceil(c / 2 - 0.5) : 0);
      expect(r.withinBound).toBe(r.kernelRadiusSites <= LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites.disc);
    });
    expect(discs[1]!.kernelRadiusSites).toBe(0);
    for (const bokeh of bokehs) {
      const shaped = calculateLayeredChartKernelRadii({ scene, ...lens, defocus: { model: "geometric-disc", ...bokeh } }), options = resolveDefocusBokehOptions(bokeh, "lens.defocus");
      shaped.forEach((r, k) => {
        const d = depths[k]!;
        if (!(d.defocusDiameterSites > 0)) { expect(r.kernelRadiusSites).toBe(0); return; }
        const parameters = { diameterSites: d.defocusDiameterSites, side: d.distanceM > 1 ? 1 as const : -1 as const, fNumber: aperture, focalLengthMm, pitchMicrometers: pixelPitchMicrometers, options };
        expect(r.kernelRadiusSites).toBe(defocusBokehKernelRadius(parameters));
        if (r.kernelRadiusSites <= BUILT_WITHIN_SITES) {
          expect(r.kernelRadiusSites).toBe(createDefocusBokehSiteKernel(parameters).radius);
          expect(r.kernelRadiusSites).toBe(calculateDefocusBokehKernel({ focalLengthMm, aperture, focusDistanceM: 1, subjectDistanceM: d.distanceM, pixelPitchMicrometers, bokeh }).value.kernelRadiusSites);
        } else if (r.kernelRadiusSites > DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES) expect(() => createDefocusBokehSiteKernel(parameters)).toThrow(InvalidScientificInputError);
        expect(r.withinBound).toBe(r.kernelRadiusSites <= LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites.shaped);
      });
    }
  });

  it("builds more than 100 shaped kernels over that sweep", () => {
    const shapedBuilt = sweep.flatMap((lens) => bokehs.flatMap((bokeh) => calculateLayeredChartKernelRadii({ scene, ...lens, focusDistanceM: 1, defocus: { model: "geometric-disc", ...bokeh } })))
      .filter((r) => r.kernelRadiusSites > 0 && r.kernelRadiusSites <= BUILT_WITHIN_SITES).length;
    expect(shapedBuilt).toBeGreaterThan(100);
  });

  it("applies the single-plane bound to one card without a back plane, and validates its input", () => {
    const one: LayeredChartScene = { kind: "layered-chart", cards: [card(0.5)] }, lens = { focalLengthMm: 50, aperture: 1.4, focusDistanceM: 1 };
    // The blur at 0.5 m: c ≈ 1.88 mm; at 3 µm about 626 sites across, radius 313: within the disc's bounds (512 with or without
    // edges), past the shaped kernel's edge bound (128), within the single-plane bound.
    const [disc] = calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 3 });
    expect(disc!.kernelRadiusSites).toBeGreaterThan(128);
    expect(disc!.withinBound).toBe(true);
    const back = { ...one, backPlane: { distanceM: 3 } }, blades = { model: "geometric-disc" as const, blades: { count: 7 } };
    expect(calculateLayeredChartKernelRadii({ scene: back, ...lens, pixelPitchMicrometers: 3 })[0]!.withinBound).toBe(true);
    expect(calculateLayeredChartKernelRadii({ scene: back, ...lens, pixelPitchMicrometers: 3, defocus: blades })[0]!.withinBound).toBe(false);
    expect(calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 3, defocus: blades })[0]!.withinBound).toBe(true);
    const catsEye = { model: "geometric-disc" as const, catsEye: { apertures: [{ radiusMm: 30, shiftPerTanFieldMm: 40 }] } };
    expect(calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 3, defocus: catsEye })[0]!.withinBound).toBe(false);
    expect(calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 1 })[0]!.withinBound).toBe(false);
    expect(() => calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 2, extra: 1 } as never)).toThrow(/unknown field "extra"/);
    expect(() => calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 2, defocus: { model: "gaussian" } as never })).toThrow(/geometric-disc/);
    expect(() => calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 2, defocus: { model: "geometric-disc", blades: { count: 2 } } })).toThrow(InvalidScientificInputError);
    expect(() => calculateLayeredChartKernelRadii({ scene: { ...one, cards: [] }, ...lens, pixelPitchMicrometers: 2 })).toThrow(InvalidConfigurationError);
    expect(() => calculateLayeredChartKernelRadii({ scene: one, ...lens, pixelPitchMicrometers: 0 })).toThrow(InvalidScientificInputError);
  });

  // One case per render or refusal. The spectral step is 100 nm, the coarsest a request takes (4 nodes): this case checks the radius
  // bound, and the step is its cost setting. Since #888 the layered sum reads the surfaces' tiles band by band, so the step no longer
  // decides whether they are filled again for each lattice point (80 nm: 33 to 46 s before #888, 3.7 s after; 100 nm: about 3 s).
  describe("matches the renderer: a radius within the bound renders, one outside is refused with the same number", () => {
    // A card in focus over part of the frame and a far back plane behind it whose blur sets the radius (the pitch is chosen for it).
    const scene: LayeredChartScene = { kind: "layered-chart", cards: [{ ...card(1), centerU: -0.3, width: 0.6, height: 0.3 }], backPlane: { distanceM: 100 } };
    const lens = { focalLengthMm: 50, fNumber: 4, focusDistanceM: 1 };
    const micrometres = calculateDefocusCircle({ focalLengthMm: 50, aperture: 4, focusDistanceM: 1, subjectDistanceM: 100 }).value.diameterMm * 1000;
    const request = (pitch: number, defocus?: SimulateCaptureOptions["lens"] extends infer L ? L extends { defocus?: infer D } ? D : never : never): SimulateCaptureOptions =>
      ({ scene, subjectDistanceM: 1, lens: { ...lens, ...(defocus ? { defocus } : {}) }, sensor: { pixelPitchMicrometers: pitch, spectralStepNanometers: 100 }, output: { width: 12, height: 8 },
        exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } });
    const radii = (pitch: number, defocus?: { model: "geometric-disc" } & DefocusBokehOptions): number[] =>
      calculateLayeredChartKernelRadii({ scene, focalLengthMm: 50, aperture: 4, focusDistanceM: 1, pixelPitchMicrometers: pitch, ...(defocus ? { defocus } : {}) }).map((r) => r.kernelRadiusSites);
    // A shaped kernel (seven blades): the largest blur on a half-site grid whose radius is within the shaped bound, and the first past it.
    const blades = { model: "geometric-disc" as const, blades: { count: 7 } };
    const shapedSizes = (): { at: number; past: number } => {
      const sizes = Array.from({ length: 81 }, (_, i) => 200 + i / 2);
      return { at: sizes.filter((c) => radii(micrometres / c, blades)[1]! <= 128).pop()!, past: sizes.find((c) => radii(micrometres / c, blades)[1]! > 128)! };
    };

    // Discs: c / pitch = 1024.5 sites (radius 512, the bound) renders; 1026 (radius 513) is refused by the disc's own limit.
    it("renders a disc within the bound", async () => {
      await prepareLayeredChartScenes();
      expect(radii(micrometres / 1024.5)).toEqual([0, 512]);
      const within = await simulateCapture(request(micrometres / 1024.5));
      expect(within.scene.layers!.map((l) => l.defocusDiameterSites > 0)).toEqual([false, true]);
      expect(within.assumptions.find((a) => a.id === "scene.layers")!.value).toMatchObject({ kernelRadiusSites: [0, 512] });
    }, scaledTimeout(120_000));

    it("refuses a disc past the bound", async () => {
      await prepareLayeredChartScenes();
      expect(calculateLayeredChartKernelRadii({ scene, focalLengthMm: 50, aperture: 4, focusDistanceM: 1, pixelPitchMicrometers: micrometres / 1026 })[1]).toEqual(
        { kind: "back-plane", index: -1, kernelRadiusSites: 513, withinBound: false });
      await expect(simulateCapture(request(micrometres / 1026))).rejects.toThrow("The blur circle is 1,026 sites across; the engine renders at most 1,025 sites");
    }, scaledTimeout(120_000));

    // A shaped kernel at the shaped bound renders; just past it, refused with the function's radius.
    it("renders a shaped kernel within the bound", async () => {
      await prepareLayeredChartScenes();
      const { at } = shapedSizes(), [, inside] = radii(micrometres / at, blades);
      expect(inside).toBeGreaterThan(120);
      expect((await simulateCapture(request(micrometres / at, blades))).assumptions.find((a) => a.id === "scene.layers")!.value).toMatchObject({ kernelRadiusSites: [0, inside] });
    }, scaledTimeout(120_000));

    it("refuses a shaped kernel past the bound", async () => {
      await prepareLayeredChartScenes();
      const { past } = shapedSizes(), [, shaped] = radii(micrometres / past, blades);
      expect(shaped).toBeGreaterThan(128);
      await expect(simulateCapture(request(micrometres / past, blades))).rejects.toThrow(new RegExp("needs a kernel radius of " + shaped + " sites; at card edges the layered sum takes at most 128 for a shaped kernel"));
    }, scaledTimeout(120_000));
  });
});
