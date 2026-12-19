# 2.32.0 release

> **Published December 18, 2026 (22:42 UTC).** The `v2.32.0` tag is on `d4279f0` (`main` after #959); npm publishing ran
> from the tag ([Publication](#publication)).

## At a glance

- **What is proposed:** publish `@photivra/engine@2.32.0`, with `ENGINE_API_VERSION = "2.32.0"`. `POC_SIMULATION_API_VERSION` stays `1.0.0`.
- **The issues:**
  - one setting for WebGPU and WebAssembly, engine-wide and per call, with `diagnostics.kernels` (#948);
  - the first WebAssembly kernels, each the same bytes as its JavaScript loop: the catalogue grid (#897), the diffraction per-tap
    sum (#898), a radiance scene's sites and the defocus disc by runs (#903), and the GPU view's host finishing (#902), in one
    fixed memory (#958);
  - faster JavaScript paths with the same bytes: camera rotation (#950), the chain quadrature (#951), the exact catalogue
    resolver (#900), the pre-integrated fill (#899), the direct path's material signals (#947), the PNG compressor (#901);
  - scene-illuminant white balance from the capture's own channel response (#942), a grid kernel per anti-aliasing spot on exact
    catalogue requests (#907);
  - a sensor profile check that matches the capture (#938 to #941) and framing by catalogue id (#945) as root exports;
  - a faster exact finite scan (#957), a profile script for the user paths (#896) and a worker-split measurement (#954);
  - two trials measured and not kept: a catalogue preview gather kernel (#952) and row-at-a-time scene lookups (#953)
    ([Measured and not kept](#measured-and-not-kept)).
- **Why a minor version:**
  - Default outputs change ([Default and output changes](#default-and-output-changes)).
  - 10 new root exports, 2,151 → 2,161 (runtime exports 738 → 743), and a new result field. Nothing is removed from the root, no
    export changes kind.
- **Capture-worker sizes:** the rows grew; the maintainer accepted the measured rows as the limits on December 18, 2026
  ([Sizes](#sizes)).

## Scope

The release branch is cut from `main` at `e1eb63c` (2.31.0 and its publication record). The groups are the plan's
(`docs/plans/2.32.0.md`, #949). First-parent commits, `git log --first-parent e1eb63c..` on the release branch:

| Wave | Change | Issues | Commit |
| --- | --- | --- | --- |
| 0 | The sensor profile check (with its size record and the site test's changelog line) | #938 to #941 | `72bf9aa`, `3c496e6`, `45ae9c9`, `7b2280c` |
| 1 | Scene-illuminant white balance from the capture's channel response | #942 | `2911083` |
| 1 | The exact finite scan's `Set` | #957 | `875c9f7`, `93d04d2` |
| 1 | Framing by catalogue id | #945 | `53c3940` |
| 1 | The profile script | #896 | `56cb0fa` |
| 2 | One backends setting (K) | #948 | `b7098fe` |
| 3 | Camera rotation and the chain quadrature (R) | #950, #951 | `84b03d2`, `ccf5104` |
| 3 | The exact resolver, the fill, the direct path, the spots' grid kernels (J) | #900, #899, #947, #907 | `8a55e85`, `7322551`, `177ddab`, `171a6e4` |
| 4 | The kernel kit and its catalogue kernel (W1) | #897 | `712873c` |
| 4 | The diffraction per-tap sum kernel (W2) | #898 | `54c78b7` |
| 4 | The radiance site kernel (W3) | #903 | `195ad6d` |
| 5 | Integration: version, changelog, this record, sizes | — | `899872b` |
| 6 | The kit's fixed memory and the disc by runs | #958, #903 | `d704a38` |
| 6 | The arm64 hash locks of #942 | #942 | `97bf2a8` |
| 6 | The GPU view's host finishing in the kit | #902 | `b586f9f` |
| 6 | The PNG compressor | #901 | `31e7032` |
| 6 | The worker-split measurement | #954 | `1c9fc4a` |
| 6 | The record of the later work, sizes | — | this pull request |
| 7 | Published declarations without the DOM lib (found by this pull request's package jobs) | #960 | this pull request |
| 7 | The whole suite once per pull request; every line in full on main and before publishing | #956 | this pull request |
| 7 | A test-only fix after a failed run reruns only what it fixed | #955 | this pull request |

Wave 6 is the maintainer's decision of December 18, 2026 to bring the rest of the WebAssembly and SIMD speed-up work into 2.32.0
(#952, #901, #902, #953, #954 and #903's disc by runs).

**#903's disc by runs, and #958.** Built first without a fixed memory, the disc's kernel made its convolution 2.1× faster in place
(0.60 → 0.28 s) while the `dof-near-s1` view's CPU time did not change (5.02 against 5.03 CPU s over ten pairs): the JavaScript
around it ran slower by about as much. The cause was the kit's `memory.grow`, which detaches the memory's old buffer; in V8 the
first detached `ArrayBuffer` of a realm slows every later typed-array access, about 20 % on a whole render. #958 has a
reproduction without the engine. With one fixed 32 MiB memory the disc's kernel gives `dof-near-s1` about 1.1×, and the other
kernels gain too ([Benchmarks](#benchmarks)).

Wave 7 is the maintainer's decision of December 18, 2026 to build the two CI changes of the 2.32.0 milestone before the merge
(#955, #956). #956 began with the CI history its issue asks for: of 500 `ci.yml` runs (2.14.0 to 2.31.0), every failure on one
Node.js line alone was a time-out on a slow runner, except Node 22's last-bit `x ** y` difference in 2.25.0 (an engine
difference, since pinned to 12 significant digits by `test/lens-catalogue-optics-pins.test.ts`) and a colour-patch digest in
2.14.0 that passes on Node 22.13.0 today. The maintainer chose to go ahead, with every line still run in full on `main` and before
publishing (`NODE_SUPPORT.md`; the smoke list keeps both tests). #955 is described in `docs/DEVELOPERS.md`; it takes effect from a
pull request's own workflow, so the first test-only fix after a failed run on a pull request that carries it is its dry run.

## Measured and not kept

- **#952, a gather kernel for the catalogue preview.** Same bytes, no gain: `catalogue-768` 1.94 → 2.09 CPU s. Of about 470,000
  sites only 7,398 take the gather path; 462,598 take the uniform path. On `catalogue-768-exact` (28–31 CPU s both ways) the zone
  kernels change at every site. Not in the repository.
- **#953, row-at-a-time scene lookups (step 1, trial).** The lookups of the CPU paths are already gathered a row or band at a time
  into typed arrays (#899's lattice rows, the bands of the pre-integrated fill). What remains is the scene's own arithmetic: the
  chart lookup is 7.7 % of `frame-768`'s self time and 7.9 % of `default-fast`'s, and 81 to 90 % of that is its `atan2`, `sin` and
  level arithmetic per point, which a batch keeps for the same bytes. Batching can save at most about 1.5 % of those paths before
  its buffers; step 2 is not pursued.

## New exports

10 root exports (5 runtime, 5 types), counted from `docs/api/exports.json` against the `v2.31.0` tag's.

| Runtime exports | Types | Issue |
| --- | --- | --- |
| `parseSensorProfile` | — | #938 |
| `calculateChartFramingById`, `calculateSubjectDistanceForFramingById` | — | #945 |
| `setBackends`, `getBackends` | `Backends`, `BackendMode`, `BackendsOption`, `KernelsDiagnostics`, `KernelFallbackReason` | #948 |

**New fields:** `diagnostics.kernels` on captures and display view renders (#948); the `backends` option of `simulateCapture`
and `prepareDisplayView` (#948).

## Default and output changes

The full list is the changelog's "Output and behavior changes (migration)" under 2.32.0: default captures, views and ideal
references move by a few code values (#942); exact catalogue requests with the anti-aliasing filter take a grid kernel per spot
(#907); `diagnostics.kernels` is new (#948), and a GPU view or a view whose disc ran in the kit reports the kernel (#902, #903);
two work counts of the dof-near figure locks fall (#899). The kernels change no output: every kernel gives the same RAW codes and
images with `backends.wasm` off or on (`test/kernels-catalogue.test.ts`, `test/kernels-diffraction.test.ts`,
`test/kernels-radiance.test.ts`, `test/kernels-defocus.test.ts`, `test/kernels-finish.test.ts`, the GPU views of
`test/display-view-speed-gpu.test.ts`, and the hash locks run with the kit on). #901 keeps the PNG bytes (its hash locks, and a new
one over collision-heavy inputs).

## Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) and `test/typical-processing-bundle.test.ts`, with
rolldown 1.2.14, gzip level 9, on this branch's tree. Every limit below is its measured row, accepted by the maintainer on December 18, 2026.

| Row | 2.31.0 | 2.32.0 | Of which |
| --- | --- | --- | --- |
| fast worker | 338,436 B (limit 338,641 B) | **340,355 B** | #948 and the kernel call sites (#897, #898, #903) +1,020 B (the plan's D8); the JavaScript fixes +385 B (#942 3, #957 3, #950 97, #900 17, #899 93, #947 27, #907 145); the version +1 B; wave 6: the disc's kernel +120 B, #902 +188 B |
| on demand | 51,970 B (limit 51,980 B) | **52,344 B** | #938 to #940 +63 B (accepted December 14), #957 3, #948 25, #950 74, #900 100; wave 6: #903 1, #902 108 |
| exact catalogue grid | 1,765 B | **1,998 B** | #907 +233 B |
| kernels (new) | — | **9,022 B** | the kit's loader and its module (10,113 bytes as base64); 3,320 B before wave 6, 4,241 B with the disc's kernel |
| display view added to a capture bundle | 18,434 B (limit 18,550 B) | **18,650 B** | #903's view call sites +41 B and +48 B, the version +1 B, #902 +10 B |
| typical processing: stub's first-load delta | 1,369 B (limit 1,400 B) | **1,418 B** | the same modules compress less well beside the kit's loader (1,392 B before #897) |

## Benchmarks

Paired runs of `scripts/profile-user-paths.mjs` (one Node.js process per case, alternating, a shared 4-CPU Linux machine, Node 22),
CPU seconds of the render. Each change's commit message records its runs.

| Case | Change | Before | After |
| --- | --- | --- | --- |
| `catalogue-fast` | #897 (wasm off → auto), fixed memory | 5.06 / 5.18 | 3.30 / 3.30 |
| `quality-capture` | #898 (wasm off → auto), fixed memory | 8.06 / 8.00 | 6.10 / 6.30 |
| `bokeh-view` | #898 (wasm off → auto), fixed memory | 9.59 / 9.09 | 5.78 / 5.84 |
| `mixed-light` | #903 (wasm off → auto), fixed memory | 16.13 / 15.61 | 12.48 / 12.52 |
| `dof-near-s1` | #903's disc by runs (wasm off → auto), fixed memory | 4.79 / 4.94 / 4.78 / 4.62 | 4.40 / 4.33 / 4.43 / 4.08 |
| GPU view host finishing, 2028 × 1352, mid-tones | #902 (JavaScript → kit) | 4.92 / 4.89 | 3.90 / 3.90 |
| GPU view host finishing, a fifth of the pixels at the clip edges | #902 (JavaScript → kit) | 10.44 / 10.26 | 7.76 / 7.73 |
| PNG deflate, 3072 × 2048 dead leaves | #901 | 1.56 / 1.56 / 1.56 | 1.47 / 1.45 / 1.43 |
| `png-export` | #901 | 1.54 / 1.53 / 1.56 | 1.49 / 1.62 / 1.50 (within noise) |
| `motion-yaw` | #950 | 10.77 / 11.14 / 10.85 | 8.46 / 8.38 / 8.36 |
| `rolling-yaw` | #950 | 2.11 / 2.09 / 2.11 | 1.82 / 1.90 / 1.83 |
| `dr-recover-push` | #951 | 8.23 / 8.30 / 8.39 / 8.24 | 8.10 / 7.83 / 7.80 / 7.93 |
| `catalogue-768-exact` | #900 | 42.63 / 40.82 / 43.59 | 35.17 / 37.17 / 36.96 |
| `quality-capture` | #899 | median 9.23 (5 runs) | median 8.37 (5 runs) |

Times are host-dependent; the benchmarks are informational and not run by CI. The earlier kernel figures, before the fixed memory,
are in the commit messages of #897, #898 and #903. #902's figures are the finishing alone, on the CPU.

### On the maintainer's Mac

Apple M5 Pro (6 performance and 12 efficiency cores), macOS 27.3, Node.js 26.13.1, on AC power, this branch at `edbf7b7` against
`main` at `e1eb63c`.

- **WebGPU stage times** (`npm run bench:webgpu:hardware`, Apple Metal adapter, not a fallback; base and release alternating, three
  runs each; GPU ms with upload and readback, medians). The release changes no WebGPU stage, and the two builds measure the same
  within run-to-run noise (single runs vary up to about 30 %):

  | Stage | 6 MP main / release | 12 MP main / release | 24 MP main / release |
  | --- | --- | --- | --- |
  | temporal sum, 8 frames | 33.3 / 33.3 | 70.3 / 72.0 | 88.3 / 84.7 |
  | convolution, radius 7 | 48.7 / 49.1 | 99.7 / 102.9 | 196.6 / 195.3 |
  | sensor | 107.7 / 103.6 | 203.0 / 191.4 | 370.4 / 366.0 |

- **#902's host finishing** (2028 × 1352 pixels, JavaScript and kit alternating, CPU s; every run gave the same bytes):

  | Pixels | JavaScript | Kit |
  | --- | --- | --- |
  | mid-tones, 8-bit | 2.57 / 2.64 / 2.63 / 2.63 / 2.64 | 2.03 / 2.00 / 2.05 / 2.04 / 2.03 |
  | a fifth at the clip edges, 8-bit | 6.18 / 6.21 / 6.16 / 6.19 / 6.20 | 5.12 / 5.10 / 5.11 / 5.13 / 5.10 |
  | mid-tones, 16-bit | 2.57 / 2.59 / 2.61 | 2.01 / 2.02 / 2.01 |

  The kit takes 23 % less CPU time for mid-tones and 17 % less with a fifth of the pixels at the clip edges (medians).

- **Worker split (#954):** `docs/benchmarks/worker-split-2.32.0.md`, "Apple silicon".

## Hash locks on arm64

#942 moves the hash locks whose arm64 hashes differ from x64's (#508). They were re-recorded on Linux arm64 (Node.js 26.15.1,
the `arm64` build, under QEMU user-mode emulation on the x64 build machine), after checking that the same setup reproduces
`main`'s recorded arm64 hashes at `e1eb63c`: 28 internals locks (`97bf2a8`); the samples locks are the same on both. The
display-view, pixel-memo and figure-batch lock files and `test/kernels-defocus.test.ts` pass there with wave 6's kernels (40 of 40).
The pull request's `hash locks (macos-latest)` job checks them on macOS arm64.

## Local runs on the integration branch

On `edbf7b7` (the commit after it changes only comments and documentation), a 4-CPU Linux machine, Node.js 22:

- `npm run check:static` (lint, typecheck, licence, licence-header, identity and browser-surface gates): passed.
- `npm run build`, `npm run pack:check` (1,402 files), `npm run check:kernels` (10,113 bytes, two builds equal) and
  `npm run docs:check` (429 Markdown files): passed.
- The bundle-size tests (`test/capture-bundle.test.ts`, `test/typical-processing-bundle.test.ts`): 15 passed.
- `npx vitest run --coverage --maxWorkers=2`: 571 files passed, 1 skipped; 5,885 tests passed, 5 skipped; statements 96.41 %,
  branches 93.19 %, functions 98.57 %, lines 97.98 %, within the thresholds.
- The arm64 hash locks under emulation: 40 of 40 ([Hash locks on arm64](#hash-locks-on-arm64)).

## Release gates

1. **GitHub CI** on the exact commit that is tagged (CI and WebGPU). Tag it only when its CI is green. From this release
   (#956), the push of the merge to `main` runs every Node.js line's four full test parts, and `publish.yml`'s `lines` job
   requires them on the tagged tree (or runs them).
2. **The maintainer's explicit approval** to tag `v2.32.0` (AGENTS.md rule 3).

## Before the tag

- [x] The maintainer's size decision ([Sizes](#sizes)): the measured rows, accepted December 18, 2026.
- [x] The pull request's CI run and the WebGPU conformance run on the release commit, with their run numbers: #959's CI
  ([run 50365475321](https://github.com/Photivra/engine/actions/runs/50365475321)) and WebGPU conformance
  ([run 50365475666](https://github.com/Photivra/engine/actions/runs/50365475666)) on `a37d117`, whose tree is `d4279f0`'s,
  and `main`'s runs on `d4279f0` ([Publication](#publication)).
- [x] The maintainer's approval to tag `v2.32.0` (AGENTS.md rule 3), and publication.
- [x] After publication:
  - [x] npm version, dist-tag, integrity and provenance verified;
  - [x] GitHub release notes published;
  - [x] publication dates updated in `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/DEVELOPERS.md` and this record.

## Publication

| Fact | Value |
| --- | --- |
| Tag | `v2.32.0` (annotated, `73f64e0`) → `d4279f0` (#959 on `main`), created 22:33:54 UTC. #959's head `a37d117` has the same tree as `d4279f0`; its checks passed, from its CI ([run 50365475321](https://github.com/Photivra/engine/actions/runs/50365475321)), WebGPU ([50365475666](https://github.com/Photivra/engine/actions/runs/50365475666)), native performance ([50365475581](https://github.com/Photivra/engine/actions/runs/50365475581)) and Pages ([50365475421](https://github.com/Photivra/engine/actions/runs/50365475421)) runs, each on attempt 1. `main` on `d4279f0`: CI [50399193675](https://github.com/Photivra/engine/actions/runs/50399193675) (every Node.js line's four full test parts, #956), WebGPU [50399193630](https://github.com/Photivra/engine/actions/runs/50399193630), Pages [50399193653](https://github.com/Photivra/engine/actions/runs/50399193653) and native performance [50399193636](https://github.com/Photivra/engine/actions/runs/50399193636), each passed on attempt 1 |
| Publish workflow | [Publish npm run 50402622504](https://github.com/Photivra/engine/actions/runs/50402622504), attempt 1 (started 22:33:59 UTC): the `WebGPU conformance proofs` job, `verify`, the twelve `lines` parts (each accepted `main`'s proof for the tagged tree), the ten coverage shards and the coverage gate passed; the publish step ran 22:38:43 to 22:38:51 UTC |
| npm | `@photivra/engine@2.32.0`, dist-tag `latest`, registry time 22:42:59 UTC, December 18, 2026 |
| Integrity | `sha512-I9gw8pzi8C8tt4ZV8vC6RwBIhe98F2YLeS6QjxbMkduPKqhIwxw5tm8NfznGvmPqxtq2PzAfimpF8F2eEtYfsA==` (shasum `8a093ef92bc68933ff67faafec4f72b45d092dd2`, 1,402 files) |
| Provenance | SLSA provenance v1 attestation for `.github/workflows/publish.yml` at `refs/tags/v2.32.0`, commit `d4279f0`, recorded in the Sigstore transparency log (log index 4473800559) |
| GitHub release | [`v2.32.0`](https://github.com/Photivra/engine/releases/tag/v2.32.0), "@photivra/engine 2.32.0", the changelog's summary of 2.32.0, published 22:49:24 UTC |
| Documentation site | The Pages run on the push of `d4279f0` ([50399193653](https://github.com/Photivra/engine/actions/runs/50399193653)) built and checked the site and deployed nothing: the changelog still read as prepared. The Pages run after the publish ([50403358596](https://github.com/Photivra/engine/actions/runs/50403358596)) failed in the browser check before it could deploy: Chromium's target list was read before its first page existed (#966, fixed in the pull request that records this publication, whose merge deploys the site) |
