// SPDX-License-Identifier: Apache-2.0
// Unit tests of the scheduled run's live-site comparison (site/live-match.mjs, #815): the live commit from the
// deployments API and the live site's footer, and the comparison of two built sites. No network: fetch is a fake.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { compareSites, findLiveCommit, footerCommit, getJson, normalize, report } from "../live-match.mjs";

const LIVE = "721d1f0f0a1b2c3d4e5f60718293a4b5c6d7e8f9";
const MAIN = "018bf73b8f4598389e6a0b4005edaff9a6617cbe";
const API = "https://api.example";
const SITE = "https://site.example";
const OPTIONS = { repository: "Photivra/engine", origin: SITE, apiUrl: API, token: "t", retryDelayMs: 0 };

/**
 * A fake fetch serving `routes` (API path or full URL → list of responses, used in order; the last repeats), recording
 * the calls. A response is { status, body } (JSON for the API, text for the site) or an Error to throw.
 */
function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    assert.ok(init.signal instanceof AbortSignal, "every request has a timeout signal");
    const key = url.startsWith(API) ? url.slice(API.length) : url;
    calls.push(key);
    const queue = routes[key];
    if (!queue) return { status: 404, json: async () => ({}), text: async () => "" };
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    return { status: next.status ?? 200, json: async () => next.body, text: async () => next.body };
  };
  return { fetchImpl, calls };
}

const LIST = "/repos/Photivra/engine/deployments?environment=github-pages&per_page=30";
const statuses = (id) => `/repos/Photivra/engine/deployments/${id}/statuses?per_page=1`;
const HOME = `${SITE}/`;
const footer = (commit) => `<main>…</main><footer class="site"><div class="wrap"><p>Built at commit ` +
  `<a href="https://github.com/Photivra/engine/commit/${commit}">${commit.slice(0, 7)}</a>.</p></div></footer>`;
const timeout = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });

test("live commit: the newest deployment whose latest status is success, matching the live footer", async () => {
  const { fetchImpl, calls } = fakeFetch({
    [LIST]: [{ body: [{ id: 3, sha: MAIN }, { id: 2, sha: LIVE }, { id: 1, sha: MAIN }] }],
    [statuses(3)]: [{ body: [{ state: "failure" }] }],
    [statuses(2)]: [{ body: [{ state: "success" }] }],
    [statuses(1)]: [{ body: [{ state: "inactive" }] }],
    [HOME]: [{ body: footer(LIVE) }]
  });
  assert.deepEqual(await findLiveCommit({ ...OPTIONS, fetchImpl }), { sha: LIVE, deploymentId: 2 });
  assert.deepEqual(calls, [LIST, statuses(3), statuses(2), HOME]);
});

test("live commit: no successful deployment fails", async () => {
  const none = fakeFetch({ [LIST]: [{ body: [] }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: none.fetchImpl }), /No successful github-pages deployment/u);
  const onlyInactive = fakeFetch({ [LIST]: [{ body: [{ id: 1, sha: LIVE }] }], [statuses(1)]: [{ body: [{ state: "inactive" }] }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: onlyInactive.fetchImpl }), /No successful github-pages deployment/u);
});

test("live commit: the live footer must name the deployment's commit, or the guard fails closed", async () => {
  const deployed = { [LIST]: [{ body: [{ id: 2, sha: LIVE }] }], [statuses(2)]: [{ body: [{ state: "success" }] }] };
  const other = fakeFetch({ ...deployed, [HOME]: [{ body: footer(MAIN) }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: other.fetchImpl }), /footer names commit 018bf73b.*deployment \(2\) is of 721d1f0f/u);
  const unstamped = fakeFetch({ ...deployed, [HOME]: [{ body: "<main>no footer</main>" }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: unstamped.fetchImpl }), /names no commit in its footer/u);
  const missing = fakeFetch({ ...deployed, [HOME]: [{ status: 404, body: "" }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: missing.fetchImpl }), /The live site https:\/\/site\.example\/: HTTP 404/u);
  const down = fakeFetch({ ...deployed, [HOME]: [timeout(), timeout()] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: down.fetchImpl }), /no answer within 30 s/u);
  assert.equal(down.calls.filter((call) => call === HOME).length, 2);
  // Only the site footer's own link counts, not a commit link in the page body.
  assert.equal(footerCommit(`<main><a href="x/commit/${MAIN}">x</a></main>${footer(LIVE)}`), LIVE);
});

test("live commit: a transient error (timeout, network, 429, 5xx) is retried once; a second one, or any other error, fails closed", async () => {
  const once = fakeFetch({
    [LIST]: [{ status: 502 }, { body: [{ id: 2, sha: LIVE }] }],
    [statuses(2)]: [new Error("socket hang up"), { body: [{ state: "success" }] }],
    [HOME]: [timeout(), { body: footer(LIVE) }]
  });
  assert.equal((await findLiveCommit({ ...OPTIONS, fetchImpl: once.fetchImpl })).sha, LIVE);
  assert.equal(once.calls.length, 6);

  const twice = fakeFetch({ [LIST]: [{ status: 503 }, { status: 429 }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: twice.fetchImpl }), /HTTP 429/u);
  assert.equal(twice.calls.length, 2);

  const forbidden = fakeFetch({ [LIST]: [{ status: 403 }] });
  await assert.rejects(getJson(LIST, { ...OPTIONS, fetchImpl: forbidden.fetchImpl }), /HTTP 403/u);
  assert.equal(forbidden.calls.length, 1);

  const noCommit = fakeFetch({ [LIST]: [{ body: [{ id: 1, sha: "" }] }], [statuses(1)]: [{ body: [{ state: "success" }] }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: noCommit.fetchImpl }), /has no commit/u);
});

