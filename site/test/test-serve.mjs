// SPDX-License-Identifier: Apache-2.0
// The checks' server, site/checks/serve.mjs (#860): a port in use is reported in one line, by the function and by the
// command line, and port 0 still serves.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { serve } from "../checks/serve.mjs";

const serveFile = fileURLToPath(new URL("../checks/serve.mjs", import.meta.url));
const directory = mkdtempSync(join(tmpdir(), "site-serve-"));
writeFileSync(join(directory, "index.html"), "<!doctype html><title>x</title>");
// A folder whose index.html is itself a folder: reading it fails (EISDIR).
mkdirSync(join(directory, "broken/index.html"), { recursive: true });
test.after(() => rmSync(directory, { recursive: true, force: true }));

/** A node:net listener that holds a port on 127.0.0.1 for the test. */
async function holdPort(t) {
  const holder = createServer();
  await new Promise((done) => holder.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => holder.close(done)));
  return holder.address().port;
}

test("serve() rejects a port in use with one line and the code", async (t) => {
  const port = await holdPort(t);
  await assert.rejects(serve(directory, port), (error) => {
    assert.equal(error.message, `Port ${port} is in use.`);
    assert.equal(error.code, "EADDRINUSE");
    assert.equal(error.cause?.code, "EADDRINUSE");
    return true;
  });
});

test("the command line reports a port in use in one line and exits with status 1", async (t) => {
  const port = await holdPort(t);
  const child = spawn(process.execPath, [serveFile, directory, String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const code = await new Promise((done) => child.once("close", done));
  assert.equal(code, 1);
  assert.equal(stderr, `Port ${port} is in use. Stop the program that uses it, or pass another port: node site/checks/serve.mjs [_site] [port].\n`);
  assert.equal(stdout, "");
  assert.equal(stderr.includes("node:events"), false);
  assert.equal(stderr.includes("    at "), false);
});

test("serve() on port 0 still listens and answers 200 for a file", async (t) => {
  const site = await serve(directory);
  t.after(() => site.close());
  const status = await new Promise((done, reject) => get(`${site.origin}/index.html`, (response) => {
    response.resume();
    done(response.statusCode);
  }).on("error", reject));
  assert.equal(status, 200);
});

/** Sends one raw request line and returns the status code of the answer, or undefined when none comes. */
function rawStatus(origin, line) {
  const { hostname, port } = new URL(origin);
  return new Promise((done, reject) => {
    const socket = connect({ host: hostname, port: Number(port) });
    let text = "";
    socket.once("connect", () => socket.write(`${line}\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`));
    socket.on("data", (chunk) => { text += chunk; });
    socket.once("end", () => done(Number(/^HTTP\/1\.1 (\d{3})/u.exec(text)?.[1])));
    socket.once("error", reject);
    // No answer in 5 s (the handler threw): no status.
    socket.setTimeout(5000, () => {
      socket.destroy();
      done(undefined);
    });
  });
}

test("requests that do not parse, a missing 404.html and a read error are answered, and the server keeps running", async (t) => {
  const site = await serve(directory);
  t.after(() => site.close());
  assert.equal(await rawStatus(site.origin, "GET /% HTTP/1.1"), 400, "a path that does not decode");
  assert.equal(await rawStatus(site.origin, "GET //[ HTTP/1.1"), 400, "an address that does not parse");
  assert.equal(await rawStatus(site.origin, "GET /nope HTTP/1.1"), 404, "no 404.html in the folder");
  assert.equal(await rawStatus(site.origin, "HEAD /nope HTTP/1.1"), 404);
  assert.equal(await rawStatus(site.origin, "GET /broken/ HTTP/1.1"), 500, "index.html cannot be read");
  assert.equal(await rawStatus(site.origin, "GET / HTTP/1.1"), 200, "still serving");
});
