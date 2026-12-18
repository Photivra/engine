// SPDX-License-Identifier: Apache-2.0

/**
 * Subject distance for framing a chart (2.3) and chart coverage at any distance (2.5), with a catalogue lens (#631) or a sensor
 * profile (#636) as well as a thin lens. #646 (2.26.0): the thin-lens framing is in `subject-framing-thin-lens.ts`, which imports
 * neither the catalogue nor the profiles; this module adds them through {@link FramingExtensions}, so the results are unchanged.
 * #945 (2.32.0): the catalogue framing is in `subject-framing-by-id.ts`; this module adds the lens record and values path.
 * @see docs/QUICK_START.md, "Fitting a chart to the frame" and "Chart coverage at any distance (2.5)".
 */

import { resolveGenericLensRecord } from "../equipment/generic-lens-catalogue-record.js";
import { resolveGenericLensRecordFor } from "../equipment/generic-lens-record.js";
import { checkGenericLensRecord, mergeGenericLensValues } from "../equipment/generic-lens-record-check.js";
import { chartFraming, subjectDistanceForFraming, type CalculateChartFramingInput, type CalculateSubjectDistanceForFramingInput, type ChartFraming,
  type SubjectFraming } from "./subject-framing-thin-lens.js";
import { catalogueLensRecord } from "./catalogue-lens-option.js";
import { framingExtensions } from "./subject-framing-by-id.js";

export type { CalculateChartFramingInput, CalculateSubjectDistanceForFramingInput, ChartFraming, SubjectFraming, SubjectFramingCatalogueLens, SubjectFramingFit, SubjectFramingLens,
  SubjectFramingSensorProfile } from "./subject-framing-thin-lens.js";

// #884: the capture's parser, record check and values merge (refusals name `catalogue`); a checked or merged record through
// resolveGenericLensRecordFor, an id through resolveCatalogueLens (subject-framing-by-id.ts), as the layered pixel query resolves it.
const EXTENSIONS = framingExtensions((option, sensor) => {
  const [checked, values] = catalogueLensRecord(option, checkGenericLensRecord, mergeGenericLensValues, resolveGenericLensRecord, "catalogue");
  return checked ? { lens: resolveGenericLensRecordFor(checked, sensor, undefined, undefined), breathing: option[5], given: values } : undefined;
});

/** The subject distance that fits a chart of a given physical size to the frame, with magnification, coverage and the minimum-focus check (2.3). */
export function calculateSubjectDistanceForFraming(input: CalculateSubjectDistanceForFramingInput): SubjectFraming {
  return subjectDistanceForFraming(input, "calculateSubjectDistanceForFraming", EXTENSIONS);
}

/**
 * How much of the frame a chart of a given physical size covers at any subject distance (2.5): magnification, framed plane size,
 * coverage fractions (above 1 when cropped), the chart's image size and the minimum-focus check. The same thin-lens framing as
 * `simulateCapture` (`scene.framing`, `result.scene.chart`) and `calculateSubjectDistanceForFraming`.
 */
export function calculateChartFraming(input: CalculateChartFramingInput): ChartFraming {
  return chartFraming(input, "calculateChartFraming", EXTENSIONS);
}
