// SPDX-License-Identifier: Apache-2.0

/**
 * Conventional 35 mm-equivalent focal length, from the physical focal length and the diagonal of the
 * active capture area.
 *
 * The physical focal length is not changed. It stays the optical input for projection and
 * depth-of-field calculations. Focus distance and later digital or output crops are deliberately left
 * out of this conventional equivalence.
 * @see docs/PHYSICS_FOUNDATION.md for the equations, units, coordinate conventions, known blockers
 * and support limits.
 */

import {
  assertFiniteNumbers,
  calculatedResult,
  type CalculationResult
} from "../core/calculation-result.js";
import { requirePositiveFinite } from "../core/validation.js";
import {
  calculateImagingAreaMetrics,
  imagingAreaCropFactor35Mm,
  type SensorImagingArea
} from "../sensor/sensor-geometry.js";
import { requireInputKeys } from "../core/record-validation.js";

export interface CalculateEquivalentFocalLength35MmInput {
  /** Physical optical focal length in millimetres. */
  focalLengthMm: number;
  /** Effective physical active-capture imaging area. */
  activeImagingArea: SensorImagingArea;
}

export interface EquivalentFocalLength35Mm {
  /** Physical optical focal length supplied by the caller. */
  actualFocalLengthMm: number;
  /** Conventional diagonal-based 35 mm-equivalent focal length. */
  equivalentFocalLength35Mm: number;
  /** Diagonal crop factor of the active physical capture area. */
  cropFactor35Mm: number;
  /** Physical active-capture diagonal in millimetres. */
  activeImagingAreaDiagonalMm: number;
  /** Declares the equivalence convention used by this result. */
  basis: "diagonal";
}

/**
 * @internal The `equivalentFocalLength35Mm` of {@link calculateEquivalentFocalLength35Mm} for a focal length and an imaging area's
 * width and height in millimetres, with that function's checks and refusals (the focal length, each side, then a non-finite
 * diagonal, aspect ratio, crop factor or equivalent focal length) and without its result envelope, so that a bundle with only this
 * leaves the envelope's assumption texts out (test/imaging-area-crop-factor.test.ts compares the two).
 */
export function equivalentFocalLength35MmOf(focalLengthMm: number, widthMm: number, heightMm: number): number {
  requirePositiveFinite("focalLengthMm", focalLengthMm);
  const equivalentFocalLength35Mm = focalLengthMm * imagingAreaCropFactor35Mm(widthMm, heightMm);
  assertFiniteNumbers(equivalentFocalLength35Mm, "value.equivalentFocalLength35Mm", new WeakSet<object>());
  return equivalentFocalLength35Mm;
}

/**
 * Calculates the conventional 35 mm-equivalent focal length from the physical
 * focal length and the diagonal of the active capture area.
 *
 * The physical focal length is not changed. It stays the optical input for
 * projection and depth-of-field calculations. Focus distance and later digital
 * or output crops are deliberately left out of this conventional equivalence.
 *
 * @param input Physical focal length and active physical capture area.
 * @returns Actual and diagonal-based 35 mm-equivalent focal lengths.
 */
export function calculateEquivalentFocalLength35Mm(
  input: CalculateEquivalentFocalLength35MmInput
): CalculationResult<EquivalentFocalLength35Mm> {
  requireInputKeys(input, "calculateEquivalentFocalLength35Mm", ["focalLengthMm", "activeImagingArea"]);
  requirePositiveFinite("focalLengthMm", input.focalLengthMm);

  const imagingAreaMetrics = calculateImagingAreaMetrics(
    input.activeImagingArea
  ).value;

  return calculatedResult(
    {
      actualFocalLengthMm: input.focalLengthMm,
      equivalentFocalLength35Mm:
        input.focalLengthMm * imagingAreaMetrics.cropFactor35Mm,
      cropFactor35Mm: imagingAreaMetrics.cropFactor35Mm,
      activeImagingAreaDiagonalMm: imagingAreaMetrics.diagonalMm,
      basis: "diagonal"
    },
    "35mm-equivalent-focal-length",
    "1.0.0",
    [
      "35 mm reference frame is 36 × 24 mm and equivalence is diagonal-based.",
      "Actual focal length remains the physical optical focal length.",
      "Focus distance is excluded from conventional 35 mm-equivalent focal length.",
      "Digital/output cropping and output resolution are excluded; they must be described separately as output framing."
    ]
  );
}
