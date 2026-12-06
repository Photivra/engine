// SPDX-License-Identifier: Apache-2.0

/**
 * The layered chart preset (2.30.0, group L0): `resolveLayeredChartPreset` and the card prints a layered scene draws on its cards
 * besides their charts (the depth label). In a module of its own so that the layered sum's chunk carries none of it: a bundle
 * that calls the preset carries this module; a capture worker that calls `prepareLayeredChartScenes()` loads it beside the
 * layered sum, as its own on-demand chunk, and records it with `setLayeredCardPrint` (`image-plane-support.ts`), where the
 * scene module (`layered-chart-scene.ts`) reads it when a card's print is first sampled. It imports nothing of the scene module
 * at run time.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { DIGIT_SEGMENTS, NUMERAL_ADVANCE, NUMERAL_WIDTH, SEGMENTS } from "./chart-scenes.js";
import type { LayeredChartCard, LayeredChartScene, LayeredFrameRectangle } from "./layered-chart-scene.js";

const fail = (message: string): never => { throw new InvalidConfigurationError(message); };
function finite(value: unknown, name: string, low: number, high: number, openLow = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < low || value > high || (openLow && value === low))
    fail(name + " must be a finite number " + (openLow ? "above " : "from ") + low + " to " + high + ".");
  return value as number;
}
function allow(record: unknown, name: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof record !== "object" || record === null || Array.isArray(record)) fail(name + " must be an object.");
  for (const key of Object.keys(record as object)) if (!keys.includes(key)) fail(name + " has unknown field \"" + key + "\".");
  return record as Record<string, unknown>;
}

// Card prints -------------------------------------------------------------------------------------------------------------------

/**
 * Internal: the depth label's text of each labeled card of a scene, in the order given (distances in metres): the distance in
 * whole millimetres.
 */
export function layeredDepthLabelTexts(distancesM: readonly number[]): string[] {
  return distancesM.map((d) => String(Math.round(d * 1000)));
}

/** Depth label geometry in the card's frame: digits of height 0.12 × the card's height, 4 % inset from the top-right corner. */
function depthLabel(text: string, cardAspect: number): { text: string; u0: number; v0: number; height: number; plate: LayeredFrameRectangle } {
  const height = 0.24 * cardAspect, units = text.length * NUMERAL_ADVANCE - (NUMERAL_ADVANCE - NUMERAL_WIDTH), inset = 0.04 * 2 * cardAspect;
  const width = units * height, u1 = 1 - inset, v1 = cardAspect - inset, pad = 0.15 * height;
  return { text, u0: u1 - width, v0: v1 - height, height, plate: { u0: u1 - width - pad, v0: v1 - height - pad, u1: u1 + pad, v1: v1 + pad } };
}
function numeralInk(label: { text: string; u0: number; v0: number; height: number }, u: number, v: number): boolean {
  const x = (u - label.u0) / label.height, y = (v - label.v0) / label.height;
  if (y < 0 || y > 1 || x < 0) return false;
  const k = Math.floor(x / NUMERAL_ADVANCE);
  if (k >= label.text.length) return false;
  const cx = x - k * NUMERAL_ADVANCE;
  for (const s of DIGIT_SEGMENTS[label.text.charCodeAt(k) - 48]!) {
    const [x0, y0, x1, y1] = SEGMENTS[s]!;
    if (cx >= x0 && cx <= x1 && y >= y0 && y <= y1) return true;
  }
  return false;
}

/**
 * Internal: the print a layered scene draws over the chart of the card at `distanceM`, in the card's own frame (u = ±1 at its left
 * and right edges, v = ±cardAspect): −1 where the chart shows, 0 on the depth label's plate, 1 on its ink. `labeledDistancesM`:
 * the distances of the scene's labeled cards, nearest first (the card's among them when it is labeled).
 */
export function layeredCardOverlay(input: { cardAspect: number; labeledDistancesM: readonly number[]; distanceM: number }): (u: number, v: number) => number {
  const index = input.labeledDistancesM.indexOf(input.distanceM);
  if (index < 0) return () => -1;
  const label = depthLabel(layeredDepthLabelTexts(input.labeledDistancesM)[index]!, input.cardAspect), plate = label.plate;
  return (u, v) => u >= plate.u0 && u <= plate.u1 && v >= plate.v0 && v <= plate.v1 ? (numeralInk(label, u, v) ? 1 : 0) : -1;
}

