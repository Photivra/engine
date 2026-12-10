// SPDX-License-Identifier: Apache-2.0
// The table pattern on the built HTML (docs/design/engine-site.md, sections 8.4 and 15; #851, #852): every code span in a
// table cell whose text is an sRGB hex value is preceded by its swatch, whose fill equals the text; every swatch is hidden
// from assistive technology; no table with a pinned column has a first column over 12 characters.
//
// Run by html.mjs (the workflow's HTML step) and on its own:
//
// The color patches figure (#851): as many codes over the picture as rows in its key, in the same order, the count in
// the key's summary, and the alternative text naming the first and the last code.
//
//   node site/checks/tables.mjs [_site]
import process from "node:process";
import { Findings, readPages, textOf } from "./lib.mjs";

const HEX = /^#[0-9A-Fa-f]{6}$/u;
const PIN_NAME_MAX = 12;

export function checkTables(pages) {
  const findings = new Findings("Tables (tables.mjs)");
  let tables = 0;
  let swatches = 0;
  for (const page of pages) {
    for (const svg of page.html.matchAll(/<svg class="sw"[^>]*>/gu)) {
      swatches++;
      if (!/\saria-hidden="true"/u.test(svg[0])) findings.fail(`${page.url}: a swatch without aria-hidden="true"`);
      if (!/\sfocusable="false"/u.test(svg[0])) findings.fail(`${page.url}: a swatch without focusable="false"`);
    }
    for (const table of page.html.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table>/gu)) {
      tables++;
      const [, attributes, inside] = table;
      for (const cell of inside.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gu)) {
        for (const code of cell[1].matchAll(/<code\b[^>]*>([^<]*)<\/code>/gu)) {
          const text = code[1];
          if (!HEX.test(text)) continue;
          const before = cell[1].slice(0, code.index);
          const swatch = before.match(/<svg class="sw"[^>]*><rect [^>]*fill="([^"]*)"\/><\/svg>$/u);
          if (!swatch) findings.fail(`${page.url}: the hex value ${text} in a table has no swatch before it`);
          else if (swatch[1] !== text) findings.fail(`${page.url}: the swatch before ${text} is filled with ${swatch[1]}`);
        }
      }
      const classes = (attributes.match(/\sclass="([^"]*)"/u)?.[1] ?? "").split(" ");
      if (classes.includes("pin")) {
        const body = inside.match(/<tbody>([\s\S]*?)<\/tbody>/u)?.[1] ?? "";
        for (const row of body.matchAll(/<tr>\s*<t([dh])\b([^>]*)>([\s\S]*?)<\/t[dh]>/gu)) {
          const name = textOf(row[3]);
          if (row[1] !== "h" || !/scope="row"/u.test(row[2])) findings.fail(`${page.url}: a pinned table whose first column is not a row header (${name})`);
          if (name.length > PIN_NAME_MAX) findings.fail(`${page.url}: a pinned table with a first-column name over ${PIN_NAME_MAX} characters (${name})`);
        }
      }
    }
  }
  findings.note(`${tables} tables, ${swatches} swatches on ${pages.length} pages`);
  return findings;
}

export function checkPatches(pages) {
  const findings = new Findings("Color patches figure (tables.mjs)");
  let figures = 0;
  for (const page of pages) {
    for (const figure of page.html.matchAll(/<figure class="example patches">([\s\S]*?)<\/figure>/gu)) {
      figures++;
      const html = figure[1];
      const chips = [...(html.match(/<ol class="chips c\d+" aria-hidden="true">([\s\S]*?)<\/ol>/u)?.[1] ?? "").matchAll(/<li>([\s\S]*?)<\/li>/gu)].map((item) => textOf(item[1]).replace(/\s+/gu, ""));
      const key = html.match(/<table class="data key pin">([\s\S]*?)<\/table>/u)?.[1] ?? "";
      const rows = [...key.matchAll(/<tr><th scope="row">([\s\S]*?)<\/th>/gu)].map((row) => textOf(row[1]));
      const count = Number(html.match(/<summary>Patch key: (\d+) patch(?:es)?<\/summary>/u)?.[1]);
      if (!chips.length) findings.fail(`${page.url}: a patches figure without codes over the picture`);
      if (!/<details open>/u.test(html)) findings.fail(`${page.url}: the patch key is not open when the page loads`);
      if (chips.join(" ") !== rows.join(" ")) findings.fail(`${page.url}: the codes over the picture (${chips.length}) differ from the key's rows (${rows.length}) or their order`);
      if (count !== rows.length) findings.fail(`${page.url}: the key's summary counts ${count} patches for ${rows.length} rows`);
      const alt = html.match(/<img [^>]*alt="([^"]*)"/u)?.[1] ?? "";
      if (rows.length && !alt.includes(`from ${rows[0]} at the top left to ${rows.at(-1)} at`)) findings.fail(`${page.url}: the alternative text does not name the first and the last code`);
    }
  }
  findings.note(`${figures} patches figure(s)`);
  return findings;
}

export function main(directory = "_site") {
  const pages = readPages(directory);
  checkTables(pages).report();
  checkPatches(pages).report();
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv[2]);
