// SPDX-License-Identifier: Apache-2.0
// One command to build the documentation site from this checkout and look at it in a browser (#849). It never publishes:
// no deploy, no git or gh command that writes, no call to an outside service; the only network use is `npm ci` when the
// pinned tools are missing. The served files are the build's files byte for byte, so `--release` shows exactly what a
// tag would publish.
//
//   npm run site:preview [-- --release] [-- --no-open] [-- --port N]     # at the repository root
//   node site/preview.mjs --help
//
// Steps: check Node against site/package.json's engines; install the root's tools and build the engine when they are
// missing or out of date; install the site's tools when missing or out of date; build into site/.cache/preview-next
// and, only when that succeeds, move it to _site/; serve _site/ on 127.0.0.1 (port 8053, else the next free one up to
// 8062); open the browser. Return builds again; Ctrl-C stops the server and any running build.
//
// Output is plain text, one statement per line, with no color, spinner or cursor movement, so it reads the same in a
// screen reader and in a log.
import { spawn } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serve } from "./checks/serve.mjs";

const siteDir = fileURLToPath(new URL(".", import.meta.url));
const defaultRoot = resolve(siteDir, "..");

export const FIRST_PORT = 8053;
export const LAST_PORT = 8062;

export const HELP = `Usage: npm run site:preview [-- options]   (or: node site/preview.mjs [options])

Builds the documentation site from this checkout into _site/ and serves it on this computer only
(http://127.0.0.1:8053/, or the next free port up to 8062). Nothing is published or deployed.

Options:
  --release   Build as the deployment after a publish does: package.json's version shows as Published.
  --no-open   Do not open a browser.
  --port N    Serve on port N, or stop if it is in use.
  --help      Show this text.

Press Return to build again (only when the input is a terminal); Ctrl-C stops.
`;

/** Parses the command line; returns { release, open, port, help } or { error }. */
export function parseArguments(argv) {
  const options = { release: false, open: true, port: undefined, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--release") options.release = true;
    else if (argument === "--no-open") options.open = false;
    else if (argument === "--help" || argument === "-h") options.help = true;
    else if (argument === "--port" || argument.startsWith("--port=")) {
      const value = argument === "--port" ? argv[++index] : argument.slice("--port=".length);
      if (value === undefined || !/^\d+$/u.test(value) || Number(value) < 1 || Number(value) > 65535) {
        return { error: `--port needs a whole number from 1 to 65535${value === undefined ? "" : `, not "${value}"`}.` };
      }
      options.port = Number(value);
    } else return { error: `Unknown option "${argument}". Use --help to see the options.` };
  }
  return options;
}

/** The lowest Node major that a `>=N` engines range allows, or undefined for another form. */
export function requiredNodeMajor(range) {
  const match = /^\s*>=\s*v?(\d+)(?:\.\d+){0,2}\s*$/u.exec(range ?? "");
  return match ? Number(match[1]) : undefined;
}

/** The refusal for an old Node, or undefined when `version` (e.g. "v22.13.0") meets `range`. */
export function nodeRefusal(range, version) {
  const major = requiredNodeMajor(range);
  if (major === undefined) return undefined;
  const current = version.replace(/^v/u, "");
  return Number(current.split(".")[0]) >= major ? undefined : `The site's tools need Node ${major} or later; this is Node ${current}.`;
}

const mtime = (path) => statSync(path).mtimeMs;

/**
 * Whether `directory/node_modules` holds the tools of `directory/package-lock.json`: "missing" (no node_modules, links
 * followed), "current" (npm's own record of the install, node_modules/.package-lock.json, has the lockfile's packages
 * with equal version, resolved and integrity, an absent one only when optional, and nothing else) or "stale". File
 * times are not used: a checkout or a worktree writes a new lockfile time without changing what it names.
 */
export function toolsState(directory) {
  const modules = join(directory, "node_modules");
  if (!existsSync(modules)) return "missing";
  let lock;
  let installed;
  try {
    lock = JSON.parse(readFileSync(join(directory, "package-lock.json"), "utf8")).packages ?? {};
    installed = JSON.parse(readFileSync(join(modules, ".package-lock.json"), "utf8")).packages ?? {};
  } catch {
    return "stale";
  }
  // Only these three fields: npm leaves others (libc) out of its record of the install.
  const same = (a, b) => a.version === b.version && a.resolved === b.resolved && a.integrity === b.integrity;
  for (const [key, entry] of Object.entries(lock)) {
    if (key === "") continue;
    if (key in installed ? !same(entry, installed[key]) : entry.optional !== true) return "stale";
  }
  return Object.keys(installed).every((key) => key in lock) ? "current" : "stale";
}

