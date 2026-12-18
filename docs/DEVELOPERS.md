# Developer guide

This is the entry point for **@photivra/engine 2.32.0**, root API contract **2.32.0**. 2.32.0 was prepared on December 18, 2026; npm publishing runs only from the maintainer's `v2.32.0` tag, and the [2.32.0 release record](RELEASE_2_32_0.md) states whether that has happened. The latest published release is 2.31.0 (December 14, 2026, [record](RELEASE_2_31_0.md)).

Repository `main` may later describe newer development. For the stable contract, use a published release's packaged docs or its exact tag. [Release notes and migration](RELEASE_1_3_0.md) explain why the package version and the root API version are now the same number.

Photivra is a TypeScript calculation library, published as ESM under Apache-2.0, with no runtime npm dependencies. Its results carry explicit units, deterministic data, provenance (where a result came from and how it was made) and clearly bounded scientific approximations.

The package does **not** supply a hosted API, a renderer, a UI, commercial camera calibration, or an automatic agent service. [Photivra's public site](https://photivra.com) is separate from the engine's licence. You do not need an application account to read the engine documentation here.

## Install and calculate

Install with `npm install @photivra/engine@2.32.0`. The [2.32.0 release record](RELEASE_2_32_0.md) and the [changelog](../CHANGELOG.md) describe the current release.

```ts
import { calculateFieldOfView, ENGINE_API_VERSION } from "@photivra/engine";

const horizontal = calculateFieldOfView({ focalLengthMm: 50, sensorDimensionMm: 36 });
console.log(ENGINE_API_VERSION); // 2.32.0: matches the package version
console.log(horizontal.value.degrees); // approximately 39.60, ideal infinity-focus geometry
console.log(horizontal.provenance); // read assumptions/status with the value
```

### Runtimes

- The root export is browser-safe.
- Supported Node versions for running and tooling: Node 22.13+ on the maintained 22 line, the maintained 24 line, and Node 26 Current. Patched Node 24 is preferred.
- The broad minimum in the manifest does not mean untested or end-of-life lines are supported.
- A browser must provide the documented ES APIs, including `structuredClone`, typed arrays and Web Crypto where used. A browser-safe import graph is not a promise about every browser version, or about rendering speed.

See the [runtime policy](../NODE_SUPPORT.md).

### What calls return

| Kind of call | Returns |
| --- | --- |
| Primitive calculation | Usually `CalculationResult<T>`: `value`, `provenance` and optional `quality`. |
| Parser | A validated value. |
| Plan or snapshot | Its own independently versioned record. |
| Assessment | Explicit blockers (reasons it cannot proceed). |
| Paired export | A Promise, because hashing is asynchronous. |

None of these proves calibrated accuracy. Do not infer it from successful parsing, a complete stage graph, a generic tier name, or a deterministic replay.

## Find the operation by scientific task

These rows were last reviewed for package/root API 1.3.0. The later 1.4.0 and 1.5.0 minor releases and the 2.0.0 major release are summarized in the [changelog](../CHANGELOG.md) and in their own guides.

- Direct calculations are synchronous and browser-safe unless the row says otherwise.
- A listed primitive is not automatically an app feature, and is not supported in every production combination.
- The [API reference](API_REFERENCE.md) lists every root export with its exact signature. The linked guides own the equations, inputs, defaults, errors and limits.

| Task | Start here / executable evidence | What is supported |
| --- | --- | --- |
| FOV (field of view), focus, depth of field, subject size | [Usage: field of view](USAGE.md#field-of-view), [physics](PHYSICS_FOUNDATION.md), [quick start](examples/quick-start.mjs) | Ideal paraxial / thin-lens geometry. Explicit mm, metres and axes. |
| Aperture, diffraction, sampled PSF (point-spread function) | [PSF foundation](PSF_FOUNDATION.md), [usage](USAGE.md#real-lens-psf-profiles-and-complex-pupil-reference) | PSF shape and light throughput are kept separate. Support is explicit. No inferred commercial calibration. |
| Metering and exposure modes | [Usage: relative metering](USAGE.md#relative-pre-exposure-metering), [API conventions](API_STYLE.md) | Relative linear signal before exposure. Compensation is applied to the target before exposure control. ISO does not create photons. |
| Rigid or depth-dependent motion, and stabilization | [Motion](MOTION_AND_SIGNAL.md), [stabilization](STABILIZATION.md) | Declared constant-motion and generic control models. Visibility (what hides what) stays the caller's job. |
| Continuous or discrete spectral measures | [Scene/illumination](SCENE_RADIANCE_AND_ILLUMINATION.md) | Continuous per-nanometre quantities (dλ in nm) versus wavelength-integrated line fractions. `distribute*` keeps the quantity's domain. |
| Sampling, response validity, photon/electron expectations | [Usage](USAGE.md#sensor-spectral-response), [temporal EQE](SENSOR_EQE_TEMPORAL_EXPOSURE.md) | Exact bindings to source plane, area, profile, wavelength and time. No implicit QE (quantum efficiency) or collection area. |
| Run a declared environment through production RAW to output | [Production envelope](PRODUCTION_ENVIRONMENT_CAPTURE.md), [complete packed example](examples/production-capture.mjs) | The Node example loads its own data. The engine callback is synchronous. Limits: 4,096 native sites / 100,000 provider evaluations. |
| Browser-first dense-pupil Focus/Depth native capture | [Reference-executor handoff (#234)](BROWSER_NATIVE_CAPTURE_REFERENCE_EXECUTOR_HANDOFF.md), [support envelope (#224)](BROWSER_NATIVE_CAPTURE_ENVELOPE.md), [numerical evidence matrix](BROWSER_NATIVE_CAPTURE_NUMERICAL_ACCEPTANCE.md), [prepared-state contract](BROWSER_NATIVE_CAPTURE_PREPARED_STATE.md), [robust-geometry contract](BROWSER_NATIVE_CAPTURE_ROBUST_GEOMETRY.md), [resource-accounting contract](BROWSER_NATIVE_CAPTURE_RESOURCE_ACCOUNTING.md), [Path-B adoption/version gate](BROWSER_NATIVE_CAPTURE_PATH_B_ADOPTION.md), [dense-pupil evidence](DENSE_PUPIL_QUALIFICATION.md) | The agreed plan (#233) defines one Path-A float64 reference executor as the implementation and evidence target for #234. Building it, and qualifying the #224 envelope, are separate work. |
| Keep or reconstruct RAW, and develop a preview | [RAW envelope](RAW_FRAME_ENVELOPE.md), [processed output](PROCESSED_OUTPUT.md) | Signed shadow values, absolute CFA (colour filter array) phase, explicit sensor-channel colour and white balance. Rendering does not redraw noise. |
| Pair a native CFA DNG with a processed JPEG | [Photographic export](PHOTOGRAPHIC_EXPORT.md), [acceptance](EXPORT_ACCEPTANCE.md) | Async Web Crypto. Registered Bayer reference. 1:1 output crop. The caller saves the bytes. |
| Read DNG/TIFF-EP raw files; write wide-gamut/HDR PNG | [DNG import and PNG output](IMPORT_AND_PNG.md) | Reads stored codes and metadata only. Untrusted input is bounded. PNG code values are encoded by the caller, with sRGB/ICC/cICP signalling. No AVIF/HEIC. |
| Embed or find Content Credentials (C2PA) in a JPEG, PNG or DNG export | [Content Credentials](CONTENT_CREDENTIALS.md) | Caller builds, signs and validates the manifest; the engine embeds the placeholder, returns the hash exclusions and SHA-256, writes the signed store at the same length, and finds an existing store. No keys, no network. |
| Commit a capture; ideal virtual-camera colour; linear encoding | [Capture](SIMULATED_CAPTURE.md), [ideal color](CAPTURE_COLOR.md), [encoding](LINEAR_CAPTURE_ENCODING.md) | Ideal XYZ encoding is different from approximate sensor-channel development. |
| Generic tiers and correction cost | [Presets](GENERIC_TIER_PRESETS.md), [tier acceptance](TIER_ACCEPTANCE.md), [correction](DIGITAL_OPTICS_FOUNDATION.md) | Versioned synthetic assets owned by the project. No universal quality ranking. |
| Optional WebGPU acceleration of PSF convolution, native SDR and RAW development | [WebGPU backend](WEBGPU.md), [hardware record](WEBGPU_DEVICES.md), [usage](USAGE.md#optional-webgpu-image-kernels) | Labelled float32 approximation, with error bounds stated in advance and tested on a real GPU adapter. CPU float64 stays the reference and the only bit-exact path. The hardware record lists the devices each run was confirmed on; a release record links the rows for its version. |
| Reproduce conformance and performance results | [Scientific suite](SCIENTIFIC_CONFORMANCE.md), [performance disposition](V1_PERFORMANCE_DISPOSITION.md) | Science gates run in CI. Node measurements do not establish browser or megapixel performance. |
| Optional local HTTP development transport | [Repository POC](POC_API.md) | Node-only tooling in the checkout, excluded from the root export and the package. Unauthenticated, loopback only. |

## Complete packed examples

The package includes `docs/examples/quick-start.mjs` and `production-capture.mjs`. To run them:

1. Install the package in a Node ESM project directory.
2. Copy both files and `production-request.json` from `node_modules/@photivra/engine/docs/examples/` into that directory.
3. Run them with Node.

The quick start checks independent geometry and exposure invariants.

The production example runs the same small synthetic fixture used in final conformance (2×2 sites, narrow band). It goes through all fourteen production stages and the paired byte export, and keeps the exact RAW codes and deterministic replay. It writes no files and installs no renderer.

The JSON data is deliberately synthetic:

- uniform angular radiance `1e-9 * (1 + 200t)` W/m²/sr/nm;
- a 540–560 nm band;
- an independently declared 800×600 µm sensitive aperture and a package-incident EQE (external quantum efficiency) of 0.4;
- a registered opening-reference time;
- a fixed seed and generic consumer profiles.

This is a controlled regression laboratory. It is not a real scene, a real native camera pixel pitch, calibrated colour or visibility, proof of PSF transport, or a convergence bound. Production supports only the envelope linked above. The tiny DNG demonstrates byte serialization and lineage; acceptance by external readers uses separate, larger fixtures.

The [Usage Guide](USAGE.md) has two kinds of snippet:

- **complete snippets**, which run on their own; and
- **composition fragments**, clearly marked, which need bindings validated earlier.

The release checker typechecks and runs every complete importing snippet against the packed package. For fragments it lists the bindings they depend on, without pretending that missing calibration data exists.

## Contracts and support

- Use only `import ... from "@photivra/engine"`. Deep paths, and the repository's transport, scripts and test helpers, are unsupported.
- TypeScript declarations describe shape only. Parse untrusted JSON before running any scientific calculation on it.
- Keep coordinate conventions explicit: native +Y down, optical +Y up, and half-open raster rectangles.
- Keep physical domains apart: radiance, irradiance, rates, expected counts, realized charge, RAW codes and processed SDR are different things.

How errors are reported:

- Malformed configurations and non-finite values throw the established domain errors.
- Well-formed but scientifically incomplete assessments and plans return structured blockers.
- Exceptions thrown by trusted provider callbacks propagate. No silent fallback renderer runs.

The reference and the declarations show each exact return contract and the independent model versions.

See [provenance](PROVENANCE.md), [license](../LICENSE), [NOTICE](../NOTICE), [third-party inventory](../THIRD_PARTY.md), [contributing](../CONTRIBUTING.md) and [security reporting](../SECURITY.md). The engine's code and docs do not license the commercial application or its private assets. Report reproducible engine defects through [public issues](https://github.com/Photivra/engine/issues).

The engine's documentation site, `https://engine.photivra.com/`, is built from this repository (see [Documentation site](#documentation-site)). It is deployed after a successful npm publish and never gates a release: if its build fails, the package is out, the previous site stays up and the fix is deployed from `main`.

## Print planning

The published 1.2.0 release added [registered linear statistics](PRINT_REGION_STATISTICS.md) and a separate [static contrast model reference](PRINT_CONTRAST_REFERENCE.md). The [combined #195/#196 review](PRINT_195_196_REVIEW.md) and the [candidate ledger](validation/print-196-candidate-capabilities.json) list the experiments run on public backends and the full release gates still outstanding. None of these diagnostics gives a universal quality score.

Use [native-only Print planning](PRINT_PLANNING.md) when you have an independently specified image size and viewing distance, explicit angular conventions, a confirmed native crop and the lab's constraints. It never recommends upscaling, does not certify perceived quality, and does not turn on an exporter.

The [regional Print detail diagnostic](PRINT_DETAIL_ASSESSMENT.md) measures one declared, coherent sinusoidal fundamental in a selected linear-luminance ROI (region of interest), and records the exact pipeline stage it was measured at. Its [validation protocol](PRINT_DETAIL_VALIDATION.md) and [capability ledger](validation/print-detail-capabilities.json) separate mathematical conformance from the still-blocked qualification of acquired images, renderers and perceived quality.

## The WebAssembly kernels

This section is for contributors to this repository. The engine's WebAssembly kernels ([#897](https://github.com/Photivra/engine/issues/897)) are written in Rust in [`src/kernels/rust/`](../src/kernels/rust/), with no crate dependencies. Their compiled module is committed, base64-encoded, in `src/kernels/kernel-module.ts`, so installing, testing and building the package need no Rust. Only a change to the Rust sources does:

1. Install [rustup](https://rustup.rs) (free; MIT OR Apache-2.0). [`rust-toolchain.toml`](../rust-toolchain.toml) pins the compiler, and rustup installs it with the `wasm32-unknown-unknown` target on first use.
2. Run `npm run build:kernels`. It builds the module with 128-bit SIMD, checks its exports and that it uses no instruction outside its allowlist (`scripts/lib/kernel-module.mjs`), and rewrites `src/kernels/kernel-module.ts`.
3. Commit both. `npm run check:kernels` (run in CI) builds twice and fails unless both builds and the committed module are the same bytes.

Every kernel has a JavaScript reference that gives the same bytes; tests compare the two.

## Licence and copyright scan

This section is for contributors to this repository. The `licence scan` job in [CI](../.github/workflows/ci.yml) scans every file in the repository with [ScanCode Toolkit](https://github.com/aboutcode-org/scancode-toolkit) (Apache-2.0, free). It then runs [`scripts/check-scancode-policy.mjs`](../scripts/check-scancode-policy.mjs) on the JSON report. The check fails when:

- a file has a detected licence, or a low-confidence licence clue, other than Apache-2.0;
- a file has a copyright holder other than Shackelford Creative, LLC or Photivra contributors;
- ScanCode reports a scan error for a file;
- an allowlist entry's file is in the scan but no longer has that finding (remove stale entries). An entry for a file missing from the scan only prints a warning.

Known findings are on two allowlists in the script: one for licences and one for copyright holders. Each entry names one file and one exact finding (a licence expression or a holder), with its reason. There are no directory-wide exclusions, so a new licence or holder in an allowlisted file still fails. Today's entries cover the castleCSF model material and its notice, the DCO text, licence names mentioned in documentation and comments, licence labels used as test data, ScanCode false positives, the lockfile's dependency metadata and the Adobe DNG licence record.

The job installs ScanCode Toolkit 32.5.0 (`scancode-toolkit-mini`) on Python 3.13 from [`.github/scancode-requirements.txt`](../.github/scancode-requirements.txt). That file pins the complete tested package set by version and hash. It uses `--no-deps`, because this ScanCode version needs pluggy 0.13.1 and setuptools below 81, outside its declared ranges. Nothing from it ships in the package.

Run the same check locally (Linux x86_64 with libmagic; the first scan builds ScanCode's licence index and takes a few minutes):

```sh
python3.13 -m venv /tmp/scancode-venv
/tmp/scancode-venv/bin/python -m pip install --no-deps --require-hashes -r .github/scancode-requirements.txt
/tmp/scancode-venv/bin/scancode --license --copyright -n "$(nproc)" --strip-root --timeout 300 \
  --ignore ".git" --ignore "node_modules" --ignore "dist" --ignore "coverage" \
  --json /tmp/scancode.json .
node scripts/check-scancode-policy.mjs /tmp/scancode.json
```

Every tool the workflows run is pinned by commit SHA (actions), by lockfile integrity (`npm ci`) or by hash (`.github/scancode-requirements.txt`). Since 2.28.0 (2026-11-21) this includes the browser installer of the WebGPU and Pages workflows: `playwright-core` is an exactly pinned devDependency (Apache-2.0, CI, local WebGPU runs and site checks only, never imported by `src/`), and each job runs `npx --no-install playwright-core install --with-deps chromium` after `npm ci --ignore-scripts`, so nothing is fetched outside the lockfile except the Chromium build that version names. A version bump changes `package.json`, the lockfile and `docs/WEBGPU.md` together.

The scan and the other required checks run on pull requests and on merge-queue entries; a push to `main` runs only the `main smoke` job (build, hash-lock tests and the packed-consumer acceptance). Each Node.js line's `verify (<line>)` check passes when its `test (<line>, 1/4)` to `test (<line>, 4/4)` and `test (<line>, package)` parts pass (two test parts before 2.23.0, three before [#668](https://github.com/Photivra/engine/issues/668)). The coverage gate runs as ten parallel `coverage shard (k/10)` jobs (eight in 2.22.0, six in 2.21.0, four before), balanced by the per-file times in `test/shard-weights.json`; a file listed there under `alone` gets a shard of its own (2.24.0; the list is empty since 2.28.0, [#665](https://github.com/Photivra/engine/issues/665), because its one file now takes about 20 s under coverage). Each coverage shard has a 30-minute job limit (20 before December 6, 2026: the hosted runners' speed varies about 2×). In 2.25.0 the `alone` shard (shard 1) had 25 minutes (2026-11-16: its one test took 1,025 s under coverage on CI against about 40 s without); 2.26.0 restores 20 minutes for it ([#645](https://github.com/Photivra/engine/issues/645): the display view's reconstruct chain keeps its results by their exact inputs, and that file took 35 s under coverage on a local run, against 415 s before on the same machine). The required `verify (lts/*)` job merges their reports (`vitest --merge-reports --coverage`) and enforces the thresholds in `vitest.config.ts` on the whole suite. Locally, `npm run coverage` runs the whole suite and enforces them directly.

CI tests a tree once per runtime ([#510](https://github.com/Photivra/engine/issues/510)). A job that passes uploads a proof artifact named by the tree, the job and the Node.js release (`.github/ci-proof.mjs`). A merge-queue entry, a push to `main` or the publish workflow's coverage gate skips a job's work when that proof exists for its exact tree and runtime from a run of this repository; a pull request never skips on a proof. Since 2.28.0 a proof counts only from a run that completed with success, whose event is a pull request into `main` (while it is open, the run lists only pull requests into `main`; once merged or closed, every pull request with the run's head commit is into `main`), a merge-queue entry, a push or manual run on `main`, or a manual run on a release tag that names the run's head commit (`gh workflow run webgpu.yml --ref <tag>`), and that ran on the proof's tree: its head commit has that tree, or, for a pull request, its head is a parent of the commit being checked (the merge queue's merge of that pull request). Because each coverage shard looks the proof up on its own runner, and one run's runners can have two Node.js releases, the coverage gates (`verify (lts/*)` and the publish workflow's `coverage gate`) decide from ten parts, one per shard: its blob report, or a marker when that shard found the proof (`.github/coverage-parts.mjs`, [#666](https://github.com/Photivra/engine/issues/666)). Ten blobs are merged with the thresholds enforced; a mix of markers and blobs passes on the proof; a missing or doubled part fails and asks for a re-run of all jobs. A change that touches only Markdown no test reads (`.github/ci-scope.mjs`) skips the test suite and coverage and keeps the static, documentation, packed-consumer, package and licence gates. A pull request runs the whole suite once, under coverage, and a smoke list on the other Node.js lines; pushes to `main` and the publish workflow run every line in full ([#956](https://github.com/Photivra/engine/issues/956), `NODE_SUPPORT.md`).

**A test-only fix after a failed run** ([#955](https://github.com/Photivra/engine/issues/955), `.github/test-only-fix.mjs`). When a pull request's run fails in its tests and the next commit changes only test files, that commit's run repeats only what the fix touches. It qualifies only when the earlier run is the pull request's latest, completed with `failure`, on the same base commit and not docs-only; the new commit modifies files under `test/` only (none added, deleted or renamed, and not `test/shard-weights.json` or the shard sequencer); every failed job failed at its test step (a test part, a coverage shard, the macOS hash locks, or a `verify` check that failed only because of them); every test file that failed in a test part is a target; and the earlier run's passed coverage parts are still kept (one day). The targets are the changed test files and the test files that import (to any depth) or name a changed helper or fixture. The test parts run the targets; each coverage shard that holds a target or failed runs in full under coverage and the others take the earlier run's blob report, so `verify (lts/*)` still merges ten parts and enforces the thresholds on the whole suite; the macOS hash locks run when one changed or they failed; every other gate runs in full. The change scope job's `test-only-fix-record` artifact names the earlier run, both heads, the base, the changed files and the targets. Nothing is retried, and any other case, or any doubt (an API or git error included), runs the full CI. The coverage proof such a run names is a proof of its own tree, so the merge and `publish.yml` accept it like any other. `--shard=k/n` splits files by the measured times in `test/shard-weights.json`; re-record them from the `coverage-timings-k` artifacts of a CI run with `node scripts/record-shard-weights.mjs <reports> --source "<run>"`. Within a shard, files without a recorded time start first and the others longest first. `test/weighted-shard-sequencer.test.ts` fails while a test file has no recorded time, because several new slow files weighed at the median could share one shard and pass its time limit whatever their start order. A pull request that adds a test file enters an estimate for it by hand (its local time under coverage times the CI-to-local ratio of the machine it was timed on: about 2.8 on Apple silicon with `--maxWorkers=4` (the 2.27.0 record), about 1.5 on a 4-CPU Intel Xeon with `--maxWorkers=2` (seven files unchanged since 2.30.0, 1.05 to 1.98, December 13, 2026)); measured times replace the table at the next full re-record from all ten `coverage-timings-k` artifacts of one run, because `scripts/record-shard-weights.mjs` rewrites the whole table.

The `change scope` job checks the Node.js matrix against the support policy (`.github/node-ci-roles.mjs`, [#231](https://github.com/Photivra/engine/issues/231)): the `test` and required `verify` lines, the primary jobs (Node 24), `publish.yml`, the alias table in [NODE_SUPPORT.md](../NODE_SUPPORT.md) and `engines.node` must agree with the roles of `.github/node-lts-policy.mjs`, or the check fails. It takes under a second in a job that already runs. Findings that need the maintainer's decision print as notices. Since 2.20.0 (#231) the primary leg (the coverage shards and the required `verify (lts/*)` check, whose name is kept because it is a required status check of the `main` ruleset and a rename would mean changing the ruleset) is pinned to Node 24, the tooling major, and Node 26 is tested by the `node` leg; a `test` leg that resolves to the primary leg's major (`lts/-1`, Node 24 since Node 26 entered LTS) skips its test work, and its required `verify` check still runs (compared by major since 2.28.0, `ci-08` in [#703](https://github.com/Photivra/engine/issues/703)).

Runner time, measured from the job start and end times of GitHub Actions runs (25 pull-request runs of `ci.yml` that ran the tests, 2026-10-31 to 2026-11-09, runs 41239798152 to 42673865424; one docs-only run left out). Minutes are job wall time summed per leg; "billed" rounds each job up to a whole minute, as GitHub does. Standard runners are free for this public repository, so these are runner minutes, not costs.

| Leg (jobs) | Median min | Range | Billed median | Last 3 runs (2.17.0–2.19.0) median |
| --- | --- | --- | --- | --- |
| `22.13.0` (3 test parts + verify) | 13.4 | 11.1–24.6 | 16 | 21.2 |
| `lts/-1` (3 + verify) | 13.7 | 10.6–23.8 | 17 | 23.2 |
| `node` (3 + verify) | 13.6 | 10.3–23.6 | 15 | 15.9 |
| `lts/*` (4 coverage shards + `verify (lts/*)`) | 43.5 | 37.8–58.0 | 45 | 56.7 |
| `licence scan` | 6.5 | 3.8–6.8 | 7 | 6.5 |
| `change scope` | 0.1 | 0.1–0.3 | 1 | 0.2 |
| Linux total per run | 90.1 | 78.8–136.7 | 101 | 121.2 |
| `hash locks (macos-latest)` | 1.5 | 1.0–2.1 | 2 | 1.7 |

A push to `main` runs only `main smoke` (0.4–2.2 min, 3 runs). Re-measure after a CI change from `gh run list --workflow ci.yml` and the run's jobs (`gh api repos/Photivra/engine/actions/runs/<id>/jobs`), without starting runs for the purpose.

Write the report outside the repository, or the next scan will include it. `-n "$(nproc)"` runs one scan process per CPU, as CI does.

To add an allowlist entry, add one object with `path`, the exact `license` (or `holder`) string from the failure message, and a `reason` that says why the material is allowed. Record any third-party material in [THIRD_PARTY.md](../THIRD_PARTY.md). A new or widened entry needs the maintainer's approval in the pull request before merge. Never add a directory-wide or wildcard entry.

## Benchmark records

This section is for contributors to this repository. The records in [`docs/benchmarks/`](benchmarks/) are informational measurements of the repository's `scripts/benchmark-*.mjs` scripts, with no CI threshold. Since 2.30.0 ([#766](https://github.com/Photivra/engine/issues/766)) a record can be made on a GitHub-hosted runner instead of a local machine, with the manual [`Benchmark record`](../.github/workflows/benchmark-record.yml) workflow. Standard runners are free for this public repository.

```sh
# Compare the dispatched ref (head) with a base ref: each round runs the script once per build, the order alternating.
gh workflow run benchmark-record.yml --ref <branch> -f script=scripts/benchmark-catalogue-capture.mjs \
  -f env="WIDTHS=48,192 REPEATS=3" -f base-ref=v2.29.0 -f rounds=10
# A script that pairs two builds itself: the base checkout is at ../base, built.
gh workflow run benchmark-record.yml --ref <branch> -f script=scripts/benchmark-figure-batch.mjs \
  -f pairing=script -f base-ref=v2.29.0 -f args="pair ../base/dist dist catalogue-768" -f env="JOBS=1"
gh run download <run id> -n benchmark-record-<run id>-1   # the JSON record
```

The workflow builds the dispatched ref and, with `base-ref`, that ref too, then runs [`scripts/record-benchmark-pair.mjs`](../scripts/record-benchmark-pair.mjs). In `alternate` pairing every round runs the script once from each checkout in the same job, base first in even rounds and head first in odd rounds, so a change in the runner's load during the job falls on both builds alike; warm-up rounds (default 1) are kept in the record and left out of its summary. The record holds, per run, the wall seconds, the CPU seconds and peak RSS of the script's own process (not of processes it starts; scripts with workers report their own CPU in their output), the load average, every JSON line the script printed (on standard output or standard error) and the end of its printed output; and a summary: the median wall seconds per build and, with a base, the head ÷ base ratio of each paired round, their median and a 95 % interval of their geometric mean (Student's t on the log ratios). The same script makes local records in the same format: `BENCH_SCRIPT=scripts/benchmark-<name>.mjs BENCH_BASE_DIR=<another built checkout> node scripts/record-benchmark-pair.mjs` (its header lists the variables). A record kept for a release is committed to `docs/benchmarks/` as `<date>-<benchmark>-<base>-<head>.json`.

**Compare records only within one machine kind.** Each record carries `machine`: the CPU model, logical CPU count, memory, platform, architecture, OS release and Node version, and for a hosted runner the runner environment, image (`ImageOS`, `ImageVersion`), runner name and the run's address. `machine.kind` joins the source (`local`, or the runner environment and image), the platform and architecture, the CPU model and the CPU count. Two records are compared only when their `machine.kind` and Node version are equal. A runner label is not a machine kind: one label can run on different CPU models and image versions from run to run, so check `machine.kind`, not the label, and never compare a hosted record with a local one. Within one record, read the paired ratio, not the seconds; across records of one kind, compare ratios only.

**Rounds.** Hosted runners are shared virtual machines and noisier than a quiet local machine, and how many rounds their ratios need has not been measured yet; the first hosted records (the layered-scene sweep of [#822](https://github.com/Photivra/engine/issues/822)) will measure it, and this section will then state it. Until then: record at least the default 10 timed rounds. A ratio is usable when its 95 % interval (`summary.headOverBaseWall.interval95`) excludes 1, to claim a change, or lies within the tolerance a claim of "no change" states. Otherwise record more rounds: the interval narrows about as one over the square root of the number of rounds, so halving it takes about four times as many.

## Documentation site

The site at `https://engine.photivra.com/` (design: [engine-site.md](design/engine-site.md), #669) is generated by `site/` from files that already exist in the repository: the README's opening, `NODE_SUPPORT.md`, the quick start and the guides, `docs/api/`, `CHANGELOG.md`, `LICENSE`, `NOTICE`, `THIRD_PARTY.md` and `llms.txt`. Site-only text is short and lives in `site/site.config.json` and `site/content/`.

To look at the site in a browser, run `npm run site:preview` ([Local preview](#local-preview)). `npm run check` at the repository root does not cover the site; this does:

```sh
npm ci && npm run build                       # the engine, for the rendered examples
npm ci --ignore-scripts --prefix site         # the site's tools (its own package.json and lockfile)
node --test site/test/*.mjs scripts/test-gates.mjs # unit tests of the generator, its checks, the preview command and the gates they rely on
npm run build --prefix site                   # into _site/
npm run check --prefix site                   # every check of the design's section 15, including the browser pass and Lighthouse
node site/checks/serve.mjs _site              # the checks' server, on http://127.0.0.1:4173
```

The browser pass and Lighthouse need Chromium (`npx --no-install playwright-core install chromium` after the root `npm ci`, as `webgpu.yml` and `pages.yml` do, or set `SITE_CHROME`).

- **Layout.** `site/build.mjs` (entry), `site/lib/` (page list, Markdown and its build-time syntax coloring, links, changelog, search page, rendered examples, templates), `site/styles/site.css` (Tailwind CSS, compiled by the pinned CLI), `site/assets/` (the search script, the Inter subsets, the Photivra icon files and the social image, all committed finished; `site/tools/` remakes the subsets and the social image, and the icons are committed unchanged), `site/checks/` and `site/test/`.
- **Rendered examples.** `site/examples/examples.json` names a fenced block by file and index; the build runs it unchanged with the engine in `dist/` and shows the engine's own PNG. A block that throws, an image over 400 kB, more than three on a page or more than twelve in all fails the build.
- **Links.** Write site-only Markdown with repository-relative links, like every other document, so `docs:check` checks them; the generator turns a link to a published file into its site address and any other into its GitHub address, and fails on a missing file.
- **Heading ids** come from `scripts/lib/anchors.mjs`, the module `docs:check` uses; the build fails if marked and that module disagree on a heading.
- **Publishing.** `.github/workflows/pages.yml` builds and checks the site on pull requests that change it, the documents or `src/` (an engine change can break a rendered example), and never deploys them; it is not a required check. It deploys after the `Publish npm` workflow succeeds, and on pushes to `main` that change site content only when the changelog's newest section is `package.json`'s version marked published (`node site/guard.mjs`), so the site never shows a version that is not on npm. The deploy job runs only when the repository variable `PAGES_DEPLOY` is `true`, and a manual run deploys only from `main`; until the variable is set, every run builds and checks the site and skips the deployment.
- **Year range in the footer ([#815](https://github.com/Photivra/engine/issues/815)).** The footer reads "© 2026 Shackelford Creative, LLC." in 2026 and "© 2026–2027 Shackelford Creative, LLC." from 2027 (the © is in the Inter subset since #815): the range runs from the first year, 2026, to the year of the build date in UTC (`site/lib/copyright.mjs`; the structured data's `copyrightYear` stays the first year). The workflow pins the date once per run in `SITE_BUILD_DATE`, so both builds and the checks agree; set it locally to preview another year (`SITE_BUILD_DATE=2027-01-01 npm run build --prefix site`). A scheduled run of `pages.yml` at 00:23 UTC on January 1 rebuilds `main` with no code change or version bump, with the same checks, publication guard and `github-pages` environment as a manual run. It deploys only when `main` builds the same site as the live one (`site/live-match.mjs`). The run finds the live site's commit, the newest `github-pages` deployment whose latest status is success (GitHub API, with the workflow token and `deployments: read`), and checks it against the commit the live home page's footer names; that request to the project's own site (`origin` in `site/site.config.json`) and the API calls are the guard's only network use. It then builds that commit with its own engine and generator and the same `SITE_BUILD_DATE`, so the footer's years come out the same in both builds, and compares the two outputs file by file. Only the two commits' build stamps may differ: their hashes, and their exact commit dates in the sitemap's `lastmod` and the structured data's `dateModified`. When the live site is already `main`'s commit there is nothing to rebuild, and the step says so. Any other difference (a changed page, the footer's years included, an added or removed file, a changed asset such as a font or a stylesheet, which changes its hashed name on every page) fails the run, lists the pages and files in its log and summary, and deploys nothing. So does an error reading the API or the live page (one retry when there is no answer within 30 s, a network error, 429 or 5xx), a footer that names another commit, or no successful deployment. The maintainer then checks the listed changes and runs the Pages workflow by hand on `main` (Actions, Pages, Run workflow); a manual run skips this comparison. The publication guard applies to the scheduled run as well as to a manual one: when the changelog's newest section on `main` is not yet published, the run ends green with nothing deployed, and the range moves on with the next deployment. When the outputs match and the guard passes, nothing is needed by hand that day. GitHub turns scheduled workflows off after 60 days without activity in the repository; re-enable it in the Actions tab if that happens. The package's `NOTICE` and `LICENSE` change only at a release: `npm run release:prepare` writes their range to the release year, and `npm run docs:check` checks it against the changelog ([CONTRIBUTING.md](../CONTRIBUTING.md#preparing-a-release-candidate)).
- **One-time setup (maintainer, production infrastructure, AGENTS.md rule 3):** verify the domain for the organization in GitHub's Pages settings; a `CNAME` record `engine` pointing to `photivra.github.io`, DNS only; Pages source "GitHub Actions", custom domain `engine.photivra.com`, then "Enforce HTTPS" once the certificate is issued; the `github-pages` environment limited to `main` and `v*` tags; then the repository variable `PAGES_DEPLOY` set to `true` (Settings, Secrets and variables, Actions, Variables). The first deployment is the next successful `Publish npm` run, or a manual run of the workflow on `main` once `main`'s changelog marks the version published. After that a release needs nothing more for the site.

### Local preview

One command at the repository's root builds the site from this checkout and opens it in the browser (also `npm run preview --prefix site`; `node site/preview.mjs --help` lists the options). It says each step before it starts. In order, it:

1. checks Node against `site/package.json`'s `engines`;
2. installs the root's pinned tools (`npm ci --ignore-scripts`) when `node_modules` is missing or not the tools of `package-lock.json` (compared with `node_modules/.package-lock.json`), and builds the engine (`npm run build`) when `dist/index.js` is missing, older than the newest file under `src/`, or reports another version than `package.json` (the rendered examples need it);
3. installs the site's pinned tools (`npm ci --ignore-scripts --prefix site`) when `site/node_modules` is missing or not the tools of `site/package-lock.json` (compared with `site/node_modules/.package-lock.json`); a `node_modules` that is a link is never installed through (`npm ci` would empty the folder it points to), and the preview stops instead;
4. builds the site into `site/.cache/preview-next` (`node site/build.mjs --out ...`, a child process, so a change to `site/lib/` is picked up by the next build) and, only when that succeeds, moves it to `_site/` (both ignored by git);
5. serves `_site/` with the checks' server (`site/checks/serve.mjs`) on `127.0.0.1` only, port 8053 or the next free port up to 8062;
6. opens the default browser at the address it prints (`open`, `xdg-open` or `start`), unless `--no-open`;
7. waits: Return builds again (steps 2 to 4, skipping what is up to date) and keeps serving the previous build if that build fails; Ctrl-C stops the server and any running build; the preview exits with status 0 (`node site/preview.mjs`), and through `npm run` npm ends by the interrupt, so the shell shows status 130.

Options (after `--`, for example `npm run site:preview -- --release --no-open`):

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
| `--release` | `Mode: as the deployment after a publish builds it (2.32.0 shown as Published).` |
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
