// SPDX-License-Identifier: Apache-2.0

/**
 * The layered chart preset (2.30.0, group L0): `resolveLayeredChartPreset` and the card prints a layered scene draws on its cards
 * besides their charts (the depth label). In a module of its own so that the layered sum's chunk carries none of it: a bundle
 * that calls the preset carries this module; a capture worker that calls `prepareLayeredChartScenes()` loads it beside the
 * layered sum, as its own on-demand chunk, and records it with `setLayeredCardPrint` (`image-plane-support.ts`), where the
 * scene module (`layered-chart-scene.ts`) reads it when a card's print is first sampled. It imports nothing of the scene module
 * at run time. 2.31.0 (#844): that loader keeps only six items, `layeredCardOverlay` and five texts (`layeredLayersText`, the text of
 * the `scene.layers` assumption; `layeredExpectedSignalText`, `layeredDefocusText`, `layeredFastCatsEyeText` and `layeredShapedKernelText`), so the worker's chunk
 * carries the card prints and those texts (moved here from the layered chunk to keep that chunk under its size limit; the two chunks
 * always load together) and not the preset's own functions.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { formatDistance, type DistanceErrorDetails } from "../core/distance-text.js";
import { DIGIT_SEGMENTS, NUMERAL_ADVANCE, NUMERAL_WIDTH, SEGMENTS } from "./chart-scenes.js";
import type { LayeredChartCard, LayeredChartScene, LayeredFrameRectangle } from "./layered-chart-scene.js";

// #820: an error that states a distance carries it in `details`.
const fail = (message: string, details?: DistanceErrorDetails): never => { throw Object.assign(new InvalidConfigurationError(message), details && { details }); };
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
 * From 2.30.0 (#813): the depth label's text of each labeled card of a scene, in the order given (distances in meters). Under 1 m:
 * whole millimeters and "mm" (tenths under 10 mm); from 1 m: meters and "m", with three significant figures (whole meters from
 * 100 m) and, where the cards would otherwise print the same text, the fewest extra decimals (up to three; from 2.31.0, #878, up to
 * five, hundredths of a millimeter) at which they differ. From 2.31.0 (#832) the labels under 1 m are told apart the same way: where
 * two would print the same text, all of them gain tenths, then hundredths, of a millimeter (the fewest at which they differ). Past
 * hundredths of a millimeter labels in either unit can still repeat, which the preset refuses (#878).
 */
export function layeredDepthLabelTexts(distancesM: readonly number[]): string[] {
  const meters = (d: number): boolean => Math.round(d * 1000) >= 1000;
  // Three significant figures: 2 decimals under 10 m, 1 under 100 m, 0 from 100 m (judged on the rounded text).
  const figures = (d: number): number => meters(d) ? (+d.toFixed(2) < 10 ? 2 : +d.toFixed(1) < 100 ? 1 : 0) : Math.round(d * 1e4) / 10 < 10 ? 1 : 0;
  // #820: formatDistance writes the same text; only the extra decimals that tell cards apart are written here.
  const text = (d: number, extra: number): string => extra <= figures(d) ? formatDistance(d) : meters(d) ? d.toFixed(extra) + " m" : (d * 1000).toFixed(extra) + " mm";
  // The fewest decimals (from 0, up to `most`) at which the labels of one unit differ.
  const decimals = (inMeters: boolean, most: number): number => {
    const group = distancesM.filter((d) => meters(d) === inMeters);
    let extra = 0;
    while (extra < most && new Set(group.map((d) => text(d, extra))).size < group.length) extra++;
    return extra;
  };
  const extraM = decimals(true, 5), extraMm = decimals(false, 2);
  return distancesM.map((d) => text(d, meters(d) ? extraM : extraMm));
}

/**
 * The label's glyphs in the seven-segment style of the chart numerals (`SEGMENTS`, a 0.6 × 1 cell, stroke 0.16, gap 0.22): the
 * digits, a period, a space and a lower-case "m" of three stems under a bar at the height of the middle segment.
 */
