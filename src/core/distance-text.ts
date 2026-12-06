// SPDX-License-Identifier: Apache-2.0

/**
 * From 2.30.0 (#820): one form for a distance in a text a person may read (an error message or an assumption's explanation).
 * Under 1 m, whole millimeters and "mm" (tenths of a millimeter under 10 mm); from 1 m, meters and "m" with three significant
 * figures; from 100 m, whole meters. Never centimeters. Option names and API values stay in meters. The layered preset's printed
 * card labels (#813) use the same split. Judged on the rounded value, so 999.6 mm reads "1.00 m" and 99.95 m reads "100 m" (and a value
 * whose millimeters round to 1000 never reads "0.999 m"). For a distance that is finite and not negative, as every caller's is.
 */
export function formatDistance(meters: number): string {
  const tenths = Math.round(meters * 1e4) / 10, mm = Math.round(meters * 1000);
  return tenths < 10 ? tenths.toFixed(1) + " mm" : mm < 1000 ? mm + " mm" : (meters < 99.95 ? Math.max(meters, 1).toPrecision(3) : Math.round(meters)) + " m";
}

/**
 * From 2.30.0 (#820): an error that states a distance carries it as data in `details`, so a caller can word the message in its own
 * units: the option (or input) the distance belongs to, its value and, where the message states one, the limit it broke, in meters.
 */
export interface DistanceErrorDetails {
  /** The option or input name, as the message names it (for example `"lens.focusDistanceM"`). */
  option: string;
  /** The distance the message states for that option, in meters. */
  valueM: number;
  /** The limit the message states, in meters, where it states one. */
  limitM?: number;
}
