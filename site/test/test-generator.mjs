// SPDX-License-Identifier: Apache-2.0
// Unit tests of the site generator (node --test site/test/*.mjs). They read the repository's real sources.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { headings } from "../../scripts/lib/anchors.mjs";
import { loadDocument, idsIn, renderTokens, swatch, tableCell } from "../lib/markdown.mjs";
import { LinkMap } from "../lib/links.mjs";
import { splitChangelog, publicationGuard, statusLine } from "../lib/changelog.mjs";
import { parseCitation, parseNotice, readSources } from "../lib/sources.mjs";
import { firstSentence, cut, longDate } from "../lib/html.mjs";
import { buildPages, softwareSourceCode } from "../lib/pages.mjs";
import { FIRST_COPYRIGHT_YEAR, buildDate, copyrightYears } from "../lib/copyright.mjs";
import { codeBlock, patchesOf } from "../lib/examples.mjs";
import { breadcrumbs, layout } from "../lib/templates.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const config = JSON.parse(read("site/site.config.json"));
const REPO = "https://github.com/Photivra/engine";

test("heading ids equal the shared anchors module on every heading of every published file (#709, gaps 3 and 4)", () => {
  const manifest = JSON.parse(read("docs/api/exports.json"));
  const files = ["README.md", "CHANGELOG.md", "NODE_SUPPORT.md", "THIRD_PARTY.md", "docs/API_REFERENCE.md", ...config.documents.map((d) => d.source),
    ...new Set(manifest.exports.map((e) => `docs/api/${e.source.replace(/^src\//u, "").replace(/\.ts$/u, "").replace(/\//gu, "-")}.md`))];
  let count = 0;
  for (const file of files) {
    const text = read(file);
    const doc = loadDocument(file, text);
    assert.deepEqual(idsIn(doc.tokens), headings(text).map((h) => h.id), file);
    count += doc.headings.length;
  }
  assert.ok(count > 3000, `${count} headings`);
});

test("a relative and an absolute GitHub link to a published page give the same site address", () => {
  const links = new LinkMap({ root, repository: REPO });
  links.publish("docs/USAGE.md", "/guides/usage/", new Map([["depth-of-field-and-defocus", "/guides/usage/depth-of-field-and-defocus/"], ["usage-guide", "/guides/usage/"]]));
  links.publish("CHANGELOG.md", "/releases/", new Map([["unreleased", null]]));
  assert.equal(links.resolve("USAGE.md#depth-of-field-and-defocus", "docs/QUICK_START.md"), "/guides/usage/depth-of-field-and-defocus/");
  assert.equal(links.resolve(`${REPO}/blob/main/docs/USAGE.md#depth-of-field-and-defocus`, "README.md"), "/guides/usage/depth-of-field-and-defocus/");
  assert.equal(links.resolve("../../docs/USAGE.md", "site/content/404.md"), "/guides/usage/");
  // Unpublished files go to GitHub, directories as tree addresses; a heading of an unpublished part of a published file too.
  assert.equal(links.resolve("DEVELOPERS.md#x", "docs/USAGE.md"), `${REPO}/blob/main/docs/DEVELOPERS.md#x`);
  assert.equal(links.resolve("api", "docs/USAGE.md"), `${REPO}/tree/main/docs/api`);
  assert.equal(links.resolve("../CHANGELOG.md#unreleased", "docs/USAGE.md"), `${REPO}/blob/main/CHANGELOG.md#unreleased`);
  assert.equal(links.resolve("https://example.org/a", "docs/USAGE.md"), "https://example.org/a");
  assert.throws(() => links.resolve("NOPE.md", "docs/USAGE.md"), /Missing navigation/);
  assert.throws(() => links.resolve("USAGE.md#no-such-heading", "docs/QUICK_START.md"), /Missing heading/);
  assert.throws(() => links.resolve("../../../x.md", "docs/USAGE.md"), /outside the repository/);
});

