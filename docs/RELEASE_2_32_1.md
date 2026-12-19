# 2.32.1 release

> **Release candidate prepared December 19, 2026; not yet published.** npm publishing runs only from the maintainer's `v2.32.1`
> tag.

## At a glance

- **What is proposed:** publish `@photivra/engine@2.32.1`, with `ENGINE_API_VERSION = "2.32.1"`. `POC_SIMULATION_API_VERSION` stays `1.0.0`.
- **The issue:** the lens record check out of the modules of the by-id path (#968).
- **Why a patch version:** code moves between modules; no API, behavior or value change. The root's names and kinds are unchanged
  (2,161; runtime exports 743), and captures, views, files and assumptions are the same.

## Scope

Every pull request merged since `v2.32.0` (`d4279f0`), and this record:

| Change | Pull request |
| --- | --- |
| The 2.32.0 publication record; Chromium's first page in the site checks (#966) | #967 |
| The lens record check out of the by-id path's modules | this pull request (#968) |
| 2.32.1 release preparation: version, changelog, this record | this pull request |

The entry is in [CHANGELOG.md](../CHANGELOG.md) under 2.32.1.

## Why

Photivra/apps' camera page resolves catalogue lenses by id and checks a person's own lens record only in a chunk loaded when one is
used. Its page check found the record check in the page's chunks: on 2.32.0, `generic-lens-record.js` holds both the by-id path's
resolution and `resolveGenericLensFromRecord`, which imports `parseGenericLensRecord`, and a bundler keeps a module whole.

## What moves

| Name | 2.32.0 module | 2.32.1 module |
| --- | --- | --- |
| `resolveGenericLensFromRecord`, `ResolveGenericLensFromRecordInput` | `equipment/generic-lens-record` | `equipment/generic-lens-from-record` |
| `GENERIC_LENS_RECORD_RANGES` | `equipment/generic-lens-record-check` | `equipment/generic-lens-record-ranges` (re-exported by the check) |

`generic-lens-record.js` no longer imports the check. The root exports each generic lens name from the module that defines it
(`src/index.ts`); `generic-lens-catalogue.js` keeps re-exporting the same names. Only the root is the package's contract
(`package.json` `exports`), so no import path a user can name changes.

## Evidence

- `test/generic-lens-record.test.ts`, "the by-id path apart from the lens record check (#968)": a rolldown build with code splitting
  from `src/index.ts` of a page that imports `resolveGenericLensById`, `GENERIC_LENS_CATALOGUE` and `GENERIC_LENS_RECORD_RANGES`
  and lazily imports a chunk that uses `parseGenericLensRecord` and `resolveGenericLensFromRecord`. No chunk the page loads holds
  the check's text; the lazy chunk does. The test fails on 2.32.0's modules (`page.js` holds the check) and passes on 2.32.1's.
- `test/capture-bundle.test.ts`: the capture worker's shape is the same; the opt-in kit lists the new ranges module beside the check.

## Sizes

The fast worker row measures 340,357 B gzip (2.32.0: 340,355 B). The 2 B come from the version string: with
`ENGINE_API_VERSION = "2.32.0"` the same tree measures 340,355 B. The maintainer raised the limit to the measured row on
December 19, 2026. The on-demand, exact grid, kernels and display view rows are unchanged.

## Release gates

1. **GitHub CI** on the exact commit that is tagged (the `main` commit that merges this record). Tag it only when its CI is green.
2. **The maintainer's explicit approval** to tag `v2.32.1` (AGENTS.md rule 3).

## Remaining release checklist

- [x] Version surfaces aligned at 2.32.1 (`npm run release:prepare -- 2.32.1`). Root exports 2,161.
- [ ] Green CI on this pull request, then on `main` after merge.
- [ ] The maintainer's approval to tag `v2.32.1`.
- [ ] The `v2.32.1` tag on the `main` commit that merges this record.
- [ ] After publication: npm version, dist-tag, integrity and provenance verified; GitHub release notes published; publication
      dates updated in `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/DEVELOPERS.md` and this record.
