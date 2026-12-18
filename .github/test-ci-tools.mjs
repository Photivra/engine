// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { acceptedRun, proofName } from "./ci-proof.mjs";
import { docsOnlyReason } from "./ci-scope.mjs";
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
  for (const extra of [{ event: "merge_group", head_branch: "gh-readonly-queue/main/pr-12-abc" }, { event: "push", head_branch: "main" }, { event: "workflow_dispatch", head_branch: "main" }])
    assert.equal(accepted(extra), 7);
  for (const extra of [{ conclusion: "failure" }, { status: "in_progress", conclusion: null }, { conclusion: "cancelled" }, { event: "push", head_branch: "feature" },
    { event: "workflow_dispatch", head_branch: "feature" }, { event: "merge_group", head_branch: "gh-readonly-queue/other/pr-1" }, { event: "schedule", head_branch: "main" },
    { event: "pull_request_target" }, { head_sha: "0000000000000000000000000000000000000000" }])
    assert.equal(accepted(extra), undefined, JSON.stringify(extra));
  // The proof's tree must be the run's head tree: a run cannot prove another tree.
  assert.equal(accepted({}, "1111111111111111111111111111111111111111"), undefined);
  assert.equal(accepted({}, "main"), undefined);
  // A pull request's run also proves a merge of its head (the merge queue's commit has that head as a parent); other events do not.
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

// #956: the smoke list a pull request runs on the other Node.js lines.
test("the line smoke list names existing test files, and --among keeps only listed ones (#956)", async () => {
  const { LINE_SMOKE_TESTS, smokeFiles } = await import("./line-smoke.mjs");
  const { existsSync } = await import("node:fs");
  for (const file of LINE_SMOKE_TESTS) assert.ok(existsSync(fileURLToPath(new URL(`../${file}`, import.meta.url))), file);
  assert.ok(LINE_SMOKE_TESTS.includes("test/lens-catalogue-optics-pins.test.ts"), "the one engine difference between lines in the history");
  assert.deepEqual(smokeFiles([]), [...LINE_SMOKE_TESTS]);
  assert.deepEqual(smokeFiles(["--among", "test/a.test.ts", "test/backends.test.ts", "test/color-patches.test.ts"]), ["test/color-patches.test.ts", "test/backends.test.ts"]);
  assert.deepEqual(smokeFiles(["--among"]), []);
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./line-smoke.mjs", import.meta.url)), "--among", "test/backends.test.ts"], { encoding: "utf8" });
  assert.equal(run.stdout, "test/backends.test.ts\n");
});

