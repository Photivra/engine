// SPDX-License-Identifier: Apache-2.0
/**
 * #568: whole-frame `simulateCapture` cost with `lens.catalogue`, exact and fast (`fast: true`), against the same capture with
 * `lens.prime` (the issue's benchmark: Siemens star, full frame 36 × 24 mm, f/8, default 20 nm spectral step, one thread).
 * Uses the built `dist` (run `npm run build` first). Each width runs in one process; the captures alternate (prime, fast,
 * exact) so machine load affects them alike; the first round warms the process and is reported apart.
 *
 *   node scripts/benchmark-catalogue-capture.mjs                  # widths 48, 192, 384, 768; exact up to 384
 *
 * Environment: WIDTHS (default 48,192,384,768), EXACT_MAX_WIDTH (default 384), LENS (default pv-50-1.8, the app's default
 * lens), F (default 8), REPEATS (timed rounds after the warm-up, default 5; exact runs once per width).
 *
 * MODE=values (#809, #810; needs the facade wiring of `lens.catalogue.record` and `.values`): per width, the fast capture with the lens id
 * against the same lens as a record (`resolveGenericLensRecord(id)` as `lens.catalogue.record`), the lens's own values passed back, and
 * one changed value per term, alternating in each round; then the display view (VIEW_WIDTH of the frame, default 96) with the id against
 * a changed sharpness value, a new one each round, so the view's cross-view PSF zone cache cannot hold it. Default WIDTHS 192,768.
 */
import "./require-fresh-dist.mjs";
import console from "node:console";
import { loadavg } from "node:os";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

const root = new URL("..", import.meta.url);
const { resolveGenericLensRecord, simulateCapture, simulateDisplayView } = await import(pathToFileURL(fileURLToPath(new URL("dist/index.js", root))).href);
const valuesMode = process.env.MODE === "values";
const widths = (process.env.WIDTHS ?? (valuesMode ? "192,768" : "48,192,384,768")).split(",").map(Number), exactMax = Number(process.env.EXACT_MAX_WIDTH ?? 384);
const lensId = process.env.LENS ?? "pv-50-1.8", N = Number(process.env.F ?? 8), repeats = Number(process.env.REPEATS ?? 5);