/** The absolute target when `directory/node_modules` is a symbolic link (dangling or not), else undefined. */
export function linkTarget(directory) {
  const modules = join(directory, "node_modules");
  let stats;
  try {
    stats = lstatSync(modules);
  } catch {
    return undefined;
  }
  return stats.isSymbolicLink() ? resolve(directory, readlinkSync(modules)) : undefined;
}

function newestFile(directory) {
  let newest = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestFile(path) : mtime(path));
  }
  return newest;
}

/** Why the engine in dist/ must be built again, or undefined when it is up to date. */
export function engineStaleReason(root) {
  const index = join(root, "dist/index.js");
  if (!existsSync(index)) return "dist/ is missing";
  if (mtime(index) < newestFile(join(root, "src"))) return "dist/ is older than src/";
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const versionFile = join(root, "dist/core/version.js");
  const built = existsSync(versionFile) ? /ENGINE_API_VERSION\s*=\s*"([^"]+)"/u.exec(readFileSync(versionFile, "utf8"))?.[1] : undefined;
  if (built !== version) return `dist/ reports ${built ?? "no version"}, package.json ${version}`;
  return undefined;
}

/** True when a TCP port on 127.0.0.1 can be listened on now. */
export function portFree(port) {
  return new Promise((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen({ port, host: "127.0.0.1", exclusive: true }, () => probe.close(() => done(true)));
  });
}

