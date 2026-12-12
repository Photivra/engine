// SPDX-License-Identifier: Apache-2.0

/**
 * Repository-only cost of layered chart scenes through the public API (#652, docs/LAYERED_SCENES.md). Informational only:
 * host-dependent, no CI threshold.
 *
 * The tabletop preset on a 6000 × 4000 sensor of 6 µm sites, an ideal 50 mm lens focused at 1 m, a 2 × 2 box pixel aperture, and a
 * 192 × 128 region on the right edge of the card at the focus distance: the display view (a 1:1 region of a whole-frame view,
 * `prepareDisplayView(…, { gpu: "off" })` then `render`) and the capture region (`simulateCapture` with `output.region`), fast and
 * full, at f/2 and f/8. The figure is the CPU time of the process (user + system) per render.
 *
 * Large blur (2.29.0, #749 and #750), with the argument `large`: the display view only, fast and full, of the same 192 × 128 region
 * on the right edges of the card at the focus distance (card 2) and of the nearest card (card 0), for three requests of the same
 * sensor and pixel aperture: the 50 mm lens at f/1.4 focused at 0.6 m (kernel radii 11, 4, 0, 4, 11 and 32 sites, nearest
 * first), at f/2 focused at 0.36 m (22, 9, 0, 9, 22 and 62 sites) and at f/2 focused at 0.3 m (32, 13, 0, 13, 32 and 89 sites;
 * above the 64-site bound of 2.28.0, which refuses it).
 *
 *   npm run build && node scripts/benchmark-layered-scenes.mjs [repeats] [large]
 *
 * Environment: DIST (another build's `dist` directory to time instead of this checkout's).
 *
 * The sweep (2.30.0, #822): the whole display view of `resolveLayeredChartPreset` scenes across scales, depth spacings, apertures,
 * view sizes and backends. It is the record wide-aperture work (#807) is measured against, and the source of the table of render
 * cost and kernel radius against aperture and spacing in docs/LAYERED_SCENES.md.
 *
 *   node scripts/benchmark-layered-scenes.mjs sweep [options]                 # the matrix on this build (or DIST)
 *   node scripts/benchmark-layered-scenes.mjs pair <distA> <distB> [options]  # every case on two builds, each pair started together
 *   node scripts/benchmark-layered-scenes.mjs radii [options]                 # kernel radii of every scene and aperture, no renders
 *   node scripts/benchmark-layered-scenes.mjs --quick                         # one small case (CI): exits 1 unless it finishes
 *
 * Matrix. Scenes: `macro` focused at 0.2 m, `tabletop` at 1 m, `large` at 5 m (the distances docs/LAYERED_SCENES.md names for
 * the scales), and `issue-807`, the `large` preset focused at 0.6333 m (the frame of #807, whose f/2 view did not finish). Each at
 * three spacings: the default (`spacing` omitted, the scene of 2.29.0 bit for bit), and `spacing.firstStepM` at 2 and 4 times the
 * scale's first step (the ratio stays 1.5). Apertures: f/1.4, f/2, f/2.8, f/4 and f/8 with a round opening, f/2 and f/8 with seven
 * straight blades (`lens.defocus.blades: { count: 7 }`, a shaped kernel). Views 384 × 256 and 768 × 512 of the whole frame, default
 * `samplesPerAxis`. Backends: `cpu` (`prepareDisplayView(…, { gpu: "off" })`) and `gpu` (`{ gpu: "require" }` in headless Chromium
 * through `scripts/lib/display-view-gpu-producer.mjs` of the build's own checkout: SwiftShader unless PHOTIVRA_WEBGPU_ADAPTER=hardware;
 * the adapter is recorded). Request: an ideal 50 mm lens (the planar map, so the GPU takes the layered view), a 6000 × 4000 sensor of
 * 6 µm sites with a 2 × 2 box pixel aperture, manual exposure 1/125 s at ISO 100, `fast: true`; the preset's point lights on.
 *
 * Per case, one process: status (`finished`; `refused`, with the engine's message; `not-finished`, killed at the bound, with the
 * bound; `not-run`, implied by a case of the same scene, spacing, opening and backend with smaller kernels (a larger f-number, or
 * the smaller view when its bound was at least this case's) that did not finish (a request over the kernel bound is run all the same, for its refusal); `failed`), CPU s and elapsed s of prepare and render (CPU: the process's user + system;
 * the GPU's work runs in the browser, so a GPU case records the page's times and no CPU s), the render's counts (`sampleCount`,
 * `siteEvaluations`, `sceneLookups`, detail pixels), the execution label, the kernel radius of every surface from
 * `calculateLayeredChartKernelRadii` and the render's own `scene.layers` report, the largest against
 * `LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites`, and the load average when the case started and ended (`underLoad` when the
 * 1-minute figure was above the logical CPU count).
 *
 * Bounds: CPU cases are killed when the process's CPU time passes BOUND_S (384 px; default 240) or BOUND_768_S (default 480), or
 * its elapsed time passes three times that; GPU cases when the elapsed time passes the same bound. Larger f-numbers run first, and a
 * case waits while one of its chain with smaller kernels runs, so a case whose smaller-kernel neighbour did not finish is recorded as
 * `not-run` instead of spending the bound again. The 2.30.0 before record is docs/benchmarks/2026-12-06-layered-scenes-sweep-before.json.
 *
 * Options: --scenes macro,tabletop,large,issue-807  --spacings 1,2,4  --apertures 1.4,2,2.8,4,8,2b7,8b7  --sizes 384,768
 * --backends cpu,gpu  --out <file.json> (the record; default: print only)  --note <text> (the record's load note).
 * Environment: DIST, JOBS (processes at a time; default 2; a pair counts as two), BOUND_S, BOUND_768_S.
 *
 * Regions (2.31.0, #843): the CPU estimate of a region against its render, on #807's frame (`issue-807`) at f/8 and f/2: the sixteen
 * 96 × 64 tiles of the 384 × 256 view, 1 × 256 and 6 × 256 columns (the issue's sizes) at x = 0, 120 and 180, a 6 × 256 column at 150 and a
 * 384 × 6 row through card edges.
 *
 *   node scripts/benchmark-layered-scenes.mjs regions --out <file.jsonl> [--apertures 8,2] [--regions <id,…>]
 *
 * One line per region (render CPU s, elapsed s, the estimate, the counts, the load); a rerun skips the regions already in the file. To
 * time regions the bound refuses, DIST is a copy of the build with `LAYERED_VIEW_CPU_SECONDS_BOUND` raised. The record of 2.31.0 is
 * docs/benchmarks/2026-12-12-layered-region-estimate.json.
 */
