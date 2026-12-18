// SPDX-License-Identifier: Apache-2.0
// The tests of .github/test-only-fix.mjs (#955) that need the installed dependencies: Vitest's file list and the shard
// sequencer. The change scope job runs .github/test-ci-tools.mjs before any install; `verify (lts/*)` runs this file after
// its install.
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const fix = await import("./test-only-fix.mjs");

test("the shard inputs come from Vitest's list, the shard sequencer and the weights (#955)", async () => {
  const inputs = await fix.shardInputs({ TARGET_FILES: "test/a.test.ts test/b.test.ts", FAILED_SHARDS: "2,10" });
  assert.ok(inputs.listed.includes("test/weighted-shard-sequencer.test.ts"));
  assert.ok(inputs.listed.every((file) => /^test\/.+\.test\.[cm]?[jt]s$/.test(file)));
  assert.equal(typeof inputs.partition, "function");
  assert.ok(inputs.weights.files["test/weighted-shard-sequencer.test.ts"] > 0);
  assert.deepEqual(inputs.targets, ["test/a.test.ts", "test/b.test.ts"]);
  assert.deepEqual(inputs.failed, [2, 10]);
  assert.deepEqual((await fix.shardInputs({})).targets, []);
});
test("the shard command runs from the command line (#955)", () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./test-only-fix.mjs", import.meta.url)), "shard", "1", "10"],
    { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: "", TARGET_FILES: "", FAILED_SHARDS: "1" } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /run=true/);
});
