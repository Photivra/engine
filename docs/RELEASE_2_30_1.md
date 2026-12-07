# 2.30.1 release candidate

> **Prepared December 6, 2026; not published.** Publishing runs only from the `v2.30.1` tag, after `main` CI on the tagged commit
> has passed, and only with the owner's explicit approval to tag (AGENTS.md rule 3; see [Release gates](#release-gates)).

## Resume

Engine work paused on December 6, 2026; pick up here. The fix and the version surfaces are committed on `fix-2.30.1`; what is left, in order:

1. Run the test files that timed out on a loaded machine, when the machine is quiet (each passed or timed out only at the 5 s
   default under load averages of 25 to 80; none failed on a value):
   `taskpolicy -b nice -n 19 npx vitest run test/production-image-formation-plan.test.ts test/simulate-capture-optics.test.ts test/layered-catalogue-kernels.test.ts test/layered-scene-chart.test.ts test/spectral-lattice-tiles.test.ts --maxWorkers=1`
2. Run the changed and layered tests again: `taskpolicy -b nice -n 19 npx vitest run test/layered-capture-sum-tiles.test.ts test/layered-*.test.ts test/capture-bundle.test.ts --maxWorkers=2`
3. Optional: a paired timing of the 384 × 288 region (2.29.0 against this branch's `dist`), not yet measured; the 96 × 72 pairs are below.
4. Gates before the pull request: `npm run check:static && npm run build && npm run pack:check && npm run docs:check`.
5. Open the pull request for `fix-2.30.1` (closes #848), then follow [Release gates](#release-gates) and the checklist below.

## At a glance

- **What is proposed:** publish `@photivra/engine@2.30.1`, with `ENGINE_API_VERSION = "2.30.1"`. `POC_SIMULATION_API_VERSION` stays `1.0.0`.
- **Why a patch version:** one performance regression fix (#848). Layered captures and ideal references take about twice
  2.29.0's CPU time on 2.30.0 with the same output; 2.30.1 brings them back to 2.29.0's time. No API, default or value change:
  root exports are unchanged (2,149) and every capture, RAW code, file and assumption keeps its bits.

## Scope

| Change | Issue |
| --- | --- |
| Layered capture and ideal reference: the sum's tiles in the surface tiles' side again | #848 |
| 2.30.1 preparation: version surfaces, changelog, this record | — |

The entry is in [CHANGELOG.md](../CHANGELOG.md) under 2.30.1.

## The regression

2.30.0's #807 (commit `d9aa1a2`, merged in `7bcd59d`) cut the tiles of the layered sum S from 32 lattice points a side to 8. The
display view reads sites in small clusters and gains; `simulateCapture` and `simulateIdealReference` read whole rows of a region,
and with tiles of 8 each block of S reads the surfaces' radiance tiles over its kernel reach again. Found with
`git bisect --first-parent v2.29.0..release-2.30.0` (first bad: `7bcd59d`; within it, `d9aa1a2^` is as fast as 2.29.0 and
`d9aa1a2` is not) and a CPU profile (the surface radiance and material lookups up about 3 times).

The fix: the lattice input gains an internal `rows` flag, set by the capture's and the reference's lattices, which keep S in the
surface tiles' side (32 still, 8 for a moving camera, as in 2.29.0). The view's lattice keeps 8. Each value depends only on its
lattice point, so the tile side does not change any bit.

## Measurements

The request: `simulateCapture` of the `tabletop` preset from `resolveLayeredChartPreset` (5 cards at 0.423 to 1.258 m with
borders and depth labels, a back plane with point lights at 2.66 m), the generic 50 mm prime at f/2 focused at 0.633 m,
`camera: "professional"` (6000 × 4000 sites, 6 µm), four-spot anti-aliasing and a 2 × 2 box pixel aperture, `fast: false`,
`srgb-8` with `exposureCompensationStops: 2`, and a 100 % region. CPU seconds in one Node process, Apple M5 Pro at background
priority while other work ran: read the rows as ratios within a pair, not as absolute times.

| 96 × 72 region at (202, 214) | 2.29.0 | 2.30.0 | 2.30.1 |
| --- | --- | --- | --- |
| first runs (2.30.0 measured 20 minutes earlier) | 35.3 s | 72.2 s | 41.6 s |
| pair 2 | 39.2 s | 84.6 s | 41.2 s |
| pair 3 (load average above 40) | 39.3 s | 96.8 s | 48.2 s |

2.30.0 takes 2.1 to 2.5 times 2.29.0's time; 2.30.1 takes 1.05 to 1.23 times it, within the spread of these loaded runs. Under the
CPU profiler the two spend the same time (2.29.0 40.8 s, 2.30.1 41.4 s), with the surface radiance and material lookups back at
2.29.0's share. The card borders (#816) cost little once the surface tiles are no longer refilled: 2.30.1 without them took
38.8 s against 41.6 s with them in pair 1 (a later loaded run, 50.8 s, is not comparable).

Output SHA-256 of the 96 × 72 region: `b43669d0f9187113…` on all three versions.

## Same package

`git diff v2.30.0 -- src` is the version constant and three files: `src/facade/layered-scene-signal.ts` (the `rows` flag and the
tile side), `src/facade/layered-scene-setup.ts` (the capture and the reference set it) and `src/facade/layered-edge-sum.ts` (an
alias block removed from `surfaceAt`, no change of order or value). `git diff v2.30.0 -- src/gpu` is empty, so no hardware GPU
gate applies. Sizes: the layered chunk is 22,791 B gzip (2.30.0: 22,788 B; limit 22,800 B, unchanged); no other row moves.

## Release gates

1. **GitHub CI** on the exact commit that is tagged (CI and WebGPU). Tag it only when its CI is green.
2. **The owner's explicit approval** to tag `v2.30.1` (AGENTS.md rule 3).

## Remaining release checklist

- [x] #848 fixed on `fix-2.30.1`, with `test/layered-capture-sum-tiles.test.ts`.
- [x] Version surfaces aligned at 2.30.1 (`npm run release:prepare -- 2.30.1`). Root exports 2,149.
- [ ] Pull request, green CI on it, then on `main` after merge.
- [ ] The owner's approval to tag `v2.30.1`.
- [ ] The `v2.30.1` tag on the `main` commit that merges this record.
- [ ] After publication: npm version, dist-tag, integrity and provenance verified; GitHub release notes published; publication
  dates updated in `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/DEVELOPERS.md` and this record.
