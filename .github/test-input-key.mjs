// SPDX-License-Identifier: Apache-2.0
// The content key of the Vitest suite's inputs (docs/DEVELOPERS.md, "Test once per input").
//
//   node .github/test-input-key.mjs [<commit>]            prints key=<64 hex digits> (default HEAD)
//   node .github/test-input-key.mjs --inputs [<commit>]   prints the lines the key is the SHA-256 of
//   node .github/test-input-key.mjs --left-out [<commit>] prints the paths the key leaves out
//   node .github/test-input-key.mjs --remove              deletes HEAD's left-out paths from the working tree
//
// CI runs `--remove` before each keyed Vitest job, so the suite runs without the files the key leaves
// out: a test that reads one fails there instead of passing on bytes the key does not cover.
//
// The inputs are every file of the commit (its mode, blob id and path) except the ones no test can
// read: Markdown outside src/, test/, scripts/ and .github/, the documentation site (site/) and its
// design (docs/design/), unless a Vitest test file or configuration reaches the file through its
// strings (scripts/lib/test-references.mjs) or writes its path in a string. Everything else counts, the workflows and these scripts
// included, so a change to how the tests run changes the key. Two commits with the same key have the
// same bytes in every file the suite can read, so a Vitest job that passed on one passed on the
// other's inputs (.github/ci-proof.mjs `--key`).
//
// Which files are left out is decided from the commit's own code files. For another commit listed
// through the GitHub API (`inputKey` with that commit's entries), the decision is this commit's: if
// the two commits' code files differ, their blob ids differ and so do the keys, so the shortcut never
// makes two different inputs equal. A git failure throws: the callers treat that as "no key".
import console from "node:console";
import process from "node:process";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { realpathSync, rmSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CODE, reachable, referenceGraph, testEntries } from "../scripts/lib/test-references.mjs";
import { withoutComments } from "./ci-scope.mjs";

export const KEY_VERSION = "photivra-engine-test-inputs v1";
const CODE_DIRECTORIES = /^(?:src|test|scripts|\.github)\//u;
const SITE_ONLY = /^(?:site|docs\/design)\//u;

/** Whether a path may be left out of the key at all (before the reached files are put back). */
export function mayLeaveOut(path) {
  if (SITE_ONLY.test(path)) return true;
  return path.endsWith(".md") && !CODE_DIRECTORIES.test(path);
}

/**
 * The paths the key leaves out: the ones that may be left out and that no test entry reaches.
 * @param {string[]} allFiles every file of the commit
 * @param {Map<string, string>} texts the code files' texts
 * @returns {Set<string>}
 */
export function leftOut(allFiles, texts) {
  const reached = reachable(testEntries(allFiles), referenceGraph(texts, allFiles), allFiles);
  // A second, coarser net (the rule of .github/ci-scope.mjs): a path written anywhere in a reached code file, outside a
  // comment, is an input even where the graph saw no reference (inside a longer string, such as a test's title).
  const reachedTexts = [...reached].filter((path) => texts.has(path)).map((path) => withoutComments(texts.get(path)));
  return new Set(allFiles.filter((path) => mayLeaveOut(path) && !reached.has(path) && !reachedTexts.some((text) => text.includes(path))));
}

/**
 * The key's lines and the key.
 * @param {{ mode: string, sha: string, path: string }[]} entries a commit's files (blobs and submodules)
 * @param {Set<string>} excluded the paths left out
 */
export function inputKey(entries, excluded) {
  for (const entry of entries)
    if (!/^[0-7]{6}$/u.test(entry.mode) || !/^[0-9a-f]{40}$/u.test(entry.sha) || !entry.path) throw new Error(`malformed entry ${JSON.stringify(entry)}`);
  const lines = entries
    .filter((entry) => !excluded.has(entry.path))
    .map((entry) => `${entry.mode} ${entry.sha} ${entry.path}`)
    .sort((a, b) => {
      const pa = a.slice(48), pb = b.slice(48);
      return pa < pb ? -1 : pa > pb ? 1 : 0;
    });
  if (!lines.length) throw new Error("no inputs");
  const text = `${KEY_VERSION}\n${lines.join("\n")}\n`;
  return { lines, key: createHash("sha256").update(text).digest("hex") };
}

/** A commit's files, as `git ls-tree -r` lists them. */
export function commitEntries(commit = "HEAD") {
  const out = execFileSync("git", ["ls-tree", "-r", "-z", "--full-tree", commit], { encoding: "utf8", maxBuffer: 1 << 28 });
  return out.split("\0").filter(Boolean).map((line) => {
    const [meta, path] = line.split("\t");
    const [mode, type, sha] = meta.split(" ");
    return { mode, type, sha, path };
  }).filter((entry) => entry.type === "blob" || entry.type === "commit");
}

/** The texts of a commit's code files, read from git (not the working tree). */
export function commitTexts(entries) {
  const code = entries.filter((entry) => entry.type === "blob" && CODE.test(entry.path));
  const run = spawnSync("git", ["cat-file", "--batch"], { input: code.map((entry) => entry.sha).join("\n") + "\n", maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`git cat-file failed: ${run.stderr}`);
  const buffer = run.stdout, texts = new Map();
  let offset = 0;
  for (const entry of code) {
    const end = buffer.indexOf(10, offset);
    const [sha, type, size] = buffer.subarray(offset, end).toString("utf8").split(" ");
    if (sha !== entry.sha || type !== "blob") throw new Error(`git cat-file: unexpected ${sha} ${type}`);
    const start = end + 1, length = Number(size);
    texts.set(entry.path, buffer.subarray(start, start + length).toString("utf8"));
    offset = start + length + 1;
  }
  return texts;
}

/** The key of a commit of this repository, and what it leaves out. */
export function commitKey(commit = "HEAD") {
  const entries = commitEntries(commit);
  const excluded = leftOut(entries.map((entry) => entry.path), commitTexts(entries));
  return { ...inputKey(entries, excluded), excluded };
}

function main(argv) {
  const args = [...argv];
  const mode = args[0]?.startsWith("--") ? args.shift() : "--key";
  if (!["--key", "--inputs", "--left-out", "--remove"].includes(mode) || args.length > 1 || (mode === "--remove" && args.length)) {
    console.error("usage: node .github/test-input-key.mjs [--inputs|--left-out] [<commit>] | --remove");
    process.exitCode = 2;
    return;
  }
  const result = commitKey(args[0] ?? "HEAD");
  if (mode === "--inputs") console.log(result.lines.join("\n"));
  else if (mode === "--left-out") console.log([...result.excluded].sort().join("\n"));
  else if (mode === "--remove") {
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
    for (const path of result.excluded) rmSync(`${root}/${path}`, { force: true, recursive: true });
    console.log(`removed ${result.excluded.size} files the tests do not read`);
  }
  else console.log(`key=${result.key}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main(process.argv.slice(2));
