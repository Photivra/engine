# 2.32.0 release

> **Prepared December 18, 2026; not published.** npm publishing runs only from the maintainer's `v2.32.0` tag
> ([Release gates](#release-gates)).

## At a glance

- **What is proposed:** publish `@photivra/engine@2.32.0`, with `ENGINE_API_VERSION = "2.32.0"`. `POC_SIMULATION_API_VERSION` stays `1.0.0`.
- **The issues:**
  - one setting for WebGPU and WebAssembly, engine-wide and per call, with `diagnostics.kernels` (#948);
  - the first WebAssembly kernels, each the same bytes as its JavaScript loop: the catalogue grid (#897), the diffraction per-tap
    sum (#898) and a radiance scene's sites (#903);
  - faster JavaScript paths with the same bytes: camera rotation (#950), the chain quadrature (#951), the exact catalogue
    resolver (#900), the pre-integrated fill (#899), the direct path's material signals (#947);
  - scene-illuminant white balance from the capture's own channel response (#942), a grid kernel per anti-aliasing spot on exact
    catalogue requests (#907);
  - a sensor profile check that matches the capture (#938 to #941) and framing by catalogue id (#945) as root exports;
  - a faster exact finite scan (#957) and a profile script for the user paths (#896).
- **Why a minor version:**
  - Default outputs change ([Default and output changes](#default-and-output-changes)).
  - 10 new root exports, 2,151 → 2,161 (runtime exports 738 → 743), and a new result field. Nothing is removed from the root, no
    export changes kind.
- **Capture-worker sizes:** the rows grew; their limits sit at the measured rows until the maintainer's size decision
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
| 5 | Integration: version, changelog, this record, sizes, hash locks | — | this pull request |

**#903's second kernel, the disc by runs, is not in 2.32.0** (the maintainer's decision of December 18, 2026). Built and checked
equal to its JavaScript loop on `dof-near-s1`, its convolution measured 2.1× faster in place (0.60 → 0.28 s), but the view's
CPU time did not change in ten alternating pairs (5.02 against 5.03 CPU s on average): the JavaScript around it, which the
kernel does not touch, ran slower by about as much (the in-focus rows 1.94 → 2.33 s). The cause was not found; the kernel is kept
outside the repository for a later release.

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
(#907); `diagnostics.kernels` is new (#948); two work counts of the dof-near figure locks fall (#899). The kernels change no
output: every kernel gives the same RAW codes and images with `backends.wasm` off or on (`test/kernels-catalogue.test.ts`,
`test/kernels-diffraction.test.ts`, `test/kernels-radiance.test.ts`, and the hash locks run with the kit on).

## Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) and `test/typical-processing-bundle.test.ts`, with
rolldown 1.2.14, gzip level 9, on this branch's tree. Every limit below sits at its measured row until the maintainer's decision.

| Row | 2.31.0 | 2.32.0 | Of which |
| --- | --- | --- | --- |
| fast worker | 338,436 B (limit 338,641 B) | **340,047 B** | #948 and the kernel call sites (#897, #898, #903) +1,020 B (the plan's D8); the JavaScript fixes +385 B (#942 3, #957 3, #950 97, #900 17, #899 93, #947 27, #907 145); the version +1 B |
| on demand | 51,970 B (limit 51,980 B) | **52,235 B** | #938 to #940 +63 B (accepted December 14), #957 3, #948 25, #950 74, #900 100 |
| exact catalogue grid | 1,765 B | **1,998 B** | #907 +233 B |
| kernels (new) | — | **3,320 B** | the kit's loader and its module (1,975 bytes as base64) |
| display view added to a capture bundle | 18,434 B (limit 18,550 B) | **18,592 B** | #903's view call site +41 B, the version +1 B |
| typical processing: stub's first-load delta | 1,369 B (limit 1,400 B) | **1,418 B** | the same modules compress less well beside the kit's loader (1,392 B before #897) |

## Benchmarks

Paired runs of `scripts/profile-user-paths.mjs` (one Node.js process per case, alternating, a shared 4-CPU Linux machine, Node 22),
CPU seconds of the render. Each change's commit message records its runs.

| Case | Change | Before | After |
| --- | --- | --- | --- |
| `catalogue-fast` | #897 (wasm off → auto) | 5.29 / 5.14 / 5.06 | 3.28 / 3.22 / 3.21 |
| `quality-capture` | #898 (wasm off → auto) | 8.57 / 8.43 / 8.51 | 7.12 / 7.15 / 7.02 |
| `bokeh-view` | #898 (wasm off → auto) | 9.74 / 9.62 / 9.34 | 5.90 / 6.09 / 6.13 |
| `mixed-light` | #903 (wasm off → auto) | 18.34 / 16.54 | 14.61 / 13.47 |
| `motion-yaw` | #950 | 10.77 / 11.14 / 10.85 | 8.46 / 8.38 / 8.36 |
| `rolling-yaw` | #950 | 2.11 / 2.09 / 2.11 | 1.82 / 1.90 / 1.83 |
| `dr-recover-push` | #951 | 8.23 / 8.30 / 8.39 / 8.24 | 8.10 / 7.83 / 7.80 / 7.93 |
| `catalogue-768-exact` | #900 | 42.63 / 40.82 / 43.59 | 35.17 / 37.17 / 36.96 |
| `quality-capture` | #899 | median 9.23 (5 runs) | median 8.37 (5 runs) |

Times are host-dependent; the benchmarks are informational and not run by CI.

## Hash locks on arm64

#942 moves the hash locks whose arm64 hashes differ from x64's (#508). They were re-recorded on Linux arm64 (Node.js 26.15.1,
the `arm64` build, under QEMU user-mode emulation on the x64 build machine), after checking that the same setup reproduces
`main`'s recorded arm64 hashes at `e1eb63c`. The pull request's `hash locks (macos-latest)` job checks them on macOS arm64.

## Local runs on the integration branch

Filled in by the final runs before the pull request.

## Release gates

1. **GitHub CI** on the exact commit that is tagged (CI and WebGPU). Tag it only when its CI is green.
2. **The maintainer's explicit approval** to tag `v2.32.0` (AGENTS.md rule 3).

## Before the tag

- [ ] The maintainer's size decision ([Sizes](#sizes)).
- [ ] The pull request's CI run and the WebGPU conformance run on the release commit.
- [ ] The maintainer's approval to tag `v2.32.0`, and publication.
- [ ] After publication: npm version, dist-tag, integrity and provenance verified; GitHub release notes; publication dates in
  `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/DEVELOPERS.md` and this record.
