// SPDX-License-Identifier: Apache-2.0
// Tests for scripts/affected-tests.mjs and scripts/lib/test-references.mjs (node --test; run by the
// `change scope` job and `npm run prepush`).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { checkRules, choose, parseRules, patternRegExp, RULES, samePlan } from "./affected-tests.mjs";
import { foldersOf, pathArgument, reachable, referenceGraph, resolveReference, stringsOf } from "./lib/test-references.mjs";

test("strings outside comments, and the fixed parts of a template literal", () => {
  assert.deepEqual(stringsOf('// "a.md"\n/* "b.md" */ const x = "c.md"; const y = `${root}/docs/${name}.md`;'), ["c.md", "", "/docs/", ".md"]);
  assert.deepEqual(stringsOf("const url = \"https://example.org//x\"; // 'd.md'"), ["https://example.org//x"]);
});

const files = new Set(["src/index.ts", "src/core/a.ts", "test/a.test.ts", "test/fixtures/x.dng", "docs/USAGE.md", "LICENSE", "package.json"]);
const folders = foldersOf(files);
test("strings inside a template's expressions count; a quote inside a regular expression starts no string", () => {
  assert.deepEqual(stringsOf('const r = /a"b/u; const p = "docs/X.md";'), ["docs/X.md"]);
  assert.deepEqual(stringsOf("const t = `${join(\"docs\", name)}/x`;").filter(Boolean), ["/x", "docs"]);
  assert.deepEqual(stringsOf('const d = a / b / c; f("site/y")'), ["site/y"]);
  assert.deepEqual(stringsOf('const f = (x) => /"/u.test(x); g("docs/Z.md")'), ["docs/Z.md"]);
  assert.deepEqual(stringsOf('function h() { return /\'/u; } g("docs/Y.md")'), ["docs/Y.md"]);
});
test("a string names a file beside the file or from the top folder; .js names the .ts beside it", () => {
  assert.deepEqual(resolveReference("src/index.ts", "./core/a.js", files, folders).files, ["src/core/a.ts"]);
  assert.deepEqual(resolveReference("test/a.test.ts", "../src/core/a", files, folders).files, ["src/core/a.ts"]);
  assert.deepEqual(resolveReference("test/a.test.ts", "docs/USAGE.md", files, folders).files, ["docs/USAGE.md"]);
  assert.deepEqual(resolveReference("test/a.test.ts", "fixtures/", files, folders).folders, ["test/fixtures"]);
  assert.deepEqual(resolveReference("test/a.test.ts", "@photivra/engine", files, folders), { files: ["package.json"], folders: ["src"] });
});
test("URLs, built-in modules, '.' and '..', blank text and a bare word's module names name nothing", () => {
  for (const value of ["https://example.org/docs/USAGE.md", "node:fs", ".", "..", "../", "", "a", "two words.md"])
    assert.deepEqual(resolveReference("test/a.test.ts", value, files, folders), { files: [], folders: [] }, value);
  assert.deepEqual(resolveReference("test/a.test.ts", "src", files, folders), { files: [], folders: ["src"] });
  assert.deepEqual(resolveReference("test/a.test.ts", "LICENSE", files, folders).files, ["LICENSE"]);
});
test("a bare word names a folder only as a path argument of a file that reads files", () => {
  assert.equal(pathArgument('readdirSync("test")', "test"), true);
  assert.equal(pathArgument('const p = join(root,\n  "src")', "src"), true);
  assert.equal(pathArgument('if (key === "site") x = 1;', "site"), false);
  const graph = referenceGraph(new Map([
    ["test/a.test.ts", 'const kind = "src";'],
    ["test/b.test.ts", 'import { readdirSync } from "node:fs";\nreaddirSync(join(root, "src"));']
  ]), [...files, "test/b.test.ts"]);
  assert.deepEqual([...graph.get("test/a.test.ts").folders], []);
  assert.deepEqual([...graph.get("test/b.test.ts").folders], ["src"]);
});
test("reachability follows files and folders, and stops where told", () => {
  const all = ["test/a.test.ts", "test/helpers/h.ts", "src/x.ts", "src/y.ts", "test/b.test.ts"];
  const graph = referenceGraph(new Map([
    ["test/a.test.ts", 'import { h } from "./helpers/h.js";'],
    ["test/helpers/h.ts", 'import { readFileSync } from "node:fs"; readdirSync(join(root, "src"));'],
    ["src/x.ts", 'export * from "./y.js";'], ["src/y.ts", ""], ["test/b.test.ts", 'import "./a.test.js";']
  ]), all);
  assert.deepEqual([...reachable(["test/a.test.ts"], graph, all)].sort(), ["src/x.ts", "src/y.ts", "test/a.test.ts", "test/helpers/h.ts"]);
  assert.deepEqual([...reachable(["test/a.test.ts"], graph, all, () => false, false)].sort(), ["test/a.test.ts", "test/helpers/h.ts"]);
  assert.deepEqual([...reachable(["test/b.test.ts"], graph, all, (p) => p === "test/a.test.ts")].sort(), ["test/a.test.ts", "test/b.test.ts"]);
});