import console from "node:console";
import process from "node:process";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { performance } from "node:perf_hooks";
import { clearInterval, setInterval } from "node:timers";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

// ---- The sweep (#822) ----

const SWEEP_SCENES = [
  { id: "macro", scale: "macro", focusDistanceM: 0.2 },
  { id: "tabletop", scale: "tabletop", focusDistanceM: 1 },
  { id: "large", scale: "large", focusDistanceM: 5 },
  { id: "issue-807", scale: "large", focusDistanceM: 0.6333 }];
const SWEEP_APERTURES = { "1.4": { fNumber: 1.4, blades: 0 }, "2": { fNumber: 2, blades: 0 }, "2.8": { fNumber: 2.8, blades: 0 }, "4": { fNumber: 4, blades: 0 },
  "8": { fNumber: 8, blades: 0 }, "2b7": { fNumber: 2, blades: 7 }, "8b7": { fNumber: 8, blades: 7 } };
const SWEEP_SENSOR = { width: 6000, height: 4000, pitchUm: 6, focalLengthMm: 50 };
const QUICK = { scene: "tabletop", spacing: 1, aperture: "8", width: 96, backend: "cpu" };

function sweepRequest(engine, c) {
  const sc = SWEEP_SCENES.find((x) => x.id === c.scene), s = sc.focusDistanceM, ap = SWEEP_APERTURES[c.aperture];
  const scene = engine.resolveLayeredChartPreset({ scale: sc.scale, focusDistanceM: s, lens: { focalLengthMm: SWEEP_SENSOR.focalLengthMm }, aspect: 2 / 3,
    ...(c.spacing === 1 ? {} : { spacing: { firstStepM: engine.LAYERED_CHART_PRESET_SCALES[sc.scale] * c.spacing } }) });
  const defocus = ap.blades ? { model: "geometric-disc", blades: { count: ap.blades } } : undefined;
  const options = { scene, subjectDistanceM: s, lens: { ideal: { focalLengthMm: SWEEP_SENSOR.focalLengthMm }, fNumber: ap.fNumber, focusDistanceM: s, ...(defocus ? { defocus } : {}) },
    sensor: { pixelPitchMicrometers: SWEEP_SENSOR.pitchUm, pixelAperture: { kind: "box", samplesPerAxis: 2 } },
    output: { width: SWEEP_SENSOR.width, height: SWEEP_SENSOR.height, maximumPixels: (SWEEP_SENSOR.width + 2) * (SWEEP_SENSOR.height + 2) },
    exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 }, fast: true };
  const radii = engine.calculateLayeredChartKernelRadii({ scene, focalLengthMm: SWEEP_SENSOR.focalLengthMm, aperture: ap.fNumber, focusDistanceM: s,
    pixelPitchMicrometers: SWEEP_SENSOR.pitchUm, ...(defocus ? { defocus } : {}) });
  const bound = engine.LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites[ap.blades ? "shaped" : "disc"];
  const distances = [...scene.cards.map((k) => k.distanceM), scene.backPlane.distanceM];
  return { options, radii: radii.map((r) => r.kernelRadiusSites), maxRadius: Math.max(...radii.map((r) => r.kernelRadiusSites)), bound,
    withinBound: radii.every((r) => r.withinBound), distancesM: distances.map((d) => Number(d.toPrecision(6))) };
}

