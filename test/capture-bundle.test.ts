// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { rolldown } from "rolldown";
import { scaledTimeout as testTimeout } from "./helpers/test-timeout.js";
import { wgslMinifyPlugin, wgslRenames } from "../scripts/lib/wgsl-minify.mjs";

/**
 * 2.23.0 (#605, 2026-11-11): every row measures what ships. The published package carries its WGSL without
 * comments or indentation (`npm run build`, scripts/minify-wgsl-dist.mjs), so the bundles here run the same minifier over the
 * `/* wgsl *\/` literals (the plugin the Vitest configs use). PHOTIVRA_WGSL_MINIFY=0 measures the source text instead.
 */
const MINIFY = process.env.PHOTIVRA_WGSL_MINIFY !== "0";

/*
 * 2.22.0 (#594): with the on-demand kits the bundler moves modules that the entry shares with a kit into small chunks the entry
 * imports statically, so "what the first load runs" is the entry chunk plus the chunks it imports statically (its eager chunks),
 * not the entry chunk alone. Before 2.22.0 the entry imported no chunk in these shapes, so the eager chunks were the entry chunk
 * and every figure below measured the same thing (2.21.0's display-view addition: 46,270 B and 18,327 B either way).
 */
interface Bundle {
  /** The eager chunks' modules (paths relative to src/) with their rendered exports. */
  modules: Map<string, readonly string[]>;
  /** Modules of the chunks loaded only on demand (dynamic imports). */
  lazyModules: Set<string>;
  /** The eager chunks' minified size and gzip size (level 9), added up. */
  minified: number;
  gzip: number;
  /** Every chunk's gzip size (level 9) added up, the lazy ones included: what an application's total-JavaScript budget counts. */
  totalGzip: number;
  /** Every chunk: its modules, code, gzip size (level 9), whether it is the entry, and the chunks it imports statically and dynamically. */
  chunks: { fileName: string; modules: Set<string>; code: string; gzip: number; isEntry: boolean; imports: readonly string[]; dynamicImports: readonly string[] }[];
}
const srcPath = (id: string): string => id.replace(/\\/g, "/").replace(/^.*\/src\//, "");
/**
 * Bundles a consumer that imports only the named root exports (rolldown, the bundler Vite uses, at the version of the app's build (#691), minified ESM, tree-shaken,
 * dynamic imports split into their own chunks) and returns its entry chunk's modules and size and the lazy chunks' modules.
 */
async function bundle(names: string[]): Promise<Bundle> {
  const dir = mkdtempSync(join(tmpdir(), "photivra-bundle-"));
  try {
    const entry = join(dir, "entry.mjs");
    writeFileSync(entry, `import { ${names.join(", ")} } from ${JSON.stringify(resolve("src/index.ts"))};\nglobalThis.keep = [${names.join(", ")}];\n`);
    const build = await rolldown({ input: entry, logLevel: "silent", resolve: { extensionAlias: { ".js": [".ts", ".js"] } }, plugins: [MINIFY ? wgslMinifyPlugin() : null] });
    const { output } = await build.generate({ format: "esm", minify: true });
    await build.close();
    const result: Bundle = { modules: new Map(), lazyModules: new Set(), minified: 0, gzip: 0, totalGzip: 0, chunks: [] };
    const chunks = output.filter((c) => c.type === "chunk");
    // The eager chunks: the entry and, transitively, the chunks it imports statically.
    const eager = new Set(chunks.filter((c) => c.isEntry).map((c) => c.fileName));
    for (let grew = true; grew;) {
      grew = false;
      for (const c of chunks) if (eager.has(c.fileName)) for (const i of c.imports) if (!eager.has(i)) { eager.add(i); grew = true; }
    }
    for (const chunk of chunks) {
      const gzip = gzipSync(chunk.code, { level: 9 }).length;
      result.totalGzip += gzip;
      result.chunks.push({ fileName: chunk.fileName, modules: new Set(Object.keys(chunk.modules).map(srcPath)), code: chunk.code, gzip, isEntry: chunk.isEntry, imports: chunk.imports, dynamicImports: chunk.dynamicImports });
      if (!eager.has(chunk.fileName)) { for (const id of Object.keys(chunk.modules)) result.lazyModules.add(srcPath(id)); continue; }
      for (const [id, m] of Object.entries(chunk.modules)) result.modules.set(srcPath(id), m.renderedExports);
      result.minified += Buffer.byteLength(chunk.code);
      result.gzip += gzip;
    }
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The display view (2.6) and the portable functions it uses must not reach bundles that only capture (issue #380).
describe("capture-only bundles", () => {
  it("leave out the display view and the portable functions", async () => {
    const { modules } = await bundle(["simulateCapture", "simulateIdealReference"]);
    expect(modules.has("facade/simulate-capture.ts")).toBe(true);
    expect(modules.has("facade/display-view.ts")).toBe(false);
    expect(modules.has("facade/simulate-display-view.ts")).toBe(false);
    // 2.22.0 (#591, #598): the calculator's channel-response helper and the phone DNG import stay out of captures.
    for (const id of ["output/camera-channel-response.ts", "capture/dng-import.ts", "capture/lossy-jpeg.ts", "capture/jpeg-xl-tiles.ts", "capture/dng-opcodes.ts",
      "capture/dng-profile-maps.ts", "capture/dng-stage-image.ts"]) expect(modules.has(id), id).toBe(false);
    // Captures use only these portable-math exports: the two of 2.5.0 and V8's three-argument hypot sequence of the
    // capture's query arithmetic (#452), the arcsine of the defocus disc kernel the capture applies for lens.defocus (#492), and
    // the cosine and sine of the shaped defocus kernel's blade and circle vertices (lens.defocus bokeh options, #553).
    // 2.22.0 (#594): portableExp and portablePow (about 1 KB of source) are in the first load too, but only because the on-demand
    // Quality kit (diffraction, defocus extras) imports them from the chunk that portable-math shares with the capture; the
    // capture's own code does not call them. 2.26.0 (#641): portableExp2 likewise, for the opt-in kit's hand-shake trajectory.
    // 2.28.0: automatic exposure calls portableLog2, portableExp2 and portablePow (foundation-06, #699), and the catalogue PSF
    // builder portableCosTwoPi and portableSinTwoPi (#674).
    expect([...(modules.get("core/portable-math.ts") ?? [])].sort()).toEqual(["equalWithinUlps", "hypot3", "portableAsin", "portableCosTwoPi", "portableExp", "portableExp2", "portableHypot",
      "portableLog2", "portablePow", "portableSinTwoPi"]);
  }, testTimeout(60_000));

  it("keep them when the display view is imported", async () => {
    const { modules } = await bundle(["simulateDisplayView"]);
    expect(modules.has("facade/display-view.ts")).toBe(true);
    expect(modules.has("facade/simulate-display-view.ts")).toBe(true);
    expect(modules.get("core/portable-math.ts")).toEqual(expect.arrayContaining(["portablePow", "portableLog", "portableExp", "portableCbrt"]));
  }, testTimeout(60_000));
});

// The WebGPU display view (2.11) is loaded only when prepareDisplayView is asked for a GPU mode (issue #383): a bundler that
// splits dynamic imports keeps it out of the first load. A build that cannot split (for example Vite's default "iife" worker
// format) inlines it; docs/DISPLAY_VIEW.md, "Bundle size".
describe("display-view bundles", () => {
  it("load the GPU display view and the WebGPU kernels only on demand", async () => {
    const { modules, lazyModules } = await bundle(["simulateCapture", "simulateDisplayView", "prepareDisplayView"]);
    expect(modules.has("facade/simulate-display-view.ts")).toBe(true);
    expect([...modules.keys()].filter((id) => id.startsWith("gpu/") || id === "facade/display-view-gpu-session.ts")).toEqual([]);
    expect(lazyModules.has("facade/display-view-gpu-session.ts")).toBe(true);
    expect(lazyModules.has("gpu/display-view-quality-gpu.ts")).toBe(true);
  }, testTimeout(60_000));

  // 2.22.0: measured on the eager chunks (see Bundle): 38,370 B minified and 14,126 B gzip (2.21.0: 46,270 B and 18,327 B); the
  // coupled rendering steps (#593, #601) and the view's diffraction kernels load with the Quality kit (#594).
  // Issue #383: the size simulateDisplayView adds to a capture bundle, measured October 31, 2026 on 2.11.1's display view
  // (rolldown 1.2.9, Node.js zlib level 9) at 42,239 B minified and 16,888 B gzip. The budgets allow about 2 % for compressor
  // and bundler versions; a change that adds to the display view raises them here and records its delta in the changelog.
  // Raised for #457's AHD choice (#527): measured October 31, 2026 at 45,546 B minified and 18,186 B gzip (+3,307 B and
  // +1,294 B, all in facade/display-view.ts); the budgets are about 2 % above that.
  // 2.32.0 (#903): the view's radiance kernel call site (loading the kit for a radiance scene's sites and reporting a render that
  // takes another path) measured 18,591 B gzip (18,592 B with the version 2.32.0). #903's defocus runs kernel (the kit loaded for a
  // regrouped or large disc, and its report): 18,640 B; #902's GPU finishing reported as the view's kernels: 18,650 B. Limit at the
  // measured value, accepted by the maintainer on December 18, 2026.
  it("keep the display view's added size within its budget", async () => {
    const base = await bundle(["simulateCapture", "simulateIdealReference"]);
    const view = await bundle(["simulateCapture", "simulateIdealReference", "simulateDisplayView"]);
    expect(view.minified - base.minified).toBeLessThanOrEqual(46_500);
    expect(view.gzip - base.gzip).toBeLessThanOrEqual(18_650);
  }, testTimeout(120_000));
});

// The app's capture worker (Photivra/apps, src/capture/capture.worker.ts and gpuWorker.ts) imports exactly these root exports.
// Its total JavaScript budget counts every chunk, lazy ones included, so this measures them all. Measured November 7, 2026 on
// 2.17.0: 347,775 B gzip in total (2.16.0: 323,428 B; 2.15.0: 311,439 B), the growth being the new options' own code, which
// `simulateCapture` and `prepareDisplayView` reach at run time (tree-shaking leaves out the unused root exports). The limit is that
// measurement plus a few hundred bytes, so a change that grows the app's worker shows here instead of in the app's build. Each
// raise is recorded here with its measurement. Raised 348,000 → 352,000 B on 2026-11-09 for engine 2.18.0 (#568 fast catalogue chunk);
// 2.18.0 measured 351,859 B (#568's lazily loaded fast catalogue code +2,907 B, #569's display-view catalogue PSF +550 B, #576's
// ideal lens and its f-number range, #569's fixes).
// 2.19.0 measured 351,775 B: the five parts merged measured 353,811 B (#570's lens corrections +1,735 B), and sharing the
// parsers' duplicated private field checks (docs/RELEASE_2_19_0.md, "Sizes") saved 2,036 B. The limit is unchanged.
// 2.21.0 part #581 measured +175 B on 2.19.0: the image-plane scene's module, lattice data and GPU code load only through
// prepareImagePlaneScenes(), which this shape does not import.
// 2.20.0 measured 355,994 B: the eight parts merged measured 355,892 B (#555/#535 sensor characteristics and noise figure +2,157 B,
// #587 DNG opcodes +1,197 B, #567 catalogue bokeh +595 B, #565 +197 B) and the speed-versus-accuracy scheme +517 B; sharing
// duplicated helpers and record-literal field lists saved 415 B (docs/RELEASE_2_20_0.md, "Sizes"). Raised 352,000 → 356,000 B
// (the measured total rounded up to the next 100 B), 2026-11-09, for engine 2.20.0 only, for the 2.20.0 features.
//
// #594 (2026-11-10): the shape has two rows. "Fast worker" is every chunk except the on-demand Quality chunks (the
// GPU Speed session, catalogue and lens-signal chunks included); "on demand" is the Quality chunks, found by module membership
// (QUALITY_ON_DEMAND_MODULES), so a chunk's file name does not matter. Each limit is its row's measurement rounded up to the next
// 100 B. Measured November 11, 2026 on 2.21.0 with the GPU Quality host split out (group E1 of 2.22.0; rolldown 1.2.9, Node.js
// zlib level 9): fast worker 344,237 B, on demand 20,025 B (the GPU Quality chunk), all chunks 364,262 B; with the load-failure
// fallback (2026-11-10) 344,287 B and 20,026 B (364,313 B). Since 2026-11-10 these two rows replace the
// single all-chunk limit, and the all-chunk growth is within them. Before the split
// (2.21.0, limit 363,700 B on all chunks): 363,695 B, all of it fast. The split moves 19,458 B out of the fast worker; the
// all-chunk total grows 567 B (a second chunk compresses without the first's dictionary, and the chunks name their shared
// bindings). The CPU Quality kit (#594, after groups A–D) adds its modules to QUALITY_ON_DEMAND_MODULES and re-measures both rows.
// bindings).
// 2.22.0 (#594, CPU split): the CPU full-quality code is one on-demand chunk (src/facade/quality-kit.ts: diffraction, the capture's
// AHD demosaic, lens.defocus beyond the geometric disc, the image-space provider, #593/#601's coupled rendering steps and #602's
// neighbor highlight reconstruction) and the opt-in features another (src/facade/opt-in-kit.ts: sensor.profile, illumination,
// motion.subject); #593's GPU coupled steps were already their own on-demand chunk. Measured November 11, 2026 on the integrated
// 2.22.0 tree (rolldown 1.2.9, Node.js zlib level 9): with the parts merged and before this split, fast worker 358,680 B (the
// coupled-step chunks counted as fast) and on demand 19,379 B; after it, fast worker 337,413 B and on demand 46,977 B (GPU Quality
// 19,401 B, CPU Quality kit 18,249 B, GPU coupled steps 5,159 B, opt-in kit 4,168 B), 384,390 B in all. The fast worker's
// first load is now the entry chunk (252,371 B) and ten small chunks it imports statically, which it shares with the kits. Each limit is its row's
// measurement rounded up to the next 100 B (2026-11-10).
// 2.23.0 (#605, 2026-11-11): every row is measured on the shader literals minified as they ship (MINIFY, above).
// On 2.22.0's tree (origin/release-2.22.0 at 49625146) that reads fast worker 333,241 B and on demand 43,456 B (GPU Quality
// 16,462 B, CPU Quality kit 18,249 B, GPU coupled steps 4,577 B, opt-in kit 4,168 B), against 337,413 B and 46,977 B on the source
// text. With #605's GPU neighbor reconstruction: fast worker 333,322 B (+81), on demand 45,110 B (+1,654: GPU Quality 16,514 B,
// CPU Quality kit 18,563 B, GPU coupled steps with the neighbor code 5,865 B, opt-in kit 4,168 B). Both are within their limits,
// which are unchanged (the rule: an on-demand row over its limit takes its measurement rounded up to the next 100 B).
const WORKER_SHAPE = ["NATIVE_RAW_LIMITS", "prepareDisplayView", "serializeSimulatedCaptureDngFromParts", "simulateCapture", "simulateIdealReference"];
/** The modules whose chunks load only at the first request that needs them (#594): the GPU Quality host, the GPU coupled steps and the two CPU kits. */
const QUALITY_ON_DEMAND_MODULES = ["gpu/display-view-quality-gpu.ts", "gpu/wgsl-display-view-quality-kernel.ts", "gpu/wgsl-display-view-coupled.ts",
  "facade/quality-kit.ts", "facade/opt-in-kit.ts"];
/** The modules each CPU kit holds (#594): none may reach the fast worker's chunks. */
const CPU_QUALITY_KIT_MODULES = ["facade/quality-kit.ts", "optics/diffraction-psf-profile.ts", "optics/site-diffraction-kernel.ts", "optics/lens-psf-kernels.ts", "processing/demosaic.ts",
  "facade/defocus-bokeh-zones.ts", "facade/large-defocus-lattice.ts", "facade/defocus-image-space-provider.ts", "facade/display-view-rendering.ts", "color/neighbor-highlight-reconstruction.ts",
  "facade/display-view-offset-expansion.ts"];
// #628: the display view's lens corrections and sharpening (display-view-detail.ts) are opt-in features too; #641: motion.handheld (hand-shake.ts);
// #646: the sensor-profile record and parser (sensor-profile-record.ts); #968: the lens record's ranges, now their own module beside the check.
const OPT_IN_KIT_MODULES = ["facade/opt-in-kit.ts", "facade/catalogue-lens-optics.ts", "equipment/sensor-profile-body.ts", "equipment/sensor-profile-record.ts", "facade/lens-filter.ts", "facade/mixed-illumination.ts", "motion/subject-motion.ts",
  "facade/display-view-detail.ts", "motion/hand-shake.ts", "equipment/generic-lens-record-check.ts",
  "equipment/generic-lens-record-ranges.ts"];
/**
 * 2.26.0 (2026-11-16, "Move export code out"): the JPEG and PNG writers and their text metadata are the export kit
 * (src/facade/export-kit.ts), one chunk that loads only for output.format "jpeg" or "png". It is its own measured row ("export"),
 * not part of the on-demand Quality row, with its own limit: its measurement rounded up to the next 100 B.
 */
const EXPORT_KIT_MODULES = ["facade/export-kit.ts", "output/print-jpeg.ts", "capture/export-jpeg.ts", "output/png-encoder.ts", "output/text-metadata-writers.ts"];
const isExport = (chunk: Bundle["chunks"][number]): boolean => chunk.modules.has("facade/export-kit.ts");
const isOnDemand = (chunk: Bundle["chunks"][number]): boolean => QUALITY_ON_DEMAND_MODULES.some((id) => chunk.modules.has(id));
/**
 * #661 (2026-11-21): the catalogue-lens passes are one chunk that loads only for a catalogue-lens view on the GPU. It is
 * its own measured row ("lens"), not part of the fast or on-demand rows, with its own limit: its measurement rounded up to the next 100 B.
 */
const isLens = (chunk: Bundle["chunks"][number]): boolean => chunk.modules.has("gpu/display-view-lens-gpu.ts");
/**
 * #855 ("New on-demand chunk", 2026-12-12): the exact requests' kink lines and edge check are one chunk that loads only
 * for an exact catalogue request. It is its own measured row ("exact grid"), not part of the fast row, with its measured size as its limit.
 */
const isExactGrid = (chunk: Bundle["chunks"][number]): boolean => chunk.modules.has("facade/catalogue-lens-grid-exact.ts");
/** #897: the kernel kit (its loader and embedded WebAssembly module), one chunk loaded only on a path with a kernel: its own "kernels" row. */
const isKernels = (chunk: Bundle["chunks"][number]): boolean => chunk.modules.has("kernels/kernel-kit.ts");
describe("the app's capture-worker shape", () => {
  it("keeps the fast worker, the on-demand Quality chunks and the export kit within their measured sizes", async () => {
    const worker = await bundle(WORKER_SHAPE);
    const onDemand = worker.chunks.filter(isOnDemand), exportKit = worker.chunks.filter(isExport), lensKit = worker.chunks.filter(isLens);
    const exactGrid = worker.chunks.filter(isExactGrid), kernels = worker.chunks.filter(isKernels);
    const fast = worker.chunks.filter((c) => !isOnDemand(c) && !isExport(c) && !isLens(c) && !isExactGrid(c) && !isKernels(c));
    const sum = (chunks: Bundle["chunks"]): number => chunks.reduce((total, c) => total + c.gzip, 0);
    // 2026-11-16 ("Raise limits slightly"), for 2.25.0's named-lens work (#628-#633): measured
    // 338,815 B fast and 47,358 B on demand, limits set to those rounded up to the next 100 B.
    // 2.28.0 (#691, 2026-11-21): the rows are measured with the measured bundler version (rolldown 1.2.14,
    // `rolldown` in package.json). Re-measured after #690 (rolldown 1.2.9 there:
    // 336,612 B fast, 51,999 B on demand, 10,399 B export): 336,616 B fast, 51,987 B on demand, 10,399 B export, 25 chunks as
    // with 1.2.9. Each limit is its measurement rounded up to the next 100 B; limits only go down.
    // 2.28.0 step 4 merged (2026-11-21 on #658 and #691): the groups' fast-row additions measured 337,719 B on the
    // integration tree, limit set to that rounded up to the next 100 B. 2.28.0 steps 5 and 7 merged (2026-11-21, #691):
    // 337,888 B on the integration tree, limit rounded up to the next 100 B. 2.28.0 steps 6 and 8 merged (2026-11-21,
    // #691 and #658, never above 2.27.0's 338,900 B): 338,458 B on the integration tree, limit rounded up to the next 100 B.
    // 2.28.0 release review fixes (#735's surround, #728's canonical key, the GPU offset-mapping report;
    // 2026-11-21, final limit at most 338,900 B): 338,565 B, limit rounded up to the next 100 B. 2.28.0 input bounds merged
    // (2026-11-21, at most 338,900 B): 338,840 B on the release tree, limit rounded up to the next 100 B.
    // 2.30.0 (the release's last merge; #658's savings, #809, #810, #820, #800, #821 and the fixes): 338,893 B on the release tree
    // (2.29.0: 338,820 B), limit lowered to the measured row.
    // 2.31.0 (#844, after the size pass and #908's refusal order): 338,641 B on the integration tree, limit lowered to the measured row.
    // 2.32.0 (#942, the white balance measured through the capture's own channel response, after three rewrites: 338,644 B; #957,
    // the exact finite scan's Set: 338,647 B; #948, the backends setting's parser, the WebAssembly decision and diagnostics.kernels
    // after shortening its messages and sharing allowKeys: 339,026 B, +379 B; #950, the prepared camera rotation: 339,123 B, +97 B;
    // #900, the batch resolver's kept brackets: 339,140 B, +17 B; #899, the pre-integrated fill's kept lattice rows: 339,233 B, +93 B;
    // #947, the direct path's per-channel material signals: 339,260 B, +27 B; #907, a grid kernel per spot on exact requests: 339,405 B,
    // +145 B; #897, the kernel kit's loading (loadKernels and its dynamic import) and the catalogue grid's call site: 339,750 B, +345 B;
    // #898, the diffraction per-tap sum's call site in captures and views: 339,837 B, +87 B; #903, the radiance kernel's call
    // site, after moving its loops into the kit: 340,046 B, +209 B; the version 2.32.0: 340,047 B, +1 B; #903's defocus runs kernel, its call sites in the disc's convolution and the
    // kit loaded for a regrouped or large disc, after #958's fixed memory: 340,167 B, +120 B; #902, the GPU hosts' finishing by rows in
    // the kit and the session's kit loading: 340,355 B, +188 B):
    // limit at the measured row while the release builds.
    // The maintainer decides the release's limit at integration with D8's measurement (docs/plans/2.32.0.md).
    // 2.32.1 (#968): the version 2.32.1 compresses 2 B larger than 2.32.0 (with 2.32.0 the row is 340,355 B; #968's split adds
    // nothing to this row): 340,357 B, the limit raised to it by the maintainer on 2026-12-19.
    expect(sum(fast)).toBeLessThanOrEqual(340_357);
    // 2.26.0 (2026-11-16, "Raise to 49,400 B"): the on-demand row measured 49,382 B on release-2.26.0 after the
    // export kit moved out (flash #639 and hand-shake #641 in the opt-in kit, the record module from #646), limit rounded up to the
    // next 100 B. The fast limit stays 338,900 B.
    // 2.27.0: #649's shared detail passes and #656's 3-or-6 point chain rule (both in the on-demand kits) measured
    // 51,999 B on the integration branch, limit rounded up to the next 100 B; the savings are issue #658 (2.28.0).
    // #691 (rolldown 1.2.14): 51,987 B, which rounds up to the same 52,000 B.
    // #658 (2.28.0), after #675 and #692 (51,990 B): named re-exports in the Quality kit 51,828 B, the destructured GPU Quality
    // import 51,704 B, one loader for the coupled chunk 51,569 B, the Speed kernel's helper functions shared with the Quality
    // kernels 51,092 B, the two CPU kits and the two GPU chunks read by position 50,684 B, shorter result and refusal texts in the
    // kits and the GPU Quality host (2026-11-21) 50,178 B. The limit is that measurement rounded up to the next
    // 100 B; the target stays 49,400 B (2026-11-21), and the rest of #658 is open.
    // 2.28.0 step 4 merged (2026-11-21): 50,391 B on the integration tree (#662's and #685's Quality kit additions),
    // limit rounded up to the next 100 B. 2.28.0 steps 5 and 7 merged (2026-11-21, #691): 51,744 B on the integration
    // tree (step 5's output changes and #715's band-size hook), limit rounded up to the next 100 B. 2.28.0 steps 6 and 8 merged
    // (2026-11-21, never above 2.27.0's 52,000 B): 51,893 B on the integration tree, which rounds up to the same 51,900 B.
    // 2.28.0 input bounds merged (2026-11-21, at most 52,000 B): 51,977 B on the release tree, limit rounded up to
    // the next 100 B (2.27.0's limit).
    // 2.30.0 (the release's last merge; #658's savings, #808's fast corrected view and #790, and the lens record ranges frozen all the
    // way down, #683): 51,980 B on the release tree (2.29.0:
    // 51,743 B), limit lowered to the measured row. The #658 target stays 49,400 B.
    // 2.32.0 (#938, #939, #940; the owner accepted the raise on 2026-12-14): the sensor profile check reads a frozen copy and holds the switch ISO's
    // charge, in the opt-in kit with the parser: 52,033 B on the branch (2.31.0: 51,970 B). The read-once copy itself is shared with the
    // lens record check in the entry chunk (the fast row stays within its limit). Limit set to the measured row; the #658 target stays 49,400 B.
    // 2.32.0 (#957, the exact finite scan's Set): 52,036 B; #948 (the GPU session reads the backends module's WebGPU field): 52,061 B;
    // #950 (the prepared camera rotation, which the Quality chunks share): 52,135 B; #900 (the kept blend buffers and
    // brackets): 52,235 B; #903's defocus runs kernel (the lattice option it passes on): 52,236 B;
    // #902, the GPU Quality host's finishing by runs of unflagged pixels: 52,344 B.
    // Limit at the measured row until the release's size decision at integration.
    expect(sum(onDemand)).toBeLessThanOrEqual(52_344);
    // 2.26.0 (2026-11-16, "Move export code out"): the export kit's row, measured at 10,403 B on release-2.26.0 (the JPEG
    // and PNG encoders, the export JPEG coder and the text-metadata writers), limit rounded up to the next 100 B. With it the fast row
    // measured 331,482 B (340,300 B before the move: the split costs 1,585 B in all, the kit compressing without the entry's dictionary
    // and the shared bindings it imports), and the on-demand row 49,382 B, over its limit; that overage was open.
    expect(exportKit).toHaveLength(1);
    // #691 (rolldown 1.2.14): 10,399 B, limit 10,500 → 10,400 B. 2.28.0 step 4 merged: 10,399 B, unchanged.
    expect(sum(exportKit)).toBeLessThanOrEqual(10_400);
    // #661: the lens row, measured at 10,200 B; limit its measurement rounded up to the next 100 B.
    expect(lensKit).toHaveLength(1);
    expect(sum(lensKit)).toBeLessThanOrEqual(10_200);
    // #855: the exact-grid row, measured at 1,765 B; loaded by the catalogue-lens chunk only. 2.32.0 (#907, the spots' signals of an
    // exact request with the filter, kept here so the fast row does not carry them): 1,998 B, limit at the measured row until the size
    // decision at integration.
    expect(exactGrid).toHaveLength(1);
    expect(sum(exactGrid)).toBeLessThanOrEqual(1_998);
    // #897 (2.32.0): the kernels row (the kit's loader and its module as base64), measured at 1,460 B, limit at the measured row;
    // loaded only by the backend decision's dynamic import, never statically. #898, the pre-integrated site kernel (the module built
    // for size, opt-level "s", which measured as fast as opt-level 3): 2,666 B. #903, the radiance site kernel: 3,320 B. #903's
    // disc-by-runs kernel and #958's fixed memory (the kit's own runs region): 4,241 B. #902,
    // the GPU view's host finishing (the portable logarithm, exponential, power and cosine, the seeded stream): 9,022 B.
    expect(kernels).toHaveLength(1);
    expect(sum(kernels)).toBeLessThanOrEqual(9_022);
    expect(worker.chunks.filter((c) => c.imports.includes(kernels[0]!.fileName))).toEqual([]);
    expect(worker.chunks.filter((c) => c.imports.includes(exactGrid[0]!.fileName))).toEqual([]);
    expect(sum(fast) + sum(onDemand) + sum(exportKit) + sum(lensKit) + sum(exactGrid) + sum(kernels)).toBe(worker.totalGzip);
    // 2.31.0 (size pass): the RAW readout and its fixed-pattern noise are in the entry chunk, not in a chunk of their own that only the
    // entry imports (1,390 to 1,514 B more on five trees measured). src/index.ts keeps them there by exporting
    // ./sensor/capture-color-sampling-binding.js and ./facade/sensor-figures.js first; if this fails after the exports were reordered,
    // restore that order.
    const entryChunk = worker.chunks.find((c) => c.isEntry)!;
    for (const id of ["sensor/raw-readout.ts", "sensor/fixed-pattern-noise.ts"]) expect(entryChunk.modules.has(id), id).toBe(true);
    // #581: the image-plane scene's module, lattice data and GPU module are reachable only through prepareImagePlaneScenes().
    expect([...worker.lazyModules, ...worker.modules.keys()].filter((id) => /image-plane(?!-support)/u.test(id))).toEqual([]);
    // #652: the layered chart scene code (the scene module, its provider, setup and sum) is reachable only through
    // prepareLayeredChartScenes(), never in the capture worker's bundle, static or lazy; only the small enable hook may be there.
    const reached = [...worker.lazyModules, ...worker.modules.keys()];
    expect(reached.filter((id) => /layered-(?!scene-enable)/u.test(id))).toEqual([]);
    for (const id of ["facade/layered-chart-scene.ts", "facade/layered-scene-provider.ts", "facade/layered-scene-setup.ts", "facade/layered-scene-signal.ts"]) expect(reached).not.toContain(id);
    // #658: no chunk carries the bundler's namespace-object helper (a kit's `export * as` brought it in).
    expect(worker.chunks.filter((c) => [...c.modules].some((id) => id.endsWith("rolldown/runtime.js"))).map((c) => c.fileName)).toEqual([]);
    // #165: the C2PA export writers load only when an application imports them, never in the capture worker.
    expect([...worker.lazyModules, ...worker.modules.keys()]).not.toContain("capture/c2pa-embed.ts");
    // #690: the GPU session uses only the irradiance convolution shader of src/gpu/wgsl-kernels.ts; the SDR and luminance shader
    // preludes (fn render_sample, fn encode_srgb, the tone curves) are wrapped as pure so the bundler can drop them. 2.30.0 (#658):
    // looked for under the names they ship with (wgslRenames).
    const shipped = (name: string): string => (MINIFY ? wgslRenames().get(name) : undefined) ?? name;
    for (const c of worker.chunks) for (const name of ["render_sample", "encode_srgb", "render_toned"]) {
      expect(new RegExp(`\\bfn ${shipped(name)}\\b`, "u").test(c.code), `${c.fileName}: fn ${name}`).toBe(false);
    }
  }, testTimeout(120_000));

  // #594: the GPU Quality host is one chunk that only a dynamic import reaches, from the GPU session chunk; no other chunk imports
  // it statically, and it holds no module the fast paths need.
  it("loads the GPU Quality host only on demand, as one chunk", async () => {
    const worker = await bundle(WORKER_SHAPE);
    const quality = worker.chunks.filter((c) => c.modules.has("gpu/display-view-quality-gpu.ts"));
    expect(quality).toHaveLength(1);
    const chunk = quality[0]!;
    expect(chunk.isEntry).toBe(false);
    expect([...chunk.modules].sort()).toEqual(["gpu/display-view-quality-gpu.ts", "gpu/wgsl-display-view-quality-kernel.ts", "gpu/wgsl-exact-sum.ts"]);
    // #661 (layout B): the catalogue-lens passes are their own chunk, which only the Quality host's dynamic import reaches. It imports
    // no chunk statically (the Quality host hands it what it takes), so it shares no module with the session or Quality chunk, and the
    // session chunk stays one chunk: exactly four chunks hold gpu/ modules (session, Quality, coupled steps, lens).
    const lens = worker.chunks.filter(isLens);
    expect(lens.map((c) => [...c.modules].sort())).toEqual([["gpu/display-view-lens-gpu.ts", "gpu/wgsl-display-view-lens-kernel.ts"]]);
    expect(lens[0]!.imports).toEqual([]);
    expect(worker.chunks.filter((c) => c.imports.includes(lens[0]!.fileName))).toEqual([]);
    expect(worker.chunks.filter((c) => c.dynamicImports.includes(lens[0]!.fileName)).map((c) => c.fileName)).toEqual([chunk.fileName]);
    expect(worker.chunks.filter((c) => [...c.modules].some((id) => id.startsWith("gpu/")))).toHaveLength(4);
    expect(worker.chunks.filter((c) => c.imports.includes(chunk.fileName))).toEqual([]);
    const loaders = worker.chunks.filter((c) => c.dynamicImports.includes(chunk.fileName));
    expect(loaders.map((c) => c.modules.has("gpu/display-view-gpu-renderer.ts"))).toEqual([true]);
  }, testTimeout(120_000));

  // #594 (2026-11-10): one Quality kit and one opt-in kit, each one chunk that only the entry's dynamic import reaches; the
  // fast worker never imports their modules statically.
  it("loads the CPU Quality kit, the opt-in kit and (2.26.0) the export kit only on demand, each as one chunk", async () => {
    const worker = await bundle(WORKER_SHAPE);
    for (const modules of [CPU_QUALITY_KIT_MODULES, OPT_IN_KIT_MODULES, EXPORT_KIT_MODULES]) {
      const holders = worker.chunks.filter((c) => modules.some((id) => c.modules.has(id)));
      expect(holders).toHaveLength(1);
      const chunk = holders[0]!;
      expect(chunk.isEntry).toBe(false);
      expect([...chunk.modules].sort()).toEqual([...modules].sort());
      expect(worker.chunks.filter((c) => c.imports.includes(chunk.fileName))).toEqual([]);
      expect(worker.chunks.filter((c) => c.dynamicImports.includes(chunk.fileName)).map((c) => c.isEntry)).toEqual([true]);
      for (const id of modules) expect(worker.modules.has(id), id).toBe(false);
    }
  }, testTimeout(120_000));

  // #594: importing the optional preload keeps the Quality chunks on demand (it reaches them only through dynamic imports).
  it("keeps the Quality chunks on demand when prepareQualityPaths is imported", async () => {
    const worker = await bundle([...WORKER_SHAPE, "prepareQualityPaths"]);
    const eager = [...worker.modules.keys()];
    expect(eager.filter((id) => QUALITY_ON_DEMAND_MODULES.includes(id) || CPU_QUALITY_KIT_MODULES.includes(id) || OPT_IN_KIT_MODULES.includes(id) || id.startsWith("gpu/display-view"))).toEqual([]);
    expect(worker.chunks.filter(isOnDemand)).toHaveLength(4);
  }, testTimeout(120_000));

  // #554 (2026-11-09): sensor.profile takes the record, so the worker never bundles the profile catalogue, only its parser.
  it("leaves out the sensor profile catalogue", async () => {
    const worker = await bundle(WORKER_SHAPE);
    expect(worker.modules.has("equipment/sensor-profiles.ts") || worker.lazyModules.has("equipment/sensor-profiles.ts")).toBe(false);
    // 2.22.0 (#594): the parser and body builder load with the opt-in kit (2.21.0 imported them statically).
    expect(worker.modules.has("equipment/sensor-profile-body.ts")).toBe(false);
    expect(worker.lazyModules.has("equipment/sensor-profile-body.ts")).toBe(true);
  }, testTimeout(120_000));

  // #660 (2.28.0): estimateDisplayViewRender is a root function, so the worker (which does not import it) carries none of its module,
  // static or lazy; a consumer that imports it has it in its first load.
  it("leaves out the render estimate unless it is imported", async () => {
    const worker = await bundle(WORKER_SHAPE), withEstimate = await bundle([...WORKER_SHAPE, "estimateDisplayViewRender"]);
    expect([...worker.lazyModules, ...worker.modules.keys()]).not.toContain("facade/display-view-estimate.ts");
    expect(withEstimate.modules.has("facade/display-view-estimate.ts")).toBe(true);
  }, testTimeout(120_000));

  /**
   * #739 (2026-11-21): `simulateFalseColor`'s body is its own on-demand chunk ("false color", a row of its own, limit its
   * measurement rounded up to the next 100 B) and the capture worker does not import it, so the worker's rows add 0 B. Measured with
   * rolldown 1.2.14: the body 5,023 B gzip; the stub adds 348 B to the first load of a bundle that imports the function.
   * #743 (2.29.0, item 3 of the 2.29.0 plan): `measure.noise`'s code is a second on-demand chunk ("false-color noise", a row
   * of its own, limit its measurement rounded up to the next 100 B), loaded only with `measure.noise`; the body is unchanged. Measured
   * with rolldown 1.2.14 on the 2.29.0 integration tree: the noise chunk 3,572 B gzip; with the stub's dispatch and its measure.noise check the entry delta is 355 B.
   */
  it("keeps simulateFalseColor out of the worker and its body and noise measure in on-demand chunks", async () => {
    const worker = await bundle(WORKER_SHAPE), withFalseColor = await bundle([...WORKER_SHAPE, "simulateFalseColor"]);
    const lazy = ["facade/false-color.ts", "facade/false-color-noise.ts"];
    for (const id of [...lazy, "facade/false-color-entry.ts"]) expect([...worker.lazyModules, ...worker.modules.keys()]).not.toContain(id);
    const [body, noise] = lazy.map((id) => {
      const chunks = withFalseColor.chunks.filter((c) => c.modules.has(id));
      expect(chunks).toHaveLength(1);
      expect([...chunks[0]!.modules]).toEqual([id]);
      expect(withFalseColor.modules.has(id)).toBe(false);
      expect(withFalseColor.lazyModules.has(id)).toBe(true);
      expect(withFalseColor.chunks.filter((c) => c.imports.includes(chunks[0]!.fileName))).toEqual([]);
      expect(chunks[0]!.imports).toEqual([]);
      return chunks[0]!;
    }) as [Bundle["chunks"][number], Bundle["chunks"][number]];
    expect(body.gzip).toBeLessThanOrEqual(5_100);
    expect(noise.gzip).toBeLessThanOrEqual(3_600);
    // The worker's rows: the chunks other than the body and the noise measure are the worker's plus the stub (in the first load).
    expect(withFalseColor.totalGzip - body.gzip - noise.gzip - worker.totalGzip).toBeLessThanOrEqual(400);
  }, testTimeout(120_000));

  /**
   * 2.29.0 (item 3 of the 2.29.0 plan): the layered chart scene code is one on-demand chunk ("layered", a row of its own) and the
   * layered GPU passes (#750) a second ("layered GPU"), each limit its measurement rounded up to the next 100 B. Both are reachable only
   * through prepareLayeredChartScenes() (the capture worker's shape carries neither, above). Measured with rolldown 1.2.14 on the 2.29.0
   * integration tree: the layered chunk 22,962 B gzip, the layered GPU chunk 8,331 B. In this shape the GPU chunk imports the session's
   * and the Quality host's modules statically, so the session chunk splits in two (about +1,020 B over all chunks, as with
   * prepareImagePlaneScenes).
   * 2.30.0 (item 2 of the 2.30.0 plan): the staircase preset and the card prints are their own on-demand chunk
   * ("layered preset", limit its measured size), loaded with prepareLayeredChartScenes(), and the layered limit is lowered. Measured on the
   * 2.30.0 integration tree: the layered chunk 22,795 B (167 B left it; the bundler's runtime helper is now in it), limit rounded up to
   * the next 100 B; the preset chunk 2,698 B. Raised to its measured 2,737 B after the #820 messages (the four refusals and the label
   * text use formatDistance, the refusals carry details; 2026-12-06).
   * 2.31.0 (#844): the layered chunk 22,518 B on the integration tree after the size pass, limit lowered to the measured row.
   */
  it("keeps the layered scene code and its GPU passes in their own on-demand chunks", async () => {
    const layered = await bundle([...WORKER_SHAPE, "prepareLayeredChartScenes"]);
    const scene = layered.chunks.filter((c) => [...c.modules].some((id) => /facade\/layered-(?!scene-enable|chart-preset)/u.test(id)));
    expect(scene).toHaveLength(1);
    expect(scene[0]!.isEntry).toBe(false);
    for (const id of scene[0]!.modules) expect(layered.modules.has(id), id).toBe(false);
    expect(scene[0]!.gzip).toBeLessThanOrEqual(22_518);
    const preset = layered.chunks.filter((c) => c.modules.has("facade/layered-chart-preset.ts"));
    expect(preset.map((c) => [...c.modules].filter((id) => !id.endsWith("rolldown/runtime.js")))).toEqual([["facade/layered-chart-preset.ts"]]);
    expect(preset[0]!.isEntry).toBe(false);
    for (const id of preset[0]!.modules) expect(layered.modules.has(id), id).toBe(false);
    expect(layered.chunks.filter((c) => c.dynamicImports.includes(preset[0]!.fileName)).every((c) => c.isEntry)).toBe(true);
    expect(preset[0]!.gzip).toBeLessThanOrEqual(2_737);
    const gpu = layered.chunks.filter((c) => c.modules.has("gpu/display-view-layered-gpu.ts"));
    expect(gpu.map((c) => [...c.modules].sort())).toEqual([["gpu/display-view-layered-gpu.ts", "gpu/wgsl-display-view-layered-kernel.ts"]]);
    expect(layered.chunks.filter((c) => c.imports.includes(gpu[0]!.fileName))).toEqual([]);
    expect(layered.chunks.filter((c) => c.dynamicImports.includes(gpu[0]!.fileName)).map((c) => c.fileName)).toEqual([scene[0]!.fileName]);
    expect(gpu[0]!.gzip).toBeLessThanOrEqual(8_400);
  }, testTimeout(120_000));
});

// #854: a bundle that resolves catalogue lenses by id only ("resolve a catalogue lens by id", a row of its own) carries no lens record
// check. Measured with rolldown 1.2.14 through the root export on the 2.31.0 size-pass tree: 5,713 B gzip in one chunk; limit its
// measured size.
describe("resolve a catalogue lens by id", () => {
  it("leaves out the lens record check and stays within its measured size", async () => {
    const byId = await bundle(["resolveGenericLensById"]);
    expect([...byId.modules.keys(), ...byId.lazyModules].filter((id) => id.endsWith("generic-lens-record-check.ts"))).toEqual([]);
    expect(byId.modules.has("equipment/generic-lens-by-id.ts")).toBe(true);
    expect(byId.totalGzip).toBeLessThanOrEqual(5_713);
  }, testTimeout(120_000));
});

// #844: a bundle that calls the layered preset's exports ("the layered preset's exports", a row of its own) carries the staircase
// preset's functions with the card prints and the scene.layers assumption text of their module, which prepareLayeredChartScenes()
// loads as its own chunk. Measured with rolldown 1.2.14 through the root exports: 2,253 B gzip on 2.30.0 and 2,835 B on the 2.31.0
// integration tree; limit its measured size.
describe("the layered preset's exports", () => {
  it("stays within its measured size", async () => {
    const preset = await bundle(["resolveLayeredChartPreset", "calculateLayeredChartPresetFocusLimit"]);
    expect(preset.totalGzip).toBeLessThanOrEqual(2_835);
  }, testTimeout(120_000));
});
