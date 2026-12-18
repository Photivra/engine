// SPDX-License-Identifier: Apache-2.0
// The local preview command, site/preview.mjs (#849): it builds, serves on 127.0.0.1 only, serves the build's bytes,
// moves to the next port, keeps the previous build when a build fails, stops cleanly on SIGINT and opens no browser
// with --no-open. One test runs the real site build; the others use a small stand-in build so they take seconds.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { createServer, connect } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { get } from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  FIRST_PORT, LAST_PORT, engineStaleReason, linkTarget, nodeRefusal, parseArguments, preview, toolsState
} from "../preview.mjs";
import { serve } from "../checks/serve.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

const work = mkdtempSync(join(tmpdir(), "site-preview-"));
test.after(() => rmSync(work, { recursive: true, force: true }));

// The stand-in build: writes two pages (one with the label and SITE_PUBLISHED_VERSION), fails when the mode file says
// "fail", and when it says "hang" records its pid and a child's pid and waits.
const fakeBuild = join(work, "fake-build.mjs");
writeFileSync(fakeBuild, `
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
const [out, modeFile, label, pidFile] = process.argv.slice(2);
const mode = readFileSync(modeFile, "utf8").trim();
if (mode === "fail") { console.error("Error: the stand-in build failed."); process.exit(1); }
if (mode === "hang") {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  writeFileSync(pidFile, JSON.stringify([process.pid, child.pid]));
  setInterval(() => {}, 1000);
} else {
  mkdirSync(out + "/api/x", { recursive: true });
  writeFileSync(out + "/index.html", label + ":" + mode + ":" + (process.env.SITE_PUBLISHED_VERSION ?? "unset"));
  writeFileSync(out + "/api/x/index.html", "api " + mode);
  console.log("Built 2 pages (2 in the sitemap), 0 examples, into " + out + ".");
}
`);

let folders = 0;
/** A preview with the stand-in build in its own folders; `mode(text)` sets what the next build does. */
function setup(extra = {}) {
  const folder = join(work, `case-${(folders += 1)}`);
  mkdirSync(folder, { recursive: true });
  const modeFile = join(folder, "mode");
  writeFileSync(modeFile, "first");
  const lines = [];
  const options = {
    root, prepare: false, interactive: false, opener: async () => true, write: (line) => lines.push(line),
    out: join(folder, "_site"), next: join(folder, "next"), env: { ...process.env, SITE_PUBLISHED_VERSION: "9.9.9" },
    buildCommand: (out) => [process.execPath, fakeBuild, out, modeFile, "label", join(folder, "pids")],
    ...extra
  };
  return { folder, lines, options, mode: (text) => writeFileSync(modeFile, text) };
}

