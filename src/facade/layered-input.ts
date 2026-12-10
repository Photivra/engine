// SPDX-License-Identifier: Apache-2.0

/**
 * The layered sum's input checks (2.31.0, #844), one copy for the modules of its chunk (each module held its own before). The
 * messages are the ones those modules wrote. The preset (layered-chart-preset.ts), a chunk of its own, keeps its own copy.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";

/** Throws InvalidConfigurationError with the message. */
export const fail = (message: string): never => { throw new InvalidConfigurationError(message); };
/** A finite number from `low` to `high` (above `low` when `openLow`), else a refusal naming `name`. */
export function finite(value: unknown, name: string, low: number, high: number, openLow = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < low || value > high || (openLow && value === low))
    fail(name + " must be a finite number " + (openLow ? "above " : "from ") + low + " to " + high + ".");
  return value as number;
}
/** A plain record whose keys are all in `keys`, else a refusal naming `name` (and the first unknown field). */
export function allow(record: unknown, name: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof record !== "object" || record === null || Array.isArray(record)) fail(name + " must be an object.");
  for (const key of Object.keys(record as object)) if (!keys.includes(key)) fail(name + " has unknown field \"" + key + "\".");
  return record as Record<string, unknown>;
}
