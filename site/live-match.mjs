// SPDX-License-Identifier: Apache-2.0
// The guard of the scheduled January 1 run (#815). That run only moves the footer's year range on, so it publishes only
// when main builds the same site as the one that is live: the commit of the newest successful github-pages deployment,
// built in the same run with the same SITE_BUILD_DATE. The two outputs may differ only in the footer's copyright years
// and the build stamps (the commit hash and the commit date in the sitemap and structured data). Any other difference
// fails the run and lists the pages and files; the owner checks them and runs the workflow by hand (a manual run skips
// this guard; the publication guard, site/guard.mjs, still applies). API errors fail closed, after one retry of a
// transient error. Writes to $GITHUB_OUTPUT and $GITHUB_STEP_SUMMARY when they are set.
//
//   node site/live-match.mjs live-commit                        (needs GITHUB_TOKEN with deployments: read)
//   node site/live-match.mjs compare <live site> <main site> <live commit> <main commit>
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ENVIRONMENT = "github-pages";
const PAGE_SIZE = 30;
const LIST_LIMIT = 50;
const TEXT = /\.(?:html|xml|txt|json|js|mjs|css|svg|webmanifest)$/u;

class TransientError extends Error {}

/**
 * GET a GitHub API path as JSON. A network error, 429 or 5xx is retried once after `retryDelayMs`; anything else that
 * is not 200 throws at once (fail closed).
 */
export async function getJson(path, { apiUrl, token, fetchImpl = fetch, retryDelayMs = 5000 }) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      let response;
      try {
        response = await fetchImpl(`${apiUrl}${path}`, {
          headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28" }
        });
      } catch (error) {
        throw new TransientError(`GitHub API ${path}: ${error.message}`);
      }
      if (response.status === 429 || response.status >= 500) throw new TransientError(`GitHub API ${path}: HTTP ${response.status}`);
      if (response.status !== 200) throw new Error(`GitHub API ${path}: HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      if (!(error instanceof TransientError) || attempt === 2) throw error;
      await delay(retryDelayMs);
    }
  }
}

/**
 * The commit the live site was built from: the newest github-pages deployment whose latest status is "success".
 * Throws when there is none among the newest deployments, or on an API error.
 */
export async function findLiveCommit({ repository, ...options }) {
  const deployments = await getJson(`/repos/${repository}/deployments?environment=${ENVIRONMENT}&per_page=${PAGE_SIZE}`, options);
  if (!Array.isArray(deployments)) throw new Error("GitHub API: the deployments list is not a list");
  for (const deployment of deployments) {
    const statuses = await getJson(`/repos/${repository}/deployments/${deployment.id}/statuses?per_page=1`, options);
    if (Array.isArray(statuses) && statuses[0]?.state === "success") {
      if (!/^[0-9a-f]{40}$/u.test(String(deployment.sha))) throw new Error(`GitHub API: deployment ${deployment.id} has no commit`);
      return { sha: deployment.sha, deploymentId: deployment.id };
    }
  }
  throw new Error(`No successful ${ENVIRONMENT} deployment among the newest ${PAGE_SIZE}; the live site's commit is unknown`);
}

/** A built file's text with the allowed differences replaced by placeholders. */
export function normalize(text, commits) {
  let result = text.replace(/(?:Copyright|©) \d{4}(?:–\d{4})? /gu, "© <years> ");
  for (const commit of commits) result = result.replaceAll(commit, "<commit>").replaceAll(commit.slice(0, 7), "<commit>");
  return result
    .replace(/<lastmod>[^<]*<\/lastmod>/gu, "<lastmod><date></lastmod>")
    .replace(/"dateModified":"[^"]*"/gu, "\"dateModified\":\"<date>\"");
}

function listFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/**
 * The differences between two built sites, ignoring the copyright years and the build stamps of the two commits.
 * @returns {{ path: string, change: "added" | "removed" | "changed" }[]} sorted by path
 */
export function compareSites(liveDir, mainDir, commits) {
  const live = new Set(listFiles(liveDir));
  const main = new Set(listFiles(mainDir));
  const differences = [];
  for (const path of [...new Set([...live, ...main])].sort()) {
    if (!main.has(path)) differences.push({ path, change: "removed" });
    else if (!live.has(path)) differences.push({ path, change: "added" });
    else {
      const a = readFileSync(join(liveDir, path));
      const b = readFileSync(join(mainDir, path));
      const same = TEXT.test(path) ? normalize(a.toString("utf8"), commits) === normalize(b.toString("utf8"), commits) : a.equals(b);
      if (!same) differences.push({ path, change: "changed" });
    }
  }
  return differences;
}

/** The step's message for a comparison. */
export function report(differences, liveCommit) {
  const live = liveCommit.slice(0, 7);
  if (differences.length === 0) return `main builds the same site as the live one (${live}) apart from the copyright years and build stamps.`;
  const shown = differences.slice(0, LIST_LIMIT).map((item) => `- ${item.path} (${item.change})`).join("\n");
  const more = differences.length > LIST_LIMIT ? `\n- … and ${differences.length - LIST_LIMIT} more` : "";
  return `main builds a different site from the live one (${live}): ${differences.length} page${differences.length === 1 ? "" : "s"} or file${differences.length === 1 ? "" : "s"} differ:\n${shown}${more}\n` +
    "Nothing is deployed. Check these changes, then run the Pages workflow by hand on main (Actions, Pages, Run workflow) to deploy them with the new year.";
}

function write(variable, text) {
  if (process.env[variable]) appendFileSync(process.env[variable], text);
}

async function main(args) {
  const [command, ...rest] = args;
  if (command === "live-commit") {
    const { GITHUB_API_URL: apiUrl = "https://api.github.com", GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env;
    if (!repository || !token) throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN are needed to find the live site's commit");
    const { sha, deploymentId } = await findLiveCommit({ repository, apiUrl, token });
    process.stdout.write(`The live site was built from ${sha} (deployment ${deploymentId}).\n`);
    write("GITHUB_OUTPUT", `sha=${sha}\n`);
    return;
  }
  if (command === "compare" && rest.length === 4) {
    const [liveDir, mainDir, liveCommit, mainCommit] = rest;
    const differences = compareSites(liveDir, mainDir, [liveCommit, mainCommit]);
    const message = report(differences, liveCommit);
    process.stdout.write(`Live match: ${message}\n`);
    write("GITHUB_STEP_SUMMARY", `Live match: ${message}\n`);
    if (differences.length > 0) {
      process.stdout.write(`::error title=main differs from the live site::${differences.length} built page(s) or file(s) differ from the live site; nothing is deployed. Check them and run the workflow by hand.\n`);
      process.exitCode = 1;
    }
    return;
  }
  throw new Error("Usage: node site/live-match.mjs live-commit | compare <live site> <main site> <live commit> <main commit>");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    const message = `Live match: ${error.message}. Nothing is deployed; check the error, then run the Pages workflow by hand on main.`;
    process.stdout.write(`::error title=Live match failed::${message}\n`);
    write("GITHUB_STEP_SUMMARY", `${message}\n`);
    process.exitCode = 1;
  });
}