/** Internal: what the scene module reads of this module once it is loaded (`setLayeredCardPrint`). */
export interface LayeredCardPrint {
  layeredCardOverlay: typeof layeredCardOverlay;
}

// The staircase preset ----------------------------------------------------------------------------------------------------------

/** Preset scales: the first depth step from the focus plane. */
export const LAYERED_CHART_PRESET_SCALES = /* @__PURE__ */ Object.freeze({ macro: 0.001, tabletop: 0.01, large: 0.25 });
/** Growth of successive depth steps away from the focus plane (owner decision 5 of the 2.27.0 plan). */
export const LAYERED_CHART_PRESET_STEP_RATIO = 1.5;

/** From 2.30.0 (#812): the preset's depth spacing, `resolveLayeredChartPreset`'s `spacing`. */
export interface LayeredChartPresetSpacing {
  /** The first depth step behind the focus plane, metres, above 0. Default: the scale's ({@link LAYERED_CHART_PRESET_SCALES}). */
  firstStepM?: number;
  /** Growth of each further step, 1 (equal steps) to 100. Default {@link LAYERED_CHART_PRESET_STEP_RATIO}. */
  stepRatio?: number;
}

/** The preset's inputs that fix its distances. */
interface PresetDepthInput { scale: keyof typeof LAYERED_CHART_PRESET_SCALES; cards?: number; lens: { focalLengthMm: number }; spacing?: LayeredChartPresetSpacing }
/** Validated distance inputs: card count, focal length (m), first step (m), step ratio, and whether a spacing was given. */
interface PresetDepths { n: number; f: number; first: number; ratio: number; spaced: boolean }

function presetDepthInput(record: Record<string, unknown>): PresetDepths {
  const first = LAYERED_CHART_PRESET_SCALES[record.scale as keyof typeof LAYERED_CHART_PRESET_SCALES];
  if (typeof record.scale !== "string" || !Object.hasOwn(LAYERED_CHART_PRESET_SCALES, record.scale) || first === undefined)
    fail("scale must be \"macro\", \"tabletop\" or \"large\".");
  const count = record.cards === undefined ? 5 : record.cards;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 9) fail("cards must be an integer from 1 to 9.");
  const lens = allow(record.lens, "lens", ["focalLengthMm"]), f = finite(lens.focalLengthMm, "lens.focalLengthMm", 0, 1e5, true) / 1000;
  if (record.spacing === undefined) return { n: count as number, f, first: first!, ratio: LAYERED_CHART_PRESET_STEP_RATIO, spaced: false };
  const spacing = allow(record.spacing, "spacing", ["firstStepM", "stepRatio"]);
  return { n: count as number, f, spaced: true,
    first: spacing.firstStepM === undefined ? first! : finite(spacing.firstStepM, "spacing.firstStepM", 0, 1e6, true),
    ratio: spacing.stepRatio === undefined ? LAYERED_CHART_PRESET_STEP_RATIO : finite(spacing.stepRatio, "spacing.stepRatio", 1, 100) };
}

/** The preset's distances at focus distance s, unchecked (see presetDistances). */
function presetArithmetic(s: number, input: PresetDepths): { distances: number[]; backPlaneDistanceM: number } {
  const { n, first, ratio } = input, front = Math.floor((n - 1) / 2), behind = n - 1 - front;
  const behindDistances: number[] = [];
  let d = s, step = first;
  for (let i = 0; i < Math.max(behind, front) + 1; i++) { d += step; behindDistances.push(d); step *= ratio; }
  const distances = [...behindDistances.slice(0, front).map((b) => s * b / (2 * b - s)).reverse(), s, ...behindDistances.slice(0, behind)];
  return { distances, backPlaneDistanceM: behindDistances[behindDistances.length - 1]! + step };
}

/**
 * The preset's distances at focus distance s: the cards nearest first and the back plane. Behind the focus plane
 * d_i = s + first·(1 + r + … + r^(i−1)); in front, the card matching d_i is at s·d_i/(2·d_i − s). Refuses (naming `spacing` when one
 * was given) a nearest card within 1.01 focal lengths, cards that rounding leaves at one distance, and a back plane beyond 1e6 m.
 */
