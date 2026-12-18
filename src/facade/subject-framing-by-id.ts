// SPDX-License-Identifier: Apache-2.0

/**
 * #945 (2.32.0): the framing functions for a thin lens or a catalogue lens given by its id alone. They import no lens record check
 * or values merge, so a bundle that frames charts with catalogue ids leaves the check out (`subject-framing.ts` adds the record and
 * values path to the same catalogue framing). Called with an id, each gives the full function's result.
 * @see docs/QUICK_START.md, "Fitting a chart to the frame" and "Chart coverage at any distance (2.5)".
 */

import { genericLensEntry, resolveCatalogueLens } from "../equipment/generic-lens-catalogue-record.js";
import { resolveProfileFrame } from "../equipment/sensor-profile-frame.js";
import { genericLensBreathingScale, genericLensFramingMapping, genericLensImageRadiusMm, genericLensPlaneRadiusM } from "../equipment/generic-lens-framing.js";
import { InvalidConfigurationError } from "../core/configuration-error.js";
import { chartFraming, closeUpLight, subjectDistanceForFraming, type CalculateChartFramingInput, type CalculateSubjectDistanceForFramingInput, type CatalogueChoice, type ChartFraming,
  type FramingExtensions, type SubjectFraming, type SubjectFramingFit, type SubjectFramingLens, type SubjectFramingSensorProfile } from "./subject-framing-thin-lens.js";
import { fail, parseCatalogueLensOption, type CatalogueLensOption } from "./catalogue-lens-option.js";
import type { SimulateCaptureAssumption } from "./simulate-capture.js";

/** @internal #631: a catalogue lens's framing at subject distance d (m) and focus distance s (m): coverage, image sizes and the lens block. */
export function catalogueFraming(catalogue: CatalogueChoice, sensorW: number, sensorH: number, widthM: number, heightM: number, d: number, s: number):
  { imageDistanceMm: number; magnification: number; framedWidthM: number; framedHeightM: number; coverage: { frameWidthFraction: number; frameHeightFraction: number };
    chartImageMm: { width: number; height: number }; lens: SubjectFramingLens } {
  const lens = catalogue.lens, f = lens.focalLengthMm, v = f * s * 1000 / (s * 1000 - f), k = catalogue.breathing ? genericLensBreathingScale(lens, s) : 1;
  const map = genericLensFramingMapping(lens, v, d, k), magnification = v / (d * 1000 * k);
  const imageW = 2 * genericLensImageRadiusMm(map, widthM / 2), imageH = 2 * genericLensImageRadiusMm(map, heightM / 2);
  const edgeW = genericLensPlaneRadiusM(map, sensorW / 2), edgeH = genericLensPlaneRadiusM(map, sensorH / 2);
  const twice = (x: number | null): number | null => (x === null ? null : 2 * x);
  return { imageDistanceMm: v, magnification, framedWidthM: sensorW / 1000 / magnification, framedHeightM: sensorH / 1000 / magnification,
    coverage: { frameWidthFraction: imageW / sensorW, frameHeightFraction: imageH / sensorH }, chartImageMm: { width: imageW, height: imageH },
    lens: Object.freeze({ lensId: lens.lensId, projection: lens.projection as SubjectFramingLens["projection"], breathingScale: k, framedWidthM: twice(edgeW.radiusM), framedHeightM: twice(edgeH.radiusM),
      fieldOfViewDegrees: Object.freeze({ width: twice(edgeW.fieldAngleDegrees), height: twice(edgeH.fieldAngleDegrees) }) }) };
}

/** @internal #631: the catalogue lens's framing assumptions; #884: with the paths of the request's values when it gave any. */
export function catalogueAssumptions(catalogue: CatalogueChoice, value: Record<string, unknown>, assumptions: SimulateCaptureAssumption[]): void {
  const lens = catalogue.lens, given = catalogue.given?.length ? catalogue.given : undefined;
  assumptions.push({ id: "model.catalogue-lens-framing", kind: "model", value: { lensId: lens.lensId, projection: lens.projection, ...value, ...(given ? { values: [...given] } : {}) },
    explanation: (lens.projection === "fisheye-equisolid-angle" ? "Fisheye: a plane point at radius R is seen at θ = atan(R/d) and imaged at r = 2v·sin(θ/2), v the thin-lens image distance at the focus " +
      "distance, then displaced by the lens's radial distortion, as simulateCapture renders it; coverage is the chart's image along the frame's axes through the centre. " :
      "Rectilinear: the thin-lens framing (m = v/d), as simulateCapture's; the lens's distortion is not included. ") +
      (catalogue.breathing ? "Focus breathing scales the field of view by the lens's breathing at the focus distance (lens.catalogue.breathing). " : "") +
      "Minimum focus is the lens's own. Distances are from the lens (thin lens)." + (given ? " With the request's values for " + given.join(", ") + "." : "") });
}

/**
 * @internal #631: the fit distance through a catalogue lens, focused on the chart: the coverage of the fitted side falls monotonically with the
 * distance (the image distance and the chart's field angle both shrink, and breathing only widens the field farther away), so the
 * distance where it is 1 is found by bisection on log d.
 */
