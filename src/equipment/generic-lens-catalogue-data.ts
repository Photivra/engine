// SPDX-License-Identifier: Apache-2.0

/**
 * The generic lens catalogue's data (#549): the set baselines and the 33 lenses with their adjustments. #809: in their own module, so
 * the resolution of a lens record (`generic-lens-record.ts`) does not carry them. The models and the resolution are described in
 * `generic-lens-catalogue.ts`; docs/LENS_CATALOGUE.md has the tables and why each lens has its adjustments.
 */

import type { LensProjectionModel } from "../camera/lens-projection.js";
import { GENERIC_PRIME_MINIMUM_FOCUS } from "./generic-prime-lenses.js";
import type { GenericLensCharacterValues, GenericLensKind, GenericLensSet } from "./generic-lens-record.js";

/** Per-lens multipliers of the set baseline (missing: 1). `distortion` is signed and required: −1 barrel, +1 pincushion at the baseline. */
export type GenericLensAdjustments = { distortion: number } & Partial<Record<"spherical" | "coma" | "astigmatism" | "fieldCurvature" | "axialColor" | "lateralColor" |
  "vignetting" | "strayLight" | "breathing" | "focusScatter" | "closeFocus", number>>;

export interface GenericLensCatalogueEntry {
  /** Catalogue id, for example "pv-50-1.2-pro". */
  lensId: string;
  /** Display name, for example "PV 50 1.2 Pro". */
  name: string;
  set: GenericLensSet;
  kind: GenericLensKind;
  /** Full-frame-equivalent focal length (36 × 24 mm reference). */
  equivalentFocalLengthMm: number;
  widestFNumber: number;
  narrowestFNumber: number;
  /** Largest magnification: 0.15 (the generic rule) or 1 for the professional macro. */
  maximumMagnification: number;
  projection: LensProjectionModel;
  /** Fisheyes only: a circular image inside the frame, or one that fills it. */
  fisheyeImage?: "circular" | "full-frame";
  adjustments: Readonly<GenericLensAdjustments>;
  /** Why this lens departs from its set's baseline. */
  note: string;
  /**
   * A short plain-English summary of the lens's character (at most 40 characters, US spelling), written from its adjustments and
   * `note`, for lists and pickers. It describes the lens's sharpness, color, distortion and falloff, not its bokeh (the same rule for every lens of a set).
   */
  summary: string;
}

/** The set baselines (owner's table, #549), each lens's starting point before its adjustments. */
export const GENERIC_LENS_SET_BASELINES: Readonly<Record<GenericLensSet, Readonly<GenericLensCharacterValues>>> = /* @__PURE__ */ Object.freeze({
  professional: /* @__PURE__ */ Object.freeze({ sphericalWaves: 0.25, comaWaves: 0.35, astigmatismWaves: 0.3, fieldCurvatureWaves: 0.15, axialColorWaves: 0.15,
    lateralColorFraction: 0.00008, distortionMagnitude: 0.01, naturalVignettingStops: 0.4, opticalVignettingStops: 0.6, veilingGlareFraction: 0.005, ghostFraction: 0.002,
    breathingFraction: -0.03, focusScatterDepthOfFocusFraction: 0.1, closeFocusFactor: 0.15 }),
  consumer: /* @__PURE__ */ Object.freeze({ sphericalWaves: 0.5, comaWaves: 1.0, astigmatismWaves: 0.8, fieldCurvatureWaves: 0.45, axialColorWaves: 0.4,
    lateralColorFraction: 0.0003, distortionMagnitude: 0.03, naturalVignettingStops: 0.7, opticalVignettingStops: 1.1, veilingGlareFraction: 0.02, ghostFraction: 0.008,
    breathingFraction: -0.08, focusScatterDepthOfFocusFraction: 0.3, closeFocusFactor: 0.5 }),
  // #554: design values (docs/LENS_CATALOGUE.md, "Phone lenses"): the consumer baseline with the stronger fall-off, flare and distortion
  // (corrected in software on phones) of small fixed-aperture phone lenses, and no optical-vignetting change (the aperture is fixed).
  phone: /* @__PURE__ */ Object.freeze({ sphericalWaves: 0.5, comaWaves: 1.0, astigmatismWaves: 0.8, fieldCurvatureWaves: 0.5, axialColorWaves: 0.3,
    lateralColorFraction: 0.0004, distortionMagnitude: 0.03, naturalVignettingStops: 1.2, opticalVignettingStops: 0.5, veilingGlareFraction: 0.03, ghostFraction: 0.01,
    breathingFraction: -0.05, focusScatterDepthOfFocusFraction: 0.3, closeFocusFactor: 0.5 })
});