function fetch(origin, path, { gzip = false } = {}) {
  return new Promise((resolveFetch, reject) => {
    get(`${origin}${path}`, { headers: gzip ? { "accept-encoding": "gzip" } : {} }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolveFetch({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    }).on("error", reject);
  });
}

function connects(host, port) {
  return new Promise((done) => {
    const socket = connect({ host, port });
    socket.setTimeout(2000);
    socket.once("connect", () => { socket.destroy(); done(true); });
    socket.once("error", () => done(false));
    socket.once("timeout", () => { socket.destroy(); done(false); });
  });
}

async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

function filesUnder(directory) {
  return readdirSync(directory, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function until(condition, what, ms = 20000) {
  const end = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`Waited ${ms} ms for ${what}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

test("the command line: options, refusals and help", () => {
  assert.deepEqual(parseArguments([]), { release: false, open: true, port: undefined, help: false });
  assert.deepEqual(parseArguments(["--release", "--no-open", "--port", "9000"]), { release: true, open: false, port: 9000, help: false });
  assert.equal(parseArguments(["--port=8060"]).port, 8060);
  assert.equal(parseArguments(["--help"]).help, true);
  assert.match(parseArguments(["--port"]).error, /--port needs a whole number from 1 to 65535\./u);
  assert.match(parseArguments(["--port", "0"]).error, /not "0"/u);
  assert.match(parseArguments(["--port", "80x"]).error, /not "80x"/u);
  assert.match(parseArguments(["--watch"]).error, /Unknown option "--watch"/u);
  assert.equal(FIRST_PORT, 8053);
  assert.equal(LAST_PORT, 8062);
});

test("an old Node is refused with the version it needs", () => {
  assert.equal(nodeRefusal(">=24", "v22.13.0"), "The site's tools need Node 24 or later; this is Node 22.13.0.");
  assert.equal(nodeRefusal(">=24", "v24.0.0"), undefined);
  assert.equal(nodeRefusal(">=24", "v26.1.0"), undefined);
  const range = JSON.parse(readFileSync(join(root, "site/package.json"), "utf8")).engines.node;
  assert.equal(nodeRefusal(range, process.version), undefined, "this Node meets the site's engines");
});

const entry = (version, extra = {}) => ({ version, resolved: `https://registry.example/x-${version}.tgz`, integrity: `sha512-${version}`, ...extra });
const writeJson = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
};

test("tools are current when the installed lockfile matches, whatever the file times", () => {
  const folder = join(work, "tools");
  const lockFile = join(folder, "package-lock.json");
  const hidden = join(folder, "node_modules/.package-lock.json");
  const lock = { "": { name: "x" }, "node_modules/a": entry("1.0.0"), "node_modules/b": entry("2.0.0", { optional: true }) };
  writeJson(lockFile, { packages: lock });
  assert.equal(toolsState(folder), "missing");

  writeJson(hidden, { packages: { "node_modules/a": entry("1.0.0"), "node_modules/b": entry("2.0.0", { optional: true }) } });
  utimesSync(hidden, new Date(2026, 0, 1), new Date(2026, 0, 1));
  utimesSync(lockFile, new Date(2026, 0, 3), new Date(2026, 0, 3));
  assert.equal(toolsState(folder), "current", "equal entries, the install older than the lockfile");

  writeJson(hidden, { packages: { "node_modules/a": entry("1.0.1"), "node_modules/b": entry("2.0.0") } });
  utimesSync(hidden, new Date(2026, 0, 4), new Date(2026, 0, 4));
  assert.equal(toolsState(folder), "stale", "another version, the install newer than the lockfile");

  writeJson(hidden, { packages: { "node_modules/a": entry("1.0.0") } });
  assert.equal(toolsState(folder), "current", "an optional package that is not installed");
  writeJson(lockFile, { packages: { ...lock, "node_modules/b": entry("2.0.0") } });
  assert.equal(toolsState(folder), "stale", "a package that is not optional and not installed");

  writeJson(lockFile, { packages: lock });
  writeJson(hidden, { packages: { "node_modules/a": entry("1.0.0"), "node_modules/c": entry("3.0.0") } });
  assert.equal(toolsState(folder), "stale", "an installed package the lockfile does not name");

  rmSync(hidden);
  assert.equal(toolsState(folder), "stale", "no record of the install");

  const linkedFolder = join(work, "tools-linked");
  writeJson(join(linkedFolder, "package-lock.json"), { packages: lock });
  symlinkSync(join(folder, "node_modules"), join(linkedFolder, "node_modules"), "junction");
  writeJson(hidden, { packages: { "node_modules/a": entry("1.0.0") } });
  assert.equal(toolsState(linkedFolder), "current", "a matching install reached through a link");
  assert.equal(linkTarget(linkedFolder), join(folder, "node_modules"));
  assert.equal(linkTarget(folder), undefined);
});

// The reproduction of #859: a worktree whose node_modules links to another checkout's.
test("a linked node_modules is never installed through", async () => {
  const fakeNpm = join(work, "fake-npm.mjs");
  writeFileSync(fakeNpm, `
import { appendFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
appendFileSync(process.env.FAKE_NPM_RECORD, process.argv.slice(2).join(" ") + "\\n");
const modules = realpathSync("node_modules");
for (const name of readdirSync(modules)) rmSync(join(modules, name), { recursive: true, force: true });
`);
  let cases = 0;
  const fixture = ({ dangling = false, site = false } = {}) => {
    const base = join(work, `linked-${(cases += 1)}`);
    const main = join(base, "main/node_modules");
    const wt = join(base, "wt");
    writeJson(join(main, "keep/package.json"), { name: "keep" });
    writeJson(join(main, ".package-lock.json"), { packages: { "node_modules/other": entry("9.0.0") } });
    writeJson(join(wt, "package.json"), { version: "2.31.0" });
    writeJson(join(wt, "package-lock.json"), { packages: { "": {}, "node_modules/a": entry("1.0.0") } });
    writeJson(join(wt, "site/package.json"), { name: "site" });
    writeJson(join(wt, "site/package-lock.json"), { packages: { "": {}, "node_modules/s": entry("1.0.0") } });
    const target = dangling ? join(base, "gone/node_modules") : main;
    if (site) {
      // The root's tools and engine are up to date, so only the site's link is reached.
      writeJson(join(wt, "node_modules/.package-lock.json"), { packages: { "node_modules/a": entry("1.0.0") } });
      writeFileSync(join(wt, "node_modules/.gitkeep"), "");
      mkdirSync(join(wt, "src"), { recursive: true });
      writeFileSync(join(wt, "src/a.ts"), "");
      utimesSync(join(wt, "src/a.ts"), new Date(2026, 0, 1), new Date(2026, 0, 1));
      writeJson(join(wt, "dist/index.js"), {});
      mkdirSync(join(wt, "dist/core"), { recursive: true });
      writeFileSync(join(wt, "dist/core/version.js"), "export const ENGINE_API_VERSION = \"2.31.0\";");
      symlinkSync(target, join(wt, "site/node_modules"), "junction");
    } else symlinkSync(target, join(wt, "node_modules"), "junction");
    return { base, main, wt, target, record: join(base, "npm-record") };
  };
  const run = async ({ wt, record }) => {
    const lines = [];
    const handle = await preview({
      root: wt, prepare: true, argv: ["--no-open"], interactive: false, write: (line) => lines.push(line),
      npm: [process.execPath, fakeNpm], env: { ...process.env, FAKE_NPM_RECORD: record },
      buildCommand: () => [process.execPath, "-e", "process.exit(1)"]
    });
    return { handle, lines };
  };
  const expected = (prefix, target) => [
    `${prefix}node_modules/ is a link to ${target}, which does not hold the tools of ${prefix}package-lock.json.`,
    `The preview does not run npm ci through a link, because that would empty ${target}.`,
    `Remove the link and start the preview again to install the tools here, or run npm ci --ignore-scripts in ${dirname(target)} if its package-lock.json is the same.`,
    "The site did not build. Nothing is being served."
  ];

  for (const [name, options, prefix] of [["root", {}, ""], ["dangling", { dangling: true }, ""], ["site", { site: true }, "site/"]]) {
    const setupCase = fixture(options);
    assert.equal(linkTarget(options.site ? join(setupCase.wt, "site") : setupCase.wt), setupCase.target, name);
    const { handle, lines } = await run(setupCase);
    assert.equal(existsSync(setupCase.record), false, `${name}: npm did not run`);
    assert.equal(existsSync(join(setupCase.main, "keep/package.json")), true, `${name}: the linked folder keeps its tools`);
    assert.equal(handle.status, 1, `${name}: ${lines.join("\n")}`);
    assert.deepEqual(lines.slice(-4), expected(prefix, setupCase.target), name);
    assert.equal(lines.some((line) => line.startsWith("Installing")), false, name);
  }
});

test("the engine is built when dist/ is missing, older than src/ or another version", () => {
  const folder = join(work, "engine");
  mkdirSync(join(folder, "src/core"), { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ version: "2.31.0" }));
  writeFileSync(join(folder, "src/core/version.ts"), "");
  assert.equal(engineStaleReason(folder), "dist/ is missing");
  mkdirSync(join(folder, "dist/core"), { recursive: true });
  writeFileSync(join(folder, "dist/index.js"), "");
  writeFileSync(join(folder, "dist/core/version.js"), "export const ENGINE_API_VERSION = \"2.30.0\";");
  utimesSync(join(folder, "src/core/version.ts"), new Date(2026, 0, 3), new Date(2026, 0, 3));
  utimesSync(join(folder, "dist/index.js"), new Date(2026, 0, 2), new Date(2026, 0, 2));
  assert.equal(engineStaleReason(folder), "dist/ is older than src/");
  utimesSync(join(folder, "dist/index.js"), new Date(2026, 0, 4), new Date(2026, 0, 4));
  assert.equal(engineStaleReason(folder), "dist/ reports 2.30.0, package.json 2.31.0");
  writeFileSync(join(folder, "dist/core/version.js"), "export const ENGINE_API_VERSION = \"2.31.0\";");
  assert.equal(engineStaleReason(folder), undefined);
});

test("it builds the site, serves it on 127.0.0.1 only, and serves the build's bytes", { timeout: 600000 }, async (t) => {
  const folder = join(work, "real");
  const lines = [];
  const port = await freePort();
  const handle = await preview({
    argv: ["--no-open", "--port", String(port)], root, prepare: false, interactive: false, write: (line) => lines.push(line),
    out: join(folder, "_site"), next: join(folder, "next"), opener: async () => assert.fail("--no-open opened a browser")
  });
  t.after(() => handle.stop?.());
  assert.equal(handle.status, 0, lines.join("\n"));
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  assert.equal(lines[0], "Local preview of the documentation site. Nothing is published or deployed.");
  assert.equal(lines[1], "Mode: as a pull request builds it. (Use --release to see what a tag would publish.)");
  assert.equal(lines[2], "Building the site ...");
  assert.match(lines[3], /^Built \d+ pages into .*_site\/ in \d+ s\.$/u);
  // The guard names the package version, or (with an "Unreleased" changelog section on top, as between releases) that section.
  assert.match(lines[4], new RegExp(`^Publication guard: a push to main would (not )?deploy \\((.*${version.replaceAll(".", "\\.")}.*|the newest changelog section, "Unreleased", is not a released version)\\)\\.$`, "u"));
  assert.equal(lines[5], `Serving ${relative(root, join(folder, "_site")).replaceAll("\\", "/")}/ at http://127.0.0.1:${port}/ (this computer only).`);
  assert.equal(lines.length, 6, "not a terminal: no Return line");
  assert.equal(handle.origin, `http://127.0.0.1:${port}`);

  const home = await fetch(handle.origin, "/");
  assert.equal(home.status, 200);
  assert.deepEqual(home.body, readFileSync(join(folder, "_site/index.html")));
  const api = filesUnder(join(folder, "_site/api")).find((file) => file.endsWith("index.html") && relative(join(folder, "_site/api"), file).includes("/"));
  assert.ok(api, "the build has API pages");
  const apiPath = `/${relative(join(folder, "_site"), api).replaceAll("\\", "/").replace(/index\.html$/u, "")}`;
  assert.equal((await fetch(handle.origin, apiPath)).status, 200, apiPath);

  // Every file of the build, byte for byte: nothing is added to the pages.
  const files = filesUnder(join(folder, "_site"));
  for (const file of files) {
    const path = `/${relative(join(folder, "_site"), file).replaceAll("\\", "/")}`;
    const served = await fetch(handle.origin, path);
    assert.equal(served.status, 200, path);
    assert.ok(served.body.equals(readFileSync(file)), `${path} is served as built`);
  }

  // Loopback only: the machine's other addresses refuse the connection.
  const others = Object.values(networkInterfaces()).flat().filter((entry) => entry && !entry.internal).map((entry) => entry.address);
  if (others.length === 0) t.diagnostic("This machine has no address other than loopback; the refusal was not exercised.");
  for (const address of others) assert.equal(await connects(address, port), false, `${address}:${port} refuses`);
  assert.equal(await connects("127.0.0.1", port), true);
});

test("--release builds as the deployment after a publish; the default mode as a pull request", async (t) => {
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const release = setup({ argv: ["--release", "--no-open", "--port", String(await freePort())] });
  const handle = await preview(release.options);
  t.after(() => handle.stop?.());
  assert.equal(release.lines[1], `Mode: as the deployment after a publish builds it (${version} shown as Published).`);
  assert.equal((await fetch(handle.origin, "/")).body.toString(), `label:first:${version}`);

  const pull = setup({ argv: ["--no-open", "--port", String(await freePort())] });
  const second = await preview(pull.options);
  t.after(() => second.stop?.());
  assert.equal((await fetch(second.origin, "/")).body.toString(), "label:first:unset", "SITE_PUBLISHED_VERSION from the shell is not passed on");
});

/**
 * Two consecutive ports this test holds on 127.0.0.1, so that neither another test run nor a running preview has them;
 * `release(port)` frees one just before the preview tries it.
 */
async function holdTwoPorts(t) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const first = await freePort();
    if (first >= 65535) continue;
    const held = [];
    try {
      for (const port of [first, first + 1]) {
        const server = createServer();
        await new Promise((done, reject) => server.once("error", reject).listen({ port, host: "127.0.0.1", exclusive: true }, done));
        held.push(server);
      }
    } catch {
      await Promise.all(held.map((server) => new Promise((done) => server.close(done))));
      continue;
    }
    const open = new Set(held);
    t.after(() => Promise.all([...open].map((server) => new Promise((done) => server.close(done)))));
    const release = (port) => {
      const server = held[port - first];
      open.delete(server);
      return new Promise((done) => server.close(done));
    };
    return { first, last: first + 1, release };
  }
  throw new Error("Found no two consecutive free ports on 127.0.0.1");
}