const GLYPH_GAP = NUMERAL_ADVANCE - NUMERAL_WIDTH;
const glyphWidth = (c: string): number => c >= "0" && c <= "9" ? NUMERAL_WIDTH : c === "." ? 0.16 : c === "m" ? 0.92 : 0.18;
function glyphRects(c: string): readonly (readonly [number, number, number, number])[] {
  const code = c.charCodeAt(0) - 48;
  if (code >= 0 && code <= 9) return [...DIGIT_SEGMENTS[code]!].map((k) => SEGMENTS[k]!);
  if (c === ".") return [[0, 0, 0.16, 0.16]];
  if (c === "m") return [[0, 0.42, 0.92, 0.58], [0, 0, 0.16, 0.58], [0.38, 0, 0.54, 0.58], [0.76, 0, 0.92, 0.58]];
  return [];
}

/**
 * Depth label geometry in the card's frame, for a text `units` glyph heights wide: glyphs of height 0.12 × the card's height (smaller if
 * the text would not fit the card's width), 4 % inset from the top-right corner, on a plate 0.15 × the glyph height wider on every side.
 */
function labelBox(units: number, cardAspect: number): { u0: number; v0: number; height: number; plate: LayeredFrameRectangle } {
  const inset = 0.04 * 2 * cardAspect, height = Math.min(0.24 * cardAspect, (2 - 2 * inset) / units);
  const width = units * height, u1 = 1 - inset, v1 = cardAspect - inset, pad = 0.15 * height;
  return { u0: u1 - width, v0: v1 - height, height, plate: { u0: u1 - width - pad, v0: v1 - height - pad, u1: u1 + pad, v1: v1 + pad } };
}
/** The label's plate alone (#831: the preset keeps its star off it), without the glyphs' shapes. */
function labelPlate(text: string, cardAspect: number): LayeredFrameRectangle {
  let units = -GLYPH_GAP;
  for (const c of text) units += glyphWidth(c) + GLYPH_GAP;
  return labelBox(units, cardAspect).plate;
}
function depthLabel(text: string, cardAspect: number): { glyphs: { x: number; rects: readonly (readonly [number, number, number, number])[] }[]; u0: number; v0: number; height: number;
  plate: LayeredFrameRectangle } {
  const glyphs: { x: number; rects: readonly (readonly [number, number, number, number])[] }[] = [];
  let units = -GLYPH_GAP;
  for (const c of text) { glyphs.push({ x: units + GLYPH_GAP, rects: glyphRects(c) }); units += glyphWidth(c) + GLYPH_GAP; }
  return { glyphs, ...labelBox(units, cardAspect) };
}
function labelInk(label: ReturnType<typeof depthLabel>, u: number, v: number): boolean {
  const x = (u - label.u0) / label.height, y = (v - label.v0) / label.height;
  if (y < 0 || y > 1 || x < 0) return false;
  for (const g of label.glyphs) for (const [x0, y0, x1, y1] of g.rects) if (x - g.x >= x0 && x - g.x <= x1 && y >= y0 && y <= y1) return true;
  return false;
}

/** From 2.30.0 (#816): the border's width, a share of the card's shorter side. */
const BORDER_SHARE = 0.02;

/**
 * Internal: the prints a layered scene draws over the chart of the card at `distanceM`, in the card's own frame (u = ±1 at its left
 * and right edges, v = ±cardAspect): −1 where the chart shows, else the print's material after the chart's: with a label, 0 on its
 * plate and 1 on its ink; the border (#816, inside the card, within 2 % of its shorter side of an edge) takes the ink, before the
 * label and the chart. `labeledDistancesM`: the distances of the scene's labeled cards, nearest first (the card's among them when
 * it is labeled).
 */
export function layeredCardOverlay(input: { cardAspect: number; labeledDistancesM: readonly number[]; distanceM: number; border: boolean }): (u: number, v: number) => number {
  const { cardAspect: a } = input, index = input.labeledDistancesM.indexOf(input.distanceM);
  const label = index < 0 ? undefined : depthLabel(layeredDepthLabelTexts(input.labeledDistancesM)[index]!, a), ink = label ? 1 : 0;
  const b = input.border ? BORDER_SHARE * 2 * Math.min(1, a) : 0;
  return (u, v) => {
    const x = Math.abs(u), y = Math.abs(v);
    if (b > 0 && x <= 1 && y <= a && (x >= 1 - b || y >= a - b)) return ink;
    if (!label) return -1;
    const plate = label.plate;
    return u >= plate.u0 && u <= plate.u1 && v >= plate.v0 && v <= plate.v1 ? (labelInk(label, u, v) ? 1 : 0) : -1;
  };
}

