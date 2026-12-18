// SPDX-License-Identifier: Apache-2.0
// The smoke tests a pull request runs on the Node.js lines other than the primary leg (Photivra/engine#956).
//
// A pull request runs the whole suite once, under coverage, on the primary leg (Node 24, the coverage shards). The other
// lines run their `package` part (the build and the packed-consumer acceptance) and this list instead of the four full
// parts. Pushes to main run the four full parts on every line, and publish.yml requires them on the tree it publishes, so
// every supported line is tested in full before a release.
//
// The list is the tests that have caught, or could catch, a difference between Node.js lines (the CI history of
// 2.14.0 to 2.31.0, #956):
// - the bit-identity hash locks that main's smoke run also checks;
// - test/lens-catalogue-optics-pins.test.ts: Node 22's V8 rounded `x ** y` differently in the last bit (2.25.0, run
//   43810247569); the only engine difference between lines in that history;
// - test/color-patches.test.ts: it failed on Node 22 only in run 41328058630 (2.14.0);
// - the WebAssembly kernel kit's loader, module and backend choice, which depend on the engine's WebAssembly support.
//
//   node .github/line-smoke.mjs                  prints the files, one argument each, for `npx vitest run`
//   node .github/line-smoke.mjs --among <files>  prints those of them that are on the list (a test-only fix's targets, #955)
import console from "node:console";
import process from "node:process";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const LINE_SMOKE_TESTS = Object.freeze([
  "test/native-environment-bit-identity.test.ts",
  "test/stabilization-evaluation-identity.test.ts",
  "test/canonical-json-identity.test.ts",
  "test/jpeg-reference-byte-parity.test.ts",
  "test/poc-projection-reuse.test.ts",
  "test/lens-catalogue-optics-pins.test.ts",
  "test/color-patches.test.ts",
  "test/kernels-kit.test.ts",
  "test/kernel-module.test.mjs",
  "test/backends.test.ts"
]);

/** The smoke files to run: the whole list, or with `--among`, the listed files among the given ones. */
export function smokeFiles(argv) {
  if (argv[0] !== "--among") return [...LINE_SMOKE_TESTS];
  const among = new Set(argv.slice(1));
  return LINE_SMOKE_TESTS.filter((file) => among.has(file));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) console.log(smokeFiles(process.argv.slice(2)).join(" "));