/** Opens `url` in the default browser; resolves true when the opener started. */
export function openBrowser(url) {
  const [command, args] = process.platform === "darwin" ? ["open", [url]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
      : ["xdg-open", [url]];
  return new Promise((done) => {
    let child;
    try {
      child = spawn(command, args, { stdio: "ignore", detached: process.platform !== "win32" });
    } catch {
      done(false);
      return;
    }
    child.once("error", () => done(false));
    child.once("spawn", () => {
      child.unref();
      done(true);
    });
  });
}

/**
 * Runs the preview. Every outside effect can be injected for the tests: `write` (one line of output), `input` (the
 * stream Return is read from), `interactive` (default: `input.isTTY`), `opener` (opens the browser), `buildCommand`
 * (the build's [command, ...arguments] for an output folder), `npm` ([command, ...leading arguments] of the three npm
 * runs), `listen` (starts the server: site/checks/serve.mjs, with HTML sent as no-cache), `ports` ([first, last] tried without --port), `prepare` (false skips the Node, tool and engine steps),
 * `out` and `next` (the served folder and the folder a build writes into), `signals` (true: SIGINT and SIGTERM stop the
 * preview, from its first step, and exit the process with status 0; the command line sets it).
 * Resolves to a handle { status, origin, rebuild(), stop() }; `status` is 1 when nothing is served.
 */
export async function preview({
  argv = [], root = defaultRoot, env = process.env, write = (line) => process.stdout.write(`${line}\n`),
  input = process.stdin, interactive, opener = openBrowser, prepare = true, signals = false,
  npm = [process.platform === "win32" ? "npm.cmd" : "npm"], listen = serve, ports = [FIRST_PORT, LAST_PORT],
  out = join(root, "_site"), next = join(root, "site/.cache/preview-next"),
  buildCommand = (folder) => [process.execPath, join(root, "site/build.mjs"), "--out", folder]
} = {}) {
  const options = parseArguments(argv);
  if (options.error) {
    write(options.error);
    return { status: 1 };
  }
  if (options.help) {
    write(HELP.trimEnd());
    return { status: 0 };
  }
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const running = new Set();
  let stopping = false;
  const shown = (path) => `${relative(root, path) || "."}/`.replace(/\\/gu, "/");

  // A child process with its output kept; shown only when it fails. On POSIX it gets its own process group, so a stop
  // ends its own children too (the build's Tailwind run) and the terminal's Ctrl-C reaches only this process.
  const run = (command, args, childEnv = env) => new Promise((done) => {
    const child = spawn(command, args, { cwd: root, env: childEnv, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32", shell: command.endsWith(".cmd") });
    const output = [];
    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => output.push(chunk));
    running.add(child);
    child.once("error", (error) => {
      running.delete(child);
      done({ code: 1, output: `${error.message}\n` });
    });
    child.once("close", (code, signal) => {
      running.delete(child);
      done({ code: code ?? (signal ? 1 : 0), output: Buffer.concat(output).toString("utf8") });
    });
  });
  const showOutput = (text) => {
    const trimmed = text.trimEnd();
    if (trimmed) write(trimmed);
  };
  const [npmCommand, ...npmArguments] = npm;
  const runNpm = (...args) => run(npmCommand, [...npmArguments, ...args]);

  // npm ci empties node_modules before it installs, through a link too: the folder it points to would lose its tools.
  const linked = (directory, prefix) => {
    const target = linkTarget(directory);
    if (target === undefined) return false;
    write(`${prefix}node_modules/ is a link to ${target}, which does not hold the tools of ${prefix}package-lock.json.`);
    write(`The preview does not run npm ci through a link, because that would empty ${target}.`);
    write(`Remove the link and start the preview again to install the tools here, or run npm ci --ignore-scripts in ${dirname(target)} if its package-lock.json is the same.`);
    return true;
  };

  // Steps 2 and 3: the root's tools and the engine, then the site's tools. `quiet` leaves out the up-to-date lines.
  const tools = async (quiet) => {
    if (!prepare) return true;
    if (toolsState(root) !== "current") {
      if (linked(root, "")) return false;
      write("Installing the pinned tools (npm ci --ignore-scripts) ...");
      const result = await runNpm("ci", "--ignore-scripts");
      if (result.code !== 0) return failed(result, "The pinned tools could not be installed.");
    }
    const stale = engineStaleReason(root);
    if (stale) {
      write(`Building the engine (npm run build): ${stale} ...`);
      const result = await runNpm("run", "build");
      if (result.code !== 0) return failed(result, "The engine did not build.");
    } else if (!quiet) write(`Engine: dist/ is up to date (${version}).`);
    if (toolsState(join(root, "site")) !== "current") {
      if (linked(join(root, "site"), "site/")) return false;
      write("Installing the site's pinned tools (npm ci --ignore-scripts --prefix site) ...");
      const result = await runNpm("ci", "--ignore-scripts", "--prefix", "site");
      if (result.code !== 0) return failed(result, "The site's tools could not be installed.");
    } else if (!quiet) write("Site tools: up to date.");
    return true;
  };
  const failed = (result, line) => {
    if (stopping) return false;
    showOutput(result.output);
    write(line);
    return false;
  };

  // Step 4: build into `next`, then move it to `out` only when the build succeeded.
  const buildEnv = { ...env };
  if (options.release) buildEnv.SITE_PUBLISHED_VERSION = version;
  else delete buildEnv.SITE_PUBLISHED_VERSION;
  const build = async () => {
    const started = Date.now();
    rmSync(next, { recursive: true, force: true });
    mkdirSync(dirname(next), { recursive: true });
    const [command, ...args] = buildCommand(next);
    const result = await run(command, args, buildEnv);
    if (stopping) return undefined;
    if (result.code !== 0 || !existsSync(join(next, "index.html"))) {
      showOutput(result.output);
      return undefined;
    }
    const old = `${next}-old`;
    rmSync(old, { recursive: true, force: true });
    if (existsSync(out)) renameSync(out, old);
    renameSync(next, out);
    rmSync(old, { recursive: true, force: true });
    const counted = /Built (\d+) pages/u.exec(result.output)?.[1];
    return { pages: counted === undefined ? countPages(out) : Number(counted), seconds: Math.round((Date.now() - started) / 1000) };
  };

  write("Local preview of the documentation site. Nothing is published or deployed.");
  write(options.release ? `Mode: as the deployment after a publish builds it (${version} shown as Published).`
    : "Mode: as a pull request builds it. (Use --release to see what a tag would publish.)");
  if (prepare) {
    const siteEngines = JSON.parse(readFileSync(join(root, "site/package.json"), "utf8")).engines?.node;
    const refusal = nodeRefusal(siteEngines, process.version);
    if (refusal) {
      write(refusal);
      return { status: 1 };
    }
  }

  let server;
  let origin;
  let building;
  let stopped;
  let onSignal;
  let onData;
  const stop = () => {
    stopped ??= (async () => {
      stopping = true;
      if (onSignal) process.off("SIGINT", onSignal).off("SIGTERM", onSignal);
      if (onData) {
        input.off("data", onData);
        input.pause();
      }
      for (const child of running) {
        try {
          if (process.platform !== "win32") process.kill(-child.pid, "SIGTERM");
          else child.kill();
        } catch {
          child.kill();
        }
      }
      await building?.catch(() => {});
      await server?.close();
      write("Stopped.");
    })();
    return stopped;
  };

  // Ctrl-C works from here on: it ends a running install or build too, which run in their own process groups.
  if (signals) {
    onSignal = () => stop().then(() => process.exit(0));
    process.on("SIGINT", onSignal).on("SIGTERM", onSignal);
  }
  const refuse = (line) => {
    if (onSignal) process.off("SIGINT", onSignal).off("SIGTERM", onSignal);
    if (line) write(line);
    return { status: 1 };
  };
  const pending = new Promise(() => {});
  if (!(await tools(false))) return stopping ? pending : refuse("The site did not build. Nothing is being served.");
  if (stopping) return pending;
  write("Building the site ...");
  const first = await build();
  if (stopping) return pending;
  if (!first) return refuse("The site did not build. Nothing is being served.");
  write(`Built ${first.pages} pages into ${shown(out)} in ${first.seconds} s.`);
  await guardLine(root, version, write);

  // Step 5: 127.0.0.1 only; the first free port of 8053 to 8062, or exactly --port.
  let port = options.port;
  if (port !== undefined) {
    if (!(await portFree(port))) return refuse(`Port ${port} is in use.`);
  } else {
    for (let candidate = ports[0]; candidate <= ports[1] && port === undefined; candidate += 1) {
      if (await portFree(candidate)) port = candidate;
    }
    if (port === undefined) return refuse(`Ports ${ports[0]} to ${ports[1]} are in use. Stop another preview or pass --port N.`);
  }
  if (stopping) return pending;
  try {
    // HTML with no-cache: a page opened again after a rebuild comes from the new build, not the browser's cache.
    server = await listen(out, port, { htmlCacheControl: "no-cache" });
  } catch (error) {
    // The port was free when it was checked and taken before the server listened.
    return refuse(`${error.message} Start the preview again.`);
  }
  origin = server.origin;
  const address = `${origin}/`;
  if (options.port === undefined && port !== ports[0]) write(`Port ${ports[0]} is in use; serving at ${address} instead.`);
  write(`Serving ${shown(out)} at ${address} (this computer only).`);

  // Step 6.
  if (options.open && !(await opener(address))) write(`Open ${address} in a browser.`);

  // Step 7: Return builds again; one build at a time.
  const rebuild = () => {
    if (stopping) return Promise.resolve(false);
    if (building) return building;
    building = (async () => {
      write("Building again ...");
      if (!(await tools(true))) {
        if (!stopping) write("The build failed. Still serving the previous build.");
        return false;
      }
      const result = await build();
      if (stopping) return false;
      if (!result) {
        write("The build failed. Still serving the previous build.");
        return false;
      }
      write(`Built ${result.pages} pages in ${result.seconds} s. Reload the page in the browser.`);
      return true;
    })().finally(() => {
      building = undefined;
    });
    return building;
  };
  if (interactive ?? Boolean(input?.isTTY)) {
    write("Press Return to build again, Ctrl-C to stop.");
    onData = (chunk) => {
      if (String(chunk).includes("\n") || String(chunk).includes("\r")) rebuild();
    };
    input.on("data", onData);
    input.resume();
  }
  return { status: 0, origin, port, rebuild, stop };
}

function countPages(directory) {
  let count = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) count += countPages(join(directory, entry.name));
    else if (entry.name.endsWith(".html")) count += 1;
  }
  return count;
}

// What site/guard.mjs would decide for a push to main. The site's Markdown parser is loaded only now, after its tools
// are installed.
async function guardLine(root, version, write) {
  const { loadDocument } = await import(pathToFileURL(join(root, "site/lib/markdown.mjs")).href);
  const { publicationGuard } = await import(pathToFileURL(join(root, "site/lib/changelog.mjs")).href);
  const { deploy, reason } = publicationGuard(loadDocument("CHANGELOG.md", readFileSync(join(root, "CHANGELOG.md"), "utf8")), version);
  write(`Publication guard: a push to main would ${deploy ? "deploy" : "not deploy"} (${reason}).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const handle = await preview({ argv: process.argv.slice(2), signals: true });
  if (handle.status !== 0 || !handle.stop) process.exit(handle.status);
}