const capture = async (W, lens, fast) => {
  const started = performance.now();
  const r = await simulateCapture({ scene: { preset: "siemens-star" }, subjectDistanceM: 5, output: { width: W, height: W * 2 / 3, format: "srgb-16" },
    sensor: { pixelPitchMicrometers: 36000 / W }, lens: { ...lens, fNumber: N }, exposure: { mode: "manual", shutterSeconds: (N / 8) ** 2 / 125, iso: 100 }, fast });
  return { ms: performance.now() - started, applied: r.diagnostics.fast.applied["lens.catalogue"] ?? null, samples: r.image.samples };
};
const median = (values) => { const s = [...values].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
if (valuesMode) await benchmarkValues();
const rows = [];
for (const W of widths) {
  const prime = [], fast = [];
  let exact = null, fastSamples, fastApplied;
  for (let round = 0; round <= repeats; round++) {
    const p = await capture(W, { prime: 50 }, false), f = await capture(W, { catalogue: lensId }, true);
    if (round > 0) { prime.push(p.ms); fast.push(f.ms); }
    fastSamples = f.samples; fastApplied = f.applied;
  }
  let codeDifference = null;
  if (W <= exactMax) {
    const e = await capture(W, { catalogue: lensId }, false);
    exact = e.ms;
    codeDifference = 0;
    for (let i = 0; i < e.samples.length; i++) codeDifference = Math.max(codeDifference, Math.abs(e.samples[i] - fastSamples[i]));
  }
  const row = { width: W, height: W * 2 / 3, lens: lensId, fNumber: N, primeMedianS: +(median(prime) / 1000).toFixed(3), fastMedianS: +(median(fast) / 1000).toFixed(3),
    fastOverPrime: +(median(fast) / median(prime)).toFixed(2), exactS: exact === null ? null : +(exact / 1000).toFixed(2), fastApplied,
    largestSrgb16CodeDifferenceFastVsExact: codeDifference, loadAverage: +loadavg()[0].toFixed(1) };
  rows.push(row);
  console.log(JSON.stringify(row));
}
console.log("\n| Width × height | lens.prime 50 (median) | lens.catalogue fast (median) | Fast ÷ prime | lens.catalogue exact | Largest sRGB-16 code difference, fast vs exact |");
console.log("| --- | --- | --- | --- | --- | --- |");
for (const r of rows) console.log("| " + r.width + " × " + r.height + " | " + r.primeMedianS + " s | " + r.fastMedianS + " s | " + r.fastOverPrime + " | " +
  (r.exactS === null ? "not run" : r.exactS + " s") + " | " + (r.largestSrgb16CodeDifferenceFastVsExact ?? "—") + " |");
console.log("\nNode " + process.version + ", load average " + rows.map((r) => r.loadAverage).join(" / ") + ", " + repeats + " timed rounds per width after one warm-up.");

/** MODE=values (#809, #810): the lens id against its record and its values, and one changed value per term (see the header). */
async function benchmarkValues() {
  const own = resolveGenericLensRecord(lensId), v = own.values;
  // Each changed value inside its range and different from the lens's own; flare and breathing with their flags, the focus scatter with
  // lens.focusScatter (and so the same flag on the id's capture of that term).
  const terms = [["sphericalWaves", v.sphericalWaves + 0.6], ["comaWaves", v.comaWaves + 0.6], ["astigmatismWaves", v.astigmatismWaves + 0.6],
    ["fieldCurvatureWaves", v.fieldCurvatureWaves + 0.6], ["closeFocusFactor", 1], ["axialColorWaves", 1.5], ["lateralColorFraction", 0.0008],
    ["distortionMagnitude", 0.05], ["naturalVignettingStops", 1.5], ["opticalVignettingStops", 0.2], ["veilingGlareFraction", 0.2, { flare: true }],
    ["breathingFraction", 0.3, { breathing: true }]];
  const shoot = async (W, catalogue, lens = {}) => {
    const started = performance.now();
    const r = await simulateCapture({ scene: { preset: "siemens-star" }, subjectDistanceM: 5, output: { width: W, height: W * 2 / 3, format: "srgb-16" },
      sensor: { pixelPitchMicrometers: 36000 / W }, lens: { catalogue, fNumber: N, ...lens }, exposure: { mode: "manual", shutterSeconds: (N / 8) ** 2 / 125, iso: 100 }, fast: true });
    const grid = r.assumptions.find((a) => a.id === "fast.lens.catalogue")?.value;
    return { ms: performance.now() - started, grid: grid ? grid.gridColumns + " × " + grid.gridRows : "exact method" };
  };
  const variants = [["id", lensId], ["record", { record: own }], ["own values", { kind: lensId, values: { ...v } }],
    ...terms.map(([key, value, flags]) => [key, { kind: lensId, values: { [key]: value }, ...flags }, flags])];
  for (const W of widths) {
    const times = variants.map(() => []), grids = variants.map(() => "");
    const flagged = new Map();
    for (let round = 0; round <= repeats; round++) {
      for (let i = 0; i < variants.length; i++) {
        const [, catalogue, flags] = variants[i], r = await shoot(W, catalogue);
        if (round > 0) times[i].push(r.ms);
        grids[i] = r.grid;
        // The id's capture with the same flag, for flare and breathing (they cost on their own).
        if (flags) { const key = JSON.stringify(flags), b = await shoot(W, { kind: lensId, ...flags }); if (round > 0) { if (!flagged.has(key)) flagged.set(key, []); flagged.get(key).push(b.ms); } }
      }
    }
    const id = median(times[0]);
    console.log("\n| " + W + " × " + W * 2 / 3 + ", fast, f/" + N + " | Median | ÷ the id's | Field grid |\n| --- | --- | --- | --- |");
    for (let i = 0; i < variants.length; i++) {
      const [name, , flags] = variants[i], reference = flags ? median(flagged.get(JSON.stringify(flags))) : id;
      console.log("| " + name + (flags ? " (against the id with " + Object.keys(flags)[0] + ": " + (reference / 1000).toFixed(3) + " s)" : "") + " | " + (median(times[i]) / 1000).toFixed(3) + " s | " +
        (median(times[i]) / reference).toFixed(2) + " | " + grids[i] + " |");
    }
  }
  // The display view: the id (its zones cached after the warm-up) against a new sharpness value each round (its zones resolved anew).
  const viewWidth = Number(process.env.VIEW_WIDTH ?? 96), W = widths.at(-1);
  const view = async (catalogue) => {
    const started = performance.now();
    await simulateDisplayView({ scene: { preset: "siemens-star" }, subjectDistanceM: 5, output: { width: W, height: W * 2 / 3, format: "srgb-8" }, sensor: { pixelPitchMicrometers: 36000 / W },
      lens: { catalogue, fNumber: N }, exposure: { mode: "manual", shutterSeconds: (N / 8) ** 2 / 125, iso: 100 } }, { width: viewWidth, height: viewWidth * 2 / 3 });
    return performance.now() - started;
  };
  const ids = [], changed = [];
  for (let round = 0; round <= repeats; round++) {
    const a = await view(lensId), b = await view({ kind: lensId, values: { comaWaves: v.comaWaves + 0.1 + round * 0.01 } });
    if (round > 0) { ids.push(a); changed.push(b); }
  }
  console.log("\nDisplay view " + viewWidth + " × " + viewWidth * 2 / 3 + " of " + W + " × " + W * 2 / 3 + ": id " + (median(ids) / 1000).toFixed(3) + " s (zones cached), a new comaWaves each round " +
    (median(changed) / 1000).toFixed(3) + " s (zones resolved), ratio " + (median(changed) / median(ids)).toFixed(2) + ".");
  console.log("\nNode " + process.version + ", load average " + loadavg().map((l) => l.toFixed(1)).join(" / ") + ", " + repeats + " timed rounds after one warm-up.");
  process.exit(0);
}
