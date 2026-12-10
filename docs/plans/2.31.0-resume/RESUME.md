# 2.31.0 build: state at pause (December 10, 2026)

Development of 2.31.0 is paused. This file and the issues in milestone 2.31.0 hold
everything needed to resume. The plan is `docs/plans/2.31.0.md` on this branch.

## How the work runs

- Claude Fable plans and reviews; Claude Opus builds (#858). No code reaches CI until
  Fable approves it (`VERDICT: APPROVED <sha>`).
- Builders follow `builder-brief.md`; reviewers follow `reviewer-brief.md` (this folder).
  Scratch paths in those briefs (`/tmp/...`, `/home/user/wt/...`) belonged to the paused
  session; use any worktree path.
- Plan rule 16: each group pushes branch `e231-<group>`, which is merged locally into
  `release-2.31.0` with `git merge --no-ff` (no rebase, no group pull requests, no
  `workflow_dispatch`). After each merge: typecheck, lint, the changed tests and
  `test/capture-bundle.test.ts`. One release pull request at the end, squash-merged.
- Plan rule 15: bugs found while building are filed in milestone 2.31.0 and fixed in it.
- Commits are signed off `William Shackelford <william@shackelfordcreative.com>` (owner,
  December 10, 2026).
- Node 24. Never run `npm ci` through a symlinked `node_modules` (#859). Run
  `npm run build` before the site tests (they import `dist/`).

## Branches

| Branch | Head | State |
|---|---|---|
| `release-2.31.0` | 9a6f199 | integration branch, clean |
| `e231-b` | bd311c6 | approved, merged (9c5ec27) |
| `e231-e` | 63a8428, then d51cef3 | approved, merged (0be4685; #868 fix at 9a6f199) |
| `e231-m` | 40a5157 | approved, merged (f39000d) |
| `e231-t` | 172e6d8 | approved, merged (ec787db) |
| `e231-d` | b22a181 | approved, merged (e5688a4) |
| `e231-st` | 3792bec | approved, merged (88d5199) |
| `e231-sp` | f88f297 | approved, merged (0f1c49b) |
| `e231-sl` | 5d77729 | built, **not reviewed, not merged** |

Earlier merges on `release-2.31.0`: 2e5959a (cherry-pick of 47ca4dc, #848),
f7d5ba2 (R0, 130f048), 545a085 (D0, aeed909).

Size rows at 9a6f199 (measured / limit, gzip): fast 338,743 / 338,893 B; on demand
51,962 / 51,980 B (18 B left for #828); export 10,394 / 10,400 B; lens passes
9,778 / 10,200 B.

## Next steps, in order

1. **#861 and #863**: Fable's plan is in `plan-861-863.md` (measured at 545a085). It
   assumed E and M were still open; both are now merged, so the conversion goes on a new
   branch cut from `release-2.31.0` (one group owning the files the plan lists for M and
   E's two `generic-lens-record.ts` sites). Before building, Fable confirms that adaptation,
   finds which import pushes the `calculateDetailLimit` row (10,300 B) over in the combined
   build, and plans the form for `src/optics/zernike-wavefront.ts:195` (`rho ** (n - 2 * k)`,
   RECORDED since #803), which is converted too (owner). The fast row has 150 B of room at
   9a6f199; the conversion adds 25–28 B.
2. **SL (#847)**: run the Lighthouse and start-up series on a quiet machine with
   `sl-bench/lh-series.mjs` (`node lh-series.mjs <before> <after> <1|2|3> 10 lh.jsonl`)
   and `sl-bench/startup.mjs` (`node startup.mjs <before> <after> <4|8|12> 10 su.jsonl`);
   edit the `SITE` path at the top. Smoke runs: 74 before, 76 after, floor 95, so more
   design work may be needed. Then Fable review and merge. SL's section 18 text goes to
   integration.
3. **Wave 2**: cut `e231-b2` from `release-2.31.0` and merge it first (amendment below),
   then L, P, FL, G, Q, C. **Wave 3**: W.
4. **Integration**: every item in `integration-notes.md`, plus the list below.
5. Local full runs (`npm run check`, `coverage`, `build`, `pack:check`, `docs:check`).
6. Mac steps: hardware GPU run, Safari/Chromium screenshots (#853), Safari/Firefox
   checks, manual accessibility pass, forced colors, print preview, quiet-machine
   Lighthouse three-run medians.
7. Fable sign-off on the whole release, one pull request, CI.
8. The owner's separate approval to tag v2.31.0 and publish (AGENTS.md rule 3). Then the
   publication record, branch and worktree cleanup, close #658 and the milestone.

## Plan amendments and rulings (Fable)

- Group B2 (`e231-b2`, cut after wave 1, merges first in wave 2): the duplicated
  `parseRange`, `parseSourcedPositiveNumber`/`parsePositiveFact` and `parseUncertainty`,
  and the refusal fragments in sensor, optics and equipment. Records results on #844.
  Builds the GPU image-plane candidate (at most 102 B) only if #828 does not fit.
  `generic-lens-capture.ts` may take a tuple in C if needed.
- Group L reports the "layered preset exports" row before and after each of #834,
  #830, #831 and #832.
- Rows at 0 B of room can move by 1 B through an import hash.

## Owner decisions (December 10, 2026)

- Approval wording in comments is reworded in 2.31.0, each group in its own files (#846).
- The bug-fix rule goes into engine `AGENTS.md` at integration (engine only; apps in its
  next release, apps #384).
- Sign-off email: william@shackelfordcreative.com from now on.
- #861: fix all integer-power sites in 2.31.0.
- "layered preset exports" row: limit 4,168 B during the build, lowered to the measured
  size at integration (#844).
- #658: budget is the measured on-demand row (51,980 B); close with the release.
- Licence: allowlist the 8 `docs/design/screens/site-231-*.html` pages (Tailwind compiled
  preflight, MIT) in `scripts/check-scancode-policy.mjs`, plus a `THIRD_PARTY.md` line (#851).
- Print styles: plain black on white (#852).

- Catalogue PSF window truncation (up to about 60 % of the light) stays reported, not
  refused; 2.31.0 documents it (#870).
- `src/optics/zernike-wavefront.ts:195` is converted in 2.31.0 with the #861 sites (#861).

## Integration items not in integration-notes.md

- Regenerate the API reference (stale pages: equipment-generic-lens-catalogue,
  equipment-generic-lens-record-check, facade-layered-chart-preset,
  facade-layered-scene-enable, processing-tone-mapping). With it, `docs:check` passed at
  0f1c49b (424 files, 4740 links).
- `src/index.ts`: export `resolveGenericLensById` and `type ResolveGenericLensByIdInput`;
  reword the preset comment.
- Shard weights: `test/layered-capture-sum-tiles.test.ts` 17.9 s;
  `test/generic-lens-by-id.test.ts` about 0.2 s.
- Size rows: add "layered preset exports" and `resolveGenericLensById`; lower limits to
  measured rows; preset chunk limit 822 B.
- `docs/WEBGPU.md:752`: 8,331 B is now 8,302 B / 8,298 B.
- `docs/engine-site.md` section 11 line 400 ("five for /search/") and section 18 (SL).
- `CHANGELOG.md` 2.31.0 with migration entries: #848, #833, #841, #855, #834;
  #828/#832/#840/#868 refusals; #830/#831; #825/#826; message texts including #867;
  #829 float64 last bit; `parseGenericLensRecord` returns a frozen copy; #862; packed docs
  QUICK_START, USAGE, AGENT_GUIDE, llms.txt.
- `npm run release:prepare -- 2.31.0`, `docs/RELEASE_2_31_0.md`, NOTICE/LICENSE years.
- `/releases/2.28.0/` had 48 B of room; re-measure.
- `test/weighted-shard-sequencer.test.ts`: one test file had no weight at 545a085
  (532 files, 531 weights); add the missing weight.
- `test/layered-scene-chart.test.ts` timed out twice under load (#866, group L).
