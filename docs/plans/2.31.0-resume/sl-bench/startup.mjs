// #847: the search script's main-thread time at load (from a Chromium trace) and the first keystroke's event duration
// (Event Timing), before and after, alternating, at one CPU throttling rate.
//   node startup.mjs <beforeDir> <afterDir> <rate> <runs> <out.jsonl>
import { appendFileSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { loadavg } from "node:os";
import { pathToFileURL } from "node:url";

const require = createRequire("/home/user/wt/sl/package.json");
const { chromium } = require("playwright");
const { serve } = await import(pathToFileURL("/home/user/wt/sl/site/checks/serve.mjs"));
const [beforeDir, afterDir, rateText, runsText, out] = process.argv.slice(2);
const rate = Number(rateText);
const servers = { before: await serve(beforeDir), after: await serve(afterDir) };
const browser = await chromium.launch();
const traceFile = `${out}.trace.json`;

/** Union length in ms of [ts, ts + dur] intervals (µs). */
function union(intervals) {
  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0, end = -Infinity;
  for (const [start, stop] of intervals) {
    if (stop <= end) continue;
    total += stop - Math.max(start, end);
    end = stop;
  }
  return total / 1000;
}

try {
  for (let run = 0; run < Number(runsText); run++) {
    for (const tree of run % 2 === 0 ? ["before", "after"] : ["after", "before"]) {
      const load1 = Number(loadavg()[0].toFixed(2));
      const page = await browser.newPage({ viewport: { width: 412, height: 823 } });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      await page.addInitScript(() => {
        globalThis.__events = [];
        new PerformanceObserver((list) => { for (const entry of list.getEntries()) globalThis.__events.push({ name: entry.name, duration: entry.duration }); })
          .observe({ type: "event", durationThreshold: 16, buffered: true });
      });
      await browser.startTracing(page, { path: traceFile, categories: ["devtools.timeline", "v8.execute", "disabled-by-default-devtools.timeline"] });
      await page.goto(`${servers[tree].origin}/search/`, { waitUntil: "load" });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await browser.stopTracing();
      const events = JSON.parse(readFileSync(traceFile, "utf8")).traceEvents;
      const scriptIntervals = events.filter((event) => event.ph === "X" && ["EvaluateScript", "v8.evaluateModule", "v8.compileModule", "FunctionCall", "v8.compile"].includes(event.name)
        && /search\.[0-9a-f]+\.js/u.test(JSON.stringify(event.args ?? {}))).map((event) => [event.ts, event.ts + event.dur]);
      const loadScriptMs = union(scriptIntervals);
      await page.focus("#sq");
      await page.keyboard.press("d");
      await page.waitForFunction(() => document.getElementById("search-status").textContent !== "");
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)))));
      const first = await page.evaluate(() => Math.max(0, ...globalThis.__events.filter((e) => ["keydown", "keypress", "keyup", "input"].includes(e.name)).map((e) => e.duration)));
      const status1 = await page.evaluate(() => document.getElementById("search-status").textContent);
      await page.evaluate(() => { globalThis.__events = []; });
      await page.keyboard.press("e");
      await page.waitForFunction(() => /“de”/u.test(document.getElementById("search-status").textContent));
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)))));
      const second = await page.evaluate(() => Math.max(0, ...globalThis.__events.filter((e) => ["keydown", "keypress", "keyup", "input"].includes(e.name)).map((e) => e.duration)));
      const row = { tree, rate, run, load1, loadScriptMs: Number(loadScriptMs.toFixed(1)), firstKeyMs: first, secondKeyMs: second, status1 };
      appendFileSync(out, `${JSON.stringify(row)}\n`);
      console.log(JSON.stringify(row));
      await page.close();
    }
  }
} finally {
  rmSync(traceFile, { force: true });
  await browser.close();
  await servers.before.close();
  await servers.after.close();
}
