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
import { calculateLayeredChartSurfaceAt, calculateLayeredChartSurfaceAtPixel as queryGivenLens, calculateLayeredChartSurfaceAtPixelWithCatalogueLens as calculateLayeredChartSurfaceAtPixel,
  InvalidConfigurationError, prepareDisplayView, prepareLayeredChartScenes, resolveGenericLens, resolveGenericLensRecord, resolveSensorProfile, simulateCapture, simulateIdealReference, type LayeredChartScene,
  type LayeredChartSurfaceAt, type SimulateCaptureOptions } from "../src/index.js";
import { simulateDisplayViewWithInternals } from "../src/facade/simulate-display-view.js";
import { catalogueLensRecord, parseCatalogueLensOption } from "../src/facade/catalogue-lens-option.js";
import { checkGenericLensRecord, mergeGenericLensValues } from "../src/equipment/generic-lens-record-check.js";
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
    refused({ catalogue: { kind: "pv-24-1.8", fNumber: 8 } }, /^Unknown lens\.catalogue field: fNumber\.$/);
    refused({ catalogue: { kind: "pv-24-1.8", breathing: "yes" } }, /lens\.catalogue\.breathing must be a boolean/);
    refused({ catalogue: { kind: "pv-24-1.8", record } }, /^lens\.catalogue takes kind or record, not both\.$/);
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
    // `name` may list several exports; with `eager`, only the modules of the chunks loaded at start (the entry and what it imports statically).
    const modulesOf = async (name: string, from: string, eager = false): Promise<string[]> => {
      const dir = mkdtempSync(join(tmpdir(), "photivra-pixel-query-"));
      try {
        const entry = join(dir, "entry.mjs");
        writeFileSync(entry, "import { " + name + " } from " + JSON.stringify(resolve("src", from)) + ";\nglobalThis.keep = [" + name + "];\n");
        const build = await rolldown({ input: entry, logLevel: "silent", resolve: { extensionAlias: { ".js": [".ts", ".js"] } } });
        const { output } = await build.generate({ format: "esm", minify: true });
        await build.close();
        const chunks = output.flatMap((c) => c.type === "chunk" ? [c] : []), start = new Set(chunks.filter((c) => c.isEntry).map((c) => c.fileName));
        for (let grew = true; grew;) {
          grew = false;
          for (const c of chunks) if (start.has(c.fileName)) for (const i of c.imports) if (!start.has(i)) { start.add(i); grew = true; }
        }
        return chunks.filter((c) => !eager || start.has(c.fileName)).flatMap((c) => Object.keys(c.modules).map((id) => id.replace(/\\/g, "/").replace(/^.*\/src\//, "")));
      } finally { rmSync(dir, { recursive: true, force: true }); }
    };
    const catalogueModules = (modules: string[]): string[] => modules.filter((m) => m.startsWith("equipment/"));
    expect(catalogueModules(await modulesOf("calculateLayeredChartSurfaceAtPixel", "index.ts"))).toEqual([]);
    expect(catalogueModules(await modulesOf("calculateLayeredChartSurfaceAtPixelWithCatalogueLens", "facade/layered-chart-pixel.ts")))
      .toEqual(expect.arrayContaining(["equipment/generic-lens-catalogue-record.ts", "equipment/generic-lens-catalogue-data.ts", "equipment/generic-lens-record-check.ts",
        "equipment/sensor-profile-frame.ts"]));
    // #838: the query resolves the lens without the capture's on-demand catalogue chunk (facade/generic-lens-capture.ts: the PSF builder,
    // the catalogue signal, the developed-image corrections, the DNG opcodes), so a bundle of both loads that chunk only on demand.
    expect(await modulesOf("calculateLayeredChartSurfaceAtPixelWithCatalogueLens", "facade/layered-chart-pixel.ts")).not.toContain("facade/generic-lens-capture.ts");
    const atStart = await modulesOf("simulateCapture, calculateLayeredChartSurfaceAtPixelWithCatalogueLens", "index.ts", true);
    expect(atStart).toContain("facade/simulate-capture.ts");
    for (const id of ["facade/generic-lens-capture.ts", "optics/generic-lens-psf.ts"]) expect(atStart).not.toContain(id);
  }, scaledTimeout(120_000));
});

/**
 * #838 (2.31.0): the query takes a capture's whole `lens.catalogue` (`values`, `bokeh`, `fast` and `flare` too), read by the capture's
 * parser (`src/facade/catalogue-lens-option.ts`). `values.distortionMagnitude` and, with `breathing`, `values.breathingFraction` move the
 * frame point as in the render; the other fields are accepted and ignored.
 */
