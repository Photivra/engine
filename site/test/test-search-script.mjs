// SPDX-License-Identifier: Apache-2.0
// The search filter's matching, ordering and set-up (site/assets/search.js; docs/design/engine-site.md, 6.3), and the
// Lighthouse check's runs for the search page (site/checks/lighthouse.mjs; #847).
import assert from "node:assert/strict";
import test from "node:test";
import { matches, rank, compare } from "../assets/search.js";

test("every term must occur, case ignored", () => {
  assert.equal(matches("calculatedepthoffield function optics/depth-of-field.ts", ["depth", "optics"]), true);
  assert.equal(matches("calculatedepthoffield function optics/depth-of-field.ts", ["depth", "sensor"]), false);
});

test("an exact name, then a prefix, then a word start inside a camel-case or hyphenated name, then any match", () => {
  assert.equal(rank("DepthOfField", "depthoffield"), 0);
  assert.equal(rank("DepthOfField", "depth"), 1);
  assert.equal(rank("calculateDepthOfField", "depth"), 2);
  assert.equal(rank("optics/depth-of-field.ts", "field"), 2);
  assert.equal(rank("calculateDepthOfField", "pthof"), 3);
});

test("ties: functions, classes, constants, types, then the name", () => {
  const rows = [{ rank: 2, kind: 3, name: "B" }, { rank: 2, kind: 0, name: "z" }, { rank: 1, kind: 3, name: "c" }, { rank: 2, kind: 0, name: "a" }];
  assert.deepEqual(rows.sort(compare).map((row) => row.name), ["c", "a", "z", "B"]);
});

