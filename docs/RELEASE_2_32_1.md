# 2.32.1 release

> **Published December 19, 2026 (04:31 UTC).** The `v2.32.1` tag is on `ee0fd68` (`main` after #970); npm publishing ran
> from the tag ([Publication](#publication)).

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
- [x] Green CI on this pull request, then on `main` after merge: #970's CI
  ([run 50436334955](https://github.com/Photivra/engine/actions/runs/50436334955)) on `3c6691c`, whose tree is `ee0fd68`'s,
  and `main`'s runs on `ee0fd68` ([Publication](#publication)).
- [x] The maintainer's approval to tag `v2.32.1` (AGENTS.md rule 3), December 19, 2026.
- [x] The `v2.32.1` tag on the `main` commit that merges this record (`ee0fd68`).
- [x] After publication:
  - [x] npm version, dist-tag, integrity and provenance verified;
  - [x] GitHub release notes published;
  - [x] publication dates updated in `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/DEVELOPERS.md` and this record.

## Publication

| Fact | Value |
| --- | --- |
| Tag | `v2.32.1` (annotated, `4a710cd`) → `ee0fd68` (#970 on `main`). #970's head `3c6691c` has the same tree as `ee0fd68`; its CI ([run 50436334955](https://github.com/Photivra/engine/actions/runs/50436334955)), native performance ([50436334951](https://github.com/Photivra/engine/actions/runs/50436334951)) and Pages ([50436334978](https://github.com/Photivra/engine/actions/runs/50436334978)) runs passed on attempt 1. `main` on `ee0fd68`: CI [50439261161](https://github.com/Photivra/engine/actions/runs/50439261161) (every Node.js line's four full test parts, #956), WebGPU [50439261466](https://github.com/Photivra/engine/actions/runs/50439261466), Pages [50439261219](https://github.com/Photivra/engine/actions/runs/50439261219) and native performance [50439261107](https://github.com/Photivra/engine/actions/runs/50439261107), each passed on attempt 1 |
| Publish workflow | [Publish npm run 50442859522](https://github.com/Photivra/engine/actions/runs/50442859522), attempt 1 (started 04:22:12 UTC): the `WebGPU conformance proofs` job, `verify`, the twelve `lines` parts, the ten coverage shards and the coverage gate passed; the publish step ran 04:27:00 to 04:27:09 UTC |
| npm | `@photivra/engine@2.32.1`, dist-tag `latest`, registry time 04:31:19 UTC, December 19, 2026 |
| Integrity | `sha512-bTo7PWPFehh0J1Kle3KYidXpimkVW4yU8osn7a8PnrflqIG6AYmSXM5dk1AOxX+T2dD52ZQa/Y9aZ2FcWQaLQQ==` (shasum `1a90f5a8cc82577eaa780509ecdd6d4a7f4a01df`, 1,410 files) |
| Provenance | SLSA provenance v1 attestation, listed by the registry for `@photivra/engine@2.32.1` |
| GitHub release | [`v2.32.1`](https://github.com/Photivra/engine/releases/tag/v2.32.1), "@photivra/engine 2.32.1", the changelog's summary of 2.32.1, published 05:13:51 UTC |
| Documentation site | The Pages run after the publish ([50443334680](https://github.com/Photivra/engine/actions/runs/50443334680)) built, checked and deployed the site |