export function catalogueFit(catalogue: CatalogueChoice, sensorW: number, sensorH: number, crop: number, widthM: number, heightM: number,
  fit: SubjectFramingFit, assumptions: SimulateCaptureAssumption[]): SubjectFraming {
  const lens = catalogue.lens, f = lens.focalLengthMm / 1000;
  const fitted = (d: number): number => {
    const c = catalogueFraming(catalogue, sensorW, sensorH, widthM, heightM, d, d).coverage, w = c.frameWidthFraction, h = c.frameHeightFraction;
    return fit === "width" ? w : fit === "height" ? h : fit === "contain" ? Math.max(w, h) : Math.min(w, h);
  };
  let lo = f * (1 + 1e-9), hi = 2 * f;
  while (fitted(hi) > 1) { lo = hi; hi *= 2; if (hi > 1e7) throw new InvalidConfigurationError("No distance fits this chart to the frame through the " + lens.name + "."); }
  for (let i = 0; i < 200 && hi / lo - 1 > 1e-15; i++) { const mid = Math.sqrt(lo * hi); if (fitted(mid) > 1) lo = mid; else hi = mid; }
  const subjectDistanceM = hi, framing = catalogueFraming(catalogue, sensorW, sensorH, widthM, heightM, subjectDistanceM, subjectDistanceM);
  catalogueAssumptions(catalogue, { magnification: framing.magnification, subjectDistanceM, breathingScale: framing.lens.breathingScale }, assumptions);
  return Object.freeze({ subjectDistanceM, magnification: framing.magnification, imageDistanceMm: framing.imageDistanceMm, focalLengthMm: lens.focalLengthMm,
    equivalentFocalLengthMm: lens.equivalentFocalLengthMm, cropFactor35Mm: crop, chart: { widthM, heightM }, fit, framedWidthM: framing.framedWidthM, framedHeightM: framing.framedHeightM,
    coverage: framing.coverage, ...closeUpLight(lens.focalLengthMm, subjectDistanceM), prime: null, minimumFocusDistanceM: lens.minimumFocusDistanceM,
    belowMinimumFocus: subjectDistanceM < lens.minimumFocusDistanceM, lens: framing.lens, scientificStatus: "approximation" as const,
    assumptions: Object.freeze(assumptions.map((a) => Object.freeze(a))) });
}

/**
 * @internal The framing extensions with a catalogue lens resolved from `option` (`catalogue` as parsed): `lens` resolves its record or
 * values when the option has them (`subject-framing.ts`); without them, the id is checked by the option's name and resolved.
 */
export function framingExtensions(lens: (option: CatalogueLensOption, sensor: { widthMm: number; heightMm: number }) => CatalogueChoice | undefined): FramingExtensions {
  return {
    profileFrame: (sensorProfile, catalogue) => resolveProfileFrame(sensorProfile as SubjectFramingSensorProfile, catalogue),
    resolveLens: (given, sensor): CatalogueChoice => {
      const option = parseCatalogueLensOption(given, "catalogue");
      // #883: an id is checked by the catalogue option's own name, as the capture checks lens.catalogue.
      if (option[1] === undefined) genericLensEntry(option[0], option[6]);
      return lens(option, sensor) ?? { lens: resolveCatalogueLens(option[0], sensor), breathing: option[5], given: undefined };
    },
    fit: catalogueFit, frame: catalogueFraming, assumptions: catalogueAssumptions
  };
}

/** Refuses a lens record or per-request values, which only the full framing functions take. */
const byId = (name: string): FramingExtensions => framingExtensions((option) => {
  if (option[1] !== undefined || option[2]) fail(name + " takes a catalogue lens by id; catalogue.record, .values and .bokeh need " + name.slice(0, -4) + ".");
  return undefined;
});
const SUBJECT_DISTANCE_BY_ID = byId("calculateSubjectDistanceForFramingById"), CHART_FRAMING_BY_ID = byId("calculateChartFramingById");

/**
 * {@link calculateSubjectDistanceForFraming} for a thin lens or a catalogue lens given by its id alone (#945): the same result, without
 * the lens record check in a bundle. A `catalogue` with `record`, `values` or `bokeh` is refused with an `InvalidConfigurationError`.
 */
export function calculateSubjectDistanceForFramingById(input: CalculateSubjectDistanceForFramingInput): SubjectFraming {
  return subjectDistanceForFraming(input, "calculateSubjectDistanceForFramingById", SUBJECT_DISTANCE_BY_ID);
}

/**
 * {@link calculateChartFraming} for a thin lens or a catalogue lens given by its id alone (#945): the same result, without the lens
 * record check in a bundle. A `catalogue` with `record`, `values` or `bokeh` is refused with an `InvalidConfigurationError`.
 */
export function calculateChartFramingById(input: CalculateChartFramingInput): ChartFraming {
  return chartFraming(input, "calculateChartFramingById", CHART_FRAMING_BY_ID);
}