const caseId = (c) => `${c.scene}/${c.spacing}x/f${SWEEP_APERTURES[c.aperture].fNumber}${SWEEP_APERTURES[c.aperture].blades ? "-7b" : ""}/${c.width}/${c.backend}`;
const loadNow = () => loadavg().map((x) => Number(x.toFixed(2)));
const distIndexOf = (d) => (d.endsWith(".js") ? resolve(d) : join(resolve(d), "index.js"));

/** One case in this process: prints one line `RESULT <json>`. */
async function runCase(c, index) {
  const engine = await import(pathToFileURL(index).href);
  await engine.prepareLayeredChartScenes();
  const req = sweepRequest(engine, c), view = { width: c.width, height: Math.round(c.width * 2 / 3) };
  const out = {};
  const cpuNow = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e6; };
  const layersOf = (assumptions) => assumptions?.find((a) => a.id === "scene.layers")?.value ?? null;
  try {
    if (c.backend === "cpu") {
      let t = cpuNow(), w = performance.now();
      const prepared = await engine.prepareDisplayView(req.options, { gpu: "off" });
      const prepareCpuS = cpuNow() - t, prepareS = (performance.now() - w) / 1000;
      t = cpuNow(); w = performance.now();
      const r = await prepared.render(view);
      const renderCpuS = cpuNow() - t, renderS = (performance.now() - w) / 1000, d = r.diagnostics, layers = layersOf(r.assumptions);
      Object.assign(out, { status: "finished", prepareCpuS, renderCpuS, cpuS: prepareCpuS + renderCpuS, prepareS, renderS, elapsedS: prepareS + renderS,
        counts: { sampleCount: d.sampleCount, siteEvaluations: d.siteEvaluations, sceneLookups: d.sceneLookups, detailPixelCount: d.detailPixelCount, uniformPixelCount: d.uniformPixelCount },
        execution: d.fast?.execution?.backend ?? null, renderKernelRadii: layers?.kernelRadiusSites ?? null, occlusionSamples: layers?.occlusionSamples ?? null });
      prepared.dispose?.();
    } else {
      // The GPU producer's page (scripts/lib/display-view-gpu-page.mjs of the build's checkout) after the layered chunk is loaded in the same page.
      const root = dirname(dirname(index)), driver = await import(pathToFileURL(join(root, "test", "webgpu", "chromium.ts")).href);
      const binary = driver.findChromium();
      if (!binary) throw new Error("No Chromium or Chrome binary was found (PHOTIVRA_WEBGPU_BROWSER).");
      const page = await driver.openBrowserPage(binary, root);
      try {
        const w = performance.now();
        const meta = JSON.parse(await page.evaluate("import('/dist/index.js').then((e) => e.prepareLayeredChartScenes()).then(() => import('/scripts/lib/display-view-gpu-page.mjs'))" +
          `.then((m) => m.render(${JSON.stringify(JSON.stringify({ request: req.options, view }))}))`));
        await page.evaluate("import('/scripts/lib/display-view-gpu-page.mjs').then((m) => m.release())");
        if (meta.failure) { const e = new Error(`${meta.failure.name}${meta.failure.reason ? ` (${meta.failure.reason})` : ""}: ${meta.failure.message}`); e.reason = meta.failure.reason; throw e; }
        const t = meta.timings;
        Object.assign(out, { status: "finished", cpuS: null, prepareS: t.prepareMs / 1000, renderS: t.renderMs[0] / 1000, elapsedS: (t.prepareMs + t.renderMs[0]) / 1000,
          deviceS: t.acquireMs / 1000, roundTripS: (performance.now() - w) / 1000, counts: { sampleCount: meta.sampleCount },
          execution: meta.execution?.backend ?? null, adapter: meta.adapter, softwareAdapter: meta.softwareAdapter, flags: driver.webGpuFlags() });
      } finally { await page.close(); }
    }
  } catch (error) {
    const message = String(error?.message ?? error);
    // Refused: the backend's own refusal (the GPU's reason), the layered sum's kernel bound or (2.30.0, #807) the CPU render's cost bound.
    // Anything else (a timeout, a crash) is a failure.
    out.status = error?.reason === "unsupported-on-backend" || /kernel radius|blur circle is|CPU seconds, above the bound/iu.test(message) ? "refused" : "failed";
    out.message = message.slice(0, 600);
    if (error?.reason) out.reason = error.reason;
  }
  out.kernelRadii = req.radii; out.maxRadius = req.maxRadius; out.radiusBound = req.bound; out.withinBound = req.withinBound; out.distancesM = req.distancesM;
  process.stdout.write("RESULT " + JSON.stringify(out) + "\n");
}

