// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { InvalidConfigurationError, evaluateSrgbDecoding, prepareDisplayView, simulateCapture, simulateDisplayView, type SimulateCaptureOptions, type SimulateCaptureResult } from "../src/index.js";
import { subjectSourcePoint } from "../src/motion/subject-motion.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

/*
 * #551: subject motion on the scene plane. "Done when": zero velocity equals a static capture; the blur length is v·T·m within
 * sampling error; a rolling shutter skews a moving subject by its readout skew. Also: rotation about the axis, a region over a
 * still background (panning), the display view's sideways motion and refusals, and the fast method's temporal midpoints.
 */
const D = 2, F = 50, PITCH_M = 6e-6, T = 0.01;
/** Magnification m = v′/D, with the thin-lens image distance v′ = f·D/(D − f) (focus at the subject). */
const M = (F / 1000) / (D - F / 1000);
/** Sites on the sensor per metre on the scene plane. */
const SITES_PER_M = M / PITCH_M;
const edge = { kind: "reflectance-function" as const, sceneId: "edge", evaluate: (p: { xM: number }): number => (p.xM >= 0 ? 0.8 : 0.05) };
const request = (width: number, height: number, extra: Partial<SimulateCaptureOptions> = {}): SimulateCaptureOptions => ({ scene: edge, subjectDistanceM: D,
  lens: { focalLengthMm: F }, exposure: { mode: "manual", shutterSeconds: T, iso: 100 }, illuminanceLux: 25_000,
  output: { width, height, format: "srgb-16", toneCurve: "identity" }, ...extra } as SimulateCaptureOptions);
/** Linear green per column, averaged over rows [y0, y1). */
function profile(r: { image: { width: number; samples: ArrayLike<number> } }, y0: number, y1: number): number[] {
  const w = r.image.width, scale = r.image.samples instanceof Uint8Array ? 255 : 65535;
  return Array.from({ length: w }, (_, x) => {
    let s = 0;
    for (let y = y0; y < y1; y++) s += evaluateSrgbDecoding(r.image.samples[(y * w + x) * 3 + 1]! / scale);
    return s / (y1 - y0);
  });
}
/** The column where a rising profile first crosses fraction f between its low and high ends (linear interpolation). */
function crossing(row: readonly number[], f: number): number {
  const lo = row[0]!, hi = row[row.length - 1]!, level = lo + f * (hi - lo);
  for (let x = 0; x + 1 < row.length; x++) if (row[x]! < level && row[x + 1]! >= level) return x + (level - row[x]!) / (row[x + 1]! - row[x]!);
  return NaN;
}
/** Width of the ramp from 10 % to 90 %, scaled to the full ramp of a linear transition (÷ 0.8). */
const rampWidth = (row: readonly number[]): number => (crossing(row, 0.9) - crossing(row, 0.1)) / 0.8;
const samples = (r: SimulateCaptureResult): number[] => Array.from(r.image.samples);

