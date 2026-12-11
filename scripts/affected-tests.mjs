// SPDX-License-Identifier: Apache-2.0
// Chooses the Vitest files a change can affect, for local runs while a change is built
// (docs/DEVELOPERS.md, "Run the tests a change affects").
//
//   node scripts/affected-tests.mjs select <base> [--paths <file>]   prints the choice
//   node scripts/affected-tests.mjs run <base>                       runs it (npm run test:affected -- <base>)
//   node scripts/affected-tests.mjs check                            validates scripts/affected-tests-rules.txt
//
// The changed paths are `git diff --name-only <base>...HEAD`, the uncommitted changes and the
// untracked files (or one path per line from --paths). Each path takes the first rule of
// scripts/affected-tests-rules.txt that matches it:
//
//   full  <pattern>           the whole suite
//   graph <pattern>           the test files that reach the path through their strings
//                             (scripts/lib/test-references.mjs): imports, helpers, fixtures, folders
//   tests <pattern> <glob>…   the graph's choice and the test files matching the globs
//
// A path a Vitest configuration reaches, a path that no longer exists (a deletion or a rename's
// old name), a rule file that can't be read or a git error all choose the whole suite, and the
// last rule must be `full *`. `select` prints:
//
//   mode=full|some|none
//   count=<n>             the test files chosen (mode=some)
//   files=<a,b,...>
//   why <path>: <reason>  one line per changed path
//
// `run` always runs the CI tools' and gates' own tests (node --test, a few seconds), then Vitest
// on the choice. This only decides what runs while a change is built: the full suite still runs
// on the final commit (`npm run check` and `npm run coverage`) before its pull request.
import console from "node:console";
import process from "node:process";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CODE, TEST_CONFIG, TEST_FILE, foldersOf, reachable, referenceGraph, resolveReference } from "./lib/test-references.mjs";
import { withoutComments } from "../.github/ci-scope.mjs";
import { wgslRenames } from "./lib/wgsl-minify.mjs";

export const RULES = "scripts/affected-tests-rules.txt";
const KINDS = new Set(["full", "graph", "tests"]);

/** A rule pattern as a regular expression: `*` matches any text, `/` included; `?` one character. */
export function patternRegExp(pattern) {
  const body = pattern.replace(/[.+^${}()|[\]\\]/gu, "\\$&").replace(/\*/gu, ".*").replace(/\?/gu, ".");
  return new RegExp(`^${body}$`, "u");
}

/** The rules as { kind, pattern, globs, line }; throws on a malformed line. */
export function parseRules(text) {
  const rules = [];
  text.split("\n").forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const [kind, pattern, ...globs] = line.split(/\s+/u);
    if (!KINDS.has(kind)) throw new Error(`${RULES} line ${index + 1}: unknown kind '${kind}'`);
    if (!pattern) throw new Error(`${RULES} line ${index + 1}: no path pattern`);
    if (kind === "tests" && !globs.length) throw new Error(`${RULES} line ${index + 1}: a tests rule names no test files`);
    if (kind !== "tests" && globs.length) throw new Error(`${RULES} line ${index + 1}: only a tests rule names test files`);
    rules.push({ kind, pattern, globs, line: index + 1, regexp: patternRegExp(pattern) });
  });
  if (!rules.length) throw new Error(`${RULES} has no rules`);
  return rules;
}

/** Problems with the rules for this file list: unknown test files, patterns matching nothing, no final `full *`. */
export function checkRules(rules, files) {
  const problems = [];
  const tests = files.filter((file) => TEST_FILE.test(file));
  for (const rule of rules) {
    if (rule.pattern !== "*" && !files.some((file) => rule.regexp.test(file)))
      problems.push(`${RULES} line ${rule.line}: '${rule.pattern}' matches no file of the repository`);
    for (const glob of rule.globs)
      if (!tests.some((file) => patternRegExp(glob).test(file)))
        problems.push(`${RULES} line ${rule.line}: '${glob}' matches no Vitest test file`);
  }
  const last = rules.at(-1);
  if (last.kind !== "full" || last.pattern !== "*") problems.push(`${RULES}: the last rule must be 'full *'`);
  return problems;
}

/**
 * The choice for the changed paths.
 * @param {string[]} changed
 * @param {{ rules: object[], files: string[], texts: Map<string, string> }} repo
 * @returns {{ mode: "full"|"some"|"none", files: string[], reasons: string[] }}
 */
