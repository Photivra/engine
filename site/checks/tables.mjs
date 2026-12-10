// SPDX-License-Identifier: Apache-2.0
// The table pattern on the built HTML (docs/design/engine-site.md, sections 8.4 and 15; #851, #852): every code span in a
// table cell whose text is an sRGB hex value is preceded by its swatch, whose fill equals the text; every swatch is hidden
// from assistive technology; no table with a pinned column has a first column over 12 characters.
//
// Run by html.mjs (the workflow's HTML step) and on its own:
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

export function main(directory = "_site") {
  checkTables(readPages(directory)).report();
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv[2]);
