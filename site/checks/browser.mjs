// SPDX-License-Identifier: Apache-2.0
// The browser pass (docs/design/engine-site.md, section 15), in headless Chromium against the built site on 127.0.0.1:
//
// - every page: no request to another host, no cookie, no storage write, no console error or policy violation, no running
//   animation, no sideways scrolling at 320 px and 640 px wide (640 px is 1,280 px at 200 % zoom);
// - sampled pages (one per kind and the heaviest of each kind; every page with --all): axe-core's WCAG 2.0, 2.1 and 2.2 A
//   and AA rules with the reader's setting at light (the site has one theme, dark, and ignores the setting), the skip link as the first focusable element, a visible focus
//   outline on a link and a button;
// - phones (#824, #806): /install/ and the first guide section page at 360 and 390 px: the five site
//   links in one row, GitHub on the brand's row, 12 px or more under the search row and above the content, a breadcrumb
//   only on the nested page, each pre's edge at least 1.5:1 against the page and its text at least 4.5:1, the header's
//   Search button border at least 3:1 with an outline when focused; at 320 px the link row scrolls and the page does not;
//   section headings at least 4.5:1 against the page, and the numbers of numbered lists inside the screen, there and on the longest list of sections (a guide's contents);
//   at 320 px each header link focused by Tab shown in full with its outline, inside the viewport and the row and clear of
//   the row's end fade (#936);
// - print layout (#935): one documentation page of each kind, printed at 1056 and 1587 px, in one column with the article
//   as wide as the page allows;
// - tables (#850, #852), on every page with a table at 1280 and 375 px: no first-column code span or value (.v) on more
//   than one line box, no <wbr> in a value, other code broken only after a <wbr>, a space or a hyphen and only when over
//   24 characters, and no sideways scrolling; the probe's own passing and failing fixtures first;
// - the color patches figure (#851) at 1280 and 375 px: each code inside its cell and the picture, one key row per code,
//   and each "In this picture" value equal to the PNG's pixel at the patch's center (read through a canvas);
// - text weight (#853): on a guide page, body text with grayscale antialiasing and `.prose strong` at 700;
// - the search page with its script: a query gives the expected first result, count and status text, and the address
//   carries the query; an empty query after it restores the index; with the CPU slowed 4 times, no layout shift at 375 and
//   1280 px with no query (#875); a fresh load at #letter-s or #r-modules puts that heading at the top of the viewport; and
//   printing it, and a fresh load of /search/?q=lens at 375 and 1280 px, give as many pages and the same height (within
//   1 px) as with the lists' content-visibility rule turned off (#847). Each with a failing fixture.
//
//   node site/checks/browser.mjs [_site] [--all]
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import process from "node:process";
import { gzipSync } from "node:zlib";
import { launchChrome } from "./chrome.mjs";
import { serve } from "./serve.mjs";
import { pageKind } from "./budgets.mjs";
import { Findings, readPages } from "./lib.mjs";
import { NUMBER_WITH_UNIT } from "../lib/markdown.mjs";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** One page per kind plus the heaviest page of each kind (by gzip size of its HTML). */
export function samplePages(pages) {
  const byKind = new Map();
  for (const page of pages) {
    const kind = pageKind(page.url);
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push({ ...page, size: gzipSync(page.html).length });
  }
  const sample = new Set();
  for (const list of byKind.values()) {
    sample.add(list[0].url);
    sample.add(list.reduce((a, b) => (b.size > a.size ? b : a)).url);
  }
  return [...sample].sort();
}

/**
 * Measures the phone layout of the current page (#824) in the page: rgb() parsing and WCAG 2 contrast from computed styles.
 * The page's ground is the body's background; the header and pre have no other ground behind them.
 */
export const PHONE_PROBE = `(() => {
  const rgb = (value) => (value.match(/[\\d.]+/g) ?? []).slice(0, 4).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const box = (e) => e.getBoundingClientRect();
  const ground = getComputedStyle(document.body).backgroundColor;
  const header = document.querySelector("header.site"), bar = header.querySelector(".bar"), form = header.querySelector("form.search");
  const brand = header.querySelector(".brand"), items = [...header.querySelectorAll("nav.primary li")];
  const site = items.filter((li) => !li.classList.contains("out")), out = items.filter((li) => li.classList.contains("out"));
  const doc = document.querySelector("main .doc");
  const firstTop = Math.min(...[...doc.children].filter((e) => box(e).height > 0).map((e) => box(e.tagName === "ARTICLE" ? e.firstElementChild : e).top));
  const ul = header.querySelector("nav.primary ul");
  const button = form.querySelector("button"), bs = getComputedStyle(button);
  return {
    siteLinks: site.length, rows: new Set(site.map((li) => Math.round(box(li).top))).size,
    outOnBrandRow: out.length === 1 && Math.abs((box(out[0]).top + box(out[0]).bottom) / 2 - (box(brand).top + box(brand).bottom) / 2) < box(brand).height / 2,
    rowScroll: ul.scrollWidth - ul.clientWidth,
    underSearch: box(header).bottom - 1 - box(form).bottom, aboveContent: firstTop - box(header).bottom,
    crumbs: document.querySelectorAll("nav.crumbs").length,
    pre: [...document.querySelectorAll("main pre")].map((pre) => { const s = getComputedStyle(pre);
      const edge = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" ? s.borderTopColor : s.backgroundColor;
      return { cls: pre.className, edge: ratio(edge, ground), text: ratio(s.color, s.backgroundColor) }; }),
    buttonBorder: ratio(bs.borderTopColor, ground), buttonClass: button.className,
    heading: Math.min(Infinity, ...[...document.querySelectorAll("main h2, main h3")].filter((h) => box(h).height > 0).map((h) => ratio(getComputedStyle(h).color, ground))),
    markerLeft: Math.min(Infinity, ...[...document.querySelectorAll("main ol")].filter((ol) => getComputedStyle(ol).listStyleType === "decimal" && ol.children.length).map((ol) => {
      const li = ol.lastElementChild, s = getComputedStyle(li), c = document.createElement("canvas").getContext("2d");
      c.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily;
      return box(li).left - c.measureText((ol.start + ol.children.length - 1) + ". ").width; })),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  };
})()`;