test("the changelog splits into releases, the engine API history and unpublished work; an unknown heading fails", () => {
  const { releases, history, unreleased } = splitChangelog(loadDocument("CHANGELOG.md", read("CHANGELOG.md")));
  assert.ok(releases.length >= 47, `${releases.length} releases`);
  assert.equal(new Set(releases.map((r) => r.version)).size, releases.length);
  assert.ok(history.length >= 19);
  assert.equal(releases.at(-1).version, "0.1.0");
  assert.equal(releases.at(-1).date, "2026-09-20");
  assert.ok(Array.isArray(unreleased));
  const doc = (text) => loadDocument("CHANGELOG.md", text);
  assert.throws(() => splitChangelog(doc("# Changelog\n\n## 1.0.0 — published October 2, 2026\n\nx\n\n## Something else\n\ny\n")), /neither a version/);
  const split = splitChangelog(doc("# Changelog\n\n## Unreleased\n\n- a\n\n## 2.0.0 — tagged; not published to npm\n\n## 1.0.0 - 2026-09-20\n"));
  assert.equal(split.unreleased.length, 1);
  assert.deepEqual(split.releases.map((r) => [r.version, r.published, r.tagged, r.date]), [["2.0.0", false, true, undefined], ["1.0.0", false, false, "2026-09-20"]]);
  assert.equal(statusLine(split.releases[1], undefined, longDate), "September 20, 2026");
  assert.equal(statusLine(split.releases[0], "2.0.0", longDate), "Published");
});

test("the publication guard deploys only a published newest version equal to package.json's", () => {
  const doc = (heading) => loadDocument("CHANGELOG.md", `# Changelog\n\n## ${heading}\n\n- x\n\n## 2.26.0 — published November 16, 2026\n`);
  assert.equal(publicationGuard(doc("2.27.0 — published November 19, 2026"), "2.27.0").deploy, true);
  assert.equal(publicationGuard(doc("2.28.0 — unreleased (prepared November 22, 2026)"), "2.28.0").deploy, false);
  assert.equal(publicationGuard(doc("Unreleased"), "2.27.0").deploy, false);
  assert.equal(publicationGuard(doc("2.27.0 — published November 19, 2026"), "2.28.0").deploy, false);
});

test("sources: CITATION.cff, NOTICE and llms.txt are read, not retyped", () => {
  const citation = parseCitation(read("CITATION.cff"));
  assert.equal(citation["repository-code"], REPO);
  assert.equal(citation.authors[0]["family-names"], "Shackelford");
  assert.throws(() => parseCitation("title: x\n  weird: [1, 2]\n"), /does not understand/);
  const notice = parseNotice(read("NOTICE"));
  assert.equal(notice.holder, "Shackelford Creative, LLC");
  assert.match(notice.trademark, /^Photivra trade names/u);
  assert.throws(() => parseNotice("no copyright here"), /Copyright/);
  // A later release's NOTICE gives a range; the site still reads the first year and the holder.
  const ranged = parseNotice(read("NOTICE").replace(/^(Copyright )(\d{4})/mu, "$1$2–2027"));
  assert.equal(ranged.year, "2026");
  assert.equal(ranged.holder, "Shackelford Creative, LLC");
  const sources = readSources(root);
  assert.equal(sources.version, JSON.parse(read("package.json")).version);
});

test("the footer's year range: 2026 alone in 2026, an en-dash range from 2027, the year taken in UTC (#815)", () => {
  assert.equal(FIRST_COPYRIGHT_YEAR, 2026);
  assert.equal(copyrightYears(new Date("2026-01-01T00:00:00Z")).text, "2026");
  assert.equal(copyrightYears(new Date("2026-12-31T23:59:59Z")).text, "2026");
  assert.deepEqual(copyrightYears(new Date("2027-01-01T00:00:00Z")), { first: 2026, last: 2027, text: "2026–2027" });
  assert.equal(copyrightYears(new Date("2031-06-15T12:00:00Z")).text, "2026–2031");
  // 23:30 on December 31 at UTC−05:00 is already January 1 in UTC.
  assert.equal(copyrightYears(new Date("2026-12-31T23:30:00-05:00")).text, "2026–2027");
  assert.throws(() => copyrightYears(new Date("2025-12-31T23:59:59Z")), /before the first copyright year/);
  assert.equal(buildDate("2027-01-01").getUTCFullYear(), 2027);
  assert.equal(buildDate("2027-01-01T00:17:00Z").getUTCFullYear(), 2027);
  assert.ok(Math.abs(buildDate("").getTime() - Date.now()) < 60_000);
  assert.throws(() => buildDate("January 1"), /SITE_BUILD_DATE/);
  assert.throws(() => buildDate("2027-13-45"), /SITE_BUILD_DATE/);
});