test("a taken port moves to the next one and says so; --port N taken stops", async (t) => {
  const { first, last, release } = await holdTwoPorts(t);
  await release(last);
  const moved = setup({ argv: ["--no-open"], ports: [first, last] });
  const handle = await preview(moved.options);
  t.after(() => handle.stop?.());
  assert.equal(handle.status, 0, moved.lines.join("\n"));
  assert.equal(handle.port, last);
  assert.ok(moved.lines.includes(`Port ${first} is in use; serving at http://127.0.0.1:${last}/ instead.`), moved.lines.join("\n"));

  const exact = setup({ argv: ["--no-open", "--port", String(first)] });
  const refused = await preview(exact.options);
  assert.equal(refused.status, 1);
  assert.equal(exact.lines.at(-1), `Port ${first} is in use.`);
});

test("no free port in the range stops with status 1", async (t) => {
  const { first, last } = await holdTwoPorts(t);
  const full = setup({ argv: ["--no-open"], ports: [first, last] });
  const handle = await preview(full.options);
  assert.equal(handle.status, 1);
  assert.equal(full.lines.at(-1), `Ports ${first} to ${last} are in use. Stop another preview or pass --port N.`);
});

test("a failing first build serves nothing; a failing second build keeps the first one served", async (t) => {
  const failing = setup({ argv: ["--no-open", "--port", String(await freePort())] });
  failing.mode("fail");
  const none = await preview(failing.options);
  assert.equal(none.status, 1);
  assert.deepEqual(failing.lines.slice(-2), ["Error: the stand-in build failed.", "The site did not build. Nothing is being served."]);

  const kept = setup({ argv: ["--no-open", "--port", String(await freePort())] });
  const handle = await preview(kept.options);
  t.after(() => handle.stop?.());
  kept.mode("second");
  assert.equal(await handle.rebuild(), true);
  assert.deepEqual(kept.lines.slice(-2), ["Building again ...", "Built 2 pages in 0 s. Reload the page in the browser."]);
  assert.equal((await fetch(handle.origin, "/")).body.toString(), "label:second:unset");
  kept.mode("fail");
  assert.equal(await handle.rebuild(), false);
  assert.deepEqual(kept.lines.slice(-3), ["Building again ...", "Error: the stand-in build failed.", "The build failed. Still serving the previous build."]);
  assert.equal((await fetch(handle.origin, "/")).body.toString(), "label:second:unset");
  assert.equal((await fetch(handle.origin, "/api/x/")).status, 200);
  assert.equal(existsSync(kept.options.next), false, "the failed build's folder is not served or kept");
});