type Row = [focal: number, widest: number, kind: GenericLensKind, adjustments: GenericLensAdjustments, note: string, summary: string, fisheye?: "circular" | "full-frame"];
const PRO: readonly Row[] = [
  [8, 3.5, "fisheye", { distortion: 0.5, astigmatism: 1.5, fieldCurvature: 1.5, lateralColor: 2, vignetting: 0.8, strayLight: 1.5, breathing: 0.3, closeFocus: 0.5 },
    "Circular fisheye: astigmatism, field curvature and lateral colour grow towards the image circle; the exposed front element flares more; little breathing at 8 mm. Its distortion is the small departure from the equisolid projection.", "Circular fisheye; softer toward the rim", "circular"],
  [10, 3.2, "standard", { distortion: -2.5, astigmatism: 1.4, fieldCurvature: 1.3, lateralColor: 1.8, vignetting: 1.4, strayLight: 1.3 },
    "Rectilinear ultra-wide: strong barrel distortion, softer corners, lateral colour and corner fall-off.", "Strong barrel distortion; softer corners"],
  [15, 2.8, "fisheye", { distortion: 0.5, astigmatism: 1.4, fieldCurvature: 1.3, lateralColor: 1.8, vignetting: 0.9, strayLight: 1.5, breathing: 0.3, closeFocus: 0.5 },
    "Full-frame fisheye: as the circular fisheye, with its image filling the frame.", "Full-frame fisheye; softer edges", "full-frame"],
  [16, 1.8, "standard", { distortion: -1.8, coma: 1.4, astigmatism: 1.3, lateralColor: 1.5, vignetting: 1.5, strayLight: 1.2 },
    "Fast ultra-wide: coma and corner fall-off wide open, barrel distortion.", "Fast ultra-wide; coma wide open"],
  [20, 1.4, "standard", { distortion: -1.3, coma: 1.4, astigmatism: 1.2, lateralColor: 1.3, vignetting: 1.4 }, "Fast wide angle: coma wide open, barrel distortion.", "Fast wide angle; coma wide open"],
  [24, 1.4, "standard", { distortion: -1, coma: 1.3, astigmatism: 1.1, lateralColor: 1.2, vignetting: 1.3 }, "Fast wide angle: some coma wide open.", "Fast wide angle; some coma wide open"],
  [35, 1.2, "standard", { distortion: -0.6, spherical: 1.3, coma: 1.2, axialColor: 1.3, vignetting: 1.3 }, "Very fast: spherical aberration and axial colour wide open.", "Very fast; axial color wide open"],
  [50, 1.2, "standard", { distortion: -0.3, spherical: 1.3, axialColor: 1.3, vignetting: 1.2 }, "Very fast normal lens: spherical aberration and axial colour wide open; nearly no distortion.", "Very fast; nearly no distortion"],
  [85, 1.2, "standard", { distortion: 0.3, spherical: 1.2, axialColor: 1.4, coma: 0.8, astigmatism: 0.7, vignetting: 1.1 },
    "Very fast short telephoto: axial colour wide open, a small field angle so less coma and astigmatism; slight pincushion.", "Even across the frame; axial color"],
  [100, 2.8, "macro", { distortion: 0.1, spherical: 0.8, coma: 0.7, astigmatism: 0.7, fieldCurvature: 0.5, axialColor: 0.8, vignetting: 0.6, breathing: 1.5, closeFocus: 0.2 },
    "Macro: a flat field and corrections optimised for close focus (to 1:1), but strong breathing.", "Flat field to 1:1; strong breathing"],
  [200, 2, "standard", { distortion: 0.4, axialColor: 1.5, lateralColor: 0.8, coma: 0.6, astigmatism: 0.6, vignetting: 0.9 }, "Fast long telephoto: axial colour; a small field angle.", "Fast telephoto; axial color wide open"],
  [300, 2.8, "standard", { distortion: 0.4, axialColor: 1.4, coma: 0.5, astigmatism: 0.5, vignetting: 0.8 }, "Long telephoto: axial colour; a small field angle.", "Long telephoto; axial color"],
  [400, 2.8, "standard", { distortion: 0.4, axialColor: 1.5, coma: 0.5, astigmatism: 0.5, vignetting: 0.9 }, "Fast super telephoto: axial colour.", "Fast super telephoto; axial color"],
  [500, 4, "standard", { distortion: 0.3, axialColor: 1.2, coma: 0.5, astigmatism: 0.5, vignetting: 0.7 }, "Super telephoto.", "Super telephoto; low coma"],
  [600, 4, "standard", { distortion: 0.3, axialColor: 1.3, coma: 0.5, astigmatism: 0.5, vignetting: 0.8 }, "Super telephoto.", "Super telephoto; low coma, axial color"],
  [800, 5.6, "standard", { distortion: 0.3, axialColor: 1.2, coma: 0.5, astigmatism: 0.5, vignetting: 0.7 }, "Super telephoto.", "Slow super telephoto; low coma"],
  [1200, 8, "standard", { distortion: 0.2, axialColor: 1.1, coma: 0.5, astigmatism: 0.5, vignetting: 0.6 }, "Slow extreme telephoto: little vignetting.", "Slow extreme telephoto; little falloff"]
];
// #554: the owner's phone lenses (13, 24 and 77 mm equivalents at f/2.2, f/1.8 and f/2.8, fixed apertures); adjustments are design values.
const PHONE: readonly Row[] = [
  [13, 2.2, "standard", { distortion: -1.5, astigmatism: 1.3, fieldCurvature: 1.3, lateralColor: 1.5, vignetting: 1.2, strayLight: 1.2 },
    "Phone ultra-wide: strong barrel distortion, softer corners and lateral colour, left to the phone's software correction.", "Strong barrel distortion; soft corners"],
  [24, 1.8, "standard", { distortion: -0.5 }, "Phone main camera: the phone baseline.", "The phone baseline; mild barrel"],
  [77, 2.8, "standard", { distortion: 0.4, coma: 0.7, astigmatism: 0.8, axialColor: 1.2, vignetting: 0.8 },
    "Phone telephoto: a small field angle, so less coma and astigmatism; axial colour; slight pincushion.", "Telephoto; axial color, pincushion"]
];
const CONSUMER: readonly Row[] = [
  [16, 2.8, "standard", { distortion: -1.5, coma: 1.1, astigmatism: 1.2, fieldCurvature: 1.2, lateralColor: 1.3, vignetting: 1.2, strayLight: 1.2 },
    "Ultra-wide: strong barrel distortion and soft corners, left to the correction profile.", "Strong barrel distortion; soft corners"],
  [20, 2, "standard", { distortion: -1.2, coma: 1.15, astigmatism: 1.1, lateralColor: 1.2, vignetting: 1.15 }, "Wide angle: barrel distortion, coma wide open.", "Barrel distortion; coma wide open"],
  [24, 1.8, "standard", { distortion: -1, coma: 1.1, lateralColor: 1.1, vignetting: 1.1 }, "Wide angle: barrel distortion.", "Barrel distortion; mild corner falloff"],
  [35, 1.8, "standard", { distortion: -0.6 }, "The consumer baseline.", "The consumer baseline; mild barrel"],
  [50, 1.8, "standard", { distortion: -0.3, spherical: 0.7, coma: 0.7, astigmatism: 0.7, fieldCurvature: 0.7, axialColor: 0.8, lateralColor: 0.6, vignetting: 0.8 },
    "A simple, well-corrected normal design: quite good for its set (owner's example).", "Simple, well-corrected normal lens"],
  [85, 1.8, "standard", { distortion: 0.3, spherical: 0.9, axialColor: 1.1, coma: 0.8, astigmatism: 0.8 }, "Short telephoto: axial colour wide open.", "Short telephoto; axial color wide open"],
  [100, 2, "standard", { distortion: 0.4, axialColor: 1.2, coma: 0.85 }, "Short telephoto: axial colour wide open.", "Short telephoto; axial color, pincushion"],
  [200, 5.6, "standard", { distortion: 0.6, axialColor: 0.9, lateralColor: 1.2, coma: 0.8, astigmatism: 0.9, vignetting: 0.8 }, "Slow telephoto: lateral colour, pincushion.", "Lateral color and pincushion"],
  [300, 5.6, "standard", { distortion: 0.6, lateralColor: 1.3 }, "Slow telephoto: lateral colour, pincushion.", "Lateral color and pincushion"],
  [400, 5.6, "standard", { distortion: 0.6, lateralColor: 1.3, axialColor: 1.1 }, "Slow super telephoto: lateral and axial colour.", "Slow super telephoto; lateral color"],
  [500, 5.6, "standard", { distortion: 0.6, lateralColor: 1.4, axialColor: 1.15, astigmatism: 1.1, fieldCurvature: 1.1 }, "Slow super telephoto: softer edges.", "Slow super telephoto; softer edges"],
  [600, 6.3, "standard", { distortion: 0.6, spherical: 1.2, coma: 1.2, astigmatism: 1.25, fieldCurvature: 1.25, lateralColor: 1.4, axialColor: 1.2, vignetting: 1.2 },
    "Soft at the edges and wide open (owner's example).", "Soft at the edges and wide open"],
  [800, 9, "standard", { distortion: 0.5, astigmatism: 1.15, fieldCurvature: 1.15, lateralColor: 1.4, axialColor: 1.1 }, "Slow extreme telephoto: softer edges, lateral colour.", "Slow extreme telephoto; softer edges"]
];

