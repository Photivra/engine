# 2.31.0 release

> **Published December 14, 2026 (01:53 UTC).** The `v2.31.0` tag is on `b445b62` (`main` after #934); npm publishing ran
> from the tag ([Publication](#publication)).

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
    (#835, #846, #847, #849 to #853, #859, #860, #864, #865, #869, #875), print layout and the focused header link (#935, #936);
  - the fixes of the release review, each with a test (#913 to #933; [Release review](#release-review)).
- **Why a minor version:**
  - Some outputs, refusals and result types change ([Default and output changes](#default-and-output-changes)).
  - 2 new root exports, 2,149 → 2,151 (runtime exports 737 → 738), and new result fields. Nothing is removed from the root, no
    export changes kind.
- **Capture-worker sizes:** fast worker 338,436 B, on demand 51,970 B; the fast-worker and layered limits were lowered to the rows
  measured before the release review and stay there, no limit is raised ([Sizes](#sizes)). The on-demand row is within #658's
  budget of 51,980 B.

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
| 4 | Final integration: #908's refusal order, the limits, the long tests split, shard weights, comments, this record | #908, #844 | `0bb9a104` |
| — | Release review fixes: size saving S1 | — | `193910c8` |
| — | Release review fixes: the preview's HTML cache, #887 on the public path | #930, #887 | `6afda6c9` |
| — | Release review fixes: capture and request parsing, size saving S2 | #913 to #917, #919 to #921, #923, #924, #927 to #929, #931 | `8f0c00c7` |
| — | Release review fixes: layered scenes, savings T1 and P1 to P5 | #918, #922 to #926, #932 | `4ddcc674` |
| — | Release review fixes: #933's test | #933 | `10d66e72` |
| — | Release review fixes: the flash exports first, #919 in a layered scene, saving T2 | #919 | `c60967d0` |
| — | Release review: CHANGELOG, this record, shard weights | — | this branch |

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
`test/lens-catalogue-optics-pins.test.ts` (#855), and a second time for #839's text; the `samples` and `codes` of "PV 8 3.5
Fisheye Pro fast, chart size" in the same file (#839); and the `lens.catalogue.character` assumption digest of one program-line
lock and the internals digests of the catalogue-768 and catalogue-corrected figure locks (#861).

The release review's fixes add to that list: a `lens.vignetting` that does not cover the points the capture reads (#919), with
fields other than its own (#928); `lens.psf.configuration` around the profile (#931); subject and focus distances above 1e7 m
(#923, #926); pixel pitches outside 0.5 to 1000 µm in the layered pixel queries and with catalogue and prime lenses (#924, #925);
caller presets in program mode without the program line's ends (#916); a fixed ISO near a setting (#917); the texts of the
camera-rotation refusal (#929), the caller preset's profile refusals (#927), the light-level refusals of a radiance-function
scene (#921) and the layered preset's macro refusals (#932); the layered digest of tabulated spectra and daylight lights (#922).

## Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) and the bundles of `test/framing-bundle.test.ts`,
`test/typical-processing-bundle.test.ts` and `test/calculation-bundles.test.ts`, with rolldown 1.2.14, Node 24.22.3, gzip level
9, on this branch's tree (its `src` is that of `c60967d0`). No limit is raised. The fast-worker and layered limits were lowered
to the rows measured on the final integration tree (#844), 338,641 B and 22,518 B, and stay there after the release review's
fixes. Three rows are new, each limited at its size measured then.

| Row | 2.30.0 | 2.31.0 | Limit |
| --- | --- | --- | --- |
| fast worker | 338,893 B | **338,436 B** | 338,641 B (was 338,893 B) |
| exact catalogue grid (#855, new) | — | **1,765 B** | 1,765 B |
| on demand | 51,980 B | **51,970 B** | 51,980 B (#658's budget) |
| export kit | 10,395 B | **10,354 B** | 10,400 B |
| lens passes | 9,778 B | **9,784 B** | 10,200 B |
| false-color body; entry delta | 5,094 B; 374 B | **5,094 B; 374 B** | 5,100 B; 400 B |
| false-color noise | 3,572 B | **3,572 B** | 3,600 B |
| layered chunk | 22,788 B | **22,489 B** | 22,518 B (was 22,800 B) |
| layered preset | 2,737 B | **2,699 B** | 2,737 B |
| the layered preset's exports (#844, new) | 2,253 B | **2,825 B** | 2,835 B |
| layered GPU chunk | 8,301 B | **8,209 B** | 8,400 B |
| typical processing: body; entry delta | 17,891 B; 1,360 B | **17,893 B; 1,369 B** | 17,900 B; 1,400 B |
| `calculateProgramLine` | 14,500 B | **14,551 B** | 14,600 B |
| `calculateIdealLensDetailLimit`; `calculateDetailLimit` | 4,956 B; 10,292 B | **4,956 B; 9,947 B** | 5,000 B; 10,300 B |
| framing: thin lens; full | 5,930 B; 13,413 B | **4,243 B; 12,429 B** | 6,500 B; 13,500 B |
| `resolveGenericLensById` (#854, new) | — | **5,713 B** | 5,713 B |
| display view added to a capture bundle: minified; gzip | 45,333 B; 17,222 B | **45,333 B; 18,434 B** | 46,500 B; 18,550 B |

The display view's row is the difference of two bundles' eager gzip: it rose because the capture bundle alone shrank (264,297 B
→ 263,325 B) and the same bundle with the view grew (281,519 B → 281,759 B). The row has 116 B left under its limit.

The room left: fast worker 205 B, typical-processing stub 31 B, layered 29 B, on demand 10 B, typical body 7 B, preset exports
10 B. Of the fast worker's and the stub's savings, 406 B and 47 B come from exporting `./exposure/flash.js` first in
`src/index.ts`: an order effect of the minified names, not less code, which a later change can undo.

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

The planned repeat of #848's paired regions and of #861's capture timing ratio on a quiet machine was not run: it tests no fix. The December 10 figures above were taken with other
work running on the machine, as each record states; #861's ratio rests on its call-count bound.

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

## Release review

Six read-only passes reviewed the diff from `v2.30.0` to `release-2.31.0` at `0bb9a104`, each with small probes (one test
process at a time): A, request parsing; B, catalogue lenses; C, layered scenes; D, numbers; E, GPU; F, tooling, site and
package. Each bug found was filed in the 2.31.0 milestone and fixed with a test that fails without the fix (AGENTS.md rule 5).

| Pass | Bugs found | Fixed by |
| --- | --- | --- |
| A, request parsing | 7: a callback that throws `null` or `undefined` (#915), program mode with a preset short of the program line (#916), a fixed ISO near a setting (#917), a point light's `heightM` read four times (#918), a `lens.vignetting` short of the frame (#919), `lens.psf` and a caller preset read again after their check (#920), the light-level refusals of a radiance-function scene (#921) | `8f0c00c7`, `4ddcc674` (#918), `c60967d0` (#919 in a layered scene) |
| B, catalogue lenses | 2: a cyclic or deeply nested lens record (#913), a failed load of the exact grid's chunk (#914) | `8f0c00c7` |
| C, layered scenes | 1: the layered digest of tabulated spectra (#922) | `4ddcc674` |
| D, numbers | none | — |
| E, GPU | none | — |
| F, tooling, site and package | none | — |
| Site preview, manual accessibility pass | 2: print on wide paper (#935), the focused header link at 320 px (#936) | `22860acf` |

The passes' probes and the fixes' own probes found more, each filed and fixed in the same way: distances near the double limit
(#923), a tiny pixel pitch with a catalogue lens (#924), the layered pixel query's pitches (#925), the framing functions' bound
not stated (#926), a caller preset's profile refusals not naming the option (#927), unknown `lens.vignetting` fields (#928), the
camera-rotation text (#929), the site preview's HTML cache (#930, pass F), `lens.psf.configuration` around the profile (#931),
the layered preset's macro refusals (#932) and a capture that froze the caller's `lens.psf` (#933, fixed by #920's copy; its
test is `10d66e72`'s). The CHANGELOG lists each under 2.31.0.

The manual accessibility pass of the site preview (`docs/design/engine-site.md`, section 10) found two more, each filed and
fixed with a browser-pass check that fails without the fix: documentation pages printed in a narrow column when the printable
width was 64rem or more (#935), and at 320 px the focused Releases link stayed under the header row's end fade (#936).
The browser pass, the site's tests (66 of 66), the site's static checks and `npm run docs:check` ran on this fix's tree,
merged as `62e4f40f`.

Decisions:
- **Pass E, finding 1, is not a bug:** a synchronous throw between `pushErrorScope` and `popErrorScope`
  (`src/gpu/webgpu-runtime.ts`, lines of 2.30.0) would leave error scopes open, but no input reaches it: every buffer size is a
  product of validated integer counts and the workgroup counts are bounded.
- **The camera-rotation check stays a check of the capture's sampled instants (#929):** each instant read sees the scene plane,
  so a turn past 90° between them renders correctly; the refusal's text now says that it checks the sampled instants.
- The fixes keep every size limit. Their bytes are paid for by savings in the same branches (S1, S2, T1, T2, P1 to P5) and by
  exporting `./exposure/flash.js` first in `src/index.ts` ([Sizes](#sizes)).

Corrections to this release's documents from the passes: #885's entry covers any scene's metered mean; #908's rotation entry
states the sampled instants; #892 also changes steps 1 or 2 ulp above 400/N; #839's re-recorded lock is named; the coverage
shards' time limit (20 and 25 minutes to 30, `ci.yml` and `publish.yml`) is in the CHANGELOG; `docs/LAYERED_SCENES.md` gives
both band sizes (34 tiles at most, 33 for a capture's tile-aligned blocks); `docs/QUICK_START.md` states that 39 integer steps
were refused until 2.31.0 (#891). `THIRD_PARTY.md`'s ScanCode allowlist change (`2c964244`) is checked by the pull request's
whole-tree scan only.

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
| The site: its tests, build, a second build, the static checks, the browser pass and Lighthouse | 65 of 65 tests; 488 pages and 2 examples; the second build byte-identical; requests, links, meta, budgets, fonts, HTML and identity passed; 488 pages loaded and 40 axe runs passed; Lighthouse passed on 20 pages | 75 s (browser), 403 s (Lighthouse) |
| `node --test .github/test-ci-tools.mjs` | 16 of 16 passed | — |
| `node --test scripts/test-gates.mjs` | 10 of 10 passed | — |

The whole suite's first run on this branch (before #908's refusal order was restored) failed one test,
`test/simulate-capture-defocus.test.ts`, whose malformed `lens.psf` with `lens.defocus` read the profile's text in place of the
combination refusal; the order was fixed and the test passes unchanged. The first run of the consumer check failed on
`docs/SENSOR_PROFILES.md`'s indented example (#912); the reader was fixed and the check passes. Tests over 60 s under coverage
were split into parts (the catalogue anti-aliasing and exact-grid bounds, the lean planner, `test/setting-refusals.test.ts`'s
renders without f/8); three remain over it, each one call that cannot be divided: the lean planner's whole-frame comparison
(94 s, one comparison of two captures) and PV 800 9's two 64 × 64 captures in `test/setting-refusals.test.ts` (64 to 75 s each).

### Runs after the release review's fixes

After the fixes, only these ran: each fix's own test, failing first on the
tree before it and passing with it (the size savings' proof tests pass on both); the size-bundle tests (`test/capture-bundle.test.ts`,
`test/typical-processing-bundle.test.ts`, `test/framing-bundle.test.ts`) where `src` changed; `tsc` and eslint on the touched
files. Each ran on its group's head: `058c211d` (S1), `38b1de9d` (#930, #887), `602bb095` (the layered fixes), `8f4fcb7e` (the
capture fixes), `60d15db2` (#933's test), `c04b566e` (the flash exports first, #919 in a layered scene, T2). The site's tests
(66 of 66) and static checks ran on `38b1de9d` for #930. The size rows were measured again on this branch, whose `src` is
`c60967d0`'s ([Sizes](#sizes)), and equal those measured on that merge.

Not repeated after the fixes: the whole suite under coverage (the row above is of `a5f2051`'s
tree), `test:webgpu` (no file in `src/gpu` changed after `a5f2051`), the browser pass (except for #935 and #936, above) and
Lighthouse (#930 changes the preview's header only; the checks' server keeps `max-age=600`, which its test pins), and `npm run release:consumer-check`. The pull
request's CI runs the whole suite under coverage, the WebGPU conformance run and the consumer check (in three jobs) on the final
tree, and the publish workflow runs the consumer check again.

The release review's test, `test/public-surface-2-31-review.test.ts` (hostile and boundary input through the root exports,
17 tests), ran once on `e231-rr` at `fe4f1216`: 17 of 17 passed. Its shard weight is its coverage time on `efdacc19`, 27.0 s
(`--maxWorkers=1`), times 1.5.

The packed tree of `c60967d0` was installed in the site's application: its type check passed; of its tests that match engine
refusal texts, all passed but one, the handheld rotation refusal, whose text changed in this release (#908, #929) and which the
application matches in its next release; its size builds ran, and their changes are within what that release plans for.

The pull request's first run failed its licence scan on nine findings: eight design screens with MIT (Tailwind's compiled
preflight) and one false positive in a benchmark record (its stored script's SPDX header). `bd5d56b4` added their allowlist
entries and the `THIRD_PARTY.md` line.

On this branch: the six test files changed or added by the fixes under coverage, once, for their shard weights
(`--maxWorkers=2`; 6 of 6 files passed); `test/weighted-shard-sequencer.test.ts` (10 of 10 passed);
`scripts/generate-api-reference.mjs` (2,151 root symbols, no change); `npm run docs:check` (passed: 426 Markdown files, 4,769
links, 188 complete importing examples, 28 fragments).

## Release gates

1. **GitHub CI** on the exact commit that is tagged (CI and WebGPU). Tag it only when its CI is green.
2. **The owner's explicit approval** to tag `v2.31.0` (AGENTS.md rule 3).

Update the release branch to `main`'s tip before its last CI run and do not merge anything else first: a pull request's proofs
count only when its head tree is `main`'s tree after the squash.

## Before the tag

Not run: the quiet-machine timings (they test no fix;
[Benchmarks](#benchmarks)) and a local run of the consumer check on the final commit (the pull request's CI and the publish
workflow run it).

- [x] The hardware GPU run, on the owner's Mac (Apple M5 Pro, Metal) at `c0a9de97`, December 14, 2026 (from 00:33 UTC):
  `test:webgpu:hardware` passed 213 of 213 in 9 files, none skipped, `softwareAdapter: false`; the catalogue-lens file alone
  passed 7 of 7 (`catalogueMilliseconds` 16.5, `primeMilliseconds` 28.7, `catalogueOverPrime` 0.57); the preview acceptance's
  `app-lens` case (`accept:gpu:hardware -- --charts app-lens --options speed`) passed 2 of 2 on `webgpu-f32`, every pixel
  identical to the browser CPU reference's. Recorded in [WEBGPU_DEVICES.md](WEBGPU_DEVICES.md). #935 and #936 change the site only;
  the commits from `c0a9de97` to the release commit `b445b62` change no file under `src/`.
- [x] The screenshots for #853 (body text against `strong`): taken in WebKit (Playwright's build of Safari's engine) and
  Chromium, headless, at 1280 px and 2× on `/guides/agent-guide/`: body text at weight 400, `strong` at 700, both antialiased;
  the two read clearly apart. Safari itself was not captured; by the owner's decision of
  December 13, 2026 the WebKit screenshots stand in.
- [x] The site preview (`npm run site:preview -- --release`, 488 pages) and the accessibility pass (`docs/design/engine-site.md`,
  section 10), headless in Chromium and WebKit (Playwright; Firefox did not start on this Mac): one page of each of the 14
  templates, keyboard-only from the skip link (up to 60 Tab stops) at 320 px and 1280 px, with no sideways scrolling; forced
  colors and print (screen and PDF, Letter portrait and landscape) on three pages (home, an API page, a guide) in Chromium only.
  640 px and browser zoom were not run in this pass; the site checks' browser pass covers sideways scrolling at 320 px and
  640 px. It found #935 and #936, fixed above. The screen reader part was not run, by the owner's decision of December 13,
  2026.
- [x] The pull request's CI run and the WebGPU conformance run on the release commit, with their run numbers: #934's CI
  ([run 49189767962](https://github.com/Photivra/engine/actions/runs/49189767962)) and WebGPU conformance
  ([run 49189768022](https://github.com/Photivra/engine/actions/runs/49189768022)) on `122c24cd`, whose tree is `b445b62`'s,
  and `main`'s runs on `b445b62` ([Publication](#publication)).
- [x] The owner's approval to tag `v2.31.0` (AGENTS.md rule 3), and publication.
- [x] After publication:
  - [x] npm version, dist-tag, integrity and provenance verified;
  - [x] GitHub release notes published;
  - [x] publication dates updated in `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/DEVELOPERS.md` and this record.

## Publication

| Fact | Value |
| --- | --- |
| Tag | `v2.31.0` (annotated, `0c56221`) → `b445b6241e697433b694aff26624f58c643e7a24` (#934 on `main`), created 01:43:02 UTC. #934's head `122c24cd` has the same tree as `b445b62`; its 37 checks passed (3 skipped), from its CI ([run 49189767962](https://github.com/Photivra/engine/actions/runs/49189767962)), WebGPU ([49189768022](https://github.com/Photivra/engine/actions/runs/49189768022)), native performance ([49189767969](https://github.com/Photivra/engine/actions/runs/49189767969)) and Pages ([49189768004](https://github.com/Photivra/engine/actions/runs/49189768004)) runs, each passed on attempt 1 before the merge. `main` on `b445b62`: CI [49193461670](https://github.com/Photivra/engine/actions/runs/49193461670), WebGPU [49193461638](https://github.com/Photivra/engine/actions/runs/49193461638), Pages [49193461822](https://github.com/Photivra/engine/actions/runs/49193461822) and native performance [49193461587](https://github.com/Photivra/engine/actions/runs/49193461587), each passed on attempt 1 |
| Hardware GPU run | The owner's `test:webgpu:hardware` on the release branch at `c0a9de97` before the tag (Apple M5 Pro, `apple` / `metal-3`, the installed Chrome, headless, hardware adapter required), December 14, 2026 (from 00:33 UTC): 213 of 213 passed in 9 files, `softwareAdapter: false`; the preview acceptance's `app-lens` case passed 2 of 2. The commits from `c0a9de97` to `b445b62` change no file under `src/` ([WEBGPU_DEVICES.md](WEBGPU_DEVICES.md)) |
| Publish workflow | [Publish npm run 49193539846](https://github.com/Photivra/engine/actions/runs/49193539846), attempt 1 (started 01:43:06 UTC): the `WebGPU conformance proofs` job, the ten coverage shards, the coverage gate and `verify` passed; the publish step ran 01:48:00 to 01:48:07 UTC |
| npm | `@photivra/engine@2.31.0`, dist-tag `latest`, registry time 01:53:16 UTC, December 14, 2026; npm accepted the upload at 01:48:07 UTC and reported the package as being processed |
| Integrity | `sha512-45akZGuntiiVRNxTZL6s0sVu/eLLONwqaveufJiJRes5uUR+vK7U6Sxf9PYUbNP2wlgHJwqhSek+TgRl43wEpw==` (shasum `e359f3b6776b18bda4fa706b20ab309fe8540983`, 1,392 files) |
| Provenance | SLSA provenance v1 attestation for `.github/workflows/publish.yml` at `refs/tags/v2.31.0`, commit `b445b62`, recorded in the Sigstore transparency log (log index 4385406869) |
| GitHub release | [`v2.31.0`](https://github.com/Photivra/engine/releases/tag/v2.31.0), "@photivra/engine 2.31.0", the changelog's summary of 2.31.0, published 01:56:59 UTC |
| Documentation site | The Pages run on the push of `b445b62` ([49193461822](https://github.com/Photivra/engine/actions/runs/49193461822)) built and checked the site and deployed nothing: the changelog still read as prepared. The Pages run after the publish ([49194101780](https://github.com/Photivra/engine/actions/runs/49194101780)) built, checked and deployed the site at 02:02:53 UTC |
