// SPDX-License-Identifier: Apache-2.0
/**
 * #670: hash locks of the batch-figure benchmark set (`scripts/lib/figure-batch-cases.mjs`), both flags (`fast: false`, which batch
 * figure renders use, and the default), recorded at `main` 99782e7 (2.27.0) before any 2.28.0 source change. Each case renders its
 * `lock`: a small region of the figure's real request (a few display pixels of its first file, or 32 × 32 real pixels of its 100 %
 * detail), so the locks cover the benchmark's own requests at test cost.
 *
 * Three records per case and flag, split as #697 splits the display-view locks:
 * - `samples`: SHA-256 of `image.samples` only. A change that claims "samples unchanged" leaves every samples lock untouched.
 * - `internals`: SHA-256 of the float64 expected values and noise standard deviations (a view) or the RAW codes (a capture); these
 *   move with rounding and may be re-recorded with a change whose samples hold.
 * - work counts: `sampleCount`, `siteEvaluations`, `sceneLookups` (a view) or `providerEvaluationCount` (a capture), so a change of the
 *   work is seen apart from a change of the time.
 *
 * Architectures (docs/NUMERICAL_CORRECTNESS.md, "Test hash locks and platforms"; test/helpers/architecture-hash-locks.ts). The locks
 * are the x64 values; on arm64 a lock whose bytes differ there is checked against its recorded arm64 value. Recorded on Apple
 * silicon with `node scripts/benchmark-figure-batch.mjs locks` against a build of 99782e7: arm64 with Node 26.13.1 (the same on
 * 22.13.0 and 24.19.0), x64 with x64 Node 24.1.0 under Rosetta 2, which reproduces the six x64 locks of test/display-view.test.ts
 * on the same build. Every samples digest is the same on both; 28 internals digests differ (one-ulp Math results, #508), and the
 * layered scene's `sceneLookups` differs (its occlusion test reads Math results: 143,056 on x64, 135,540 on arm64; samples equal).
 * Linux x64 CI confirms the x64 values; macOS arm64 runs this file only where a workflow lists it.
 *
 * To record or re-record on another architecture: on that machine, `npm ci && npm run build`, then
 * `node scripts/benchmark-figure-batch.mjs locks > locks.json` (or `locks <case ids>`); its `locks[id][flag]` holds `samples`,
 * `internals` and `work`. On x64 the values replace LOCKS and WORK; on arm64 each value that differs from the x64 one goes into
 * ARM64_FIGURE_LOCKS (keyed by the x64 digest) or ARM64_WORK. Re-record only with a change that names the moved locks.
 *
 * Re-recorded in 2.28.0 step 5 (arm64 and x64 Node 24.1.0 under Rosetta 2; CHANGELOG.md, "Output changes"): #670 win 1, the
 * `fast: false` internals of 11 cases and the `fast: false` sceneLookups of dof-near-s1 and dof-near-s4 (no samples lock moved);
 * #732, the default flag's samples, internals and work of 11 cases and detail-noise's work; #674, the internals of catalogue-768
 * and catalogue-corrected, both flags (their samples hold). Re-recorded with #685's offset expansion (its fast method and the
 * default flag): the default flag's internals and work of catalogue-768 and catalogue-corrected (sceneLookups 6,560 → 11,968
 * and 15,608 → 20,956; samples hold).
 *
 * Re-recorded at the 2.30.0 integration (arm64 Node 26.13.1 and x64 Node 24.1.0 under Rosetta 2, one build; CHANGELOG.md, "Output and
 * behavior changes"): #808, catalogue-corrected's default flag (samples, internals and work): its samples are now the exact method's,
 * bit for bit; the exact flag holds. #813 and #816, layered-tabletop, both flags (the preset's depth labels print their unit and its
 * cards a border); its sceneLookups are now 139,908 on both architectures, so ARM64_WORK is empty. #791, the work of detail-noise,
 * detail-star-f8, detail-star-f22 and detail-perceptual-png (eight tabulated verification sites instead of four; samples and
 * internals hold).
 *
 * Re-recorded for #861 (2.31.0, x64, the same on Node 22.23.5 and Node 24.22.3): the internals of catalogue-768 and catalogue-corrected,
 * both flags. Cause: the catalogue lens's a⁴ and a³ (a = 1.2 / 1.4) are products, so its spherical coefficient (and the W040 of its
 * bokeh) is 1 ulp from before; samples and work hold. No arm64 value was keyed by the four earlier digests.
 *
 * Re-recorded for #899 (2.32.0, x64): the sceneLookups of dof-near-s1 (198,096 → 187,912) and dof-near-s4 (203,992 → 195,416),
 * both flags. The pre-integrated fill keeps each window column's last lattice row, so a row the window above looked up is not
 * looked up again (a lattice point's material is a function of the point alone); samples and internals hold.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as engine from "../src/index.ts";
import { renderPreparedDisplayViewWithInternals } from "../src/facade/simulate-display-view.ts";
import { FIGURE_CASES, FIGURE_FLAGS, figureCase, figureRequest, figureLockDigests } from "../scripts/lib/figure-batch-cases.mjs";
import { ARM64, hashLockOnThisArchitecture } from "./helpers/architecture-hash-locks.ts";
import { scaledTimeout } from "./helpers/test-timeout.ts";

const deps = { engine, renderWithInternals: renderPreparedDisplayViewWithInternals, createHash };

/** x64 locks: per case and flag, [samples, internals]. */
const LOCKS = {
  "frame-768": {
    exact: ["280aa356273db5dcf8432179d88a1762577bf31b7a5c2f70fc801bcddd31e4b7", "7fc7b4e869387286156f77ab8098c36653901f7006033c63c664fc308bf6eb57"],
    default: ["8a82631e40fcd69432e274aeb2882eab991239bd67e4820749953c36f5a9083f", "bff0b31798f520cb845177d9640365b7dba513ec9298337af299323ab54a4e4f"]
  },
  "frame-1536": {
    exact: ["d0f63a65ba020f4cac273b4fffa83e0eb9386ee994b4859dea796ac390f011bb", "c716f3f5f9d7767737943dee37096095d8e88a76fcce630f2c01fb9a713e93ed"],
    default: ["692b6f0677f88806f6929ba8f5ce86632d3a4098b253a7cd2d8b9c87e37b71f3", "cb7c9980bc4d098d3be5c8b8ee71d28e39178dfc65ab4358ce657dfa1a1b5fc7"]
  },
  "tele-200": {
    exact: ["67dfb71cc07d2c4769877bd424830467e308a59b47b775ae50435de671c828fd", "5023f820e2ef945932e8ba9bc35702b8268b97e594900ed0e127cc091d154dfa"],
    default: ["a70e926a4654ae2cd173da6113d5ddc4eac1a384951f1627945f812f0a90f955", "f0204b81b225e5d5f2c8c993eda20dba0be8b57c67d40f29c6381af63176d1c3"]
  },
  "wide-24": {
    exact: ["9b9ef555d5e2ee8236b5ff6870f4cc0a6fff7cf577ca75040bb7b792f6f709a5", "708cb48b19236c61231c9b884942baf60aa7bd25c97deb6b5887d50262479837"],
    default: ["1cf5054e9f5d81d1bd3816a6511d7d36d950a561bef5d483e688a58becbbfc79", "11b48335d32861714fdcb471c472a5a7802f2f9ddbaef71f04e4a6e3925aaedc"]
  },
  "sensor-phone": {
    exact: ["2b8363c008ff0849bd566436283571d585f0233da8e85e9bcee55cac0aa6ef2b", "6e62e521ee878c13f7bac958636e1ca2c5355e1e63fae67b5fc4a959ebe9b98d"],
    default: ["e3972fcbe74dea48b89692fb0fff951594a4091acf41aaa372d207c726a1e03d", "aca452a3123dd73af45a7ba3771eaebb68a738507d0374a35bce0d4c96e6c989"]
  },
  "dof-near-s1": {
    exact: ["581168542f9c956c9ab46551a9c3e520b1170d77bb286e73512072a9ac70bfc7", "92621d43d4aa8b09f56baa827c8cb881c55f707b2d3cfb095d67692dc7dae6f2"],
    default: ["581168542f9c956c9ab46551a9c3e520b1170d77bb286e73512072a9ac70bfc7", "92621d43d4aa8b09f56baa827c8cb881c55f707b2d3cfb095d67692dc7dae6f2"]
  },
  "dof-near-s4": {
    exact: ["f7c717ea14f996745811bd886d0eb5d6a5f12fb76b9d6d16f49d0db6edcb3255", "d7fe985bdad43fea6dd34830e5253f02ca3d3f0e41925b644822d79fff97a338"],
    default: ["f7c717ea14f996745811bd886d0eb5d6a5f12fb76b9d6d16f49d0db6edcb3255", "d7fe985bdad43fea6dd34830e5253f02ca3d3f0e41925b644822d79fff97a338"]
  },
  "bokeh-s1": {
    exact: ["1fc6cd2578016511e2b3f773d423c518e8a9f88f59df76a69100c615b9e8858e", "2ac6204b8275f0c0b8845b869b3eb0fe52ec67a3406d8b2e6657ae3596fa3af0"],
    default: ["1fc6cd2578016511e2b3f773d423c518e8a9f88f59df76a69100c615b9e8858e", "2ac6204b8275f0c0b8845b869b3eb0fe52ec67a3406d8b2e6657ae3596fa3af0"]
  },
  "motion-yaw": {
    exact: ["f593e09f8619341f4fcb5b0f183d7674e3e76c765afc93787a248a15f03c050b", "29fe92587f4b7315e9568b68a60637a14095b2c27d5e858ea541d818d3c45cf8"],
    default: ["f593e09f8619341f4fcb5b0f183d7674e3e76c765afc93787a248a15f03c050b", "c648db9cced46548c715ffbc303eec90401a4d9cc8885840beccaef03a4b8929"]
  },
  "detail-subject-motion": {
    exact: ["020211d3ba4a29b57b216a6a0340194ff2179ac366b05ca2fcb974798dc01206", "f4a1ef9296e69c13a42d74ef2f0191d392e4d7e0d43349a4ea5c1a2945e80279"],
    default: ["ee0dd08c25671038fff0bd0ec5a7152958cf2ec59e69d9fe7119f1d214e23eea", "8253b5091d9d5df22401bfe6c809a391499d5db7bc1ffc6a2b7945e5013fa6eb"]
  },
  "noise-iso-frame": {
    exact: ["6d23ee082e67c0003cbe1875a1c925b6bc208fb502b6f49899e1af1985753d42", "aeeb1566a38d6bb48215c7ea2c40c02dbb757c60321a6cd1cbae97d8ffe78b58"],
    default: ["24374648369937d109f77f12b2bb4929b4cb83063fc82f07af4614aa2faf358f", "361386510eeacd4f3c6dc4b04ca99140c27f9b9251bf8c7104056b9e639c3825"]
  },
  "detail-noise": {
    exact: ["b99bc1a913ea735058f79cf75e91444a3aae1109cf4082a7ca87512ac06ea447", "1b402ef79d8c41ab7dac0a43946e237861d800916583326f6c5721c22bba4076"],
    default: ["b99bc1a913ea735058f79cf75e91444a3aae1109cf4082a7ca87512ac06ea447", "1b402ef79d8c41ab7dac0a43946e237861d800916583326f6c5721c22bba4076"]
  },
  "dr-recover-push": {
    exact: ["91191c17a24c2a9cef8c0fd1d3663e29cf50f5d12a0527ca54c344235a8c1c9a", "934d635a71eb9ca789c042e2bdfe7f1a7119640ff3a8c91029880e0639b08bc2"],
    default: ["aba077f41e49ea80c72ea753a40ea25bc7f90efb87b40ec1ea3b75469f91056a", "427eebcb0aa2b697114c1db258bd3832b4f11c5163fd31141b831fca36446b41"]
  },
  "catalogue-768": {
    exact: ["6d72fb415bec63419cb88135f3bf8da986d070bb52bca2ffc2cb4a0f2df4417f", "2a4ba176a8a22df7bc8d590a9543eaed3a690d3fcdf6ff143afd9d82b05d6120"],
    default: ["4c414da1f8db24afad4b2c7f8aa4752af9374266baa9ef079e94256d4cbcc844", "0087cca8d6da86ab592183c50c712c0be2eb9fdf0a28253e992b782d3d414589"]
  },
  "catalogue-corrected": {
    exact: ["3c784393f5c6b83bfcd7a80cdb8b62f6c705db4323b12af23d358cfa1b9d8dea", "db6d4493bc1c5a4354e0386d1a309a3df6bf95a34baf7247decc7d334a2f2b08"],
    default: ["3c784393f5c6b83bfcd7a80cdb8b62f6c705db4323b12af23d358cfa1b9d8dea", "84f8c7696c5673dc86b914d3e4bd6ff8880358bc61030a5dbb96b86f57d95c30"] // #808 (2.30.0)
  },
  "detail-star-f8": {
    exact: ["aea8fb398cba7a1a0ad8ce5ef4f3a3d08d767129a4bd889710a04941144a29a0", "719823d483c64ebaf14d1ab0ee1257bff140be64d917fd6c0708fa28b961b9b0"],
    default: ["df3655d51c627fd8d499551ec0ab31ce3762244ca0fa3aceea929e681f940a11", "958deb01a828139793f99de4210a19f20dea8c289fcff05c9fd04bcdaab92dc0"]
  },
  "detail-star-f22": {
    exact: ["0a3111d51fecd2dd3e6607e10b1eddef4d3877c5a9a0db624cbd19daa519a3a7", "febac25acee12af87588dbcd05e34d3845a8ddd4584f608a15a06ee47ce8cc19"],
    default: ["c62f3794c3cb6148dac235758743902bf0346ea6e987e659b42ebaa86dad8305", "753e9046270a1f67d962a978f365c6e2e02f1d6a7c9be6d67696d20e835813f7"]
  },
  "layered-tabletop": { // #813, #816 (2.30.0)
    exact: ["e20fb4381c9c880c32ff340174d5fc8d582e77b9f968a0579c8146aa4aab2618", "484709cdc03e6cba20f30338779ce8d71155d22f693eaf08c901bd2132808bfa"],
    default: ["e20fb4381c9c880c32ff340174d5fc8d582e77b9f968a0579c8146aa4aab2618", "484709cdc03e6cba20f30338779ce8d71155d22f693eaf08c901bd2132808bfa"]
  },
  "mixed-light": {
    exact: ["359c0f5b072b6629e424045b39941847f03594d37c32f87c705267c6b8cdaec6", "a71a1f5f2c120f5fcbb42c5415572acddc3a6b19192a4956bee7e5495acb1ca4"],
    default: ["a892fc8f234be5287b794cf1cc77f2fa1926f7e7499b07c827474b82933e70be", "1cf03bb0c1d12ae1304430734b5598d1fc84030b613c469e05b3bc1e656dc5c6"]
  },
  "detail-perceptual-png": {
    exact: ["72cd5ee7fedde806ccec85aa27a547ee97719e0d8165a31e046ca595b23ad228", "45338da623cc65c45ebe1d6070d709e95837f8a98a44fb271d203e90d0d722ab"],
    default: ["72cd5ee7fedde806ccec85aa27a547ee97719e0d8165a31e046ca595b23ad228", "45338da623cc65c45ebe1d6070d709e95837f8a98a44fb271d203e90d0d722ab"]
  },
  "rolling-yaw": {
    exact: ["9eabf3083ace4d5cf7e7a2b5c7aa7bd4470096cc27379fe2184ba7715ce4bfe2", "2f5a921fbdc63900178980034256d7364961cc981e899499b3a8969bfbd73648"],
    default: ["f0dfe5863d05f48b00d521cc3635960b8923d15fbce6a42058e3a3eed9459aec", "4e944ac33c384f3761fd1582bcbb491bb467835a811a2e839ccffcb61cf359d9"]
  },
  "sensor-aps-c": {
    exact: ["133c0abd1e06e8104077a128fd6eef89497de20223481178991449070774f6df", "76eeaa2c98e6e16910bd8fe8207cf2f0039b59677664c4d7f99a49de8043e005"],
    default: ["ad2c4a94bebc31627b7c6a029db72ca1b6e0e72328135bc582da834f0be5f6c7", "17010453e7c863eee3c620ba278ec7530b7ecd00670796c0dde8eef9d1d4e535"]
  }
};
/** x64 work counts: [sampleCount, siteEvaluations, sceneLookups] of a view, [providerEvaluationCount] of a capture. */
const WORK = {
  "frame-768": { exact: [1536, 41540, 256048], default: [1536, 41540, 216160] },
  "frame-1536": { exact: [1560, 42072, 104508], default: [1560, 42072, 83708] },
  "tele-200": { exact: [1536, 41540, 256048], default: [1536, 41540, 216160] },
  "wide-24": { exact: [1536, 41540, 256048], default: [1536, 41540, 216160] },
  "sensor-phone": { exact: [1536, 41616, 199056], default: [1536, 41616, 165480] },
  "dof-near-s1": { exact: [96, 2588, 187912], default: [96, 2588, 187912] },
  "dof-near-s4": { exact: [1536, 41540, 195416], default: [1536, 41540, 195416] },
  "bokeh-s1": { exact: [96, 2588, 381304], default: [96, 2588, 381304] },
  "motion-yaw": { exact: [1536, 41540, 1930353], default: [1536, 41540, 965488] },
  "detail-subject-motion": { exact: [103680], default: [51840] },
  "noise-iso-frame": { exact: [1536, 41540, 256048], default: [1536, 41540, 216160] },
  "detail-noise": { exact: [39216], default: [27168] }, // #791 (2.30.0)
  "dr-recover-push": { exact: [1536, 41540, 256048], default: [1536, 41540, 216160] },
  "catalogue-768": { exact: [384, 10324, 7541], default: [24, 648, 11968] },
  "catalogue-corrected": { exact: [4608, 124416, 23468], default: [288, 7776, 28404] }, // #808 (2.30.0)
  "detail-star-f8": { exact: [18000], default: [15584] }, // #791 (2.30.0)
  "detail-star-f22": { exact: [39216], default: [27168] }, // #791 (2.30.0)
  "layered-tabletop": { exact: [1536, 41540, 139908], default: [1536, 41540, 139908] }, // #813, #816 (2.30.0)
  "mixed-light": { exact: [1536, 41540, 5115032], default: [1536, 41540, 4317272] },
  "detail-perceptual-png": { exact: [18000], default: [18000] }, // #791 (2.30.0)
  "rolling-yaw": { exact: [1536, 41540, 125411], default: [1536, 41540, 63019] },
  "sensor-aps-c": { exact: [1536, 41500, 262140], default: [1536, 41500, 221652] }
};
/** arm64 digests that differ from their x64 lock, keyed by the x64 lock. #942 (2.32.0): re-recorded on Linux arm64 (Node 26.15.1 under QEMU user-mode emulation; it reproduced main's arm64 locks first). */
const ARM64_FIGURE_LOCKS = {
  "7fc7b4e869387286156f77ab8098c36653901f7006033c63c664fc308bf6eb57": "c95115adecd0de3aeedefcd34a96cfa92ae79737d6b5d71eec834ac04f7eb790",
  "bff0b31798f520cb845177d9640365b7dba513ec9298337af299323ab54a4e4f": "4fe14cea74b5b3964d9352640ce2bb87fb0ac2b1f8548494648d9e93e605f4d8",
  "c716f3f5f9d7767737943dee37096095d8e88a76fcce630f2c01fb9a713e93ed": "893545dd03d33aca386fa414cae40647b370bb9a0ce4439583c912094aff546c",
  "cb7c9980bc4d098d3be5c8b8ee71d28e39178dfc65ab4358ce657dfa1a1b5fc7": "a8795ba5562691b48263c20b04afa3d7a7e84370431c8503bfe18d1ee86c8bc9",
  "5023f820e2ef945932e8ba9bc35702b8268b97e594900ed0e127cc091d154dfa": "da1c5883f56a2b1b77d8e7827b876214d6e3c978bb7e7f6ef48708b196821881",
  "f0204b81b225e5d5f2c8c993eda20dba0be8b57c67d40f29c6381af63176d1c3": "dcd9b540df920f6165b23d987256470840e961d5f746a64f99cf51c0de3b1399",
  "708cb48b19236c61231c9b884942baf60aa7bd25c97deb6b5887d50262479837": "52a7d455645d34fe318e73efe79540ac3b0c0ebab16e9862168ab23495988908",
  "11b48335d32861714fdcb471c472a5a7802f2f9ddbaef71f04e4a6e3925aaedc": "913dde9609622b55ab2e72968d36dbf62656bc3550a83bc502c5ed082ef4a789",
  "6e62e521ee878c13f7bac958636e1ca2c5355e1e63fae67b5fc4a959ebe9b98d": "699281e76460789bc197f6ac7550109844282dcccf23e42002f8bfc157753b4d",
  "aca452a3123dd73af45a7ba3771eaebb68a738507d0374a35bce0d4c96e6c989": "040f8e1a3e75893dbc889ce5ad0ce311b635c3c4969e716df755008a5acb97da",
  "92621d43d4aa8b09f56baa827c8cb881c55f707b2d3cfb095d67692dc7dae6f2": "b1c7588205be1bf7d90d14969f46b33c61189ee4dffc339ecc17ba11f7e016ab",
  "d7fe985bdad43fea6dd34830e5253f02ca3d3f0e41925b644822d79fff97a338": "62d7c4fd75962e7d0467cc0938640173af258928814318792d0c226b98b0fab4",
  "2ac6204b8275f0c0b8845b869b3eb0fe52ec67a3406d8b2e6657ae3596fa3af0": "4a81c255f3b0d498c2abd512777e7626e34819ed97d696585729ce0ed7c26c8c",
  "aeeb1566a38d6bb48215c7ea2c40c02dbb757c60321a6cd1cbae97d8ffe78b58": "bd88f4342fc4323c21e3a36f26917aff4dfa8a2fc16149e74e069c62edccced1",
  "361386510eeacd4f3c6dc4b04ca99140c27f9b9251bf8c7104056b9e639c3825": "cc027b8f77d024b6aa7378d3263272e3bcb79319f01357f2d30a2f768fac1411",
  "934d635a71eb9ca789c042e2bdfe7f1a7119640ff3a8c91029880e0639b08bc2": "b55e919a6de94768be8f32f41eeaa87f3845da6e753e76ca5f9ace28160ac4e9",
  "427eebcb0aa2b697114c1db258bd3832b4f11c5163fd31141b831fca36446b41": "019422c92b6cad96d6f57b0b4af92df2328ab0d9abbd5f372b212b5dd746c973",
  "484709cdc03e6cba20f30338779ce8d71155d22f693eaf08c901bd2132808bfa": "c38203fb1ff9c7825b3f41d02e70fd28c79768e8b4d6efc65e36c9cc7391550a",
  "a71a1f5f2c120f5fcbb42c5415572acddc3a6b19192a4956bee7e5495acb1ca4": "9073cfffeaa328fc641a18d6ad5e03c42ad8e4ed0f652605707dd03809f1f8c2",
  "1cf03bb0c1d12ae1304430734b5598d1fc84030b613c469e05b3bc1e656dc5c6": "7263fe870e37cd62fbb2dbe59a72c4f9b0e028e049e736bb4a06c0b8895a6e37",
  "76eeaa2c98e6e16910bd8fe8207cf2f0039b59677664c4d7f99a49de8043e005": "a9375828f09aa42675dd98d7cc5239ba329fef375f17b72ce405791fce12f2f5",
  "17010453e7c863eee3c620ba278ec7530b7ecd00670796c0dde8eef9d1d4e535": "922e9d1cd4e1dcbff9a68847e4cea3a913bc586c87c11dc90c7106b81f7b4d36"
};
/** arm64 work counts that differ from the x64 ones. */
const ARM64_WORK = {};

