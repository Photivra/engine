// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, calculateEnvironmentSensorPhotoSignal, createPlanarSceneRadianceProvider, serializeDisplayViewCorrectionStates, bindDisplayViewCorrectionStates,
  prepareDisplayView, simulateCapture, simulateDisplayView, SIMULATE_DISPLAY_VIEW_DEFAULT_SAMPLES_PER_AXIS, type CalculateEnvironmentSensorPhotoSignalInput,
  type SimulateCaptureOptions, type SimulateDisplayViewOptions } from "../src/index.js";
import { simulateDisplayViewWithInternals } from "../src/facade/simulate-display-view.js";
import { createDiffractedPlanarProvider } from "../src/facade/diffraction-provider.js";
import { axisSums, footprintWeights, reinhardMoments, unitClip, upperClip } from "../src/facade/display-view.js";
import { scaledTimeout as testTimeout } from "./helpers/test-timeout.js";
import { hashLockOnThisArchitecture } from "./helpers/architecture-hash-locks.js";
import { displayViewDigests } from "./helpers/display-view-digests.js";

// #508: the arm64 hashes of the "keeps its bytes" locks whose bytes differ there, keyed by the x64 lock (recorded on
// Node 24.19.0 and 24.22.1, macOS arm64 and Linux arm64). The Speed case without diffraction is the same on both.
/** #697: a case's locks (test/helpers/display-view-digests.ts); each is an x64 lock, with its arm64 hash below if its bytes differ there. */
interface Lock { samples: string; internals: string }
const ARM64_DISPLAY_VIEW_HASHES: Readonly<Record<string, string>> = {
  // #697: the internals locks whose bytes differ on arm64 (the samples locks are the same on both). Re-recorded for #732.
  // #942 (2.32.0): re-recorded on Linux arm64 (Node 26.15.1 under QEMU user-mode emulation; it reproduced main's arm64 locks first).
  "d486281f67dbb29cb9a297853dd85a57e99df8b2e12c9871a149491116c19b51": "46860728b9e2d181a17211dd3dd7f394a7c5c9534414b282fa84ee3c8e767649",
  "93e1475a8ccda10fa0ff0701b54ace3ac142fe223c2a5ba613dee233f09414f1": "e1cd785e452218e670c6ba87d18dbe3339b79dd1a4d257b5c3cb791dab391dc6",
  "aed822141bf5908488d5d23d122a81500870632ad99ae0b46077c6584ff878fe": "716087f942a8d2017dd1b355832774eee14dd07924addca2a880ba25456eed66",
  "df9cb74dde2e647b24d00c5b901f0eefd3959ab0f0145c52f7be365017a16347": "9dcc7985b7e3f987e69c48352b7f644747727c5d39fe731a7e7f774b30adfc56",
  "df7b3c1aede9a558df9acb85c6e364fed1ba97548f2bbca573b680a9e0cfdcfa": "0bbaee5685745a01b8f132d54b75b583bcdd33bcadc13cce279a0085b97d9aff"
};

const decode = (code: number, maximum: number): number => { const e = code / maximum; return e <= 0.04045 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4; };
const encode8 = (l: number): number => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.min(1, l) ** (1 / 2.4) - 0.055);
/** The reference definition: the full-resolution capture's 16-bit samples decoded, then area-averaged per display pixel. */
function areaAverage(samples: ArrayLike<number>, frameWidth: number, frameHeight: number, viewWidth: number, viewHeight: number): Float64Array {
  const sx = frameWidth / viewWidth, sy = frameHeight / viewHeight, out = new Float64Array(viewWidth * viewHeight * 3);
  for (let j = 0; j < viewHeight; j++) for (let i = 0; i < viewWidth; i++) for (let y = Math.floor(j * sy); y < Math.ceil((j + 1) * sy); y++) {
    const wy = Math.min((j + 1) * sy, y + 1) - Math.max(j * sy, y);
    for (let x = Math.floor(i * sx); x < Math.ceil((i + 1) * sx); x++) {
      const w = wy * (Math.min((i + 1) * sx, x + 1) - Math.max(i * sx, x)) / (sx * sy);
      for (let k = 0; k < 3; k++) out[(j * viewWidth + i) * 3 + k] = out[(j * viewWidth + i) * 3 + k]! + w * decode(samples[(y * frameWidth + x) * 3 + k]!, 65535);
    }
  }
  return out;
}
const channel = (a: ArrayLike<number>, k: number): number[] => Array.from({ length: a.length / 3 }, (_, i) => a[3 * i + k]!);
const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a: readonly number[]): number => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };

