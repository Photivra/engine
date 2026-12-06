// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, prepareDisplayView, simulateCapture, simulateDisplayView, type SimulateCaptureOptions } from "../src/index.js";
import { simulateDisplayViewWithInternals } from "../src/facade/simulate-display-view.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { cielabOfXyz, deltaE2000 } from "../src/color/color-difference.js";

/*
 * #628: output.lensCorrections and output.sharpening in the display view (src/facade/display-view-detail.ts). The reference is the
 * definition of the view: the capture with the same options, decoded and area-averaged over each display pixel in linear light.
 * The thresholds of the rectilinear slanted-edge test (test/display-view.test.ts: 0.6-code RMS, 3 codes at most) apply where the view
 * claims them; the measured values are in docs/DISPLAY_VIEW.md ("Lens corrections and sharpening").
 */
const decode = (code: number): number => { const e = code / 65535; return e <= 0.04045 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4; };
const encode8 = (l: number): number => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.min(1, l) ** (1 / 2.4) - 0.055);
const W = 192, H = 128, all = { distortion: true, lateralColor: true, vignetting: true };
const lensRequest = (output: SimulateCaptureOptions["output"], fast: boolean): SimulateCaptureOptions => ({ scene: { preset: "slanted-edge", angleDegrees: 20 }, subjectDistanceM: 2,
  lens: { catalogue: "pv-24-1.8", fNumber: 1.8 }, fast, sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 40 }, output: { width: W, height: H, ...output },
  exposure: { mode: "manual", shutterSeconds: 1 / 2000, iso: 100 } });
const primeRequest = (output: SimulateCaptureOptions["output"], fast: boolean): SimulateCaptureOptions => ({ scene: { preset: "slanted-edge", angleDegrees: 20 }, subjectDistanceM: 2,
  lens: { prime: 50, fNumber: 8 }, fast, sensor: { pixelPitchMicrometers: 36000 / W, spectralStepNanometers: 40 }, output: { width: W, height: H, ...output },
  exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 } });
/** The view's expected values against the box-downsized capture (8-bit codes): RMS and largest difference. */
async function against(options: SimulateCaptureOptions, viewWidth: number, reference?: SimulateCaptureOptions): Promise<{ rms: number; max: number; assumptions: string[] }> {
  const capture = await simulateCapture({ ...(reference ?? options), output: { ...(reference ?? options).output, format: "srgb-16" } });
  const VW = viewWidth, VH = viewWidth * H / W, s = W / VW;
  const { internals, result } = await simulateDisplayViewWithInternals(options, { width: VW, height: VH, samplesPerAxis: 16 });
  let sq = 0, max = 0;
  for (let j = 0; j < VH; j++) for (let i = 0; i < VW; i++) for (let k = 0; k < 3; k++) {
    let r = 0;
    for (let y = s * j; y < s * j + s; y++) for (let x = s * i; x < s * i + s; x++) r += decode(capture.image.samples[(y * W + x) * 3 + k]!) / (s * s);
    const d = encode8(internals.expected[(j * VW + i) * 3 + k]!) - encode8(r);
    sq += d * d; max = Math.max(max, Math.abs(d));
  }
  return { rms: Math.sqrt(sq / (VW * VH * 3)), max, assumptions: result.assumptions.map((a) => a.id + ":" + String((a.value as { method?: string } | null)?.method)) };
}

