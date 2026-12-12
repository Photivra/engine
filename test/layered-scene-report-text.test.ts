// SPDX-License-Identifier: Apache-2.0
/**
 * The text of the `scene.layers` assumption, pinned whole (2.31.0, #844). The text moved from the layered chunk to the preset
 * chunk (`layeredLayersText` in layered-chart-preset.ts) so that the layered chunk keeps room under its bundle limit; these texts
 * were recorded on the code before the move (501f54e merged with release-2.31.0 at 3f02414), and each is compared as one string.
 * The requests cover every branch of the text: the full and the fast method, a back plane or the farthest card, a lens map,
 * mixed illumination, a catalogue lens with focus breathing, a moving camera under a rolling shutter, one card, and chartSize.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prepareLayeredChartScenes, simulateDisplayView, type LayeredChartScene, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const exposure = { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } as const;
const scene: LayeredChartScene = { kind: "layered-chart", cards: [
  { distanceM: 1, centerU: -0.45, centerV: -0.05, width: 1.0, height: 0.5, scene: { preset: "slanted-edge" } },
  { distanceM: 2, centerU: 0.3, centerV: 0.1, width: 0.9, height: 0.6, scene: { preset: "siemens-star", cycles: 12 } }],
backPlane: { distanceM: 4, reflectance: 0.5 } };
/** An ideal 50 mm lens on a 36 × 24 mm frame of 96 × 64 sites (375 µm). */
const base: SimulateCaptureOptions = { scene, subjectDistanceM: 2, lens: { ideal: { focalLengthMm: 50, widestFNumber: 1.2 }, fNumber: 5.6, focusDistanceM: 2 } as never,
  sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure };
const distortion = { kind: "radial", profile: { normalizationRadiusMm: Math.hypot(18, 12), maximumNormalizedRadius: 5, coefficients: { k1: -0.012, k2: 0, k3: 0 } } };
const illumination = { sources: [{ illuminant: { kind: "cie-a" }, illuminanceLux: 800 }, { illuminant: { kind: "planckian", temperatureKelvin: 6500 }, illuminanceLux: 1600 }],
  blend: { kind: "linear-gradient", from: { u: -0.8, v: 0 }, to: { u: 0.8, v: 0 } } };

const HEAD = "Layered chart scene (#652, docs/LAYERED_SCENES.md): ";
const cards = (far: string): string => "opaque fronto-parallel cards in front of " + far + ", seen through a thin lens (geometric optics). Each surface is blurred by its own " +
  "kernel at its distance (the disc, or the shaped kernel of the bokeh options), and each kernel tap's pupil region counts only the share of its rays that reach the " +
  "surface past every nearer card, integrated in rows (exact along each row; ";
const FAST = "4 rows per site of footprint, the fast method; fast: false takes 16).";
const PLANE = " Sites whose lattice points all see one surface take that surface's single-plane sum.";
const MAP = " #744: the sum is on the sensor's site lattice through the lens's projection, distortion and vignetting (each lattice point's frame point and field " +
  "factor), each card edge taken as its tangent line near the point (an approximation of second order in its curvature); every site takes the sum.";
const SUM = " Every site integrates its spectra against its own channel response; with lens.diffraction each node's diffraction kernel follows the sum (the " +
  "single-plane path's approximation, per layer). No light scattered between surfaces; flat, opaque Lambertian cards.";
const TAIL = " scene.layers reports each surface's distance, blur diameter and whether it lies within the depth of field at the circle of confusion of the frame's diagonal / 1500.";

const texts: [string, SimulateCaptureOptions, string][] = [
  ["two cards and a back plane, the full method", { ...base, fast: false },
    HEAD + cards("a back plane") + "16 rows per site of footprint, the full method)." + PLANE + SUM + TAIL],
  ["the fast method", base, HEAD + cards("a back plane") + FAST + PLANE + SUM + TAIL],
  ["two cards without a back plane", { ...base, scene: { kind: "layered-chart", cards: scene.cards } }, HEAD + cards("the farthest card") + FAST + PLANE + SUM + TAIL],
  ["a lens map with mixed illumination", { ...base, lens: { ...(base.lens as object), distortion } as never, illumination: illumination as never },
    HEAD + cards("a back plane") + FAST + MAP + " #745: each surface point is lit by the illumination's blend and point sources at its own frame point, one light field " +
    "over the frame's angles (an approximation: no shadows between surfaces, no falloff with depth)." + SUM + TAIL],
  ["a catalogue lens with focus breathing, a moving camera and a rolling shutter", { ...base, subjectDistanceM: 0.5, sensor: { pixelPitchMicrometers: 750, spectralStepNanometers: 80 },
    output: { width: 48, height: 32 },
    scene: { ...scene, cards: [{ ...scene.cards[0]!, distanceM: 0.4 }, { ...scene.cards[1]!, distanceM: 0.5 }], backPlane: { distanceM: 1 } },
    lens: { catalogue: { kind: "pv-50-1.8", breathing: true }, fNumber: 4, focusDistanceM: 0.5 } as never, motion: { angularVelocityRadPerSec: { yaw: 0.2 }, shutter: "rolling" } as never },
  HEAD + cards("a back plane") + FAST + MAP + " #741: with a catalogue lens each surface's kernel is the lens's bokeh at its signed blur less the PSF's balancing defocus; the " +
    "lens's PSF, with its axial color, follows the sum per field zone (no opposite color fringes on either side of the focus plane). Occlusion uses each surface's nominal " +
    "thin-lens ray map (an approximation). #748: focus breathing scales every surface's frame point by 0.9407407407407408. #746: the camera turns about the entrance " +
    "pupil (no parallax), so every surface moves together: each of the 8 temporal midpoints is one layered sum through the lens map at its instant, and a site's value is " +
    "their mean, each row at its own instants (rolling shutter) (16 midpoints are within 1 % of the local swing of 64; 0.95 % measured on a moving edge)." + SUM + TAIL],
  ["one card with chartSize", { ...base, scene: { kind: "layered-chart", cards: [scene.cards[1]!] }, chartSize: { widthM: 0.5 } as never },
    HEAD + "one card without a back plane is a single-plane chart scene, rendered on the single-plane path at the card's distance. #761: chartSize places the cards in " +
    "chart units (±1 at the chart's left and right edges at the subject distance); the far surface continues beyond the chart." + TAIL],
];

beforeAll(() => prepareLayeredChartScenes());

describe("#844: the scene.layers text, recorded before it moved to the preset chunk", () => {
  it.each(texts)("%s", async (_, request, text) => {
    const view = await simulateDisplayView(request, { width: 12, height: 8 });
    expect(view.assumptions.find((a) => a.id === "scene.layers")!.explanation).toBe(text);
  }, scaledTimeout(60_000));
});
