// SPDX-License-Identifier: Apache-2.0
// A loopback server for the built site, as GitHub Pages serves it: directory addresses to index.html, the not-found page
// with status 404, gzip when the client accepts it. Used by the browser pass and the Lighthouse run.
//
//   node site/checks/serve.mjs [_site] [port]
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import process from "node:process";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json", ".xml": "application/xml", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2"
};
const COMPRESSIBLE = new Set([".html", ".css", ".js", ".json", ".xml", ".txt", ".svg"]);

/**
 * Serves `directory` on 127.0.0.1; resolves to { origin, close, requests } where `requests` lists every path asked for.
 * `htmlCacheControl` is the cache-control header of HTML responses (the local preview sends "no-cache", so a page built
 * again is fetched again); every other file keeps max-age=600.
 */
export function serve(directory, port = 0, { htmlCacheControl = "max-age=600" } = {}) {
  const base = resolve(directory);
  const requests = [];
  const cache = new Map();
  const answer = (request, response) => {
    // A request address or path that does not parse is answered 400, as one outside the folder is.
    let url;
    let path;
    try {
      url = new URL(request.url ?? "/", "http://127.0.0.1");
      path = normalize(join(base, decodeURIComponent(url.pathname)));
    } catch {
      response.writeHead(400).end();
      return;
    }
    requests.push(url.pathname);
    if (path !== base && !path.startsWith(base + sep)) {
      response.writeHead(400).end();
      return;
    }
    if (existsSync(path) && statSync(path).isDirectory()) {
      if (!url.pathname.endsWith("/")) {
        response.writeHead(301, { location: `${url.pathname}/${url.search}` }).end();
        return;
      }
      path = join(path, "index.html");
    }
    let status = 200;
    if (!existsSync(path)) {
      status = 404;
      path = join(base, "404.html");
      if (!existsSync(path)) {
        const text = Buffer.from("Not found\n");
        response.writeHead(404, { "content-type": TYPES[".txt"], "content-length": text.length }).end(request.method === "HEAD" ? undefined : text);
        return;
      }
    }
    const extension = extname(path);
    const headers = { "content-type": TYPES[extension] ?? "application/octet-stream", "cache-control": extension === ".html" ? htmlCacheControl : "max-age=600" };
    let body = readFileSync(path);
    if (COMPRESSIBLE.has(extension) && /\bgzip\b/u.test(request.headers["accept-encoding"] ?? "")) {
      const key = `${path}:${statSync(path).mtimeMs}`;
      if (!cache.has(key)) cache.set(key, gzipSync(body, { level: 9 }));
      body = cache.get(key);
      headers["content-encoding"] = "gzip";
      headers.vary = "Accept-Encoding";
    }
    headers["content-length"] = body.length;
    response.writeHead(status, headers).end(request.method === "HEAD" ? undefined : body);
  };
  // Any other error while answering (a file that cannot be read) is answered 500; the server keeps running.
  const server = createServer((request, response) => {
    try {
      answer(request, response);
    } catch {
      if (response.headersSent) response.destroy();
      else response.writeHead(500).end();
    }
  });
  return new Promise((resolveServer, reject) => {
    // A port that cannot be listened on rejects with one plain line, and keeps the original error as its cause.
    server.once("error", (error) => {
      const message = error.code === "EADDRINUSE" ? `Port ${port} is in use.` : `The server could not listen on 127.0.0.1:${port} (${error.code}).`;
      reject(Object.assign(new Error(message, { cause: error }), { code: error.code }));
    });
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolveServer({ origin: `http://127.0.0.1:${address.port}`, requests, close: () => new Promise((done) => server.close(done)) });
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const site = await serve(process.argv[2] ?? "_site", Number(process.argv[3] ?? 4173));
    process.stdout.write(`Serving on ${site.origin}\n`);
  } catch (error) {
    process.stderr.write(`${error.code === "EADDRINUSE" ? `${error.message} Stop the program that uses it, or pass another port: node site/checks/serve.mjs [_site] [port].` : error.message}\n`);
    process.exit(1);
  }
}