/**
 * Internal (2.31.0, #844): the text of the `scene.layers` assumption (`report` in layered-scene-setup.ts), in this module so that it
 * loads beside the layered sum, in the preset's chunk, not in the layered chunk. `full`: on the fast method, the full method's rows
 * per site (false on the full method); `breathing`: with a catalogue lens, its breathing scale; `midpoints`: with a moving camera,
 * the temporal midpoints; `rolling`: a rolling shutter; `chartSize`: the cards are placed in chart units.
 */
export function layeredLayersText(multi: boolean, backPlane: boolean, samples: number, full: number | false, mapped: boolean, lit: boolean,
  breathing: number | undefined, midpoints: number | undefined, rolling: boolean, chartSize: boolean): string {
  return "Layered chart scene (#652, docs/LAYERED_SCENES.md): " + (multi ?
        "opaque fronto-parallel cards in front of " + (backPlane ? "a back plane" : "the farthest card") + ", seen through a thin lens (geometric optics). " +
        "Each surface is blurred by its own kernel at its distance (the disc, or the shaped kernel of the bokeh options), and each kernel tap's pupil region counts only the share of its rays " +
        "that reach the surface past every nearer card, integrated in rows (exact along each row; " + samples + " rows per site of footprint" +
        (full ? ", the fast method; fast: false takes " + full + ")." : ", the full method)." ) +
        (mapped ? " #744: the sum is on the sensor's site lattice through the lens's projection, distortion and vignetting (each lattice point's frame point and field factor), each card " +
          "edge taken as its tangent line near the point (an approximation of second order in its curvature); every site takes the sum." :
          " Sites whose lattice points all see one surface take that surface's single-plane sum.") +
        (lit ? " #745: each surface point is lit by the illumination's blend and point sources at its own frame point, one light field over the frame's angles " +
          "(an approximation: no shadows between surfaces, no falloff with depth)." : "") +
        (breathing ? " #741: with a catalogue lens each surface's kernel is the lens's bokeh at its signed blur less the PSF's balancing defocus; the lens's PSF, with its axial color, " +
          "follows the sum per field zone (no opposite color fringes on either side of the focus plane). Occlusion uses each surface's nominal thin-lens ray map (an approximation)." +
          (breathing === 1 ? "" : " #748: focus breathing scales every surface's frame point by " + breathing + ".") : "") +
        (midpoints ? " #746: the camera turns about the entrance pupil (no parallax), so every surface moves together: each of the " + midpoints + " temporal midpoints is one layered sum " +
          "through the lens map at its instant, and a site's value is their mean" + (rolling ? ", each row at its own instants (rolling shutter)" : "") +
          " (16 midpoints are within 1 % of the local swing of 64; 0.95 % measured on a moving edge)." : "") +
        " Every site integrates its spectra against its own channel response; with lens.diffraction " +
        "each node's diffraction kernel follows the sum (the single-plane path's approximation, per layer). No light scattered between surfaces; flat, opaque Lambertian cards." :
        "one card without a back plane is a single-plane chart scene, rendered on the single-plane path at the card's distance.") +
      (!chartSize ? "" : " #761: chartSize places the cards in chart units (±1 at the chart's left and right edges at the subject distance); the far surface continues beyond the chart.") +
      " scene.layers reports each surface's distance, blur diameter and whether it lies within the depth of field at the circle of confusion of the frame's diagonal / 1500.";
}

/**
 * Internal (2.31.0, size pass): the text of a layered capture's `raw.expectedSignal` assumption (`noteElectrons` in
 * layered-scene-setup.ts), in this module for the reason of {@link layeredLayersText}: it loads beside the layered sum, in the preset's chunk.
 */
export const layeredExpectedSignalText = "#751: each native site's expected photo electrons are the layered sum the provider answers the environment with, integrated per site against the site's channel " +
  "response over its query offsets, spectral nodes and temporal midpoints when the site is read: the same terms as the environment chain, formed in another order, so they " +
  "can differ in the last bits. The sensor stage is the native one with each site's own seeds. One site of each CFA phase ran the full chain: its readout was " +
  "reproduced bit for bit and its electrons agreed within the tolerance.";

