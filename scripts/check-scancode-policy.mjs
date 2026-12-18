// SPDX-License-Identifier: Apache-2.0

// Licence and copyright policy over a ScanCode Toolkit JSON report.
//
// Usage: node scripts/check-scancode-policy.mjs <scancode.json>
//
// The report must come from ScanCode Toolkit 32.5.0 run with --license and
// --copyright (see docs/DEVELOPERS.md, "Licence and copyright scan"). Policy:
//
// - every detected licence (detections and low-confidence clues) must be
//   Apache-2.0;
// - every copyright holder must be Shackelford Creative, LLC or Photivra
//   contributors;
// - no file may have a scan error.
//
// Anything else fails unless the exact file and finding are on the allowlists
// below. An entry names one file and one licence expression (or one holder),
// so a new licence or holder in an allowlisted file still fails. Every entry
// gives its reason. Adding or widening an entry needs the maintainer's approval
// in the pull request. An entry whose file is scanned but no longer has that finding
// also fails, so the lists stay current.

import { readFile } from "node:fs/promises";
import { argv, stdout } from "node:process";
import process from "node:process";

const EXPECTED_TOOL_VERSION = "32.5.0";
const ALLOWED_LICENSE = "Apache-2.0";
const ALLOWED_HOLDERS = new Set(["Shackelford Creative, LLC", "Photivra contributors"]);

const CASTLE = "castleCSF model material under its MIT notice, recorded in THIRD_PARTY.md (Print contrast numerical model material)";
const LICENCE_NAMES_IN_DOCS = "names licences of third-party material in prose (licence review); no licence text is included";
const LOCK_METADATA = "npm dependency licence metadata; dependency licences are gated by scripts/check-license-policy.mjs";
const COLOR_PATCH_SOURCES = "attribution of the reference colors' sRGB hex values in docs/COLOR_PATCHES.md (Result table), recorded in THIRD_PARTY.md (Distinctness check); names the sources' licences, no licence text";
const OWN_ALLOWLIST = "this script's allowlist names this key as data; no licence text";
const SITE_FONT = "Inter typeface for the documentation site (#669; OFL-1.1, since 2026-11-21), recorded in THIRD_PARTY.md (Documentation site)";
const SITE_PREFLIGHT = "Tailwind CSS's compiled preflight (tailwindcss 4.3.5, MIT) embedded in the site's design screens (2.31.0, #851), recorded in THIRD_PARTY.md (Documentation site)";
const SITE_LOCK = "the documentation site's npm dependency licence metadata (#669); checked by scripts/check-license-policy.mjs site/package-lock.json";
/**
 * 2.22.0: the dual licence of jxl-oxide-wasm (#598, a devDependency, chosen licence Apache-2.0) and of c2pa-rs (#165, read for
 * interoperability facts only), as ScanCode reports it.
 */
const DUAL_MIT_APACHE = ["MIT", "Apache-2.0"].join(" OR ");
const DUAL_IN_DOCS = `${LICENCE_NAMES_IN_DOCS} (2.22.0: jxl-oxide-wasm, chosen licence Apache-2.0, and c2pa-rs; THIRD_PARTY.md)`;

/** Keys that ScanCode detects in this script's own allowlist strings (scan of this file). */
const OWN_KEYS = [
  "Apache-2.0 OR MIT", "BSD-2-Clause", "BSD-3-Clause", "BlueOak-1.0.0", "CC-BY-4.0", "CC-BY-ND-3.0",
  "CC-BY-SA-3.0", "CC-BY-SA-4.0", "CC0-1.0", "CDDL-1.0", "GFDL-1.1-or-later", "GPL-1.0-or-later", "ISC", "JSON",
  "LGPL-2.1-only", "LicenseRef-scancode-other-copyleft", "LicenseRef-scancode-proprietary-license",
  "LicenseRef-scancode-public-domain", "LicenseRef-scancode-unknown-license-reference", "MIT", "MPL-2.0", "PSF-2.0",
  "LicenseRef-scancode-generic-cla",
  // 2.22.0: found on the dual-licence constant below.
  "MIT OR Apache-2.0",
  // 2.28.0: the documentation site's entries and the gate-test entries below (#669, #703).
  "OFL-1.1", "0BSD", "GPL-3.0-only", "LGPL-3.0-only", "Unlicense", "LLVM-exception"
];

