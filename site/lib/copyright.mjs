// SPDX-License-Identifier: Apache-2.0
// The year range of the site's footer notice (#815): one source for the footer and the structured data. The range runs from the first year
// to the build date's year in UTC, so a rebuild in a new year (the scheduled January 1 run of pages.yml) moves it on
// without a code change or a version bump.
import process from "node:process";

/** The year the copyright was first asserted; NOTICE's first year must equal it (readSources checks). */
export const FIRST_COPYRIGHT_YEAR = 2026;

/**
 * The build date: `SITE_BUILD_DATE` (an ISO 8601 date or date-time) when set, so two builds of one run agree, else now.
 * @param {string | undefined} value
 * @returns {Date}
 */
export function buildDate(value = process.env.SITE_BUILD_DATE) {
  if (value === undefined || value === "") return new Date();
  const date = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2}))?$/u.test(value) ? new Date(value) : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) throw new Error(`SITE_BUILD_DATE: ${JSON.stringify(value)} is not an ISO 8601 date`);
  return date;
}

/**
 * The years for a build date: "2026" in the first year, "2026–2027" (en dash) after it.
 * @param {Date} date The build date; its year is taken in UTC.
 * @returns {{ first: number, last: number, text: string }}
 */
export function copyrightYears(date) {
  const last = date.getUTCFullYear();
  if (!Number.isInteger(last) || last < FIRST_COPYRIGHT_YEAR) {
    throw new Error(`The build date's year (${last}) is before the first copyright year, ${FIRST_COPYRIGHT_YEAR}`);
  }
  const text = last === FIRST_COPYRIGHT_YEAR ? String(FIRST_COPYRIGHT_YEAR) : `${FIRST_COPYRIGHT_YEAR}–${last}`;
  return { first: FIRST_COPYRIGHT_YEAR, last, text };
}
