// Lighthouse series on /search/ for #847: alternates two built sites (before, after) run by run at one CPU slowdown.
//   node lh-series.mjs <beforeDir> <afterDir> <multiplier> <runs> <out.jsonl>
import { appendFileSync } from "node:fs";
import { loadavg } from "node:os";
import { pathToFileURL } from "node:url";

const SITE = "/home/user/wt/sl/site";
const { default: lighthouse } = await import(pathToFileURL(`${SITE}/node_modules/lighthouse/core/index.js`));
const { launchChrome } = await import(pathToFileURL(`${SITE}/checks/chrome.mjs`));
const { serve } = await import(pathToFileURL(`${SITE}/checks/serve.mjs`));
const Lantern = await import(pathToFileURL(`${SITE}/node_modules/lighthouse/core/lib/lantern/lantern.js`));
const DEFAULT = Lantern.Simulation.Constants.throttling.mobileSlow4G;

const [beforeDir, afterDir, multiplierText, runsText, out] = process.argv.slice(2);
const multiplier = Number(multiplierText);
const runs = Number(runsText);
const servers = { before: await serve(beforeDir), after: await serve(afterDir) };
const chrome = await launchChrome();
try {
  for (let run = 0; run < runs; run++) {
    const order = run % 2 === 0 ? ["before", "after"] : ["after", "before"];
    for (const tree of order) {
      const load = loadavg()[0];
      const { lhr } = await lighthouse(`${servers[tree].origin}/search/`, { port: chrome.port, output: "json", logLevel: "error", onlyCategories: ["performance"] },
        { extends: "lighthouse:default", settings: { throttling: { ...DEFAULT, cpuSlowdownMultiplier: DEFAULT.cpuSlowdownMultiplier * multiplier } } });
      const a = lhr.audits;
      const boot = a["bootup-time"].details?.items?.find((item) => /search\..*\.js/u.test(item.url));
      const breakdown = Object.fromEntries((a["mainthread-work-breakdown"].details?.items ?? []).map((item) => [item.group, Math.round(item.duration)]));
      const row = {
        tree, multiplier, cpuSlowdown: lhr.configSettings.throttling.cpuSlowdownMultiplier, run, load1: Number(load.toFixed(2)), benchmarkIndex: lhr.environment.benchmarkIndex,
        performance: Math.round(lhr.categories.performance.score * 100),
        tbtMs: Math.round(a["total-blocking-time"].numericValue), tbtScore: Math.round(a["total-blocking-time"].score * 100),
        fcpMs: Math.round(a["first-contentful-paint"].numericValue), lcpMs: Math.round(a["largest-contentful-paint"].numericValue),
        siMs: Math.round(a["speed-index"].numericValue), cls: a["cumulative-layout-shift"].numericValue,
        maxFidMs: Math.round(a["max-potential-fid"].numericValue),
        scriptMs: boot ? Math.round(boot.scripting) : 0, scriptParseMs: boot ? Math.round(boot.scriptParseCompile) : 0,
        breakdown, runtimeError: lhr.runtimeError?.code ?? null
      };
      appendFileSync(out, `${JSON.stringify(row)}\n`);
      console.log(JSON.stringify(row));
    }
  }
} finally {
  await chrome.close();
  await servers.before.close();
  await servers.after.close();
}