/** Internal (2.31.0, size pass): the texts of the layered sum's implied `lens.defocus` and of `fast.lens.catalogue.catsEye` (layered-scene-setup.ts), here as {@link layeredExpectedSignalText} is. */
export const layeredDefocusText = "A layered chart scene implies lens.defocus { model: \"geometric-disc\" }: each surface is blurred by the thin-lens disc of its own distance.";
export const layeredFastCatsEyeText = "Fast: the lens's bokeh leaves out its cat's eye (the pupil clipped by field position), so each surface's kernel is the axis kernel everywhere; the exact method " +
  "(fast: false, the default for DNG, JPEG and PNG) shapes it at each field zone.";

/**
 * Internal (2.31.0, release review): the end of the layered sum's refusal of a shaped kernel above its edge bound (`checkShaped` in
 * layered-scene-setup.ts), here as {@link layeredExpectedSignalText} is.
 */
export const layeredShapedKernelText = " for a shaped kernel (LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites). Reduce the defocus or the f-number's aperture.";

/** Internal: what the scene and setup modules read of this module once it is loaded (`setLayeredCardPrint`). */
export type LayeredCardPrint = readonly [overlay: typeof layeredCardOverlay, layersText: typeof layeredLayersText, expectedSignalText: string, defocusText: string, fastCatsEyeText: string,
  shapedKernelText: string];

// The staircase preset ----------------------------------------------------------------------------------------------------------

/** Preset scales: the first depth step from the focus plane. */
export const LAYERED_CHART_PRESET_SCALES = /* @__PURE__ */ Object.freeze({ macro: 0.001, tabletop: 0.01, large: 0.25 });
/** Growth of successive depth steps away from the focus plane (decision 5 of the 2.27.0 plan). */
export const LAYERED_CHART_PRESET_STEP_RATIO = 1.5;

/** From 2.30.0 (#812): the preset's depth spacing, `resolveLayeredChartPreset`'s `spacing`. */
export interface LayeredChartPresetSpacing {
  /** The first depth step behind the focus plane, meters, above 0. Default: the scale's ({@link LAYERED_CHART_PRESET_SCALES}). */
  firstStepM?: number;
  /** Growth of each further step, 1 (equal steps) to 100. Default {@link LAYERED_CHART_PRESET_STEP_RATIO}. */
  stepRatio?: number;
}

/**
 * From 2.31.0 (#830): the most luminous intensity the preset gives a back plane light, candela: `LAYERED_CHART_LIMITS.maximumCandela`,
 * written here because this module imports nothing of the scene module at run time.
 */
const MAXIMUM_CANDELA = 1e7;

/** The preset's inputs that fix its distances. */
interface PresetDepthInput { scale: keyof typeof LAYERED_CHART_PRESET_SCALES; cards?: number; lens: { focalLengthMm: number }; spacing?: LayeredChartPresetSpacing }
/** Validated distance inputs: card count, focal length (m), first step (m), step ratio, and whether a spacing was given. */
interface PresetDepths { n: number; f: number; first: number; ratio: number; spaced: boolean }

function presetDepthInput(record: Record<string, unknown>): PresetDepths {
  const first = LAYERED_CHART_PRESET_SCALES[record.scale as keyof typeof LAYERED_CHART_PRESET_SCALES];
  if (typeof record.scale !== "string" || !Object.hasOwn(LAYERED_CHART_PRESET_SCALES, record.scale))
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
  const { n, first, ratio } = input, front = (n - 1) >> 1, behind = n - 1 - front;
  const behindDistances: number[] = [];
  let d = s, step = first;
  // behind = ⌈(n − 1)/2⌉ ≥ front = ⌊(n − 1)/2⌋ (n an integer from 1 to 9): the steps behind the focus plane and one for the back plane.
  for (let i = 0; i <= behind; i++) { d += step; behindDistances.push(d); step *= ratio; }
  const distances = [...behindDistances.slice(0, front).map((b) => s * b / (2 * b - s)).reverse(), s, ...behindDistances.slice(0, behind)];
  return { distances, backPlaneDistanceM: d + step };
}

