// SPDX-License-Identifier: Apache-2.0
/**
 * 2.30.0 (#811): the pixel query through a catalogue lens, `calculateLayeredChartSurfaceAtPixelWithCatalogueLens`. The lens is resolved as a capture resolves it (on the
 * frame, or with `sensor.profile` on the profile's whole sensor; its projection, distortion and image circle; breathing on request), so
 * on both sides of a card edge near the frame's corner the query names the surface the rendered view shows there: the view's pilot
 * (the lattice's chief surface at its geometry's frame point) for every pixel of the corner block, and the rendered pixel's value (a dark
 * card on a bright plane) wherever its neighbours agree. The rectilinear frame point, which the caller had before, is wrong there.
 *
 * The catalogue form is its own function: a tree-shaken bundle of `calculateLayeredChartSurfaceAtPixel` alone has no lens catalogue,
 * lens record or sensor profile module (the last test).
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { rolldown } from "rolldown";
import { beforeAll, describe, expect, it } from "vitest";
import { calculateLayeredChartSurfaceAt, calculateLayeredChartSurfaceAtPixel as queryGivenLens, InvalidConfigurationError, prepareDisplayView, prepareLayeredChartScenes, resolveGenericLens,
  resolveGenericLensRecord, resolveSensorProfile, type LayeredChartScene, type LayeredChartSurfaceAt, type SimulateCaptureOptions } from "../src/index.js";
// From its module until the release's integration exports it from the root (the group's handoff).
import { calculateLayeredChartSurfaceAtPixelWithCatalogueLens as calculateLayeredChartSurfaceAtPixel } from "../src/facade/layered-chart-pixel.js";
import { simulateDisplayViewWithInternals } from "../src/facade/simulate-display-view.js";
import type { LayeredSceneLattice } from "../src/facade/layered-scene-signal.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const exposure = { mode: "manual", shutterSeconds: 1 / 60, iso: 100 } as const;
/** A dark card over the frame's top-right corner, its left and bottom edges inside the frame, on a bright plane just behind it. */
const cornerScene = (distanceM: number, u0: number, v0: number): LayeredChartScene => ({ kind: "layered-chart",
  cards: [{ distanceM, centerU: u0 + 1, centerV: v0 + 1, width: 2, height: 2, scene: { preset: "uniform", reflectance: 0.03 } }],
  backPlane: { distanceM: distanceM * 1.05, reflectance: 0.9 } });

type Case = { name: string; request: SimulateCaptureOptions; block: { x: number; y: number; width: number; height: number } };

/**
 * For each pixel of the block: the query against the view's pilot read (every pixel) and against the rendered value (pixels whose four
 * neighbours have the same answer: card below 0.4 of the brightest plane pixel's level, plane above 0.6). Returns the
 * pixels on each side and those the rectilinear frame point gets wrong.
 */
