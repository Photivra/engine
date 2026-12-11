// SPDX-License-Identifier: Apache-2.0
// The files each test can reach, for the test-input key (.github/test-input-key.mjs) and the local
// affected-test choice (scripts/affected-tests.mjs). docs/DEVELOPERS.md, "Test once per input".
//
// A reference is any string in a code file that names a file or a folder of the repository: an
// import or export specifier, a dynamic import, `new URL(..., import.meta.url)`, a path given to
// `readFileSync` or `readdirSync`, a script a test spawns, a test file listed in a JSON file. Each
// string is resolved against the file's own folder and against the repository's top folder; a
// `.js` specifier also names the `.ts` file beside it (TypeScript's ES module convention), an
// extensionless one its `.ts`, `.mjs`, `.js` or `index.ts`. A string that names a folder ("src",
// "docs/", the fixed start of `${root}/test/fixtures/${name}`) reaches every file under it.
// A bare word ("site", "docs") names a folder only in a file that uses the file system or spawns a
// process, and only inside the arguments of a call that takes a path (join, resolve, readdirSync,
// new URL, spawnSync, ...): elsewhere such a word is an object key or a label. Comments are ignored; strings are read whole. "." and ".." alone reach nothing (they are how a
// file finds the top folder, and they would make every test depend on every file).
//
// The graph only over-reaches: a string that happens to name a file adds a test, never removes
// one. It can miss a path built from pieces that are not themselves a file or folder name; that is
// why the content key leaves out only unreached Markdown and the documentation site, and why
// scripts/affected-tests-rules.txt sends shared configuration to the whole suite.
import { posix } from "node:path";

/** Files whose strings are read for references. Markdown, images and fixtures are leaves. */
export const CODE = /\.(?:ts|mts|cts|js|mjs|cjs|json)$/u;
/** The Vitest test files: vitest.config.ts includes Vitest's default pattern under test/. */
export const TEST_FILE = /^test\/(?:.+\/)?[^/]+\.test\.(?:ts|mts|mjs|js)$/u;
/** The Vitest configurations: every test depends on them. */
export const TEST_CONFIG = /^vitest(?:\..+)?\.config\.ts$/u;

/** A file that can read a folder by its name. */
export const FILE_SYSTEM = /node:fs|from "fs|from 'fs|require\(["']fs|node:child_process|\bfs\./u;

// A regular-expression literal (a "/" after an operator or an opening bracket) is matched and skipped, so a quote inside
// one does not start a string.
const STRING = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*|(?<=(?:[(,=:[!&|?{};>]|\breturn)\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/gu;

/**
 * The strings of a code file, outside comments. A template literal gives each of its fixed parts
 * (the text between `${...}`), since a fixed part is what can name a file or a folder.
 * @param {string} text
 * @returns {string[]}
 */
export function stringsOf(text) {
  const found = [];
  for (const [match] of text.matchAll(STRING)) {
    if (match[0] === "/") continue;
    const body = match.slice(1, -1);
    if (match[0] === "`") {
      found.push(...body.split(/\$\{[^}]*\}/u));
      // The strings inside the template's expressions: `${join("docs", name)}`.
      for (const [, expression] of body.matchAll(/\$\{([^}]*)\}/gu)) found.push(...stringsOf(expression));
    }
    else found.push(body);
  }
  return found;
}

/**
 * The repository's folders, from its file list: "src", "src/core", ...
 * @param {Iterable<string>} files
 */
export function foldersOf(files) {
  const folders = new Set();
  for (const file of files) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }
  return folders;
}