/**
 * The preset's distances at focus distance s: the cards nearest first and the back plane. Behind the focus plane
 * d_i = s + first·(1 + r + … + r^(i−1)); in front, the card matching d_i is at s·d_i/(2·d_i − s). Refuses (naming `spacing` when one
 * was given) a nearest card within 1.01 focal lengths, with `spacing` cards that rounding leaves at one distance, and a back plane beyond
 * 1e6 m (from 2.31.0, #876, also without `spacing`, naming `focusDistanceM`); from 2.31.0 (#832), with `spacing`, cards under 1 m whose
 * depth labels repeat at hundredths of a millimeter, and (#878) cards in either unit whose labels repeat there, with or without `spacing`.
 */
function presetDistances(s: number, input: PresetDepths): { distances: number[]; backPlaneDistanceM: number } {
  const { f, spaced } = input, { distances, backPlaneDistanceM } = presetArithmetic(s, input);
  // #932: a smaller scale is offered only where there is one (not for macro, the smallest; without spacing, `first` is the scale's step).
  const scale = input.first > 1e-3 ? " or use a smaller scale." : ".";
  if (distances[0]! <= 1.01 * f) fail("The nearest card (" + formatDistance(distances[0]!) + ") is within the lens's focal length; focus farther" +
    (spaced ? " or use a smaller spacing.firstStepM or spacing.stepRatio." : scale), { option: "nearestCardDistanceM", valueM: distances[0]!, limitM: 1.01 * f });
  if (spaced) {
    const all = [...distances, backPlaneDistanceM];
    for (let k = 1; k < all.length; k++) if (!(all[k]! > all[k - 1]!))
      fail("spacing.firstStepM is too small for the focus distance: two of the preset's surfaces fall at one distance (" + formatDistance(all[k]!) + ").",
        { option: "spacing.firstStepM", valueM: all[k]! });
  }
  // #876: with or without spacing; the scene takes no surface beyond 1e6 m.
  if (!(backPlaneDistanceM <= 1e6)) fail((spaced ? "spacing" : "focusDistanceM") + " puts the preset's back plane beyond 1000000 m (" + formatDistance(backPlaneDistanceM) + "); " +
    (spaced ? "use a smaller spacing.firstStepM or spacing.stepRatio." : "focus closer" + scale),
    { option: "backPlaneDistanceM", valueM: backPlaneDistanceM, limitM: 1e6 });
  // #832, #878: no two cards print one depth label (labels differ to hundredths of a millimeter at most).
  const texts = layeredDepthLabelTexts(distances), k = texts.findIndex((t, i) => texts.indexOf(t) < i);
  if (k >= 0) fail((spaced ? "spacing.firstStepM is too small" : "focusDistanceM is too close") + " for the depth labels: two cards near " + formatDistance(distances[k]!) +
    " print the same label at hundredths of a millimeter" + (spaced ? "." : "; focus farther" + scale),
    { option: spaced ? "spacing.firstStepM" : "focusDistanceM", valueM: distances[k]! });
  return { distances, backPlaneDistanceM };
}

/** From 2.30.0 (#819): a preset card, with the derived fields a scene ignores. */
export interface LayeredChartPresetCard extends LayeredChartCard {
  depthLabelText: string;
  starCenter: { u: number; v: number };
}
/** The preset's scene. */
export interface LayeredChartPresetScene extends LayeredChartScene {
  cards: LayeredChartPresetCard[];
}