export function choose(changed, { rules, files, texts, wgslChanged = false }) {
  const reasons = [];
  const tests = files.filter((file) => TEST_FILE.test(file));
  const configs = files.filter((file) => TEST_CONFIG.test(file));
  const graph = referenceGraph(texts, files);
  const present = new Set(files);
  const reaches = new Map(tests.map((test) => [test, reachable([test], graph, files)]));
  // What the configurations themselves load (plugins, the shard sequencer and its weights), through file references
  // only: not the test files the weights list, nor the folders a plugin's own command line walks.
  // A configuration's own strings also name files it does not load (the coverage exclusions), so it starts from the
  // modules it imports.
  const imported = configs.flatMap((config) => [...texts.get(config).matchAll(/\bfrom\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']/gu)]
    .flatMap((match) => resolveReference(config, match[1] ?? match[2], present, foldersOf(present)).files));
  const configReach = new Set([...configs, ...reachable(imported, graph, files, (path) => TEST_FILE.test(path), false)]);
  const stripped = new Map([...texts].map(([path, text]) => [path, withoutComments(text)]));
  const chosen = new Set();
  let full = false;
  for (const path of changed) {
    const rule = rules.find((candidate) => candidate.regexp.test(path));
    if (!rule) {
      full = true;
      reasons.push(`${path}: no rule names it, so everything runs`);
    } else if (rule.kind === "full") {
      full = true;
      reasons.push(`${path}: shared (${rule.pattern}), so everything runs`);
    } else if (!present.has(path)) {
      full = true;
      reasons.push(`${path}: removed or renamed, so everything runs (a test may still name it)`);
    } else if (wgslChanged && /^src\/.+\.ts$/u.test(path)) {
      // The WGSL minifier Vitest loads (scripts/lib/wgsl-minify.mjs) renames the shaders' names once across src/, from
      // every word of its strings: when that plan differs from the base's, every shader's code changes, and nearly
      // every test reaches one.
      full = true;
      reasons.push(`${path}: changes the WGSL rename plan (scripts/lib/wgsl-minify.mjs), so everything runs`);
    } else if (configReach.has(path) && !TEST_FILE.test(path)) {
      full = true;
      reasons.push(`${path}: a Vitest configuration reaches it, so everything runs`);
    } else {
      // The graph's tests, and (the coarser net of .github/test-input-key.mjs) the tests that reach a code file
      // writing the path in a string.
      const writers = [...stripped].filter(([, text]) => text.includes(path)).map(([file]) => file);
      const found = tests.filter((test) => reaches.get(test).has(path) || writers.some((file) => reaches.get(test).has(file)));
      if (rule.kind === "tests") for (const glob of rule.globs) found.push(...tests.filter((test) => patternRegExp(glob).test(test)));
      for (const test of found) chosen.add(test);
      const list = [...new Set(found)].sort();
      reasons.push(`${path}: ${rule.kind} ${rule.pattern} -> ${list.length ? `${list.length} test file${list.length === 1 ? "" : "s"}` : "no tests"}`);
    }
  }
  if (full) return { mode: "full", files: [], reasons };
  return { mode: chosen.size ? "some" : "none", files: [...chosen].sort(), reasons };
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
}

/** The working tree's files (tracked and untracked, not ignored) and the code files' texts. */
export function workingTree() {
  const files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0").filter((file) => file && existsSync(file));
  const unique = [...new Set(files)].sort();
  const texts = new Map(unique.filter((file) => CODE.test(file)).map((file) => [file, readFileSync(file, "utf8")]));
  return { files: unique, texts };
}

export function changedPaths(base) {
  const paths = new Set();
  for (const args of [["diff", "--name-only", "-z", "--no-renames", `${base}...HEAD`], ["diff", "--name-only", "-z", "--no-renames", "HEAD"], ["ls-files", "-z", "--others", "--exclude-standard"]])
    for (const path of git(...args).split("\0")) if (path) paths.add(path);
  return [...paths].sort();
}

/** Whether the WGSL minifier's rename plan of the working tree equals the base commit's. */
export function samePlan(base) {
  if (!base) return false;
  const directory = mkdtempSync(join(tmpdir(), "photivra-wgsl-"));
  try {
    const archive = execFileSync("git", ["archive", "--format=tar", base, "src", "package.json"], { maxBuffer: 1 << 30 });
    execFileSync("tar", ["-x", "-C", directory], { input: archive });
    symlinkSync(join(process.cwd(), "node_modules"), join(directory, "node_modules"));
    const plan = (root) => JSON.stringify([...wgslRenames(root)]);
    return plan(directory) === plan(process.cwd());
  } catch {
    return false;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** The choice as printed lines; anything unexpected is a full run. */
export function selection(base, pathsFile) {
  try {
    const rules = parseRules(readFileSync(RULES, "utf8"));
    const changed = pathsFile ? readFileSync(pathsFile, "utf8").split("\n").map((line) => line.trim()).filter(Boolean) : changedPaths(base);
    // Whether the WGSL rename plan differs from the base's; with no base, or on any error, it does.
    const wgslChanged = changed.some((path) => /^src\/.+\.ts$/u.test(path)) && !samePlan(base);
    return choose(changed, { rules, ...workingTree(), wgslChanged });
  } catch (error) {
    return { mode: "full", files: [], reasons: [`* : ${error.message}, so everything runs`] };
  }
}

function print({ mode, files, reasons }) {
  console.log(`mode=${mode}`);
  console.log(`count=${files.length}`);
  console.log(`files=${files.join(",")}`);
  for (const reason of reasons) console.log(`why ${reason}`);
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === "check" && !args.length) {
    try {
      const rules = parseRules(readFileSync(RULES, "utf8"));
      const problems = checkRules(rules, workingTree().files);
      for (const problem of problems) console.error(`error: ${problem}`);
      if (!problems.length) console.log(`Affected-test rules checked: ${rules.length} rules.`);
      return problems.length ? 1 : 0;
    } catch (error) {
      console.error(`error: ${error.message}`);
      return 1;
    }
  }
  if (command === "select" && (args.length === 1 || (args.length === 2 && args[0] === "--paths"))) {
    print(args[0] === "--paths" ? selection(undefined, args[1]) : selection(args[0]));
    return 0;
  }
  if (command === "run" && args.length === 1) {
    const choice = selection(args[0]);
    print(choice);
    const tools = spawnSync(process.execPath, ["--test", ".github/test-ci-tools.mjs", ".github/test-node-ci-roles.mjs", ".github/test-node-lts-policy.mjs", "scripts/test-affected-tests.mjs", "scripts/test-gates.mjs"], { stdio: "inherit" });
    if (tools.status !== 0) return 1;
    if (choice.mode === "none") {
      console.log("No Vitest file is affected.");
      return 0;
    }
    const vitest = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...choice.files], { stdio: "inherit" });
    return vitest.status ?? 1;
  }
  console.error("usage: node scripts/affected-tests.mjs select <base> [--paths <file>] | run <base> | check");
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