const SKIP = /^(?:[a-z][a-z0-9+.-]*:|#|\.{1,2}\/?$|\/$)/iu;

/**
 * What one string in `from` names: files (`files`) and folders (`folders`), as repository paths.
 * @param {string} from the file the string is in
 * @param {string} value the string
 * @param {Set<string>} files every file of the repository
 * @param {Set<string>} folders every folder of the repository
 * @returns {{ files: string[], folders: string[] }}
 */
export function resolveReference(from, value, files, folders) {
  const result = { files: [], folders: [] };
  let text = value.trim().replace(/[?#].*$/u, "");
  if (text.length < 2 || /\s/u.test(text) || SKIP.test(text)) return result;
  if (text === "@photivra/engine") return { files: ["package.json"], folders: ["src"] };
  text = text.replace(/\/+$/u, "");
  const bases = [posix.dirname(from), "."];
  for (const base of bases) {
    const joined = posix.normalize(posix.join(base, text.replace(/^\/+/u, base === "." ? "" : "/")));
    if (joined.startsWith("..") || joined === ".") continue;
    const candidates = [joined];
    if (/\.(?:js|mjs)$/u.test(joined)) candidates.push(joined.replace(/\.m?js$/u, ".ts"));
    // An extensionless specifier ("./core", "../src/index") names a module; a bare word ("src") does not.
    if (!/\.[A-Za-z0-9]+$/u.test(joined) && /[/.]/u.test(text)) candidates.push(`${joined}.ts`, `${joined}.mjs`, `${joined}.js`, `${joined}/index.ts`);
    for (const candidate of candidates) {
      if (files.has(candidate)) result.files.push(candidate);
      else if (candidate === joined && folders.has(candidate)) result.folders.push(candidate);
    }
  }
  return result;
}

const PATH_CALL = "(?:join|resolve|relative|readdirSync|readdir|readFileSync|readFile|existsSync|statSync|lstatSync|globSync|glob|opendirSync|URL|spawnSync|spawn|execFileSync|execFile|execSync|exec)";
/** Whether `word` appears as a string inside the arguments of a call that takes a path. */
export function pathArgument(text, word) {
  const quoted = word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`\\b${PATH_CALL}\\s*\\([^;{}]{0,200}?["'\`]${quoted}["'\`/]`, "u").test(text);
}

/**
 * The references of every code file.
 * @param {Map<string, string>} texts code file path -> text
 * @param {Iterable<string>} allFiles every file of the repository
 * @returns {Map<string, { files: Set<string>, folders: Set<string> }>}
 */
export function referenceGraph(texts, allFiles) {
  const files = new Set(allFiles);
  const folders = foldersOf(files);
  const graph = new Map();
  for (const [path, text] of texts) {
    const edges = { files: new Set(), folders: new Set() };
    graph.set(path, edges);
    // The manifest and the lockfile name the package's contents and dependencies, which the package part reads (with
    // the whole-tree key), not the Vitest suite; both are inputs themselves.
    if (path === "package.json" || path === "package-lock.json") continue;
    const readsFiles = FILE_SYSTEM.test(text);
    for (const value of stringsOf(text)) {
      const found = resolveReference(path, value, files, folders);
      for (const file of found.files) if (file !== path) edges.files.add(file);
      const bare = !/[/.]/u.test(value.trim());
      if (!bare || (readsFiles && pathArgument(text, value.trim()))) for (const folder of found.folders) edges.folders.add(folder);
    }
  }
  return graph;
}

/**
 * Every file `start` reaches, itself included: through file references, and through a folder
 * reference to every file under that folder (whose own references are followed too). A file for which `stop`
 * is true is reached but not followed (unless it is a start); with `folders` false, only file references are followed.
 * @param {string[]} start
 * @param {Map<string, { files: Set<string>, folders: Set<string> }>} graph
 * @param {string[]} allFiles
 * @returns {Set<string>}
 */
export function reachable(start, graph, allFiles, stop = () => false, folders = true) {
  const seen = new Set();
  const doneFolders = new Set();
  const stack = [...start];
  while (stack.length) {
    const path = stack.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    if (stop(path) && !start.includes(path)) continue;
    const edges = graph.get(path);
    if (!edges) continue;
    for (const file of edges.files) if (!seen.has(file)) stack.push(file);
    for (const folder of folders ? edges.folders : []) {
      if (doneFolders.has(folder)) continue;
      doneFolders.add(folder);
      const prefix = `${folder}/`;
      for (const file of allFiles) if (file.startsWith(prefix) && !seen.has(file)) stack.push(file);
    }
  }
  return seen;
}

/**
 * The entry points of the Vitest suite: every test file and every Vitest configuration.
 * @param {string[]} allFiles
 */
export function testEntries(allFiles) {
  return allFiles.filter((file) => TEST_FILE.test(file) || TEST_CONFIG.test(file));
}