describe("display view with output.lensCorrections (#628)", () => {
  it("matches the box-downsized corrected capture at 8 real pixels per display pixel, fast and exact", async () => {
    // The corrections matter here: the uncorrected view is about 26 codes RMS from the corrected capture (vignetting at the corners).
    const uncorrected = await against(lensRequest({}, true), 24, lensRequest({ lensCorrections: all }, true));
    expect(uncorrected.rms).toBeGreaterThan(10);
    const fast = await against(lensRequest({ lensCorrections: all }, true), 24);
    expect(fast.assumptions).toContain("view.lensCorrections:developed-footprint");
    // Measured: 0.077 code RMS, 1.3 at most (2.29.0: 0.16 and 2.2; #808 reads the exact method's samples).
    expect(fast.rms).toBeLessThan(0.6);
    expect(fast.max).toBeLessThan(3);
    const exact = await against(lensRequest({ lensCorrections: all }, false), 24);
    expect(exact.assumptions).toContain("view.lensCorrections:bilinear-sources");
    // Measured: 0.011 code RMS, 0.057 at most.
    expect(exact.rms).toBeLessThan(0.1);
    expect(exact.max).toBeLessThan(0.5);
  }, scaledTimeout(900_000));

  it("at 2 real pixels per display pixel: the exact method within a code; the fast one within its stated bound", async () => {
    // Measured: exact 0.031 code RMS and 0.18 at most; fast 0.26 code RMS and 12.1 at most, at the edge's demosaic overshoot, which the
    // capture interpolates before its tone curve clips it and the fast method reads after.
    const exact = await against(lensRequest({ lensCorrections: all }, false), 96);
    expect(exact.max).toBeLessThan(1);
    const fast = await against(lensRequest({ lensCorrections: all }, true), 96);
    expect(fast.rms).toBeLessThan(0.6);
    expect(fast.max).toBeLessThan(15);
  }, scaledTimeout(900_000));

  it("regions equal the whole view, prepared renders equal simulateDisplayView, and gpu \"auto\" renders on the CPU, labelled", async () => {
    const options = lensRequest({ lensCorrections: all, sharpening: { radiusPixels: 1, amount: 0.8 } }, true), view = { width: 48, height: 32 };
    const whole = await simulateDisplayView(options, view);
    expect(whole.assumptions.find((a) => a.id === "view.lensCorrections")!.value).toMatchObject({ passes: 3, method: "developed-footprint" });
    const region = { x: 30, y: 5, width: 11, height: 9 }, part = await simulateDisplayView(options, { ...view, region });
    for (let y = 0; y < region.height; y++) for (let x = 0; x < region.width; x++) for (let k = 0; k < 3; k++)
      expect(part.image.samples[(y * region.width + x) * 3 + k]).toBe(whole.image.samples[((region.y + y) * view.width + region.x + x) * 3 + k]);
    const prepared = await prepareDisplayView(options);
    const rendered = await prepared.render(view);
    expect(Array.from(rendered.image.samples)).toEqual(Array.from(whole.image.samples));
    expect(rendered.diagnostics.fast.execution).toMatchObject({ backend: "cpu-reference", fallbackReason: "unsupported-on-backend" });
    await prepared.dispose();
    // Sharpening alone (no lens signal) also stays on the CPU, labelled.
    const sharpOnly = await prepareDisplayView(primeRequest({ sharpening: {} }, true));
    expect((await sharpOnly.render({ width: 24, height: 16 })).diagnostics.fast.execution).toMatchObject({ backend: "cpu-reference", fallbackReason: "unsupported-on-backend" });
    await sharpOnly.dispose();
  }, scaledTimeout(600_000));

  it("refuses what it does not render", async () => {
    const base = lensRequest({ lensCorrections: { vignetting: true }, highlightMode: "reconstruct" }, true);
    await expect(simulateDisplayView(base, { width: 24, height: 16 })).rejects.toThrow(/lensCorrections.vignetting with highlightMode/u);
    await expect(simulateDisplayView(lensRequest({ diffractionCorrection: {} }, true), { width: 24, height: 16 })).rejects.toThrow(InvalidConfigurationError);
    await expect(simulateDisplayView(primeRequest({ lensCorrections: all }, true), { width: 24, height: 16 })).rejects.toThrow(/needs lens.catalogue/u);
    // Without the vignetting correction the gain is 1, so the coupled steps render.
    const reconstruct = await simulateDisplayView(lensRequest({ lensCorrections: { distortion: true }, highlightMode: "reconstruct" }, true), { width: 24, height: 16 });
    expect(reconstruct.image.samples.length).toBe(24 * 16 * 3);
  }, scaledTimeout(300_000));
});

/*
 * #808: the issue's request (catalogue lens wide open, every correction, AHD, four-spot filter, a 420 × 280 mm flat composite chart at
 * 304 mm), scaled from 6000 × 4000 to 1536 × 1024 so a 192 × 128 view keeps the issue's 8 real pixels per display pixel and its
 * stratified estimate (K = 4). Before #808 the fast method sampled its own points of the developed footprint while the exact method
 * sampled output pixels, so near edges the two estimates differed by a sample's share of the edge's contrast: on the top 16 rows 2.29.0
 * measured mean 0.55 and worst 7.6 ΔE00 between the two (119 of 3,072 pixels over 3). The fast method now takes the exact method's
 * samples and reads each one's developed pixels bilinearly; what is left is where the gain is taken, the map's chord and (with the
 * bilinear demosaic) the order of interpolation and tone curve. The bound below is the AHD request's: with `demosaic: "bilinear"` the same
 * band measured mean 0.19 and worst 4.7 ΔE00 (6 of 3,072 pixels over 3; 2.29.0: 0.93 and 18.7, 316 over 3), the exact method there
 * interpolating before the tone curve.
 */