// #955: a test-only fix after a failed run reruns only what it fixed.
const fix = await import("./test-only-fix.mjs");
const sha = (digit) => String(digit).repeat(40);
test("a test-only change modifies files under test/ only, and none that decides the shards (#955)", () => {
  assert.deepEqual(fix.parseNameStatus("M\ttest/a.test.ts\nD\ttest/b.ts\n"), [{ status: "M", path: "test/a.test.ts" }, { status: "D", path: "test/b.ts" }]);
  assert.equal(fix.changeReason([{ status: "M", path: "test/a.test.ts" }, { status: "M", path: "test/helpers/x.ts" }]), undefined);
  assert.match(fix.changeReason([]), /no change/);
  assert.match(fix.changeReason([{ status: "M", path: "src/index.ts" }]), /src\/index\.ts is not under test\//);
  assert.match(fix.changeReason([{ status: "M", path: "vitest.config.ts" }]), /not under test\//);
  assert.match(fix.changeReason([{ status: "M", path: "scripts/build-kernels.mjs" }]), /not under test\//);
  assert.match(fix.changeReason([{ status: "A", path: "test/new.test.ts" }]), /added, deleted or renamed \(status A\)/);
  assert.match(fix.changeReason([{ status: "D", path: "test/old.test.ts" }]), /status D/);
  assert.match(fix.changeReason([{ status: "M", path: "test/shard-weights.json" }]), /decides the coverage shards/);
  assert.match(fix.changeReason([{ status: "M", path: "test/helpers/weighted-shard-sequencer.ts" }]), /decides the coverage shards/);
});
const pullRun = (extra = {}) => ({ id: 41, event: "pull_request", pull_requests: [{ number: 959 }], status: "completed", conclusion: "failure",
  head_sha: sha(1), created_at: "2026-12-18T18:00:00Z", ...extra });
test("only this pull request's earlier, completed and failed run can be the base (#955)", () => {
  assert.equal(fix.baseRunReason(pullRun(), 959, sha(2)), undefined);
  assert.match(fix.baseRunReason(undefined, 959, sha(2)), /no earlier run/);
  assert.match(fix.baseRunReason(pullRun({ event: "push" }), 959, sha(2)), /not a pull request run/);
  assert.match(fix.baseRunReason(pullRun({ pull_requests: [{ number: 1 }] }), 959, sha(2)), /not this pull request's/);
  assert.match(fix.baseRunReason(pullRun({ pull_requests: undefined }), 959, sha(2)), /not this pull request's/);
  assert.match(fix.baseRunReason(pullRun({ status: "in_progress", conclusion: null }), 959, sha(2)), /has not completed/);
  // A cancelled or partial run is not a base, and neither is a run that passed.
  assert.match(fix.baseRunReason(pullRun({ conclusion: "cancelled" }), 959, sha(2)), /ended with cancelled/);
  assert.match(fix.baseRunReason(pullRun({ conclusion: "success" }), 959, sha(2)), /ended with success/);
  assert.match(fix.baseRunReason(pullRun(), 959, sha(1)), /did not test an earlier head/);
  assert.match(fix.baseRunReason(pullRun({ head_sha: "main" }), 959, sha(2)), /did not test an earlier head/);
  const runs = [pullRun({ id: 40, created_at: "2026-12-18T17:00:00Z" }), pullRun(), pullRun({ id: 42, created_at: "2026-12-18T19:00:00Z" }),
    pullRun({ id: 43, created_at: "2026-12-18T20:00:00Z", pull_requests: [{ number: 1 }] }), pullRun({ id: 44, created_at: "2026-12-18T21:00:00Z", pull_requests: null })];
  assert.equal(fix.previousRun(runs, 959, 42).id, 41);
  assert.equal(fix.previousRun(runs, 959, 99).id, 42);
  assert.equal(fix.previousRun([], 959, 42), undefined);
});
const job = (name, conclusion = "success", failed = [], extra = {}) => ({ id: name.length, name, status: "completed", conclusion,
  steps: [{ name: "Checkout", conclusion: "success" }, ...failed.map((step) => ({ name: step, conclusion: "failure" }))], ...extra });
const passingJobs = () => [job("change scope"), job("licence scan"), job("main smoke", "skipped"), job("verify (22.13.0)"), job("verify (lts/*)")];
test("a run qualifies only when every failure is at a test step (#955)", () => {
  const sorted = fix.failedJobs([...passingJobs(), job("test (22.13.0, 1/4)", "failure", ["Test suite, this part"], { id: 7 }),
    job("coverage shard (3/10)", "failure", ["Tests with coverage, this quarter"]), job("coverage shard (10/10)", "failure", ["Tests with coverage, this quarter"]),
    job("hash locks (macos-latest)", "failure", ["x64 hash locks, checked against their arm64 hashes (Photivra/engine#508)"]),
    job("verify (node)", "failure", ["Require every part of this line to have passed"]),
    job("verify (lts/*)", "failure", ["Require the scope and every coverage shard to have passed"])]);
  assert.deepEqual(sorted, { parts: [{ id: 7, line: "22.13.0", part: 1 }], shards: [3, 10], hashLocks: true });
  assert.deepEqual(fix.failedJobs([job("verify (lts/*)", "failure", ["Merge the ten parts (coverage gate, thresholds enforced)"]), job("hash locks (macos-latest)", "failure", ["Hash-lock tests"])]),
    { parts: [], shards: [], hashLocks: true });
  assert.match(fix.failedJobs(passingJobs()).reason, /no failed job/);
  assert.match(fix.failedJobs([job("test (node, 2/4)", "cancelled")]).reason, /ended with cancelled/);
  assert.match(fix.failedJobs([{ ...job("test (node, 2/4)"), status: "in_progress" }]).reason, /has not completed/);
  // A failure outside a test step (an install, a build, a static gate, the package part, the licence scan) runs the full CI.
  for (const [name, steps] of [["test (node, 2/4)", ["Install"]], ["test (node, package)", ["Packed consumer acceptance"]], ["test (node, 2/4)", []],
    ["test (node, 2/4)", ["Test suite, this part", "Install"]], ["coverage shard (3/10)", ["Install"]], ["coverage shard (11/10)", ["Tests with coverage, this quarter"]],
    ["hash locks (macos-latest)", ["Install"]], ["verify (lts/*)", ["Verify static and policy gates"]], ["verify (node)", ["Checkout"]], ["licence scan", ["Check licence and copyright policy"]]])
    assert.match(fix.failedJobs([job(name, "failure", steps)]).reason, /failed outside its test step/, `${name}: ${steps}`);
  assert.match(fix.failedJobs([{ name: "test (node, 2/4)", status: "completed", conclusion: "failure" }]).reason, /no failed step/);
});
test("the failing files and the test merge are read from the job logs (#955)", () => {
  // Excerpts of run 43810247569 (a test part) and of a change scope job's checkout, as the API returns them.
  const testLog = "2026-11-16T05:38:05.0805450Z \u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m test/lens-catalogue-optics-pins.test.ts\u001b[2m > \u001b[22mcatalogue captures\n" +
    "2026-11-16T05:38:05Z  FAIL  test/b.test.mjs\n FAIL test/lens-catalogue-optics-pins.test.ts > again\n Test Files  1 failed\n";
  assert.deepEqual(fix.failingFiles(testLog), ["test/b.test.mjs", "test/lens-catalogue-optics-pins.test.ts"]);
  assert.deepEqual(fix.failingFiles("Error: Process completed with exit code 1.\n"), []);
  const scopeLog = `2026-12-18T18:31:39.1964883Z HEAD is now at 4e047db Merge ${sha(6)} into ${sha(7)}\n`;
  assert.deepEqual(fix.testMerge(scopeLog), { head: sha(6), base: sha(7) });
  assert.equal(fix.testMerge("HEAD is now at 4e047db Release 2.31.0\n"), undefined);
});
test("the targets are the changed tests and every test that imports or names a changed helper or fixture (#955)", () => {
  const sources = new Map([
    ["test/a.test.ts", 'import { x } from "./helpers/x.js";\nimport { y } from "../src/y.js";'],
    ["test/b.test.ts", 'const z = await import("./helpers/z.ts");'],
    ["test/helpers/z.ts", 'export * from "./x.js";'],
    ["test/helpers/x.ts", "export const x = 1;"],
    ["test/c.test.mjs", 'const data = readFileSync(new URL("./fixtures/table.json", import.meta.url));'],
    ["test/d.test.ts", '// import "./helpers/w.js" is only a comment\nimport "vitest";'],
    ["test/helpers/w.ts", "export {};"],
    ["test/fixtures/table.json", "{}"]
  ]);
  assert.deepEqual(fix.targetFiles(["test/a.test.ts"], sources), { files: ["test/a.test.ts"] });
  assert.deepEqual(fix.targetFiles(["test/helpers/x.ts"], sources), { files: ["test/a.test.ts", "test/b.test.ts"] });
  assert.deepEqual(fix.targetFiles(["test/fixtures/table.json", "test/d.test.ts"], sources), { files: ["test/c.test.mjs", "test/d.test.ts"] });
  assert.match(fix.targetFiles(["test/helpers/w.ts"], sources).reason, /no test file imports or names test\/helpers\/w\.ts/);
  assert.deepEqual(fix.relativeImports("test/sub/e.test.ts", 'import a from "../helpers/a.mjs"; import b from "./b.cjs"; import c from "./c.json" with { type: "json" }; import "node:fs";'),
    ["test/helpers/a.mjs", "test/helpers/a.mts", "test/sub/b.cjs", "test/sub/b.cts", "test/sub/c.json"]);
});
test("every failing file must be a target, and every passed coverage part must be kept (#955)", () => {
  assert.equal(fix.failuresReason([{ job: "test (node, 1/4)", files: ["test/a.test.ts"] }], ["test/a.test.ts"]), undefined);
  assert.equal(fix.failuresReason([], []), undefined);
  assert.match(fix.failuresReason([{ job: "test (node, 1/4)", files: [] }], []), /names no failing test file/);
  assert.match(fix.failuresReason([{ job: "test (node, 1/4)", files: ["test/a.test.ts", "test/flaky.test.ts"] }], ["test/a.test.ts"]),
    /test\/flaky\.test\.ts failed in test \(node, 1\/4\) but B does not change it/);
  const kept = Array.from({ length: 10 }, (_, i) => ({ name: `coverage-part-${i + 1}`, expired: false }));
  assert.equal(fix.coverageReason(kept, []), undefined);
  assert.equal(fix.coverageReason(kept.filter((a) => a.name !== "coverage-part-4"), [4]), undefined);
  assert.match(fix.coverageReason(kept.filter((a) => a.name !== "coverage-part-4"), []), /coverage part 4 is not kept/);
  assert.match(fix.coverageReason(kept.map((a) => ({ ...a, expired: a.name === "coverage-part-9" })), []), /coverage part 9 is not kept/);
});
test("a coverage shard runs when it failed or holds a target, and takes the earlier part otherwise (#955)", () => {
  const partition = (files, count) => Array.from({ length: count }, (_, i) => files.filter((_, j) => j % count === i));
  const context = { listed: ["test/a.test.ts", "test/b.test.ts", "test/c.test.ts"], partition, weights: { files: {} }, targets: ["test/b.test.ts"], failed: [3] };
  assert.equal(fix.shardDecision(1, 3, context), false);
  assert.equal(fix.shardDecision(2, 3, context), true);
  assert.equal(fix.shardDecision(3, 3, context), true);
  assert.equal(fix.shardDecision(4, 3, context), false);
  assert.equal(fix.shardRuns(1, ["test/x.test.ts"], [], []), false);
});

// A fake of the API and of git for `decide`, from one earlier run that qualifies; each case breaks one condition.
function fixContext(change = {}) {
  const head = sha(2), earlier = sha(1), base = sha(3);
  const jobs = [...passingJobs(), job("test (node, 1/4)", "failure", ["Test suite, this part"], { id: 70 }), job("coverage shard (2/10)", "failure", ["Tests with coverage, this quarter"])];
  const responses = {
    runs: { workflow_runs: [pullRun({ id: 41, head_sha: earlier })] },
    jobs: { jobs },
    scopeLog: `HEAD is now at abc Merge ${earlier} into ${base}\n`,
    testLog: " FAIL  test/a.test.ts > a\n",
    artifacts: { artifacts: Array.from({ length: 10 }, (_, i) => ({ name: `coverage-part-${i + 1}`, expired: false })).filter((a) => a.name !== "coverage-part-2") },
    nameStatus: "M\ttest/a.test.ts\n",
    earlierChange: "src/index.ts\n",
    ...change.responses
  };
  const calls = [];
  const api = async (path, raw) => {
    calls.push(path);
    if (change.apiError && path.includes(change.apiError)) throw new Error(`${path}: HTTP 500`);
    if (path.includes("/workflows/ci.yml/runs")) return responses.runs;
    if (path.endsWith("/jobs?filter=latest&per_page=100")) return responses.jobs;
    if (path.includes("/jobs/") && path.endsWith("/logs")) { assert.equal(raw, true); return path.includes(`/jobs/${jobs.find((j) => j.name === "change scope").id}/`) ? responses.scopeLog : responses.testLog; }
    if (path.includes("/artifacts")) return responses.artifacts;
    throw new Error(`unexpected ${path}`);
  };
  const git = (...args) => {
    if (args[0] === "rev-parse") return change.base ?? base;
    if (args[0] === "fetch") return "";
    if (args[1] === "--name-status") return responses.nameStatus;
    return responses.earlierChange;
  };
  return {
    calls, context: {
      env: { GITHUB_EVENT_NAME: "pull_request", GITHUB_REPOSITORY: "Photivra/engine", GITHUB_REPOSITORY_ID: "1001", GITHUB_RUN_ID: "50", ...change.env },
      event: change.event ?? { pull_request: { number: 959, head: { sha: head, ref: "feature", repo: { id: 1001 } } } },
      api, git, sources: () => new Map([["test/a.test.ts", 'import "../src/index.js";'], ["test/backends.test.ts", ""]])
    }
  };
}
test("decide: a test-only fix of a failed run is targeted, with its record (#955)", async () => {
  const { context } = fixContext();
  const decision = await fix.decide(context);
  assert.deepEqual(decision.record, { schema: "photivra-test-only-fix/1", pullRequest: 959, baseRun: 41, baseHead: sha(1), head: sha(2), base: sha(3),
    changed: ["test/a.test.ts"], targets: ["test/a.test.ts"], failingTests: [{ job: "test (node, 1/4)", files: ["test/a.test.ts"] }], failedShards: [2],
    hashLocksFailed: false, hashLocksRun: false });
  assert.deepEqual(fix.planOutputs(decision), [["targeted", "true"], ["base_run", "41"], ["files", "test/a.test.ts"], ["hash_locks", "false"], ["failed_shards", "2"]]);
  assert.deepEqual(fix.planOutputs({ reason: "x" }), [["targeted", "false"]]);
  // A changed hash-lock file reruns the macOS locks.
  const locks = await fix.decide(fixContext({ responses: { nameStatus: "M\ttest/canonical-json-identity.test.ts\nM\ttest/a.test.ts\n" } }).context);
  assert.equal(locks.record.hashLocksRun, true);
});
test("decide: anything else, or any doubt, runs the full CI (#955)", async () => {
  const reason = async (change) => (await fix.decide(fixContext(change).context)).reason;
  assert.match(await reason({ env: { GITHUB_EVENT_NAME: "push" } }), /not a pull request/);
  assert.match(await reason({ event: { pull_request: { number: 959, head: { sha: sha(2), ref: "f", repo: { id: 2002 } } } } }), /another repository/);
  assert.match(await reason({ event: {} }), /another repository/);
  assert.match(await reason({ responses: { runs: { workflow_runs: [] } } }), /no earlier run/);
  assert.match(await reason({ responses: { runs: { workflow_runs: [pullRun({ conclusion: "cancelled" })] } } }), /ended with cancelled/);
  assert.match(await reason({ responses: { jobs: { jobs: [...passingJobs(), job("verify (lts/*)", "failure", ["Build"])] } } }), /failed outside its test step/);
  assert.match(await reason({ responses: { jobs: { jobs: [job("test (node, 1/4)", "failure", ["Test suite, this part"])] } } }), /test merge was not found/);
  assert.match(await reason({ responses: { scopeLog: "nothing\n" } }), /test merge was not found/);
  assert.match(await reason({ responses: { scopeLog: `HEAD is now at abc Merge ${sha(4)} into ${sha(3)}\n` } }), /test merge was not found/);
  // The base moved: the engine code may differ.
  assert.match(await reason({ base: sha(5) }), /tested base 3{40}, this run tests 5{40}/);
  // The engine code, a script or the build changed.
  assert.match(await reason({ responses: { nameStatus: "M\ttest/a.test.ts\nM\tsrc/index.ts\n" } }), /src\/index\.ts is not under test\//);
  assert.match(await reason({ responses: { earlierChange: "README.md\n" } }), /was docs-only and ran no tests/);
  assert.match(await reason({ responses: { nameStatus: "M\ttest/helpers/unused.ts\n" } }), /no test file imports or names/);
  // A test that failed and is not fixed (a retry would hide it).
  assert.match(await reason({ responses: { testLog: " FAIL  test/flaky.test.ts\n FAIL  test/a.test.ts\n" } }), /test\/flaky\.test\.ts failed/);
  // The earlier run's passed coverage parts expired (one day).
  assert.match(await reason({ responses: { artifacts: { artifacts: [] } } }), /coverage part 1 is not kept/);
  await assert.rejects(fix.decide(fixContext({ apiError: "/artifacts" }).context), /HTTP 500/);
});
test("the API helper sends the token and reads JSON or text, and fails on an HTTP error (#955)", async () => {
  const seen = [];
  const fetch = async (url, init) => { seen.push([url, init.headers.authorization]); return { ok: !url.includes("bad"), status: 404, json: async () => ({ a: 1 }), text: async () => "log" }; };
  const api = fix.restApi({ GITHUB_TOKEN: "t" }, fetch);
  assert.deepEqual(await api("/x"), { a: 1 });
  assert.equal(await api("/y", true), "log");
  await assert.rejects(api("/bad"), /\/bad: HTTP 404/);
  assert.deepEqual(seen[0], ["https://api.github.com/x", "Bearer t"]);
  const other = fix.restApi({ GITHUB_API_URL: "https://ghe.example", GITHUB_TOKEN: "t" }, fetch);
  await other("/z");
  assert.equal(seen.at(-1)[0], "https://ghe.example/z");
});
test("the test sources are every script and JSON file under test/ (#955)", (t) => {
  const root = mkdtempSync(join(tmpdir(), "test-sources-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "helpers"));
  writeFileSync(join(root, "a.test.ts"), "a");
  writeFileSync(join(root, "helpers", "b.mjs"), "b");
  writeFileSync(join(root, "c.json"), "{}");
  writeFileSync(join(root, "d.png"), "");
  const sources = fix.testSources(root);
  assert.deepEqual([...sources.keys()].map((path) => path.slice(root.length + 1)).sort(), ["a.test.ts", "c.json", "helpers/b.mjs"]);
});
test("the plan command gives the full CI outside a pull request, with its output (#955)", (t) => {
  const root = mkdtempSync(join(tmpdir(), "test-only-fix-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, "output.txt");
  writeFileSync(output, "");
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./test-only-fix.mjs", import.meta.url)), "plan"],
    { encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: "push", GITHUB_EVENT_PATH: "", GITHUB_OUTPUT: output } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Full CI: not a pull request\./);
  assert.equal(readFileSync(output, "utf8"), "targeted=false\n");
  const usage = spawnSync(process.execPath, [fileURLToPath(new URL("./test-only-fix.mjs", import.meta.url)), "other"], { encoding: "utf8" });
  assert.notEqual(usage.status, 0);
  assert.match(usage.stderr, /usage: test-only-fix\.mjs plan \| shard <k> <n>/);
});
test("the plan command writes the record and the outputs, and an error gives the full CI (#955)", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "test-only-fix-plan-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { GITHUB_OUTPUT: join(root, "output.txt"), RUNNER_TEMP: root };
  writeFileSync(env.GITHUB_OUTPUT, "");
  await fix.plan(() => fixContext().context, env);
  assert.equal(readFileSync(env.GITHUB_OUTPUT, "utf8"), "targeted=true\nbase_run=41\nfiles=test/a.test.ts\nhash_locks=false\nfailed_shards=2\n");
  assert.equal(JSON.parse(readFileSync(join(root, "test-only-fix.json"), "utf8")).baseRun, 41);
  writeFileSync(env.GITHUB_OUTPUT, "");
  await fix.plan(() => fixContext({ apiError: "/jobs?" }).context, { GITHUB_OUTPUT: env.GITHUB_OUTPUT });
  assert.equal(readFileSync(env.GITHUB_OUTPUT, "utf8"), "targeted=false\n");
  // Without RUNNER_TEMP the record is printed only.
  await fix.plan(() => fixContext().context, {});
});
test("the shard command prints its decision; the step context and shard inputs read this checkout (#955)", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "test-only-fix-shard-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { GITHUB_OUTPUT: join(root, "output.txt") };
  writeFileSync(env.GITHUB_OUTPUT, "");
  const inputs = { listed: ["test/a.test.ts", "test/b.test.ts"], partition: (files, count) => [files.slice(0, 1), files.slice(1)].slice(0, count), weights: { files: {}, alone: [] }, targets: ["test/b.test.ts"], failed: [] };
  await fix.shard("1", "2", async () => inputs, env);
  await fix.shard("2", "2", async () => inputs, env);
  assert.equal(readFileSync(env.GITHUB_OUTPUT, "utf8"), "run=false\nrun=true\n");
  const event = join(root, "event.json");
  writeFileSync(event, JSON.stringify({ pull_request: { number: 1 } }));
  const context = fix.stepContext({ GITHUB_EVENT_PATH: event });
  assert.equal(context.event.pull_request.number, 1);
  assert.match(context.git("rev-parse", "HEAD"), /^[0-9a-f]{40}$/);
  assert.equal(typeof context.api, "function");
  assert.ok(context.sources().has("test/helpers/weighted-shard-sequencer.ts"));
  assert.deepEqual(fix.stepContext({}).event, {});
});