describe("simulateDisplayView", () => {
  it("evaluates each real site's expected electrons exactly as the capture's environment chain does", async () => {
    const red = { kind: "function" as const, wavelengthRangeNanometers: { minimum: 380, maximum: 780 }, evaluate: (nm: number): number => (nm > 600 ? 0.7 : 0.08) };
    const cases: SimulateCaptureOptions[] = [
      { scene: { preset: "siemens-star", cycles: 12 }, output: { width: 24, height: 16 } },
      { scene: { preset: "slanted-edge", angleDegrees: 30 }, sensor: { pixelAperture: { kind: "box", samplesPerAxis: 2 }, antiAliasing: { kind: "four-spot" } }, output: { width: 24, height: 16 } },
      { scene: { preset: "siemens-star", cycles: 12 }, lens: { fNumber: 16, diffraction: "circular-aperture" }, sensor: { antiAliasing: { kind: "four-spot" } }, output: { width: 24, height: 16, demosaic: "ahd" } },
      { scene: { preset: "slanted-edge", angleDegrees: 20 }, lens: { diffraction: "circular-aperture" }, sensor: { pixelAperture: { kind: "box", samplesPerAxis: 2 } }, output: { width: 20, height: 14, borderHandling: "mirror" } },
      { scene: { kind: "reflectance-function", sceneId: "rings", evaluate: (p) => 0.4 + 0.3 * Math.cos(40 * Math.hypot(p.u, p.v)) }, lens: { diffraction: "circular-aperture" }, output: { width: 16, height: 12 } },
      { scene: { preset: "patches", patches: [{ patchId: "a", reflectance: red }, { patchId: "b", reflectance: 0.5 }], columns: 2 }, chartSize: { widthM: 0.002, surroundReflectance: 0.3 },
        lens: { diffraction: "circular-aperture" }, output: { width: 20, height: 16 } },
      { scene: { preset: "patches", patches: [{ patchId: "a", reflectance: red }, { patchId: "b", reflectance: 0.5 }], columns: 2 }, output: { width: 20, height: 16 } }
    ];
    for (const options of cases) {
      const capture = await simulateCapture(options), { signal } = await simulateDisplayViewWithInternals(options, { width: 4, height: 4, samplesPerAxis: 1 });
      const env = capture.request.environmentRaw.raw.exposure.geometry, nativeWidth = env.nativeRaster.pixelWidth, nativeHeight = env.nativeRaster.pixelHeight;
      const base = createPlanarSceneRadianceProvider({ scene: options.scene as Parameters<typeof createPlanarSceneRadianceProvider>[0]["scene"], illuminant: { kind: "planckian", temperatureKelvin: 6500 }, illuminanceLux: capture.scene.illuminant.illuminanceLux,
        distanceM: capture.scene.distanceM, framedWidthM: capture.scene.framedWidthM, aspect: capture.scene.framedHeightM / capture.scene.framedWidthM, sceneId: "facade-scene",
        providerProfileId: "facade-provider", ...(options.chartSize ? { chartSize: options.chartSize } : {}) });
      // With diffraction the capture answers each query from the object-space convolution (the same internal provider here).
      const d = capture.request.diffraction, pitch = 6, aa = options.sensor?.antiAliasing ? [-0.5, 0.5] : [0];
      const box = typeof options.sensor?.pixelAperture === "object" ? options.sensor.pixelAperture.samplesPerAxis ?? 4 : 1;
      const nodes = Array.from({ length: box }, (_, i) => (i + 0.5) / box - 0.5);
      const provider = d ? createDiffractedPlanarProvider({ base, psf: d.psf.configuration.psf, wavelengthsNm: d.profile.profile.axes.wavelengthNm, kernelRadius: d.profile.kernelRadiusSamples,
        nativeWidth, nativeHeight, outputWidth: options.output!.width!, sitePitchMicrometers: pitch, distanceM: capture.scene.distanceM, metresPerFrameUnit: capture.scene.framedWidthM / 2,
        ...(aa.length > 1 || box > 1 ? { queryOffsetsSites: nodes.flatMap((ny) => nodes.flatMap((nx) => aa.flatMap((ay) => aa.map((ax) => ({ x: nx - ax, y: ny - ay }))))) } : {}) }) : base;
      for (let k = 0; k < 24; k++) {
        const index = (k * 7919 + 13) % (nativeWidth * nativeHeight), x = index % nativeWidth, y = Math.floor(index / nativeWidth);
        const environment = capture.request.siteInput(index).environment as unknown as Record<string, unknown>;
        const engine = (calculateEnvironmentSensorPhotoSignal({ ...environment, evaluateRadiance: provider.evaluateRadiance } as unknown as CalculateEnvironmentSensorPhotoSignalInput)
          .value as unknown as { photo: { value: { photoSignal: { expectedGeneratedElectronCount: number } } } }).photo.value.photoSignal.expectedGeneratedElectronCount;
        expect(Math.abs(signal.site(x, y) - engine)).toBeLessThanOrEqual(1e-9 * engine + 1e-12);
      }
    }
  }, testTimeout(120_000));

  it("computes the demosaic correlation weights B_c = Σ β² in closed form", () => {
    for (const [start, length, margin] of [[3.3, 7.7, 1], [10, 6, 5], [0.25, 15.625, 0], [41.9, 2.6, 1]] as const) {
      const ys = { start: start * 0.7, length: length * 1.3 };
      const out = new Float64Array(4);
      footprintWeights(axisSums(start, start + length, 1000, margin), axisSums(ys.start, ys.start + ys.length, 1000, margin), length * ys.length, out);
      // Brute force: spread each pixel's display weight through the bilinear kernels of its CFA phase onto the sites.
      const beta = new Map<string, number>(), area = length * ys.length;
      const wx = (x: number): number => Math.max(0, Math.min(start + length, x + 1) - Math.max(start, x)), wy = (y: number): number => Math.max(0, Math.min(ys.start + ys.length, y + 1) - Math.max(ys.start, y));
      const channelOf = (x: number, y: number): number => ((y + margin) & 1) === 0 ? (((x + margin) & 1) === 0 ? 0 : 1) : (((x + margin) & 1) === 0 ? 1 : 2);
      for (let y = Math.floor(ys.start); y < ys.start + ys.length; y++) for (let x = Math.floor(start); x < start + length; x++) {
        const w = wx(x) * wy(y) / area;
        if (w === 0) continue;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const c = channelOf(x + dx, y + dy), own = channelOf(x, y);
          let weight = 0;
          if (dx === 0 && dy === 0) weight = 1;
          else if (c === 1 && own !== 1) weight = dx === 0 || dy === 0 ? 0.25 : 0;
          else if (c !== 1 && own === 1) weight = dx === 0 || dy === 0 ? 0.5 : 0;
          else if (c !== 1 && own !== 1 && c !== own) weight = dx !== 0 && dy !== 0 ? 0.25 : 0;
          if (weight === 0) continue;
          const key = (x + dx) + "," + (y + dy) + "," + c;
          beta.set(key, (beta.get(key) ?? 0) + w * weight);
        }
      }
      const sums = [0, 0, 0], totals = [0, 0, 0];
      for (const [key, value] of beta) { const c = Number(key.split(",")[2]); sums[c]! += value * value; totals[c]! += value; }
      for (const c of [0, 1, 2]) { expect(totals[c]).toBeCloseTo(1, 12); expect(out[c]).toBeCloseTo(sums[c]!, 12); }
      let pixels = 0;
      for (let y = Math.floor(ys.start); y < ys.start + ys.length; y++) for (let x = Math.floor(start); x < start + length; x++) pixels += (wx(x) * wy(y) / area) ** 2;
      expect(out[3]).toBeCloseTo(pixels, 12);
    }
  });

  it("propagates normal moments through the clips and the tone curve exactly", () => {
    const integrate = (m: number, v: number, h: (x: number) => number): [number, number] => {
      const s = Math.sqrt(v), n = 200_000;
      let e1 = 0, e2 = 0;
      for (let i = 0; i < n; i++) { const x = m - 10 * s + (i + 0.5) * 20 * s / n, w = Math.exp(-0.5 * ((x - m) / s) ** 2) / (s * Math.sqrt(2 * Math.PI)) * 20 * s / n, y = h(x); e1 += w * y; e2 += w * y * y; }
      return [e1, e2 - e1 * e1];
    };
    const out = new Float64Array(3);
    for (const [m, v] of [[0.95, 0.002], [1.02, 0.0004], [0.4, 0.01], [-0.01, 0.0009], [0.5, 1e-8]] as const) {
      upperClip(m, v, 1, out);
      const [e, variance] = integrate(m, v, (x) => Math.min(x, 1));
      expect(out[0]).toBeCloseTo(e, 6); expect(out[1]).toBeCloseTo(variance, 6);
      unitClip(m, v, out);
      const [eu, vu] = integrate(m, v, (x) => Math.min(1, Math.max(0, x)));
      expect(out[0]).toBeCloseTo(eu, 6); expect(out[1]).toBeCloseTo(vu, 6);
      reinhardMoments(m, v, out);
      const [er, vr] = integrate(m, v, (x) => (x > 0 ? x / (1 + x) : 0));
      expect(out[0]).toBeCloseTo(er, 6); expect(out[1]).toBeCloseTo(vr, 6);
    }
  });

  it("corrects the clip at zero for Poisson skewness", () => {
    // Y = a·N − b with N ~ Poisson(λ): mean, variance and skewness are exact; E[clip(Y, 0, 1)] by summing the probabilities.
    const out = new Float64Array(3);
    for (const [lambda, a, b] of [[6, 0.03, 0.15], [12, 0.02, 0.2], [4, 0.05, 0.12]] as const) {
      let exact = 0, p = Math.exp(-lambda);
      for (let n = 0; n < 200; n++) { exact += p * Math.min(1, Math.max(0, a * n - b)); p *= lambda / (n + 1); }
      const m = a * lambda - b, v = a * a * lambda, gamma = 1 / Math.sqrt(lambda);
      unitClip(m, v, out);
      const normalError = Math.abs(out[0]! - exact);
      unitClip(m, v, out, gamma);
      expect(Math.abs(out[0]! - exact)).toBeLessThan(normalError / 2);
    }
  });

  it("matches the box-downsized full-resolution capture: mean and noise", async () => {
    // 192 × 128 real pixels at 3 µm shown at 24 × 16 (8 × 8 real pixels per display pixel); 16-bit samples for the statistics.
    for (const [reflectance, iso, shutterSeconds] of [[0.18, 100, 1 / 125], [0.18, 6400, 1 / 8000], [0.03, 6400, 1 / 8000]] as const) {
      const options: SimulateCaptureOptions = { scene: { preset: "uniform", reflectance }, exposure: { iso, shutterSeconds }, sensor: { pixelPitchMicrometers: 3 }, output: { width: 192, height: 128 } };
      const capture = await simulateCapture({ ...options, output: { ...options.output, format: "srgb-16" } });
      const reference = areaAverage(capture.image.samples, 192, 128, 24, 16);
      const { result, internals } = await simulateDisplayViewWithInternals(options, { width: 24, height: 16, format: "srgb-16" });
      const view = Float64Array.from(result.image.samples, (c) => decode(c, 65535));
      for (const k of [0, 1, 2]) {
        const r = channel(reference, k), v = channel(view, k);
        // Mean within 0.25 8-bit codes plus three standard errors of the two 384-pixel means.
        const standardError = Math.sqrt(sd(r) ** 2 + sd(v) ** 2) / Math.sqrt(r.length);
        expect(Math.abs(encode8(mean(v)) - encode8(mean(r)))).toBeLessThan(0.25 + 3 * standardError * 255 * 2);
        // Noise: the view's predicted and drawn standard deviations against the reference's, within 20 % (sampling error of 384 pixels: 3.6 %).
        const predicted = Math.sqrt(mean(channel(internals.noiseStd, k).map((s) => s * s)));
        expect(predicted / sd(r)).toBeGreaterThan(0.8); expect(predicted / sd(r)).toBeLessThan(1.2);
        expect(sd(v) / sd(r)).toBeGreaterThan(0.8); expect(sd(v) / sd(r)).toBeLessThan(1.2);
      }
    }
  }, testTimeout(120_000));

  it("matches the box-downsized capture at low signal with AHD, in clipped highlights and with a tone curve", async () => {
    const cases: [SimulateCaptureOptions, number][] = [
      // About six electrons per site: AHD's noise-driven choice and the Poisson skew both matter here. 2.22.0: the view no longer
      // models the noise-driven choice (the low-signal correction was removed), so the red is about 4 codes off here (4.25
      // measured; docs/DISPLAY_VIEW.md, "AHD at low signal"); the limit covers that labelled approximation.
      [{ scene: { preset: "uniform", reflectance: 0.18 }, exposure: { iso: 6400, shutterSeconds: 1 / 8000 }, sensor: { pixelPitchMicrometers: 1.4 }, output: { width: 192, height: 128, demosaic: "ahd" } }, 5],
      // Two stops over on a light grey: the per-site clip at white and the highlight clip.
      [{ scene: { preset: "uniform", reflectance: 0.6 }, exposure: { shutterSeconds: 1 / 30 }, sensor: { pixelPitchMicrometers: 3 }, output: { width: 192, height: 128 } }, 0.3],
      [{ scene: { preset: "step-wedge" }, exposure: { iso: 3200, shutterSeconds: 1 / 4000 }, sensor: { pixelPitchMicrometers: 3 },
        output: { width: 192, height: 128, toneCurve: "positive-reinhard-per-channel" } }, 0.5]
    ];
    for (const [options, limit] of cases) {
      const capture = await simulateCapture({ ...options, output: { ...options.output, format: "srgb-16" } });
      const reference = areaAverage(capture.image.samples, 192, 128, 24, 16);
      const { internals } = await simulateDisplayViewWithInternals(options, { width: 24, height: 16, format: "srgb-16" });
      for (const k of [0, 1, 2]) {
        const r = channel(reference, k), e = channel(internals.expected, k);
        // Expected value against the reference mean, within the limit plus three standard errors of the reference mean.
        const standardError = sd(r) / Math.sqrt(r.length), m = mean(r);
        expect(Math.abs(encode8(mean(e)) - encode8(m))).toBeLessThan(limit + encode8(m + 3 * standardError) - encode8(m));
      }
    }
  }, testTimeout(120_000));

  it("matches the box-downsized capture of a slanted edge", async () => {
    const options: SimulateCaptureOptions = { scene: { preset: "slanted-edge" }, lens: { diffraction: "circular-aperture" }, sensor: { pixelPitchMicrometers: 3 }, output: { width: 192, height: 128 } };
    const capture = await simulateCapture({ ...options, output: { ...options.output, format: "srgb-16" } });
    const reference = areaAverage(capture.image.samples, 192, 128, 24, 16);
    const { internals } = await simulateDisplayViewWithInternals(options, { width: 24, height: 16, samplesPerAxis: 16 });
    let sq = 0, max = 0;
    for (let i = 0; i < reference.length; i++) { const d = encode8(internals.expected[i]!) - encode8(reference[i]!); sq += d * d; max = Math.max(max, Math.abs(d)); }
    expect(Math.sqrt(sq / reference.length)).toBeLessThan(0.6);
    expect(max).toBeLessThan(3);
  }, testTimeout(60_000));

  it("is labelled, deterministic, region-identical and reports its conventions", async () => {
    const options: SimulateCaptureOptions = { scene: { preset: "dead-leaves" }, sensor: { pixelPitchMicrometers: 2 }, output: { width: 300, height: 200 } };
    const a = await simulateDisplayView(options, { width: 30, height: 20 }), b = await simulateDisplayView(options, { width: 30, height: 20 });
    expect(a.kind).toBe("display-view");
    expect(a.label).toMatch(/not a capture/u);
    expect(a).not.toHaveProperty("raw");
    expect(Array.from(a.image.samples)).toEqual(Array.from(b.image.samples));
    expect(a.view).toMatchObject({ width: 30, height: 20, frameWidth: 300, frameHeight: 200, scaleX: 10, scaleY: 10, samplesPerAxis: SIMULATE_DISPLAY_VIEW_DEFAULT_SAMPLES_PER_AXIS });
    expect(a.assumptions.map((x) => x.id)).toEqual(expect.arrayContaining(["view.definition", "view.estimation", "view.noise", "view.demosaic", "view.source"]));
    const capture = await simulateCapture(options);
    expect(a.exposure.settings).toEqual(capture.exposure.settings);
    expect(a.scene.sourceSha256).toBe(capture.scene.sourceSha256);
    const region = { x: 7, y: 3, width: 11, height: 9 }, crop = await simulateDisplayView(options, { width: 30, height: 20, region });
    expect(crop.view.region).toEqual(region);
    for (let y = 0; y < 9; y++) for (let x = 0; x < 33; x++) expect(crop.image.samples[y * 33 + x]).toBe(a.image.samples[((y + 3) * 30 + 7) * 3 + x]);
    const sixteen = await simulateDisplayView(options, { width: 30, height: 20, format: "srgb-16" });
    expect(sixteen.image.samples).toBeInstanceOf(Uint16Array);
    // A different noise seed draws a different realization of the same statistics.
    const seeded = await simulateDisplayView({ ...options, sensor: { ...options.sensor, noiseSeed: 2 } }, { width: 30, height: 20 });
    expect(Array.from(seeded.image.samples)).not.toEqual(Array.from(a.image.samples));
  }, testTimeout(60_000));

  it("keeps its bytes: one set of hash locks on x64 for every Node.js version, and its own on arm64 (#508)", async () => {
    // SHA-256 of the samples, the expected values, the noise standard deviations and the diagnostics (timings removed).
    // Re-recorded for #393 (exact area mean): the cases whose footprints hold at most 25 real pixels changed; the first two
    // and the last two (coarser views, stratified estimator) keep their 2.6.0 hashes.
    // Re-recorded for #457 (AHD's choice on the noise-free mosaic): the AHD dead-leaves case (fifth) only, whose expected values
    // moved by up to 1.73 8-bit codes toward the capture (0.37 → 0.16 codes RMS against 16 reference captures); the others,
    // the uniform AHD case included, keep their hashes. Recorded on Linux x64 (CI); see #508 for macOS arm64.
    // Re-recorded for 2.21.0 (signals integrated from the material spectrum per site): every chart case (the radiance scene keeps
    // its hash). The samples are unchanged; the float64 expected values move by at most 9.5·10⁻¹⁵ relative and the noise standard
    // deviations by at most 2.1·10⁻¹³ (a neutral material's spectrum is integrated per site, and with kernels the taps are summed
    // per material and node). The x64 locks were taken with x64 Node 24.1.0 (under Rosetta 2), which reproduces every earlier x64 lock.
    // Re-recorded for 2.22.0 (the AHD low-signal correction removed): the uniform AHD case (second) only, the one case where the
    // correction applied (80 of 80 display pixels): its red expected value rises by 1.19 8-bit codes and green and blue fall by 0.18
    // and 0.42 on average, and 133 of its 240 samples change. The other five keep their hashes (x64 Node 24.1.0 under Rosetta 2 and arm64).
    // 2.26.0 (#643, the view's fast per-tap chart signal): the three chart cases with diffraction (the Siemens star, the patches,
    // dead leaves) were re-recorded on x64 (Node 24.1.0 under Rosetta 2) and arm64: samples unchanged, expected values within
    // 7.2·10⁻¹⁵ relative and noise standard deviations within 1.6·10⁻¹³ relative of 2.25.0; the other three keep their hashes.
    // 2.27.0 (#653, the per-tap chart signal read from the pre-integrated spectral radiance): the same three re-recorded on x64
    // (Node 24.1.0 under Rosetta 2) and arm64: samples unchanged, expected values within 7.1·10⁻¹⁵ relative and noise standard
    // deviations within 2.0·10⁻¹³ relative of 2.26.0; the other three keep their hashes.
    // Each case exercises one path: non-uniform and uniform diffraction sites, AHD at low signal, spectral materials with
    // mirror borders, a radiance scene, AHD with a tone curve, and Speed. The display view's own arithmetic and its
    // illuminant use only correctly rounded operations and the engine's portable functions (src/core/portable-math.ts), so
    // these hashes are the same on Node 22.13, 22 LTS, 24 and 26 (V8 12, 13 and 14), which differ in the last bit of
    // Math.pow: there is one set, with no per-runtime variant. They were recorded on x64 and hold there. The inputs the view
    // takes from the capture's code keep Math, whose transcendental results differ by one ulp between V8 on arm64 and on
    // x64 (#508: first Math.log(14)), so on arm64 (Apple silicon, Linux arm64) five of the six differ and are locked to their
    // own arm64 hashes below (docs/NUMERICAL_CORRECTNESS.md, "Test hash locks and platforms"). Any other mismatch is a
    // portability finding (docs/DISPLAY_VIEW.md, "Same bytes in every engine"). The radiance scene's own function uses exact operations only.
    // 2.28.0 (#697): each case locks two digests, `samples` (the image bytes only) and `internals` (the expected values, the noise
    // standard deviations and the diagnostics), recorded at main (99782e7, 2.27.0's results) on x64 (Node 24.1.0 under Rosetta 2) and
    // arm64, before any 2.28.0 output change. A change that claims "samples unchanged" leaves every `samples` lock as it is.
    // 2.29.0 (#742): the `combined` digest over both, kept for 2.28.0 only, is removed.
    // Record both with RECORD_DISPLAY_VIEW_HASHES=1 (prints them; asserts nothing).
    const red = { kind: "function" as const, wavelengthRangeNanometers: { minimum: 380, maximum: 780 }, evaluate: (nm: number): number => (nm > 600 ? 0.7 : 0.08) };
    const rings = (p: { u: number; v: number }): number => { const t = 20 * (p.u * p.u + p.v * p.v), f = t - Math.floor(t); return 0.1 + 0.6 * (f < 0.5 ? 2 * f : 2 - 2 * f); };
    const cases: [SimulateCaptureOptions, SimulateDisplayViewOptions, Lock][] = [
      [{ scene: { preset: "siemens-star" }, lens: { fNumber: 8, diffraction: "circular-aperture" }, sensor: { pixelPitchMicrometers: 1.4, antiAliasing: { kind: "four-spot" } },
        output: { width: 400, height: 300 } }, { width: 20, height: 15 }, { samples: "39dec138429525f2ad73cb24ca0fa7b431db071b8d1cd331b5b8099e1ef1ccc2", internals: "d486281f67dbb29cb9a297853dd85a57e99df8b2e12c9871a149491116c19b51" }],
      [{ scene: { preset: "uniform", reflectance: 0.18 }, lens: { fNumber: 8, diffraction: "circular-aperture" }, exposure: { iso: 1600, shutterSeconds: 1 / 2000 },
        sensor: { pixelPitchMicrometers: 1.4 }, output: { width: 200, height: 150, demosaic: "ahd" } }, { width: 10, height: 8 }, { samples: "bc1d264dd44debeba66aca79a2c646b70c1cd6644a2c0351f36abeb0fc6c2719", internals: "93e1475a8ccda10fa0ff0701b54ace3ac142fe223c2a5ba613dee233f09414f1" }],
      [{ scene: { preset: "patches", patches: [{ patchId: "a", reflectance: red }, { patchId: "b", reflectance: 0.5 }], columns: 2 }, chartSize: { widthM: 0.002, surroundReflectance: 0.3 },
        lens: { diffraction: "circular-aperture" }, sensor: { pixelPitchMicrometers: 2 }, output: { width: 60, height: 40, borderHandling: "mirror" } }, { width: 12, height: 8 },
      { samples: "3ec02bbaffbd8268c1aeaff7d9249dd5946bcc384fd2578a3938d611f518881e", internals: "aed822141bf5908488d5d23d122a81500870632ad99ae0b46077c6584ff878fe" }],
      [{ scene: { kind: "reflectance-function", sceneId: "rings", evaluate: rings }, lens: { diffraction: "circular-aperture" },
        sensor: { pixelAperture: { kind: "box", samplesPerAxis: 2 } }, output: { width: 48, height: 32 } }, { width: 12, height: 8 }, { samples: "81f26a30d9bff8147f7483873873c6cee8cc3d2eb4e81a9a89d2eacc0a9bd150", internals: "df9cb74dde2e647b24d00c5b901f0eefd3959ab0f0145c52f7be365017a16347" }],
      [{ scene: { preset: "dead-leaves" }, lens: { fNumber: 11, diffraction: "circular-aperture" }, sensor: { pixelPitchMicrometers: 4 },
        output: { width: 300, height: 200, demosaic: "ahd", toneCurve: "positive-reinhard-per-channel" } }, { width: 30, height: 20, region: { x: 5, y: 4, width: 9, height: 7 }, format: "srgb-16" },
      { samples: "8f7d1ba3f0bbaff59575f45d4e35e35966fd63a599c73bc09a9a9006e41a192d", internals: "df7b3c1aede9a558df9acb85c6e364fed1ba97548f2bbca573b680a9e0cfdcfa" }],
      [{ scene: { preset: "dead-leaves" }, sensor: { pixelPitchMicrometers: 2 }, output: { width: 300, height: 200 } }, { width: 30, height: 20 }, { samples: "ebcee09b3b6fb62de3ddf90c81851be65d7bdd1d04640308e54ce25316aa276a", internals: "eb94e4443724e7a5bd1ce650ee4e1f5bf60ff9d7eb8a1b7d230f2b28263c757e" }]
    ];
    const recorded: unknown[] = [];
    for (const [k, [options, view, lock]] of cases.entries()) {
      const { result, internals, signalInput } = await simulateDisplayViewWithInternals(options, view);
      const diagnostics: Partial<typeof result.diagnostics> = { ...result.diagnostics };
      delete diagnostics.timingsMs;
      // #395: diagnostics.fast is additive; it is checked on its own and left out of the recorded digests.
      // 2.20.0: the view's AHD low-signal correction is its fast method (the view's default), so AHD views report the approximation.
      // 2.28.0 (#732): the diffraction window is a fast method too (the view's default).
      expect(diagnostics.fast?.assurance).toBe(Object.values(diagnostics.fast?.applied ?? {}).includes(true) ? "approximation-with-a-priori-bound" : "engine-reference");
      delete diagnostics.fast;
      // #533: diagnostics.highlight is additive too (it changes no sample); it is checked on its own and left out of the digests.
      expect(diagnostics.highlight).toEqual({ saturatedPixelCount: internals.saturatedPixelCount, statistic: "expected-value" });
      delete diagnostics.highlight;
      // 2.32.0 (#948): diagnostics.kernels is additive too; checked on its own and left out of the digests. The kernel kit ran where the
      // view's CPU signal had it (#898, #903): the same bytes either way (test/kernels-diffraction.test.ts).
      expect(diagnostics.kernels).toEqual(signalInput.kernelKit ? { requested: "auto", backend: "wasm-simd128", reason: null } : { requested: "auto", backend: "js", reason: "no-kernel" });
      delete diagnostics.kernels;
      const got = displayViewDigests(result.image.samples, [internals.expected, internals.noiseStd], JSON.stringify(diagnostics));
      if (process.env.RECORD_DISPLAY_VIEW_HASHES === "1") { recorded.push([k + 1, got]); continue; }
      for (const key of ["samples", "internals"] as const)
        expect(got[key], `case ${k + 1} ${key}`).toBe(hashLockOnThisArchitecture(lock[key], ARM64_DISPLAY_VIEW_HASHES));
    }
    if (recorded.length > 0) console.log(JSON.stringify({ arch: process.arch, node: process.version, recorded }));
  }, testTimeout(120_000));

  // #697: one digest over the samples and the float64 internals could not show "samples unchanged": a re-recording after a change of
  // the expected values hid a change of the samples. With two digests, that change is a changed `samples` lock.
  it("locks the samples apart from the internals: a sample one code off changes the samples digest, a last-bit expected value only the internals (#697)", () => {
    const samples = Uint8Array.of(10, 20, 30, 40, 50, 60), expected = Float64Array.of(0.25, 0.5, 0.75), noise = Float64Array.of(0.01, 0.02, 0.03);
    const base = displayViewDigests(samples, [expected, noise], "{}");
    const moved = Float64Array.from(expected); moved[1] = 0.5 + Number.EPSILON / 2; // one ulp above 0.5
    const internalsOnly = displayViewDigests(samples, [moved, noise], "{}");
    expect(internalsOnly.samples).toBe(base.samples);
    expect(internalsOnly.internals).not.toBe(base.internals);
    // The 2.27.0 re-recordings changed the expected values; had a sample moved with them, 2.27.0's single digest would have hidden it in the same re-recording.
    const bumped = Uint8Array.from(samples); bumped[3] = 41;
    const both = displayViewDigests(bumped, [moved, noise], "{}");
    expect(both.samples).not.toBe(base.samples);
    expect(both.internals).toBe(internalsOnly.internals);
  });

  it("keeps the deprecated correction-state API as checked no-ops (2.22.0: the AHD low-signal correction was removed)", async () => {
    const options: SimulateCaptureOptions = { scene: { preset: "step-wedge", steps: 6 }, exposure: { iso: 1600, shutterSeconds: 1 / 2000 }, sensor: { pixelPitchMicrometers: 1.4 },
      output: { width: 120, height: 80, demosaic: "ahd" } };
    const T: SimulateDisplayViewOptions = { width: 30, height: 20, region: { x: 6, y: 5, width: 6, height: 5 } };
    const prepared = await prepareDisplayView(options), before = await prepared.render(T);
    expect(before.diagnostics.ahdCorrectedPixelCount).toBe(0);
    expect(prepared.correctionKey()).toBeNull();
    expect(await prepared.collectCorrectionStates(T)).toEqual({ key: "", gridKeys: new Int32Array(0) });
    expect(await prepared.computeCorrectionStates(Int32Array.of(1, 2, 3))).toEqual({ key: "", gridKeys: new Int32Array(0), values: new Float64Array(0) });
    expect(serializeDisplayViewCorrectionStates()).toEqual([]);
    // Binding stores nothing and changes no byte.
    const good = { key: "k", gridKeys: Int32Array.of(5), values: Float64Array.of(0.1, 0.2, 0.3) };
    expect(bindDisplayViewCorrectionStates([good])).toBe(0);
    expect(bindDisplayViewCorrectionStates([])).toBe(0);
    expect(serializeDisplayViewCorrectionStates()).toEqual([]);
    expect(Array.from((await prepared.render(T)).image.samples)).toEqual(Array.from(before.image.samples));
    // The checks of 2.10 still apply.
    const bad: unknown[] = [
      { key: "k", gridKeys: Int32Array.of(1, 2), values: Float64Array.of(0, 0, 0, 0, Number.NaN, 0) },
      { key: "k", gridKeys: Int32Array.of(1, 2), values: Float64Array.of(0, 0, 0) },
      { key: "k", gridKeys: Int32Array.of(-1), values: Float64Array.of(0, 0, 0) },
      { key: "k", gridKeys: Int32Array.of(97 ** 3), values: Float64Array.of(0, 0, 0) },
      { key: "k", gridKeys: [1], values: Float64Array.of(0, 0, 0) },
      { key: "k", gridKeys: Int32Array.of(1), values: [0, 0, 0] },
      { key: "", gridKeys: Int32Array.of(1), values: Float64Array.of(0, 0, 0) },
      { key: "k", gridKeys: Int32Array.of(1), values: Float64Array.of(0, 0, 0), extra: 1 },
      null, 42
    ];
    for (const entry of bad) expect(() => bindDisplayViewCorrectionStates([good, entry] as never), JSON.stringify(entry)).toThrow(InvalidConfigurationError);
    for (const entries of [undefined, null, {}, "x", 42]) expect(() => bindDisplayViewCorrectionStates(entries as never)).toThrow(InvalidConfigurationError);
    for (const keys of [Int32Array.of(-1), Int32Array.of(97 ** 3), [1], Float64Array.of(1)])
      await expect(prepared.computeCorrectionStates(keys as never)).rejects.toThrow(InvalidConfigurationError);
    const aborted = new AbortController();
    aborted.abort();
    await expect(prepared.computeCorrectionStates(Int32Array.of(1), { signal: aborted.signal })).rejects.toThrow(InvalidConfigurationError);
    await expect(prepared.collectCorrectionStates(T, { signal: aborted.signal })).rejects.toThrow(InvalidConfigurationError);
    await expect(prepared.collectCorrectionStates({ width: 0, height: 4 })).rejects.toThrow(InvalidConfigurationError);
    expect((await prepareDisplayView({ ...options, output: { width: 120, height: 80 } })).correctionKey()).toBeNull();
  }, testTimeout(60_000));

  it("refuses views and capture options it cannot reproduce", async () => {
    const base: SimulateCaptureOptions = { scene: { preset: "uniform" }, output: { width: 16, height: 16 } };
    for (const view of [undefined, { width: 0, height: 4 }, { width: 17, height: 4 }, { width: 4, height: 4, samplesPerAxis: 33 }, { width: 4, height: 4, format: "png" },
      { width: 4, height: 4, region: { x: 3, y: 0, width: 2, height: 1 } }, { width: 4, height: 4, extra: 1 }])
      await expect(simulateDisplayView(base, view as never)).rejects.toThrow(InvalidConfigurationError);
    // #563: lens.projection, lens.distortion, lens.vignetting and camera rotation render (test/display-view-lens.test.ts); #640: under a rolling shutter too.
    for (const extra of [{ lens: { pupilSampling: { radialSamples: 1, angularSamples: 4 } } },
      { output: { width: 16, height: 16, region: { x: 0, y: 0, width: 4, height: 4 } } },
      // #593 (2.22.0): luminance tone curves and highlightMode "reconstruct" render (test/display-view-coupled-rendering.test.ts).
      { output: { width: 16, height: 16, whiteBalance: "auto" } }] as Partial<SimulateCaptureOptions>[])
      await expect(simulateDisplayView({ ...base, ...extra } as SimulateCaptureOptions, { width: 4, height: 4 })).rejects.toThrow(InvalidConfigurationError);
  });
});