test("--no-open starts no browser; without it the opener gets the address, and a failed opener prints it", async (t) => {
  const calls = [];
  const quiet = setup({ argv: ["--no-open", "--port", String(await freePort())], opener: async (url) => calls.push(url) });
  const first = await preview(quiet.options);
  t.after(() => first.stop?.());
  assert.deepEqual(calls, []);

  const port = await freePort();
  const opening = setup({ argv: ["--port", String(port)], opener: async (url) => { calls.push(url); return true; } });
  const second = await preview(opening.options);
  t.after(() => second.stop?.());
  assert.deepEqual(calls, [`http://127.0.0.1:${port}/`]);
  assert.equal(opening.lines.some((line) => line.startsWith("Open ")), false);

  const other = await freePort();
  const failing = setup({ argv: ["--port", String(other)], opener: async () => false });
  const third = await preview(failing.options);
  t.after(() => third.stop?.());
  assert.equal(failing.lines.at(-1), `Open http://127.0.0.1:${other}/ in a browser.`);
});

test("the preview sends HTML with no-cache, so a rebuilt page is fetched again; the checks' server keeps max-age=600", async (t) => {
  const fresh = setup({ argv: ["--no-open", "--port", String(await freePort())] });
  const handle = await preview(fresh.options);
  t.after(() => handle.stop?.());
  for (const gzip of [false, true]) {
    const page = await fetch(handle.origin, "/", { gzip });
    assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(page.headers["cache-control"], "no-cache", `gzip: ${gzip}`);
  }
  fresh.mode("second");
  assert.equal(await handle.rebuild(), true);
  assert.equal((await fetch(handle.origin, "/")).headers["cache-control"], "no-cache");

  const checks = await serve(fresh.options.out);
  t.after(() => checks.close());
  assert.equal((await fetch(checks.origin, "/")).headers["cache-control"], "max-age=600");
  assert.equal((await fetch(checks.origin, "/api/x/", { gzip: true })).headers["cache-control"], "max-age=600");
});

