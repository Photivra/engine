// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { acceptedRun, listingKey, proofName } from "./ci-proof.mjs";
import { inputKey, leftOut, mayLeaveOut } from "./test-input-key.mjs";
import { sameNode } from "./coverage-node.mjs";
import { docsOnlyReason } from "./ci-scope.mjs";
import { TEST_FILE } from "../scripts/lib/test-references.mjs";
import { coverageDecision } from "./coverage-parts.mjs";

const readers = [{ file: "test/fast-flag-convention.test.ts", text: 'new URL("../docs/API_STYLE.md", import.meta.url)' }];

test("a change to Markdown that no test reads is docs-only", () => {
  assert.equal(docsOnlyReason(["README.md", "docs/WEBGPU.md"], readers), undefined);
});
test("Markdown that a test reads runs the tests", () => {
  assert.match(docsOnlyReason(["docs/API_STYLE.md"], readers), /read by test\/fast-flag-convention/);
});
test("a path named only in a comment is not read by that test (ci-10 in #703)", () => {
  const commented = [{ file: "test/capture-bundle.test.ts", text: 'import { readFileSync } from "node:fs";\n// The rows are listed in CHANGELOG.md.\n/* and in\n docs/IMAGE_PLANE.md */\nconst x = 1;' }];
  assert.equal(docsOnlyReason(["CHANGELOG.md", "docs/IMAGE_PLANE.md"], commented), undefined);
  // A string after a comment on the same line, a string holding `//` (a URL) and a template literal still count.
  const afterComment = [{ file: "test/a.test.ts", text: '/* note */ const p = "../CHANGELOG.md";' }];
  assert.match(docsOnlyReason(["CHANGELOG.md"], afterComment), /CHANGELOG\.md is read by test\/a\.test\.ts/);
  const url = [{ file: "test/b.test.ts", text: 'const base = "https://example.org/"; const doc = new URL("../docs/WEBGPU.md", import.meta.url); // c' }];
  assert.match(docsOnlyReason(["docs/WEBGPU.md"], url), /read by test\/b\.test\.ts/);
  const template = [{ file: "test/c.test.ts", text: "const doc = `${root}//docs/USAGE.md`;" }];
  assert.match(docsOnlyReason(["docs/USAGE.md"], template), /read by test\/c\.test\.ts/);
});
test("any non-Markdown file, code directory or empty diff runs the tests", () => {
  assert.match(docsOnlyReason(["docs/validation/tier-acceptance-report-v1.json"], readers), /not Markdown/);
  assert.match(docsOnlyReason(["README.md", "src/index.ts"], readers), /not Markdown/);
  assert.match(docsOnlyReason(["test/fixtures/producer-export-acceptance/README.md"], readers), /code directory/);
  assert.match(docsOnlyReason([".github/pull_request_template.md"], readers), /code directory/);
  assert.match(docsOnlyReason([], readers), /no changed files/);
});
test("a change confined to the documentation site or its design runs no engine tests (#709, gap 2)", () => {
  assert.equal(docsOnlyReason(["site/build.mjs", "site/styles/site.css", "site/package-lock.json", "site/content/404.md"], readers), undefined);
  assert.equal(docsOnlyReason(["docs/design/engine-site.md", "docs/design/screens/site-home.png", "README.md"], readers), undefined);
  assert.match(docsOnlyReason(["site/build.mjs", "src/index.ts"], readers), /src\/index\.ts is not Markdown/);
  assert.match(docsOnlyReason(["site/build.mjs", "scripts/lib/anchors.mjs"], readers), /not Markdown/);
});

const tree = "0123456789abcdef0123456789abcdef01234567";
test("a proof name is the tree, the job and the runtime", () => {
  assert.equal(proofName(tree, "verify", "v24.11.0"), `ci-proof-${tree}-verify-v24.11.0`);
  assert.throws(() => proofName("main", "verify", "v24.11.0"));
});

const repo = 1001;
const ci = ".github/workflows/ci.yml";
const artifact = (run, extra = {}) => ({ expired: false, workflow_run: { id: run, head_repository_id: repo }, ...extra });
const head = "fedcba9876543210fedcba9876543210fedcba98";
const trees = new Map([[head, tree]]);
const intoMain = [{ base: { ref: "main", repo: { id: repo } }, head: { sha: head, repo: { id: repo } } }];
const run = (id, extra = {}) => [id, { id, path: ".github/workflows/ci.yml", head_repository: { id: repo }, event: "pull_request", head_branch: "feature",
  status: "completed", conclusion: "success", head_sha: head, pull_requests: intoMain, ...extra }];