test("the year range reaches the footer and the structured data from one helper (#815)", () => {
  const saved = process.env.SITE_BUILD_DATE;
  try {
    process.env.SITE_BUILD_DATE = "2027-01-01";
    const sources = readSources(root);
    assert.equal(sources.copyright.text, "2026–2027");
    assert.equal(softwareSourceCode(config, sources).copyrightYear, 2026);
    process.env.SITE_BUILD_DATE = "2026-11-30";
    assert.equal(readSources(root).copyright.text, "2026");
  } finally {
    if (saved === undefined) delete process.env.SITE_BUILD_DATE;
    else process.env.SITE_BUILD_DATE = saved;
  }
});

test("text helpers cut at word boundaries", () => {
  assert.equal(firstSentence("One two. Three four."), "One two.");
  assert.equal(firstSentence("Use `x`. Then y."), "Use `x`.");
  assert.equal(cut("alpha beta gamma", 12), "alpha beta…");
  assert.equal(longDate("2026-11-19"), "November 19, 2026");
});

test("code blocks are counted as docs:check counts them", () => {
  assert.equal(codeBlock("```ts\na\n```\n```sh\nb\n```\n```js\nc\n```\n", 1), "c");
  assert.throws(() => codeBlock("```ts\na\n```\n", 1), /No code block 1/);
});

test("every page has a unique title and description, and the page list covers the design's addresses", () => {
  const sources = readSources(root);
  const site = { root, config, sources, examples: [], exampleUrls: {}, assets: { "search.js": "/assets/search.0000000000.js" }, placeholders: {} };
  const { pages } = buildPages(site);
  const urls = new Set(pages.map((p) => p.url));
  for (const url of ["/", "/install/", "/quick-start/", "/guides/", "/guides/usage/", "/guides/usage/depth-of-field-and-defocus/", "/guides/display-view/",
    "/guides/layered-scenes/", "/guides/agent-guide/", "/guides/color-patches/", "/guides/image-plane/", "/guides/mixed-illumination/", "/guides/light-sources/",
    "/guides/content-credentials/", "/api/", "/api/optics-depth-of-field/", "/search/", "/releases/", `/releases/${sources.version}/`, "/license/", "/notices/",
    "/third-party/", "/404.html"]) assert.ok(urls.has(url), url);
  assert.equal(pages.filter((p) => p.url.startsWith("/api/") && p.url !== "/api/").length, new Set(sources.exportsManifest.exports.map((e) => e.source)).size);
  const titles = pages.map((p) => p.title);
  assert.equal(new Set(titles).size, titles.length, "titles are unique");
  const descriptions = pages.filter((p) => p.description).map((p) => p.description);
  assert.equal(new Set(descriptions).size, descriptions.length, "descriptions are unique");
  for (const description of descriptions) assert.ok(description.length <= 160, description);
});

test("breadcrumbs: none for one item, a trail for two; the structured data keeps the one item (#824)", () => {
  assert.equal(breadcrumbs([{ label: "Install" }]), "");
  const trail = breadcrumbs([{ label: "Guides", href: "/guides/" }, { label: "Usage" }]);
  assert.equal(trail, '<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/guides/">Guides</a></li><li aria-current="page">Usage</li></ol></nav>');
  const sources = readSources(root);
  const site = { root, config, sources, assets: { "icon.svg": "/assets/icon.svg", "fonts/inter-400.woff2": "/assets/inter-400.woff2" }, socialAlt: "Alt",
    placeholders: { repository: sources.repository, package: sources.packageName, citationUrl: sources.citation.url } };
  const html = layout(site, { url: "/install/", title: "Install", section: "install", body: `${breadcrumbs([{ label: "Install" }])}<h1>Install</h1>`, breadcrumbs: [{ label: "Install" }] });
  assert.ok(!html.includes('class="crumbs"'));
  const data = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gu)].map((m) => JSON.parse(m[1])).find((d) => d["@type"] === "BreadcrumbList");
  assert.deepEqual(data.itemListElement, [{ "@type": "ListItem", position: 1, name: "Install", item: `${config.origin}/install/` }]);
  // The header (#824): the Search button is quiet; the one link that leaves the site is "out"; the site links are not.
  assert.ok(html.includes('<button class="quiet" type="submit">Search</button>'));
  assert.deepEqual([...html.matchAll(/<li class="out"><a href="([^"]+)">([^<]+)<\/a><\/li>/gu)].map((m) => [m[1], m[2]]), [[sources.repository, "GitHub"]]);
  assert.equal([...html.matchAll(/<li><a href="\/[^"]*\/"(?: aria-current="[^"]+")?>/gu)].length >= 5, true);
  const nav = html.match(/<nav class="primary"[^]*?<\/nav>/u)[0];
  assert.equal((nav.match(/<li>/gu) ?? []).length, 5);
});