/** The CPU seconds of a process (macOS and Linux `ps -o time=`: [[dd-]hh:]mm:ss[.ss]). */
function processCpuS(pid) {
  const r = spawnSync("ps", ["-o", "time=", "-p", String(pid)], { encoding: "utf8" });
  if (r.status !== 0) return null;
  const text = r.stdout.trim(), [days, rest] = text.includes("-") ? text.split("-") : ["0", text];
  return rest.split(":").map(Number).reduce((a, x) => a * 60 + x, 0) + Number(days) * 86400;
}

/** Runs one case in a child process (its own process group, so a bound also ends the browser of a GPU case). */
function spawnCase(c, index, boundS) {
  return new Promise((done) => {
    const startLoad = loadNow(), start = performance.now();
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "case", JSON.stringify(c), index], { stdio: ["ignore", "pipe", "pipe"], detached: true });
    let stdout = "", stderr = "", killed = null, lastCpu = 0;
    child.stdout.on("data", (b) => { stdout += b; });
    child.stderr.on("data", (b) => { stderr += b; });
    const timer = setInterval(() => {
      const wall = (performance.now() - start) / 1000, cpu = c.backend === "cpu" ? processCpuS(child.pid) : null;
      if (cpu !== null) lastCpu = cpu;
      if ((cpu !== null && cpu > boundS) || wall > (c.backend === "cpu" ? 3 * boundS : boundS)) {
        killed = { cpuS: cpu, elapsedS: wall };
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      }
    }, 2000);
    child.on("exit", () => {
      clearInterval(timer);
      const base = { id: caseId(c), ...c, build: index, boundS, boundKind: c.backend === "cpu" ? "process CPU s (elapsed: 3 × bound)" : "elapsed s", startLoad, endLoad: loadNow() };
      // Taken under load: the 1-minute load average above the logical CPU count when the case started or ended.
      base.underLoad = Math.max(base.startLoad[0], base.endLoad[0]) > cpus().length;
      const line = stdout.split("\n").find((l) => l.startsWith("RESULT "));
      if (line) return done({ ...base, ...JSON.parse(line.slice(7)) });
      if (killed) return done({ ...base, status: "not-finished", cpuS: c.backend === "cpu" ? Math.max(lastCpu, killed.cpuS ?? 0) : null, elapsedS: killed.elapsedS, ...sweepRadiiOnly(c, index) });
      done({ ...base, status: "failed", message: stderr.slice(-600), ...sweepRadiiOnly(c, index) });
    });
  });
}

function parseList(args, name, fallback) {
  const k = args.indexOf(name);
  return k < 0 ? fallback : args[k + 1].split(",").map((x) => x.trim()).filter(Boolean);
}

/** Cases in run order: per backend, the smaller view first; per (scene, spacing, opening) the larger f-number first. */
function sweepCases(args) {
  const scenes = parseList(args, "--scenes", SWEEP_SCENES.map((s) => s.id)), spacings = parseList(args, "--spacings", ["1", "2", "4"]).map(Number);
  const apertures = parseList(args, "--apertures", Object.keys(SWEEP_APERTURES)), sizes = parseList(args, "--sizes", ["384", "768"]).map(Number);
  const backends = parseList(args, "--backends", ["cpu", "gpu"]);
  for (const s of scenes) if (!SWEEP_SCENES.some((x) => x.id === s)) throw new Error(`Unknown scene ${s}.`);
  for (const a of apertures) if (!SWEEP_APERTURES[a]) throw new Error(`Unknown aperture ${a}.`);
  const cases = [];
  for (const backend of backends) for (const width of sizes) for (const scene of scenes) for (const spacing of spacings)
    for (const aperture of [...apertures].sort((a, b) => SWEEP_APERTURES[b].fNumber - SWEEP_APERTURES[a].fNumber)) cases.push({ scene, spacing, aperture, width, backend });
  return cases;
}

/**
 * A case is implied not to finish when one with the same scene, spacing, opening and backend and no larger kernels or view did not.
 * Across view sizes only when that case had at least this case's bound: the larger view costs little more than the smaller one
 * (1.0 to 1.5 times in the before record), so a 384 px case stopped at 240 CPU s says nothing about 768 px within 480.
 */