test("a proof counts only from this repository's same workflow and before it expires", () => {
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, tree, trees), 7);
  assert.equal(acceptedRun([artifact(7, { expired: true })], new Map([run(7)]), repo, ci, tree, trees), undefined);
  assert.equal(acceptedRun([artifact(7, { workflow_run: { id: 7, head_repository_id: 2002 } })], new Map([run(7)]), repo, ci, tree, trees), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7, { head_repository: { id: 2002 } })]), repo, ci, tree, trees), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7, { path: ".github/workflows/webgpu.yml" })]), repo, ci, tree, trees), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map(), repo, ci, tree, trees), undefined);
});
test("a proof counts only from a successful run of a proving event on the tree it names", () => {
  const accepted = (extra, wanted = tree) => acceptedRun([artifact(7)], new Map([run(7, extra)]), repo, ci, wanted, trees);
  for (const extra of [{ event: "push", head_branch: "main" }, { event: "workflow_dispatch", head_branch: "main" }])
    assert.equal(accepted(extra), 7);
  for (const extra of [{ conclusion: "failure" }, { status: "in_progress", conclusion: null }, { conclusion: "cancelled" }, { event: "push", head_branch: "feature" },
    { event: "workflow_dispatch", head_branch: "feature" }, { event: "merge_group", head_branch: "gh-readonly-queue/main/pr-1" }, { event: "schedule", head_branch: "main" },
    { event: "pull_request_target" }, { head_sha: "0000000000000000000000000000000000000000" }])
    assert.equal(accepted(extra), undefined, JSON.stringify(extra));
  // The proof's tree must be the run's head tree: a run cannot prove another tree.
  assert.equal(accepted({}, "1111111111111111111111111111111111111111"), undefined);
  assert.equal(accepted({}, "main"), undefined);
  // A pull request's run also proves a merge of its head (the merge commit on main has that head as a parent); other events do not.
  const other = "1111111111111111111111111111111111111111", base = "2222222222222222222222222222222222222222";
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, other, trees, [base, head]), 7);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, other, trees, [base]), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7, { event: "push", head_branch: "main" })]), repo, ci, other, trees, [base, head]), undefined);
});

