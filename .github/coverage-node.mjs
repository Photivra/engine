// SPDX-License-Identifier: Apache-2.0
// Whether all ten coverage shards ran on this runner's Node.js release (docs/DEVELOPERS.md, "Test once per input").
//
//   node .github/coverage-node.mjs <folder> <count>   prints same=true when <folder> holds node-1.txt .. node-<count>.txt,
//                                                       each this process's version; same=false otherwise
//
// `verify (lts/*)` names the keyed coverage proof with its own release, so a later run on that release skips the shards;
// a part run on another release does not prove that release. Never fails the step: same=false names no proof.
import console from "node:console";
import process from "node:process";
import { appendFileSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * @param {Map<string, string>} parts file name -> its text
 * @param {number} count how many shards
 * @param {string} here this runner's version
 * @returns {{ same: boolean, reason: string }}
 */
export function sameNode(parts, count, here) {
  const expected = Array.from({ length: count }, (_, i) => `node-${i + 1}.txt`);
  const names = [...parts.keys()].sort();
  if (names.length !== count || expected.some((name) => !parts.has(name)))
    return { same: false, reason: `expected ${expected.join(", ")}; found ${names.join(", ") || "none"}` };
  for (const name of expected) {
    const version = parts.get(name).trim();
    if (version !== here) return { same: false, reason: `${name} ran on ${version || "an unknown release"}, not ${here}` };
  }
  return { same: true, reason: `all ${count} parts ran on ${here}` };
}

function main([folder, count]) {
  let result;
  try {
    const parts = new Map(readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), "utf8")]));
    result = sameNode(parts, Number(count), process.version);
  } catch (error) {
    result = { same: false, reason: error.message };
  }
  console.log(`${result.same ? "Same release" : "No coverage proof is named"}: ${result.reason}.`);
  console.log(`same=${result.same}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `same=${result.same}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main(process.argv.slice(2));