function impliedBy(c, records) {
  const ap = SWEEP_APERTURES[c.aperture];
  return records.find((r) => r.status === "not-finished" && r.scene === c.scene && r.spacing === c.spacing && r.backend === c.backend &&
    SWEEP_APERTURES[r.aperture].blades === ap.blades && SWEEP_APERTURES[r.aperture].fNumber >= ap.fNumber && (r.width === c.width || (r.width < c.width && r.boundS >= c.boundS)) && r.build === c.build);
}

function machineFields(note) {
  const cpu = cpus()[0]?.model ?? "unknown";
  return { cpuModel: cpu, logicalCpuCount: cpus().length, platform: process.platform, arch: process.arch, node: process.version, loadAverageAtStart: loadNow(), ...(note ? { load: note } : {}) };
}

function commitOf(index) {
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: dirname(dirname(index)), encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "unknown";
}

async function sweepMain(args) {
  const mode = args[0];
  if (mode === "case") return runCase(JSON.parse(args[1]), args[2]);
  const ownIndex = distIndexOf(process.env.DIST ?? fileURLToPath(new URL("../dist", import.meta.url)));
  if (mode === "radii") {
    const engine = await import(pathToFileURL(ownIndex).href);
    await engine.prepareLayeredChartScenes();
    const rows = [];
    for (const c of sweepCases(args).filter((x) => x.backend === "cpu" && x.width === 384)) {
      const r = sweepRequest(engine, c);
      rows.push({ scene: c.scene, spacing: c.spacing, aperture: c.aperture, kernelRadii: r.radii, maxRadius: r.maxRadius, bound: r.bound, withinBound: r.withinBound, distancesM: r.distancesM });
      console.log(`${c.scene} ${c.spacing}x ${c.aperture}: radii ${r.radii.join(" ")} (largest ${r.maxRadius} of ${r.bound})`);
    }
    const k = args.indexOf("--out");
    if (k >= 0) writeFileSync(args[k + 1], JSON.stringify(rows, null, 1) + "\n");
    return;
  }
  if (mode === "--quick") {
    // The sweep's 384 px bound (240 CPU s): the case takes about 15 CPU s on an Apple M5 Pro, so a slow runner does not fail it on time.
    const r = await spawnCase(QUICK, ownIndex, 240);
    console.log(`${r.id}: ${r.status}${r.cpuS != null ? `, ${r.cpuS.toFixed(2)} CPU s` : ""}, radii ${r.kernelRadii?.join(" ")} (largest ${r.maxRadius} of ${r.radiusBound})${r.message ? `: ${r.message}` : ""}`);
    if (r.status !== "finished" || !(r.counts?.sampleCount > 0) || r.execution !== "cpu-reference") process.exitCode = 1;
    return;
  }
  const builds = mode === "pair" ? [distIndexOf(args[1]), distIndexOf(args[2])] : [ownIndex];
  for (const b of builds) {
    if (!existsSync(b)) throw new Error(`No build at ${b}.`);
    // A separate copy of each build's engine for the kernel radii of cases that are not run (query string: one module instance per build).
    const engine = await import(pathToFileURL(b).href + "?radii");
    await engine.prepareLayeredChartScenes();
    radiiEngines.set(b, engine);
  }
  const jobs = Number(process.env.JOBS ?? 2), bound384 = Number(process.env.BOUND_S ?? 240), bound768 = Number(process.env.BOUND_768_S ?? 480);
  const k = args.indexOf("--out"), outPath = k >= 0 ? args[k + 1] : null, n = args.indexOf("--note"), note = n >= 0 ? args[n + 1] : null;
  const record = { benchmark: "layered-scenes-sweep", issue: 822, script: "scripts/benchmark-layered-scenes.mjs", recordedDateUtc: new Date().toISOString().slice(0, 10),
    measurementPolicy: "informational-only-no-ci-threshold", machine: machineFields(note),
    // Builds by commit and version only (no local paths in a record); a result's `build` is its index in this list.
    builds: builds.map((b) => ({ commit: commitOf(b), version: JSON.parse(readFileSync(join(dirname(dirname(b)), "package.json"), "utf8")).version })),
    method: { request: "see the script's header: ideal 50 mm lens, 6000 × 4000 sites of 6 µm, 2 × 2 box pixel aperture, manual 1/125 s ISO 100, fast: true, whole-frame views at the default samplesPerAxis",
      scenes: SWEEP_SCENES, bounds: { "384": bound384, "768": bound768, cpu: "process CPU s, or elapsed s over 3 × bound", gpu: "elapsed s" }, jobs,
      pairing: builds.length > 1 ? "each case started on both builds at the same moment, the build started first alternating case by case (startOrder: 0 for the build started first)" : "one build; cases in order of growing kernels, JOBS at a time" },
    commands: [`${process.env.JOBS ? `JOBS=${jobs} ` : ""}${process.env.BOUND_S ? `BOUND_S=${bound384} ` : ""}${process.env.BOUND_768_S ? `BOUND_768_S=${bound768} ` : ""}node scripts/benchmark-layered-scenes.mjs ${args.map((a) => (a.includes("/") ? basename(a) : a)).join(" ")}`],
    results: [] };
  const queue = sweepCases(args), results = record.results, save = () => { if (outPath) writeFileSync(outPath, JSON.stringify({ ...record, results: results.map((r) => ({ ...r, build: builds.indexOf(r.build) })) }, null, 1) + "\n"); };
  const loadSamples = [];
  const sampler = setInterval(() => loadSamples.push(loadNow()[0]), 30000);
  // A case waits while a case of its chain with smaller kernels (same scene, spacing, opening and backend; larger f-number or smaller
  // view) is running, so that it can be recorded as not run if that one does not finish.
  const active = [], blocks = (a, c) => a.scene === c.scene && a.spacing === c.spacing && a.backend === c.backend &&
    SWEEP_APERTURES[a.aperture].blades === SWEEP_APERTURES[c.aperture].blades && SWEEP_APERTURES[a.aperture].fNumber >= SWEEP_APERTURES[c.aperture].fNumber && a.width <= c.width;
  let pairIndex = 0;
  await new Promise((finish) => {
    const next = () => {
      while (active.length === 0 || active.length + builds.length <= jobs) {
        const at = queue.findIndex((c) => !active.some((a) => blocks(a, c)));
        if (at < 0) break;
        const [c] = queue.splice(at, 1), order = builds.length > 1 && pairIndex++ % 2 === 1 ? [...builds].reverse() : builds;
        const boundS = c.width >= 768 ? bound768 : bound384;
        for (const [startOrder, build] of order.entries()) {
          // A request over the kernel bound is run all the same: its refusal is immediate, and it is the result to record.
          const implied = sweepRadiiOnly(c, build).withinBound === false ? undefined : impliedBy({ ...c, build, boundS }, results);
          if (implied) { results.push({ id: caseId(c), ...c, build, status: "not-run", impliedBy: implied.id, ...sweepRadiiOnly(c, build) }); console.log(`${caseId(c)} [${builds.indexOf(build)}]: not run (${implied.id} did not finish)`); continue; }
          active.push(c);
          spawnCase(c, build, boundS).then((r) => {
            // In a pair, which build of the case was started first (0) and second (1): the order alternates case by case.
            active.splice(active.indexOf(c), 1); results.push(builds.length > 1 ? { ...r, startOrder } : r); save();
            console.log(`${r.id} [${builds.indexOf(build)}]: ${r.status}${r.cpuS != null ? ` ${r.cpuS.toFixed(1)} CPU s` : ""}${r.elapsedS != null ? ` ${r.elapsedS.toFixed(1)} s` : ""}` +
              ` radii ${r.kernelRadii?.join(" ") ?? "?"} load ${r.startLoad[0]}${r.message ? ` (${r.message.slice(0, 160)})` : ""}`);
            next();
          });
        }
      }
      if (queue.length === 0 && active.length === 0) finish();
    };
    next();
  });
  clearInterval(sampler);
  record.machine.loadAverageAtEnd = loadNow();
  record.machine.load1Samples = { count: loadSamples.length, min: Math.min(...loadSamples), max: Math.max(...loadSamples), mean: Number((loadSamples.reduce((a, x) => a + x, 0) / Math.max(1, loadSamples.length)).toFixed(1)) };
  save();
}