/** The body's font smoothing and a `.prose strong` element's weight (#853). */
export const TEXT_WEIGHT_PROBE = `(() => ({ smoothing: getComputedStyle(document.body).webkitFontSmoothing,
  strong: getComputedStyle(document.querySelector(".prose strong")).fontWeight }))()`;

/**
 * The table pattern (#850, #852), check 1 of engine-site.md section 15, for every code span inside a table:
 * (i) a first-column code span and a `.v` (or a code span inside one) have one line box (getClientRects());
 * (ii) any other code span on more than one line box has more than 24 characters, and each line break falls at a <wbr>,
 *      after a space or after a hyphen: breaks are found by comparing the client rects of adjacent characters (a Range
 *      per character), and a break inside one text node after a character other than a space or "-" fails;
 * (iii) no `.v` contains a <wbr>; (iv) the page does not scroll sideways; (v) a number and its unit (or a number grouped by
 *      spaces, as markdown.mjs's NUMBER_WITH_UNIT reads them) sit on one line.
 */
export const TABLE_PROBE = `(() => {
  const failures = [];
  const lines = (element) => new Set([...element.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
  const name = (element) => JSON.stringify(element.textContent.slice(0, 60));
  for (const table of document.querySelectorAll("main table")) {
    const values = new Set([...table.querySelectorAll("tbody tr > :first-child code, .v, .v code")]);
    for (const element of values) if (lines(element) > 1) failures.push("a value breaks: " + name(element) + " (" + lines(element) + " lines)");
    for (const value of table.querySelectorAll(".v")) if (value.querySelector("wbr")) failures.push("a value holds a <wbr>: " + name(value));
    // A number and its unit, or a number grouped by spaces, on one line (markdown.mjs's pattern).
    const texts = document.createTreeWalker(table, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      for (const match of node.data.matchAll(new RegExp(${JSON.stringify(NUMBER_WITH_UNIT)}, "gu"))) {
        if (!/\\s/u.test(match[0])) continue;
        const top = (index) => { const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + 1); return range.getClientRects()[0]?.top; };
        const first = top(match.index), last = top(match.index + match[0].length - 1);
        if (first !== undefined && last !== undefined && last > first + 2) failures.push("a number and its unit break: " + JSON.stringify(match[0]));
      }
    }
    for (const code of table.querySelectorAll("code")) {
      if (values.has(code) || lines(code) < 2) continue;
      if (code.textContent.length <= 24) { failures.push("code of 24 characters or fewer breaks: " + name(code)); continue; }
      const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        let previous = null;
        for (let index = 0; index < node.data.length; index++) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          const rect = [...range.getClientRects()].find((r) => r.width > 0);
          // A collapsed space at a line's end has no box: it is the character the next box follows.
          if (!rect) { if (previous) previous.index = index; continue; }
          if (previous && rect.top > previous.top + 2 && !/[ -]/.test(node.data[previous.index])) {
            failures.push("code breaks inside a word: " + name(code) + " after " + JSON.stringify(node.data.slice(Math.max(0, previous.index - 8), previous.index + 1)));
          }
          previous = { top: rect.top, index };
        }
      }
    }
  }
  return { tables: document.querySelectorAll("main table").length, failures, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;

/**
 * Fixtures for TABLE_PROBE, run in the browser pass itself (the unit tests run before a browser is installed): the
 * passing page must give no failure, and each failing page the failure named beside it.
 */
export const TABLE_FIXTURES = (() => {
  const page = (cells) => `<!DOCTYPE html><html><head><style>table{width:6ch;font:16px monospace} .v{white-space:nowrap}</style></head><body><main><table><tbody>${cells}</tbody></table></main></body></html>`;
  return {
    pass: page(`<tr><th scope="row"><code class="v">image</code></th><td><code>result.<wbr>exposure.<wbr>settings.<wbr>fNumber</code> <code>a long code span with spaces only</code> <code>tabulated-expected-electrons</code> <span class="v">36 µm²</span></td></tr>`),
    fail: [
      [page(`<tr><td>x</td><td><code>fast: false and more</code></td></tr>`), "code of 24 characters or fewer breaks"],
      [page(`<tr><td>x</td><td><code style="overflow-wrap:anywhere">abcdefghijklmnopqrstuvwxyz0123</code></td></tr>`), "code breaks inside a word"],
      [page(`<tr><td>x</td><td><span class="v"><code>result.<wbr>value</code></span></td></tr>`), "a value holds a <wbr>"],
      [page(`<tr><td><code>first column name</code></td><td>x</td></tr>`), "a value breaks"],
      [page(`<tr><td>x</td><td>36 µm²</td></tr>`), "a number and its unit break"]
    ]
  };
})();

/**
 * The color patches figure (#851): every code over the picture lies inside its cell of the result's grid and inside the
 * picture; the key has one row per code; and each "In this picture" value equals the PNG's pixel at the patch's center,
 * read back in the browser through a canvas; and the key's summary shows a different marker open and closed.
 */
export const PATCHES_PROBE = `(async () => {
  const figure = document.querySelector("figure.example.patches");
  const img = figure.querySelector(".plate img");
  img.scrollIntoView();
  await img.decode();
  const ol = figure.querySelector("ol.chips");
  const columns = Number([...ol.classList].find((c) => /^c\\d+$/.test(c)).slice(1));
  const chips = [...ol.querySelectorAll("li")];
  const rows = Math.ceil(chips.length / columns);
  const key = [...figure.querySelectorAll("table.key tbody tr")].map((tr) => ({ code: tr.querySelector("th").textContent, picture: tr.cells[4].textContent }));
  const failures = [];
  if (key.length !== chips.length) failures.push(chips.length + " codes over the picture, " + key.length + " rows in the key");
  const box = img.getBoundingClientRect();
  const shown = getComputedStyle(ol).display !== "none";
  chips.forEach((li, index) => {
    if (!shown) return;
    const r = li.getBoundingClientRect();
    const column = index % columns, row = Math.floor(index / columns);
    const cell = { left: box.left + column * box.width / columns, right: box.left + (column + 1) * box.width / columns, top: box.top + row * box.height / rows, bottom: box.top + (row + 1) * box.height / rows };
    const inside = (outer) => r.left >= outer.left - 0.5 && r.right <= outer.right + 0.5 && r.top >= outer.top - 0.5 && r.bottom <= outer.bottom + 0.5;
    if (!inside(cell) || !inside(box)) failures.push("the code " + li.textContent + " is outside its cell or the picture");
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(img, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  key.forEach((patch, index) => {
    const column = index % columns, row = Math.floor(index / columns);
    const x = Math.floor((column + 0.5) * img.naturalWidth / columns), y = Math.floor((row + 0.5) * img.naturalHeight / rows);
    const at = (y * canvas.width + x) * 4;
    const [red, green, blue] = [data[at], data[at + 1], data[at + 2]];
    const hex = "#" + [red, green, blue].map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("");
    if (hex !== patch.picture) failures.push(patch.code + ": In this picture says " + patch.picture + ", the PNG has " + hex + " at (" + x + ", " + y + ")");
  });
  const details = figure.querySelector("details");
  if (details) {
    const marker = () => getComputedStyle(details.querySelector("summary"), "::before").content;
    const was = details.open;
    details.open = true; const open = marker();
    details.open = false; const closed = marker();
    details.open = was;
    if (open === "none" || closed === "none" || open === closed) failures.push("the patch key's summary shows no open and closed marker (open " + open + ", closed " + closed + ")");
  }
  return { codes: chips.length, shown, short: shown && getComputedStyle(chips[0].querySelector("span")).display === "none", failures };
})()`;

/**
 * Print (2.31.0): with print media emulated, every visible text in main is at least 4.5:1 on white, and
 * no element in main has a background other than white or none. A color is read by painting it over white on a canvas,
 * so a translucent color counts as it prints.
 */
export const PRINT_PROBE = `(() => {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  context.canvas.width = context.canvas.height = 1;
  const onWhite = (color) => { context.fillStyle = "#fff"; context.fillRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const luminance = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (rgb) => 1.05 / (luminance(rgb) + 0.05);
  const name = (element) => element.tagName.toLowerCase() + (element.className && typeof element.className === "string" ? "." + element.className.trim().split(/\\s+/).join(".") : "");
  const failures = new Map();
  const walker = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!node.textContent.trim() || !element.checkVisibility({ visibilityProperty: true })) continue;
    const contrast = ratio(onWhite(getComputedStyle(element).color));
    if (contrast < 4.5) failures.set("text " + name(element) + " at " + contrast.toFixed(2) + ":1 on white", true);
  }
  for (const element of document.querySelectorAll("main *")) {
    const style = getComputedStyle(element);
    if (style.backgroundImage !== "none" && !element.closest("svg")) failures.set("a background image on " + name(element), true);
    const [r, g, b] = onWhite(style.backgroundColor);
    if (r + g + b !== 765 && element.checkVisibility()) failures.set("a background " + style.backgroundColor + " on " + name(element), true);
  }
  return [...failures.keys()];
})()`;

/**
 * Print layout (#935): with print media emulated on paper wide enough for the screen's side columns (64rem or more), a
 * documentation page is one column and its article as wide as the page allows (the page's width inside its padding, or
 * the article's max-width when that is less). Before the fix the hidden side column kept its 15rem track and the article
 * printed in it.
 */
export const PRINT_LAYOUT_PROBE = `(() => {
  const doc = document.querySelector("main .doc"), article = doc?.querySelector(":scope > article");
  if (!doc || !article) return ["no documentation layout (main .doc > article)"];
  const failures = [], style = getComputedStyle(doc);
  const columns = style.gridTemplateColumns.trim().split(/\\s+/).length;
  if (columns !== 1) failures.push("the page is laid out in " + columns + " columns (" + style.gridTemplateColumns + ")");
  const inner = doc.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const max = parseFloat(getComputedStyle(article).maxWidth);
  const expected = Math.min(inner, Number.isNaN(max) ? Infinity : max), width = article.getBoundingClientRect().width;
  if (width < expected - 1) failures.push("the article is " + Math.round(width) + " px wide, not " + Math.round(expected) + " px");
  return failures;
})()`;

/**
 * The focused header link (#936), on the active element when it is a header link: the link and its outline (width plus
 * offset, when that reaches outside the link) inside the viewport, inside the link row's scrollport (the GitHub link at
 * the end of the brand row is positioned outside the row and is checked against the viewport only), and clear of the
 * row's end fade (its ::after, sticky at the row's right edge, or at the end of the row's content when scrolled to it).
 * Returns null when the active element is not a header link.
 */
export const HEADER_FOCUS_PROBE = `(() => {
  const link = document.activeElement;
  if (!link?.matches?.("header.site nav.primary a")) return null;
  const style = getComputedStyle(link), ul = link.closest("ul"), row = ul.getBoundingClientRect(), box = link.getBoundingClientRect();
  const grow = style.outlineStyle === "none" ? 0 : Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
  const left = box.left - grow, right = box.right + grow, view = document.documentElement.clientWidth;
  const name = JSON.stringify(link.textContent.trim()), at = " (" + left.toFixed(1) + " to " + right.toFixed(1) + " px";
  const failures = [];
  if (left < -0.5 || right > view + 0.5) failures.push(name + " with its outline is outside the viewport" + at + ", viewport " + view + " px)");
  if (link.closest("li.out")) return failures;
  const portLeft = row.left + ul.clientLeft, portRight = portLeft + ul.clientWidth;
  if (left < portLeft - 0.5 || right > portRight + 0.5) failures.push(name + " with its outline is clipped by the link row" + at + ", row shows " + portLeft.toFixed(1) + " to " + portRight.toFixed(1) + " px)");
  const after = getComputedStyle(ul, "::after");
  if (after.content !== "none" && after.display !== "none") {
    const fade = parseFloat(after.width), fadeLeft = Math.min(portLeft + ul.scrollWidth - fade - ul.scrollLeft, portRight - fade);
    if (right > fadeLeft + 0.5 && left < fadeLeft + fade) failures.push(name + " with its outline is under the row's end fade" + at + ", fade from " + fadeLeft.toFixed(1) + " px)");
  }
  return failures;
})()`;

const frames = (count) => `new Promise((resolve) => { let n = ${count}; const step = () => (--n <= 0 ? resolve(true) : requestAnimationFrame(step)); requestAnimationFrame(step); })`;

export async function checkBrowser(directory, { all = false, log = (line) => process.stdout.write(`${line}\n`) } = {}) {
  const findings = new Findings("Browser pass (browser.mjs)");
  const pages = readPages(directory);
  const sample = new Set(all ? pages.map((page) => page.url) : samplePages(pages));
  const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
  const server = await serve(directory);
  const chrome = await launchChrome();
  const session = await chrome.connect();
  let current = "";
  const started = Date.now();
  try {
    await session.send("Page.enable");
    await session.send("Network.enable");
    await session.send("Runtime.enable");
    await session.send("Log.enable");
    session.on("Network.requestWillBeSent", ({ request }) => {
      if (!request.url.startsWith(`${server.origin}/`) && !request.url.startsWith("data:") && request.url !== "about:blank") findings.fail(`${current}: a request to ${request.url}`);
    });
    session.on("Runtime.consoleAPICalled", ({ type, args }) => {
      if (type === "error" || type === "warning" || type === "assert") findings.fail(`${current}: console ${type}: ${args.map((arg) => arg.value ?? arg.description).join(" ")}`);
    });
    session.on("Runtime.exceptionThrown", ({ exceptionDetails }) => findings.fail(`${current}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`));
    session.on("Log.entryAdded", ({ entry }) => {
      if (entry.level === "error" || entry.level === "warning") findings.fail(`${current}: ${entry.source} ${entry.level}: ${entry.text}`);
    });
    const metrics = (width, height = 900) => session.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
    const scheme = (value) => session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }, { name: "prefers-reduced-motion", value: "reduce" }] });
    const noSidewaysScroll = async (width) => {
      await metrics(width);
      const overflow = await session.evaluate(`${frames(1)}.then(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)`);
      if (overflow > 0) findings.fail(`${current}: scrolls sideways by ${overflow} px at ${width} px wide`);
    };
    const addRule = (rule) => session.evaluate(`(() => { const sheet = document.styleSheets[document.styleSheets.length - 1]; sheet.insertRule(${JSON.stringify(rule)}, sheet.cssRules.length); return true; })()`);
    // The table probe's own fixtures (section 15: a passing and a failing fixture for each check).
    current = "table probe fixtures";
    const fixture = async (html) => {
      await metrics(1280);
      await session.navigate(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      return session.evaluate(TABLE_PROBE);
    };
    const passing = await fixture(TABLE_FIXTURES.pass);
    if (passing.failures.length) findings.fail(`the table probe fails its passing fixture: ${passing.failures.join("; ")}`);
    for (const [html, expected] of TABLE_FIXTURES.fail) {
      const result = await fixture(html);
      if (!result.failures.some((failure) => failure.startsWith(expected))) findings.fail(`the table probe misses "${expected}" in its failing fixture (${JSON.stringify(result.failures)})`);
    }
    let axeRuns = 0;
    for (const page of pages) {
      current = page.url;
      await scheme("light");
      await metrics(1280);
      await session.navigate(`${server.origin}${page.url}`);
      // One theme (2.31.0): the page is dark even when the reader's setting is light.
      const ground = await session.evaluate(`getComputedStyle(document.body).backgroundColor`);
      if (ground !== "rgb(17, 17, 19)") findings.fail(`${current}: the page ground is ${ground} with the reader's setting at light, not the dark theme's rgb(17, 17, 19)`);
      const state = await session.evaluate(`({ storage: localStorage.length + sessionStorage.length, animations: document.getAnimations().length,
        transitions: [...document.querySelectorAll("*")].filter((element) => { const style = getComputedStyle(element); return style.transitionDuration.split(",").some((d) => parseFloat(d) > 0) && style.transitionProperty !== "none"; }).length })`);
      if (state.storage) findings.fail(`${current}: wrote to storage`);
      if (state.animations) findings.fail(`${current}: ${state.animations} running animation(s)`);
      if (state.transitions) findings.fail(`${current}: ${state.transitions} element(s) with a transition`);
      const { cookies } = await session.send("Network.getCookies", { urls: [server.origin] });
      if (cookies.length) findings.fail(`${current}: set ${cookies.length} cookie(s)`);
      await noSidewaysScroll(320);
      await noSidewaysScroll(640);
      if (page.html.includes("<table")) {
        for (const width of [1280, 375]) {
          await metrics(width);
          await session.evaluate(`document.fonts.ready.then(() => ${frames(1)})`);
          const tables = await session.evaluate(TABLE_PROBE);
          for (const item of tables.failures) findings.fail(`${current} (${width} px): ${item}`);
          if (tables.overflow > 0) findings.fail(`${current} (${width} px): scrolls sideways by ${tables.overflow} px`);
        }
      }
      if (!sample.has(page.url)) continue;
      // Keyboard: the skip link first, a visible outline on a link and on a button.
      await metrics(1280);
      await session.navigate(`${server.origin}${page.url}`);
      const press = async () => {
        await session.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        await session.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      };
      const focused = () => session.evaluate(`(() => { const e = document.activeElement; const s = getComputedStyle(e);
        return { tag: e.tagName, cls: e.className, href: e.getAttribute("href"), outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2 }; })()`);
      await press();
      const first = await focused();
      if (first.tag !== "A" || first.cls !== "skip" || first.href !== "#main") findings.fail(`${current}: the first focusable element is not the skip link (${JSON.stringify(first)})`);
      if (!first.outline) findings.fail(`${current}: the focused skip link has no visible outline`);
      let button;
      for (let index = 0; index < 40 && !button; index++) {
        await press();
        const element = await focused();
        if (element.tag === "BUTTON") button = element;
      }
      if (!button) findings.fail(`${current}: no button reached by keyboard`);
      else if (!button.outline) findings.fail(`${current}: a focused button has no visible outline`);
      // axe-core at 1,280 px and at a phone's 360 px (#824). One theme, so one color-scheme setting.
      for (const [value, width] of [["light", 1280], ["light", 360]]) {
        await scheme(value);
        await metrics(width);
        await session.navigate(`${server.origin}${page.url}`);
        await session.evaluate(`${axeSource}\ntrue`);
        const result = await session.evaluate(`axe.run(document, { runOnly: { type: "tag", values: ${JSON.stringify(AXE_TAGS)} }, resultTypes: ["violations"] })
          .then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) })))`);
        axeRuns++;
        for (const violation of result) findings.fail(`${current} (${value}, ${width} px): axe ${violation.id} (${violation.impact}): ${violation.help} at ${violation.nodes.join("; ")}`);
      }
    }
    // Phones (#824, #806).
    const nested = pages.find((page) => pageKind(page.url) === "guide-section" && page.html.includes("<pre class=\"code\""))?.url;
    const tab = async () => {
      await session.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await session.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    };
    const contents = pages.filter((page) => pageKind(page.url) === "guide-contents").sort((a, b) => b.html.split("<li").length - a.html.split("<li").length)[0]?.url;
    for (const url of ["/install/", nested, contents]) {
      current = url;
      for (const value of ["light"]) {
        await scheme(value);
        for (const width of [360, 390]) {
          await metrics(width, 844);
          await session.navigate(`${server.origin}${url}`);
          await session.evaluate(`document.fonts.ready.then(() => ${frames(2)})`);
          const p = await session.evaluate(PHONE_PROBE);
          const where = `${url} (${width} px, ${value})`;
          if (p.siteLinks !== 5 || p.rows !== 1) findings.fail(`${where}: ${p.siteLinks} site links on ${p.rows} rows, not five on one`);
          if (!p.outOnBrandRow) findings.fail(`${where}: the GitHub link is not on the brand's row`);
          if (p.rowScroll > 0) findings.fail(`${where}: the link row scrolls by ${p.rowScroll} px`);
          if (p.underSearch < 12) findings.fail(`${where}: ${p.underSearch} px under the search row`);
          if (p.aboveContent < 12) findings.fail(`${where}: ${p.aboveContent} px above the content`);
          if (p.crumbs !== (url === "/install/" ? 0 : 1)) findings.fail(`${where}: ${p.crumbs} breadcrumb(s)`);
          for (const pre of p.pre) {
            if (pre.edge < 1.5) findings.fail(`${where}: pre.${pre.cls} edge ${pre.edge.toFixed(2)}:1 against the page`);
            if (pre.text < 4.5) findings.fail(`${where}: pre.${pre.cls} text ${pre.text.toFixed(2)}:1`);
          }
          if (!p.pre.length && url !== contents) findings.fail(`${where}: no pre to check`);
          if (p.heading < 4.5) findings.fail(`${where}: a section heading is ${p.heading.toFixed(2)}:1 against the page`);
          if (p.markerLeft < 0) findings.fail(`${where}: a list number starts ${-p.markerLeft} px left of the screen`);
          if (p.buttonBorder < 3 || p.buttonClass !== "quiet") findings.fail(`${where}: the Search button (${p.buttonClass}) border is ${p.buttonBorder.toFixed(2)}:1`);
          if (p.overflow > 0) findings.fail(`${where}: scrolls sideways by ${p.overflow} px`);
          // Reached by keyboard, so :focus-visible applies as it does for a reader.
          let focus = false;
          for (let index = 0; index < 20; index++) {
            await tab();
            const state = await session.evaluate(`(() => { const e = document.activeElement; if (!e.matches("header form.search button")) return null;
              const s = getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; })()`);
            if (state !== null) { focus = state; break; }
          }
          if (!focus) findings.fail(`${where}: the focused Search button has no outline`);
        }
        await metrics(320, 844);
        await session.navigate(`${server.origin}${url}`);
        await session.evaluate(`document.fonts.ready.then(() => ${frames(2)})`);
        const narrow = await session.evaluate(PHONE_PROBE);
        if (narrow.rows !== 1 || narrow.rowScroll <= 0) findings.fail(`${url} (320 px, ${value}): the link row does not scroll in one row (${narrow.rows} rows, ${narrow.rowScroll} px)`);
        if (narrow.overflow > 0) findings.fail(`${url} (320 px, ${value}): the page scrolls sideways by ${narrow.overflow} px`);
        // Keyboard at 320 px (#936): each header link, focused by Tab, is shown in full with its outline.
        const reached = new Set();
        for (let index = 0; index < 20; index++) {
          await tab();
          const state = await session.evaluate(`${frames(2)}.then(() => ({ text: document.activeElement.textContent.trim(),
            search: document.activeElement.matches("header form.search *"), failures: ${HEADER_FOCUS_PROBE} }))`);
          if (state.search) break;
          if (state.failures === null) continue;
          reached.add(state.text);
          for (const failure of state.failures) findings.fail(`${url} (320 px, ${value}): ${failure}`);
        }
        if (reached.size !== 6) findings.fail(`${url} (320 px, ${value}): Tab reached ${reached.size} header links, not 6 (${[...reached].join(", ")})`);
      }
    }
    // The header focus probe's failing fixture: Releases focused without scrolling the row (and without the row's snap),
    // so it sits under the fade and past the row's end.
    current = "header focus probe fixture";
    await metrics(320, 844);
    await session.navigate(`${server.origin}/install/`);
    await addRule("nav.primary ul { scroll-snap-type: none !important; }");
    const hidden = await session.evaluate(`document.fonts.ready.then(() => ${frames(1)}).then(() => {
      const ul = document.querySelector("header.site nav.primary ul"); ul.scrollLeft = 0;
      [...ul.querySelectorAll("li:not(.out) a")].at(-1).focus({ preventScroll: true, focusVisible: true }); ul.scrollLeft = 0;
      return ${HEADER_FOCUS_PROBE}; })`);
    if (!hidden?.some((f) => f.includes("under the row's end fade")) || !hidden.some((f) => f.includes("clipped by the link row"))) {
      findings.fail(`the header focus probe misses a link under the fade and past the row's end (${JSON.stringify(hidden)})`);
    }

    // The color patches figure (#851), at 1280 and 375 px.
    for (const page of pages.filter((p) => p.html.includes("<figure class=\"example patches\">"))) {
      current = page.url;
      for (const width of [1280, 375]) {
        await scheme("light");
        await metrics(width);
        await session.navigate(`${server.origin}${page.url}`);
        await session.evaluate(`document.fonts.ready.then(() => ${frames(1)})`);
        const result = await session.evaluate(PATCHES_PROBE);
        for (const failure of result.failures) findings.fail(`${current} (${width} px): ${failure}`);
        if (!result.shown) findings.fail(`${current} (${width} px): the codes over the picture are hidden`);
      }
      // Its failing fixture: the same page with one key value changed, one code too many and no summary marker.
      await session.evaluate(`(() => { const figure = document.querySelector("figure.example.patches");
        figure.querySelector("table.key tbody tr").cells[4].querySelector("code").textContent = "#010203";
        figure.querySelector("ol.chips").append(figure.querySelector("ol.chips li").cloneNode(true));
        const sheet = document.styleSheets[document.styleSheets.length - 1];
        sheet.insertRule("figure.example summary::before { content: none !important }", sheet.cssRules.length); return true; })()`);
      const broken = await session.evaluate(PATCHES_PROBE);
      const caught = ["In this picture says #010203", "rows in the key", "no open and closed marker"].every((text) => broken.failures.some((f) => f.includes(text)));
      if (!caught) {
        findings.fail(`${current}: the patches probe misses a changed key value, an extra code or a missing summary marker (${JSON.stringify(broken.failures)})`);
      }
    }

    // Swatches in forced colors (#851): the fill stays the hex value, the edge becomes CanvasText.
    const swatched = pages.find((p) => p.html.includes("<svg class=\"sw\""));
    if (!swatched) findings.fail("no page with a swatch to check forced colors on");
    else {
      current = swatched.url;
      await metrics(1280);
      await session.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }, { name: "prefers-reduced-motion", value: "reduce" }] });
      await session.navigate(`${server.origin}${swatched.url}`);
      const forcedProbe = `(() => { const probe = document.createElement("span"); probe.style.color = "CanvasText"; document.body.append(probe);
        const canvasText = getComputedStyle(probe).color; probe.remove();
        const hex = (rgb) => "#" + (rgb.match(/\\d+/g) ?? []).slice(0, 3).map((v) => Number(v).toString(16).padStart(2, "0").toUpperCase()).join("");
        const failures = [];
        if (!matchMedia("(forced-colors: active)").matches) failures.push("forced colors could not be emulated");
        for (const svg of document.querySelectorAll("svg.sw")) {
          const fill = svg.querySelector("[fill]").getAttribute("fill").toUpperCase(), shown = getComputedStyle(svg.querySelector("[fill]")).fill, edge = getComputedStyle(svg).borderTopColor;
          if (hex(shown) !== fill) failures.push("a swatch shows " + shown + ", not its fill " + fill);
          if (edge !== canvasText) failures.push("a swatch edge is " + edge + ", not CanvasText (" + canvasText + ")");
        }
        return [...new Set(failures)]; })()`;
      for (const failure of await session.evaluate(forcedProbe)) findings.fail(`${current} (forced colors): ${failure}`);
      // Its failing fixture: a swatch edge that is not a system color.
      await session.evaluate(`(() => { const sheet = document.styleSheets[document.styleSheets.length - 1];
        sheet.insertRule("svg.sw { border-color: #FF0000 !important }", sheet.cssRules.length); return true; })()`);
      if (!(await session.evaluate(forcedProbe)).some((f) => f.includes("not CanvasText"))) findings.fail(`${current}: the forced-colors probe misses a swatch edge that is not CanvasText`);
      await scheme("light");
    }

    // Print (2.31.0): black on white on a guide page with a table, a pinned column and the patches figure.
    current = "/guides/color-patches/";
    await metrics(1280);
    await session.send("Emulation.setEmulatedMedia", { media: "print", features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await session.navigate(`${server.origin}${current}`);
    for (const failure of await session.evaluate(PRINT_PROBE)) findings.fail(`${current} (print): ${failure}`);
    // Its failing fixture: a gray paragraph and a dark pinned cell.
    await session.evaluate(`(() => { const sheet = document.styleSheets[document.styleSheets.length - 1];
      sheet.insertRule("main p { color: #999 !important }", sheet.cssRules.length);
      sheet.insertRule(".prose table.pin tbody th { background: #111113 !important }", sheet.cssRules.length); return true; })()`);
    const smudged = await session.evaluate(PRINT_PROBE);
    if (!smudged.some((f) => f.startsWith("text p")) || !smudged.some((f) => f.includes("rgb(17, 17, 19)"))) findings.fail(`${current}: the print probe misses gray text or a dark pinned cell (${JSON.stringify(smudged)})`);
    // Print layout (#935): one documentation page of each kind at a printable width of 64rem and more (1056 px is US
    // Letter landscape without margins, 1587 px A3 landscape, over 80rem), one column with the article as wide as the page
    // allows.
    const documented = [...new Map(pages.filter((page) => /<div class="wrap doc[" ]/u.test(page.html)).map((page) => [pageKind(page.url), page.url])).values()].sort();
    if (!documented.length) findings.fail("no documentation page to check the print layout on");
    for (const url of documented) {
      current = url;
      await session.navigate(`${server.origin}${url}`);
      for (const width of [1056, 1587]) {
        await metrics(width);
        for (const failure of await session.evaluate(`${frames(1)}.then(() => ${PRINT_LAYOUT_PROBE})`)) findings.fail(`${url} (print, ${width} px): ${failure}`);
      }
    }
    // Its failing fixture: the screen's two-column grid kept in print.
    await addRule(".doc { grid-template-columns: 15rem minmax(0, 1fr) !important; }");
    const narrowPrint = await session.evaluate(`${frames(1)}.then(() => ${PRINT_LAYOUT_PROBE})`);
    if (!narrowPrint.some((f) => f.includes("2 columns")) || !narrowPrint.some((f) => f.startsWith("the article is"))) findings.fail(`the print layout probe misses a two-column print (${JSON.stringify(narrowPrint)})`);
    await session.send("Emulation.setEmulatedMedia", { media: "", features: [] });
    await scheme("light");

    // Text weight (#853): grayscale antialiasing on screens and strong at 700, on a guide page with emphasis.
    const emphasis = pages.find((page) => pageKind(page.url) === "guide" && /<article[^>]*class="prose"[\s\S]*<strong>/u.test(page.html))?.url;
    if (!emphasis) findings.fail("no guide page with a strong element to check the text weight on");
    else {
      current = emphasis;
      await scheme("light");
      await metrics(1280);
      await session.navigate(`${server.origin}${emphasis}`);
      const weight = await session.evaluate(TEXT_WEIGHT_PROBE);
      if (weight.smoothing !== "antialiased") findings.fail(`${emphasis}: body text smoothing is ${weight.smoothing}, not antialiased`);
      if (weight.strong !== "700") findings.fail(`${emphasis}: .prose strong has weight ${weight.strong}, not 700`);
    }

    // Search with its script.
    current = "/search/";
    await scheme("light");
    await metrics(1280);
    await session.navigate(`${server.origin}/search/?q=depth`);
    await session.evaluate(frames(2));
    const search = await session.evaluate(`({ status: document.getElementById("search-status").textContent, notice: !!document.getElementById("noscript-note"),
      first: document.querySelector('section[data-list="export"] ul.results:not([hidden]) li a')?.textContent, address: location.search,
      visible: [...document.querySelectorAll('section[data-list="export"] li')].filter((li) => li.offsetParent !== null).length })`);
    if (!/^\d+ matches for “depth”: 1 task, \d+ exports, 1 module and \d+ guide sections\.$/u.test(search.status)) findings.fail(`/search/?q=depth: status "${search.status}"`);
    if (search.first !== "DepthOfField") findings.fail(`/search/?q=depth: the first export is ${search.first}, not DepthOfField`);
    if (search.notice) findings.fail("/search/: the no-script notice is in the document with the script (it belongs inside <noscript>)");
    if (search.address !== "?q=depth") findings.fail(`/search/: the address carries ${search.address}`);
    const typed = await session.evaluate(`(() => { const field = document.getElementById("sq"); field.value = "calculateDepthOfField"; field.dispatchEvent(new Event("input"));
      return ${frames(3)}.then(() => ({ status: document.getElementById("search-status").textContent, address: location.search,
        first: document.querySelector('section[data-list="export"] ul.results:not([hidden]) li a')?.textContent })); })()`);
    if (typed.first !== "calculateDepthOfField" || !/^\d+ matches for “calculateDepthOfField”: \d+ tasks? and 2 exports\.$/u.test(typed.status) || typed.address !== "?q=calculateDepthOfField") {
      findings.fail(`/search/: typing an exact name gives ${JSON.stringify(typed)}`);
    }
    const none = await session.evaluate(`(() => { const field = document.getElementById("sq"); field.value = "zzqqxx"; field.dispatchEvent(new Event("input"));
      return ${frames(3)}.then(() => document.getElementById("search-status").textContent); })()`);
    if (!none.startsWith("No matches for “zzqqxx”")) findings.fail(`/search/: no-match status "${none}"`);
    const cleared = await session.evaluate(`(() => { const field = document.getElementById("sq"); field.value = ""; field.dispatchEvent(new Event("input"));
      return ${frames(3)}.then(() => ({ rows: [...document.querySelectorAll('section[data-list="export"] li')].filter((li) => li.offsetParent !== null && li.querySelector(".what")).length, address: location.search })); })()`);
    if (cleared.address !== "" || cleared.rows < 2000) findings.fail(`/search/: clearing the query does not restore the index (${JSON.stringify(cleared)})`);

    // Layout shift (#875): /search/ with no query, the CPU slowed 4 times, at 375 and 1280 px: no shift at all.
    current = "/search/ (layout shift)";
    const observer = await session.send("Page.addScriptToEvaluateOnNewDocument", { source: `globalThis.__shifts = [];
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) globalThis.__shifts.push(entry.value.toFixed(4) + " " + entry.sources
        .map((source) => (source.node?.nodeName ?? "?") + (source.node?.id ? "#" + source.node.id : "") + " y" + Math.round(source.previousRect.y) + "->" + Math.round(source.currentRect.y)).join(", ")); })
        .observe({ type: "layout-shift", buffered: true });` });
    const shifts = `${frames(3)}.then(() => new Promise((resolve) => setTimeout(resolve, 500))).then(() => globalThis.__shifts)`;
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    try {
      for (const width of [375, 1280]) {
        await metrics(width);
        await session.navigate(`${server.origin}/search/`);
        const seen = await session.evaluate(shifts);
        if (!Array.isArray(seen) || seen.length) findings.fail(`/search/ at ${width} px, CPU slowed 4 times: layout shift ${JSON.stringify(seen)}`);
      }
      // Its failing fixture: a paragraph inserted above the lists after the page has painted.
      await session.evaluate(`(() => { document.querySelector(".searchpage h1").after(Object.assign(document.createElement("p"), { textContent: "A line above the lists." })); return true; })()`);
      if (!(await session.evaluate(shifts))?.length) findings.fail("/search/: the layout-shift probe misses a paragraph inserted above the lists");
    } finally {
      await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await session.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: observer.identifier });
    }

    // Anchors (#847): a fresh load at a list's heading puts it at the top of the viewport, with the lists above it not laid out.
    current = "/search/ (anchors)";
    const headingTop = (id) => session.evaluate(`${frames(3)}.then(() => document.getElementById(${JSON.stringify(id)}).getBoundingClientRect().top)`);
    for (const width of [375, 1280]) {
      for (const id of ["letter-s", "r-modules"]) {
        await metrics(width);
        await session.navigate("about:blank");
        await session.navigate(`${server.origin}/search/#${id}`);
        const top = await headingTop(id);
        if (typeof top !== "number" || Math.abs(top) > 1) findings.fail(`/search/#${id} at ${width} px: the heading is ${top} px from the top of the viewport`);
      }
    }
    // Its failing fixture: the same heading scrolled 120 px off the top.
    await session.evaluate("(() => { scrollBy(0, 120); return true; })()");
    if (Math.abs(await headingTop("r-modules")) <= 1) findings.fail("/search/: the anchor probe misses a heading 120 px off the top of the viewport");

    const ruleOff = ".searchpage ul.results { content-visibility: visible !important; contain-intrinsic-size: none !important; }";

    // Filtered height (#847): only the index lists skip their layout, so a fresh load with a query is as tall as with the
    // lists' content-visibility rule turned off, within 1 px.
    current = "/search/?q=lens (height)";
    const filteredHeight = async (width, fixture) => {
      await metrics(width);
      await session.navigate("about:blank");
      await session.navigate(`${server.origin}/search/?q=lens`);
      if (fixture) await addRule(fixture);
      const ruled = await session.evaluate(`${frames(3)}.then(() => document.documentElement.scrollHeight)`);
      await addRule(ruleOff);
      const unruled = await session.evaluate(`${frames(3)}.then(() => document.documentElement.scrollHeight)`);
      return { ruled, unruled, equal: typeof ruled === "number" && typeof unruled === "number" && Math.abs(ruled - unruled) <= 1 };
    };
    for (const width of [375, 1280]) {
      const height = await filteredHeight(width);
      if (!height.equal) findings.fail(`/search/?q=lens at ${width} px: ${height.ruled} px tall, ${height.unruled} px with the lists' content-visibility rule turned off`);
      else findings.note(`/search/?q=lens at ${width} px: ${height.ruled} px tall both ways`);
    }
    // Its failing fixture: the shown lists given the index lists' rule.
    if ((await filteredHeight(375, ".searchpage ul.results:not([hidden]) { content-visibility: auto; contain-intrinsic-size: auto 8000px; }")).equal) {
      findings.fail("/search/: the filtered-height probe misses shown lists that are not laid out");
    }

    // Print (#847): as many pages with the lists' content-visibility rule as with it turned off.
    current = "/search/ (print)";
    await metrics(1280);
    await session.navigate(`${server.origin}/search/`);
    const pdfPages = async () => {
      const { data } = await session.send("Page.printToPDF", {});
      return Buffer.from(data, "base64").toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/gu)?.length ?? 0;
    };
    const printed = await pdfPages();
    await addRule(ruleOff);
    const unruled = await pdfPages();
    if (printed !== unruled || printed < 2) findings.fail(`/search/: ${printed} pages printed, ${unruled} with the lists' content-visibility rule turned off`);
    // Its failing fixture: lists that skip their content in print.
    await addRule(".searchpage ul.results { content-visibility: hidden !important; contain-intrinsic-size: auto 10px !important; }");
    const skipped = await pdfPages();
    if (skipped === unruled) findings.fail(`/search/: the print page count misses lists that skip their content (${skipped} pages both ways)`);
    findings.note(`/search/ printed on ${printed} pages (${skipped} with the lists' content skipped)`);
    findings.note(`${pages.length} pages loaded; axe on ${sample.size} pages at two widths, one color scheme (${axeRuns} runs); ${Math.round((Date.now() - started) / 1000)} s`);
  } finally {
    session.close();
    await chrome.close();
    await server.close();
  }
  log(`Requests served: ${server.requests.length}`);
  return findings;
}

export async function main(directory = "_site", all = false) {
  (await checkBrowser(directory, { all })).report();
}

if (import.meta.url === `file://${process.argv[1]}`) await main(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "_site", process.argv.includes("--all"));
