// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/*
 * #803, #861: V8 rounds `x ** y` and `Math.pow(x, y)` differently on Node 22 and on Node 24 and 26 (ECMA-262 leaves them
 * implementation-approximated). Measured on Node 22.23.5 against Node 24.22.3 (x64, 2·10⁵ seeded x in [0, 1), #861): the exponents
 * 0, 1 and 2 gave the same float64 results; 3, 4, 5, 8 and 16 differed in about 10 % of them, as did non-integer exponents such
 * as 0.75, 1.25 and 2.5, and the literal forms `x ** 3` and `Math.pow(x, 3)` did too. Math.exp, Math.log2, Math.log10, the
 * trigonometric functions and Math.hypot gave the same bits on all three lines over 2·10⁵ arguments each (#803).
 *
 * This static check lists every `**`, `**=` and `Math.pow` in src/ that is not portable by its form. Portable by form: the literal
 * exponent 0, 1 or 2, or a literal power of two (2, 4, 0.5, ...) as the base with an exponent that is an integer by its form (an
 * integer literal, a sum, difference or product of such, a bitwise or shift expression, or Math.floor, Math.ceil, Math.round or
 * Math.trunc of anything), which is exact.
 *
 * A new entry fails the test. Where the result must be the same on every engine, use src/core/portable-math.ts
 * (portableExp2, portablePow, portableExp), a product (x * x) or an exact form (an integer power of two times Math.SQRT2, for
 * example). Otherwise add the expression to RECORDED with the reason in the commit.
 *
 * #863: only the files whose text can hold a power are parsed: those containing `Math.pow`, or `**` once each `/**` that is not
 * preceded by `*` is removed. The filter's one lexical gap is a regular expression literal directly followed by `**` (as in
 * `/a/**b`), which `tsc` rejects.
 *
 * RECORDED: the uses present when the check was added (2.30.0) and the integer powers it passed until #861 (2.31.0). They are not
 * all reviewed: many exponents are integers at run time (bit depths, binary exponents, loop counters) that the form test cannot see,
 * and some integer powers have integer results below 2^53; the others are candidates for the portable helpers. The two of #803
 * (the sunny-16 aperture and the Durand-Dorsey last pass) and the three of the exposure fusion's weight (#829) are no longer here.
 */
const RECORDED = [
  "src/capture/dng-development.ts: 2 ** (baseline + push)",
  "src/capture/dng-import.ts: 2 ** bitsPerSample",
  "src/capture/dng-import.ts: 2 ** p.bits",
  "src/capture/dng-lens-correction-opcodes.ts: 2 ** (-lens.character.vignetting.cornerStops / 2)",
  "src/capture/dng-profile-maps.ts: ((x + 0.055) / 1.055) ** 2.4",
  "src/capture/dng-profile-maps.ts: ((x + 0.09929682680944) / 1.09929682680944) ** (1 / 0.45)",
  "src/capture/dng-profile-maps.ts: 2 ** (e - 15)",
  "src/capture/dng-profile-maps.ts: 2 ** (input.baselineExposureStops ?? 0)",
  "src/capture/dng-profile-maps.ts: t ** map.gamma",
  "src/capture/dng-profile-maps.ts: x ** (1 / 1.8)",
  "src/capture/dng-profile-maps.ts: x ** (1 / 2.2)",
  "src/capture/dng-profile-maps.ts: x ** (1 / 2.4)",
  "src/capture/dng-profile-maps.ts: x ** 0.45",
  "src/capture/dng-profile-maps.ts: x ** 1.8",
  "src/capture/dng-profile-maps.ts: x ** 2.2",
  "src/capture/dng-raw-what-if.ts: 2 ** Math.min(p.stops, 0)",
  "src/capture/jpeg-xl-tiles.ts: 2 ** bits",
  "src/capture/native-raw-development.ts: 2**stops",
  "src/capture/native-raw-development.ts: 2**v.profile.bitDepth",
  "src/capture/native-raw-development.ts: 2**v.profile.renderingExposureEv",
  "src/capture/release-sequence.ts: Math.pow(2, offsetStops / 2)",
  "src/capture/release-sequence.ts: Math.pow(2, offsetStops)",
  "src/capture/release-sequence.ts: Math.pow(2, offsetStops)",
  "src/color/rgb-color-spaces.ts: ((v + 0.099) / 1.099) ** (1 / 0.45)",
  "src/color/rgb-color-spaces.ts: (requireNonNegativeNumber(luminance, \"luminanceCdPerSquareMeter\") / a) ** (1 / g)",
  "src/color/rgb-color-spaces.ts: Math.max(requireFiniteNumber(signal, \"signal\") + b, 0) ** g",
  "src/color/rgb-color-spaces.ts: l ** 0.45",
  "src/color/rgb-color-spaces.ts: lb ** (1 / g)",
  "src/color/rgb-color-spaces.ts: lb ** (1 / g)",
  "src/color/rgb-color-spaces.ts: lw ** (1 / g)",
  "src/color/rgb-color-spaces.ts: root ** g",
  "src/color/srgb-transfer.ts: ((sample+.055)/1.055)**2.4",
  "src/color/srgb-transfer.ts: sample**(1/2.4)",
  "src/color/white-balance.ts: Math.pow(neutral.blue, strength)",
  "src/color/white-balance.ts: Math.pow(neutral.red, strength)",
  "src/equipment/generic-lens-record.ts: 2 ** (-cornerStops / 2)",
  "src/equipment/generic-lens-record.ts: 2 ** -values.opticalVignettingStops",
  "src/equipment/generic-tier-assets.ts: 2**sensor.bitDepth",
  "src/exposure/auto-iso-slowest-shutter.ts: 2 ** -bias",
  "src/exposure/flash-ttl.ts: Math.pow(2, fec)",
  "src/facade/chart-scenes.ts: (hi / lo) ** t",
  "src/facade/display-view-gpu-session.ts: 10 ** (u * 6 - 3)",
  "src/facade/display-view-rendering.ts: chainRule.x.length ** dimensions",
  "src/facade/display-view-rendering.ts: lowRule.x.length ** dimensions",
  "src/facade/simulate-capture.ts: 2 ** (-character.character.vignetting.cornerStops / 2)",
  "src/facade/simulate-capture.ts: 2 ** bitDepth",
  "src/facade/simulate-capture.ts: 2 ** cornerStops",
  "src/facade/simulate-capture.ts: 2 ** exposureCompensationStops",
  "src/facade/simulate-capture.ts: 2 ** regime.adc.bitDepth",
  "src/facade/simulate-capture.ts: 2 ** rendering.bitDepth",
  "src/facade/simulate-capture.ts: 2 ** rendering.bitDepth",
  "src/facade/simulate-capture.ts: 2 ** rendering.renderingExposureEv",
  "src/facade/simulate-capture.ts: 2 ** rendering.renderingExposureEv",
  "src/facade/simulate-capture.ts: 2 ** stops",
  "src/facade/simulate-capture.ts: 2 ** stops",
  "src/gpu/display-view-layered-gpu.ts: 2 ** (k + 1)",
  "src/gpu/display-view-layered-gpu.ts: 2 ** (k + 1)",
  "src/gpu/display-view-layered-gpu.ts: 2 ** (k + 1)",
  "src/gpu/display-view-quality-gpu.ts: 2 ** (24 - b)",
  "src/gpu/display-view-quality-gpu.ts: 2 ** b",
  "src/gpu/image-kernel-accelerator.ts: (sigma / q.whiteLuminance) ** n",
  "src/gpu/image-kernel-accelerator.ts: 2 ** profile.bitDepth",
  "src/gpu/image-kernel-accelerator.ts: 2 ** profile.bitDepth",
  "src/gpu/image-kernel-accelerator.ts: 2 ** profile.renderingExposureEv",
  "src/gpu/image-kernel-accelerator.ts: 2 ** profile.renderingExposureEv",
  "src/gpu/image-kernel-accelerator.ts: sigma ** n",
  "src/gpu/sensor-stage-gpu.ts: 2 ** (e - 11)",
  "src/gpu/sensor-stage-gpu.ts: 2 ** e",
  "src/gpu/sensor-stage-gpu.ts: 2 ** e",
  "src/gpu/sensor-stage-gpu.ts: 2 ** e",
  "src/gpu/sensor-stage-gpu.ts: 2 ** e",
  "src/gpu/sensor-stage-gpu.ts: 2 ** s",
  "src/gpu/sensor-stage-gpu.ts: 2 ** s",
  "src/gpu/wgsl-display-view-coupled.ts: (p.semiSaturation / p.whiteLuminance) ** p.exponent",
  "src/optics/atmospheric-haze.ts: ratio ** -alpha",
  "src/optics/atmospheric-haze.ts: ratio ** -rayleighExponent",
  "src/optics/front-of-lens-filter.ts: Math.pow(10, -transmission .opticalDensityBase10 .value)",
  "src/optics/generic-nd-filter-presets.ts: 2 ** -stops",
  "src/optics/radial-distortion-newton.ts: 2 ** (52 - BISECTION_ITERATIONS + 1)",
  "src/optics/zernike-wavefront.ts: rho ** (n - 2 * k)",
  "src/output/developed-lens-corrections.ts: 2 ** (-cornerStops / 2)",
  "src/output/developed-lens-corrections.ts: 2 ** (-cornerStops / 2)",
  "src/output/lens-corrections.ts: throughput**(-component.strength)",
  "src/output/look-curves.ts: ((1-t)/denominator)**(1/n)",
  "src/output/look-curves.ts: m**-n",
  "src/output/look-curves.ts: white**-n",
  "src/output/native-capture-sdr.ts: 2 ** plan.profile.bitDepth",
  "src/output/native-capture-sdr.ts: 2 ** plan.profile.renderingExposureEv",
  "src/output/native-capture-sdr.ts: 2 ** profile.renderingExposureEv",
  "src/output/print-contrast-reference.ts: 10 ** (-logDifference * logDifference / 2 ** bandwidth)",
  "src/output/print-contrast-reference.ts: 2 ** bandwidth",
  "src/output/print-contrast-reference.ts: luminance ** p[0]!",
  "src/output/print-contrast-reference.ts: omegaPeak ** .1898",
  "src/output/sdr-rendering.ts: (sigma/l)**n",
  "src/output/sdr-rendering.ts: 2**p.bitDepth",
  "src/output/sdr-rendering.ts: 2**p.renderingExposureEv",
  "src/processing/development-detail.ts: 2 ** profile.bitDepth",
  "src/processing/development-detail.ts: 2 ** profile.renderingExposureEv",
  "src/sensor/dark-current.ts: ratio ** alpha",
  "src/sensor/fixed-pattern-noise.ts: n ** 0.75",
  "src/sensor/raw-readout.ts: 2 ** bitDepth",
  "src/sensor/raw-readout.ts: 2 ** regime.adc.bitDepth",
  "src/sensor/sensor-characteristics.ts: 2 ** (bits - adc.bitDepth)",
  "src/sensor/sensor-characteristics.ts: 2 ** adc.bitDepth",
  "src/sensor/sensor-characteristics.ts: 2 ** bits",
  "src/stabilization/camera-shake.ts: 2 ** -input.stabilizationStopsEquivalent",
  // #861: integer exponents other than 0, 1 and 2 that the check passed before 2.31.0.
  "src/capture/dng-lens-correction-opcodes.ts: a ** 3",
  "src/capture/dng-lens-correction-opcodes.ts: t! ** 3",
  "src/capture/dng-lens-correction-opcodes.ts: t! ** 4",
  "src/capture/dng-lens-correction-opcodes.ts: t! ** 5",
  "src/capture/dng-profile-maps.ts: divisions ** 3",
  "src/capture/dng-writer.ts: 10 ** Math.floor(Math.log10(limit / Math.max(1, Math.abs(x))))",
  "src/capture/export-tiff.ts: 10**Math.floor(Math.log10(limit/Math.max(1,Math.abs(v))))",
  "src/color/color-difference.ts: ((c1 + c2) / 2) ** 7",
  "src/color/color-difference.ts: (29 / 3) ** 3",
  "src/color/color-difference.ts: (6 / 29) ** 3",
  "src/color/color-difference.ts: 25 ** 7",
  "src/color/color-difference.ts: cBarP ** 7",
  "src/color/color-difference.ts: t ** 3",
  "src/color/colorimetry-math.ts: scale ** 3",
  "src/color/illuminants.ts: (560 / nm) ** 5",
  "src/color/illuminants.ts: lambda ** 5",
  "src/color/illuminants.ts: lambda ** 5",
  "src/color/illuminants.ts: n ** 3",
  "src/color/illuminants.ts: t ** 3",
  "src/equipment/generic-lens-record.ts: a ** 3",
  "src/equipment/generic-lens-record.ts: a ** 4",
  "src/optics/zernike-wavefront.ts: fieldHeight ** 3",
];

const root = fileURLToPath(new URL("..", import.meta.url));
const K = ts.SyntaxKind;
const INTEGER_CALLS = new Set(["Math.floor", "Math.ceil", "Math.round", "Math.trunc"]);

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).sort().flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
  });
}