describe("subject motion (#551)", () => {
  it("equals a static capture at zero velocity, with or without a region and at either sample count", async () => {
    for (const fast of [true, false]) {
      const still = await simulateCapture(request(16, 8, { fast, sensor: { temporalSampleCount: fast ? 1 : 8 } }));
      const zero = await simulateCapture(request(16, 8, { fast, motion: { subject: { velocityMPerSec: { x: 0, y: 0 } } } }));
      const region = await simulateCapture(request(16, 8, { fast, motion: { subject: { velocityMPerSec: {}, region: { centerXM: 0, centerYM: 0, widthM: 0.004, heightM: 0.002 } } } }));
      expect(zero.assumptions.find((a) => a.id === "sensor.temporalSampleCount")?.value ?? zero.assumptions.find((a) => a.id === "fast.motion.subject")?.value).toBeDefined();
      expect(samples(zero)).toEqual(samples(still));
      expect(samples(region)).toEqual(samples(still));
      // #688: a subject at rest renders as the still scene, so no subject fast method is reported.
      expect(zero.diagnostics.fast.applied["motion.subject"]).toBeUndefined();
    }
    // A chart scene: the still capture takes the tabulated path, the moving one the environment chain (the same sums).
    const star = { scene: { preset: "siemens-star" as const }, output: { width: 16, height: 12 }, fast: false };
    const stillStar = await simulateCapture({ ...star, sensor: { temporalSampleCount: 8 } }), zeroStar = await simulateCapture({ ...star, motion: { subject: { velocityMPerSec: {} } } });
    expect(samples(zeroStar)).toEqual(samples(stillStar));
  }, scaledTimeout(60_000));

  it("renders a subject at rest as the still scene: same RAW and samples, one temporal sample, the still request's queries (#688)", async () => {
    for (const fast of [true, false]) for (const scene of [edge, { preset: "slanted-edge" as const }]) {
      const options = { ...request(32, 24, { fast }), scene } as SimulateCaptureOptions;
      const still = await simulateCapture(options);
      for (const subject of [{ velocityMPerSec: {} }, { velocityMPerSec: { x: 0, y: 0 } }, { velocityMPerSec: { x: 0 }, angularVelocityRadPerSec: 0, region: { centerXM: 0, centerYM: 0, widthM: 0.004, heightM: 0.002 } }]) {
        const zero = await simulateCapture({ ...options, motion: { subject } });
        expect(zero.raw.codes).toEqual(still.raw.codes);
        expect(zero.image.samples).toEqual(still.image.samples);
        expect(zero.assumptions.find((a) => a.id === "sensor.temporalSampleCount")?.value).toBe(1);
        // Before #688: 16 (exact) or 8 (fast) times as many, through the moving-subject path.
        expect(zero.diagnostics.providerEvaluationCount).toBeLessThanOrEqual(still.diagnostics.providerEvaluationCount);
        expect(zero.assumptions.find((a) => a.id === "motion.subject")?.value).toMatchObject({ atRest: true });
      }
    }
    const view = await simulateDisplayView({ ...request(32, 24), motion: { subject: { angularVelocityRadPerSec: 0 } } }, { width: 16, height: 12 }), stillView = await simulateDisplayView(request(32, 24), { width: 16, height: 12 });
    expect(view.image.samples).toEqual(stillView.image.samples);
    await expect(simulateCapture({ ...request(16, 8), motion: { subject: { velocityMPerSec: { x: 1e5 } } } })).rejects.toThrow(InvalidConfigurationError);
  }, scaledTimeout(120_000));

  it("keeps the bytes of moving-subject captures recorded before #676, and reads a material scene's materials once per tap", async () => {
    const sha = (a: ArrayBufferView): string => createHash("sha256").update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest("hex").slice(0, 16);
    let calls = 0;
    const mat = { kind: "material-function" as const, sceneId: "m", materials: [0.2, { kind: "color-patch" as const, patchId: "red" as const }],
      materialAt: (u: number, v: number): number => (calls++, u * 3 + v > 0 ? 1 : 0) };
    const edgeChart = { preset: "slanted-edge" as const }, region = (w: number, h: number, x = 0): { centerXM: number; centerYM: number; widthM: number; heightM: number } =>
      ({ centerXM: x, centerYM: 0, widthM: w, heightM: h });
    const cases: Record<string, Partial<SimulateCaptureOptions>> = {
      "whole scene 0.5 m/s": { scene: edgeChart, motion: { subject: { velocityMPerSec: { x: 0.5 } } } },
      "3 x 2 cm region, diagonal": { scene: edgeChart, motion: { subject: { velocityMPerSec: { x: 0.4, y: 0.3 }, region: region(0.03, 0.02, 0.01) } } },
      "region rotating 40 rad/s": { scene: edgeChart, motion: { subject: { angularVelocityRadPerSec: 40, region: region(0.03, 0.02) } } },
      "rolling shutter": { scene: edgeChart, motion: { subject: { velocityMPerSec: { x: 0.5 } }, shutter: "rolling" } },
      "color patches, fast": { scene: { preset: "color-patches" }, fast: true, motion: { subject: { velocityMPerSec: { x: 0.5 }, region: region(0.05, 0.05) } } },
      chartSize: { scene: edgeChart, chartSize: { widthM: 0.5 }, motion: { subject: { velocityMPerSec: { x: 0.5 }, region: region(0.1, 0.1) } } },
      "material-function scene": { scene: mat as never, motion: { subject: { velocityMPerSec: { x: 0.5 }, region: region(0.1, 0.1) } } },
      "mixed lighting": { scene: edgeChart, illumination: { sources: [{ illuminant: { kind: "cie-a" }, illuminanceLux: 300 }, { illuminant: { kind: "planckian", temperatureKelvin: 6500 }, illuminanceLux: 900 }],
        blend: { kind: "linear-gradient", from: { u: -0.5, v: 0 }, to: { u: 0.5, v: 0 } } }, motion: { subject: { velocityMPerSec: { x: 0.5 }, region: region(0.1, 0.1) } } },
      "output.region": { scene: edgeChart, output: { width: 48, height: 36, region: { x: 8, y: 8, width: 16, height: 12 } }, motion: { subject: { velocityMPerSec: { x: 0.5 } } } }
    };
    // RAW codes and samples by SHA-256 (first 16 hex digits), recorded on the code before #676.
    const pinned = [
      ["whole scene 0.5 m/s","78750a48ce337a0a","3c0642bee5e02032"],
      ["3 x 2 cm region, diagonal","b6f4d8cb3012dc67","512a2a6fb6462bb9"],
      ["region rotating 40 rad/s","2acc56c7504e91c7","b5c13fcf7e2e8bac"],
      ["rolling shutter","d585fdae4f8d2e1a","ecdb50321b62552c"],
      ["color patches, fast","cf05fd3f38f6b422","cb0c42f6d974b6ab"],
      ["chartSize","78750a48ce337a0a","3c0642bee5e02032"],
      ["material-function scene","7d6767f3f3d4c212","e0fdb266579da7c6"],
      ["mixed lighting","cefbb39455f18fce","a99efc44a1ca0723"],
      ["output.region","2fffb549ce744350","406a317af6f0fd6d"],
    ];
    for (const [name, codes, image] of pinned) {
      calls = 0;
      const r = await simulateCapture({ fast: false, output: { width: 48, height: 36 }, sensor: { spectralStepNanometers: 40 }, ...cases[name!] } as SimulateCaptureOptions);
      expect([name, sha(r.raw.codes), sha(r.image.samples)]).toEqual([name, codes, image]);
      // The material lookup: once per tap instead of twice per tap and spectral node (628,736 calls before #676).
      if (name === "material-function scene") expect(calls).toBeLessThan(100_000);
    }
  }, scaledTimeout(120_000));

  it("reports the static scene's sourceSha256 with or without a moving subject (#785)", async () => {
    const still = await simulateCapture(request(16, 8)), moving = await simulateCapture(request(16, 8, { motion: { subject: { velocityMPerSec: { x: 0.2 } } } }));
    expect(samples(moving)).not.toEqual(samples(still));
    expect(moving.scene.sourceSha256).toBe(still.scene.sourceSha256);
  }, scaledTimeout(60_000));

  it("blurs a moving edge over v·T·m on the sensor", async () => {
    const still = await simulateCapture(request(64, 8));
    const L = 24, v = L / (T * SITES_PER_M);
    const moving = await simulateCapture(request(64, 8, { sensor: { temporalSampleCount: 64 }, motion: { subject: { velocityMPerSec: { x: v } } } }));
    expect(moving.assumptions.find((a) => a.id === "motion.subject")!.value).toMatchObject({ streakSites: expect.closeTo(L, 6) });
    const s = profile(still, 0, 8), m = profile(moving, 0, 8);
    expect(rampWidth(s)).toBeLessThan(2.5);
    // Within sampling error: the 64 midpoints step by L/64 sites, and the demosaic widens the ramp by about a site.
    expect(Math.abs(rampWidth(m) - L)).toBeLessThan(1.5);
    // The edge moves right (+x): the ramp's middle sits L/2 right of the still edge.
    // #795: within half a site. Both crossings are read by linear interpolation between demosaicked output pixels, and the still
    // ramp (under 2.5 sites) and the moving one (L wide) interpolate differently, so they differ by a fraction of a site (measured
    // 0.33 site). A streak in the wrong direction, or one whose centre moves by more than about 0.2 site from here, fails.
    expect(Math.abs(crossing(m, 0.5) - crossing(s, 0.5) - L / 2)).toBeLessThan(0.5);
    // Moving up (+y) leaves a vertical edge sharp.
    const up = await simulateCapture(request(64, 8, { sensor: { temporalSampleCount: 64 }, motion: { subject: { velocityMPerSec: { y: v } } } }));
    expect(rampWidth(profile(up, 0, 8))).toBeLessThan(2.5);
  }, scaledTimeout(60_000));

  it("moves the subject through lens.projection, lens.distortion and lens.vignetting (#794)", async () => {
    // docs/QUICK_START.md, "Subject motion": it combines with the lens projection, distortion and vignetting. Each changes where a
    // scene point lands and how bright it is, and every query reads the subject at its own time through that mapping. Near the frame
    // centre the three are close to the identity, so the edge still streaks over about L and its centre moves L/2 right, within half
    // a site as above. On a 96-site frame the profiles reach 0.35 mm, beyond the corner (0.29 mm) and the PSF's reach. Each profile is
    // divided by a flat field (a uniform scene through the same lens), so vignetting's falloff across the ramp does not move the
    // crossing. Half the file's light (12,500 lx): barrel distortion gathers light toward the frame's edge (the irradiance rises by the
    // mapping's local area factor, 1.3 times at column 90 here and 2.5 times at the edge of a 64-site frame with k1 = −0.2 at 0.25 mm),
    // and at 25,000 lx the bright side, 0.82 of the white level on the axis, clipped there: the clipped top lowered the ramp's reference
    // level and moved the measured centre by 0.26 site. The crossings are read between columns 8 and 87.
    const L = 24, v = L / (T * SITES_PER_M), motion = { subject: { velocityMPerSec: { x: v } } }, sensor = { temporalSampleCount: 64 };
    const reach = { normalizationRadiusMm: 0.35, maximumNormalizedRadius: 1 };
    const lenses = [{ focalLengthMm: F, vignetting: { ...reach, coefficients: { r2: -0.3, r4: 0, r6: 0 } } },
      { focalLengthMm: F, distortion: { kind: "radial", profile: { ...reach, coefficients: { k1: -0.1, k2: 0, k3: 0 } } } },
      { focalLengthMm: F, projection: "fisheye-equisolid-angle" }];
    const flatScene = { kind: "reflectance-function" as const, sceneId: "flat", evaluate: (): number => 0.5 };
    for (const lens of lenses) {
      const flat = profile(await simulateCapture(request(96, 8, { scene: flatScene, lens, sensor, illuminanceLux: 12_500 } as Partial<SimulateCaptureOptions>)), 0, 8);
      const flattened = async (extra: Partial<SimulateCaptureOptions>): Promise<number[]> =>
        profile(await simulateCapture(request(96, 8, { lens, sensor, illuminanceLux: 12_500, ...extra } as Partial<SimulateCaptureOptions>)), 0, 8).map((value, x) => value / flat[x]!).slice(8, 88);
      const still = await flattened({}), moving = await flattened({ motion } as Partial<SimulateCaptureOptions>);
      expect(Math.abs(crossing(moving, 0.5) - crossing(still, 0.5) - L / 2), JSON.stringify(lens)).toBeLessThan(0.5);
      expect(Math.abs(rampWidth(moving) - L), JSON.stringify(lens)).toBeLessThan(1.5);
    }
  }, scaledTimeout(120_000));

  it("skews a moving subject by the rolling shutter's readout skew", async () => {
    const width = 48, height = 32, v = 0.15, skew = 0.02;
    const opts = (shutter: "global" | "rolling"): SimulateCaptureOptions => request(width, height, { exposure: { mode: "manual", shutterSeconds: 0.001, iso: 3200 },
      motion: { subject: { velocityMPerSec: { x: v } }, shutter, ...(shutter === "rolling" ? { rollingShutterSkewSeconds: skew } : {}) } });
    const global = await simulateCapture(opts("global")), rolling = await simulateCapture(opts("rolling"));
    // Each native row opens later; the margin is one site, so output row j is native row j + 1.
    const start = (row: number): number => rolling.request.siteInput((row + 1) * (width + 2)).charge.completenessProfile.startOffsetSecondsFromOpeningReference;
    const shift = (r: SimulateCaptureResult): number => crossing(profile(r, height - 4, height), 0.5) - crossing(profile(r, 0, 4), 0.5);
    const expected = v * SITES_PER_M * (start(height - 2.5) - start(1.5));
    expect(expected).toBeGreaterThan(5);
    expect(Math.abs(shift(global))).toBeLessThan(0.5);
    expect(Math.abs(shift(rolling) - expected)).toBeLessThan(0.75);
  }, scaledTimeout(60_000));

  it("moves the subject through lens.diffraction and lens.defocus (their lattices are read at each midpoint)", async () => {
    const L = 12, v = L / (T * SITES_PER_M), motion = { subject: { velocityMPerSec: { x: v } } }, sensor = { temporalSampleCount: 32 };
    for (const lens of [{ focalLengthMm: F, diffraction: "circular-aperture" }, { focalLengthMm: F, focusDistanceM: 1.9, defocus: { model: "geometric-disc" } }]) {
      const still = profile(await simulateCapture(request(48, 4, { lens, sensor } as Partial<SimulateCaptureOptions>)), 0, 4);
      const moving = profile(await simulateCapture(request(48, 4, { lens, sensor, motion } as Partial<SimulateCaptureOptions>)), 0, 4);
      // #795: within half a site, as above (measured 0.31 site with each lens).
      expect(Math.abs(crossing(moving, 0.5) - crossing(still, 0.5) - L / 2), JSON.stringify(lens)).toBeLessThan(0.5);
      expect(rampWidth(moving), JSON.stringify(lens)).toBeGreaterThan(L - 1.5);
    }
    // 17.5 s alone on an Apple M5 Pro (68 s in the loaded coverage run); timed out at 60 s on CI's Node 22.13.0 leg (2.21.0 PR).
  }, scaledTimeout(120_000));

  it("rotates the subject about the optical axis", async () => {
    const width = 32, height = 48, omega = 30;
    const still = await simulateCapture(request(width, height));
    const turning = await simulateCapture(request(width, height, { sensor: { temporalSampleCount: 64 }, motion: { subject: { angularVelocityRadPerSec: omega } } }));
    // At y sites from the axis a vertical edge through it travels y·sin(ωt) sideways; the band of rows [0, 4) is centred 22 sites up.
    const L = 22 * Math.sin(omega * T);
    expect(Math.abs(rampWidth(profile(turning, 0, 4)) - L)).toBeLessThan(1.5);
    expect(Math.abs(rampWidth(profile(turning, height - 4, height)) - L)).toBeLessThan(1.5);
    expect(rampWidth(profile(turning, 22, 26))).toBeLessThan(rampWidth(profile(still, 22, 26)) + 0.75);
    // Counter-clockwise: the top of the edge moves left, the bottom right.
    expect(crossing(profile(turning, 0, 4), 0.5)).toBeLessThan(crossing(profile(still, 0, 4), 0.5) - L / 3);
    expect(crossing(profile(turning, height - 4, height), 0.5)).toBeGreaterThan(crossing(profile(still, height - 4, height), 0.5) + L / 3);
  }, scaledTimeout(60_000));

  it("moves a declared region over a still background, and panning keeps it sharp", async () => {
    // Two bright bars: one in the background (−3.5 to −1.5 mm), one inside the moving region (2.5 to 4.5 mm).
    const bars = { kind: "reflectance-function" as const, sceneId: "bars", evaluate: (p: { xM: number }): number =>
      (p.xM > -3.5e-3 && p.xM < -1.5e-3) || (p.xM > 2.5e-3 && p.xM < 4.5e-3) ? 0.8 : 0.05 };
    const v = 0.2, subject = { velocityMPerSec: { x: v }, region: { centerXM: 3.5e-3, centerYM: 0, widthM: 3e-3, heightM: 1 } };
    const opts = (yaw: number): SimulateCaptureOptions => request(64, 8, { scene: bars, sensor: { temporalSampleCount: 32 },
      motion: { subject, ...(yaw === 0 ? {} : { angularVelocityRadPerSec: { yaw } }) } });
    /** Columns of [x0, x1) partway between the window's low and high values: the blurred ones. */
    const blurred = (row: readonly number[], x0: number, x1: number): number => {
      const part = row.slice(x0, x1), lo = Math.min(...part), hi = Math.max(...part);
      return part.filter((value) => value > lo + 0.15 * (hi - lo) && value < hi - 0.15 * (hi - lo)).length;
    };
    const fixed = profile(await simulateCapture(opts(0)), 0, 8);
    // The camera's yaw follows the subject: ω = −v/D in the engine's rotation convention.
    const panned = profile(await simulateCapture(opts(-v / D)), 0, 8);
    const streak = v * T * SITES_PER_M;
    expect(streak).toBeGreaterThan(8);
    expect(blurred(fixed, 0, 32)).toBeLessThanOrEqual(3);
    expect(blurred(fixed, 32, 64)).toBeGreaterThanOrEqual(2 * Math.floor(streak) - 4);
    expect(blurred(panned, 32, 64)).toBeLessThanOrEqual(4);
    expect(blurred(panned, 0, 32)).toBeGreaterThanOrEqual(2 * Math.floor(streak) - 4);
  }, scaledTimeout(60_000));

  it("maps plane points as the model states", () => {
    const out = new Float64Array(2), region = { vx: 1, vy: 0, omega: 0, region: { cx: 0, cy: 0, hw: 1, hh: 1 } };
    expect(subjectSourcePoint(region, 0.5, 0, 1, out)).toBe(true);
    expect([...out]).toEqual([-0.5, 0]);
    // The rest rectangle's left part is revealed after the subject moves right; outside it the still scene shows.
    expect(subjectSourcePoint(region, -0.5, 0, 1, out)).toBe(false);
    expect(subjectSourcePoint(region, -3, 0, 1, out)).toBe(true);
    expect([...out]).toEqual([-3, 0]);
    const turning = { vx: 0, vy: 0, omega: Math.PI / 2, region: undefined };
    subjectSourcePoint(turning, 0, 1, 1, out);
    expect(out[0]).toBeCloseTo(1, 12);
    expect(out[1]).toBeCloseTo(0, 12);
  });

  it("takes fewer temporal midpoints for a short streak on screen, and the default 16 when exact (2.24.0)", async () => {
    const opts = request(32, 8, { motion: { subject: { velocityMPerSec: { x: 2.5 / (T * SITES_PER_M) } } } });
    const fast = await simulateCapture(opts), exact = await simulateCapture({ ...opts, fast: false });
    expect(fast.diagnostics.fast).toMatchObject({ applied: { "motion.subject": true }, assurance: "approximation-with-a-priori-bound" });
    expect(fast.assumptions.find((a) => a.id === "fast.motion.subject")!.value).toMatchObject({ temporalSampleCount: 4 });
    expect(exact.diagnostics.fast.applied["motion.subject"]).toBe(false);
    expect(exact.assumptions.find((a) => a.id === "sensor.temporalSampleCount")!.value).toBe(16);
    // An explicit count always wins, on fast and exact requests alike.
    const explicit = await simulateCapture({ ...opts, sensor: { temporalSampleCount: 8 } });
    expect(explicit.diagnostics.fast.applied["motion.subject"]).toBe(false);
    expect(samples(explicit)).toEqual(samples(await simulateCapture({ ...opts, fast: false, sensor: { temporalSampleCount: 8 }, output: { ...opts.output!, format: "srgb-16" } })));
  }, scaledTimeout(60_000));

  it("renders sideways motion in the display view and refuses what it cannot render", async () => {
    const L = 24, v = L / (T * SITES_PER_M), opts = request(64, 8, { motion: { subject: { velocityMPerSec: { x: v } } }, sensor: { temporalSampleCount: 32 } });
    const view = await simulateDisplayView(opts, { width: 64, height: 8 });
    expect(Math.abs(rampWidth(profile(view, 0, 8)) - L)).toBeLessThan(2);
    const prepared = await prepareDisplayView({ ...opts, fast: false });
    expect(Array.from((await prepared.render({ width: 64, height: 8 })).image.samples)).toEqual(Array.from(view.image.samples));
    await prepared.dispose();
    const capture = await simulateCapture(opts);
    expect(Math.abs(crossing(profile(view, 0, 8), 0.5) - crossing(profile(capture, 0, 8), 0.5))).toBeLessThan(0.75);
    await expect(simulateDisplayView(request(16, 8, { motion: { subject: { angularVelocityRadPerSec: 1 } } }), { width: 8, height: 4 })).rejects.toThrow(/angularVelocityRadPerSec.*sideways/u);
    await expect(simulateDisplayView(request(16, 8, { motion: { subject: { velocityMPerSec: { x: 1 } }, shutter: "rolling" } }), { width: 8, height: 4 })).rejects.toThrow(/rolling/u);
  }, scaledTimeout(60_000));

  it("rejects malformed subject motion before any radiance work", async () => {
    let calls = 0;
    const scene = { kind: "radiance-function" as const, sceneId: "never", evaluate: (): number => { calls++; return 0.01; } };
    const bad: unknown[] = [{ spin: 1 }, { velocityMPerSec: { x: Number.NaN } }, { velocityMPerSec: { z: 1 } }, { angularVelocityRadPerSec: "1" }, { region: { centerXM: 0, centerYM: 0, widthM: 0, heightM: 1 } },
      { revealedReflectance: 0.5 }, { fast: "yes" }, 3, {}, { region: { centerXM: 0, centerYM: 0, widthM: 1, heightM: 1 } }];
    for (const subject of bad) await expect(simulateCapture({ scene, motion: { subject } } as unknown as SimulateCaptureOptions), JSON.stringify(subject)).rejects.toThrow(InvalidConfigurationError);
    await expect(simulateCapture({ scene, lens: { pupilSampling: { radialSamples: 1, angularSamples: 4 } }, motion: { subject: { velocityMPerSec: { x: 1 } } } })).rejects.toThrow(/pupilSampling/u);
    expect(calls).toBe(0);
  });
});