/** Kernel radii for a case that is not run (from the build's `calculateLayeredChartKernelRadii`, cached per build). */
const radiiEngines = new Map();
function sweepRadiiOnly(c, build) {
  const engine = radiiEngines.get(build);
  if (!engine) return {};
  const r = sweepRequest(engine, c);
  return { kernelRadii: r.radii, maxRadius: r.maxRadius, radiusBound: r.bound, withinBound: r.withinBound, distancesM: r.distancesM };
}

// ---- #843 (2.31.0): the CPU estimate of a region against its render ----

/** The view of #807's frame and the regions timed: the sixteen 96 × 64 tiles, then columns (the issue's two at x = 0, and four through card edges). */
const REGION_VIEW = { width: 384, height: 256 };
const REGIONS = [
  ...Array.from({ length: 16 }, (_, k) => ({ id: `tile-${k % 4}-${Math.floor(k / 4)}`, x: 96 * (k % 4), y: 64 * Math.floor(k / 4), width: 96, height: 64 })),
  { id: "column-1-at-0", x: 0, y: 0, width: 1, height: 256 }, { id: "column-6-at-0", x: 0, y: 0, width: 6, height: 256 },
  { id: "column-1-at-120", x: 120, y: 0, width: 1, height: 256 }, { id: "column-6-at-120", x: 120, y: 0, width: 6, height: 256 },
  { id: "column-6-at-150", x: 150, y: 0, width: 6, height: 256 }, { id: "row-384x6-at-110", x: 0, y: 110, width: 384, height: 6 },
  { id: "column-1-at-180", x: 180, y: 0, width: 1, height: 256 }, { id: "column-6-at-180", x: 180, y: 0, width: 6, height: 256 }];