const compositeChart = { preset: "composite", background: { preset: "uniform", reflectance: 0.9 }, elements: [
  { scene: { preset: "siemens-star" }, centerU: -0.75, centerV: 0.5, width: 0.3, height: 0.3 },
  { scene: { preset: "bar-groups" }, centerU: -0.3, centerV: 0.55, width: 0.4, height: 0.2 },
  { scene: { preset: "slanted-squares", columns: 4, rows: 1 }, centerU: 0.3, centerV: 0.58, width: 0.6, height: 0.15 },
  { scene: { preset: "step-wedge", steps: 12 }, centerU: 0, centerV: 0, width: 1, height: 0.1 },
  { scene: { preset: "point-grid", columns: 8, rows: 1 }, centerU: 0.8, centerV: 0.5, width: 0.3, height: 0.2 }
] } as const satisfies SimulateCaptureOptions["scene"];
const bandRequest = (fast: boolean): SimulateCaptureOptions => ({ scene: compositeChart, lens: { catalogue: "pv-24-1.8", fNumber: 1.8 }, camera: "professional",
  exposure: { mode: "aperture-priority", metering: "grey-card", iso: 100 }, chartSize: { widthM: 0.42, heightM: 0.28 }, subjectDistanceM: 0.304, fast,
  sensor: { pixelPitchMicrometers: 6 * 6000 / 1536, antiAliasing: { kind: "four-spot" } },
  output: { width: 1536, height: 1024, format: "srgb-8", demosaic: "ahd", lensCorrections: all } });
/** An 8-bit sRGB sample's CIELAB (D65). */
const labOf = (s: ArrayLike<number>, i: number): ReturnType<typeof cielabOfXyz> => {
  const [r, g, b] = [0, 1, 2].map((k) => decode(s[i + k]! * 257));
  return cielabOfXyz({ x: 0.4124 * r! + 0.3576 * g! + 0.1805 * b!, y: 0.2126 * r! + 0.7152 * g! + 0.0722 * b!, z: 0.0193 * r! + 0.1192 * g! + 0.9505 * b! }, { x: 0.95047, y: 1, z: 1.08883 });
};

describe("display view with every lens correction: fast against exact on the issue's band (#808)", () => {
  it("stays within mean 1 and worst 3 ΔE00 of the exact method on the top band", async () => {
    const view = { width: 192, height: 128, samplesPerAxis: 4, region: { x: 0, y: 0, width: 192, height: 16 } };
    const render = async (fast: boolean): Promise<Uint8Array | Uint16Array> => {
      const prepared = await prepareDisplayView(bandRequest(fast), { gpu: "off" });
      try {
        const rendered = await prepared.render(view);
        expect(rendered.assumptions.find((a) => a.id === "view.lensCorrections")!.value).toMatchObject({ passes: 3, method: fast ? "developed-footprint" : "bilinear-sources" });
        return rendered.image.samples;
      } finally { await prepared.dispose(); }
    };
    const fast = await render(true), exact = await render(false), n = view.region.width * view.region.height;
    let sum = 0, worst = 0;
    for (let p = 0; p < n; p++) { const d = deltaE2000(labOf(fast, 3 * p), labOf(exact, 3 * p)); sum += d; worst = Math.max(worst, d); }
    // Measured: mean 0.084 and worst 1.92 ΔE00 (no pixel over 3); without the corrections the same band is mean 0.076 and worst 1.5.
    expect(sum / n).toBeLessThan(1);
    expect(worst).toBeLessThan(3);
  }, scaledTimeout(600_000));
});

describe("display view with output.sharpening (#628)", () => {
  it("matches the box-downsized sharpened capture at 1, 2 and 8 real pixels per display pixel", async () => {
    const sharpening = { radiusPixels: 1, amount: 1 };
    // The mask matters: the unsharpened view is 12.5 codes from the sharpened capture at 8× and 40 at 2× (at the edge).
    expect((await against(primeRequest({}, true), 24, primeRequest({ sharpening }, true))).max).toBeGreaterThan(10);
    for (const [viewWidth, fast] of [[192, true], [96, true], [24, true], [24, false]] as const) {
      const d = await against(primeRequest({ sharpening }, fast), viewWidth);
      expect(d.assumptions, String(viewWidth)).toContain("view.sharpening:real-pixel-mask");
      // Measured: at most 0.40 code at 1:1 (the reference's own noise), 0.24 at 2×, 0.054 at 8×.
      expect(d.rms, String(viewWidth)).toBeLessThan(0.1);
      expect(d.max, String(viewWidth)).toBeLessThan(1);
    }
  }, scaledTimeout(900_000));

  it("with the lens corrections, matches the corrected and sharpened capture", async () => {
    const d = await against(lensRequest({ lensCorrections: all, sharpening: { radiusPixels: 1, amount: 0.8 } }, true), 24);
    expect(d.rms).toBeLessThan(0.6);
    expect(d.max).toBeLessThan(3);
  }, scaledTimeout(600_000));
});