function presetDistances(s: number, input: PresetDepths): { distances: number[]; backPlaneDistanceM: number } {
  const { f, spaced } = input, { distances, backPlaneDistanceM } = presetArithmetic(s, input);
  if (distances[0]! <= 1.01 * f) fail("The nearest card (" + distances[0]!.toPrecision(3) + " m) is within the lens's focal length; focus farther or use a smaller " +
    (spaced ? "spacing.firstStepM or spacing.stepRatio." : "scale."));
  if (spaced) {
    const all = [...distances, backPlaneDistanceM];
    for (let k = 1; k < all.length; k++) if (!(all[k]! > all[k - 1]!))
      fail("spacing.firstStepM is too small for the focus distance: two of the preset's surfaces fall at one distance (" + all[k]! + " m).");
    if (!(backPlaneDistanceM <= 1e6)) fail("spacing puts the preset's back plane beyond 1e6 m (" + backPlaneDistanceM.toPrecision(3) + " m); use a smaller spacing.firstStepM or spacing.stepRatio.");
  }
  return { distances, backPlaneDistanceM };
}

/**
 * The staircase preset: `cards` cards (default 5, 1 to 9) with one at the focus distance, the rest stepping back and to the right,
 * each overlapping the one behind it, and a back plane with a grid of point lights two steps beyond the farthest card (the next two
 * steps of the series behind the focus plane).
 *
 * Spacing. Behind the focus plane the steps grow geometrically from a first step by a ratio r: d_i = s + first·(1 + r + … + r^(i−1)).
 * Without `spacing` the first step is the scale's (`macro` 1 mm, `tabletop` 1 cm, `large` 0.25 m) and r is
 * {@link LAYERED_CHART_PRESET_STEP_RATIO} (1.5). In front of the focus plane the cards are placed symmetric in defocus: the blur
 * diameter c = f²·|s − d|/(N·d·(s − f)) is proportional to |s − d|/d, so the front card matching d_i is at s·d_i/(2·d_i − s),
 * whatever the lens. More cards then sit where sharpness changes fastest.
 *
 * From 2.30.0 (#812), `spacing: { firstStepM, stepRatio }` sets either number (the other keeps its default); omitted, the scene is
 * the same as before, bit for bit. A wider spacing shows more of the change in blur, and costs more to render: each card's blur
 * diameter grows with its distance from the focus plane (the formula above), the layered sum's work at a card edge grows with the
 * square of the kernel radius, and a scene whose largest kernel radius is beyond `LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites`
 * is refused. `calculateLayeredChartKernelRadii` gives each surface's radius for a lens, aperture and pixel pitch before rendering.
 * Refused, naming the option: a first step that is not above 0, a ratio under 1, a nearest card within 1.01 focal lengths, steps so
 * small that two surfaces fall at one distance, and a back plane beyond 1e6 m.
 *
 * Each card shows a Siemens star and its depth label. The lights' intensity, 0.05 cd per square metre of distance, gives every
 * scale the same illuminance at the lens (a starting value, to be revisited once the presets can be looked at).
 */
export function resolveLayeredChartPreset(input: PresetDepthInput & { focusDistanceM: number; aspect?: number; pointLights?: boolean }): LayeredChartScene {
  const record = allow(input, "resolveLayeredChartPreset input", ["scale", "cards", "focusDistanceM", "lens", "aspect", "pointLights", "spacing"]);
  const depths = presetDepthInput(record);
  const s = finite(record.focusDistanceM, "focusDistanceM", 0, 1e6, true);
  const aspect = record.aspect === undefined ? 2 / 3 : finite(record.aspect, "aspect", 0.1, 10);
  if (record.pointLights !== undefined && typeof record.pointLights !== "boolean") fail("pointLights must be a boolean.");
  const { distances, backPlaneDistanceM: backPlaneDistance } = presetDistances(s, depths), n = depths.n;
  // Staircase: nearest card at the bottom left, each farther card up and to the right, overlapping it.
  const width = Math.min(0.9, 3 / (n + 2)), height = Math.min(1.2 * width, 2 * aspect * 0.6), margin = 0.05;
  const spanU = 2 - width - 2 * margin, spanV = 2 * aspect - height - 2 * margin;
  const cards: LayeredChartCard[] = distances.map((distanceM, k) => {
    const t = n === 1 ? 0.5 : k / (n - 1), cardAspect = height / width;
    return { distanceM, centerU: -1 + margin + width / 2 + t * spanU, centerV: -aspect + margin + height / 2 + t * spanV, width, height, depthLabel: true,
      scene: { preset: "composite", background: { preset: "uniform", reflectance: 0.6 },
        elements: [{ scene: { preset: "siemens-star" }, centerU: 0.35, centerV: 0.1 * cardAspect, width: 1.1, height: 1.1, mask: "ellipse" }] } };
  });
  return { kind: "layered-chart", cards,
    backPlane: { distanceM: backPlaneDistance, reflectance: 0.05, ...(record.pointLights === false ? {} :
      { pointLights: { seed: 652, columns: 12, rows: Math.max(1, Math.round(12 * aspect)), jitter: 0.5, luminousIntensityCandela: 0.05 * backPlaneDistance * backPlaneDistance } }) } };
}

