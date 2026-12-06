// SPDX-License-Identifier: Apache-2.0

/**
 * Error types for invalid input and non-finite results, plus basic numeric input checks.
 * @see docs/API_STYLE.md for equations, coordinate/unit conventions, blockers and support limits.
 */

import type { DistanceErrorDetails } from "./distance-text.js";

/**
 * Error thrown when a public scientific calculation receives invalid input.
 */
export class InvalidScientificInputError extends RangeError {
  readonly code = "INVALID_SCIENTIFIC_INPUT";
  /**
   * 2.30.0 (#820): on an error whose message states a distance, that distance as data (the option, its value and the limit, in
   * meters), so a caller can word the message in its own units; absent on other errors.
   */
  declare readonly details?: DistanceErrorDetails;

  constructor(message: string) {
    super(message);
    this.name = "InvalidScientificInputError";
  }
}

/**
 * Error thrown when a calculation would return a non-finite number (NaN or ±Infinity).
 * Such values cannot be stored in JSON and break downstream consumers.
 */
export class InvalidScientificResultError extends RangeError {
  readonly code = "INVALID_SCIENTIFIC_RESULT";

  constructor(message: string) {
    super(message);
    this.name = "InvalidScientificResultError";
  }
}

/**
 * Requires a finite number greater than zero.
 *
 * @param name Public parameter name.
 * @param value Value to validate.
 */
export function requirePositiveFinite(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new InvalidScientificInputError(
      `${name} must be a finite number greater than zero.`
    );
  }
}

/**
 * Requires a positive safe integer.
 *
 * @param name Public parameter name.
 * @param value Value to validate.
 */
export function requirePositiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new InvalidScientificInputError(
      `${name} must be a positive safe integer.`
    );
  }
}