test("a pull request's proof counts only when its base is main", () => {
  const accepted = (extra, pulls = new Map()) => acceptedRun([artifact(7)], new Map([run(7, extra)]), repo, ci, tree, trees, [], new Map(), pulls);
  assert.equal(accepted({}), 7);
  // Into another branch, into main of another repository, or into main and another branch at once: no proof.
  assert.equal(accepted({ pull_requests: [{ base: { ref: "release", repo: { id: repo } } }] }), undefined);
  assert.equal(accepted({ pull_requests: [{ base: { ref: "main", repo: { id: 2002 } } }] }), undefined);
  assert.equal(accepted({ pull_requests: [...intoMain, { base: { ref: "release", repo: { id: repo } } }] }), undefined);
  // The run lists no pull request (it was merged or closed): the pull requests whose head is the run's head decide.
  assert.equal(accepted({ pull_requests: [] }), undefined);
  assert.equal(accepted({ pull_requests: [] }, new Map([[head, intoMain]])), 7);
  assert.equal(accepted({ pull_requests: [] }, new Map([[head, [{ base: { ref: "release", repo: { id: repo } }, head: { sha: head, repo: { id: repo } } }]]])), undefined);
  assert.equal(accepted({ pull_requests: [] }, new Map([[head, [{ ...intoMain[0], head: { sha: "3".repeat(40), repo: { id: repo } } }]]])), undefined);
  assert.equal(accepted({ pull_requests: [] }, new Map([[head, [{ ...intoMain[0], head: { sha: head, repo: { id: 2002 } } }]]])), undefined);
  assert.equal(accepted({ pull_requests: [] }, new Map([[head, [...intoMain, { base: { ref: "release", repo: { id: repo } }, head: { sha: head, repo: { id: repo } } }]]])), undefined);
  assert.equal(accepted({ pull_requests: undefined }), undefined);
});
test("a manual run on a release tag counts when the tag names the run's head commit", () => {
  const tags = new Map([["v2.28.0", head]]);
  const accepted = (extra, known = tags) => acceptedRun([artifact(7)], new Map([run(7, extra)]), repo, ci, tree, trees, [], known);
  assert.equal(accepted({ event: "workflow_dispatch", head_branch: "v2.28.0" }), 7);
  // The tag must exist and name this commit; a push to it, or a branch or tag of another name, does not count.
  assert.equal(accepted({ event: "workflow_dispatch", head_branch: "v2.28.0" }, new Map()), undefined);
  assert.equal(accepted({ event: "workflow_dispatch", head_branch: "v2.28.0" }, new Map([["v2.28.0", "4".repeat(40)]])), undefined);
  assert.equal(accepted({ event: "push", head_branch: "v2.28.0" }), undefined);
  assert.equal(accepted({ event: "workflow_dispatch", head_branch: "release" }, new Map([["release", head]])), undefined);
});
// #666: each coverage shard leaves one part, its blob report or a proof marker, and the gate decides from the ten parts.
const parts = (kinds) => kinds.map((kind, i) => (kind === "b" ? `blob-${i + 1}-10.json` : `proven-${i + 1}.txt`));
test("the 2.27.0 publish run (nine shards proven, shard 2 ran) passes without a merge", () => {
  assert.deepEqual(coverageDecision(parts([..."pbpppppppp"])), { action: "proven", parts: [1, 3, 4, 5, 6, 7, 8, 9, 10] });
});
test("ten blobs merge; ten markers pass; the order of the files does not matter", () => {
  assert.deepEqual(coverageDecision(parts([..."bbbbbbbbbb"]).reverse()), { action: "merge" });
  assert.deepEqual(coverageDecision(parts([..."pppppppppp"])), { action: "proven", parts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
  assert.deepEqual(coverageDecision(["blob-1-4.json", "proven-2.txt", "blob-3-4.json", "blob-4-4.json"], 4), { action: "proven", parts: [2] });
});
test("a missing part fails and names it", () => {
  const nine = parts([..."pbpppppppp"]).filter((name) => !name.startsWith("proven-7."));
  assert.throws(() => coverageDecision(nine), /part 7 of 10 missing/);
  assert.throws(() => coverageDecision([]), /parts 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 of 10 missing/);
});
test("a part present twice (a blob and a marker) fails: a stale part is never merged silently", () => {
  assert.throws(() => coverageDecision([...parts([..."pbpppppppp"]), "blob-3-10.json"]), /part 3 is present twice/);
});
test("any other file fails", () => {
  for (const name of ["blob-11-10.json", "blob-2-8.json", "blob-0-10.json", "proven-02.txt", "notes.txt"])
    assert.throws(() => coverageDecision([...parts([..."bbbbbbbbbb"]), name]), /Unexpected file/, name);
});

const parts10 = (kinds) => [...kinds].map((kind, i) => (kind === "b" ? `blob-${i + 1}-10.json` : `proven-${i + 1}.txt`));
// The command line must run, and decide, from any path: a missed entry check would print nothing and exit 0 (#666).
test("the coverage-parts command decides from a path with a space and through a symbolic link", (t) => {
  const root = mkdtempSync(join(tmpdir(), "coverage parts "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = join(root, "with space", "coverage-parts.mjs"), link = join(root, "link.mjs"), parts = join(root, "parts"), output = join(root, "output.txt");
  mkdirSync(join(root, "with space"));
  mkdirSync(parts);
  copyFileSync(fileURLToPath(new URL("./coverage-parts.mjs", import.meta.url)), script);
  symlinkSync(script, link);
  for (const name of parts10("pbpppppppp")) writeFileSync(join(parts, name), "44453452116\n");
  for (const path of [script, link]) {
    writeFileSync(output, "");
    const run = spawnSync(process.execPath, [path, parts, "10"], { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /action=proven/);
    assert.equal(readFileSync(output, "utf8"), "action=proven\n");
  }
  rmSync(join(parts, "proven-7.txt"));
  const missing = spawnSync(process.execPath, [link, parts, "10"], { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } });
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /::error title=Coverage::Coverage part 7 of 10 missing/);
});

// Test once per input (owner decision 2026-12-11): the content key of the Vitest suite's inputs.
const blob = (path, sha = "a".repeat(40), mode = "100644") => ({ mode, sha, path });
test("the key leaves out only Markdown outside the code folders and the documentation site", () => {
  for (const path of ["README.md", "docs/WEBGPU.md", "site/build.mjs", "site/styles/site.css", "docs/design/screens/home.png"]) assert.equal(mayLeaveOut(path), true, path);
  for (const path of ["src/index.ts", "test/fixtures/a/README.md", "scripts/notes.md", ".github/pull_request_template.md", "docs/validation/report.json", "package.json", ".github/workflows/ci.yml"])
    assert.equal(mayLeaveOut(path), false, path);
});
test("a document a test reaches, through the graph or by name, stays an input", () => {
  const files = ["test/a.test.ts", "test/b.test.ts", "docs/A.md", "docs/B.md", "docs/C.md", "site/x.md", "README.md"];
  const texts = new Map([["test/a.test.ts", 'import { readFileSync } from "node:fs"; readFileSync(new URL("../docs/A.md", import.meta.url));'],
    ["test/b.test.ts", 'it("as docs/B.md says", () => {}); // docs/C.md']]);
  assert.deepEqual([...leftOut(files, texts)].sort(), ["README.md", "docs/C.md", "site/x.md"]);
});
test("the graph alone keeps a document: a folder a test reads, a name relative to a file a configuration loads", () => {
  // Neither writes the document's own repository path, so the coarser by-name net does not catch them.
  const files = ["test/a.test.ts", "vitest.config.ts", "docs/lib/load.mjs", "docs/walk/A.md", "docs/lib/D.md", "docs/E.md"];
  const texts = new Map([
    ["test/a.test.ts", 'import { readdirSync } from "node:fs"; readdirSync(join(root, "docs/walk"));'],
    ["vitest.config.ts", 'import { load } from "./docs/lib/load.mjs";'],
    ["docs/lib/load.mjs", 'import { readFileSync } from "node:fs"; export const load = () => readFileSync(new URL("./D.md", import.meta.url));']]);
  assert.deepEqual([...leftOut(files, texts)], ["docs/E.md"]);
});
test("the key is the sorted inputs: order does not matter, any input byte or mode does, a left-out file does not", () => {
  const entries = [blob("src/a.ts"), blob("README.md", "b".repeat(40)), blob("test/a.test.ts", "c".repeat(40))];
  const { key } = inputKey(entries, new Set(["README.md"]));
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(inputKey([...entries].reverse(), new Set(["README.md"])).key, key);
  assert.equal(inputKey([entries[0], blob("README.md", "d".repeat(40)), entries[2]], new Set(["README.md"])).key, key);
  assert.notEqual(inputKey([blob("src/a.ts", "e".repeat(40)), entries[1], entries[2]], new Set(["README.md"])).key, key);
  assert.notEqual(inputKey([blob("src/a.ts", "a".repeat(40), "100755"), entries[1], entries[2]], new Set(["README.md"])).key, key);
  assert.notEqual(inputKey(entries, new Set()).key, key);
  assert.notEqual(inputKey(entries.slice(0, 2), new Set(["README.md"])).key, key);
  assert.throws(() => inputKey([blob("src/a.ts", "main")], new Set()), /malformed/);
  assert.throws(() => inputKey([blob("README.md")], new Set(["README.md"])), /no inputs/);
});
test("another commit's key comes from its full file list; a truncated or malformed list proves nothing", () => {
  const entries = [blob("src/a.ts"), blob("README.md", "b".repeat(40))];
  const excluded = new Set(["README.md"]);
  const tree = entries.map((entry) => ({ ...entry, type: "blob", size: 1, url: "x" }));
  assert.equal(listingKey({ truncated: false, tree: [...tree, { path: "src", mode: "040000", type: "tree", sha: "f".repeat(40) }] }, excluded), inputKey(entries, excluded).key);
  assert.equal(listingKey({ truncated: true, tree }, excluded), undefined);
  assert.equal(listingKey({ tree }, excluded), undefined);
  assert.equal(listingKey({ truncated: false, tree: [{ ...tree[0], sha: "bad" }] }, excluded), undefined);
  assert.equal(listingKey(undefined, excluded), undefined);
});
test("a keyed proof name is the key, the job and the runtime, apart from tree names", () => {
  const key = "0123456789abcdef".repeat(4);
  assert.equal(proofName(key, "coverage", "v24.11.0"), `ci-proof-k${key}-coverage-v24.11.0`);
  assert.throws(() => proofName(key.slice(1), "coverage", "v24.11.0"));
});
test("a keyed proof counts only from a run whose head commit has that key; no parent rule", () => {
  const key = "0123456789abcdef".repeat(4);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, key, new Map([[head, key]])), 7);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, key, new Map([[head, "f".repeat(64)]])), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, key, new Map([[head, undefined]])), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7, { conclusion: "failure" })]), repo, ci, key, new Map([[head, key]])), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7, { head_repository: { id: 2002 } })]), repo, ci, key, new Map([[head, key]])), undefined);
  // A pull request run whose head is a parent of the checked commit proves that commit's tree, never its key.
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, key, new Map([[head, "f".repeat(64)]]), [head]), undefined);
  assert.equal(acceptedRun([artifact(7)], new Map([run(7)]), repo, ci, tree, new Map([[head, "e".repeat(40)]]), [head]), 7);
});
test("coverage-node: ten parts on this release pass; nine, eleven, a missing one, another release or an empty file do not", () => {
  const parts = (versions) => new Map(versions.map((version, i) => [`node-${i + 1}.txt`, `${version}\n`]));
  const ten = Array(10).fill("v24.12.0");
  assert.equal(sameNode(parts(ten), 10, "v24.12.0").same, true);
  assert.equal(sameNode(parts(ten.slice(1)), 10, "v24.12.0").same, false);
  assert.equal(sameNode(parts([...ten, "v24.12.0"]), 10, "v24.12.0").same, false);
  assert.equal(sameNode(parts(ten.map((v, i) => (i === 4 ? "v24.11.1" : v))), 10, "v24.12.0").same, false);
  assert.equal(sameNode(parts(ten.map((v, i) => (i === 9 ? "" : v))), 10, "v24.12.0").same, false);
  const renamed = parts(ten);
  renamed.delete("node-3.txt");
  renamed.set("node-11.txt", "v24.12.0\n");
  assert.equal(sameNode(renamed, 10, "v24.12.0").same, false);
  assert.equal(sameNode(parts(ten), 10, "v26.1.0").same, false);
});
test("--remove deletes the left-out files of HEAD from the working tree and keeps the inputs; the key does not change", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "photivra-remove-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Without the GIT_* variables a git hook sets (GIT_DIR, GIT_INDEX_FILE, ...): they would point these commands at this
  // repository instead of the temporary one.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const git = (...args) => assert.equal(spawnSync("git", args, { cwd: dir, encoding: "utf8", env }).status, 0, args.join(" "));
  git("init", "-q");
  assert.equal(spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", env }).stdout.trim(), realpathSync(dir));
  mkdirSync(join(dir, "test"));
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "test/a.test.ts"), 'import { readFileSync } from "node:fs"; readFileSync(new URL("../docs/A.md", import.meta.url));\n');
  writeFileSync(join(dir, "docs/A.md"), "read\n");
  writeFileSync(join(dir, "docs/B.md"), "not read\n");
  writeFileSync(join(dir, "README.md"), "not read\n");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "t");
  const script = fileURLToPath(new URL("./test-input-key.mjs", import.meta.url));
  const key = () => spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", env }).stdout;
  const before = key();
  const run = spawnSync(process.execPath, [script, "--remove"], { cwd: dir, encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /removed 2 files/);
  assert.equal(existsSync(join(dir, "docs/A.md")), true);
  assert.equal(existsSync(join(dir, "test/a.test.ts")), true);
  assert.equal(existsSync(join(dir, "docs/B.md")), false);
  assert.equal(existsSync(join(dir, "README.md")), false);
  assert.equal(key(), before);
  assert.notEqual(spawnSync(process.execPath, [script, "--remove", "HEAD"], { cwd: dir, env }).status, 0, "--remove takes no commit");
});

