// SPDX-License-Identifier: Apache-2.0

/**
 * #861: the integer powers of src/ with an exponent of 3 or more take fixed products, `portablePow` or exact forms, so their results
 * have the same float64 bits on every Node line. Each pin goes through a public function and was chosen where Node 22.23.5 and
 * Node 24.22.3 gave different bits before the change (the old values of both lines are in the commit that added this file); the
 * warp opcode is pinned where the new form changed the result, because no input among those tried differed between the two
 * lines before. The exact sites have exact assertions: the TIFF and DNG rational denominators, 25⁷ and the RGBTables sample
 * count. The two lens-record sites are pinned in test/generic-lens-record.test.ts; the singularity guard's product in
 * colorimetry-math.ts has no pin.
 */
import { describe, expect, it } from "vitest";
import {
  calculateCieDaylightComponentWeights, calculateCieIlluminantARelativeSpectralPower, calculateColorDifference, calculatePlanckianSpectralRadiance,
  calculateXyzFromCielab, createWavefrontPupilGrid, estimateCorrelatedColorTemperatureMcCamy, estimatePlanckianLocusChromaticity, evaluateZernikePolynomial,
  InvalidConfigurationError, parseDngRawImage, parseDngRgbTables, resolveGenericLens, serializeRewrittenDng
} from "../src/index.js";
import { createDngLensCorrectionOpcodes } from "../src/capture/dng-lens-correction-opcodes.js";
import { exportTiffRationals } from "../src/capture/export-tiff.js";
import { genericLensDispersion } from "../src/equipment/generic-lens-catalogue.js";
import { packBits, writeTiff } from "./helpers/dng-test-writer.js";

