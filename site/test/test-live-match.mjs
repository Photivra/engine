// SPDX-License-Identifier: Apache-2.0
// Unit tests of the scheduled run's live-site comparison (site/live-match.mjs, #815): the live commit from the
// deployments API, and the comparison of two built sites. No network: the API is a fake.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { compareSites, findLiveCommit, getJson, normalize, report } from "../live-match.mjs";

const LIVE = "721d1f0f0a1b2c3d4e5f60718293a4b5c6d7e8f9";
const MAIN = "018bf73b8f4598389e6a0b4005edaff9a6617cbe";
const OPTIONS = { repository: "Photivra/engine", apiUrl: "https://api.example", token: "t", retryDelayMs: 0 };

/** A fake fetch serving `routes` (path → list of responses, used in order; the last repeats), recording calls. */
function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    const path = url.slice(OPTIONS.apiUrl.length);
    calls.push(path);
    const queue = routes[path];
    if (!queue) return { status: 404, json: async () => ({}) };
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    return { status: next.status ?? 200, json: async () => next.body };
  };
  return { fetchImpl, calls };
}

const LIST = "/repos/Photivra/engine/deployments?environment=github-pages&per_page=30";
const statuses = (id) => `/repos/Photivra/engine/deployments/${id}/statuses?per_page=1`;

test("live commit: the newest deployment whose latest status is success", async () => {
  const { fetchImpl } = fakeFetch({
    [LIST]: [{ body: [{ id: 3, sha: MAIN }, { id: 2, sha: LIVE }, { id: 1, sha: MAIN }] }],
    [statuses(3)]: [{ body: [{ state: "failure" }] }],
    [statuses(2)]: [{ body: [{ state: "success" }] }],
    [statuses(1)]: [{ body: [{ state: "inactive" }] }]
  });
  assert.deepEqual(await findLiveCommit({ ...OPTIONS, fetchImpl }), { sha: LIVE, deploymentId: 2 });
});

test("live commit: no successful deployment fails", async () => {
  const none = fakeFetch({ [LIST]: [{ body: [] }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: none.fetchImpl }), /No successful github-pages deployment/u);
  const onlyInactive = fakeFetch({ [LIST]: [{ body: [{ id: 1, sha: LIVE }] }], [statuses(1)]: [{ body: [{ state: "inactive" }] }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: onlyInactive.fetchImpl }), /No successful github-pages deployment/u);
});

test("live commit: a transient API error is retried once; a second one, or any other error, fails closed", async () => {
  const once = fakeFetch({
    [LIST]: [{ status: 502 }, { body: [{ id: 2, sha: LIVE }] }],
    [statuses(2)]: [new Error("socket hang up"), { body: [{ state: "success" }] }]
  });
  assert.equal((await findLiveCommit({ ...OPTIONS, fetchImpl: once.fetchImpl })).sha, LIVE);
  assert.equal(once.calls.length, 4);

  const twice = fakeFetch({ [LIST]: [{ status: 503 }, { status: 429 }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: twice.fetchImpl }), /HTTP 429/u);
  assert.equal(twice.calls.length, 2);

  const forbidden = fakeFetch({ [LIST]: [{ status: 403 }] });
  await assert.rejects(getJson(LIST, { ...OPTIONS, fetchImpl: forbidden.fetchImpl }), /HTTP 403/u);
  assert.equal(forbidden.calls.length, 1);

  const noCommit = fakeFetch({ [LIST]: [{ body: [{ id: 1, sha: "" }] }], [statuses(1)]: [{ body: [{ state: "success" }] }] });
  await assert.rejects(findLiveCommit({ ...OPTIONS, fetchImpl: noCommit.fetchImpl }), /has no commit/u);
});

/** A built site: { path: content } written under a new temporary directory. */
function site(files) {
  const dir = mkdtempSync(join(tmpdir(), "live-match-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function page(commit, years, body = "<h1>Guide</h1>") {
  return `<main>${body}</main><script type="application/ld+json">{"dateModified":"${commit === LIVE ? "2026-11-24" : "2026-12-02"}"}</script>` +
    `<footer><p>@photivra/engine 2.29.0. Built at commit <a href="https://github.com/Photivra/engine/commit/${commit}">${commit.slice(0, 7)}</a>.</p>` +
    `<p>${years} Shackelford Creative, LLC.</p></footer>`;
}

function pair(mainFiles = {}) {
  const live = site({
    "index.html": page(LIVE, "Copyright 2026"),
    "guides/usage/index.html": page(LIVE, "Copyright 2026"),
    "sitemap.xml": "<url><loc>https://engine.photivra.com/</loc><lastmod>2026-11-24</lastmod></url>",
    "assets/a.png": Buffer.from([1, 2, 3])
  });
  const main = site({
    "index.html": page(MAIN, "© 2026–2027"),
    "guides/usage/index.html": page(MAIN, "© 2026–2027"),
    "sitemap.xml": "<url><loc>https://engine.photivra.com/</loc><lastmod>2026-12-02</lastmod></url>",
    "assets/a.png": Buffer.from([1, 2, 3]),
    ...mainFiles
  });
  return { live, main, done: () => { rmSync(live, { recursive: true }); rmSync(main, { recursive: true }); } };
}

test("compare: equal apart from the copyright years and the build stamps passes", () => {
  const { live, main, done } = pair();
  try {
    assert.deepEqual(compareSites(live, main, [LIVE, MAIN]), []);
    assert.match(report([], LIVE), /same site as the live one \(721d1f0\)/u);
  } finally {
    done();
  }
});

test("compare: a real page change, an added or removed file and a changed binary fail with the list", () => {
  const { live, main, done } = pair({
    "guides/usage/index.html": page(MAIN, "© 2026–2027", "<h1>Guide, changed</h1>"),
    "releases/2.30.0/index.html": page(MAIN, "© 2026–2027"),
    "assets/a.png": Buffer.from([1, 2, 4])
  });
  try {
    rmSync(join(main, "sitemap.xml"));
    const differences = compareSites(live, main, [LIVE, MAIN]);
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

test("compare: only the stamps of the two named commits and the footer's years are ignored", () => {
  const other = "abcdef0123456789abcdef0123456789abcdef01";
  assert.notEqual(normalize(`see ${other.slice(0, 7)}`, [LIVE, MAIN]), normalize(`see ${LIVE.slice(0, 7)}`, [LIVE, MAIN]));
  assert.equal(normalize("Copyright 2026 X", []), normalize("© 2026–2031 X", []));
  assert.notEqual(normalize("in 2026 we", []), normalize("in 2027 we", []));
  const many = Array.from({ length: 60 }, (_, i) => ({ path: `p${String(i).padStart(2, "0")}`, change: "changed" }));
  assert.match(report(many, LIVE), /- … and 10 more/u);
});