// The workflows use the proofs as decided: these guard the wiring, not GitHub.
test("Vitest collects test files only where the key's reference graph starts (test/)", () => {
  // Vitest's default include is every **/*.{test,spec}.?(c|m)[jt]s?(x); a test file elsewhere would run without the key
  // following what it reads (scripts/lib/test-references.mjs TEST_FILE).
  const files = spawnSync("git", ["ls-files"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const collected = files.filter((path) => /(?:^|\/)[^/]+\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(path) && !path.startsWith("node_modules/"));
  assert.ok(collected.length > 100);
  assert.deepEqual(collected.filter((path) => !TEST_FILE.test(path)), []);  // Nor may a configuration widen what Vitest collects.
  const config = readFileSync(fileURLToPath(new URL("../vitest.config.ts", import.meta.url)), "utf8");
  for (const option of [/\binclude\s*:/gu, /\bdir\s*:/u, /\bprojects\s*:/u, /\bworkspace\s*:/u, /\broot\s*:/u])
    for (const match of config.matchAll(new RegExp(option.source, "gu")))
      assert.match(config.slice(match.index - 200, match.index), /coverage\s*:\s*\{[^}]*$/u, `vitest.config.ts sets ${match[0]} outside coverage`);
  assert.deepEqual(files.filter((path) => /^vitest\.workspace\./u.test(path)), []);
});
const workflow = (name) => readFileSync(fileURLToPath(new URL(`./workflows/${name}`, import.meta.url)), "utf8");
const job = (text, name) => {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.notEqual(start, -1, `no job ${name}`);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[A-Za-z0-9_-]+:\n/u);
  return next === -1 ? rest : rest.slice(0, next + 1);
};
test("ci.yml: the Vitest jobs look up keyed proofs on every event, the package part and the scan the tree", () => {
  const ciText = workflow("ci.yml");
  const testJob = job(ciText, "test");
  assert.match(testJob, /KEYED: \$\{\{ matrix\.part != 'package' && '--key' \|\| '' \}\}/u);
  assert.match(testJob, /find "test-\$\{\{ matrix\.part \}\}" \$KEYED/u);
  assert.match(testJob, /name "test-\$\{\{ matrix\.part \}\}" \$KEYED/u);
  for (const name of ["test", "coverage-shard", "verify-primary", "hash-locks-macos", "licence-scan"])
    assert.doesNotMatch(job(ciText, name), /event_name == 'merge_group'/u, `${name} looks up proofs on one event only`);
  // No merge queue (owner decision 2026-12-11): pull requests merge directly, so ci.yml has no merge_group trigger.
  assert.doesNotMatch(ciText.slice(0, ciText.indexOf("\njobs:")), /^\s+merge_group:/mu);
  assert.match(job(ciText, "coverage-shard"), /find coverage --key/u);
  assert.match(job(ciText, "hash-locks-macos"), /find hash-locks-macos --key[\s\S]*name hash-locks-macos --key/u);
  // Each keyed Vitest job deletes the files its key leaves out before the suite runs.
  for (const [text, name, run] of [[ciText, "test", "Test suite, this part"], [ciText, "coverage-shard", "Tests with coverage, this quarter"],
    [ciText, "hash-locks-macos", "Hash-lock tests"], [workflow("publish.yml"), "coverage-shard", "Tests with coverage, this quarter"]]) {
    const body = job(text, name);
    const removed = body.indexOf("node .github/test-input-key.mjs --remove");
    assert.ok(removed > body.indexOf("- name: Install\n") && removed < body.indexOf(`- name: ${run}\n`), `${name}: the left-out files are deleted after the install, before ${run}`);
  }
  assert.match(job(ciText, "licence-scan"), /find licence-scan\n/u);
  assert.doesNotMatch(job(ciText, "licence-scan"), /--key/u);
});
const stepsOf = (body) => body.split(/\n(?= {6}- )/u).slice(1);
const field = (step, name) => new RegExp(`^ {8}${name}: (.*)$`, "mu").exec(step)?.[1];
test("each keyed Vitest job deletes the left-out files right before its suites, and nothing can mask a failure", () => {
  const ciText = workflow("ci.yml"), publishText = workflow("publish.yml");
  for (const [text, name] of [[ciText, "test"], [ciText, "coverage-shard"], [ciText, "hash-locks-macos"], [publishText, "coverage-shard"]]) {
    const steps = stepsOf(job(text, name));
    const removes = steps.flatMap((step, i) => (step.includes("test-input-key.mjs --remove") ? [i] : []));
    assert.equal(removes.length, 1, `${name}: one removal step`);
    const remove = steps[removes[0]];
    assert.equal(field(remove, "run"), "node .github/test-input-key.mjs --remove", name);
    assert.doesNotMatch(remove, /^ {8}continue-on-error:/mu, name);
    const suites = steps.flatMap((step, i) => (/\bnpx vitest run\b/u.test(step) ? [i] : []));
    assert.ok(suites.length >= 1, `${name}: a Vitest step`);
    for (const i of suites) {
      assert.ok(i > removes[0], `${name}: Vitest step ${i} runs after the removal`);
      assert.equal(field(steps[i], "if"), field(remove, "if"), `${name}: the removal runs whenever Vitest step ${i} does`);
      assert.doesNotMatch(steps[i], /continue-on-error|\|\|\s*true|always\(\)|failure\(\)/u, `${name}: Vitest step ${i} cannot mask a failure`);
    }
    for (const step of steps.slice(removes[0])) assert.doesNotMatch(step, /\bgit\s+(?:checkout|restore|stash|reset)\b/u, `${name}: nothing puts the files back`);
    // Steps that name a proof run only after every earlier step passed.
    for (const step of steps.filter((candidate) => /- name: Name the[^\n]*proof/u.test(candidate)))
      assert.doesNotMatch(step, /continue-on-error|always\(\)|failure\(\)|cancelled\(\)/u, `${name}: ${field(step, "id")}`);
  }
  for (const step of stepsOf(job(ciText, "verify-primary")).filter((candidate) => /- name: Name the[^\n]*proof/u.test(candidate)))
    assert.doesNotMatch(step, /continue-on-error|always\(\)|failure\(\)|cancelled\(\)/u, field(step, "id"));
  const verify = stepsOf(job(ciText, "verify-primary"));
  assert.match(field(verify.find((step) => /id: coverage-name\n/u.test(step)), "if"), /steps\.coverage\.outputs\.found != 'true' && steps\.parts\.outputs\.action == 'merge' && steps\.same-node\.outputs\.same == 'true'$/u);
  assert.match(field(verify.find((step) => /id: proof-name\n/u.test(step)), "if"), /steps\.proof\.outputs\.found != 'true' && \(steps\.parts\.outputs\.action == 'merge' \|\| steps\.coverage\.outputs\.found == 'true'\)$/u);
  // CI runs these tests.
  assert.match(job(ciText, "scope"), /node --test \.github\/test-ci-tools\.mjs/u);
  assert.match(job(ciText, "scope"), /node --test \.github\/test-node-ci-roles\.mjs/u);
});
test("ci.yml: verify (lts/*) keeps the gates on the tree and the coverage on the key, with a smoke check on a proof", () => {
  const verify = job(workflow("ci.yml"), "verify-primary");
  assert.match(verify, /find verify-primary\n/u);
  assert.match(verify, /id: coverage\n[\s\S]*find coverage --key/u);
  assert.match(verify, /Smoke check on the proven inputs[\s\S]*steps\.coverage\.outputs\.found == 'true'[\s\S]*native-environment-bit-identity/u);
  assert.match(verify, /name coverage --key/u);
  assert.match(verify, /Name the coverage proof[\s\S]*steps\.parts\.outputs\.action == 'merge'/u);
  // The coverage proof is named only when all ten parts recorded this runner's Node.js release.
  assert.match(verify, /id: same-node\n {8}if: [^\n]*\n {8}run: node \.github\/coverage-node\.mjs "\$RUNNER_TEMP\/coverage-node" 10\n[\s\S]*Name the coverage proof[\s\S]*steps\.same-node\.outputs\.same == 'true'/u);
  assert.match(job(workflow("ci.yml"), "coverage-shard"), /node -p process\.version[\s\S]*name: coverage-node-\$\{\{ matrix\.shard \}\}/u);
  // The gates run whenever the tree has no proof, a coverage proof or not.
  for (const step of ["Verify static and policy gates", "Build", "Generated documentation and navigation", "Packed consumer acceptance", "Package dry run"]) {
    const at = verify.indexOf(`- name: ${step}\n`);
    assert.notEqual(at, -1, step);
    assert.match(verify.slice(at, verify.indexOf("\n      - name:", at + 1)), /if: steps\.proof\.outputs\.found != 'true'\n/u, step);
  }
  assert.match(job(workflow("ci.yml"), "main-smoke"), /find verify-primary\n/u);
  assert.match(job(workflow("ci.yml"), "scope"), /node scripts\/affected-tests\.mjs check/u);
  assert.match(workflow("publish.yml"), /find coverage \.github\/workflows\/ci\.yml --key/u);
});
