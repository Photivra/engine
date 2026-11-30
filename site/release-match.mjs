// SPDX-License-Identifier: Apache-2.0
// The release-match check of the scheduled January 1 run (#815): that run only moves the footer's year range on, so it
// deploys only when the site's sources on the checked-out commit are those of the latest release tag. Otherwise it fails,
// naming the differing files, and the owner checks them and runs the workflow by hand (a manual run skips this check; the
// publication guard, site/guard.mjs, still applies). Needs the tags and enough history (pages.yml fetches it all for
// a scheduled run). Writes the result to $GITHUB_STEP_SUMMARY when set.
//
//   node site/release-match.mjs
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

/**
 * The files the site is built from: the `pull_request` paths of .github/workflows/pages.yml except the workflow itself
 * (site/test/test-generator.mjs keeps the two lists equal). Git pathspecs.
 */
export const SITE_SOURCES = Object.freeze([
  "site/**", "src/**", "docs/**", "README.md", "CHANGELOG.md", "CITATION.cff", "LICENSE", "NOTICE", "THIRD_PARTY.md",
  "NODE_SUPPORT.md", "package.json", "llms.txt", "scripts/lib/anchors.mjs", "scripts/check-project-identity.mjs",
  "scripts/check-license-policy.mjs"
]);

/** The newest release tag (vX.Y.Z, no pre-release) among `tags`, by version; undefined when there is none. */
export function latestReleaseTag(tags) {
  const releases = tags.map((tag) => ({ tag, parts: tag.match(/^v(\d+)\.(\d+)\.(\d+)$/u) })).filter((item) => item.parts);
  releases.sort((a, b) => {
    for (let i = 1; i <= 3; i += 1) {
      const difference = Number(b.parts[i]) - Number(a.parts[i]);
      if (difference !== 0) return difference;
    }
    return 0;
  });
  return releases[0]?.tag;
}

/** True when a repository path is one of the site's sources (a `dir/**` entry covers everything under dir). */
export function isSiteSource(path) {
  return SITE_SOURCES.some((source) => (source.endsWith("/**") ? path.startsWith(source.slice(0, -2)) : path === source));
}

/**
 * The decision from `git diff --name-only <tag> HEAD` output: the differing site sources, sorted, and the message.
 * @param {string} tag
 * @param {string[]} changedPaths
 */
export function releaseMatch(tag, changedPaths) {
  const differing = [...new Set(changedPaths.filter(isSiteSource))].sort();
  if (differing.length === 0) return { match: true, differing, message: `The site's sources on this commit match ${tag}.` };
  const list = differing.map((path) => `- ${path}`).join("\n");
  return {
    match: false,
    differing,
    message: `The site's sources on this commit differ from ${tag} in ${differing.length} file${differing.length === 1 ? "" : "s"}:\n${list}\n` +
      "Nothing is deployed. Check these changes, then run the Pages workflow by hand on main (Actions, Pages, Run workflow) " +
      "to deploy them with the new year."
  };
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function main() {
  const tag = latestReleaseTag(git(["tag", "--list", "v*"]).split("\n").filter(Boolean));
  if (!tag) throw new Error("No release tag (vX.Y.Z) in this checkout; fetch the tags first");
  const changed = git(["diff", "--name-only", tag, "HEAD", "--", ...SITE_SOURCES.map((source) => `:(glob)${source}`)]).split("\n").filter(Boolean);
  const result = releaseMatch(tag, changed);
  process.stdout.write(`Release match: ${result.message}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Release match: ${result.message}\n`);
  if (!result.match) {
    process.stdout.write(`::error title=Site sources differ from ${tag}::${result.differing.length} site source file(s) changed since ${tag}; nothing is deployed. Check them and run the workflow by hand.\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