async function againstRenderedFrame({ name, request, block }: Case): Promise<{ card: number; plane: number; rectilinearWrong: number }> {
  const W = request.output!.width!, H = request.output!.height!, scene = request.scene as LayeredChartScene;
  const given = request.lens as { catalogue: unknown; focusDistanceM: number };
  const sensor = request.sensor as { pixelPitchMicrometers?: number; profile?: unknown };
  const query = (x: number, y: number): LayeredChartSurfaceAt | null => calculateLayeredChartSurfaceAtPixel({ scene, output: { width: W, height: H }, pixel: { x, y },
    sensor: { ...(sensor.pixelPitchMicrometers === undefined ? {} : { pixelPitchMicrometers: sensor.pixelPitchMicrometers }), ...(sensor.profile ? { profile: sensor.profile as never } : {}) },
    lens: { catalogue: given.catalogue as never, focusDistanceM: given.focusDistanceM }, subjectDistanceM: request.subjectDistanceM! });
  const { signal } = await simulateDisplayViewWithInternals(request, { width: 12, height: 8, samplesPerAxis: 1 });
  const lattice = (signal as unknown as { lattice: LayeredSceneLattice }).lattice, geometry = lattice.parts.geometry;
  const prepared = await prepareDisplayView(request, { gpu: "off" });
  const view = await prepared.render({ width: W, height: H, samplesPerAxis: 1, region: block });
  prepared.dispose();
  const green = (x: number, y: number): number => view.image.samples[((y - block.y) * block.width + x - block.x) * 3 + 1]!;
  const kinds = ["card", "back-plane"];
  const answers = new Map<string, string>();
  const answerAt = (x: number, y: number): string => {
    const key = x + "," + y;
    if (!answers.has(key)) answers.set(key, query(x, y)!.kind);
    return answers.get(key)!;
  };
  let card = 0, plane = 0, rectilinearWrong = 0, cardLevel = Infinity, planeLevel = 0;
  for (let y = block.y; y < block.y + block.height; y++) for (let x = block.x; x < block.x + block.width; x++) {
    const at = query(x, y);
    expect(at, name + " " + x + "," + y).not.toBeNull();
    const p = geometry.rasterFramePoint((x + 0.5 - W / 2) * 2 / W, -(y + 0.5 - H / 2) * 2 / W, { u: 0, v: 0, factor: 1 });
    expect(at!.kind, name + " pilot at " + x + "," + y).toBe(kinds[lattice.chiefSurface(p.u, p.v).surface]);
    expect(Math.abs(at!.framePoint.u - p.u) + Math.abs(at!.framePoint.v - p.v), name).toBeLessThan(1e-12);
    if (at!.kind === "card") { card++; cardLevel = Math.min(cardLevel, green(x, y)); } else { plane++; planeLevel = Math.max(planeLevel, green(x, y)); }
    const planar = calculateLayeredChartSurfaceAt({ scene, aspect: H / W, u: (x + 0.5 - W / 2) * 2 / W, v: -(y + 0.5 - H / 2) * 2 / W });
    if (planar.kind !== at!.kind) rectilinearWrong++;
  }
  // The rendered value, where the pixel and its neighbours see one surface.
  let checked = 0;
  for (let y = block.y + 1; y < block.y + block.height - 1; y++) for (let x = block.x + 1; x < block.x + block.width - 1; x++) {
    const kind = answerAt(x, y);
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => answerAt(x + dx!, y + dy!) !== kind)) continue;
    checked++;
    if (kind === "card") expect(green(x, y), name + " card at " + x + "," + y).toBeLessThan(planeLevel * 0.4);
    else expect(green(x, y), name + " plane at " + x + "," + y).toBeGreaterThan(planeLevel * 0.6);
  }
  expect(checked, name).toBeGreaterThan(block.width * block.height / 3);
  expect(cardLevel, name).toBeLessThan(planeLevel);
  return { card, plane, rectilinearWrong };
}