/** Run only when named with --regions: the whole view as one region (the machine's speed against the fitted one's whole frame). */
const NAMED_REGIONS = [{ id: "whole-384x256", x: 0, y: 0, width: 384, height: 256 }];

/**
 * `regions`: each region of #807's frame (`issue-807`, the sweep's request, fast) at each aperture, rendered on the CPU by one prepared view
 * per aperture, with the process's CPU s of the render alone and the estimate `estimateDisplayViewRender` gives for the same view. Appends
 * one JSON line per region to `--out` and skips the regions already there, so a run can be stopped and resumed. The timed build is DIST;
 * to time regions the bound refuses, DIST is a copy of the build with `LAYERED_VIEW_CPU_SECONDS_BOUND` raised (the estimate is still
 * reported). Options: --apertures 8,2 (default)  --regions <id,…> (also "whole-384x256", run only when named)  --estimate-only (the
 * estimate without the render: renderCpuS is null)  --out <file.jsonl> (required).
 */
async function regionsMain(args) {
  const out = args[args.indexOf("--out") + 1];
  if (!args.includes("--out") || !out) throw new Error("regions: --out <file.jsonl> is required");
  const apertures = parseList(args, "--apertures", ["8", "2"]), only = parseList(args, "--regions", REGIONS.map((r) => r.id)), estimateOnly = args.includes("--estimate-only");
  const done = new Set(existsSync(out) ? readFileSync(out, "utf8").split("\n").filter(Boolean).map((line) => { const r = JSON.parse(line); return r.aperture + "/" + r.region.id; }) : []);
  const index = distIndexOf(process.env.DIST ?? fileURLToPath(new URL("../dist", import.meta.url))), engine = await import(pathToFileURL(index).href);
  await engine.prepareLayeredChartScenes();
  const cpuNow = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e6; };
  for (const aperture of apertures) {
    const todo = [...REGIONS, ...NAMED_REGIONS].filter((r) => only.includes(r.id) && !done.has(aperture + "/" + r.id));
    if (todo.length === 0) continue;
    const req = sweepRequest(engine, { scene: "issue-807", spacing: 1, aperture }), prepared = await engine.prepareDisplayView(req.options, { gpu: "off" });
    for (const region of todo) {
      const view = { ...REGION_VIEW, region: { x: region.x, y: region.y, width: region.width, height: region.height } }, startLoad = loadNow();
      const estimateCpuS = engine.estimateDisplayViewRender(prepared, view).cpuSeconds;
      const t = cpuNow(), w = performance.now(), r = estimateOnly ? null : await prepared.render(view), renderCpuS = r && cpuNow() - t, renderS = r && (performance.now() - w) / 1000, d = r?.diagnostics;
      const line = { aperture, fNumber: SWEEP_APERTURES[aperture].fNumber, region, renderCpuS, renderS, estimateCpuS, maxRadius: req.maxRadius, startLoad, endLoad: loadNow(),
        counts: d ? { sampleCount: d.sampleCount, siteEvaluations: d.siteEvaluations, sceneLookups: d.sceneLookups } : null, build: index, node: process.version };
      writeFileSync(out, JSON.stringify(line) + "\n", { flag: "a" });
      console.log(`${aperture} ${region.id}: ${renderCpuS === null ? "not rendered" : renderCpuS.toFixed(1) + " CPU s"} (estimate ${estimateCpuS?.toFixed(1)}), load ${startLoad[0]} → ${line.endLoad[0]}`);
    }
    prepared.dispose();
  }
}
if (process.argv[2] === "regions") {
  await regionsMain(process.argv.slice(2));
  process.exit(process.exitCode ?? 0);
}

if (["sweep", "pair", "radii", "--quick", "case"].includes(process.argv[2] ?? "")) {
  await sweepMain(process.argv.slice(2));
  process.exit(process.exitCode ?? 0);
}

