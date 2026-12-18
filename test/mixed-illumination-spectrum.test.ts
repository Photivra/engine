// SPDX-License-Identifier: Apache-2.0
/**
 * #735: under mixed lighting a point's blend, its point sources' fall-off and its material are resolved once per point, not once
 * per spectral node. The spectrum forms (`irradianceSpectrumAt`, the lit provider's spectrum form) give `Object.is` the values of
 * the per-node functions, a caller material scene's `materialAt` runs once per query point, and four requests keep their bytes.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { simulateCapture, type MixedIllumination, type SimulateCaptureOptions } from "../src/index.js";
import { resolveMixedIllumination } from "../src/facade/mixed-illumination.js";
import { buildPlanarSceneRadianceProvider, planarRadianceSpectrumOf, requireCallerScene, resolveCaptureIlluminant } from "../src/facade/scene-radiance.js";
import { resolveChartScene, type ChartScene } from "../src/facade/chart-scenes.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const A = { illuminant: "cie-a" as const, illuminanceLux: 3000 }, B = { illuminant: { kind: "planckian" as const, temperatureKelvin: 6500 }, illuminanceLux: 8000 };
const REGIONS = Array.from({ length: 64 }, (_, i) => ({ source: i % 2, uMin: -1 + (i % 8) * 0.25, uMax: -0.8 + (i % 8) * 0.25,
  vMin: -0.66 + Math.floor(i / 8) * 0.165, vMax: -0.51 + Math.floor(i / 8) * 0.165 }));
const LIGHTS: Record<string, MixedIllumination> = {
  gradient: { sources: [B, A], blend: { kind: "linear-gradient", from: { u: -0.5, v: 0 }, to: { u: 0.5, v: 0 } } },
  radial: { sources: [B, A], blend: { kind: "radial", radius: 0.6 } },
  regions: { sources: [B, A], blend: { kind: "regions", regions: REGIONS, outsideSource: 0 } },
  points: { sources: [B, A], blend: { kind: "linear-gradient", from: { u: -0.5, v: 0 }, to: { u: 0.5, v: 0 } },
    points: [{ illuminant: "cie-a", position: { xM: 0.3, yM: 0.2, heightM: 1 }, intensity: { candela: 900 } }] }
};
const MORE: Record<string, MixedIllumination> = {
  "three sources, a hard edge": { sources: [B, A, { illuminant: { kind: "planckian", temperatureKelvin: 2800 }, illuminanceLux: 2000 }],
    blend: { kind: "linear-gradient", from: { u: -0.8, v: -0.3 }, to: { u: 0.7, v: 0.4 }, stops: [0, 0.5, 0.5] } },
  "points alone": { points: [{ illuminant: "cie-a", position: { xM: 0.1, yM: -0.2, heightM: 0.4 }, intensity: { candela: 300 } },
    { illuminant: { kind: "planckian", temperatureKelvin: 4000 }, position: { xM: -0.4, yM: 0.1, heightM: 0.5 }, intensity: { illuminanceLux: 500, distanceM: 1 } }] },
  flash: { sources: [B, A], blend: { kind: "radial", radius: 0.6 }, flash: { output: { guideNumberM: 20 } } }
};
const NODES = Array.from({ length: 81 }, (_, i) => 380 + 5 * i);
/** Points on a grid that includes the blends' stops, the regions' edges and the frame's edges. */
const POINTS = Array.from({ length: 41 * 33 }, (_, i) => [-1.25 + (i % 41) * 0.0625, -1 + Math.floor(i / 41) * 0.0625] as const);
const sha = (a: ArrayBufferView): string => createHash("sha256").update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest("hex");