/** True when the expression is an integer by its form alone (see the comment above). */
function isIntegerByForm(node: ts.Expression, file: ts.SourceFile): boolean {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  if (ts.isNumericLiteral(node)) return Number.isInteger(Number(node.text));
  if (ts.isPrefixUnaryExpression(node)) {
    return node.operator === K.TildeToken || ((node.operator === K.MinusToken || node.operator === K.PlusToken) && isIntegerByForm(node.operand, file));
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if ([K.GreaterThanGreaterThanToken, K.LessThanLessThanToken, K.BarToken, K.AmpersandToken, K.CaretToken].includes(op)) return true;
    return [K.PlusToken, K.MinusToken, K.AsteriskToken].includes(op) && isIntegerByForm(node.left, file) && isIntegerByForm(node.right, file);
  }
  return ts.isCallExpression(node) && INTEGER_CALLS.has(node.expression.getText(file));
}

/** True for a numeric literal whose value is a power of two (2^k for an integer k). */
function isPowerOfTwoLiteral(node: ts.Expression): boolean {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  if (!ts.isNumericLiteral(node)) return false;
  const v = Number(node.text);
  return v > 0 && Number.isInteger(Math.log2(v)) && 2 ** Math.log2(v) === v;
}

/** #861: true when the power is portable by its form: the literal exponent 0, 1 or 2, or a literal power of two to an integer exponent. */
function isPortableByForm(base: ts.Expression, exponent: ts.Expression, file: ts.SourceFile): boolean {
  let e = exponent;
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  if (ts.isNumericLiteral(e) && ["0", "1", "2"].includes(String(Number(e.text)))) return true;
  return isPowerOfTwoLiteral(base) && isIntegerByForm(exponent, file);
}

