// SPDX-License-Identifier: Apache-2.0
/**
 * #854: a catalogue lens resolved by its id alone. `resolveGenericLensById` gives `resolveGenericLens({ lensId, ... })`'s lens value for
 * value, and a bundle that calls it carries no module of the lens record check (`generic-lens-record-check.ts`); the record check
 * itself bundles no sensor module (`checkFieldRanges` is in `core/field-ranges.ts`). The module lists are read from rolldown bundles
 * built as `test/capture-bundle.test.ts` builds them; the size row of the root export is in that file.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { rolldown } from "rolldown";
import { InvalidConfigurationError, InvalidScientificInputError } from "../src/index.js";
import { GENERIC_LENS_IDS, resolveGenericLens } from "../src/equipment/generic-lens-catalogue.js";
import { resolveGenericLensById } from "../src/equipment/generic-lens-by-id.js";
import { genericLensEntry } from "../src/equipment/generic-lens-catalogue-record.js";
import { calculateLateralColorFringe } from "../src/optics/generic-lens-lateral-color.js";
import { createGenericLensCorrectionProfile } from "../src/output/generic-lens-corrections.js";
import { scaledTimeout as testTimeout } from "./helpers/test-timeout.js";

const FULL_FRAME = { widthMm: 36, heightMm: 24 }, PHONE = { widthMm: 9.8, heightMm: 7.35 };

/** The modules (paths relative to src/) of a minified, tree-shaken rolldown bundle of `names` imported from `module`. */
async function bundledModules(module: string, names: string[]): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), "photivra-lens-by-id-"));
  try {
    const entry = join(dir, "entry.mjs");
    writeFileSync(entry, `import { ${names.join(", ")} } from ${JSON.stringify(resolve(module))};\nglobalThis.keep = [${names.join(", ")}];\n`);
    const build = await rolldown({ input: entry, logLevel: "silent", resolve: { extensionAlias: { ".js": [".ts", ".js"] } } });
    const { output } = await build.generate({ format: "esm", minify: true });
    await build.close();
    return output.flatMap((c) => (c.type === "chunk" ? Object.keys(c.modules) : [])).map((id) => id.replace(/\\/gu, "/").replace(/^.*\/src\//u, ""));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("a catalogue lens resolved by id (#854)", () => {
  it("is resolveGenericLens's lens for every id, at three f-numbers and two focus distances", () => {
    expect(GENERIC_LENS_IDS).toHaveLength(33);
    for (const lensId of GENERIC_LENS_IDS) {
      const activeImagingArea = lensId.endsWith("-phone") ? PHONE : FULL_FRAME, lens = resolveGenericLens({ lensId, activeImagingArea });
      const fNumbers = [lens.widestFNumber, lens.fNumbers[Math.floor(lens.fNumbers.length / 2)]!, lens.narrowestFNumber];
      for (const fNumber of fNumbers) {
        for (const focusDistanceM of [undefined, lens.minimumFocusDistanceM * 1.5]) {
          const input = { lensId, activeImagingArea, fNumber, ...(focusDistanceM === undefined ? {} : { focusDistanceM }) };
          expect(resolveGenericLensById(input), lensId + " f/" + fNumber + " " + String(focusDistanceM)).toStrictEqual(resolveGenericLens(input));
        }
      }
    }
  });

  it("refuses what resolveGenericLens refuses for an id, and names a record or values as unknown fields", () => {
    const refusals: [unknown, Error][] = [
      [{ lensId: "pv-1-1", activeImagingArea: FULL_FRAME }, new InvalidConfigurationError("lensId must be a generic lens catalogue id (GENERIC_LENS_IDS), for example \"pv-50-1.2-pro\" or \"pv-50-1.8\".")],
      [{ lensId: "pv-50-1.8", activeImagingArea: FULL_FRAME, fNumber: 1.4 }, new InvalidScientificInputError("fNumber 1.4 is outside the PV 50 1.8 range f/1.8–f/22.")],
      [{ lensId: "pv-50-1.8", activeImagingArea: { widthMm: 0, heightMm: 24 } }, new InvalidScientificInputError("activeImagingArea.widthMm must be a positive finite number.")]
    ];
    for (const [input, error] of refusals) {
      expect(() => resolveGenericLensById(input as never)).toThrow(error);
      expect(() => resolveGenericLens(input as never)).toThrow(error);
    }
    expect(() => resolveGenericLensById({ activeImagingArea: FULL_FRAME } as never)).toThrow(/^lensId must be a generic lens catalogue id/u);
    for (const key of ["record", "values", "bokeh"]) {
      expect(() => resolveGenericLensById({ lensId: "pv-50-1.8", activeImagingArea: FULL_FRAME, [key]: {} } as never))
        .toThrow(new InvalidConfigurationError("resolveGenericLensById input has unknown field \"" + key + "\"."));
    }
    expect(() => resolveGenericLensById(null as never)).toThrow(new InvalidConfigurationError("resolveGenericLensById input must be an object."));
  });

  // #867: the two root functions that take a catalogue id only resolve it without the record check; a missing id is refused by its own
  // option's name (it gave "Give exactly one lens: a catalogue id or a record.", which names a record they do not take).
  it("is how the lateral color fringe and the lens correction profile resolve their lensId (#867)", async () => {
    const message = "lensId must be a generic lens catalogue id (GENERIC_LENS_IDS), for example \"pv-50-1.2-pro\" or \"pv-50-1.8\".";
    expect(() => calculateLateralColorFringe({ activeImagingArea: FULL_FRAME, pixelPitchMicrometers: 6 } as never)).toThrow(new InvalidConfigurationError(message));
    const lens = resolveGenericLensById({ lensId: "pv-50-1.8", activeImagingArea: FULL_FRAME, fNumber: 4 });
    const state = { bodyId: "b", bodyVersion: "1", lensId: "pv-50-1.8", lensVersion: "1", focalLengthMm: lens.focalLengthMm, aperture: 4, focusDistanceM: 5, captureMode: "still",
      outputWidth: 600, outputHeight: 400, frameRateHz: 0, stabilizationMode: "off" } as const;
    expect(createGenericLensCorrectionProfile({ lensId: "pv-50-1.8", activeImagingArea: FULL_FRAME, state })).toBeDefined();
    expect(() => createGenericLensCorrectionProfile({ activeImagingArea: FULL_FRAME, state } as never)).toThrow(new InvalidConfigurationError(message));
    for (const name of ["calculateLateralColorFringe", "createGenericLensCorrectionProfile"]) {
      const modules = await bundledModules("src/index.ts", [name]);
      expect(modules, name).toContain("equipment/generic-lens-catalogue-record.ts");
      expect(modules.filter((id) => id.endsWith("generic-lens-record-check.ts")), name).toEqual([]);
    }
  }, testTimeout(120_000));

  // #883: genericLensEntry refuses an unknown id under the option name its caller gives (a capture's lens.catalogue, a framing
  // function's catalogue); without one it names lensId, the option of the functions above.
  it("names the caller's option for an unknown id, and lensId by default (#883)", () => {
    const rest = " must be a generic lens catalogue id (GENERIC_LENS_IDS), for example \"pv-50-1.2-pro\" or \"pv-50-1.8\".";
    for (const name of ["lens.catalogue", "lens.catalogue.kind", "catalogue", "catalogue.kind"]) {
      expect(() => genericLensEntry("pv-no-such-lens", name), name).toThrow(new InvalidConfigurationError(name + rest));
    }
    expect(() => genericLensEntry("pv-no-such-lens")).toThrow(new InvalidConfigurationError("lensId" + rest));
    expect(genericLensEntry("pv-50-1.8", "lens.catalogue").lensId).toBe("pv-50-1.8");
  });

  it("bundles no module of the record check, and the record check bundles no sensor module", async () => {
    const byId = await bundledModules("src/equipment/generic-lens-by-id.ts", ["resolveGenericLensById"]);
    expect(byId).toContain("equipment/generic-lens-catalogue-record.ts");
    expect(byId.filter((id) => id.endsWith("generic-lens-record-check.ts") || id.endsWith("field-ranges.ts") || id === "sensor/sensor-characteristics.ts")).toEqual([]);
    // resolveGenericLens takes a record in the same function, so its bundle keeps the check; the id-only export is how a caller sheds it.
    expect(await bundledModules("src/equipment/generic-lens-catalogue.ts", ["resolveGenericLens"])).toContain("equipment/generic-lens-record-check.ts");
    const check = await bundledModules("src/equipment/generic-lens-record-check.ts", ["parseGenericLensRecord", "GENERIC_LENS_RECORD_RANGES"]);
    expect(check).toContain("core/field-ranges.ts");
    expect(check.filter((id) => id.startsWith("sensor/"))).toEqual([]);
  }, testTimeout(120_000));
});
