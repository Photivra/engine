// SPDX-License-Identifier: Apache-2.0

/**
 * The user-path profile cases (#896): the paths the 2.32.0 plan's profile pass measured ("What to port", docs/plans/2.32.0.md on the
 * plan branch) and #890's cases (capture, view, layered, export, spectral), as requests to the engine's root exports. The runner
 * `scripts/profile-user-paths.mjs` renders one case per process; this module holds the cases, the argument parser and the record's
 * summary so that unit tests check them against the source (`engine` is always the module passed in: `dist/index.js` for the runner,
 * `src/index.ts` for the tests).
 *
 * Every case has a `quick` form: the same path on a small region or view, so CI and the tests check that every case still runs.
 */

import process from "node:process";
import { performance } from "node:perf_hooks";
import { APP_CHART } from "./display-view-app-request.mjs";
import { figureCase, figureRequest } from "./figure-batch-cases.mjs";

/** The full-size request of the pass: the composite chart, 6000 × 4000 at 6 µm, 50 mm f/8 at 2 m, 1/125 s at ISO 100. */
export function appRequest(extra = {}) {
  const { lens, sensor, output, exposure, ...rest } = extra;
  return {
    scene: APP_CHART, subjectDistanceM: 2, exposure: exposure ?? { mode: "manual", iso: 100, shutterSeconds: 1 / 125 },
    lens: lens ?? { prime: 50, fNumber: 8 }, sensor: { pixelPitchMicrometers: 6, ...(sensor ?? {}) },
    output: { width: 6000, height: 4000, maximumPixels: 25_000_000, ...(output ?? {}) }, ...rest
  };
}

/** The region of a capture or export case: 1536 × 1024 at the frame's centre, or 96 × 64 there for `quick`. */
export function centreRegion(quick) {
  const width = quick ? 96 : 1536, height = quick ? 64 : 1024;
  return { x: (6000 - width) / 2, y: (4000 - height) / 2, width, height };
}

const QUALITY = { lens: { prime: 50, fNumber: 8, diffraction: "circular-aperture" },
  sensor: { antiAliasing: { kind: "four-spot" }, pixelAperture: { kind: "box", samplesPerAxis: 2 } }, output: { demosaic: "ahd" } };

/** A capture case: `request(engine, quick)` gives `simulateCapture`'s options. */
const capture = (id, path, extra, options = {}) => ({ id, kind: "capture", path, ...options,
  request: (_engine, quick) => { const r = appRequest(extra); return { ...r, output: { ...r.output, region: centreRegion(quick) } }; } });

/** A view case from a figure case (`scripts/lib/figure-batch-cases.mjs`): its part band, or its small hash-locked region for `quick`. */
const view = (id, figure, path, flag = "default") => ({ id, kind: "view", path, figure, flag,
  request: (engine) => figureRequest(engine, figureCase(figure), flag),
  view: (quick) => quick ? figureCase(figure).lock : figureCase(figure).part });

/** The cases, in the order of the pass's table. */
export const PROFILE_CASES = Object.freeze([
  capture("catalogue-fast", "Catalogue-lens capture, fast (pv-50-1.8)", { lens: { catalogue: "pv-50-1.8", fNumber: 1.8 }, exposure: { mode: "aperture-priority", iso: 100 } }),
  capture("quality-capture", "Quality capture (diffraction, four-spot, 2 × 2 box, AHD)", QUALITY),
  view("bokeh-view", "bokeh-s1", "Bokeh view (9 blades, spherical aberration, f/2)"),
  view("frame-768", "frame-768", "Figure view with diffraction (frame-768)"),
  view("noise-iso-frame", "noise-iso-frame", "Figure view with diffraction (noise-iso-frame)"),
  view("sensor-aps-c", "sensor-aps-c", "Figure view with diffraction (sensor-aps-c)"),
  view("mixed-light", "mixed-light", "Mixed light view"),
  view("dof-near-s1", "dof-near-s1", "Defocus view, f/2 (dof-near-s1)"),
  view("catalogue-768", "catalogue-768", "Catalogue preview (catalogue-768)"),
  view("catalogue-768-exact", "catalogue-768", "Exact catalogue view (catalogue-768, exact)", "exact"),
  view("motion-yaw", "motion-yaw", "Camera-rotation view (motion-yaw)"),
  view("rolling-yaw", "rolling-yaw", "Camera-rotation view, rolling shutter (rolling-yaw)"),
  view("dr-recover-push", "dr-recover-push", "Highlight reconstruction view (dr-recover-push)"),
  view("layered-tabletop", "layered-tabletop", "Layered scene view (layered-tabletop)"),
  capture("exact-four-spot", "Exact file with the four-spot filter", { sensor: { antiAliasing: { kind: "four-spot" } } }, { exact: true }),
  capture("exact-no-filter", "Exact file without the filter (the four-spot case's pair)", {}, { exact: true }),
  capture("png-export", "PNG export", { output: { format: "png" } }),
  capture("jpeg-export", "JPEG export", { output: { format: "jpeg" } }),
  capture("default-fast", "Default fast capture", {}),
  capture("default-exact", "Default exact capture", {}, { exact: true }),
  { ...capture("spectral", "Spiky light: tri-phosphor fluorescent, exact (the 5 nm step)", {}, { exact: true }), spiky: true },
  { id: "layered-capture", kind: "capture", path: "Layered scene capture (tabletop, f/2 at 1 m)", layered: true }
]);