/** From 2.30.0 (#818): the preset's depth range at one focus distance. */
export interface LayeredChartPresetDepthRange {
  focusDistanceM: number;
  /** The nearest card's distance, metres. */
  nearestCardDistanceM: number;
  /** The farthest card's distance, metres. */
  farthestCardDistanceM: number;
  backPlaneDistanceM: number;
}

/**
 * From 2.30.0 (#818): the smallest focus distance at which `resolveLayeredChartPreset`, given the same `scale`, `cards`, `lens` and
 * `spacing`, puts its nearest card at or beyond `nearestCardDistanceM` (a lens's minimum focus distance, for example), and the
 * preset's depth range: at `focusDistanceM` when given, else at the returned focus distance.
 *
 * Closed form, from the preset's own arithmetic. With F = ⌊(cards − 1)/2⌋ cards in front of the focus plane the nearest card mirrors
 * the card F steps behind it, b = s + S (S the sum of the first F steps), so it stands at s·b/(2b − s) = s(s + S)/(s + 2S), which
 * grows with s; for a nearest distance D, s is the positive root of s² + (S − D)·s − 2SD = 0. With no card in front (1 or 2 cards)
 * the nearest card is the one at the focus distance, s = D. The answer is then raised by a few units in the last place, if needed,
 * until the preset's own arithmetic puts the nearest card at or beyond D, and it is never a focus distance the preset refuses (a
 * nearest card within 1.01 focal lengths). Inputs are validated as the preset's, with the same messages; `nearestCardDistanceM`
 * must be above 0, and an answer beyond 1e6 m is refused.
 */
export function calculateLayeredChartPresetFocusLimit(input: PresetDepthInput & { nearestCardDistanceM: number; focusDistanceM?: number }):
  { minimumFocusDistanceM: number; depthRange: LayeredChartPresetDepthRange } {
  const record = allow(input, "calculateLayeredChartPresetFocusLimit input", ["scale", "cards", "lens", "spacing", "nearestCardDistanceM", "focusDistanceM"]);
  const depths = presetDepthInput(record);
  const D = finite(record.nearestCardDistanceM, "nearestCardDistanceM", 0, 1e6, true);
  const at = record.focusDistanceM === undefined ? undefined : finite(record.focusDistanceM, "focusDistanceM", 0, 1e6, true);
  const front = Math.floor((depths.n - 1) / 2);
  let S = 0, step = depths.first;
  for (let i = 0; i < front; i++) { S += step; step *= depths.ratio; }
  const root = (target: number): number => {
    if (front === 0) return target;
    const q = target - S, disc = Math.sqrt(q * q + 8 * S * target);
    return q >= 0 ? (q + disc) / 2 : 4 * S * target / (disc - q);
  };
  const nearest = (s: number): number => presetArithmetic(s, depths).distances[0]!;
  const bound = 1.01 * depths.f;
  let s = Math.max(root(D), root(bound));
  for (let k = 0; k < 64 && !(nearest(s) >= D && nearest(s) > bound); k++) s += Math.max(Number.MIN_VALUE, s * Number.EPSILON);
  if (!(s <= 1e6)) fail("nearestCardDistanceM " + D + " m needs a focus distance beyond 1e6 m.");
  const range = (focus: number): LayeredChartPresetDepthRange => {
    const { distances, backPlaneDistanceM } = presetDistances(focus, depths);
    return { focusDistanceM: focus, nearestCardDistanceM: distances[0]!, farthestCardDistanceM: distances[distances.length - 1]!, backPlaneDistanceM };
  };
  return { minimumFocusDistanceM: s, depthRange: range(at ?? s) };
}