/**
 * The staircase preset: `cards` cards (default 5, 1 to 9) with one at the focus distance, the rest stepping back and to the right,
 * each overlapping the one behind it, and a back plane with a grid of point lights two steps beyond the farthest card (the next two
 * steps of the series behind the focus plane).
 *
 * Spacing. Behind the focus plane the steps grow geometrically from a first step by a ratio r: d_i = s + first·(1 + r + … + r^(i−1)).
 * Without `spacing` the first step is the scale's (`macro` 1 mm, `tabletop` 10 mm, `large` 250 mm) and r is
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
 * small that two surfaces fall at one distance, a back plane beyond 1e6 m (from 2.31.0, #876, also without `spacing`: a focus distance
 * within the back plane's distance behind it of 1e6 m, 2.5 mm for `macro` with 1 card to 5.2 m for `large` with 9, naming
 * `focusDistanceM`) and, from 2.31.0 (#832, #878), cards that print the same depth label at hundredths of a millimeter: with `spacing`,
 * steps too small (`spacing.firstStepM`); without it, a focus distance far smaller than the scale's first step (`focusDistanceM`).
 *
 * Each card shows a Siemens star and its depth label (from 2.30.0 with its unit, #813) and, from 2.30.0 (#816), a dark border along
 * its edges that shows where it overlaps the next, unless `border: false`. From 2.30.0 (#819) each card also reports
 * `depthLabelText`, the characters its label prints, and `starCenter`, its star's center in frame units (where a distortion-free
 * rectilinear capture renders it); `resolveLayeredChartScene` ignores both. The lights' intensity, 0.05 cd per square meter of distance, gives every
 * scale the same illuminance at the lens (a starting value, to be revisited once the presets can be looked at). From 2.31.0 (#830) it is held at
 * `LAYERED_CHART_LIMITS.maximumCandela` (1e7 cd, a back plane beyond about 14,142 m), and the lights then report the intensity before the
 * hold, `uncappedLuminousIntensityCandela`, so the scene is one `resolveLayeredChartScene` accepts; the lights are then dimmer than that
 * rule gives.
 */
export function resolveLayeredChartPreset(input: PresetDepthInput & { focusDistanceM: number; aspect?: number; pointLights?: boolean; border?: boolean }): LayeredChartPresetScene {
  const record = allow(input, "resolveLayeredChartPreset input", ["scale", "cards", "focusDistanceM", "lens", "aspect", "pointLights", "spacing", "border"]);
  const depths = presetDepthInput(record);
  const s = finite(record.focusDistanceM, "focusDistanceM", 0, 1e6, true);
  const aspect = record.aspect === undefined ? 2 / 3 : finite(record.aspect, "aspect", 0.1, 10);
  for (const key of ["pointLights", "border"]) if (record[key] !== undefined && typeof record[key] !== "boolean") fail(key + " must be a boolean.");
  const { distances, backPlaneDistanceM: backPlaneDistance } = presetDistances(s, depths), n = depths.n;
  // Staircase: nearest card at the bottom left, each farther card up and to the right, overlapping it.
  const width = Math.min(0.9, 3 / (n + 2)), height = Math.min(1.2 * width, 2 * aspect * 0.6), margin = 0.05;
  const spanU = 2 - width - 2 * margin, spanV = 2 * aspect - height - 2 * margin;
  // #819: the labels' texts from the function the scene draws them with (every card is labeled), the star's center from its placement.
  const texts = layeredDepthLabelTexts(distances), cardAspect = height / width, starU = 0.35, starV = 0.1 * cardAspect;
  // #831: the star (radius 0.45 of its element's width, 0.495 at the element's 1.1) keeps its size unless it would reach the border's band
  // or the label's plate; there the element is half the card's shorter side wide (under a card aspect of 0.91), which clears both for every label.
  const band = BORDER_SHARE * 2 * Math.min(1, cardAspect), r = 0.495;
  const starSize = (text: string): number => {
    const plate = labelPlate(text, cardAspect), du = Math.max(plate.u0 - starU, 0, starU - plate.u1), dv = Math.max(plate.v0 - starV, 0, starV - plate.v1);
    return starU + r >= 1 - band || starV + r >= cardAspect - band || starV - r <= band - cardAspect || du * du + dv * dv <= r * r ? Math.min(1, cardAspect) : 1.1;
  };
  const cards: LayeredChartPresetCard[] = distances.map((distanceM, k) => {
    const t = n === 1 ? 0.5 : k / (n - 1), centerU = -1 + margin + width / 2 + t * spanU, centerV = -aspect + margin + height / 2 + t * spanV, size = starSize(texts[k]!);
    return { distanceM, centerU, centerV, width, height, depthLabel: true,
      ...(record.border === false ? {} : { border: true }), scene: { preset: "composite", background: { preset: "uniform", reflectance: 0.6 },
        elements: [{ scene: { preset: "siemens-star" }, centerU: starU, centerV: starV, width: size, height: size, mask: "ellipse" }] },
      depthLabelText: texts[k]!, starCenter: { u: centerU + starU * width / 2, v: centerV + starV * width / 2 } };
  });
  const candela = 0.05 * backPlaneDistance * backPlaneDistance;
  return { kind: "layered-chart", cards,
    backPlane: { distanceM: backPlaneDistance, reflectance: 0.05, ...(record.pointLights === false ? {} :
      { pointLights: { seed: 652, columns: 12, rows: Math.max(1, Math.round(12 * aspect)), jitter: 0.5, luminousIntensityCandela: Math.min(candela, MAXIMUM_CANDELA),
        ...(candela > MAXIMUM_CANDELA ? { uncappedLuminousIntensityCandela: candela } : {}) } }) } };
}