/**
 * #863: true when the text can hold a power: it contains `Math.pow`, or `**` once each `/**` that is not preceded by `*` (the
 * opening of a doc comment) is removed. Only these files are parsed.
 */
function mayHoldPower(text: string): boolean {
  return text.includes("Math.pow") || text.replace(/(?<!\*)\/\*\*/g, "").includes("**");
}

/** "path: expression" for every power in the file whose exponent is not an integer by its form. */
function unportablePowers(path: string): string[] {
  const text = readFileSync(path, "utf8");
  return mayHoldPower(text) ? unportablePowersIn(relative(root, path).replace(/\\/g, "/"), text) : [];
}

/** The powers of `unportablePowers` in one text; the source file is created without parent links (#863). */
function unportablePowersIn(name: string, text: string): string[] {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, false), found: string[] = [];
  const visit = (node: ts.Node): void => {
    let base: ts.Expression | undefined, exponent: ts.Expression | undefined;
    if (ts.isBinaryExpression(node) && (node.operatorToken.kind === K.AsteriskAsteriskToken || node.operatorToken.kind === K.AsteriskAsteriskEqualsToken)) [base, exponent] = [node.left, node.right];
    else if (ts.isCallExpression(node) && node.expression.getText(file) === "Math.pow") [base, exponent] = [node.arguments[0], node.arguments[1]];
    if (base !== undefined && exponent !== undefined && !isPortableByForm(base, exponent, file)) {
      found.push(name + ": " + node.getText(file).replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")"));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("non-integer powers in src/ (#803)", () => {
  it("are the recorded ones; a new one uses a portable helper or is recorded with its reason", () => {
    const found = sourceFiles(join(root, "src")).flatMap(unportablePowers).sort();
    expect(found).toEqual([...RECORDED].sort());
  });

  it("parses every file that can hold a power and skips one with only a doc comment (#863)", () => {
    for (const text of ["a ** b", "x **= 2", "Math.pow(a, 3)", "/* c */** b"]) expect(mayHoldPower(text), text).toBe(true);
    expect(mayHoldPower("/** doc */\nexport const a = 1;\n")).toBe(false);
    expect(unportablePowersIn("t.ts", "/** doc */\nconst y = a /* c */** 3;")).toEqual(["t.ts: a /* c */** 3"]);
  });

  it("tells integer exponents from others by their form", () => {
    const check = (source: string): string[] => {
      const file = ts.createSourceFile("t.ts", source, ts.ScriptTarget.Latest, true), out: string[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.AsteriskAsteriskToken && !isIntegerByForm(node.right, file)) out.push(node.getText(file));
        ts.forEachChild(node, visit);
      };
      visit(file);
      return out;
    };
    expect(check("a ** 2; a ** -3; a ** (n >> 1); a ** (4 - ((s + 1) >> 1)); a ** Math.floor(x); a ** (2 * 3 - 1); a ** ~x")).toEqual([]);
    expect(check("a ** 0.5; a ** x; a ** (x / 2); a ** (4 - s / 2); a ** Math.log10(x); a ** 1.5")).toEqual(["a ** 0.5", "a ** x", "a ** (x / 2)",
      "a ** (4 - s / 2)", "a ** Math.log10(x)", "a ** 1.5"]);
  });

  it("lists integer exponents other than 0, 1 and 2 unless the base is a literal power of two (#861)", () => {
    const check = (source: string): string[] => {
      const file = ts.createSourceFile("t.ts", source, ts.ScriptTarget.Latest, true), out: string[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.AsteriskAsteriskToken && !isPortableByForm(node.left, node.right, file)) out.push(node.getText(file));
        if (ts.isCallExpression(node) && node.expression.getText(file) === "Math.pow" && !isPortableByForm(node.arguments[0]!, node.arguments[1]!, file)) out.push(node.getText(file));
        ts.forEachChild(node, visit);
      };
      visit(file);
      return out;
    };
    expect(check("x ** 0; x ** 1; x ** 2; Math.pow(x, 2); 2 ** 10; 2 ** -3; 4 ** (n | 0); 0.5 ** (2 * 3 - 1); 2 ** (b >> 1); Math.pow(2, 7)")).toEqual([]);
    expect(check("x ** 3; x ** -1; x ** 16; Math.pow(x, 3); 10 ** 3; 3 ** 2.5; 2 ** n; 2 ** 0.5; x ** n")).toEqual(["x ** 3", "x ** -1", "x ** 16",
      "Math.pow(x, 3)", "10 ** 3", "3 ** 2.5", "2 ** n", "2 ** 0.5", "x ** n"]);
  });
});
