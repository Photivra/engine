// SPDX-License-Identifier: Apache-2.0
// The guard of the scheduled January 1 run (#815). That run only moves the footer's year range on, so it publishes only
// when main builds the same site as the one that is live. The live commit is the newest successful github-pages
// deployment's commit, and the live home page's footer must name that same commit. That commit is built in the same run
// with the same SITE_BUILD_DATE, so the footer's years come out the same in both builds; the two outputs may differ only
// in the build stamps of the two commits: their hashes, and their commit dates in the sitemap's lastmod and the
// structured data's dateModified. Any other difference fails the run and lists the pages and files; the owner checks
// them and runs the workflow by hand (a manual run skips this guard; the publication guard, site/guard.mjs, still
// applies). Network errors fail closed after one retry of a transient error (no answer within 30 s, a network error,
// 429 or 5xx). The only requests are to the GitHub API and to the project's own site. Writes to $GITHUB_OUTPUT and
// $GITHUB_STEP_SUMMARY when they are set.
//
//   node site/live-match.mjs live-commit       (needs GITHUB_TOKEN with deployments: read)
//   node site/live-match.mjs compare <live site> <main site> <live commit> <main commit>
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ENVIRONMENT = "github-pages";
const PAGE_SIZE = 30;
const LIST_LIMIT = 50;
const TIMEOUT_MS = 30_000;
const TEXT = /\.(?:html|xml|txt|json|js|mjs|css|svg|webmanifest)$/u;
const SHA = /^[0-9a-f]{40}$/u;

class TransientError extends Error {}

/**
 * GET a URL and read it with `read(response)`. No answer within 30 s, a network error, 429 or 5xx is retried once after
 * `retryDelayMs`; anything else that is not 200 throws at once (fail closed).
 */
async function get(url, label, headers, read, { fetchImpl = fetch, retryDelayMs = 5000, timeoutMs = TIMEOUT_MS }) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      let response;
      try {
        response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      } catch (error) {
        throw new TransientError(`${label}: ${error.name === "TimeoutError" ? `no answer within ${timeoutMs / 1000} s` : error.message}`);
      }
      if (response.status === 429 || response.status >= 500) throw new TransientError(`${label}: HTTP ${response.status}`);
      if (response.status !== 200) throw new Error(`${label}: HTTP ${response.status}`);
      return await read(response);
    } catch (error) {
      if (!(error instanceof TransientError) || attempt === 2) throw error;
      await delay(retryDelayMs);
    }
  }
}

