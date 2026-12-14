// SPDX-License-Identifier: Apache-2.0

/**
 * 2.31.0 (size pass): the framing functions and the lens resolutions read the 35 mm crop factor and the thin-lens magnification
 * through `imagingAreaCropFactor35Mm` and `thinLensMagnification`, which leave the result envelope's code out of their bundles.
 * Each must give the number, or the refusal (class and text), of the public calculation it stands for, for every input.
 */

import { describe, expect, it } from "vitest";
import { calculateEquivalentFocalLength35Mm, calculateThinLensImageDistance } from "../src/index.js";
import { imagingAreaCropFactor35Mm } from "../src/sensor/sensor-geometry.js";
import { thinLensMagnification } from "../src/optics/thin-lens.js";
import { thinLensWorkingFNumberFactor } from "../src/optics/scene-to-sensor-irradiance.js";

const outcome = (run: () => number): unknown => {
  try { return run(); } catch (error) { return [(error as Error).constructor.name, (error as Error).name, (error as Error).message, (error as { code?: string }).code]; }
};
// Ordinary sizes, the ends of the float range (the sum of squares underflows or overflows; the aspect ratio or the crop factor is
// not finite) and values that are not positive finite numbers.
const VALUES: unknown[] = [36, 24, 23.5, 15.6, 6.17, 4.55, 1, 0.001, 1e7, 1e-7, 1e-160, 1e-200, 5e-324, 1e-320, 1e154, 1e155, 1e200, 1.7976931348623157e308,
  0, -0, -1, NaN, Infinity, -Infinity, undefined, null, "36", true, {}, [], [36]];

describe("the crop factor and magnification without the result envelope", () => {
  it("imagingAreaCropFactor35Mm gives calculateEquivalentFocalLength35Mm's crop factor at 1 mm, or its refusal", () => {
    let numbers = 0, refusals = 0;
    for (const w of VALUES) for (const h of VALUES) {
      const expected = outcome(() => calculateEquivalentFocalLength35Mm({ focalLengthMm: 1, activeImagingArea: { widthMm: w as number, heightMm: h as number } }).value.cropFactor35Mm);
      const actual = outcome(() => imagingAreaCropFactor35Mm(w as number, h as number));
      expect(actual, String(w) + " × " + String(h)).toStrictEqual(expected);
      if (typeof expected === "number") { numbers++; expect(Object.is(actual, expected)).toBe(true); } else refusals++;
    }
    // Both kinds occur, and the three refusals of the envelope's own finite check are among them.
    expect(numbers).toBeGreaterThan(100);
    expect(refusals).toBeGreaterThan(100);
    expect(outcome(() => imagingAreaCropFactor35Mm(1e7, 5e-324))).toStrictEqual(["InvalidScientificResultError", "InvalidScientificResultError", "Calculation produced a non-finite number at value.aspectRatio.", "INVALID_SCIENTIFIC_RESULT"]);
    expect(outcome(() => imagingAreaCropFactor35Mm(5e-324, 5e-324))).toStrictEqual(["InvalidScientificResultError", "InvalidScientificResultError", "Calculation produced a non-finite number at value.cropFactor35Mm.", "INVALID_SCIENTIFIC_RESULT"]);
    expect(outcome(() => imagingAreaCropFactor35Mm(0, 24))).toStrictEqual(["InvalidScientificInputError", "InvalidScientificInputError", "imagingArea.widthMm must be a finite number greater than zero.", "INVALID_SCIENTIFIC_INPUT"]);
  });

  it("thinLensMagnification gives calculateThinLensImageDistance's magnification, or its refusal", () => {
    let numbers = 0, refusals = 0;
    const lengths: unknown[] = [50, 35, 4.2, 800, 1, 1e-3, 1e7, 1e-160, 5e-324, 1e155, 1e300, 1.7976931348623157e308, 0, -1, NaN, Infinity, undefined, null, "50", {}];
    const distances: unknown[] = [1, 0.05, 0.0500001, 0.05 * (1 + 2 ** -52), 10, 1e7, 1e-3, 1e-320, 5e-324, 1e150, 1e300, 1e306, 1.7976931348623157e308, 0, -1, NaN, Infinity, undefined, null, "1", {}];
    for (const f of lengths) for (const d of distances) {
      const expected = outcome(() => calculateThinLensImageDistance({ focalLengthMm: f as number, objectDistanceM: d as number }).value.magnification);
      const actual = outcome(() => thinLensMagnification(f as number, d as number));
      expect(actual, String(f) + " mm at " + String(d) + " m").toStrictEqual(expected);
      if (typeof expected === "number") {
        numbers++;
        expect(Object.is(actual, expected)).toBe(true);
        expect(Object.is(thinLensWorkingFNumberFactor(f as number, d as number), 1 + expected)).toBe(true);
      } else refusals++;
    }
    expect(numbers).toBeGreaterThan(50);
    expect(refusals).toBeGreaterThan(100);
    expect(outcome(() => thinLensMagnification(50, 0.05))).toStrictEqual(["InvalidScientificInputError", "InvalidScientificInputError", "objectDistanceM must place the object plane beyond the focal length.", "INVALID_SCIENTIFIC_INPUT"]);
    expect(outcome(() => thinLensMagnification(1e300, 1e306))).toStrictEqual(["InvalidScientificResultError", "InvalidScientificResultError", "Calculation produced a non-finite number at value.imageDistanceMm.", "INVALID_SCIENTIFIC_RESULT"]);
  });
});