test("the built pages: no breadcrumb on a top-level page, one on a nested page (#824)", () => {
  const sources = readSources(root);
  const { pages } = buildPages({ root, config, sources, examples: [], exampleUrls: {}, assets: { "search.js": "/assets/search.0000000000.js" }, placeholders: {} });
  const page = (url) => pages.find((p) => p.url === url);
  for (const url of ["/install/", "/guides/", "/api/", "/releases/", "/license/"]) assert.ok(!page(url).body.includes('class="crumbs"'), url);
  for (const url of ["/guides/usage/depth-of-field-and-defocus/", "/api/optics-depth-of-field/", `/releases/${sources.version}/`]) assert.ok(page(url).body.includes('class="crumbs"'), url);
  assert.equal(page("/install/").breadcrumbs.length, 1, "structured data unchanged");
  assert.ok(page("/guides/usage/").body.includes('<ol class="chapters">'), "the list of sections is not Tailwind's display: contents class");
});

test("the home page names WebAssembly and WebGPU and links to the backends section, which exists", () => {
  const sources = readSources(root);
  const { pages } = buildPages({ root, config, sources, examples: [], exampleUrls: {}, assets: { "search.js": "/assets/search.0000000000.js" }, placeholders: {} });
  const home = pages.find((p) => p.url === "/");
  const target = "/guides/usage/choosing-the-backends-webgpu-and-webassembly-2320/";
  assert.match(home.body, /WebAssembly \(with 128-bit SIMD\)/u);
  assert.match(home.body, /WebGPU for fast previews/u);
  assert.ok(home.body.includes(`<a href="${target}">Choosing the backends</a>`));
  assert.ok(pages.some((p) => p.url === target), target);
});

test("a formula fence is a formula block: one equation a line aligned at \"=\", variables from the where list, plain text (#806)", () => {
  const md = "```formula\nH = f² ÷ (N × c) + f\nnear limit = s(H − f) ÷ (H + s − 2f)\n  = s × 2\nwhen s ≥ H\n\nH: hyperfocal distance\nf: focal length\nN: f-number\nc: circle of confusion\ns: focus distance\n```\n\n```formula\na <= b = c\n```\n";
  const html = renderTokens(loadDocument("x.md", md).tokens, { from: "x.md", links: new LinkMap({ root, repository: REPO }) });
  const blocks = html.split('<div class="formula"').slice(1);
  assert.equal(blocks.length, 2);
  assert.ok(blocks[0].startsWith(' tabindex="0" role="group" aria-label="Formula 1">'));
  assert.ok(blocks[1].startsWith(' tabindex="0" role="group" aria-label="Formula 2">'));
  const rows = [...blocks[0].matchAll(/<span class="eq"><span>(.*?)<\/span><span>(.*?)<\/span><span>(.*?)<\/span><\/span>/gu)].map((m) => m.slice(1));
  assert.deepEqual(rows, [
    ["<var>H</var>", "=", "<var>f</var>² ÷ (<var>N</var> × <var>c</var>) + <var>f</var>"],
    ["near limit", "=", "<var>s</var>(<var>H</var> − <var>f</var>) ÷ (<var>H</var> + <var>s</var> − 2<var>f</var>)"],
    ["", "=", "<var>s</var> × 2"],
    ["", "", "when <var>s</var> ≥ <var>H</var>"]
  ]);
  assert.ok(blocks[0].includes("<dl><dt><var>H</var></dt><dd>hyperfocal distance</dd><dt><var>f</var></dt><dd>focal length</dd>"));
  // The text is the source's: tags removed, the cells joined, nothing added or lost.
  const plain = rows.map((row) => row.filter(Boolean).join(" ").replace(/<[^>]+>/gu, ""));
  assert.deepEqual(plain, ["H = f² ÷ (N × c) + f", "near limit = s(H − f) ÷ (H + s − 2f)", "= s × 2", "when s ≥ H"]);
  // "<=" is not the "=" a line is aligned at; a block without a where list has no variables.
  assert.ok(blocks[1].includes('<span class="eq"><span>a &lt;= b</span><span>=</span><span>c</span></span>') && !blocks[1].includes("<var>"));
  // A math fence is left to GitHub's LaTeX rendering and the site's plain code block.
  assert.ok(!renderTokens(loadDocument("x.md", "```math\na = b\n```\n").tokens, { from: "x.md", links: new LinkMap({ root, repository: REPO }) }).includes("formula"));
  assert.throws(() => renderTokens(loadDocument("x.md", "```formula\na = b\n\nno colon here\n```\n").tokens, { from: "x.md", links: new LinkMap({ root, repository: REPO }) }), /"where" line/u);
});