/** The case's options for `simulateCapture` (a capture) or `prepareDisplayView` (a view), with `fast: false` for an exact case. */
export async function caseRequest(engine, c, quick = false) {
  if (c.layered) {
    await engine.prepareLayeredChartScenes();
    const scene = engine.resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 }, aspect: 4000 / 6000 });
    return { ...appRequest({ lens: { prime: 50, fNumber: 2, focusDistanceM: 1 }, exposure: { mode: "aperture-priority", iso: 100 } }), scene, subjectDistanceM: 1,
      output: { width: 6000, height: 4000, maximumPixels: 25_000_000, region: centreRegion(quick) } };
  }
  const r = await c.request(engine, quick);
  const lit = c.spiky ? { ...r, illuminant: engine.createRepresentativeLightSourceIlluminant({ sourceId: "tri-phosphor-fluorescent-4000k" }) } : r;
  return c.exact ? { ...lit, fast: false } : lit;
}

/** Renders one case once and returns its record: CPU seconds (user + system) and elapsed seconds of the render, and its counts. */
export async function runCase(engine, c, { quick = false, cpuSeconds = defaultCpuSeconds, now = () => performance.now() } = {}) {
  const request = await caseRequest(engine, c, quick);
  let prepare = 0, result;
  if (c.kind === "view") {
    let t = cpuSeconds();
    const prepared = await engine.prepareDisplayView(request, { gpu: "off" });
    prepare = cpuSeconds() - t;
    t = cpuSeconds();
    const w = now();
    result = await prepared.render(c.view(quick));
    return record(c, quick, prepare, cpuSeconds() - t, (now() - w) / 1000, { sampleCount: result.diagnostics.sampleCount, siteEvaluations: result.diagnostics.siteEvaluations,
      sceneLookups: result.diagnostics.sceneLookups });
  }
  const t = cpuSeconds(), w = now();
  result = await engine.simulateCapture(request);
  return record(c, quick, prepare, cpuSeconds() - t, (now() - w) / 1000, { providerEvaluationCount: result.diagnostics.providerEvaluationCount });
}

function record(c, quick, prepareCpuSeconds, cpuSeconds, elapsedSeconds, counts) {
  return { id: c.id, path: c.path, kind: c.kind, quick, prepareCpuSeconds, cpuSeconds, elapsedSeconds, counts };
}

/** The process's CPU time so far (user + system), seconds. */
export function defaultCpuSeconds() {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1e6;
}

/**
 * The runner's arguments: `--quick` (every case's quick form), `--case <id>` (repeatable; default every case), `--cpu-prof <dir>`
 * (each case's process writes a CPU profile there), `--out <file.json>` (the record), `--child` (internal: run one case in this
 * process). An unknown argument or case id throws with the list.
 */
export function parseArguments(argv) {
  const options = { quick: false, cases: [], cpuProfileDirectory: undefined, out: undefined, child: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined || v.startsWith("--")) throw new Error(a + " needs a value."); return v; };
    if (a === "--quick") options.quick = true;
    else if (a === "--child") options.child = true;
    else if (a === "--case") options.cases.push(value());
    else if (a === "--cpu-prof") options.cpuProfileDirectory = value();
    else if (a === "--out") options.out = value();
    else throw new Error("Unknown argument " + a + "; known: --quick, --case <id>, --cpu-prof <dir>, --out <file.json>.");
  }
  const known = PROFILE_CASES.map((c) => c.id);
  for (const id of options.cases) if (!known.includes(id)) throw new Error("Unknown case " + id + "; known: " + known.join(", ") + ".");
  if (options.cases.length === 0) options.cases = known;
  return options;
}

/** The line of a failed case's standard error that names the error, or its last non-empty line. */
export function errorLine(stderr) {
  const lines = String(stderr).split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => /^[A-Za-z]*Error\b/.test(l)) ?? lines.at(-1) ?? "no output";
}

/** One line per record: id, CPU s, elapsed s and the counts, for the runner's output. */
export function summaryLines(records) {
  return records.map((r) => r.status === "failed" ? `${r.id}: failed (${r.error})` :
    `${r.id}: ${r.cpuSeconds.toFixed(2)} CPU s, ${r.elapsedSeconds.toFixed(2)} s` + (r.prepareCpuSeconds ? ` (prepare ${r.prepareCpuSeconds.toFixed(2)} CPU s)` : "") +
    " " + JSON.stringify(r.counts));
}