describe("calculateLayeredChartSurfaceAtPixelWithCatalogueLens takes a capture's lens.catalogue (#838)", () => {
  beforeAll(async () => { await prepareLayeredChartScenes(); });

  it("the query and a capture with the same lens.catalogue agree at the frame's four corners: a rectilinear lens and a fisheye, with values", async () => {
    const corners = (W: number, H: number): [number, number][] => [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]];
    const check = async (name: string, request: SimulateCaptureOptions, plain: unknown): Promise<void> => {
      const W = request.output!.width!, H = request.output!.height!, scene = request.scene as LayeredChartScene, lens = request.lens as { catalogue: unknown; focusDistanceM: number };
      const sensor = request.sensor as { pixelPitchMicrometers: number; profile?: unknown };
      const query = (catalogue: unknown, x: number, y: number): LayeredChartSurfaceAt => calculateLayeredChartSurfaceAtPixel({ scene, output: { width: W, height: H }, pixel: { x, y },
        sensor: { pixelPitchMicrometers: sensor.pixelPitchMicrometers, ...(sensor.profile ? { profile: sensor.profile as never } : {}) },
        lens: { catalogue: catalogue as never, focusDistanceM: lens.focusDistanceM }, subjectDistanceM: request.subjectDistanceM! })!;
      // The capture's own lattice: its geometry's frame point and its chief surface at each corner pixel's centre.
      const { signal } = await simulateDisplayViewWithInternals(request, { width: 12, height: 8, samplesPerAxis: 1 });
      const lattice = (signal as unknown as { lattice: LayeredSceneLattice }).lattice, geometry = lattice.parts.geometry;
      for (const [x, y] of corners(W, H)) {
        const at = query(lens.catalogue, x, y), p = geometry.rasterFramePoint((x + 0.5 - W / 2) * 2 / W, -(y + 0.5 - H / 2) * 2 / W, { u: 0, v: 0, factor: 1 });
        expect(Math.abs(at.framePoint.u - p.u) + Math.abs(at.framePoint.v - p.v), name + " " + x + "," + y).toBeLessThan(1e-12);
        expect(at.kind, name + " " + x + "," + y).toBe(["card", "back-plane"][lattice.chiefSurface(p.u, p.v).surface]);
        // The request's values move the corner: the lens without them answers elsewhere.
        const own = query(plain, x, y);
        expect(Math.abs(own.framePoint.u - p.u) + Math.abs(own.framePoint.v - p.v), name + " moved at " + x + "," + y).toBeGreaterThan(1e-3);
      }
    };
    const base = { sensor: { pixelPitchMicrometers: 375, spectralStepNanometers: 80 }, output: { width: 96, height: 64 }, exposure } as const;
    // PV 24 1.8 at close focus: a stronger barrel (k1 −0.06, the lens's own −0.03) and breathing of −20 % (its own −8 %), with fast, bokeh and
    // other values that do not move the frame point.
    await check("pv-24-1.8", { ...base, scene: cornerScene(0.6, 0.8, 0.45), subjectDistanceM: 0.6, lens: { catalogue: { kind: "pv-24-1.8", breathing: true, fast: false,
      values: { distortionMagnitude: -0.06, breathingFraction: -0.2, comaWaves: 0.4 }, bokeh: { blades: { count: 9 } } }, fNumber: 11, focusDistanceM: 0.6 } as never },
    { kind: "pv-24-1.8", breathing: true });
    // The full-frame fisheye on a sensor profile (as above), with k1 0.05 (its own 0.005).
    const profile = resolveSensorProfile("full-frame-24mp-stacked-sports-2020s");
    await check("fisheye", { scene: cornerScene(2, 0.6, 0.6), subjectDistanceM: 2, lens: { catalogue: { kind: "pv-15-2.8-fisheye-pro", fast: true, values: { distortionMagnitude: 0.05 } },
      fNumber: 8, focusDistanceM: 2 } as never, sensor: { profile, pixelPitchMicrometers: 400, spectralStepNanometers: 80 } as never, output: { width: 48, height: 48 },
    exposure: { ...exposure, iso: profile.baseIso } }, "pv-15-2.8-fisheye-pro");
  }, scaledTimeout(240_000));

  // Rule 12 of the 2.31.0 plan: every lens.catalogue the query accepts the capture accepts, and the reverse, with the same refusal texts.
  it("accepts and refuses every lens.catalogue as a capture does, with the capture's refusal texts", async () => {
    const record = resolveGenericLensRecord("pv-24-1.8"), { summary, ...noSummary } = record;
    /** `value`'s JSON with an own "__proto__" key holding `inner` added at its end (as JSON.parse makes it, #868). */
    const withProto = (value: object, inner: object): unknown => JSON.parse(JSON.stringify(value).slice(0, -1) + (Object.keys(value).length ? "," : "") +
      "\"__proto__\":" + JSON.stringify(inner) + "}") as unknown;
    const cases: [string, unknown][] = [
      ["id", "pv-24-1.8"], ["kind", ({ kind: "pv-24-1.8" })], ["fast", ({ kind: "pv-24-1.8", fast: true })], ["exact", ({ kind: "pv-24-1.8", fast: false })],
      ["flare", ({ kind: "pv-24-1.8", flare: true })], ["breathing", ({ kind: "pv-24-1.8", breathing: true, flare: false })],
      ["values", ({ kind: "pv-24-1.8", values: { distortionMagnitude: -0.05, breathingFraction: 0.1, comaWaves: 0.3 } })],
      ["bokeh", ({ kind: "pv-24-1.8", bokeh: { blades: { count: 5 }, catsEye: false } })], ["own ghost", ({ kind: "pv-24-1.8", values: { ghostFraction: record.values.ghostFraction } })],
      ["record", ({ record })], ["record, flags", ({ record, breathing: true, fast: false, kind: undefined })],
      ["undefined fields", ({ kind: "pv-24-1.8", record: undefined, values: undefined, bokeh: undefined, fast: undefined, flare: undefined, breathing: undefined })],
      ["unknown field", ({ kind: "pv-24-1.8", fNumber: 2 })], ["array", []], ["no kind", ({})], ["number kind", ({ kind: 24 })],
      ["unknown id", "pv-no-such-lens"], ["unknown kind", ({ kind: "pv-no-such-lens" })], ["unknown kind, values", ({ kind: "pv-no-such-lens", values: { comaWaves: 1 } })],
      ["null", null], ["number", 24],
      ["kind and record", ({ kind: "pv-24-1.8", record })], ["record and values", ({ record, values: { comaWaves: 1 } })], ["record and bokeh", ({ record, bokeh: {} })],
      ["fast text", ({ kind: "pv-24-1.8", fast: "yes" })], ["flare number", ({ kind: "pv-24-1.8", flare: 1 })], ["breathing text", ({ kind: "pv-24-1.8", breathing: "yes" })],
      ["values range", ({ kind: "pv-24-1.8", values: { distortionMagnitude: 0.2 } })], ["values unknown", ({ kind: "pv-24-1.8", values: { k1: 0.01 } })],
      ["values array", ({ kind: "pv-24-1.8", values: [] })], ["blades", ({ kind: "pv-24-1.8", bokeh: { blades: { count: 6.5 } } })],
      ["other ghost", ({ kind: "pv-24-1.8", values: { ghostFraction: 0.5 } })],
      ["values __proto__", ({ kind: "pv-24-1.8", values: withProto({}, { comaWaves: 3 }) })], ["bokeh __proto__", ({ kind: "pv-24-1.8", bokeh: withProto({}, { catsEye: true }) })],
      ["blades __proto__", ({ kind: "pv-24-1.8", bokeh: { blades: withProto({}, { count: 5 }) } })],
      ["record __proto__", ({ record: withProto(noSummary, { summary }) })], ["record inherited", ({ record: Object.create(record) as unknown })],
      ["record range", ({ record: { ...record, widestFNumber: 0.1 } })], ["record field", ({ record: { ...record, extra: 1 } })]
    ];
    const verdict = async (run: () => unknown): Promise<string> => {
      try { await run(); return "accepted"; } catch (error) { return (error as Error).constructor.name + ": " + (error as Error).message; }
    };
    const scene = cornerScene(2, 0.2, 0.2);
    // The capture's verdict: simulateIdealReference reads the request with the capture's own code (runCapture) without building the
    // catalogue lens's PSF (about 2 s a capture here); simulateCapture itself for every refusal and for three of the accepted inputs.
    const captured = new Set(["flare", "values", "record, flags"]);
    let accepted = 0;
    const texts = new Map<string, string>();
    for (const [name, catalogue] of cases) {
      const request: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, subjectDistanceM: 2, lens: { fNumber: 8, catalogue } as never,
        sensor: { pixelPitchMicrometers: 750, spectralStepNanometers: 80 }, output: { width: 8, height: 6 }, exposure };
      const reference = await verdict(() => simulateIdealReference(request));
      const capture = reference === "accepted" && !captured.has(name) ? reference : await verdict(() => simulateCapture(request));
      expect.soft(reference, name).toBe(capture);
      const query = await verdict(() => calculateLayeredChartSurfaceAtPixel({ scene, output: { width: 8, height: 6 }, pixel: { x: 0, y: 0 }, sensor: { pixelPitchMicrometers: 750 },
        lens: { catalogue: catalogue as never }, subjectDistanceM: 2 }));
      expect.soft(query, name).toBe(capture);
      texts.set(name, capture);
      if (capture === "accepted") accepted++; else expect(capture, name).toMatch(/^InvalidConfigurationError: /);
    }
    expect(accepted).toBe(12);
    // #883: an unknown id is refused by the caller's option (it was "lensId must be ..."), in the capture and so in the query.
    const ids = 'must be a generic lens catalogue id (GENERIC_LENS_IDS), for example "pv-50-1.2-pro" or "pv-50-1.8".';
    expect(texts.get("unknown id")).toBe("InvalidConfigurationError: lens.catalogue " + ids);
    for (const name of ["unknown kind", "unknown kind, values"]) expect(texts.get(name), name).toBe("InvalidConfigurationError: lens.catalogue.kind " + ids);
  }, scaledTimeout(120_000));

  it("reads each field of the caller's lens.catalogue once (a getter, a Proxy), so the check and the answer see one value", () => {
    const scene = cornerScene(2, 0.2, 0.2), input = { scene, output: { width: 96, height: 64 }, pixel: { x: 95, y: 0 }, sensor: { pixelPitchMicrometers: 375 }, subjectDistanceM: 2 };
    const record = resolveGenericLensRecord("pv-24-1.8");
    const expected = calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: { kind: "pv-24-1.8", values: { distortionMagnitude: -0.06 } } } })!;
    // A getter that gives a value in range first and one out of range after.
    let reads = 0;
    const values = { get distortionMagnitude(): number { return reads++ === 0 ? -0.06 : 5; } };
    expect(calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: { kind: "pv-24-1.8", values } } })).toEqual(expected);
    expect(reads).toBe(1);
    // A Proxy over the option and over the record: each field read once.
    const counted = <T extends object>(target: T, log: string[]): T => new Proxy(target, { get: (t, key, r): unknown => { log.push(String(key)); return Reflect.get(t, key, r) as unknown; } });
    const optionReads: string[] = [], recordReads: string[] = [];
    const viaRecord = calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: counted({ record: counted({ ...record }, recordReads), breathing: false }, optionReads) } });
    expect(viaRecord).toEqual(calculateLayeredChartSurfaceAtPixel({ ...input, lens: { catalogue: "pv-24-1.8" } }));
    for (const log of [optionReads, recordReads]) expect(log.length).toBe(new Set(log).size);
    expect(recordReads.length).toBe(Object.keys(record).length);
  });

  // #883, part 2: the parser takes the option's path, and its tuple carries the id's option name for W's genericLensEntry(id, name).
  it("the parser names the option's path in its refusals and gives the id's option name", () => {
    expect(parseCatalogueLensOption("x")[6]).toBe("lens.catalogue");
    expect(parseCatalogueLensOption({ kind: "x" })[6]).toBe("lens.catalogue.kind");
    expect(parseCatalogueLensOption("x", "catalogue")[6]).toBe("catalogue");
    expect(parseCatalogueLensOption({ kind: "x", breathing: true }, "catalogue")[6]).toBe("catalogue.kind");
    const record = resolveGenericLensRecord("pv-24-1.8");
    const refusal = (run: () => unknown): string => {
      try { run(); return "accepted"; } catch (error) { return (error as Error).constructor.name + ": " + (error as Error).message; }
    };
    const read = (value: unknown, path?: string): unknown =>
      catalogueLensRecord(parseCatalogueLensOption(value, path), checkGenericLensRecord, mergeGenericLensValues, resolveGenericLensRecord, path);
    expect(refusal(() => read({ kind: "pv-24-1.8", fNumber: 2 }, "catalogue"))).toBe("InvalidConfigurationError: Unknown catalogue field: fNumber.");
    expect(refusal(() => read({ kind: "pv-24-1.8", record }, "catalogue"))).toBe("InvalidConfigurationError: catalogue takes kind or record, not both.");
    expect(refusal(() => read({ kind: "pv-24-1.8", breathing: "yes" }, "catalogue"))).toBe("InvalidConfigurationError: catalogue.breathing must be a boolean.");
    // Every refusal of the parser and of the record check or merge: the default path's text with lens.catalogue replaced by the path.
    const inputs: unknown[] = [[], {}, { kind: 24 }, { record, values: { comaWaves: 1 } }, { kind: "pv-24-1.8", fast: "yes" }, { kind: "pv-24-1.8", flare: 1 },
      { kind: "pv-24-1.8", values: { distortionMagnitude: 0.2 } }, { kind: "pv-24-1.8", values: { k1: 0.01 } }, { kind: "pv-24-1.8", bokeh: { blades: { count: 6.5 } } },
      { kind: "pv-24-1.8", values: { ghostFraction: 0.5 } }, { record: { ...record, widestFNumber: 0.1 } }, { record: { ...record, extra: 1 } }];
    for (const value of inputs) {
      const given = refusal(() => read(value));
      expect(given, JSON.stringify(value)).toMatch(/^InvalidConfigurationError: .*lens\.catalogue/);
      expect(refusal(() => read(value, "catalogue")), JSON.stringify(value)).toBe(given.replaceAll("lens.catalogue", "catalogue"));
    }
  });
});