test("tableCell: one case per rule of the table pattern and its edges (#850, #852)", () => {
  const v = (html) => `<span class="v">${html}</span>`;
  const cases = [
    // Rule 1: every code span of a first-column cell is a value, whatever its length.
    ["<code>image</code>", { first: true }, '<code class="v">image</code>'],
    ["<code>standardExposureDeviationStops.long</code>", { first: true }, '<code class="v">standardExposureDeviationStops.long</code>'],
    // Rule 2: a code span of at most 24 characters, spaces included, is a value without any <wbr>; 25 is not one.
    ["<code>abcdefghijklmnopqrstuvwx</code>", {}, '<code class="v">abcdefghijklmnopqrstuvwx</code>'],
    ["<code>fast: false</code>", {}, '<code class="v">fast: false</code>'],
    ["<code>npm run check:licenses x</code>", {}, '<code class="v">npm run check:licenses x</code>'],
    ["<code>npm run check:licenses xy</code>", {}, "<code>npm run check:licenses xy</code>"],
    ["<code>{ u, v }</code> <code>f(a, b).c_d</code>", {}, '<code class="v">{ u, v }</code> <code class="v">f(a, b).c_d</code>'],
    // A hyphenated code span of 25 characters: not a value and no <wbr> (the browser breaks after a hyphen).
    ["<code>minimum-iso-aperture-firs</code>", {}, "<code>minimum-iso-aperture-firs</code>"],
    ["2 to 4 numbers: 43.75, 59.12, 35.74", {}, `2 to 4 numbers: ${v("43.75, 59.12, 35.74")}`],
    ["five are not one: 1, 2, 3, 4, 5", {}, "five are not one: 1, 2, 3, 4, 5"],
    ["signs: 56.59, −45.57, 33.69 and 60.05, 0.53, -33.31", {}, `signs: ${v("56.59, −45.57, 33.69")} and ${v("60.05, 0.53, -33.31")}`],
    ["units: 0.8 s, 96 × 64 and 90.1 %", {}, `units: ${v("0.8 s")}, ${v("96 × 64")} and ${v("90.1 %")}`],
    ["hyphens: PV-N1 and gamut-edge", {}, `hyphens: ${v("PV-N1")} and ${v("gamut-edge")}`],
    // Units of the documents, compound units with "/", and digits grouped by spaces.
    ["0.25 cycles/pixel, 0.02 rad/s, 36 µm², 19,753 e⁻, 12 MP and 12 bytes", {},
      `${v("0.25 cycles/pixel")}, ${v("0.02 rad/s")}, ${v("36 µm²")}, ${v("19,753 e⁻")}, ${v("12 MP")} and ${v("12 bytes")}`],
    ["1 024 and 210 000; 3 100 mm", {}, `${v("1 024")} and ${v("210 000")}; ${v("3 100 mm")}`],
    ["2026 100 tests and 12 tests", {}, "2026 100 tests and 12 tests"],
    // A parenthesis of 20 characters is a value; one of 21 is not.
    ["(R 0.900 → 0.901234)", {}, v("(R 0.900 → 0.901234)")],
    ["(R 0.900 → 0.9012345)", {}, `${v("(R 0.900")} ${v("→ 0.9012345)")}`],
    // Rule 3: each side of a pair of at most 32 characters; the arrow starts the second; a parenthesis ends a side.
    ["96.00, 0, 0 → 96.04, 0, 0 (R 0.900 → 0.901)", {}, `${v("96.00, 0, 0")} ${v("→ 96.04, 0, 0")} ${v("(R 0.900 → 0.901)")}`],
    ["sRGB before → after", { header: true }, `${v("sRGB before")} ${v("→ after")}`],
    ["a side that is far longer than thirty-two characters → b", {}, `a side that is far longer than ${v("thirty-two")} characters ${v("→ b")}`],
    // Rule 4, over 24 characters: <wbr> after . ( , and _; before an inner capital only in a name of more than 20 letters.
    ["<code>result.exposure.settings(a_b, c)</code>", {}, "<code>result.<wbr>exposure.<wbr>settings(<wbr>a_<wbr>b,<wbr> c)</code>"],
    ["<code>{ preset: \"uniform\", reflectance: 0.18 }</code>", {}, "<code>{ preset: &quot;uniform&quot;,<wbr> reflectance: 0.18 }</code>"],
        ["<code>result.abcdefghijKlmnopqrstU</code>", {}, "<code>result.<wbr>abcdefghij<wbr>Klmnopqrst<wbr>U</code>"],
    ["<code>result.abcdefghijKlmnopqrsT</code>", {}, "<code>result.<wbr>abcdefghijKlmnopqrsT</code>"],
    // Rule 7: a hex value gets its swatch, filled with its own text, inside the same value; in a pair, on both sides.
    ["<code>#D5C29B</code>", {}, v(`${swatch("#D5C29B")}<code>#D5C29B</code>`)],
    ["<code>#F3F3F3</code> → <code>#F4F4F4</code>", {}, `${v(`${swatch("#F3F3F3")}<code>#F3F3F3</code>`)} ${v(`→ ${swatch("#F4F4F4")}<code>#F4F4F4</code>`)}`],
    ["<code>fast</code> → <code>exact</code>", {}, `${v("<code>fast</code>")} ${v("→ <code>exact</code>")}`],
    ["<code>#F4F4F</code> and <code>#F4F4F4F</code>", {}, '<code class="v">#F4F4F</code> and <code class="v">#F4F4F4F</code>'],
    // Header cells: a whole text of at most 12 characters with a space is one value; 13 is not.
    ["Row, column", { header: true }, v("Row, column")],
    ["Twelve chars", { header: true }, v("Twelve chars")],
    ["Thirteen char", { header: true }, "Thirteen char"],
    ["Too close before to", { header: true }, "Too close before to"],
    ["Name", { header: true }, "Name"],
    // Text is escaped once; links and emphasis keep their tags.
    ['<a href="/x/">see <code>foo.bar</code></a> &amp; don&#39;t', {}, '<a href="/x/">see <code class="v">foo.bar</code></a> &amp; don&#39;t']
  ];
  for (const [html, where, expected] of cases) assert.equal(tableCell(html, where), expected, html);
  assert.equal(swatch("#D5C29B"), '<svg class="sw" viewBox="0 0 1 1" aria-hidden="true" focusable="false"><rect width="1" height="1" fill="#D5C29B"/></svg>');
});

test("the table pattern's table rules: row headers, number columns, data, wide, text and pin (#852)", () => {
  const render = (md) => renderTokens(loadDocument("x.md", md).tokens, { from: "x.md", links: new LinkMap({ root, repository: REPO }) });
  const row = (cells) => `| ${cells.join(" | ")} |\n`;
  const table = (header, rows) => row(header) + row(header.map(() => "---")) + rows.map(row).join("");
  // Rule 5: distinct short names become row headers; a repeated name gives none.
  const named = render(table(["Field", "Contents"], [["`image`", "a"], ["`raw`", "b"]]));
  assert.ok(named.includes('<th scope="row"><code class="v">image</code></th>') && named.startsWith('<div class="scroll" tabindex="0" role="region" aria-label="Table 1"><table>'));
  assert.ok(!render(table(["Field", "Contents"], [["`image`", "a"], ["`image`", "b"]])).includes('scope="row"'));
  assert.ok(!render(table(["Field", "Contents"], [["a text of twenty-five ch.", "a"], ["b", "b"]])).includes('scope="row"'));
  // Rule 6: numbers or a dash make a number column; one word in it does not; a Markdown alignment wins.
  const numbers = render(table(["A", "B", "C"], [["x", "1.5", "2"], ["y", "—", "word"]]));
  assert.ok(numbers.includes('<th scope="col" class="num">B</th>') && numbers.includes('<td class="num">—</td>') && !numbers.includes('<th scope="col" class="num">C</th>'));
  assert.ok(render("| A | B |\n| --- | :-: |\n| x | 1 |\n").includes('<td class="center">1</td>'));
  // Rule 8: data from 5 columns, pin with short row headers; wide from 7, with a text column over 60 characters.
  const long = "A sentence that is clearly longer than sixty characters in all, for the text rule.";
  const five = render(table(["Code", "B", "C", "D", "E"], [["PV-N1", "b", "c", "d", "e"], ["PV-N2", "b", "c", "d", "e"]]));
  assert.ok(five.includes('<table class="data pin">') && five.includes('<th scope="row"><span class="v">PV-N1</span></th>'));
  const seven = render(table(["Code", "B", "C", "D", "E", "F", "G"], [["PV-N1", "b", "c", "d", "e", "f", long], ["PV-N2", "b", "c", "d", "e", "f", "g"]]));
  assert.ok(seven.includes('<table class="data wide pin">') && seven.includes('<td class="text">A sentence') && seven.includes('<th scope="col">G</th>'));
  // A name over 12 characters is not pinned.
  assert.ok(render(table(["Name", "B", "C", "D", "E"], [["`thirteenChars`", "b", "c", "d", "e"]])).includes('<table class="data">'));
});

test("scene.patches: codes and names from the patch set, the result's order and grid, the pixel at each patch's center (#851)", () => {
  const patchSet = { patches: [
    { patchId: "a", code: "PV-N1", name: "One", reference: { srgbHex: "#F4F4F4" } },
    { patchId: "b", code: "PV-N2", name: "Two", reference: { srgbHex: "#C9C9C9" } },
    { patchId: "c", code: "PV-N3", name: "Three", reference: { srgbHex: "#A1A1A1" } }] };
  // 2 columns, 2 rows, 4 × 4 pixels: the centers are (1, 1), (3, 1) and (1, 3).
  const samples = new Uint8Array(4 * 4 * 3);
  const set = (x, y, rgb) => samples.set(rgb, (y * 4 + x) * 3);
  set(1, 1, [0xd3, 0xd4, 0xd3]); set(3, 1, [1, 2, 3]); set(1, 3, [255, 0, 16]);
  const result = (over = {}) => ({ image: { format: "srgb-8", width: 4, height: 4, samples }, scene: { preset: "color-patches", framedWidthM: 1, framedHeightM: 1,
    parameters: { patchIds: ["b", "a", "c"], columns: 2, rows: 2, gapFraction: 0.1 }, ...over } });
  const facts = patchesOf(result(), patchSet);
  assert.equal(facts.labeled, true);
  assert.deepEqual(facts.patches, [
    { code: "PV-N2", name: "Two", row: 1, column: 1, published: "#C9C9C9", picture: "#D3D4D3" },
    { code: "PV-N1", name: "One", row: 1, column: 2, published: "#F4F4F4", picture: "#010203" },
    { code: "PV-N3", name: "Three", row: 2, column: 1, published: "#A1A1A1", picture: "#FF0010" }]);
  // Not filling the frame: the facts stay, the codes are not drawn.
  assert.equal(patchesOf(result({ framedWidthM: 2 }), patchSet).labeled, false);
  assert.throws(() => patchesOf(result({ preset: "siemens-star" }), patchSet), /color-patches preset/u);
  assert.throws(() => patchesOf({ ...result(), image: { format: "png", width: 4, height: 4 } }, patchSet), /8-bit sRGB samples/u);
  assert.throws(() => patchesOf(result({ parameters: { patchIds: ["z"], columns: 1, rows: 1 } }), patchSet), /no patch z/u);
});

test("a formula line that starts with ≈, ∝, ≤ or ≥ puts its sign in the operator cell, aligned with the \"=\" signs", () => {
  const html = renderTokens(loadDocument("x.md", "```formula\nE = a × b\n≈ 2b\n∝ b\n≤ c\n≥ d\nno sign here\n```\n").tokens, { from: "x.md", links: new LinkMap({ root, repository: REPO }) });
  const rows = [...html.matchAll(/<span class="eq"><span>(.*?)<\/span><span>(.*?)<\/span><span>(.*?)<\/span><\/span>/gu)].map((m) => m.slice(1));
  assert.deepEqual(rows, [["E", "=", "a × b"], ["", "≈", "2b"], ["", "∝", "b"], ["", "≤", "c"], ["", "≥", "d"], ["", "", "no sign here"]]);
});