/** One catalogue entry; the generic smallest aperture of both sets is f/16 up to 16 mm, f/22 up to 135 mm, f/32 beyond (as `lens.prime`). */
function entry(set: GenericLensSet, [focal, widest, kind, adjustments, note, summary, fisheye]: Row): GenericLensCatalogueEntry {
  const special = kind === "macro" ? " Macro" : kind === "fisheye" ? " Fisheye" : "";
  const name = "PV " + focal + " " + widest + special + (set === "professional" ? " Pro" : set === "phone" ? " Phone" : "");
  return Object.freeze({ lensId: name.toLowerCase().replace(/ /g, "-"), name,
    set, kind, equivalentFocalLengthMm: focal, widestFNumber: widest, narrowestFNumber: set === "phone" ? widest : focal <= 16 ? 16 : focal <= 135 ? 22 : 32,
    maximumMagnification: kind === "macro" ? 1 : GENERIC_PRIME_MINIMUM_FOCUS.magnification, projection: kind === "fisheye" ? "fisheye-equisolid-angle" as const : "rectilinear" as const,
    ...(fisheye ? { fisheyeImage: fisheye } : {}), adjustments: Object.freeze(adjustments), note, summary });
}

/** The 33 lenses: 17 professional, 13 consumer and (#554) 3 phone lenses, each set by focal length. */
export const GENERIC_LENS_CATALOGUE: readonly GenericLensCatalogueEntry[] = /* @__PURE__ */ Object.freeze([...PRO.map((row) => entry("professional", row)),
  ...CONSUMER.map((row) => entry("consumer", row)), ...PHONE.map((row) => entry("phone", row))]);
/** The catalogue ids, in catalogue order. */
export const GENERIC_LENS_IDS: readonly string[] = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ GENERIC_LENS_CATALOGUE.map((lens) => lens.lensId));
