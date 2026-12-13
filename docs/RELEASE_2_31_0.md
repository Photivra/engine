# 2.31.0 release

> **Prepared December 13, 2026; not yet published.** npm publishing runs only from the `v2.31.0` tag
> ([Before the tag](#before-the-tag)).

## At a glance

- **What is proposed:** publish `@photivra/engine@2.31.0`, with `ENGINE_API_VERSION = "2.31.0"`. `POC_SIMULATION_API_VERSION` stays `1.0.0`.
- **The issues:**
  - refusals that name the caller's option in place of late failures: camera presets and Auto ISO, fixed settings, light and
    scene levels, spectral steps, camera rotation, projection lenses, `lens.psf` and `lens.vignetting` (#828, #879, #880, #885,
    #886, #891, #895, #906, #908, #909);
  - one spectral node per subinterval at steps of 400/N nm (#892);
  - catalogue lenses: the field grid on exact requests with kink lines and an edge check, the fast method with the
    anti-aliasing filter, 10 cells for fisheye lenses by projection, the fast figure stated as a measurement (#825, #826, #839,
    #855, #874, #905);
  - a capture's whole `lens.catalogue` in the pixel query and the framing functions, stricter lens records and a catalogue lens
    by id (#838, #842, #854, #867, #868, #882, #883, #884);
  - layered scenes: captures back to 2.29.0's CPU time and large blurs read in bands (#848, #888), the preset's fixes (#830 to
    #834, #876, #878, #881), a region estimate by content (#843), clearer refusals (#841, #889);
  - portable powers (#829, #861 to #863), GPU allocation errors (#836, #887), bundles (#658, #844), tests (#837, #866, #877, #912);
  - the documentation site's tables, text weight, search page, local preview and equations, and documents that state facts
    (#835, #846, #847, #849 to #853, #859, #860, #864, #865, #869, #875).
- **Why a minor version:**
  - Some outputs, refusals and result types change ([Default and output changes](#default-and-output-changes)).
  - 2 new root exports, 2,149 → 2,151 (runtime exports 737 → 738), and new result fields. Nothing is removed from the root, no
    export changes kind.
- **Capture-worker sizes:** fast worker 338,641 B, on demand 51,967 B; the fast-worker and layered limits are lowered to their
  measured rows, no limit is raised ([Sizes](#sizes)). The on-demand row is within #658's budget of 51,980 B.

## Scope

The `release-2.31.0` branch is cut from `main` at `3ac5990` (2.30.0 and its publication record). Each group built on its own
branch (`e231-<group>`) and was merged without rebasing: 39 first-parent commits, `git log --first-parent
3ac5990..release-2.31.0` at `dde8bce`. The groups and their waves are the plan's (`docs/plans/2.31.0.md` on the `plan-2.31.0`
branch); a group not in the plan's group table has no wave in this table.

| Wave | Change | Issues | Merge |
| --- | --- | --- | --- |
| 0 | Layered capture: the sum's tiles at the surface tiles' side, checks and guard | #848 | `2e5959a`, `f7d5ba2` |
| 0 | Documents state facts | #846 | `545a085` |
| 1 | Room in the size rows | #844, #658 | `9c5ec27` |
| 1 | Lens record read once; a catalogue lens by id | #842, #854, #867 | `0be4685` |
| 1 | Portable fusion powers, the power check, the sigma bound | #829, #861, #862 | `f39000d` |
| 1 | Lateral color within the alignment's bound | #837 | `ec787db` |
| 1 | Equations as formula blocks; the catalogue's 33 lenses | #835, #869 | `e5688a4` |
| — | Site: body text, one table pattern, swatches, the color patches figure, print | #853, #850, #852, #851 | `88d5199` |
| — | Site: one command to build and view it | #849, #859, #860, #864, #865 | `0f1c49b` |
| 1 | An own `__proto__` key in lens records and values refused | #868 | `9a6f199` |
| 1 | Shared range parser, refusal-text pins | #844, #846 | `561c34f` |
| — | Integer powers as products, the scoped power scan | #861, #863 | `174098c` |
| — | The 2.30.0 review test expects #868's refusal | #877 | `d26b887` |
| 1 | Own record fields, named catalogue id | #882, #883 | `1e9d8d8` |
| 2 | Illumination bounds | #828, #880 | `4239b61` |
| — | Site: the search page's start-up and notice | #847, #875 | `eb8b7a8` |
| 2 | The catalogue lens option of the pixel query | #838, #883 | `2e41591` |
| 2 | The layered preset's fixes and their tests | #866, #834, #830, #831, #832, #876, #878, #881, #764 | `3f02414`, `a220fd9`, `5feb0d9` |
| 1 | Fast-row savings | #844, #846 | `7eac4a9` |
| 2 | The layered digest, the region estimate, the fisheye refusal's cause | #833, #841, #843, #889 | `45cadf8`, `d69be1d` |
| — | The layered edge sum read in bands | #888 | `96fc3ff`, `b0c9964` |
| 2 | GPU allocation scopes and cache recovery | #836, #887 | `0731ec1` |
| 1 | The field-grid cells' registry entry | #844 | `156a0cc` |
| 2 | The framing functions read `catalogue` with the capture's parser | #884 | `86a4f77` |
| 2 | Catalogue lenses: exact grid, fisheye cells, the anti-aliasing filter's spots, the veil's mean | #855, #839, #825, #826 | `c8aef25` |
| 3 | Facade wiring: refusals by the caller's option, catalogue lines | #891, #892, #838, #840, #879, #880, #885, #886, #895, #906, #908, #909, #883, #855, #825, #826 | `1881592` |
| 3 | Presets' ISO range and exposure reference, rotation, projection-lens fields, `lens.vignetting`, `lens.psf` and `lens.defocus` at the request, Auto ISO from the ISO profile | #906, #908, #885 | `3943a5f`, `4496c1b`, `83c8463`, `eb57283`, `1772336` |
| 4 | Integration: CHANGELOG, migration notes, guide texts | — | `1f46d4d`, `399dbce` |
| 4 | Size pass: every row within its limit; the `resolveGenericLensById` root export | #854 | `dde8bce` |
| 4 | Final integration: #908's refusal order, the limits, the long tests split, shard weights, comments, this record | #908, #844 | this branch |

The entry is in [CHANGELOG.md](../CHANGELOG.md) under 2.31.0, by area, with the migration list first. The changes are
documented in [LENS_CATALOGUE.md](LENS_CATALOGUE.md), [LAYERED_SCENES.md](LAYERED_SCENES.md), [DISPLAY_VIEW.md](DISPLAY_VIEW.md),
[NUMERICAL_CORRECTNESS.md](NUMERICAL_CORRECTNESS.md), [WEBGPU.md](WEBGPU.md), [DEVELOPERS.md](DEVELOPERS.md), the guides and the
generated [API reference](API_REFERENCE.md).

## New exports

2 root exports (1 runtime, 1 type), counted from `docs/api/exports.json` against the `v2.30.0` tag's; nothing is removed and no
existing export changes kind.

| Runtime exports | Types | Issue |
| --- | --- | --- |
| `resolveGenericLensById` | `ResolveGenericLensByIdInput` | #854 |

**New fields:** `fast.lens.catalogue`'s value reports `kinkLines`, `edgeDifference` and `tolerance` on an exact request's grid
(#855); `LayeredChartPointLights.uncappedLuminousIntensityCandela` (#830); `calculateLayeredChartPresetFocusLimit`'s
`depthRange: ... | null` and optional `refusal` (#834); a capture's whole `lens.catalogue` as `catalogue` in
`calculateLayeredChartSurfaceAtPixelWithCatalogueLens` and the framing functions (#838, #884).

## Default and output changes

The full list is the changelog's "Output and behavior changes (migration)" under 2.31.0: the spectral nodes at steps of 400/N nm
(#892) and the steps that ran for the first time (#891); the query bound's node count (#895); the new refusals by option of
#828, #879, #880, #885, #886, #906, #908 and #909; catalogue lenses on exact requests (#855, #874), the fisheye's 10 cells on fast
requests (#839) and the fast method with the anti-aliasing filter (#825, #826); lens records and `lens.catalogue` (#838, #842,
#867, #868, #882, #883, #884); `focusMask()`'s options (#840); the layered digest, preset, labels, refusals and estimate (#830 to
#834, #841, #843, #876, #878, #881, #888, #889); exposure fusion (#829, #862); integer powers (#861); the ND filter and lens
texts (#846); `calculateCameraChannelResponse`'s nodes (#891); Auto ISO from the ISO profile (#906). Locks re-recorded, each
named there: the `assumptions` digests of PV 24 1.8 fast and PV 100 2.8 Macro Pro close in
`test/lens-catalogue-optics-pins.test.ts` (#855), and the `lens.catalogue.character` assumption digest of one program-line lock
and the internals digests of the catalogue-768 and catalogue-corrected figure locks (#861).

## Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) and the bundles of `test/framing-bundle.test.ts`,
`test/typical-processing-bundle.test.ts` and `test/calculation-bundles.test.ts`, with rolldown 1.2.14, Node 24.22.3, gzip level
9, on the final integration tree. No limit is raised; the fast-worker and layered limits are lowered to the measured rows (#844).
Three rows are new, each limited at its measured size.

| Row | 2.30.0 | 2.31.0 | Limit |
| --- | --- | --- | --- |
| fast worker | 338,893 B | **338,641 B** | 338,641 B (was 338,893 B) |
| exact catalogue grid (#855, new) | — | **1,765 B** | 1,765 B |
| on demand | 51,980 B | **51,967 B** | 51,980 B (#658's budget) |
| export kit | 10,395 B | **10,354 B** | 10,400 B |
| lens passes | 9,778 B | **9,784 B** | 10,200 B |
| false-color body; entry delta | 5,094 B; 374 B | **5,094 B; 376 B** | 5,100 B; 400 B |
| false-color noise | 3,572 B | **3,572 B** | 3,600 B |
| layered chunk | 22,788 B | **22,518 B** | 22,518 B (was 22,800 B) |
| layered preset | 2,737 B | **2,621 B** | 2,737 B |
| the layered preset's exports (#844, new) | 2,253 B | **2,835 B** | 2,835 B |
| layered GPU chunk | 8,301 B | **8,218 B** | 8,400 B |
| typical processing: body; entry delta | 17,891 B; 1,360 B | **17,894 B; 1,353 B** | 17,900 B; 1,400 B |
| `calculateProgramLine` | 14,500 B | **14,548 B** | 14,600 B |
| `calculateIdealLensDetailLimit`; `calculateDetailLimit` | 4,956 B; 10,292 B | **4,956 B; 9,947 B** | 5,000 B; 10,300 B |
| framing: thin lens; full | 5,930 B; 13,413 B | **4,232 B; 12,410 B** | 6,500 B; 13,500 B |
| `resolveGenericLensById` (#854, new) | — | **5,713 B** | 5,713 B |
| display view added to a capture bundle: minified; gzip | 45,333 B; 17,222 B | **45,309 B; 18,402 B** | 46,500 B; 18,550 B |

The display view's row is the difference of two bundles' eager gzip: it rose because the capture bundle alone shrank more
(264,297 B → 263,049 B) than the same bundle with the view (281,519 B → 281,451 B). The row has 148 B left under its limit.

## Benchmarks

- **Layered capture regions (#848):** `docs/benchmarks/2026-12-10-layered-capture-region-2.29.0-2.30.0-2.31.0.json` pairs the
  issue's request (the `large` preset focused at 0.633 m, 50 mm at f/2) on 2.29.0 and 2.30.0, each against the release tree with
  the fix, alternating, six rounds after one warm-up. Median render CPU s: a 96 × 72 region 49.3 on 2.29.0, 99.8 on 2.30.0, 49.2
  and 47.5 with the fix; a 384 × 288 region 592.1, 1,384.1, 594.3 and 608.7. One shared Linux machine (4-CPU Intel Xeon at
  2.10 GHz, Node 24.22.3) with other work running; each run carries its load average. Each region's output SHA-256 is the same
  on the three builds; the 96 × 72 one differs from the one in #848, whose request text is not given in full.
- **Layered region estimate (#843):** `docs/benchmarks/2026-12-12-layered-region-estimate.json` renders 30 regions of #807's
  frame (31 renders: 25 at f/8 with the whole view, three at f/2, two at f/2.8) against their 2.31.0 estimates. Measured over the
  estimate: 0.20 to 1.64, after dividing by 2.55, the measured factor between that machine and the Apple M5 Pro the estimate is
  fitted to. The same shared Linux machine (4-CPU Intel Xeon at 2.10 GHz, Node 24.22.3), load 6 to 13.
- **Large blurs in bands (#888), the fast method with the anti-aliasing filter (#825) and exact catalogue requests (#855):**
  recorded with their changelog entries and in [LAYERED_SCENES.md](LAYERED_SCENES.md) and [LENS_CATALOGUE.md](LENS_CATALOGUE.md).

Times are host-dependent; the benchmarks are informational and not run by CI.

<!-- pending: the quiet-machine timings: #848's paired regions again on an idle machine, and the capture timing ratio of #861's portable powers. -->

## The anti-aliasing filter: go/no-go per path (#825, #826)

From [LENS_CATALOGUE.md](LENS_CATALOGUE.md), "The anti-aliasing filter":

| Issue | Request | Whole frame | Region and joined parts | Exported file |
| --- | --- | --- | --- | --- |
| #825, `sensor.antiAliasing` | fast | go: the field grid with the spots when the run-time check passes, else the exact method | go: the frame's grid, as the whole frame | — (an export is an exact request) |
| #825, `sensor.antiAliasing` | exact (`fast: false` with `lens.catalogue.fast: true`) | no: the exact method | no: the exact method | no: the exact method |
| #826, `lens.catalogue.flare` with `sensor.antiAliasing` | fast | go: the field grid with the spots and the veil | go: the whole frame's mean | — |
| #826, `lens.catalogue.flare` with `sensor.antiAliasing` | exact | go: each spot's exact kernels (the exact method's sum; `applied` `false`) | go: each spot's exact kernels, the whole frame's mean | go: each spot's exact kernels |

A 192 × 128 fast request with the four-spot filter (PV 50 1.8 at f/1.8, Siemens star) took 1.41 s, against 24.78 s in 2.30.0
(the exact method) and 1.24 s without the filter (medians of 5, Node.js 24.22.3, a shared 4-CPU Xeon at 2.1 GHz).

## Known limits

- **Exact requests with the anti-aliasing filter keep the exact method (#825).** The exact requests' 20-cell grid with the kink
  lines and the spots was measured over 1e-3 of the peak for accepted values (PV 800 9 at f/9: 1.54e-3 with `comaWaves` 2,
  1.23e-3 with `lateralColorFraction` 0.001, 1.19e-3 to 1.59e-3 at 48 × 32), and its edge check does not see the kernel's change
  across the spots. A kernel per spot would remove that approximation; it is not in 2.31.0.
- **Fast requests with the filter can take the exact method.** The run-time check compares eight sites at 0.5 % of each site's
  own value; with the filter a dark site beside a bright area can differ by more. Measured: 17 of 180 chart requests (PV 15 2.8
  Fisheye Pro at 96 × 64 on all 15 presets, PV 800 9 on `fiducial`) and 24 of 48 checkerboard requests took the exact method.
- **The fast figure is a measurement (#905).** A fast catalogue request's 2e-3 of the peak holds for the built-in lights
  (closest 1.91e-3); narrow-band light at 405 nm and 455 nm through illuminant kind "spectrum" reads 2.49e-3 to 4.22e-3. A fast
  request enforces its run-time check (eight sites against the exact chain, 0.5 %).
- **The region estimate (#843)** is within 0.20 to 1.64 of the measured renders (above): high on regions with no blurred card
  edge, low on tiles that hold the far cards' and the back plane's edges. The 6 × 256 column at x = 0 at f/2 is estimated at
  1,175 s and stays refused.
- **Large blurs (#888):** a row of S still fills the tiles of its reach again when they are more than the surface tile store
  holds (`docs/LAYERED_SCENES.md`, "Caches").

## Local runs on the integration branch

On one shared Linux machine (4-CPU Intel Xeon at 2.10 GHz, Node 24.22.3), one heavy process at a time, December 13, 2026. The
suite without coverage, `check:static` and the build row ran on `e231-fin` at `3fe50da` (the tree of this record before this
section was filled in; the later split of `test/setting-refusals.test.ts` added two tests); the other rows ran on `a5f2051`:

| Run | Result | Duration |
| --- | --- | --- |
| `npm run check:static` (lint, typecheck, license, header, identity and browser-surface gates) | passed | 44 s |
| `npx vitest run --maxWorkers=2` (the whole suite, default timeouts, no coverage) | 551 files passed, 1 skipped; 5,726 tests passed, 4 skipped | 3,300 s |
| `npm run build`, `npm run docs:check`, `npm run pack:check`, `scripts/generate-api-reference.mjs` | passed (55 WGSL literals minified; 426 Markdown files, 4,765 links, 188 complete importing examples; 1,392 packed files; 2,151 root symbols) | — |
| `npm run coverage` (the whole suite, one process, default timeouts) | 551 files passed, 1 skipped; 5,728 tests passed, 4 skipped; statements 96.36 %, branches 93.1 %, functions 98.57 %, lines 97.96 % (thresholds 90/80/90/90) | 6,125 s |
| `npm run test:webgpu` (SwiftShader, Chromium headless) | 213 of 213 in 9 files | 3,511 s |
| `npm run release:consumer-check` | passed: 188 typed doc snippets and the packed consumers | — |
| The site: its tests, build, a second build, the static checks, the browser pass and Lighthouse | 65 of 65 tests; 488 pages and 2 examples; the second build byte-identical; requests, links, meta, budgets, fonts, HTML and identity passed; 488 pages loaded and 40 axe runs passed; Lighthouse passed on 20 pages | 76 s (browser), 403 s (Lighthouse) |
| `node --test .github/test-ci-tools.mjs` | 16 of 16 passed | — |
| `node --test scripts/test-gates.mjs` | 10 of 10 passed | — |

The whole suite's first run on this branch (before #908's refusal order was restored) failed one test,
`test/simulate-capture-defocus.test.ts`, whose malformed `lens.psf` with `lens.defocus` read the profile's text in place of the
combination refusal; the order was fixed and the test passes unchanged. The first run of the consumer check failed on
`docs/SENSOR_PROFILES.md`'s indented example (#912); the reader was fixed and the check passes. Tests over 60 s under coverage
were split into parts (the catalogue anti-aliasing and exact-grid bounds, the lean planner, `test/setting-refusals.test.ts`'s
renders without f/8); three remain over it, each one call that cannot be divided: the lean planner's whole-frame comparison
(94 s, one comparison of two captures) and PV 800 9's two 64 × 64 captures in `test/setting-refusals.test.ts` (64 to 75 s each).

## Release gates

1. **GitHub CI** on the exact commit that is tagged (CI and WebGPU). Tag it only when its CI is green.
2. **The owner's explicit approval** to tag `v2.31.0` (AGENTS.md rule 3).

Update the release branch to `main`'s tip before its last CI run and do not merge anything else first: a pull request's proofs
count only when its head tree is `main`'s tree after the squash.

## Before the tag

<!-- pending: the items below, each recorded here with its result when it has run. -->

- [ ] The quiet-machine timings: #848's paired regions and the capture timing ratio of #861's portable powers.
- [ ] The hardware GPU run, recorded in [WEBGPU_DEVICES.md](WEBGPU_DEVICES.md), and the Safari screenshots (Mac).
- [ ] The site preview and the accessibility pass (`docs/design/engine-site.md`, section 10).
- [ ] `test/public-surface-2-31-review.test.ts`, the release review's test of hostile and boundary input through the root exports.
- [ ] The pull request's CI run and the WebGPU conformance run on the release commit, with their run numbers.
- [ ] The owner's approval to tag `v2.31.0` (AGENTS.md rule 3), and publication.