/** The float64 bits of x in hexadecimal. */
function bits(x: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

describe("integer powers give the same bits on every Node line (#861)", () => {
  it("Planck's law, illuminant A, the Planckian locus and the daylight locus", () => {
    // λ⁵ (portablePow). Before: Node 22 40c15b57a1c020b3, Node 24 40c15b57a1c020b4.
    expect(bits(calculatePlanckianSpectralRadiance({ temperatureKelvin: 5000, wavelengthNanometers: 403 }))).toBe("40c15b57a1c020b4");
    // (560 / λ)⁵ (portablePow). Before: Node 22 3ff374cc2df844f6, Node 24 3ff374cc2df844f5.
    expect(bits(calculateCieIlluminantARelativeSpectralPower(307))).toBe("3ff374cc2df844f6");
    // λ⁵ of the integrated locus (portablePow). Before: y on Node 22 3fd5a331ce44c650, on Node 24 3fd5a331ce44c64e.
    const locus = estimatePlanckianLocusChromaticity({ temperatureKelvin: 1000 }).value;
    expect([bits(locus.x), bits(locus.y)]).toEqual(["3fe5197df2acbf78", "3fd5a331ce44c64e"]);
    // T³ (t * t * t). Before: x on Node 22 3fd1694edfd29851, on Node 24 3fd1694edfd29850.
    const daylight = calculateCieDaylightComponentWeights({ correlatedColorTemperatureKelvin: 11394.11, coefficientRounding: "none" }).value.chromaticity;
    expect([bits(daylight.x), bits(daylight.y)]).toEqual(["3fd1694edfd29851", "3fd2290244e542d6"]);
  });

  it("McCamy's CCT, for a positive and a negative n", () => {
    const cct = (x: number, y: number): string => bits(estimateCorrelatedColorTemperatureMcCamy({ chromaticity: { x, y } }).value.correlatedColorTemperatureKelvin);
    // n = 0.915. Before: Node 22 40cd6b9432a10e05, Node 24 40cd6b9432a10e06.
    expect(cct(0.265, 0.259)).toBe("40cd6b9432a10e06");
    // n = -0.859. Before: Node 22 409ee12058802e6a, Node 24 409ee12058802e68.
    expect(cct(0.4, 0.265)).toBe("409ee12058802e68");
  });

  it("the CIELAB inverse and CIEDE2000", () => {
    // f⁻¹(t) = t³ (t * t * t). Before: Node 22 x 3f8537d7f5d59bfe, y 3f9c209f8c1e45a2; Node 24 x 3f8537d7f5d59bff, y 3f9c209f8c1e45a2.
    const xyz = calculateXyzFromCielab({ lab: { lStar: 19, aStar: -40, bStar: 21 }, referenceWhiteXyz: { x: 0.95047, y: 1, z: 1.08883 } }).value;
    expect([bits(xyz.x), bits(xyz.y), bits(xyz.z)]).toEqual(["3f8537d7f5d59bfe", "3f9c209f8c1e45a1", "3f80d61174bfc044"]);
    // C̄⁷ (seventhPower). Before: Node 22 40491aa723b1fd32, Node 24 40491aa723b1fd31.
    const deltaE = calculateColorDifference({ reference: { lStar: 99.31, aStar: 3.31, bStar: -34.48 }, sample: { lStar: 84.1, aStar: -32.74, bStar: 42.8 },
      formula: "ciede2000" }).value.deltaE;
    expect(bits(deltaE)).toBe("40491aa723b1fd32");
    // 25⁷ is the literal 6103515625, exact.
    expect(6103515625).toBe(25 * 25 * 25 * 25 * 25 * 25 * 25);
  });

  it("the Zernike radial polynomials and the Seidel W311 term", () => {
    // ρ^(n − 2k) (a left-to-right product). Noll 4 (exponents 0 and 2) is the control and did not change.
    const zernike = ([j, rho]: readonly [number, number]): string => bits(evaluateZernikePolynomial(j, rho, 0));
    // Before, Node 22 / Node 24: 11: c7 / c5; 22: fe / aa; 37: 8900 / 8c00; 56: 3bf0 / 354e (last digits).
    expect(([[4, 0.55], [11, 0.7], [22, 0.9], [37, 0.97], [56, 0.7]] as const).map(zernike))
      .toEqual(["bfe5e4a3a83146cd", "bff1ddf8cba323c7", "bfec4b03fbe3f6d4", "3fd406ea77068a80", "bfbfc7ba3c1b3bf0"]);
    // h³ (h * h * h). Before: index 14 3f40232345aa5930 on Node 22 and 3f40232345aa592f on Node 24, index 6 the same with the sign.
    const opd = createWavefrontPupilGrid({ pupilDiameterMm: 2, samplesAcross: 5, seidelCoefficients: { w311Micrometers: 0.37 },
      seidelField: { normalizedFieldHeight: 0.11, fieldAzimuthDegrees: 0 } }).value.grid.opticalPathDifferenceMicrometers;
    expect([bits(opd[14]!), bits(opd[6]!)]).toEqual(["3f40232345aa592f", "bf30232345aa592f"]);
  });

  it("the DNG vignette fit and warp opcodes", () => {
    const channels = { red: genericLensDispersion(610), green: genericLensDispersion(540), blue: genericLensDispersion(465) };
    const lens = resolveGenericLens({ lensId: "pv-50-1.8", activeImagingArea: { widthMm: 36, heightMm: 24 }, fNumber: 4 });
    const { opcodes } = createDngLensCorrectionOpcodes(lens, { distortion: true, lateralColor: true, vignetting: true }, 48, 32, 0.75, channels);
    const vignette = opcodes.find((o) => o.opcode === "FixVignetteRadial")!, warp = opcodes.find((o) => o.opcode === "WarpRectilinear")!;
    // t², t³, t⁴, t⁵ (products). Before: Node 22 3fe089a10ef481ba, ...; Node 24 3fe089a10ef4a14c, ... (all five differed).
    expect(vignette.opcode === "FixVignetteRadial" && [...vignette.coefficients.map(bits), bits(vignette.maximumRelativeFitError)]).toEqual(["3fe089a10ef4c942",
      "3fca65807c10aa32", "3fb65356326dae3d", "3f73f1310498b77b", "3f9959c78477128c", "3ecf7d48b1a00000"]);
    // k₁a³ (a * a * a). Before: the green plane's coefficient bf826f4d883982f7 on both lines.
    expect(warp.opcode === "WarpRectilinear" && warp.planes.map((plane) => bits(plane[1]!))).toEqual(["bf826e5019d6562d", "bf826f4d883982f6", "bf8270e5f7faf494"]);
  });
});

describe("exact forms of integer powers (#861)", () => {
  /** The (numerator, denominator) pairs of a little-endian RATIONAL or SRATIONAL value array. */
  const pairs = (data: Uint8Array, signed: boolean): [number, number][] => {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength), out: [number, number][] = [];
    for (let at = 0; at < data.length; at += 8) out.push([signed ? view.getInt32(at, true) : view.getUint32(at, true), view.getUint32(at + 4, true)]);
    return out;
  };

  it("gives TIFF rationals the power-of-ten denominators 10⁰ to 10⁹ and refuses what they cannot hold", () => {
    // limit / v = 2·10^k gives the denominator 10^k.
    const values = Array.from({ length: 10 }, (_, k) => 4294967295 / (2 * Number("1e" + k)));
    const out = pairs(exportTiffRationals(282, false, values).data, false);
    expect(out.map(([, d]) => d)).toEqual([1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9]);
    expect(out.map(([n]) => n)).toEqual(values.map((v, k) => Math.round(v * Number("1e" + k))));
    expect(pairs(exportTiffRationals(37380, true, [-0.5, -107374182.5]).data, true)).toEqual([[-500000000, 1e9], [-1073741825, 10]]);
    // A denominator below 1 (the value exceeds the range) and a numerator of 0 (the value is below the precision) are refused.
    for (const value of [5e9, 1e-12]) expect(() => exportTiffRationals(282, false, [value])).toThrow(InvalidConfigurationError);
  });

  it("gives DNG rationals the power-of-ten denominators 10⁶ to 10⁹ and refuses a value below their precision", () => {
    const width = 4, height = 2, codes = Uint16Array.from({ length: width * height }, (_, i) => 1000 + i);
    const dng = writeTiff(true, [{
      tags: [{ id: 254, type: 4, values: [0] }, { id: 256, type: 4, values: [width] }, { id: 257, type: 4, values: [height] }, { id: 258, type: 3, values: [16] },
        { id: 259, type: 3, values: [1] }, { id: 262, type: 3, values: [32803] }, { id: 277, type: 3, values: [1] }, { id: 278, type: 4, values: [height] },
        { id: 33421, type: 3, values: [2, 2] }, { id: 33422, type: 1, values: [0, 1, 1, 2] }, { id: 50706, type: 1, values: [1, 4, 0, 0] },
        { id: 50717, type: 4, values: [65535] }, { id: 50721, type: 10, values: [10000, 10000, 0, 10000, 0, 10000, 0, 10000, 10000, 10000, 0, 10000, 0, 10000, 0, 10000, 10000, 10000] },
        { id: 50778, type: 3, values: [21] }],
      chunks: { offsetTag: 273, countTag: 279, data: [packBits(codes, width, 16, true)] }
    }]);
    // AsShotNeutral (50728, RATIONAL): limit / v gives 10⁹ for 0.5, 10⁸ for 5, 10⁷ for 50 (and 10⁶ for 500, in the second call).
    const neutral = (values: number[]): [number, number][] => {
      const out = serializeRewrittenDng({ bytes: dng, edits: { asShotNeutral: values } }).bytes;
      expect(parseDngRawImage({ bytes: out }).asShotNeutral).toEqual(values);
      return pairs(tagData(out, 50728), false);
    };
    expect(neutral([0.5, 5, 50])).toEqual([[500000000, 1e9], [500000000, 1e8], [500000000, 1e7]]);
    expect(neutral([500, 1, 4])).toEqual([[500000000, 1e6], [1000000000, 1e9], [4000000000, 1e9]]);
    // BaselineExposure (50730, SRATIONAL): 10⁸ at 10 stops.
    expect(pairs(tagData(serializeRewrittenDng({ bytes: dng, edits: { baselineExposure: 10 } }).bytes, 50730), true)).toEqual([[1000000000, 1e8]]);
    expect(() => serializeRewrittenDng({ bytes: dng, edits: { asShotNeutral: [1e-12, 1, 1] } })).toThrow(/outside the range a TIFF rational can hold/u);
  });

  it("reads d³ × 3 samples of an RGBTables table", () => {
    for (const divisions of [2, 3, 17, 32]) {
      const n = divisions * divisions * divisions * 3, bytes = new Uint8Array(8 + 2 + 5 + 2 * n), view = new DataView(bytes.buffer);
      view.setUint32(0, 1, true);
      bytes.set([divisions, 1, 0, 4, 0], 10);
      for (let i = 0; i < n; i++) view.setUint16(15 + 2 * i, i % 65536, true);
      expect(parseDngRgbTables(bytes, true)!.tables[0]!.samples.length).toBe(n);
      expect(() => parseDngRgbTables(bytes.subarray(0, bytes.length - 1), true)).toThrow(/truncated/u);
    }
  });
});

/** The value bytes of tag `id` in IFD 0 of a little-endian TIFF. */
function tagData(tiff: Uint8Array, id: number): Uint8Array {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength), ifd = view.getUint32(4, true), size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
  for (let i = 0; i < view.getUint16(ifd, true); i++) {
    const at = ifd + 2 + 12 * i;
    if (view.getUint16(at, true) !== id) continue;
    const bytes = size[view.getUint16(at + 2, true)]! * view.getUint32(at + 4, true), offset = bytes > 4 ? view.getUint32(at + 8, true) : at + 8;
    return tiff.subarray(offset, offset + bytes);
  }
  throw new Error("tag " + id + " not found");
}