const workArray = (work) => Object.values(work);

describe("batch-figure hash locks (#670)", () => {
  it("locks every case of the benchmark set, both flags", () => {
    expect(Object.keys(LOCKS)).toEqual(FIGURE_CASES.map((c) => c.id));
    expect(Object.keys(WORK)).toEqual(FIGURE_CASES.map((c) => c.id));
    expect(FIGURE_FLAGS).toEqual(["exact", "default"]);
    expect(FIGURE_CASES.filter((c) => c.added).map((c) => c.id)).toHaveLength(5);
    expect(new Set(FIGURE_CASES.map((c) => c.id)).size).toBe(22);
  });

  for (const c of FIGURE_CASES) {
    it(`${c.id}: samples, internals and work counts, fast: false and default`, async () => {
      for (const flag of FIGURE_FLAGS) {
        const digests = await figureLockDigests(deps, c, flag), [samples, internals] = LOCKS[c.id][flag];
        expect(digests.samples, `${flag} samples`).toBe(hashLockOnThisArchitecture(samples, ARM64_FIGURE_LOCKS));
        expect(digests.internals, `${flag} internals`).toBe(hashLockOnThisArchitecture(internals, ARM64_FIGURE_LOCKS));
        expect(workArray(digests.work), `${flag} work`).toEqual((ARM64 ? ARM64_WORK[c.id]?.[flag] : undefined) ?? WORK[c.id][flag]);
      }
    }, scaledTimeout(60_000));
  }

  // Bands are the unit of a batch (the #670 worker recipe): a region joined from row bands equals the region in one piece, through
  // one prepared view, for an in-focus frame, a defocused frame and a catalogue lens, both flags.
  it("joins row bands to the one-piece region: frame-768, dof-near-s1, catalogue-768", async () => {
    for (const [id, width, height, bands] of [["frame-768", 16, 6, [2, 3]], ["dof-near-s1", 16, 6, [2, 3]], ["catalogue-768", 12, 4, [1, 2]]]) {
      const c = figureCase(id), { x, y } = c.lock.region, file = { width: c.lock.width, height: c.lock.height, samplesPerAxis: c.lock.samplesPerAxis };
      for (const flag of FIGURE_FLAGS) {
        const prepared = await engine.prepareDisplayView(await figureRequest(engine, c, flag), { gpu: "off" });
        const one = (await prepared.render({ ...file, region: { x, y, width, height } })).image.samples;
        for (const rows of bands) {
          const joined = [];
          for (let y0 = y; y0 < y + height; y0 += rows) joined.push(...(await prepared.render({ ...file, region: { x, y: y0, width, height: Math.min(rows, y + height - y0) } })).image.samples);
          expect(joined, `${id} ${flag}, bands of ${rows} rows`).toEqual(Array.from(one));
        }
      }
    }
  }, scaledTimeout(120_000));
});
