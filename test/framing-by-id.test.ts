// SPDX-License-Identifier: Apache-2.0
/**
 * #945: `calculateChartFramingById` and `calculateSubjectDistanceForFramingById` frame a chart with a thin lens or a catalogue lens
 * given by its id alone, with the full functions' results, and a bundle of them carries no lens record check. In 2.31.0 the full
 * framing functions carried the check for an id too (esbuild measured its share at 822 B gzip).
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { rolldown } from "rolldown";
import { GENERIC_LENS_IDS, InvalidConfigurationError, SENSOR_PROFILES, calculateChartFraming, calculateChartFramingById, calculateSubjectDistanceForFraming,
  calculateSubjectDistanceForFramingById, resolveGenericLensRecord } from "../src/index.js";
import { scaledTimeout as testTimeout } from "./helpers/test-timeout.js";

/** The modules (paths below src/) and gzip size (level 9) of a minified, tree-shaken consumer of the named root exports. */
async function bundle(names: string[]): Promise<{ modules: string[]; gzip: number }> {
  const dir = mkdtempSync(join(tmpdir(), "photivra-framing-by-id-"));
  try {
    const entry = join(dir, "entry.mjs");
    writeFileSync(entry, `import { ${names.join(", ")} } from ${JSON.stringify(resolve("src/index.ts"))};\nglobalThis.keep = [${names.join(", ")}];\n`);
    const build = await rolldown({ input: entry, logLevel: "silent", resolve: { extensionAlias: { ".js": [".ts", ".js"] } } });
    const { output } = await build.generate({ format: "esm", minify: true });
    await build.close();
    const chunks = output.filter((c) => c.type === "chunk");
    return { modules: chunks.flatMap((c) => Object.keys(c.modules).map((id) => id.replace(/\\/g, "/").replace(/^.*\/src\//, ""))),
      gzip: chunks.reduce((sum, c) => sum + gzipSync(c.code, { level: 9 }).length, 0) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const CHECK = /equipment\/generic-lens-record-check\.ts$/u;

describe("frame a chart with a catalogue lens by id (#945)", () => {
  it("leaves out the lens record check, which the full functions keep", async () => {
    const byId = await bundle(["calculateChartFramingById", "calculateSubjectDistanceForFramingById"]);
    expect(byId.modules.filter((id) => CHECK.test(id))).toEqual([]);
    expect(byId.modules).toContain("facade/subject-framing-by-id.ts");
    expect(byId.modules).not.toContain("facade/subject-framing.ts");
    const full = await bundle(["calculateChartFraming", "calculateSubjectDistanceForFraming"]);
    expect(full.modules.filter((id) => CHECK.test(id))).toHaveLength(1);
    // Measured with rolldown through the root exports on the 2.32.0 branch: 11,705 B gzip (the full functions 12,705 B); limit its
    // measured size.
    expect(byId.gzip).toBeLessThanOrEqual(11_705);
    expect(byId.gzip).toBeLessThan(full.gzip);
  }, testTimeout(120_000));

  const sensor = { widthMm: 36, heightMm: 24 };
  it("gives the full functions' results for every catalogue id, a thin lens and a sensor profile", () => {
    for (const lensId of GENERIC_LENS_IDS) for (const catalogue of [lensId, { kind: lensId }, { kind: lensId, breathing: true }]) {
      for (const fit of [undefined, "contain", "cover"] as const) {
        const input = { sensor, catalogue, chart: { widthM: 0.42, heightM: 0.28 }, ...(fit ? { fit } : {}) };
        expect(calculateSubjectDistanceForFramingById(input), lensId).toEqual(calculateSubjectDistanceForFraming(input));
      }
      const input = { sensor, catalogue, chart: { widthM: 0.42, heightM: 0.28 }, subjectDistanceM: 1.5 };
      expect(calculateChartFramingById(input), lensId).toEqual(calculateChartFraming(input));
    }
    const thin = { sensor, focalLengthMm: 50, chart: { widthM: 0.4 } };
    expect(calculateSubjectDistanceForFramingById(thin)).toEqual(calculateSubjectDistanceForFraming(thin));
    const profile = { sensorProfile: { profile: SENSOR_PROFILES[0]!, width: 60, height: 40 }, focalLengthMm: 50, chart: { widthM: 0.4 }, subjectDistanceM: 2 };
    expect(calculateChartFramingById(profile)).toEqual(calculateChartFraming(profile));
  });

  it("refuses a lens record, values and bokeh by name, and an unknown id as the full functions do", () => {
    const chart = { widthM: 0.42, heightM: 0.28 };
    const record = resolveGenericLensRecord("pv-50-1.8");
    for (const catalogue of [{ record }, { kind: "pv-50-1.8", values: { ghostFraction: 0 } }, { kind: "pv-50-1.8", bokeh: { blades: 6 } }]) {
      expect(() => calculateSubjectDistanceForFramingById({ sensor, catalogue, chart } as never)).toThrow(
        "calculateSubjectDistanceForFramingById takes a catalogue lens by id; catalogue.record, .values and .bokeh need calculateSubjectDistanceForFraming.");
      expect(() => calculateChartFramingById({ sensor, catalogue, chart, subjectDistanceM: 2 } as never)).toThrow(
        "calculateChartFramingById takes a catalogue lens by id; catalogue.record, .values and .bokeh need calculateChartFraming.");
    }
    expect(calculateSubjectDistanceForFraming({ sensor, catalogue: { record }, chart }).lens?.lensId).toBe("pv-50-1.8");
    const message = (f: () => unknown): string => { try { f(); } catch (error) { expect(error).toBeInstanceOf(InvalidConfigurationError); return (error as Error).message; } return ""; };
    for (const catalogue of ["pv-50-9.9", { kind: "pv-50-9.9" }, { kind: 3 }]) {
      const a = message(() => calculateSubjectDistanceForFramingById({ sensor, catalogue, chart } as never));
      expect(a.length).toBeGreaterThan(0);
      expect(a).toBe(message(() => calculateSubjectDistanceForFraming({ sensor, catalogue, chart } as never)));
    }
  });
});