describe("mixed lighting resolved per point (#735)", () => {
  it("irradianceSpectrumAt gives irradianceAt's values at every node", () => {
    const out = new Float64Array(NODES.length);
    for (const [name, illumination] of Object.entries({ ...LIGHTS, ...MORE })) {
      const light = resolveMixedIllumination(illumination, resolveCaptureIlluminant, 1 / 125, 2);
      let differ = 0;
      for (const [u, v] of POINTS) {
        light.irradianceSpectrumAt(u, v, u * 0.7, v * 0.7, NODES, out);
        NODES.forEach((nm, n) => { if (!Object.is(out[n], light.irradianceAt(u, v, u * 0.7, v * 0.7, nm))) differ++; });
      }
      expect(differ, name).toBe(0);
    }
  });

  it("the lit provider's spectrum form gives radianceAt's values for charts, the surround and caller scenes", () => {
    const evidence = [{ sourceOrigin: "photivra" as const, sourceReference: "photivra:test", reuseStatus: "photivra-owned" as const }];
    const scenes: [string, Parameters<typeof buildPlanarSceneRadianceProvider>[0]["scene"], boolean][] = [
      ["color patches (spectral materials)", resolveChartScene({ scene: { preset: "color-patches" } as ChartScene, aspect: 2 / 3 }), false],
      ["dead leaves (neutral materials)", resolveChartScene({ scene: { preset: "dead-leaves" } as ChartScene, aspect: 2 / 3 }), false],
      ["a fixed-size chart and its surround", resolveChartScene({ scene: { preset: "color-patches" } as ChartScene, aspect: 2 / 3 }), true],
      ["a caller material scene", requireCallerScene({ kind: "material-function", sceneId: "t735", materials: [0.2, 0.7, 0.45],
        materialAt: (p: { u: number; v: number }) => (p.u * 7 + p.v * 3 > 0 ? 1 : p.v > 0.2 ? 2 : 0) }), true],
      ["a caller reflectance function", requireCallerScene({ kind: "reflectance-function", sceneId: "t735r",
        evaluate: (p: { u: number; wavelengthNanometers: number }) => 0.3 + 0.2 * Math.sin(p.u * 9 + p.wavelengthNanometers / 50) }), false]
    ];
    const out = new Float64Array(NODES.length);
    for (const [name, illumination] of Object.entries(LIGHTS)) {
      const light = resolveMixedIllumination(illumination, resolveCaptureIlluminant);
      for (const [sceneName, scene, sized] of scenes) {
        const provider = buildPlanarSceneRadianceProvider({ scene, sceneId: "s", providerProfileId: "p", illuminant: light.sources[0]!.illuminant, irradianceScale: 1,
          geometry: { distanceM: 2, metresPerFrameUnit: 0.4, ...(sized ? { chart: { widthM: 0.5, heightM: 0.33, surroundReflectance: 0.18 } } : {}) },
          evidence, limitations: [], irradianceAt: light.irradianceAt, illumination: light });
        const spectrum = planarRadianceSpectrumOf(provider.radianceAt)!;
        expect(spectrum, sceneName).toBeTypeOf("function");
        let differ = 0;
        for (const [u, v] of POINTS) {
          spectrum(u, v, NODES, out);
          NODES.forEach((nm, n) => { if (!Object.is(out[n], provider.radianceAt(u, v, nm))) differ++; });
        }
        expect(differ, name + ", " + sceneName).toBe(0);
      }
    }
    // Only the provider's own function has a spectrum form.
    expect(planarRadianceSpectrumOf((u: number) => u)).toBeUndefined();
  });

  it("resolves a caller material scene's material once per query point, not once per spectral node", async () => {
    const calls = async (step: number): Promise<number> => {
      let count = 0;
      await simulateCapture({ scene: { kind: "material-function", sceneId: "t735-count", materials: [0.2, 0.7], materialAt: (p: { u: number }) => (count++, p.u > 0 ? 1 : 0) },
        illumination: LIGHTS.gradient!, sensor: { spectralStepNanometers: step }, output: { width: 64, height: 48 }, fast: false });
      return count;
    };
    const coarse = await calls(20), fine = await calls(5);
    // 81 nodes against 21: per node, materialAt ran about 81 / 21 = 3.9 times as often at 5 nm (3.3 times in 2.27.0 at this
    // size). Per point the counts differ only by the few sites the tabulated path checks through the environment, once per node.
    expect(fine / coarse).toBeLessThan(1.25);
  }, scaledTimeout(60_000));

  it("keeps the samples of the four requests of #735 (96 × 64, 5 nm, full quality)", async () => {
    // Recorded at e228-int 8405ae2, before the change (the same on x64 and arm64: image samples).
    // 2.30.0 (#791): the tabulated check reads eight verification sites instead of four, so 640 more provider evaluations.
    const LOCKS: Record<string, string> = {
      gradient: "0da29c4556cef80e0cd8744b93728a9cad8dcad893afb477f6455fbb0572412a",
      radial: "ffbd087ad8515ec8d49a017ad944dc5e124669fcf9ed113f94ce245ae911ef60",
      regions: "ca69a5b6e81ece1b57e7af8f576d41c38b57694602ae088892a225604c5cb48f",
      points: "0412d24431dac49c8140945566aa77f694e9c100fffdc9d1c71a1fd64f2cdc49"
    };
    for (const [name, illumination] of Object.entries(LIGHTS)) {
      const options: SimulateCaptureOptions = { scene: { preset: "color-patches" }, illumination, sensor: { spectralStepNanometers: 5 }, output: { width: 96, height: 64 }, fast: false };
      const result = await simulateCapture(options);
      expect(sha(result.image.samples), name).toBe(LOCKS[name]);
      expect(result.diagnostics.providerEvaluationCount, name).toBe(518_720);
    }
  }, scaledTimeout(120_000));
  it("keeps a radiance-function scene's surround outside a fixed-size chart (the 2.27.0 bytes)", async () => {
    // Recorded with 2.27.0: outside the chart the surround is lit by the illuminant; the caller's function is not asked there.
    let calls = 0;
    const options: SimulateCaptureOptions = { scene: { kind: "radiance-function", sceneId: "flat", evaluate: () => (calls++, 0.00002) },
      chartSize: { widthM: 0.01, heightM: 0.006 }, output: { format: "srgb-16", width: 48, height: 32 } };
    for (const fast of [true, false]) {
      const result = await simulateCapture({ ...options, fast });
      expect(result.image.samples[0], String(fast)).toBe(25977); // #942 (2.32.0): 26054 before, the white balance at 1 nm
      expect(result.image.samples[(16 * 48 + 24) * 3], String(fast)).toBe(182);
      expect(sha(result.image.samples), String(fast)).toBe("302845d2a760a716b567da1822238c261329953d3f28ad9129835d2b27dfa18c");
    }
    expect(calls).toBeGreaterThan(0);
  }, scaledTimeout(60_000));
});
