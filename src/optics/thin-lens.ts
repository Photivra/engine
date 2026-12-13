// SPDX-License-Identifier: Apache-2.0

/**
 * Gaussian thin-lens image distance: 1/f = 1/s + 1/v, where f is the focal length, s the object
 * distance and v the image distance.
 *
 * This is a paraxial (small-angle) ideal-lens model. It does not model real-lens focus breathing,
 * pupil magnification, principal-plane movement or aberrations.
 * @see docs/PHYSICS_FOUNDATION.md for the equations, units, coordinate conventions, known blockers
 * and support limits.
 */

import {
  assertFiniteNumbers,
  calculatedResult,
  type CalculationResult
} from "../core/calculation-result.js";
import {
  InvalidScientificInputError,
  requirePositiveFinite
} from "../core/validation.js";
import { requireInputKeys } from "../core/record-validation.js";

export interface CalculateThinLensImageDistanceInput {
  /** Lens focal length in millimetres. */
  focalLengthMm: number;
  /** Object/focus-plane distance from the lens principal plane in metres. */
  objectDistanceM: number;
}

export interface ThinLensImageDistance {
  /** Image/sensor-plane distance from the lens principal plane in millimetres. */
  imageDistanceMm: number;
  /** Absolute paraxial magnification at the supplied object distance. */
  magnification: number;
  /**
   * Image-distance scale relative to the infinity-focus approximation f.
   * Values approach 1 as object distance becomes large.
   */
  infinityProjectionScale: number;
}

/**
 * Calculates Gaussian thin-lens image distance:
 *
 * 1/f = 1/s + 1/v
 *
 * where f is focal length, s is object distance, and v is image distance.
 *
 * This is a paraxial (small-angle) ideal-lens model. It does not model
 * real-lens focus breathing, pupil magnification, principal-plane movement
 * or aberrations.
 */
export function calculateThinLensImageDistance(
  input: CalculateThinLensImageDistanceInput
): CalculationResult<ThinLensImageDistance> {
  requireInputKeys(input, "calculateThinLensImageDistance", ["focalLengthMm", "objectDistanceM"]);
  requirePositiveFinite("focalLengthMm", input.focalLengthMm);
  requirePositiveFinite("objectDistanceM", input.objectDistanceM);

  const objectDistanceMm = input.objectDistanceM * 1000;
  if (objectDistanceMm <= input.focalLengthMm) {
    throw new InvalidScientificInputError(
      "objectDistanceM must place the object plane beyond the focal length."
    );
  }

  const imageDistanceMm =
    (input.focalLengthMm * objectDistanceMm) /
    (objectDistanceMm - input.focalLengthMm);

  return calculatedResult(
    {
      imageDistanceMm,
      magnification: imageDistanceMm / objectDistanceMm,
      infinityProjectionScale: imageDistanceMm / input.focalLengthMm
    },
    "gaussian-thin-lens-image-distance",
    "1.0.0",
    [
      "Paraxial Gaussian thin-lens model",
      "Distances are measured from ideal principal planes",
      "Real-lens focus breathing and pupil magnification are not modeled"
    ]
  );
}

/**
 * @internal The magnification of {@link calculateThinLensImageDistance} for a focal length (mm) and object distance (m), with that
 * function's checks and refusals and without its result envelope (test/imaging-area-crop-factor.test.ts compares the two).
 */
export function thinLensMagnification(focalLengthMm: number, objectDistanceM: number): number {
  requirePositiveFinite("focalLengthMm", focalLengthMm);
  requirePositiveFinite("objectDistanceM", objectDistanceM);
  const objectDistanceMm = objectDistanceM * 1000;
  if (objectDistanceMm <= focalLengthMm) throw new InvalidScientificInputError("objectDistanceM must place the object plane beyond the focal length.");
  const imageDistanceMm = (focalLengthMm * objectDistanceMm) / (objectDistanceMm - focalLengthMm);
  const value = { imageDistanceMm, magnification: imageDistanceMm / objectDistanceMm, infinityProjectionScale: imageDistanceMm / focalLengthMm };
  assertFiniteNumbers(value, "value", new WeakSet<object>());
  return value.magnification;
}
