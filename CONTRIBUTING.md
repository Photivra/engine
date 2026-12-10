# Contributing

Contributions are welcome. They must keep scientific integrity, source provenance, API consistency and the Apache-2.0 licensing boundary intact, and outside
contributions follow [Licensing of contributions](#licensing-of-contributions).

## Development setup

Use a supported Node.js release: maintained 22 (minimum 22.13), maintained 24, or 26 Current. Patched Node 24 is preferred for development and build tooling.

The reproducible npm path is:

```sh
npm ci
npm run check
npm run coverage
npm run build
npm run pack:check
```

What CI tests:

- The newest maintained LTS lines plus the newest Current release, through moving setup-node aliases (`lts/-1`, `lts/*`, `node`; today 22, 24 and 26).
- The `engines.node` minimum, 22.13.0. The minimum rises when its line reaches end of life.

See [the runtime policy](NODE_SUPPORT.md) and [1.0.1 migration and release preparation](docs/RELEASE_1_0_1.md).

For release preparation, also run `npm run docs:check` and `npm run release:consumer-check` after the build. The generated API reference must match the root exports. When public contracts change, regenerate it with `node scripts/generate-api-reference.mjs`.

### Git hooks

Run `npm run hooks:install` once per checkout. (From 2.0.0 the published manifest has no `prepare` or other lifecycle script, so this is not automatic.)

It points this checkout's Git hooks at `.githooks`. The `pre-push` hook runs `npm run prepush`: lint, typecheck, licence, SPDX-header, identity, browser-surface and generated-docs gates. It reports every failure at the end.

- It leaves an existing custom `core.hooksPath` unchanged.
- `git push --no-verify` skips it once.
- The test suite, coverage, build and package checks are still the commands above, plus CI.

### What runs where in CI

CI runs the static, coverage, documentation and package-surface gates once, on the primary `lts/*` leg. Every Node leg runs the test suite and the packed-consumer acceptance check.

Benchmark and browser-native profiling evidence runs in `native-performance.yml`: when its measured source or scripts change, nightly, and on manual dispatch.

### Preparing a release candidate

To align a release candidate's version numbers, run `npm run release:prepare -- <major.minor.patch>`. It:

- updates `package.json` and the lockfile root, `ENGINE_API_VERSION`, `CITATION.cff`, and the current-release mentions in `README.md` and `docs/DEVELOPERS.md`;
- writes the copyright years of `NOTICE`'s second line and the `LICENSE` appendix line as the range from 2026 to the year of the version's changelog heading, or the current year in UTC when that heading has no date yet ("Copyright 2026–2027 Shackelford Creative, LLC" in 2027), since the package is not rebuilt yearly; `npm run docs:check` fails when their last year is not the year of the version's changelog heading, and running `release:prepare` again with the same version then rewrites only these two lines (a release prepared in December and published in January) ([#815](https://github.com/Photivra/engine/issues/815));
- then regenerates `docs/api`.

It never changes `POC_SIMULATION_API_VERSION` or any schema or model version, and it never tags or publishes. The changelog, release record and publication dates stay manual.

Tag a release only after the `WebGPU conformance` workflow has passed on the release commit on `main` (its run after the merge, or the pull request's run on the same tree). The publish workflow's `WebGPU conformance proofs` job requires its three proofs and stops the release otherwise ([#713](https://github.com/Photivra/engine/issues/713)). Update the release branch to `main`'s tip before its last CI run and do not merge anything else first: a pull request's proofs count only when its head tree is `main`'s tree after the squash. If they do not, wait for `main`'s own WebGPU run after the merge (or run it on the tag) before re-running the publish jobs. The job also fails when its proofs are missing for another reason: a proof lasts 7 days, and it is named by the Node.js release it ran on, so a conformance run on another `lts/*` release than the publish job's does not count. In either case run the workflow on the release commit (`gh workflow run webgpu.yml --ref <tag>` if `main` has moved), then re-run the failed jobs of the publish run. The release tarball and the coverage parts that run keeps last one day; after that, re-run all jobs.

Before the tag, a release whose changelog states a GPU result on hardware needs the maintainer's hardware run on the release commit, recorded in [docs/WEBGPU_DEVICES.md](docs/WEBGPU_DEVICES.md). The documentation site deploys after the publish run only once the maintainer has set up GitHub Pages and set the repository variable `PAGES_DEPLOY` to `true` ([docs/DEVELOPERS.md](docs/DEVELOPERS.md#documentation-site)); until then the site is built and checked and the deployment is skipped.

Look at the site before publishing: `npm run site:preview -- --release`. It builds the documentation site from the checkout as the deployment after a publish builds it, serves it on `http://127.0.0.1:8053/` (this computer only; the next free port up to 8062 when 8053 is taken) and opens the browser; Return builds again and Ctrl-C stops it. It publishes nothing. In order, it:

1. checks Node against `site/package.json`'s `engines`;
2. installs the root's pinned tools (`npm ci --ignore-scripts`) when `node_modules` is missing or not the tools of `package-lock.json` (compared with `node_modules/.package-lock.json`), and builds the engine (`npm run build`) when `dist/index.js` is missing, older than the newest file under `src/`, or reports another version than `package.json` (the rendered examples need it);
3. installs the site's pinned tools (`npm ci --ignore-scripts --prefix site`) when `site/node_modules` is missing or not the tools of `site/package-lock.json` (compared with `site/node_modules/.package-lock.json`); a `node_modules` that is a link is never installed through (`npm ci` would empty the folder it points to), and the preview stops instead;
4. builds the site into `site/.cache/preview-next` (`node site/build.mjs --out ...`, a child process, so a change to `site/lib/` is picked up by the next build) and, only when that succeeds, moves it to `_site/` (both ignored by git);
5. serves `_site/` with the checks' server (`site/checks/serve.mjs`) on `127.0.0.1` only, port 8053 or the next free port up to 8062;
6. opens the default browser at the address it prints (`open`, `xdg-open` or `start`), unless `--no-open`;
7. waits: Return builds again (steps 2 to 4, skipping what is up to date) and keeps serving the previous build if that build fails; Ctrl-C stops the server and any running build; the preview exits with status 0 (`node site/preview.mjs`), and through `npm run` npm ends by the interrupt, so the shell shows status 130.

Options:

- `--release`: build as the deployment after a publish does (`SITE_PUBLISHED_VERSION` set to `package.json`'s version), so the newest version shows as "Published" with its install command: what a tag would publish. Without it the site is built as a pull request's run builds it, and the newest version shows the status its changelog heading states. In both modes the command prints what the publication guard (`site/guard.mjs`) would decide for a push to `main`.
- `--no-open`: do not open a browser.
- `--port N`: serve on port N, or stop if it is in use.
- `--help`: show the options.

The served files are the build's files byte for byte; nothing is added to the pages, so `--release` shows exactly what would be published, and the terminal's first line and the `127.0.0.1` address say that it is local. The command never publishes: no deploy step, no `git` or `gh` command that writes and no call to an outside service; its only network use is `npm ci` when tools are missing. Its output is plain text, one statement per line, with no color, spinner or cursor movement, so it reads the same in a screen reader and in a log.

What it prints (the version, page count and times are examples):

| State | Text |
| --- | --- |
| Start | `Local preview of the documentation site. Nothing is published or deployed.` |
| Default mode | `Mode: as a pull request builds it. (Use --release to see what a tag would publish.)` |
| `--release` | `Mode: as the deployment after a publish builds it (2.31.0 shown as Published).` |
| Tools up to date | `Engine: dist/ is up to date (2.31.0).` / `Site tools: up to date.` |
| Tools missing | `Installing the pinned tools (npm ci --ignore-scripts) ...` / `Installing the site's pinned tools (npm ci --ignore-scripts --prefix site) ...` |
| Tools missing or out of date, and `node_modules` (or `site/node_modules`) is a link | `<link> is a link to <target>, which does not hold the tools of <lock>.` / `The preview does not run npm ci through a link, because that would empty <target>.` / `Remove the link and start the preview again to install the tools here, or run npm ci --ignore-scripts in <folder> if its package-lock.json is the same.`, then `The site did not build. Nothing is being served.` (status 1; on Return, `The build failed. Still serving the previous build.`). `<link>` is `node_modules/` or `site/node_modules/`, `<lock>` is `package-lock.json` or `site/package-lock.json`, `<target>` the folder the link points to and `<folder>` the folder that holds it. |
| Engine stale | `Building the engine (npm run build): dist/ is older than src/ ...` (or `dist/ is missing`, or `dist/ reports <version>, package.json <version>`) |
| Built | `Built 486 pages into _site/ in 41 s.` |
| Guard | `Publication guard: a push to main would not deploy (<the guard's reason>).` (or `would deploy`) |
| Serving | `Serving _site/ at http://127.0.0.1:8053/ (this computer only).` |
| Port taken, a fallback found | `Port 8053 is in use; serving at http://127.0.0.1:8054/ instead.` |
| No port free | `Ports 8053 to 8062 are in use. Stop another preview or pass --port N.` (status 1) |
| `--port N` taken | `Port N is in use.` (status 1) |
| The port was taken while the preview started | `Port N is in use. Start the preview again.` (status 1) |
| Return pressed | `Building again ...` then `Built 486 pages in 38 s. Reload the page in the browser.` |
| A build fails at start | The build's own message, then `The site did not build. Nothing is being served.` (status 1) |
| A build fails on Return | The build's own message, then `The build failed. Still serving the previous build.` |
| Ctrl-C | `Stopped.` (the preview exits with status 0; through `npm run`, npm ends by the interrupt and the shell shows 130) |
| Old Node | `The site's tools need Node 24 or later; this is Node 22.13.0.` (status 1) |
| No browser could be opened | `Open http://127.0.0.1:8053/ in a browser.` (not an error) |
| Input is not a terminal | The "Press Return" line is left out; Ctrl-C (a signal) still stops it. |

Tests derive the expected engine version from `package.json` and `ENGINE_API_VERSION`, so a version bump needs no test edits.

## Before submitting

- Follow [docs/API_STYLE.md](docs/API_STYLE.md).
- Follow [docs/NUMERICAL_CORRECTNESS.md](docs/NUMERICAL_CORRECTNESS.md).
- Follow [docs/PROVENANCE.md](docs/PROVENANCE.md).
- Add meaningful analytical or regression tests.
- Update the documentation, briefly, when behaviour, assumptions, limitations, schemas, version numbers or public APIs change.
- Keep the published package browser-safe. Node-only transport code is repository-only contributor tooling and must not become a public package export.
- Keep the npm package version and `ENGINE_API_VERSION` equal. Keep `POC_SIMULATION_API_VERSION` and schema and model versions independent.
- For sensor and capture work, preserve native coordinate conventions, the separation between active capture and output crop, optical-axis offsets, and independent X/Y sampling.
- For provenance and calibration work, keep where evidence came from separate from the right to reuse it. Never treat geometric sample pitch as photon-collection area.
- Do not submit copied or adapted third-party code or data unless its licence and provenance are explicitly compatible and recorded.
- If generative tools helped with code or prose, you remain responsible for originality, licensing, scientific accuracy and confidentiality.

## Sensor/capture contribution checklist

Changes to sensor, capture, output or radiometry code should answer each question:

- Which coordinate space does each point, vector and rectangle use?
- Does the change keep native top-left / +X right / +Y down semantics?
- Are physical active capture and digital/output crop still separate?
- Does an off-center crop keep the optical-axis position?
- Are X/Y sampling differences preserved, or deliberately rejected?
- Does output resampling keep geometry unchanged unless an explicit transform says otherwise?
- Is physical focal length kept separate from diagonal-based 35 mm equivalence?
- Are unknown sensor facts left unknown instead of guessed?
- Is every evidence record legally usable in the way it is consumed?
- Is every approximate representation still labelled as an approximation?
- Could a radiometry change enable photon or noise claims without passing the readiness gate and without defensible calibration?

## Licensing of contributions

The engine has one copyright holder, Shackelford Creative, LLC (see `NOTICE`). Keeping it that way keeps open the
option of offering the engine under other licence terms as well as Apache-2.0. That option is lost the moment a
contribution by anyone else is merged without a grant covering it, so:

- **A contribution from anyone other than the owner is merged only after that contributor has signed the
  project's contributor licence agreement (CLA).** The CLA will let the contributor keep their copyright and
  grant the owner the right to license the contribution under any terms, including the Apache-2.0 release and
  any other licence the owner offers.
- **The CLA text is not published yet.** Until it is (as `CLA.md`), outside pull requests
  are reviewed and discussed but not merged. Pull requests from the owner are not affected.
- **No CLA is needed** for issues, bug reports, reviews, discussion, or documentation fixes small enough to carry
  no copyright (a typo, a broken link).
- The CLA is in addition to the Developer Certificate of Origin below, not a replacement for it.

## Contributor certification

Contributions are made under the [Developer Certificate of Origin 1.1](DCO).

Every commit meant for inclusion should carry a `Signed-off-by` line. The simplest way is:

```sh
git commit -s
```

By signing off, you certify the DCO for that contribution. That includes your right to submit it under the project's open-source licence, and your acceptance that the contribution record is public and kept indefinitely.

## Scientific changes

A pull request that changes calculations should include:

- the equation or model being added or changed;
- assumptions, coordinate conventions and units;
- provenance and references;
- analytical or independently reproducible test cases;
- any change in numerical behaviour;
- uncertainty and approximation notes where relevant;
- the compatibility impact on the root engine API and/or the composed POC simulation API, if any;
- coordinate-system and invariance tests for geometry changes;
- for sensor and radiometry changes: the evidence, reuse rights, calibration or approximation status, and how uncertainty and limitations are handled.

Critical scientific regressions and unsupported scientific claims block a release.