describe("calculateLayeredChartSurfaceAtPixelWithCatalogueLens (#811)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("PV 24 1.8 (barrel distortion), without and with breathing: both sides of a card edge near the corner match the rendered frame", async () => {
    // 36 × 24 mm (375 µm sites), so the lens keeps its 24 mm: the corner's barrel (k1 = −0.03) moves the frame point about 1.7 pixels.
    const base = { sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure } as const;
    const cases: Case[] = [
      { name: "pv-24-1.8", request: { ...base, scene: cornerScene(2, 0.8, 0.45), subjectDistanceM: 2, lens: { catalogue: "pv-24-1.8", fNumber: 11, focusDistanceM: 2 } as never },
        block: { x: 80, y: 0, width: 16, height: 12 } },
      // Close focus, where it breathes (Δ ≈ −2.2 % at 0.6 m): a further 0.8 pixels at the edge.
      { name: "pv-24-1.8 breathing", request: { ...base, scene: cornerScene(0.6, 0.8, 0.45), subjectDistanceM: 0.6,
        lens: { catalogue: { kind: "pv-24-1.8", breathing: true }, fNumber: 11, focusDistanceM: 0.6 } as never }, block: { x: 80, y: 0, width: 16, height: 12 } }];
    for (const c of cases) {
      const { card, plane, rectilinearWrong } = await againstRenderedFrame(c);
      expect(card, c.name).toBeGreaterThan(10);
      expect(plane, c.name).toBeGreaterThan(10);
      expect(rectilinearWrong, c.name).toBeGreaterThan(0);
    }
    // Breathing moves the answer: at 0.6 m some pixel of the corner block changes surface between breathing and none.
    const scene = cornerScene(0.6, 0.8, 0.45), at = (breathing: boolean, x: number, y: number): string => calculateLayeredChartSurfaceAtPixel({ scene, output: { width: 96, height: 64 },
      pixel: { x, y }, sensor: { pixelPitchMicrometers: 375 }, lens: { catalogue: { kind: "pv-24-1.8", breathing }, focusDistanceM: 0.6 }, subjectDistanceM: 0.6 })!.kind;
    let moved = 0;
    for (let y = 0; y < 12; y++) for (let x = 80; x < 96; x++) if (at(true, x, y) !== at(false, x, y)) moved++;
    expect(moved).toBeGreaterThan(0);
  }, scaledTimeout(240_000));

  it("a full-frame fisheye on a sensor profile: both sides of a card edge near the corner match the rendered frame", async () => {
    // The lens on the profile's whole 36 × 24 mm sensor (so it keeps its 15 mm), the square output a centred 19.2 × 19.2 mm crop (400 µm
    // sites): the corner looks about 54° off the axis (the layered scene renders within 75°, the blur's reach included), and the
    // equisolid projection moves its frame point far from the rectilinear one (the card's edges lie outside the rectilinear frame).
    const profile = resolveSensorProfile("full-frame-24mp-stacked-sports-2020s");
    const request: SimulateCaptureOptions = { scene: cornerScene(2, 1, 1), subjectDistanceM: 2, lens: { catalogue: "pv-15-2.8-fisheye-pro", fNumber: 8, focusDistanceM: 2 } as never,
      sensor: { profile, pixelPitchMicrometers: 400, spectralStepNanometers: 80 } as never, output: { width: 48, height: 48 }, exposure: { ...exposure, iso: profile.baseIso } };
    const { card, plane, rectilinearWrong } = await againstRenderedFrame({ name: "fisheye", request, block: { x: 34, y: 0, width: 14, height: 14 } });
    expect(card).toBeGreaterThan(10);
    expect(plane).toBeGreaterThan(10);
    expect(rectilinearWrong).toBeGreaterThan(10);
  }, scaledTimeout(240_000));

  it("null outside a circular fisheye's image circle; a record answers as its id; refusals", () => {
    const scene = cornerScene(2, 0.2, 0.2), output = { width: 96, height: 64 }, sensor = { pixelPitchMicrometers: 375 };
    // The 8 mm circular fisheye on 36 × 24 mm: its 180° circle (radius 2f·sin 45°) leaves the corners dark.
    const radiusMm = resolveGenericLens({ lensId: "pv-8-3.5-fisheye-pro", activeImagingArea: { widthMm: 36, heightMm: 24 } }).imageCircleRadiusMm!;
    let inside = 0, outside = 0;
    for (let y = 0; y < 64; y += 3) for (let x = 0; x < 96; x += 3) {
      const r = Math.hypot(x + 0.5 - 48, y + 0.5 - 32) * 0.375;
      if (Math.abs(r - radiusMm) < 0.05) continue;
      const at = calculateLayeredChartSurfaceAtPixel({ scene, output, pixel: { x, y }, sensor, lens: { catalogue: "pv-8-3.5-fisheye-pro" }, subjectDistanceM: 2 });
      expect(at === null, x + "," + y).toBe(r > radiusMm);
      if (r > radiusMm) outside++; else inside++;
    }
    expect(inside).toBeGreaterThan(100);
    expect(outside).toBeGreaterThan(20);
    // A lens record gives the id's answer, frame point included.
    const record = resolveGenericLensRecord("pv-24-1.8");
    for (const [x, y] of [[0, 0], [95, 0], [50, 40], [90, 60]] as const) {
      const input = { scene, output, pixel: { x, y }, sensor, subjectDistanceM: 2 };
      expect(calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: { record, breathing: false } } })).toEqual(calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: "pv-24-1.8" } }));
    }
    const input = { scene, output, pixel: { x: 0, y: 0 }, sensor, subjectDistanceM: 2 };
    const refused = (lens: unknown, pattern: RegExp, extra: Record<string, unknown> = {}): void => {
      expect(() => calculateLayeredChartSurfaceAtPixel({ ...input, ...extra, lens } as never)).toThrow(pattern);
    };
    refused({ catalogue: "pv-24-1.8", focalLengthMm: 24 }, /lens\.catalogue cannot be combined with lens\.focalLengthMm/);
    refused({ catalogue: "pv-24-1.8", projection: "fisheye-equisolid-angle" }, /lens\.catalogue cannot be combined with lens\.projection/);
    refused({ catalogue: { kind: "pv-24-1.8", fast: true } }, /lens\.catalogue has unknown field "fast"/);
    refused({ catalogue: { kind: "pv-24-1.8", breathing: "yes" } }, /lens\.catalogue\.breathing must be a boolean/);
    refused({ catalogue: { kind: "pv-24-1.8", record } }, /exactly one lens/);
    refused({ catalogue: { record: { ...record, widestFNumber: 0.1 } } }, /lens\.catalogue\.record\.widestFNumber/);
    refused({ catalogue: "pv-24-1.8-phone" }, /phone lenses go only with a phone sensor\.profile/);
    // A phone lens on a phone profile's sensor (the pitch then defaults as in a capture); a camera lens is refused there.
    const phone = { ...input, pixel: { x: 48, y: 32 }, sensor: { profile: resolveSensorProfile("phone-50mp-stacked") } };
    expect(calculateLayeredChartSurfaceAtPixel({ ...phone, lens: { catalogue: "pv-24-1.8-phone" } })).toMatchObject({ kind: "back-plane" });
    expect(() => calculateLayeredChartSurfaceAtPixel({ ...phone, lens: { catalogue: "pv-24-1.8" } })).toThrow(/phone lenses go only with a phone sensor\.profile/);
    refused({ catalogue: "pv-24-1.8", focusDistanceM: 0.15 }, /focuses no closer than 184 mm/);
    refused({ catalogue: "pv-24-1.8" }, /sensor\.pixelPitchMicrometers must be a positive finite number/, { sensor: {} });
    expect(() => calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: "no-such-lens" } })).toThrow(/GENERIC_LENS_IDS/);
    expect(() => calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: "pv-24-1.8", focalLengthMm: 24 } as never })).toThrow(InvalidConfigurationError);
    refused({ catalogue: "pv-24-1.8", distortion: { kind: "radial", profile: {} } }, /lens\.catalogue cannot be combined with lens\.distortion/);
    // The catalogue form needs a catalogue lens; the rest of the input is checked as the other form checks it.
    refused({ focalLengthMm: 24 }, /lens\.catalogue is required.*calculateLayeredChartSurfaceAtPixel\./);
    refused({ catalogue: "pv-24-1.8", fNumber: 8 }, /lens has unknown field "fNumber"/);
    refused({ catalogue: "pv-24-1.8" }, /pixel\.x must be an integer from 0 to 95/, { pixel: { x: 96, y: 0 } });
    refused({ catalogue: "pv-24-1.8" }, /calculateLayeredChartSurfaceAtPixelWithCatalogueLens input has unknown field "aspect"/, { aspect: 1 });
    // A chart size puts the frame point in chart units, as in the other form (#761).
    const onChart = (widthM: number): LayeredChartSurfaceAt => calculateLayeredChartSurfaceAtPixel({ ...input, pixel: { x: 60, y: 20 }, lens: { catalogue: "pv-24-1.8" }, chartSize: { widthM } })!;
    expect(onChart(0.5).framePoint.u).toBeCloseTo(onChart(1).framePoint.u * 2, 12);
    expect(onChart(0.5).framePoint.v).toBeCloseTo(onChart(1).framePoint.v * 2, 12);
    expect(Math.abs(onChart(1).framePoint.u)).toBeGreaterThan(0.01);
  });

  it("the other form, calculateLayeredChartSurfaceAtPixel, takes no catalogue lens or sensor profile, answers the same for the resolved values, and bundles no catalogue", async () => {
    const scene = cornerScene(2, 0.2, 0.2), input = { scene, output: { width: 96, height: 64 }, pixel: { x: 90, y: 4 }, subjectDistanceM: 2 };
    expect(() => queryGivenLens({ ...input, sensor: { pixelPitchMicrometers: 375 }, lens: { catalogue: "pv-24-1.8" } as never })).toThrow(/lens has unknown field "catalogue"/);
    expect(() => queryGivenLens({ ...input, sensor: { pixelPitchMicrometers: 375, profile: resolveSensorProfile("phone-50mp-stacked") } as never, lens: { focalLengthMm: 24 } }))
      .toThrow(/sensor has unknown field "profile"/);
    // Without breathing the catalogue form is the other form at the lens's resolved focal length, projection and distortion.
    const lens = resolveGenericLens({ lensId: "pv-24-1.8", activeImagingArea: { widthMm: 36, heightMm: 24 } });
    expect(queryGivenLens({ ...input, sensor: { pixelPitchMicrometers: 375 }, lens: { focalLengthMm: lens.focalLengthMm, projection: lens.projection,
      distortion: { kind: "radial", profile: lens.character.distortion.profile } } }))
      .toEqual(calculateLayeredChartSurfaceAtPixel({ ...input, sensor: { pixelPitchMicrometers: 375 }, lens: { catalogue: "pv-24-1.8" } }));
    // A minified, tree-shaken consumer of each form (rolldown, as the bundle tests): only the catalogue form has the catalogue's modules.
    const modulesOf = async (name: string, from: string): Promise<string[]> => {
      const dir = mkdtempSync(join(tmpdir(), "photivra-pixel-query-"));
      try {
        const entry = join(dir, "entry.mjs");
        writeFileSync(entry, "import { " + name + " } from " + JSON.stringify(resolve("src", from)) + ";\nglobalThis.keep = [" + name + "];\n");
        const build = await rolldown({ input: entry, logLevel: "silent", resolve: { extensionAlias: { ".js": [".ts", ".js"] } } });
        const { output } = await build.generate({ format: "esm", minify: true });
        await build.close();
        return output.flatMap((c) => c.type === "chunk" ? Object.keys(c.modules).map((id) => id.replace(/\\/g, "/").replace(/^.*\/src\//, "")) : []);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    };
    const catalogueModules = (modules: string[]): string[] => modules.filter((m) => m.startsWith("equipment/"));
    expect(catalogueModules(await modulesOf("calculateLayeredChartSurfaceAtPixel", "index.ts"))).toEqual([]);
    expect(catalogueModules(await modulesOf("calculateLayeredChartSurfaceAtPixelWithCatalogueLens", "facade/layered-chart-pixel.ts")))
      .toEqual(expect.arrayContaining(["equipment/generic-lens-catalogue.ts", "equipment/generic-lens-catalogue-data.ts", "equipment/sensor-profile-frame.ts"]));
  }, scaledTimeout(120_000));
});