test("a port taken while the preview starts stops it with status 1", async () => {
  const taken = setup({
    argv: ["--no-open", "--port", String(await freePort())],
    listen: async () => { throw Object.assign(new Error("Port 8053 is in use."), { code: "EADDRINUSE" }); }
  });
  const handle = await preview(taken.options);
  assert.equal(handle.status, 1);
  assert.equal(taken.lines.at(-1), "Port 8053 is in use. Start the preview again.");
});

test("SIGINT stops the server and a running build, leaves no listener and no child process, and exits with 0", { skip: process.platform === "win32" ? "POSIX signals" : false, timeout: 60000 }, async () => {
  const { folder, options } = setup();
  const port = await freePort();
  const script = `
    import { preview } from ${JSON.stringify(new URL("../preview.mjs", import.meta.url).href)};
    await preview({
      argv: ["--no-open", "--port", ${JSON.stringify(String(port))}], root: ${JSON.stringify(root)}, prepare: false, interactive: true, signals: true,
      out: ${JSON.stringify(options.out)}, next: ${JSON.stringify(options.next)},
      buildCommand: (out) => [process.execPath, ${JSON.stringify(fakeBuild)}, out, ${JSON.stringify(join(folder, "mode"))}, "label", ${JSON.stringify(join(folder, "pids"))}]
    });`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["pipe", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const exited = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })));
  await until(() => output.includes("Press Return to build again, Ctrl-C to stop."), "the preview to serve");
  assert.equal(await connects("127.0.0.1", port), true);

  writeFileSync(join(folder, "mode"), "hang");
  child.stdin.write("\n");
  await until(() => existsSync(join(folder, "pids")), "the second build to start");
  const pids = JSON.parse(readFileSync(join(folder, "pids"), "utf8"));
  assert.ok(pids.every(alive), "the build and its child are running");

  child.kill("SIGINT");
  const { code, signal } = await exited;
  assert.equal(signal, null, output);
  assert.equal(code, 0, output);
  assert.match(output, /Building again \.\.\.\nStopped\.\n$/u);
  assert.equal(await connects("127.0.0.1", port), false, "no listener on the port");
  await until(() => pids.every((pid) => !alive(pid)), "the build and its child to end", 5000);
  assert.equal(output.includes("The build failed"), false, "a stopped build is not reported as a failure");
});