test("rules: patterns, kinds and checks", () => {
  assert.equal(patternRegExp("src/*").test("src/a/b.ts"), true);
  assert.equal(patternRegExp("*.md").test("docs/a.md"), true);
  assert.equal(patternRegExp("src/*.ts").test("srcx/a.ts"), false);
  assert.throws(() => parseRules("bogus src/*\n"), /unknown kind/);
  assert.throws(() => parseRules("tests src/*\n"), /names no test files/);
  assert.throws(() => parseRules("graph src/* test/a.test.ts\n"), /only a tests rule/);
  assert.throws(() => parseRules("# nothing\n"), /no rules/);
  const all = ["src/a.ts", "test/a.test.ts"];
  assert.deepEqual(checkRules(parseRules("graph src/*\nfull *\n"), all), []);
  assert.match(checkRules(parseRules("graph lib/*\nfull *\n"), all)[0], /'lib\/\*' matches no file/);
  assert.match(checkRules(parseRules("tests src/* test/gone.test.ts\nfull *\n"), all)[0], /'test\/gone\.test\.ts' matches no Vitest test file/);
  assert.match(checkRules(parseRules("graph src/*\n"), all)[0], /last rule must be 'full \*'/);
});
test("the repository's own rules pass the check", () => {
  const rules = parseRules(readFileSync(RULES, "utf8"));
  assert.equal(rules.at(-1).pattern, "*");
});

// A small repository: two tests, a helper only one of them imports, a helper both import, a fixture folder read by
// one, a configuration with a plugin, and a document one test reads by name inside a longer string.
const repo = () => {
  const texts = new Map([
    ["vitest.config.ts", 'import { plugin } from "./scripts/lib/plugin.mjs";\nexport default { coverage: { exclude: ["src/cli.ts"] } };'],
    ["scripts/lib/plugin.mjs", "export const plugin = 1;"],
    ["test/a.test.ts", 'import { one } from "./helpers/one.js";\nimport { shared } from "./helpers/shared.js";\nimport { readFileSync } from "node:fs";\nreadFileSync(join(root, "test/fixtures/a/" + name));'],
    ["test/b.test.ts", 'import { shared } from "./helpers/shared.js";\nimport { b } from "../src/b.js";\nit("matches docs/B.md", () => {});'],
    ["test/helpers/one.ts", 'export const one = 1;'],
    ["test/helpers/shared.ts", 'export { a } from "../../src/a.js";'],
    ["src/a.ts", "export const a = 1;"], ["src/b.ts", "export const b = 1;"], ["src/cli.ts", "export {};"]
  ]);
  const files = [...texts.keys(), "test/fixtures/a/x.dng", "docs/B.md", "docs/C.md", "site/index.md", "package.json"].sort();
  const rules = parseRules("full package.json\nfull vitest*.config.ts\ntests docs/C.md test/b.test.ts\ngraph src/*\ngraph test/*\ngraph scripts/*\ngraph docs/*\ngraph site/*\nfull *\n");
  return { rules, files, texts };
};
const pick = (...changed) => choose(changed, repo());
test("a source file runs the tests that reach it, through helpers", () => {
  assert.deepEqual(pick("src/a.ts"), { mode: "some", files: ["test/a.test.ts", "test/b.test.ts"], reasons: ["src/a.ts: graph src/* -> 2 test files"] });
  assert.deepEqual(pick("src/b.ts").files, ["test/b.test.ts"]);
  assert.deepEqual(pick("test/helpers/one.ts").files, ["test/a.test.ts"]);
  assert.deepEqual(pick("test/helpers/shared.ts").files, ["test/a.test.ts", "test/b.test.ts"]);
});
test("a fixture runs the tests that read its folder; a document named in a test's string runs that test", () => {
  assert.deepEqual(pick("test/fixtures/a/x.dng").files, ["test/a.test.ts"]);
  assert.deepEqual(pick("docs/B.md").files, ["test/b.test.ts"]);
});
test("a tests rule adds its files; a path nothing reaches runs no tests", () => {
  assert.deepEqual(pick("docs/C.md").files, ["test/b.test.ts"]);
  assert.equal(pick("site/index.md").mode, "none");
  assert.equal(pick("src/cli.ts").mode, "none");
});
test("a source file runs everything when the WGSL rename plan changed, and only its tests when it did not", () => {
  assert.equal(choose(["src/b.ts"], { ...repo(), wgslChanged: true }).mode, "full");
  assert.match(choose(["src/b.ts"], { ...repo(), wgslChanged: true }).reasons[0], /WGSL rename plan/);
  assert.equal(choose(["src/b.ts"], { ...repo(), wgslChanged: false }).mode, "some");
  // The flag concerns TypeScript under src/ only.
  assert.equal(choose(["docs/C.md"], { ...repo(), wgslChanged: true }).mode, "some");
});
test("the rename plan compares equal with itself and differs with no base", () => {
  assert.equal(samePlan("HEAD"), spawnSync("git", ["diff", "--quiet", "HEAD", "--", "src"]).status === 0);
  assert.equal(samePlan(undefined), false);
});
test("shared files, what a configuration loads, removed paths and unnamed paths run everything", () => {
  assert.equal(pick("package.json").mode, "full");
  assert.equal(pick("vitest.config.ts").mode, "full");
  assert.match(pick("scripts/lib/plugin.mjs").reasons[0], /a Vitest configuration reaches it/);
  assert.match(pick("src/gone.ts").reasons[0], /removed or renamed/);
  assert.match(pick("Makefile").reasons[0], /shared \(\*\)/);
  assert.equal(pick("src/a.ts", "package.json").mode, "full");
});
