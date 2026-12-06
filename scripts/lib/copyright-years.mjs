// SPDX-License-Identifier: Apache-2.0
// The package's copyright lines (#815): NOTICE's second line and the LICENSE appendix line carry the range from the
// first year to the release year. The package is not rebuilt yearly, so `npm run release:prepare` writes the range and
// docs:check fails when NOTICE's last year is not the year of the release in CHANGELOG.md.

/** The year the copyright was first asserted (site/lib/copyright.mjs holds the same year for the site's footer). */
export const FIRST_COPYRIGHT_YEAR = 2026;
export const COPYRIGHT_HOLDER = "Shackelford Creative, LLC";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * "2026" in the first year, "2026–2027" (en dash) after it.
 * @param {number} year
 */
export function copyrightRange(year) {
  if (!Number.isInteger(year) || year < FIRST_COPYRIGHT_YEAR) throw new Error(`The year ${year} is before the first copyright year, ${FIRST_COPYRIGHT_YEAR}`);
  return year === FIRST_COPYRIGHT_YEAR ? String(year) : `${FIRST_COPYRIGHT_YEAR}–${year}`;
}

/** NOTICE's second line and the LICENSE appendix line (after its three-space indent). */
const NOTICE_LINE = /^Copyright (\d{4})(?:–(\d{4}))? (.+)$/u;
const LICENSE_LINE = /^ {3}Copyright (?:\[yyyy\] \[name of copyright owner\]|(\d{4})(?:–(\d{4}))? (.+))$/mu;

/**
 * The year of `version`'s section in CHANGELOG.md: its publication date, or the preparation date of an unreleased
 * section ("## 2.30.0 — unreleased (prepared December 6, 2026)"). Null when the section has no such date.
 * @param {string} changelog
 * @param {string} version
 */
export function releaseYear(changelog, version) {
  const heading = changelog.split("\n").find((line) => line.startsWith(`## ${version} `));
  const date = heading?.match(new RegExp(`(?:published|prepared) (?:${MONTHS.join("|")}) \\d{1,2}, (\\d{4})`, "u"));
  return date ? Number(date[1]) : null;
}

/**
 * Rewrites NOTICE's second line and the LICENSE appendix line to the range ending at `year`.
 * @param {{ notice: string, license: string }} files
 * @param {number} year
 */
export function withCopyrightYears({ notice, license }, year) {
  const line = `Copyright ${copyrightRange(year)} ${COPYRIGHT_HOLDER}`;
  const lines = notice.split("\n");
  if (!NOTICE_LINE.test(lines[1] ?? "")) throw new Error("NOTICE: line 2 is not \"Copyright <years> <holder>\"; update scripts/lib/copyright-years.mjs");
  lines[1] = line;
  if (!LICENSE_LINE.test(license)) throw new Error("LICENSE: no appendix \"Copyright\" line; update scripts/lib/copyright-years.mjs");
  return { notice: lines.join("\n"), license: license.replace(LICENSE_LINE, `   ${line}`) };
}

/**
 * Problems with the package's copyright lines for a release in `year`: each line must read
 * "Copyright <first year>[–<year>] Shackelford Creative, LLC" with `year` as its last year.
 * @param {{ notice: string, license: string }} files
 * @param {number} year
 * @returns {string[]}
 */
export function copyrightYearViolations({ notice, license }, year) {
  const expected = `Copyright ${copyrightRange(year)} ${COPYRIGHT_HOLDER}`;
  const violations = [];
  const noticeLine = notice.split("\n")[1] ?? "";
  if (noticeLine !== expected) violations.push(`NOTICE line 2 reads "${noticeLine}"; the release year is ${year}, so it should read "${expected}" (npm run release:prepare -- <version> writes it, also when run again for the current version)`);
  const licenseLine = license.match(LICENSE_LINE)?.[0].trim() ?? "(none)";
  if (licenseLine !== expected) violations.push(`The LICENSE appendix line reads "${licenseLine}"; it should read "${expected}" (npm run release:prepare -- <version> writes it, also when run again for the current version)`);
  return violations;
}