/** File plus licence expression (SPDX form as ScanCode reports it). */
const LICENSE_ALLOWLIST = [
  // castleCSF (MIT): notice, licence copy, adapter, generator and its evidence/docs.
  { path: "NOTICE", license: "MIT", reason: `${CASTLE}; NOTICE retains the required MIT notice` },
  { path: "docs/licenses/castleCSF-MIT.txt", license: "MIT", reason: `${CASTLE}; exact upstream licence copy` },
  { path: "src/output/print-contrast-reference.ts", license: "MIT", reason: `${CASTLE}; adapter source keeps the notice reference` },
  { path: "test/fixtures/print-detail/generate_contrast_reference.py", license: "MIT", reason: `${CASTLE}; reference generator keeps the notice reference` },
  { path: "docs/PRINT_CONTRAST_REFERENCE.md", license: "MIT", reason: `${CASTLE}; model protocol states the licence` },
  { path: "docs/PRINT_195_196_REVIEW.md", license: "MIT", reason: `${CASTLE}; review links the licence copy` },
  { path: "docs/PRINT_196_ENGINE_ACCEPTANCE.md", license: "MIT", reason: `${CASTLE}; acceptance record states the licence` },
  { path: "docs/api/output-print-contrast-reference.md", license: "MIT", reason: `${CASTLE}; generated API page from the adapter's JSDoc` },
  { path: "docs/validation/print-196-candidate-evidence.json", license: "MIT", reason: `${CASTLE}; evidence record field "license"` },

  // Developer Certificate of Origin.
  { path: "DCO", license: "LicenseRef-scancode-dco-1.1", reason: "verbatim Developer Certificate of Origin 1.1 used for sign-off" },
  { path: "CONTRIBUTING.md", license: "LicenseRef-scancode-free-unknown", reason: "clue on the DCO sign-off paragraph; no licence text" },

  // Contributor licence agreement policy (CONTRIBUTING.md, "Licensing of contributions"): the policy names the
  // agreement and "other licence terms"; the CLA text itself is not in the repository yet.
  { path: "CONTRIBUTING.md", license: "LicenseRef-scancode-generic-cla", reason: "names the contributor licence agreement rule; no agreement text" },
  { path: "CONTRIBUTING.md", license: "LicenseRef-scancode-unknown", reason: "clue on \"other licence terms as well as Apache-2.0\" in the policy; no licence text" },
  { path: "AGENTS.md", license: "LicenseRef-scancode-generic-cla", reason: "names the contributor licence agreement rule; no agreement text" },
  { path: "README.md", license: "LicenseRef-scancode-generic-cla", reason: "names the contributor licence agreement rule; no agreement text" },

  // Licence names mentioned in documentation and comments.
  { path: "README.md", license: "LicenseRef-scancode-unknown-license-reference", reason: "\"See LICENSE\" link to the project's Apache-2.0 licence" },
  { path: "CHANGELOG.md", license: "CC-BY-4.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "CHANGELOG.md", license: "MIT", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "Apache-2.0 OR MIT", reason: LICENCE_NAMES_IN_DOCS },
  // 2.32.0 (#897, #961): the Rust toolchain's licence named where the kernels' build is set up; nothing of Rust is copied there.
  { path: "rust-toolchain.toml", license: "MIT OR Apache-2.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/DEVELOPERS.md", license: "MIT OR Apache-2.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "BSD-2-Clause", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "BSD-3-Clause", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "CC-BY-ND-3.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "CC-BY-SA-3.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "CC-BY-SA-4.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "CDDL-1.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "GPL-1.0-or-later", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "LGPL-2.1-only", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "LicenseRef-scancode-other-copyleft", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "LicenseRef-scancode-proprietary-license", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "LicenseRef-scancode-public-domain", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "LicenseRef-scancode-unknown-license-reference", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "MIT", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "MIT AND BSD-2-Clause", reason: LICENCE_NAMES_IN_DOCS },
  { path: "THIRD_PARTY.md", license: "MPL-2.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/COLOR_PATCHES.md", license: "BSD-3-Clause", reason: COLOR_PATCH_SOURCES },
  { path: "docs/COLOR_PATCHES.md", license: "CC-BY-SA-4.0", reason: COLOR_PATCH_SOURCES },
  { path: "docs/COLOR_PATCHES.md", license: "CC0-1.0", reason: COLOR_PATCH_SOURCES },
  { path: "docs/COLOR_PATCHES.md", license: "LicenseRef-scancode-public-domain", reason: COLOR_PATCH_SOURCES },
  { path: "docs/COLOR_PATCHES.md", license: "LicenseRef-scancode-unknown-license-reference", reason: COLOR_PATCH_SOURCES },
  { path: "THIRD_PARTY.md", license: "CC0-1.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/COLORIMETRY.md", license: "CC-BY-ND-3.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/COLORIMETRY.md", license: "CC-BY-SA-4.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/COLORIMETRY.md", license: "LicenseRef-scancode-other-copyleft", reason: `${LICENCE_NAMES_IN_DOCS} ("ShareAlike")` },
  { path: "docs/COLORIMETRY.md", license: "LicenseRef-scancode-proprietary-license", reason: `${LICENCE_NAMES_IN_DOCS} (free-source note)` },
  { path: "docs/RELEASE_2_0_0.md", license: "BSD-2-Clause", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "BSD-3-Clause", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "CC-BY-4.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "CC-BY-ND-3.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "CC-BY-SA-4.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "LicenseRef-scancode-other-copyleft", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "LicenseRef-scancode-public-domain", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "LicenseRef-scancode-unknown-license-reference", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "MPL-2.0", reason: LICENCE_NAMES_IN_DOCS },
  { path: "docs/RELEASE_2_0_0.md", license: "PSF-2.0", reason: "false positive: the words \"PSF\" and \"2.0\" (point-spread function, release 2.0)" },
  { path: "docs/RELEASE_2_20_0.md", license: "BSD-2-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_20_0.md", license: "BSD-3-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_20_0.md", license: "MPL-2.0", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_21_0.md", license: "BSD-2-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_21_0.md", license: "BSD-3-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_21_0.md", license: "MPL-2.0", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_22_0.md", license: "BSD-2-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_22_0.md", license: "BSD-3-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_22_0.md", license: "MPL-2.0", reason: `${LICENCE_NAMES_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "docs/RELEASE_2_22_0.md", license: DUAL_MIT_APACHE, reason: `${DUAL_IN_DOCS} (the check:licenses dependency counts)` },
  { path: "CHANGELOG.md", license: DUAL_MIT_APACHE, reason: DUAL_IN_DOCS },
  { path: "THIRD_PARTY.md", license: DUAL_MIT_APACHE, reason: DUAL_IN_DOCS },
  { path: "docs/IMPORT_AND_PNG.md", license: DUAL_MIT_APACHE, reason: DUAL_IN_DOCS },
  { path: "src/capture/jpeg-xl-tiles.ts", license: DUAL_MIT_APACHE, reason: `${DUAL_IN_DOCS}; a comment names the decoder package's licence, nothing is bundled` },
  { path: "test/dng-import-phone.test.ts", license: DUAL_MIT_APACHE, reason: `${DUAL_IN_DOCS}; a comment names the test decoder's licence` },
  { path: "CHANGELOG.md", license: "CC-BY-SA-3.0", reason: `${LICENCE_NAMES_IN_DOCS} (#581: the CIE data used only at fit time, and the method's code not used)` },
  { path: "docs/IMAGE_PLANE.md", license: "CC-BY-SA-4.0", reason: `${LICENCE_NAMES_IN_DOCS} (#581: the CIE data used only at fit time, and the method's MATLAB code not used; THIRD_PARTY.md)` },
  { path: "scripts/fit-image-plane-lattice.mjs", license: "CC-BY-SA-4.0", reason: `${LICENCE_NAMES_IN_DOCS} (#581's offline fit script, repository-only: the CIE data it reads and the code it does not use; THIRD_PARTY.md)` },
  { path: "docs/PRINT_PLANNING.md", license: "GFDL-1.1-or-later", reason: `${LICENCE_NAMES_IN_DOCS} (the free licence of a cited textbook, Grinstead & Snell)` },
  { path: "docs/USAGE.md", license: "CC-BY-SA-4.0", reason: `${LICENCE_NAMES_IN_DOCS} (CIE datasets are caller-supplied)` },
  { path: "docs/PROVENANCE.md", license: "LicenseRef-scancode-unknown-license-reference", reason: "reuse-rights rules name licence categories; no licence text" },
  { path: "docs/PROVENANCE.md", license: "LicenseRef-scancode-public-domain", reason: "reuse-rights rules name licence categories; no licence text" },
  { path: "docs/PROVENANCE.md", license: "LicenseRef-scancode-proprietary-license", reason: "reuse-rights rules name licence categories; no licence text" },
  { path: "docs/licenses/adobe-dng-patent-license-record.txt", license: "LicenseRef-scancode-proprietary-license", reason: "Adobe DNG patent licence retrieval record (summary, not a copy); see THIRD_PARTY.md" },
  { path: "docs/licenses/adobe-dng-patent-license-record.txt", license: "LicenseRef-scancode-warranty-disclaimer", reason: "Adobe DNG patent licence retrieval record (summary, not a copy); see THIRD_PARTY.md" },
  { path: "scripts/fit-cie-1931-cmf.mjs", license: "CC-BY-SA-4.0", reason: "names the CIE dataset licence; the table is fetched at fit time only and never stored" },
  { path: "src/color/color-matching-functions.ts", license: "CC-BY-SA-4.0", reason: "comment explains the CIE tables are not bundled because of this licence" },
  { path: "src/color/illuminants.ts", license: "CC-BY-SA-4.0", reason: "comment explains the CIE basis is not bundled because of this licence" },
  { path: "src/sensor/stochastic-seed.ts", license: "LicenseRef-scancode-public-domain", reason: "comment cites MurmurHash3 as public domain; no code copied" },
  { path: "test/sensor-raw-noise-independence.test.ts", license: "LicenseRef-scancode-public-domain", reason: "comment cites MurmurHash3 as public domain; no code copied" },
  { path: "src/optics/complex-pupil-psf.ts", license: "PSF-2.0", reason: "false positive: the identifier \"psf\" next to a \"2.0\" version string" },

  // Test data that exercises licence labels.
  { path: "test/print-detail.test.ts", license: "CC0-1.0", reason: "licence label used as test data for provenance validation" },
  { path: "test/sensor-architecture.test.ts", license: "CC-BY-4.0", reason: "licence label used as test data for provenance validation" },
  { path: "test/sensor-architecture.test.ts", license: "CC0-1.0", reason: "licence label used as test data for provenance validation" },

  // Dependency metadata and the dependency licence gate.
  { path: "package-lock.json", license: "BSD-2-Clause", reason: LOCK_METADATA },
  { path: "package-lock.json", license: "BSD-3-Clause", reason: LOCK_METADATA },
  { path: "package-lock.json", license: "BlueOak-1.0.0", reason: LOCK_METADATA },
  { path: "package-lock.json", license: "ISC", reason: LOCK_METADATA },
  { path: "package-lock.json", license: "MIT", reason: LOCK_METADATA },
  { path: "package-lock.json", license: "MPL-2.0", reason: LOCK_METADATA },
  { path: "package-lock.json", license: DUAL_MIT_APACHE, reason: LOCK_METADATA },
  { path: "scripts/check-license-policy.mjs", license: "Apache-2.0 OR MIT", reason: "dependency licence gate lists the allowed keys" },
  { path: "scripts/check-license-policy.mjs", license: "MIT AND BSD-2-Clause", reason: "dependency licence gate lists the allowed keys" },
  { path: "scripts/check-license-policy.mjs", license: "BSD-3-Clause", reason: "dependency licence gate lists the allowed keys" },
  { path: "scripts/check-license-policy.mjs", license: "MPL-2.0", reason: "dependency licence gate lists the allowed keys" },
  { path: "scripts/check-license-policy.mjs", license: "0BSD", reason: "dependency licence gate lists 0BSD as allowed for development dependencies only (2.28.0, #669)" },

  // The documentation site (#669), as the pinned scan of the 2.28.0 tree reports it.
  { path: "site/assets/fonts/OFL.txt", license: "OFL-1.1", reason: `${SITE_FONT}; exact licence copy that accompanies the font files` },
  { path: "THIRD_PARTY.md", license: "OFL-1.1", reason: `${LICENCE_NAMES_IN_DOCS} (${SITE_FONT})` },
  { path: "THIRD_PARTY.md", license: "0BSD", reason: `${LICENCE_NAMES_IN_DOCS} (the site tools' dependency licences)` },
  { path: "CHANGELOG.md", license: "0BSD", reason: `${LICENCE_NAMES_IN_DOCS} (2.28.0: the site tools' development-only licence)` },
  { path: "docs/design/engine-site.md", license: "OFL-1.1", reason: `${LICENCE_NAMES_IN_DOCS} (the site design names the typeface's licence)` },
  { path: "docs/design/engine-site.md", license: "JSON", reason: "false positive: a table row about the site's structured data (\"license\" pointing to the SPDX page of the project's licence)" },
  // 2.29.0 (#757, site development dependency highlight.js 11.12.0, recorded in THIRD_PARTY.md): files that name its licence.
  { path: "site/lib/highlight.mjs", license: "BSD-3-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the comment naming highlight.js's licence; no highlight.js code in the file)` },
  { path: "docs/design/engine-site.md", license: "BSD-3-Clause", reason: `${LICENCE_NAMES_IN_DOCS} (the site design names highlight.js's licence)` },
  { path: "site/lib/templates.mjs", license: "LicenseRef-scancode-unknown", reason: "false positive: the footer template's copyright and licence-name placeholders" },
  // 2.31.0 (#851): the design screens of the site's changes, each with Tailwind's compiled stylesheet inline (its MIT header).
  { path: "docs/design/screens/site-231-figure-after.html", license: "MIT", reason: SITE_PREFLIGHT },
  { path: "docs/design/screens/site-231-figure-before.html", license: "MIT", reason: SITE_PREFLIGHT },
  { path: "docs/design/screens/site-231-names-after.html", license: "MIT", reason: SITE_PREFLIGHT },
  { path: "docs/design/screens/site-231-names-before.html", license: "MIT", reason: SITE_PREFLIGHT },
  { path: "docs/design/screens/site-231-tables-after.html", license: "MIT", reason: SITE_PREFLIGHT },
  { path: "docs/design/screens/site-231-tables-before.html", license: "MIT", reason: SITE_PREFLIGHT },
  { path: "docs/design/screens/site-231-weight-after.html", license: "MIT", reason: SITE_PREFLIGHT },
  { path: "docs/design/screens/site-231-weight-before.html", license: "MIT", reason: SITE_PREFLIGHT },
  // 2.31.0 (#848): a benchmark record stores its script's source as a JSON string.
  { path: "docs/benchmarks/2026-12-10-layered-capture-region-2.29.0-2.30.0-2.31.0.json", license: "LicenseRef-scancode-unknown-spdx", reason: "false positive: the stored benchmark script's own SPDX header inside a JSON string" },
  ...["BSD-2-Clause", "BSD-3-Clause", "BlueOak-1.0.0", "ISC", "MIT", "MPL-2.0", "0BSD", "CC0-1.0"]
    .map((license) => ({ path: "site/package-lock.json", license, reason: SITE_LOCK })),

  // The dependency licence gate's own tests (#703, ci-11): licence identifiers and SPDX expressions as test data.
  ...["GPL-3.0-only", "LGPL-3.0-only", "MPL-2.0", "0BSD", "CC0-1.0", "Unlicense", "LLVM-exception", "MIT", "LicenseRef-scancode-unknown-spdx"]
    .map((license) => ({ path: "scripts/test-gates.mjs", license, reason: "licence identifiers used as test data for the dependency licence gate (ci-11, #703)" })),
  // The copyright-year gate's tests (#815): the Apache-2.0 template's "[name of copyright owner]" line as test data.
  { path: "scripts/test-gates.mjs", license: "LicenseRef-scancode-unknown-license-reference", reason: "the Apache-2.0 template copyright line used as test data for the copyright-year gate (#815)" },

  // This script: its allowlist data names these keys.
  ...OWN_KEYS.map((license) => ({ path: "scripts/check-scancode-policy.mjs", license, reason: OWN_ALLOWLIST }))
];

/** File plus copyright holder as ScanCode reports it. */
const HOLDER_ALLOWLIST = [
  { path: "site/assets/fonts/OFL.txt", holder: "The Inter Project", reason: SITE_FONT },
  { path: "DCO", holder: "The Linux Foundation and its contributors", reason: "verbatim Developer Certificate of Origin 1.1" },
  { path: "NOTICE", holder: "Graphics and Displays group - University of Cambridge", reason: CASTLE },
  { path: "THIRD_PARTY.md", holder: "Graphics and Displays group - University of Cambridge", reason: CASTLE },
  { path: "docs/licenses/castleCSF-MIT.txt", holder: "Graphics and Displays group - University of Cambridge", reason: CASTLE },
  { path: "src/output/print-contrast-reference.ts", holder: "Graphics and Displays group - University of Cambridge", reason: CASTLE },
  { path: "test/fixtures/print-detail/generate_contrast_reference.py", holder: "Graphics and Displays group - University of Cambridge", reason: CASTLE },
  { path: "docs/PRINT_CONTRAST_REFERENCE.md", holder: "Graphics and Displays group, University of Cambridge. Keep", reason: CASTLE },
  { path: "THIRD_PARTY.md", holder: "ReportLab Inc", reason: "records the copyright holder of an offline PDF test-artifact tool (ReportLab/pypdf); the tool is not distributed" },
  { path: "THIRD_PARTY.md", holder: "Mathieu Fenniak", reason: "records the copyright holder of an offline PDF test-artifact tool (ReportLab/pypdf); the tool is not distributed" },
  { path: "THIRD_PARTY.md", holder: "Ashish Kulkarni and Steve Witham", reason: "records the copyright holder of an offline PDF test-artifact tool (ReportLab/pypdf); the tool is not distributed" },
  { path: "docs/COLOR_PATCHES.md", holder: "Colour Developers", reason: COLOR_PATCH_SOURCES },
  { path: "docs/RELEASE_2_0_0.md", holder: "work Wyant & Creath Rump", reason: "false positive: prose about a copyrighted textbook that is cited, not copied" },
  { path: "scripts/test-gates.mjs", holder: "Someone Else", reason: "a third-party notice line used as test data for the copyright-year gate (#815)" },
  { path: "scripts/test-gates.mjs", holder: "u20132027 Shackelford Creative, LLC", reason: "false positive: the gate's expected 2026\u20132027 line, read through its escape (#815)" }
];

function fail(message) {
  process.stderr.write(`ScanCode policy failed: ${message}\n`);
  process.exit(1);
}

const reportPath = argv[2];
if (reportPath === undefined) {
  fail("usage: node scripts/check-scancode-policy.mjs <scancode.json>");
}

let report;
try {
  report = JSON.parse(await readFile(reportPath, "utf8"));
} catch (error) {
  fail(`cannot read ${reportPath}: ${error instanceof Error ? error.message : String(error)}`);
}

const header = Array.isArray(report?.headers) ? report.headers[0] : undefined;
if (header === undefined || !Array.isArray(report.files)) {
  fail("the report has no ScanCode headers or files");
}
if (header.tool_version !== EXPECTED_TOOL_VERSION) {
  fail(`expected ScanCode Toolkit ${EXPECTED_TOOL_VERSION}, got ${String(header.tool_version)}`);
}
const options = header.options ?? {};
if (options["--license"] !== true || options["--copyright"] !== true) {
  fail("the scan must be run with --license and --copyright");
}
if (options["--full-root"] === true) {
  fail("scan without --full-root");
}
const stripRoot = options["--strip-root"] === true;

/** Repository-relative path: ScanCode prefixes the input directory name unless --strip-root is set. */
function repositoryPath(scanPath) {
  if (stripRoot) {
    return scanPath;
  }
  const slash = scanPath.indexOf("/");
  return slash === -1 ? scanPath : scanPath.slice(slash + 1);
}

const licenseFindings = [];
const holderFindings = [];
const scanErrors = [];
let fileCount = 0;
const scannedPaths = new Set();

for (const entry of report.files) {
  if (entry?.type !== "file") {
    continue;
  }
  fileCount += 1;
  const path = repositoryPath(String(entry.path));
  scannedPaths.add(path);

  for (const error of entry.scan_errors ?? []) {
    scanErrors.push(`${path}: ${String(error).split("\n")[0]}`);
  }

  const matches = [
    ...(entry.license_detections ?? []).flatMap((detection) => detection.matches ?? []),
    ...(entry.license_clues ?? [])
  ];
  for (const match of matches) {
    const license = match.license_expression_spdx ?? match.license_expression;
    if (license !== ALLOWED_LICENSE) {
      licenseFindings.push({ path, license: String(license), line: match.start_line });
    }
  }

  const holders = entry.holders ?? [];
  for (const record of holders) {
    // A holder at the end of a sentence ("… Shackelford Creative, LLC.", the site's footer) is the same holder.
    if (!ALLOWED_HOLDERS.has(String(record.holder).replace(/\.$/u, ""))) {
      holderFindings.push({ path, holder: String(record.holder), line: record.start_line });
    }
  }
  // A copyright statement with no detected holder is checked on its text.
  for (const statement of entry.copyrights ?? []) {
    const hasHolder = holders.some((record) => record.start_line >= statement.start_line && record.start_line <= statement.end_line);
    const text = String(statement.copyright);
    if (!hasHolder && ![...ALLOWED_HOLDERS].some((name) => text.includes(name))) {
      holderFindings.push({ path, holder: text, line: statement.start_line });
    }
  }
}

if (fileCount === 0) {
  fail("the report lists no files");
}

const usedLicenseEntries = new Set();
const usedHolderEntries = new Set();
const violations = [];

for (const finding of licenseFindings) {
  const index = LICENSE_ALLOWLIST.findIndex((item) => item.path === finding.path && item.license === finding.license);
  if (index === -1) {
    violations.push(`${finding.path}:${finding.line}: licence ${finding.license} is not Apache-2.0 and is not allowlisted`);
  } else {
    usedLicenseEntries.add(index);
  }
}
for (const finding of holderFindings) {
  const index = HOLDER_ALLOWLIST.findIndex((item) => item.path === finding.path && item.holder === finding.holder);
  if (index === -1) {
    violations.push(`${finding.path}:${finding.line}: copyright holder "${finding.holder}" is not allowed and is not allowlisted`);
  } else {
    usedHolderEntries.add(index);
  }
}
for (const error of scanErrors) {
  violations.push(`scan error in ${error}`);
}
// An entry whose file is in the scan but no longer has that finding is stale and
// fails. An entry whose file is not in the scan (an older or partial scan) only
// warns.
const absentEntries = [];
function checkUnused(list, used, describe) {
  list.forEach((item, index) => {
    if (used.has(index)) {
      return;
    }
    if (scannedPaths.has(item.path)) {
      violations.push(`stale allowlist entry: ${item.path} ${describe(item)} no longer matches; remove it`);
    } else {
      absentEntries.push(`${item.path} ${describe(item)}`);
    }
  });
}
checkUnused(LICENSE_ALLOWLIST, usedLicenseEntries, (item) => `licence ${item.license}`);
checkUnused(HOLDER_ALLOWLIST, usedHolderEntries, (item) => `holder "${item.holder}"`);

if (violations.length > 0) {
  fail(["", ...violations.map((violation) => `- ${violation}`)].join("\n"));
}

if (absentEntries.length > 0) {
  const lines = absentEntries.map((item) => `- ${item}`).join("\n");
  stdout.write(`Warning: ${absentEntries.length} allowlist entries name files that are not in this scan:\n${lines}\n`);
}
stdout.write(
  `ScanCode policy passed: ${fileCount} files; ${licenseFindings.length} licence and ${holderFindings.length} copyright findings, all on the reviewed allowlists (${LICENSE_ALLOWLIST.length} licence and ${HOLDER_ALLOWLIST.length} holder entries).\n`
);
