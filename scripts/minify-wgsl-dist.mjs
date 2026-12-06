// SPDX-License-Identifier: Apache-2.0

/**
 * Build step after `tsc` (#536): strips comments and indentation from the `/* wgsl *\/` shader literals in `dist/`
 * (scripts/lib/wgsl-minify.mjs). It checks that every tagged literal of `src/` reached `dist/` and was minified, and
 * that its WGSL tokens are unchanged, so a tsc change that dropped the tags, or a literal the minifier would refuse,
 * fails the build instead of shipping silently larger or different shaders. (2.30.0, #658) The shaders' own names are renamed
 * with the map that the tests and bundles use (`wgslRenames`, one scan of `src/`); the tokens are compared through it: the
 * shipped tokens mapped back are the source's tokens, and no renamed name is left. Running it twice changes nothing.
 */
import console from "node:console";
import process from "node:process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { minifyWgslTemplates, wgslRenames, wgslTokens } from "./lib/wgsl-minify.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const walk = (directory, extension) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? walk(join(directory, entry.name), extension) : entry.name.endsWith(extension) ? [join(directory, entry.name)] : []);

const renames = wgslRenames(root);
const inverse = new Map([...renames].map(([from, to]) => [to, from]));
const sourceTokens = (text) => JSON.stringify(wgslTokens(text).map((token) => inverse.get(token) ?? token));
const expected = walk(join(root, "src"), ".ts").reduce((count, file) => count + minifyWgslTemplates(readFileSync(file, "utf8")).literals.length, 0);
let found = 0, before = 0, after = 0;
const problems = [];
for (const file of walk(join(root, "dist"), ".js")) {
  const source = readFileSync(file, "utf8");
  const { code, literals } = minifyWgslTemplates(source, renames);
  if (literals.length === 0) continue;
  found += literals.length;
  for (const literal of literals) {
    // The shipped tokens mapped back are the tokens tsc wrote, which are not mapped: a source word equal to a new name would differ.
    // A literal this step already rewrote (a second run) is unchanged and has nothing to compare.
    if (literal.minified !== literal.original && JSON.stringify(wgslTokens(literal.original)) !== sourceTokens(literal.minified)) problems.push(file + ": WGSL tokens changed");
    if (wgslTokens(literal.minified).some((token) => renames.has(token))) problems.push(file + ": a renamed name is left");
    if (literal.original.split("\n").length !== literal.minified.split("\n").length) problems.push(file + ": line count changed");
    if (literal.kept && /\/\/|\n[ \t]/u.test(literal.original)) problems.push(file + " (offset " + literal.offset + "): a shader literal could not be minified safely");
  }
  before += source.length;
  after += code.length;
  if (code !== source) writeFileSync(file, code);
}
if (found !== expected) problems.push("dist/ has " + found + " /* wgsl */ literals but src/ has " + expected + "; did tsc drop a tag?");
if (problems.length > 0) {
  console.error("WGSL minification failed:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("WGSL minified: " + found + " literals; the files that hold them went from " + before + " to " + after + " bytes.");
