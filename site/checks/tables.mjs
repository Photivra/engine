// SPDX-License-Identifier: Apache-2.0
// The table pattern on the built HTML (docs/design/engine-site.md, sections 8.4 and 15; #852): no table with a pinned
// column has a first column over 12 characters or without row headers.
//
//   node site/checks/tables.mjs [_site]
import process from "node:process";
import { Findings, readPages, textOf } from "./lib.mjs";

const PIN_NAME_MAX = 12;

export function checkTables(pages) {
  const findings = new Findings("Tables (tables.mjs)");
  let tables = 0;
  for (const page of pages) {
    for (const table of page.html.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table>/gu)) {
      tables++;
      const [, attributes, inside] = table;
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
  findings.note(`${tables} tables on ${pages.length} pages`);
  return findings;
}

export function main(directory = "_site") {
  checkTables(readPages(directory)).report();
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv[2]);