// A minimal document with the elements, selectors and calls search.js uses, enough to run its set-up and filter in Node.
class Element {
  constructor(tagName, { className = "", attributes = {}, text = "" } = {}, children = []) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className, attributes, ownText: text, hidden: false, parentNode: null, childList: [], listeners: {} });
    this.append(...children);
  }
  get children() { return [...this.childList]; }
  get textContent() { return this.ownText + this.childList.map((child) => child.textContent).join(""); }
  set textContent(text) { this.ownText = text; this.childList = []; }
  append(...nodes) { for (const node of nodes) { node.remove(); node.parentNode = this; this.childList.push(node); } }
  replaceChildren(...nodes) { for (const child of this.childList) child.parentNode = null; this.childList = []; this.append(...nodes); }
  remove() { if (this.parentNode) this.parentNode.childList = this.parentNode.childList.filter((child) => child !== this); this.parentNode = null; }
  matches(selector) {
    const [, tag, className, attribute] = selector.match(/^([a-z0-9]*)(?:\.([a-z-]+))?(?:\[([a-z-]+)\])?$/u);
    return (!tag || this.tagName === tag.toUpperCase()) && (!className || this.className.split(" ").includes(className)) && (!attribute || attribute in this.attributes);
  }
  querySelectorAll(selector) { return this.childList.flatMap((child) => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
  dispatch(type) { for (const listener of this.listeners[type] ?? []) listener({ preventDefault() {} }); }
  focus() {}
}

const row = (name, what) => new Element("li", {}, [new Element("a", { text: name }), new Element("span", { className: "what", text: what })]);
const list = (kind, ...rows) => new Element("section", { attributes: { "data-list": kind } }, [new Element("h2", { text: kind }), new Element("ul", { className: "results" }, rows)]);

/** Loads a fresh copy of search.js on a page with a small index; `query` is the address's `q`. */
async function page(query, copy) {
  const field = new Element("input");
  field.form = new Element("form");
  const status = new Element("p");
  const notice = new Element("p");
  const exportsList = list("export", row("calculateDepthOfField", "Function · optics/depth-of-field.ts"), row("DepthOfField", "Type · optics/depth-of-field.ts"),
    row("calculateFieldOfView", "Function · camera/field-of-view.ts"));
  exportsList.childList.splice(1, 0, new Element("nav", {}, [new Element("ul", { className: "letters" }, [new Element("li", {}, [new Element("a", { text: "C" })])])]));
  exportsList.childList[1].parentNode = exportsList;
  const body = new Element("body", {}, [notice, list("task", row("Depth of field", "Task index · calculateDepthOfField")), exportsList,
    list("module", row("optics/depth-of-field.ts", "Module · 1 function and 1 type")), list("section", row("Depth of field", "Guide · Quick start"), row("Optics", "Guide · Quick start"))]);
  const reads = [];
  const document = {
    getElementById: (id) => ({ sq: field, "search-status": status, "noscript-note": notice.parentNode ? notice : null })[id] ?? null,
    querySelectorAll: (selector) => { reads.push(selector); return body.querySelectorAll(selector); },
    createElement: (tag) => new Element(tag)
  };
  const frames = [];
  const location = { href: `https://engine.example/search/${query ? `?q=${query}` : ""}`, get search() { return new URL(this.href).search; } };
  // The globals stay until the next page replaces them; the tests of this file run one after another.
  Object.assign(globalThis, { document, location, history: { replaceState: (_, __, url) => { location.href = String(url); } },
    requestAnimationFrame: (callback) => frames.push(callback), cancelAnimationFrame: () => {} });
  await import(`../assets/search.js?${copy}`);
  const type = (value) => {
    field.value = value;
    field.dispatch("input");
    frames.splice(0).forEach((callback) => callback());
  };
  const shown = (kind) => body.querySelectorAll("section").find((section) => section.attributes["data-list"] === kind).querySelectorAll("ul")
    .filter((ul) => !ul.hidden && ul.className.split(" ").includes("results")).flatMap((ul) => ul.querySelectorAll("li")).map((li) => li.querySelector("a").textContent);
  return { body, field, status, notice, reads, location, type, shown };
}

test("a page opened without a query reads no row until the first query (#847)", async () => {
  const opened = await page("", "load");
  assert.deepEqual(opened.reads, []);
  assert.equal(opened.notice.parentNode, opened.body, "the script leaves the no-script notice alone: <noscript> hides it (#875)");
  assert.equal(opened.body.querySelectorAll("button").length, 0, "no list is set up at load");
  opened.type("");
  assert.deepEqual(opened.reads, [], "an empty query reads no row");
  assert.equal(opened.status.textContent, "");
  opened.type("depth");
  assert.deepEqual(opened.reads, ["section[data-list]"]);
  assert.equal(opened.status.textContent, "5 matches for “depth”: 1 task, 2 exports, 1 module and 1 guide section.");
  assert.deepEqual(opened.shown("export"), ["DepthOfField", "calculateDepthOfField"]);
  assert.deepEqual(opened.body.querySelectorAll("ul").filter((ul) => ul.className.split(" ").includes("results")).map((ul) => ul.className),
    Array(8).fill(0).map((_, i) => (i % 2 ? "results live" : "results")),
    "each list the script adds has the class live, so the index lists' content-visibility rule leaves it out (#847)");
  assert.equal(opened.location.search, "?q=depth");
  opened.type("calculateDepthOfField");
  assert.deepEqual(opened.reads, ["section[data-list]"], "the rows are read once");
  assert.equal(opened.status.textContent, "2 matches for “calculateDepthOfField”: 1 task and 1 export.");
  opened.type("zzqqxx");
  assert.equal(opened.status.textContent, "No matches for “zzqqxx”. Check the spelling, or browse the API index.");
  opened.type("");
  assert.equal(opened.status.textContent, "");
  assert.equal(opened.location.search, "");
  assert.deepEqual(opened.shown("export"), ["calculateDepthOfField", "DepthOfField", "calculateFieldOfView"], "the index is restored in its order");
});

test("the no-script notice is inside <noscript>, so a page with its script never lays it out (#875)", async () => {
  const { searchBody } = await import("../lib/search.mjs");
  const { readFileSync } = await import("node:fs");
  const text = JSON.parse(readFileSync(new URL("../site.config.json", import.meta.url), "utf8")).pages.search;
  const html = searchBody({ tasks: [], exports: [], modules: [], sections: [] }, text);
  assert.match(html, /<noscript><p id="noscript-note" class="note">Filtering as you type needs JavaScript, which is off\. [^<]*<\/p><\/noscript>/u);
  assert.equal(html.match(/noscript-note/gu).length, 1);
  assert.doesNotMatch(text.noScript, /not loaded/u, "the notice says only that JavaScript is off");
});

test("a page opened with a query filters at load, as when the query is typed", async () => {
  const opened = await page("depth", "query");
  assert.deepEqual(opened.reads, ["section[data-list]"]);
  assert.equal(opened.field.value, "depth");
  assert.equal(opened.status.textContent, "5 matches for “depth”: 1 task, 2 exports, 1 module and 1 guide section.");
  assert.deepEqual(opened.shown("export"), ["DepthOfField", "calculateDepthOfField"]);
});

test("the Lighthouse check scores /search/ over at least five runs and every other page over the runs asked for (#847)", async () => {
  const { runsFor } = await import("../checks/lighthouse.mjs");
  assert.equal(runsFor("/search/", 3), 5);
  assert.equal(runsFor("/search/", 7), 7);
  assert.equal(runsFor("/", 3), 3);
  assert.equal(runsFor("/api/", 1), 1);
});