// The footer's sign, kept apart from the years so the licence scan does not read the fixtures as notices.
const SIGN = "\u00a9";
const STAMPS = [{ commit: LIVE, date: "2026-11-24" }, { commit: MAIN, date: "2026-12-02" }];

/** A built site: { path: content } written under a new temporary directory. */
function site(files) {
  const dir = mkdtempSync(join(tmpdir(), "live-match-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

/** A page as one commit builds it: its own commit and commit date, and the footer years of the shared build date. */
function page({ commit, date }, { years = `${SIGN} 2026\u20132027`, body = "<h1>Guide</h1>" } = {}) {
  return `<main>${body}</main><script type="application/ld+json">{"dateModified":"${date}"}</script>` +
    `<footer class="site"><p>@photivra/engine 2.29.0. Built at commit <a href="https://github.com/Photivra/engine/commit/${commit}">${commit.slice(0, 7)}</a>.</p>` +
    `<p>${years} Shackelford Creative, LLC.</p></footer>`;
}

const sitemap = ({ date }) => `<url><loc>https://engine.photivra.com/</loc><lastmod>${date}</lastmod></url>`;

function pair(mainFiles = {}) {
  const [live, main] = STAMPS;
  const liveDir = site({ "index.html": page(live), "guides/usage/index.html": page(live), "sitemap.xml": sitemap(live), "assets/a.png": Buffer.from([1, 2, 3]) });
  const mainDir = site({ "index.html": page(main), "guides/usage/index.html": page(main), "sitemap.xml": sitemap(main), "assets/a.png": Buffer.from([1, 2, 3]), ...mainFiles });
  return { live: liveDir, main: mainDir, done: () => { rmSync(liveDir, { recursive: true }); rmSync(mainDir, { recursive: true }); } };
}

test("compare: equal apart from the two commits' build stamps passes", () => {
  const { live, main, done } = pair();
  try {
    assert.deepEqual(compareSites(live, main, STAMPS), []);
    assert.match(report([], LIVE), /same site as the live one \(721d1f0\) apart from the build stamps/u);
  } finally {
    done();
  }
});

test("compare: a real page change, an added or removed file and a changed binary fail with the list", () => {
  const { live, main, done } = pair({
    "guides/usage/index.html": page(STAMPS[1], { body: "<h1>Guide, changed</h1>" }),
    "releases/2.30.0/index.html": page(STAMPS[1]),
    "assets/a.png": Buffer.from([1, 2, 4])
  });
  try {
    rmSync(join(main, "sitemap.xml"));
    const differences = compareSites(live, main, STAMPS);
    assert.deepEqual(differences, [
      { path: "assets/a.png", change: "changed" },
      { path: "guides/usage/index.html", change: "changed" },
      { path: "releases/2.30.0/index.html", change: "added" },
      { path: "sitemap.xml", change: "removed" }
    ]);
    const message = report(differences, LIVE);
    assert.match(message, /4 pages or files differ:\n- assets\/a\.png \(changed\)\n- guides\/usage\/index\.html \(changed\)\n/u);
    assert.match(message, /Nothing is deployed\. .*run the Pages workflow by hand/u);
  } finally {
    done();
  }
});

test("compare: a change of copyright years is reported, like any other text", () => {
  const { live, main, done } = pair({ "index.html": page(STAMPS[1], { years: `${SIGN} 2026` }) });
  try {
    assert.deepEqual(compareSites(live, main, STAMPS), [{ path: "index.html", change: "changed" }]);
  } finally {
    done();
  }
});

test("compare: only the two commits' hashes and their exact commit dates are ignored", () => {
  const other = "abcdef0123456789abcdef0123456789abcdef01";
  assert.notEqual(normalize(`see ${other.slice(0, 7)}`, STAMPS), normalize(`see ${LIVE.slice(0, 7)}`, STAMPS));
  assert.equal(normalize("<lastmod>2026-11-24</lastmod>", STAMPS), normalize("<lastmod>2026-12-02</lastmod>", STAMPS));
  assert.notEqual(normalize("<lastmod>2026-11-24</lastmod>", STAMPS), normalize("<lastmod>2026-11-25</lastmod>", STAMPS));
  assert.notEqual(normalize("{\"dateModified\":\"2026-12-02\"}", STAMPS), normalize("{\"dateModified\":\"2025-01-01\"}", STAMPS));
  // A date elsewhere in the text is content, not a stamp.
  assert.notEqual(normalize("Released 2026-11-24.", STAMPS), normalize("Released 2026-12-02.", STAMPS));
  const many = Array.from({ length: 60 }, (_, i) => ({ path: `p${String(i).padStart(2, "0")}`, change: "changed" }));
  assert.match(report(many, LIVE), /- … and 10 more/u);
});