/** From 2.30.0 (#818): the preset's depth range at one focus distance. */
export interface LayeredChartPresetDepthRange {
  focusDistanceM: number;
  /** The nearest card's distance, meters. */
  nearestCardDistanceM: number;
  /** The farthest card's distance, meters. */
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
 * until the preset's own arithmetic puts the nearest card at or beyond D, and it is never within 1.01 focal lengths. Inputs are
 * validated as the preset's, with the same messages; `nearestCardDistanceM` must be above 0, and an answer beyond 1e6 m is refused.
 * From 2.31.0 (#881) the answer is checked as the preset checks it, whether or not `focusDistanceM` is given: an answer the preset
 * refuses is thrown, with the preset's own message where `spacing` is given, else naming `nearestCardDistanceM` (an answer whose back
 * plane is beyond 1e6 m, #876, or whose depth labels repeat, #878).
 *
 * From 2.31.0 (#834): a `focusDistanceM` the preset refuses (a nearest card within 1.01 focal lengths, a back plane beyond 1e6 m (#876),
 * cards that print the same depth label at hundredths of a millimeter (#832, #878), or with `spacing`, two surfaces at one distance)
 * still returns `minimumFocusDistanceM`, with `depthRange: null` and `refusal`: the preset's message and its `details` (#820). Without
 * such a distance `refusal` is absent.
 */
export function calculateLayeredChartPresetFocusLimit(input: PresetDepthInput & { nearestCardDistanceM: number; focusDistanceM?: number }):
  { minimumFocusDistanceM: number; depthRange: LayeredChartPresetDepthRange | null; refusal?: { message: string; details: DistanceErrorDetails } } {
  const record = allow(input, "calculateLayeredChartPresetFocusLimit input", ["scale", "cards", "lens", "spacing", "nearestCardDistanceM", "focusDistanceM"]);
  const depths = presetDepthInput(record);
  const D = finite(record.nearestCardDistanceM, "nearestCardDistanceM", 0, 1e6, true);
  const at = record.focusDistanceM === undefined ? undefined : finite(record.focusDistanceM, "focusDistanceM", 0, 1e6, true);
  const front = (depths.n - 1) >> 1;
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
  if (!(s <= 1e6)) fail("nearestCardDistanceM " + formatDistance(D) + " needs a focus distance beyond 1000000 m.", { option: "nearestCardDistanceM", valueM: D, limitM: 1e6 });
  const range = (focus: number): LayeredChartPresetDepthRange => {
    const { distances, backPlaneDistanceM } = presetDistances(focus, depths);
    return { focusDistanceM: focus, nearestCardDistanceM: distances[0]!, farthestCardDistanceM: distances[distances.length - 1]!, backPlaneDistanceM };
  };
  // #881: the answer is checked as the preset checks it, whether or not a focus distance is given. Without spacing the caller's option is
  // nearestCardDistanceM (#876); with spacing the preset's text names spacing already.
  let given = false;
  try {
    const answer = range(s);
    if (at === undefined) return { minimumFocusDistanceM: s, depthRange: answer };
    given = true;
    return { minimumFocusDistanceM: s, depthRange: range(at) };
  } catch (error) {
    if (!(error instanceof InvalidConfigurationError) || (!given && depths.spaced)) throw error;
    if (given) return { minimumFocusDistanceM: s, depthRange: null, refusal: { message: error.message, details: error.details! } };
    return fail("nearestCardDistanceM " + formatDistance(D) + " needs a focus distance (" + formatDistance(s) + ") that the preset refuses: " + error.message,
      { option: "nearestCardDistanceM", valueM: D });
  }
}
