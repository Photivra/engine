# 2.30.0 release

> **Published December 6, 2026 (23:05 UTC).** The `v2.30.0` tag is on `b5b4246` (`main` after #827); npm publishing ran
> from the tag ([Publication](#publication)).

## At a glance

- **What is proposed:** publish `@photivra/engine@2.30.0`, with `ENGINE_API_VERSION = "2.30.0"`. `POC_SIMULATION_API_VERSION` stays `1.0.0`.
- **The issues:**
  - the layered preset: a caller-set depth spacing, labels with their unit, card borders, the closest focus distance and each
    card's label text and star center (#812, #813, #816, #818, #819);
  - layered display views: a CPU cost estimate and a refusal above 600 s, faster views by runs (#807), the sweep benchmark
    (#822), the in-focus mask without a render (#821) and the fisheye refusal at every temporal midpoint (#797);
  - catalogue lenses: lens records (#809), a request's lens values (#810) and the pixel query through a catalogue lens (#811);
  - one rule for distances in texts, with the values as data (#820);
  - faster coarse views of a moving subject (#798), the corrected fast view read from the exact method's samples (#808);
  - smaller bundles (#658), the fixes, tests and docs of #766, #768 to #785, #787 to #796, #800, #803 and #805;
  - the documentation site's phone layout, headings, formulas, home card and copyright range (#806, #814, #815, #824).
- **Measured no-gos that stay open:** #797 (lifting the 75° fisheye refusal) and #799 (axial color and the shaped kernels' ray
  map) ([Known limits](#known-limits)).
- **Why a minor version:**
  - 16 new root exports, 2,133 → 2,149 (runtime exports 730 → 737), new options and result fields. Nothing is removed from the
    root, no export changes kind and no fast method is added.
  - Some outputs, messages and refusals change ([Default and output changes](#default-and-output-changes)).
- **Capture-worker sizes:** fast worker 338,893 B, on demand 51,980 B; both limits lowered to these rows, no limit raised by the
  integration ([Sizes](#sizes)). #658's 49,400 B target is not met and #658 stays open.

## Scope

The `release-2.30.0` branch is cut from `main` at `721d1f0` (2.29.0 and its publication record). Each group built on its own
branch (`e230-<group>`) and was merged without rebasing (`git log --first-parent 721d1f0..release-2.30.0`), following the plan
(`docs/plans/2.30.0.md` on the `plan-2.30.0` branch) and its maintainer decisions.

| Wave | Change | Issues | Merge |
| --- | --- | --- | --- |
| 1 | WGSL layout offsets, shared axis-sum block and helpers | #658 | `f6a6838` |
| 1 | The layered preset: its own chunk, spacing, focus limit, labels with units, borders, label text and star center | #812, #813, #816, #818, #819 | `0dc476e`, `25e7bb3` |
| 1 | Site: copyright range, phone header, breadcrumb, code edge, headings, formulas, home card | #815, #806, #824, #814 | `4c52571` |
| 1 | The corrected fast display view from the exact method's samples | #808 | `ff410e0`, `f0141a7` |
| 1 | Optics, light and portable-power fixes | #768 to #772, #788, #790, #803 | `064950a` |
| 1 | Capture fixes, docs, the benchmark record workflow, the README | #766, #773 to #782, #796, #805 | `20a9715` |
| 1 | Lens records | #809 | `da33a8a`, `a998357` |
| 1 | The layered sweep benchmark and its before record | #822 | `ff6dc06`, `2f1892f` |
| 2 | WGSL identifier shortening | #658 | `c63b2e3` |
| 2 | Facade wiring: lens records in captures and views, distances in texts, fixes and docs | #775, #783 to #785, #787, #791, #809, #820 | `4145b02` |
| 2 | The pixel query through a catalogue lens | #811 | `e9f77f6` |
| 2 | The manual-mode assumption and the remaining distance messages | #800, #820 | `8f0ba4e` |
| 2 | A request's lens values | #810 | `cbbf917`, `7b3573c` |
| 2 | GPU allocation and band fixes, the radiance ring, tests | #792, #793, #798, #789, #794, #795 | `5d17993` |
| 2 | Layered views by runs, the CPU estimate and refusal, the focus mask's setup | #807, #821 | `7bcd59d`, `eacee2a` |
| 2 | `PreparedDisplayView.focusMask` | #821 | `ddaeeb2` |
| 3 | The fisheye refusal at every temporal midpoint (lifting it: no-go) | #797 | `43e440c` |
| 3 | #799's go/no-go (no-go) and its known-limitation test | #799 | `cb3a398` |
| 4 | Integration: root exports, registry, changelog, docs, bundle rows, shard weights, version surfaces, this record | — | this branch |

The entry is in [CHANGELOG.md](../CHANGELOG.md) under 2.30.0, by area, with the migration list first. The changes are
documented in [LAYERED_SCENES.md](LAYERED_SCENES.md), [DISPLAY_VIEW.md](DISPLAY_VIEW.md), [LENS_CATALOGUE.md](LENS_CATALOGUE.md),
[MIXED_ILLUMINATION.md](MIXED_ILLUMINATION.md), [NUMERICAL_CORRECTNESS.md](NUMERICAL_CORRECTNESS.md), [WEBGPU.md](WEBGPU.md),
[DEVELOPERS.md](DEVELOPERS.md) ("Benchmark records"), [API_STYLE.md](API_STYLE.md) and the generated
[API reference](API_REFERENCE.md).

## New exports

16 root exports (7 runtime, 9 types), counted from `docs/api/exports.json` against the `v2.29.0` tag's; nothing is removed and
no existing export changes kind.

| Runtime exports | Types | Issue |
| --- | --- | --- |
| `calculateLayeredChartPresetFocusLimit` | `LayeredChartPresetSpacing`, `LayeredChartPresetDepthRange`, `LayeredChartPresetCard`, `LayeredChartPresetScene` | #812, #818, #819 |
| `LAYERED_VIEW_CPU_SECONDS_BOUND` | — | #807 |
| `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` | `LayeredChartSurfaceAtPixelWithCatalogueLensInput` | #811 |
| `parseGenericLensRecord`, `GENERIC_LENS_RECORD_RANGES`, `resolveGenericLensRecord`, `resolveGenericLensFromRecord` | `GenericLensRecord`, `ResolveGenericLensFromRecordInput` | #809 |
| — | `GenericLensValues` | #810 |
| — | `DistanceErrorDetails` | #820 |

**New options and fields:** `resolveLayeredChartPreset`'s `spacing` and `border`, each preset card's `depthLabelText` and
`starCenter`, `LayeredChartCard.border` (#812, #816, #819); `PreparedDisplayView.focusMask` (#821);
`DisplayViewRenderEstimate.cpuSeconds` (#807); `record` in `resolveGenericLens`, `simulateGenericLensFocusError` and the framing
functions, and `lens.catalogue.record` (#809); `values` and `bokeh` next to a catalogue id (#810); `details` on
`InvalidConfigurationError` and `InvalidScientificInputError` (#820); the `exposure.compensationStops` model assumption (#800).

## Default and output changes

The full list is the changelog's "Output and behavior changes (migration)" under 2.30.0: every `resolveLayeredChartPreset`
scene's pixels (labels with units, borders; #813, #816); the layered CPU cost refusal above 600 s (#807); the fisheye refusal at
every temporal midpoint (#797); layered message texts (#807); message texts with distances and their `details` (#820); the
corrected fast view's samples (#808); faster coarse moving-subject views (#798); #803's identical bits across Node versions; the
new refusals of #772, #778, #779, #781 and #790; message texts of #768, #770, #771 and #788; the #800 assumption; #791's eight
verification sites; #809's optional `lensId` types. Locks re-recorded, each named there: the layered seam locks and the
`layered-tabletop` figure-batch locks (#813, #816), the corrected-view locks and the `catalogue-corrected` figure-batch lock
(#808), four figure-batch work counts (#791), two `lens.catalogue` assumption digests (#820).

## Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) and the calculation and typical-processing bundle tests,
with rolldown 1.2.14, gzip level 9, on the release tree; the same bytes on Node 22.13.0, 24.19.0 and 26.13.1. No limit is raised
by the integration: the fast-worker and on-demand limits are lowered to the measured rows at this last merge, and the layered
limit was lowered at wave 1 (owner decision 2). The layered preset's row is new (owner decision 2: its measured size); the owner
raised it from 2,698 B to 2,737 B for the #820 refusals on December 6, 2026.

| Row | 2.29.0 | 2.30.0 | Limit |
| --- | --- | --- | --- |
| fast worker | 338,820 B | **338,893 B** | 338,893 B (was 338,900 B) |
| on demand | 51,743 B | **51,980 B** | 51,980 B (was 52,000 B; #658's target: 49,400 B) |
| export kit | 10,393 B | **10,395 B** | 10,400 B |
| lens passes | 9,919 B | **9,778 B** | 10,200 B |
| false-color body; entry delta | 5,094 B; 355 B | **5,094 B; 374 B** | 5,100 B; 400 B |
| false-color noise | 3,572 B | **3,572 B** | 3,600 B |
| layered chunk | 22,962 B | **22,788 B** | 22,800 B (was 23,000 B) |
| layered preset (new) | — | **2,737 B** | 2,737 B |
| layered GPU chunk | 8,331 B | **8,301 B** | 8,400 B |
| typical processing: body; entry delta | 17,889 B; 1,331 B | **17,891 B; 1,360 B** | 17,900 B; 1,400 B |
| `calculateProgramLine` | 14,500 B | **14,500 B** | 14,600 B |
| `calculateIdealLensDetailLimit`; `calculateDetailLimit` | 4,954 B; 10,299 B | **4,956 B; 10,292 B** | 5,000 B; 10,300 B |
| display view added to a capture bundle: minified; gzip | 45,124 B; 17,150 B | **45,333 B; 17,222 B** | 46,500 B; 18,550 B |

The 2.29.0 column is measured again on the `v2.29.0` tag with the same script (it matches the 2.29.0 record).

## Benchmarks

- **Layered scenes (#822):** `docs/benchmarks/2026-12-06-layered-scenes-sweep-after.json` pairs the 168-case CPU sweep on 2.29.0
  (ed184572) and this tree (cb3a3988), the 60 cut 768 px cases included: 120 views finish within the sweep's bound (240 CPU s at
  384 px, 480 at 768 px) on 2.30.0 against 104 on 2.29.0, none finishes only on 2.29.0, and 26 are refused (20 by the bound, 6
  by the shaped kernel bound). CPU s of 2.29.0 over 2.30.0 where both finish: median 0.96 at a largest radius up to 8 sites,
  1.38 at 9 to 16, 2.16 at 17 to 30, 3.71 at 37.
  The #807 frame at f/8: 222 CPU s at 384 px, 242 s at 768 px. Of the 60 cut 768 px cases, 43 finished, 13 were refused, 3
  were not run and 1 did not finish. The GPU sweep was not run (every GPU case was refused in the before record). The machine was
  loaded (1-minute load mean 13.5); 24 results carry `underLoad`.
- **Figure batch (#670):** `docs/benchmarks/2026-12-06-figure-batch-2.29.0-2.30.0.json` pairs the 22 cases × 2 flags on v2.29.0
  and this tree: 140.9 → 140.3 CPU s at `fast: false`, 56.8 → 57.7 CPU s by default (median ratio 1.00 for both). Samples are equal
  in 41 of 44 pairs; the three that differ are the intended changes (#808 catalogue-corrected by default; #813 and #816
  layered-tabletop, both flags). catalogue-corrected by default is 1.23× slower (#808's exact-equal fast view); every other pair is
  within 0.92× to 1.10×.
- **Catalogue records and values (#809, #810) and the focus mask (#821):** recorded by their groups (docs/LENS_CATALOGUE.md;
  docs/DISPLAY_VIEW.md, 2.2 ms for the mask against 1,405 ms for the render).

Times are host-dependent; the benchmarks are informational and not run by CI.

## Lens values: go/no-go per term and path (#809, #810)

#809: a record renders as its id on every path (the capture's fast and exact methods, the display view on the CPU and the GPU,
layered scenes, focus scatter and DNG opcodes): go. #810, per value, from [LENS_CATALOGUE.md](LENS_CATALOGUE.md#a-requests-values-810):
every PSF term, the distortion and both vignettings render on every path; `veilingGlareFraction` renders with `flare` (no on
layered scenes, where `lens.catalogue.flare` is refused); `breathingFraction` with `breathing`; the focus scatter's depth fraction
with `lens.focusScatter`; `bokeh.blades` with `lens.defocus` (layered scenes always); `bokeh.catsEye` with `lens.defocus`, except the
fast capture method, which leaves it out and reports it as for the lens's own; `ghostFraction` is not rendered on any path, and a
value other than the lens's own is refused.

## Known limits

- **#797 (no-go, stays open, milestone 2.31.0):** the 75° fisheye refusal is not lifted. Card edges against a brute-force
  integration of the aperture on the 12 mm equisolid fisheye: within the layered bounds under 85° (0.33 % full, 0.90 % fast),
  not from 85° to 90° (2.21 % full, 2.20 % fast) or where a site's reach crosses the horizon (32 % to 60 %).
- **#799 (no-go, stays open, milestone 2.31.0):** the layered half's prototype made a uniform scene exact for all 33 catalogue
  lenses but was 1.67 % to 11.4 % off a brute-force integration of the cubic ray map (bounds 0.5 % full, 2 % fast), and 431 B
  over the layered limit; not kept. Today's uniform-scene error is 2.6 % (PV 20 1.4 Pro) to 23.4 % (PV 800 9) of the level
  across card edges, pinned by a test at 4 % to 7 % per site of blur. The axial-color and single-plane halves depend on it.
- **#807:** the CPU cost is bounded, not removed: wide-aperture whole views of distant back planes are refused above 600
  estimated CPU seconds (the #807 frame at f/2 is estimated at 9,945 s). The estimate is within about 21 % on its seven fitted
  frames; GPU renders are not bounded. A region is estimated at its share of the frame's sites, but the cost is concentrated at
  card edges with large kernels: sixteen 96 × 64 regions that tile the #807 frame's 384 × 256 view at f/8, each estimated at
  15.8 s, took 2.0 to 58.9 CPU s (Apple M5 Pro, four at a time, under load), so a region's estimate can be several times off in
  either direction (release review).
- **#658:** the on-demand row is 2,580 B over its 49,400 B target.
- **#810:** `lateralColorFraction` from 0.0009 is outside the exact request's per-site grid bound (0.53 % at 0.001 against
  0.5 %); `ghostFraction` is not rendered. `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` refuses a capture's
  `lens.catalogue` `values`, `bokeh`, `fast` and `flare` (a caller passing a request's record on drops them).
- **WebGPU:** the hardware conformance run for #658's renamed shader text (every shader) and #792 and #793 ran on 30593c7,
  213 of 213 ([WEBGPU_DEVICES.md](WEBGPU_DEVICES.md)); the preview acceptance was not run.

## Local runs on the integration branch

On one machine (Apple M5 Pro, macOS 27.2.1, Node 26.13.1), one heavy process at a time, December 6, 2026, on the integration
tree (`e230-I`; system services kept the load average near 7). The whole suite, the static gates and the site ran on a6c778eb, the
tree of this record before its benchmark and run sections were filled in:

| Run | Result | Duration |
| --- | --- | --- |
| `npm run check:static` (lint, typecheck, license, header, identity and browser-surface gates) | passed | 19 s |
| `npm run coverage` (the whole suite, 10 workers) | 529 files passed, 1 skipped; 5,429 tests passed, 2 skipped (the two opt-in tests); statements 96.28 %, branches 92.95 %, functions 98.55 %, lines 97.93 % (thresholds 90/80/90/90) | 936 s |
| `npm run test:webgpu` (SwiftShader, Chromium headless) | 213 of 213 in 9 files | 1,456 s |
| `npm run build`, `npm run docs:check`, `scripts/generate-api-reference.mjs` | passed (55 WGSL literals minified; 424 Markdown files, 187 typed doc snippets; 2,149 root symbols) | — |
| The site's tests, build and `npm run check` (requests, links, meta, budgets, fonts, HTML, identity, browser, Lighthouse) | passed | 372 s (checks) |
| `.github/test-ci-tools.mjs` | 16 tests passed | — |

The first coverage run, on cb3a3988 with the integration's documents, found 11 failing tests in 6 files, each fixed rather than
rerun: four lock files whose metadata digests or counts moved with merged changes (#775, #791, #820; every image, RAW and output
byte digest unchanged, each checked against a build of c63b2e31), `GENERIC_LENS_RECORD_RANGES` frozen only one level deep
(#683's rule; now frozen all the way down), and three new test files without a shard weight. The release review added
`test/public-surface-2-30-review.test.ts` (9 tests of hostile and boundary input through the root exports, passed) and ran the
packed package in a clean consumer (ESM import, strict types, captures, views; passed). The hardware WebGPU run (`npm run
test:webgpu:hardware`) and the preview acceptance were not run on this tree ([Release gates](#release-gates)).

## Release gates

1. **GitHub CI** on the exact commit that is tagged (CI and WebGPU). Tag it only when its CI is green.
2. **The owner's explicit approval** to tag `v2.30.0` (AGENTS.md rule 3).

Update the release branch to `main`'s tip before its last CI run and do not merge anything else first: a pull request's proofs
count only when its head tree is `main`'s tree after the squash.

## Before the tag

- [x] The hardware GPU run, recorded in [WEBGPU_DEVICES.md](WEBGPU_DEVICES.md) (#658's renamed shader text, #792, #793 and the
  layered views of #807 and #821): 213 of 213 on 30593c7; `src/` is unchanged from 30593c7 to the release commit `b5b4246`.
- [x] The release review of the whole diff and its fixes.
- [x] The pull request's CI run on the release commit: #827's run on `c7f3b50`, whose tree is `b5b4246`'s ([Publication](#publication)).
- [x] The WebGPU conformance run on the release commit (all three parts; the publish workflow's `WebGPU conformance proofs` job
  requires them): #827's run on the tree of `b5b4246`, and `main`'s run on `b5b4246`.
- [x] The owner's approval to tag `v2.30.0` (AGENTS.md rule 3), and publication.
- [x] After publication:
  - [x] npm version, dist-tag, integrity and provenance verified;
  - [x] GitHub release notes published;
  - [x] publication dates updated in `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/DEVELOPERS.md` and this record.

## Publication

| Fact | Value |
| --- | --- |
| Tag | `v2.30.0` (annotated, `219ed25`) → `b5b4246cc28c80cfd470ad6ef339fb2d35de9f35` (#827 on `main`), created 22:56:20 UTC. #827's head `c7f3b50` has the same tree as `b5b4246`; its CI ([run 47710491350](https://github.com/Photivra/engine/actions/runs/47710491350)), WebGPU ([47710491307](https://github.com/Photivra/engine/actions/runs/47710491307)), native performance ([47710491332](https://github.com/Photivra/engine/actions/runs/47710491332)) and Pages ([47710491385](https://github.com/Photivra/engine/actions/runs/47710491385)) runs passed before the merge, each on attempt 1. `main` on `b5b4246`: CI [47713096538](https://github.com/Photivra/engine/actions/runs/47713096538), WebGPU [47713096461](https://github.com/Photivra/engine/actions/runs/47713096461), Pages [47713096449](https://github.com/Photivra/engine/actions/runs/47713096449) and native performance [47713096447](https://github.com/Photivra/engine/actions/runs/47713096447), each passed on attempt 1 |
| Hardware GPU run | The owner's `test:webgpu:hardware` on the release branch at `30593c7` before the tag (Apple M5 Pro, `apple` / `metal-3`, the installed Chrome, headless, hardware adapter required): 213 of 213 passed in 9 files, `softwareAdapter: false` in every report, 759 s. The commits from `30593c7` to `b5b4246` change no file under `src/` ([WEBGPU_DEVICES.md](WEBGPU_DEVICES.md)) |
| Publish workflow | [Publish npm run 47713142397](https://github.com/Photivra/engine/actions/runs/47713142397), attempt 1 (started 22:56:38 UTC): the `WebGPU conformance proofs` job and the coverage gate passed; the publish step ran 23:01:04 to 23:01:12 UTC |
| npm | `@photivra/engine@2.30.0`, dist-tag `latest`, registry time 23:05:20 UTC, December 6, 2026; npm accepted the upload at 23:01:12 UTC and reported the package as being processed |
| Integrity | `sha512-SD2f6W9WunqSHnycx5shPemhTDbCbDf0I8fwQF0LTqC80/wdv2JKNIF8xNZL4ruJX/NpQtosvUXyMzgynEbJZA==` (shasum `4bfc117bf7d92130a3d37de5db5cddbf7b6aca88`, 1,373 files) |
| Provenance | SLSA provenance v1 attestation for `.github/workflows/publish.yml` at `refs/tags/v2.30.0`, commit `b5b4246`, recorded in the Sigstore transparency log (log index 4284771596) |
| GitHub release | [`v2.30.0`](https://github.com/Photivra/engine/releases/tag/v2.30.0), "@photivra/engine 2.30.0", the changelog's summary of 2.30.0, published 23:05:56 UTC |
| Documentation site | The Pages run on the push of `b5b4246` ([47713096449](https://github.com/Photivra/engine/actions/runs/47713096449)) built and checked the site and deployed nothing: the changelog still read as prepared. The Pages run after the publish ([47713604292](https://github.com/Photivra/engine/actions/runs/47713604292)) built, checked and deployed the site at 23:16:01 UTC |