const dist = resolve(process.env.DIST ?? fileURLToPath(new URL("../dist", import.meta.url)));
const repeats = Number(process.argv[2] ?? 2), large = process.argv[3] === "large";
if (!Number.isInteger(repeats) || repeats < 1 || (process.argv[3] !== undefined && !large)) throw new Error("Usage: node scripts/benchmark-layered-scenes.mjs [repeats, a positive integer] [large]");
const engine = await import(pathToFileURL(join(dist, "index.js")).href);
await engine.prepareLayeredChartScenes();
const W = 6000, H = 4000, aspect = H / W;
const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1e6; };
if (large) {
  console.log("dist", dist, "load", loadavg().map((x) => x.toFixed(1)).join(" "));
  for (const [fNumber, focusDistanceM] of [[1.4, 0.6], [2, 0.36], [2, 0.3]]) for (const index of [2, 0]) for (const fast of [true, false]) {
    const scene = engine.resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM, lens: { focalLengthMm: 50 }, aspect });
    const card = scene.cards[index], u = card.centerU + card.width / 2, v = card.centerV + card.height / 2;
    const px = Math.round((u + 1) / 2 * W), py = Math.round((aspect - v) / (2 * aspect) * W);
    const region = { x: px - 96, y: py - 64, width: 192, height: 128 };
    const options = { scene, subjectDistanceM: focusDistanceM, lens: { ideal: { focalLengthMm: 50 }, fNumber, focusDistanceM },
      sensor: { pixelPitchMicrometers: 6, pixelAperture: { kind: "box", samplesPerAxis: 2 } }, output: { width: W, height: H, maximumPixels: (W + 2) * (H + 2) },
      exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 }, fast };
    const name = `f/${fNumber} at ${focusDistanceM} m, card ${index}, ${fast ? "fast" : "full"}`;
    let t = cpu();
    const prepared = await engine.prepareDisplayView(options, { gpu: "off" }), prep = cpu() - t;
    for (let r = 0; r < repeats; r++) {
      t = cpu();
      let view;
      try { view = await prepared.render({ width: W, height: H, region }); } catch (error) { console.log(`${name}: refused: ${error.message}`); break; }
      const viewS = cpu() - t, layers = view.assumptions.find((a) => a.id === "scene.layers").value;
      console.log(`${name} run ${r + 1}: prepare ${prep.toFixed(2)} s, view ${viewS.toFixed(2)} s, radii ${layers.kernelRadiusSites.join(" ")}`);
    }
  }
  process.exit(0);
}
const scene = engine.resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, aspect });
// A region on the right edge of the card at the focus distance (the middle of the edge), in output pixels.
const card = scene.cards[2], u = card.centerU + card.width / 2, v = card.centerV + card.height / 2;
const px = Math.round((u + 1) / 2 * W), py = Math.round((aspect - v) / (2 * aspect) * W);
const region = { x: px - 96, y: py - 64, width: 192, height: 128 };
console.log("dist", dist, "load", loadavg().map((x) => x.toFixed(1)).join(" "), "region", JSON.stringify(region));
for (const fNumber of [2, 8]) for (const fast of [true, false]) {
  const options = { scene, subjectDistanceM: 1, lens: { ideal: { focalLengthMm: 50 }, fNumber, focusDistanceM: 1 }, sensor: { pixelPitchMicrometers: 6, pixelAperture: { kind: "box", samplesPerAxis: 2 } },
    output: { width: W, height: H, maximumPixels: (W + 2) * (H + 2) }, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 }, fast };
  let t = cpu();
  const prepared = await engine.prepareDisplayView(options, { gpu: "off" });
  const prep = cpu() - t;
  for (let r = 0; r < repeats; r++) {
    t = cpu();
    const view = await prepared.render({ width: W, height: H, region });
    const viewS = cpu() - t;
    t = cpu();
    await engine.simulateCapture({ ...options, output: { ...options.output, region } });
    const captureS = cpu() - t;
    const layers = view.assumptions.find((a) => a.id === "scene.layers").value;
    console.log(`f/${fNumber} ${fast ? "fast" : "full"} run ${r + 1}: prepare ${prep.toFixed(2)} s, view ${viewS.toFixed(2)} s (${(viewS / (192 * 128) * 1e6).toFixed(1)} µs/pixel, ` +
      `${view.diagnostics.siteEvaluations} site evaluations), capture region ${captureS.toFixed(2)} s, rows ${layers.occlusionSamples}, radii ${layers.kernelRadiusSites.join(" ")}`);
  }
  if (fast) {
    // The share of edge sites (the layered sum) among the region's sites, from the build's internal module.
    const { simulateDisplayViewWithInternals } = await import(pathToFileURL(join(dist, "facade/simulate-display-view.js")).href);
    const { signal } = await simulateDisplayViewWithInternals(options, { width: W, height: H, region });
    console.log(`f/${fNumber}: edge sites ${(100 * signal.edgeSites / (signal.edgeSites + signal.delegatedSites)).toFixed(1)} % of ${signal.edgeSites + signal.delegatedSites}`);
  }
}