/** GET a GitHub API path as JSON (see get for retries). */
export function getJson(path, { apiUrl, token, ...options }) {
  const headers = { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28" };
  return get(`${apiUrl}${path}`, `GitHub API ${path}`, headers, (response) => response.json(), options);
}

/** The commit named by a built page's footer link (…/commit/<40 hex>); undefined when there is none. */
export function footerCommit(html) {
  const start = html.indexOf("<footer class=\"site\">");
  if (start === -1) return undefined;
  const end = html.indexOf("</footer>", start);
  return html.slice(start, end === -1 ? undefined : end).match(/\/commit\/([0-9a-f]{40})"/u)?.[1];
}

/**
 * The commit the live site was built from: the newest github-pages deployment whose latest status is "success", checked
 * against the commit the live home page's footer names. Throws when there is no successful deployment among the newest,
 * when the page cannot be read or names no commit, when the two commits differ, or on an API error.
 */
export async function findLiveCommit({ repository, origin, ...options }) {
  const deployments = await getJson(`/repos/${repository}/deployments?environment=${ENVIRONMENT}&per_page=${PAGE_SIZE}`, options);
  if (!Array.isArray(deployments)) throw new Error("GitHub API: the deployments list is not a list");
  let found;
  for (const deployment of deployments) {
    const statuses = await getJson(`/repos/${repository}/deployments/${deployment.id}/statuses?per_page=1`, options);
    if (Array.isArray(statuses) && statuses[0]?.state === "success") {
      if (!SHA.test(String(deployment.sha))) throw new Error(`GitHub API: deployment ${deployment.id} has no commit`);
      found = { sha: deployment.sha, deploymentId: deployment.id };
      break;
    }
  }
  if (!found) throw new Error(`No successful ${ENVIRONMENT} deployment among the newest ${PAGE_SIZE}; the live site's commit is unknown`);
  const home = `${origin}/`;
  const html = await get(home, `The live site ${home}`, { accept: "text/html" }, (response) => response.text(), options);
  const stamped = footerCommit(html);
  if (!stamped) throw new Error(`The live site ${home} names no commit in its footer`);
  if (stamped !== found.sha) {
    throw new Error(`The live site's footer names commit ${stamped}, but the newest successful deployment (${found.deploymentId}) is of ${found.sha}`);
  }
  return found;
}

/** A built file's text with the build stamps of the given commits replaced by placeholders. */
export function normalize(text, stamps) {
  let result = text;
  for (const { commit, date } of stamps) {
    result = result.replaceAll(commit, "<commit>").replaceAll(commit.slice(0, 7), "<commit>")
      .replaceAll(`<lastmod>${date}</lastmod>`, "<lastmod><date></lastmod>")
      .replaceAll(`"dateModified":"${date}"`, "\"dateModified\":\"<date>\"");
  }
  return result;
}

function listFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/**
 * The differences between two built sites, ignoring only the build stamps of the two commits.
 * @param {{ commit: string, date: string }[]} stamps Each commit's full hash and its commit date (YYYY-MM-DD).
 * @returns {{ path: string, change: "added" | "removed" | "changed" }[]} sorted by path
 */
export function compareSites(liveDir, mainDir, stamps) {
  const live = new Set(listFiles(liveDir));
  const main = new Set(listFiles(mainDir));
  const differences = [];
  for (const path of [...new Set([...live, ...main])].sort()) {
    if (!main.has(path)) differences.push({ path, change: "removed" });
    else if (!live.has(path)) differences.push({ path, change: "added" });
    else {
      const a = readFileSync(join(liveDir, path));
      const b = readFileSync(join(mainDir, path));
      const same = TEXT.test(path) ? normalize(a.toString("utf8"), stamps) === normalize(b.toString("utf8"), stamps) : a.equals(b);
      if (!same) differences.push({ path, change: "changed" });
    }
  }
  return differences;
}

/** The step's message for a comparison. */
export function report(differences, liveCommit) {
  const live = liveCommit.slice(0, 7);
  if (differences.length === 0) return `main builds the same site as the live one (${live}) apart from the build stamps.`;
  const shown = differences.slice(0, LIST_LIMIT).map((item) => `- ${item.path} (${item.change})`).join("\n");
  const more = differences.length > LIST_LIMIT ? `\n- … and ${differences.length - LIST_LIMIT} more` : "";
  return `main builds a different site from the live one (${live}): ${differences.length} page${differences.length === 1 ? "" : "s"} or file${differences.length === 1 ? "" : "s"} differ:\n${shown}${more}\n` +
    "Nothing is deployed. Check these changes, then run the Pages workflow by hand on main (Actions, Pages, Run workflow) to deploy them with the new year.";
}

function write(variable, text) {
  if (process.env[variable]) appendFileSync(process.env[variable], text);
}

function commitDate(commit) {
  return execFileSync("git", ["log", "-1", "--format=%cs", commit], { encoding: "utf8" }).trim();
}

async function main(args) {
  const [command, ...rest] = args;
  if (command === "live-commit") {
    const { GITHUB_API_URL: apiUrl = "https://api.github.com", GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token } = process.env;
    if (!repository || !token) throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN are needed to find the live site's commit");
    const { origin } = JSON.parse(readFileSync(new URL("site.config.json", import.meta.url), "utf8"));
    const { sha, deploymentId } = await findLiveCommit({ repository, origin, apiUrl, token });
    process.stdout.write(`The live site was built from ${sha} (deployment ${deploymentId}; its footer names the same commit).\n`);
    write("GITHUB_OUTPUT", `sha=${sha}\n`);
    return;
  }
  if (command === "compare" && rest.length === 4) {
    const [liveDir, mainDir, liveCommit, mainCommit] = rest;
    if (!SHA.test(liveCommit) || !SHA.test(mainCommit)) throw new Error("compare needs the two full commit hashes");
    const stamps = [liveCommit, mainCommit].map((commit) => ({ commit, date: commitDate(commit) }));
    const differences = compareSites(liveDir, mainDir, stamps);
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
