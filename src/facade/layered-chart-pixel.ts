// SPDX-License-Identifier: Apache-2.0

/**
 * #747 (2.29.0, wave-3 wiring): the surface of a layered chart scene at an output pixel, through the request's lens. Its own module, so
 * that `calculateLayeredChartSurfaceAt` (`layered-chart-query.ts`) alone carries no lens mapping code.
 *
 * The pixel center's sensor point goes through the lens with the engine's own mapping functions: the environment's lens field mapping
 * (`prepareEnvironmentLensFieldMapping`: the projection and the inverse distortion) in the capture's prepared lens geometry
 * (`prepareDefocusImageSpaceGeometry`, still camera), as a layered lattice point's frame point (`createLayeredLensMap`, then the
 * lattice geometry's `rasterFramePoint`, the mapping the display view's pilot reads). Then `calculateLayeredChartSurfaceAt`'s chief-ray
 * lookup at that frame point.
 *
 * #811 (2.30.0): a catalogue lens or lens record is the query's second form, its own function
 * `calculateLayeredChartSurfaceAtPixelWithCatalogueLens`, so that a tree-shaken bundle of `calculateLayeredChartSurfaceAtPixel` alone has
 * no lens catalogue, lens record or sensor profile module (only the second function reads those imports; the test file bundles both).
 * `lens.catalogue` (an id, or a capture's whole `{ kind, record, values, bokeh, fast, flare, breathing }`) is read by the capture's parser
 * (#838, `catalogue-lens-option.ts`) and resolved as a capture resolves it (`simulate-capture.ts`; the record checked and the values
 * merged as there, then the record through `resolveGenericLensRecordFor` or the id through `resolveCatalogueLens`, the two resolutions of
 * the capture's `genericLensResolver`, without its evidence and limitation labels): on the frame (output × pitch), or with `sensor.profile` on the
 * profile's whole sensor (`sensorProfileFrame`); its focal length, its projection, its radial distortion (`character.distortion`, the
 * coefficients the capture's profile has; only the profile's operating range differs, so the inverse mapping agrees to rounding) and its
 * image circle (a fisheye's backward rays); with `breathing`, the lattice geometry's frame scale 1 / (1 + Δ) at the focus distance
 * (`genericLensBreathingScale`). Both forms map through `layeredChartSurfaceAtPixel`.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { parseLensProjectionModel, type LensProjectionModel } from "../camera/lens-projection.js";
import { prepareEnvironmentLensFieldMapping } from "../optics/sensor-environment-query.js";
import { prepareDefocusImageSpaceGeometry } from "./defocus-image-space-provider.js";
import { createLayeredLatticeGeometry, createLayeredLensMap } from "./layered-lattice-geometry.js";
import { calculateLayeredChartSurfaceAt, type LayeredChartSurfaceAt } from "./layered-chart-query.js";
import type { LayeredChartScene } from "./layered-chart-scene.js";
import { genericLensEntry, resolveCatalogueLens, resolveGenericLensRecord } from "../equipment/generic-lens-catalogue-record.js";
import { resolveGenericLensRecordFor } from "../equipment/generic-lens-record.js";
import { checkGenericLensRecord, mergeGenericLensValues } from "../equipment/generic-lens-record-check.js";
import { genericLensBreathingScale } from "../equipment/generic-lens-framing.js";
import { catalogueLensRecord, parseCatalogueLensOption } from "./catalogue-lens-option.js";
import type { SimulateCaptureLensCatalogueRecord } from "./simulate-capture.js";
import { parseSensorProfile, type SensorProfile } from "../equipment/sensor-profile-record.js";
import { sensorProfileFrame } from "../equipment/sensor-profile-frame.js";

const fail = (message: string): never => { throw new InvalidConfigurationError(message); };
function record(value: unknown, name: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(name + " must be an object.");
  for (const key of Object.keys(value as object)) if (!keys.includes(key)) fail(name + " has unknown field \"" + key + "\".");
  return value as Record<string, unknown>;
}
function positive(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !(value > 0)) fail(name + " must be a positive finite number.");
  return value as number;
}
/** 2.31.0 (#925, #924): the pixel pitch as the capture checks it (positive, then 0.5 to 1000 µm), with its texts. */
function pitchOf(value: unknown): number {
  const pitch = positive(value, "sensor.pixelPitchMicrometers");
  if (pitch < 0.5 || pitch > 1000) fail("sensor.pixelPitchMicrometers must be 0.5-1000.");
  return pitch;
}
/** 2.31.0 (#923): a subject or focus distance, positive and at most 1e7 m, with the capture's and the framing functions' bound and text. */
function distance(value: unknown, name: string): number {
  if (typeof value !== "number" || !(value > 0 && value <= 1e7)) fail(name + " must be a positive finite number, at most 1e7.");
  return value as number;
}
function whole(value: unknown, name: string, low: number, high: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < low || value > high) fail(name + " must be an integer from " + low + " to " + high + ".");
  return value as number;
}

/** The input of {@link calculateLayeredChartSurfaceAtPixel}: the request's values (see there). */
export interface LayeredChartSurfaceAtPixelInput {
  scene: LayeredChartScene;
  /** The capture's output size, pixels. */
  output: { width: number; height: number };
  /** The output pixel, from the top-left (0 to width − 1, 0 to height − 1); its center is mapped. */
  pixel: { x: number; y: number };
  /** The sensor's pixel pitch (the request's `sensor.pixelPitchMicrometers`, or its camera's). */
  sensor: { pixelPitchMicrometers: number };
  /** The request's lens: focal length, focus (default `subjectDistanceM`), and its `projection` and `distortion` when it has them. */
  lens: { focalLengthMm: number; focusDistanceM?: number; projection?: string; distortion?: unknown };
  /** The request's `subjectDistanceM` (the frame's reference plane). */
  subjectDistanceM: number;
  /** The request's `chartSize`, when it has one: the scene's cards are then in chart units (u = ±1 at the chart's left and right edges). */
  chartSize?: { widthM: number; heightM?: number };
}

/**
 * From 2.29.0 (#747): the surface of a layered chart scene that output pixel (x, y)'s center sees through the request's lens, or null
 * where the pixel sees no scene (at 90° and beyond, or outside a circular fisheye's image circle). The lens is the rectilinear thin lens,
 * or a `projection` and `distortion` as `simulateCapture` takes them. For a catalogue lens or a lens record (`lens.catalogue`), and for
 * `sensor.profile`, call `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` (2.30.0, #811), a separate function so that this one
 * bundles no lens catalogue; here `lens.catalogue` and `sensor.profile` are refused as unknown fields. The answer is the surface the
 * display view's pilot and metering read at that pixel (`calculateLayeredChartSurfaceAt` at the mapped frame point; `framePoint` is that
 * point, in the scene's units). `distanceM` is the distance along the axis, the value of a `finite-surface` focus target. Validation as
 * `calculateLayeredChartSurfaceAt`, and `InvalidConfigurationError` for an invalid lens, pixel or size.
 */
export function calculateLayeredChartSurfaceAtPixel(input: LayeredChartSurfaceAtPixelInput): LayeredChartSurfaceAt | null {
  return layeredChartSurfaceAtPixel(input, "calculateLayeredChartSurfaceAtPixel input");
}

/**
 * #811: the lens of a pixel query, as its form read it from the input's `sensor` and `lens`: the pixel pitch (µm), the focal
 * length (mm), the focus distance (m), the projection, the distortion (a `lens.distortion` record as `simulateCapture` takes it, or
 * undefined for none) and the focus breathing scale (the frame spans this many times the thin lens's plane width; 1: none). A tuple, so
 * that the minified query carries no field names for it.
 */
type LayeredPixelQueryLens = readonly [pixelPitchMicrometers: number, focalLengthMm: number, focusDistanceM: number, projection: LensProjectionModel, distortion: unknown,
  breathingScale: number];

/** The query's own form: the pitch, and the lens's focal length, focus, projection and distortion as given. */
function givenLens(sensor: unknown, lensInput: unknown, subjectDistanceM: number): LayeredPixelQueryLens {
  const pixelPitchMicrometers = pitchOf(record(sensor, "sensor", ["pixelPitchMicrometers"]).pixelPitchMicrometers);
  const lens = record(lensInput, "lens", ["focalLengthMm", "focusDistanceM", "projection", "distortion"]), focalLengthMm = positive(lens.focalLengthMm, "lens.focalLengthMm");
  const focusDistanceM = lens.focusDistanceM === undefined ? subjectDistanceM : distance(lens.focusDistanceM, "lens.focusDistanceM");
  const projection = lens.projection === undefined ? "rectilinear" : parseLensProjectionModel(lens.projection);
  if (lens.distortion !== undefined && !["radial", "brown-conrady"].includes(record(lens.distortion, "lens.distortion", ["kind", "profile"]).kind as string))
    fail("lens.distortion.kind must be radial or brown-conrady.");
  return [pixelPitchMicrometers, focalLengthMm, focusDistanceM, projection, lens.distortion, 1];
}

/**
 * #811: the pixel query behind both of its forms. `name` names the input in a refusal; `lensOf` reads the input's `sensor` and `lens`
 * (default: `calculateLayeredChartSurfaceAtPixel`'s form) for an output of `width` × `height` pixels.
 */
function layeredChartSurfaceAtPixel(input: unknown, name: string,
  lensOf: (sensor: unknown, lens: unknown, subjectDistanceM: number, width: number, height: number) => LayeredPixelQueryLens = givenLens): LayeredChartSurfaceAt | null {
  const top = record(input, name, ["scene", "output", "pixel", "sensor", "lens", "subjectDistanceM", "chartSize"]);
  const output = record(top.output, "output", ["width", "height"]), W = whole(output.width, "output.width", 2, 65535), H = whole(output.height, "output.height", 2, 65535);
  const pixel = record(top.pixel, "pixel", ["x", "y"]), x = whole(pixel.x, "pixel.x", 0, W - 1), y = whole(pixel.y, "pixel.y", 0, H - 1);
  const subjectDistanceM = distance(top.subjectDistanceM, "subjectDistanceM");
  const [pitch, focalLengthMm, focusDistanceM, projection, distortion, breathingScale] = lensOf(top.sensor, top.lens, subjectDistanceM, W, H);
  if (!(focusDistanceM * 1000 > focalLengthMm)) fail("lens.focusDistanceM must be beyond the focal length.");
  let chart: { widthM: number; heightM: number } | undefined;
  if (top.chartSize !== undefined) {
    const c = record(top.chartSize, "chartSize", ["widthM", "heightM"]), widthM = positive(c.widthM, "chartSize.widthM");
    chart = { widthM, heightM: c.heightM === undefined ? widthM * H / W : positive(c.heightM, "chartSize.heightM") };
  }
  // The facade's frame (simulate-capture.ts): metres per frame unit at the subject distance, by the thin lens at the focus distance.
  const imageDistanceMm = focalLengthMm * focusDistanceM * 1000 / (focusDistanceM * 1000 - focalLengthMm);
  const metresPerFrameUnit = (W * pitch / 2000) * subjectDistanceM / imageDistanceMm, g = 2 / W;
  let u = (x + 0.5 - W / 2) * g, v = -(y + 0.5 - H / 2) * g;
  const scene = top.scene as LayeredChartScene;
  if (projection !== "rectilinear" || distortion !== undefined) {
    let mapping;
    try {
      mapping = prepareEnvironmentLensFieldMapping({ projectionModel: projection, distortion: distortion ?? { kind: "none" }, radiometricAreaCorrection: "inverse-distortion-jacobian",
        ...(projection === "rectilinear" ? {} : { outsideImageCircle: "backward-ray" }) });
    } catch (error) { return fail("Invalid lens projection or distortion: " + (error as Error).message); }
    const geometry = prepareDefocusImageSpaceGeometry({ focalLengthMm, focusDistanceM, angularVelocityRadPerSec: { pitch: 0, yaw: 0, roll: 0 }, lensMapping: mapping });
    const lensMap = createLayeredLensMap({ geometry, pitchMicrometers: pitch, distanceM: subjectDistanceM, metresPerFrameUnit, zeroBeyondHorizon: true });
    // #811: focus breathing as the capture's geometry takes it (layered-scene-setup.ts: its scale is framedWidthM / (2·metresPerFrameUnit),
    // framedWidthM being 2·metresPerFrameUnit·breathingScale, and its frame scale 1 / that; so the same rounding). Exactly 1 without breathing.
    const lattice = createLayeredLatticeGeometry({ nativeWidth: W, nativeHeight: H, outputWidth: W, layers: [{ rect: null, blurRadiusSites: 0, kernel: null }], lensMap,
      frameScale: 1 / (2 * metresPerFrameUnit * breathingScale / (2 * metresPerFrameUnit)) });
    const point = lattice.rasterFramePoint(u, v, { u: 0, v: 0, factor: 1 });
    if (point.factor === 0) return null;
    u = point.u; v = point.v;
  }
  if (chart) {
    // #761: chart units, as the request's layered scene reads them.
    const c = metresPerFrameUnit / (chart.widthM / 2);
    u *= c; v *= c;
  }
  const aspect = chart ? chart.heightM / chart.widthM : H / W;
  return calculateLayeredChartSurfaceAt({ scene, aspect, u, v });
}

/** A distance a person reads (rule 10 of the 2.30.0 plan): whole mm under 1 m (0.1 mm under 10 mm), m with 3 significant figures, whole m from 100 m. */
function distanceText(m: number): string {
  const mm = m * 1000;
  return mm < 9.95 ? mm.toFixed(1) + " mm" : mm < 999.5 ? Math.round(mm) + " mm" : m < 99.95 ? Number(m.toPrecision(3)) + " m" : Math.round(m) + " m";
}

/**
 * The input of {@link calculateLayeredChartSurfaceAtPixelWithCatalogueLens}: {@link LayeredChartSurfaceAtPixelInput} with the request's
 * catalogue lens and, when it has one, its sensor profile.
 */
export interface LayeredChartSurfaceAtPixelWithCatalogueLensInput extends Omit<LayeredChartSurfaceAtPixelInput, "sensor" | "lens"> {
  /**
   * The sensor: the pixel pitch (the request's `sensor.pixelPitchMicrometers`, or its camera's) and the request's `sensor.profile` when it
   * has one. With a profile the pitch is optional and defaults as in a capture (`calculateSensorProfileFrame`: the largest centered region
   * of the output's aspect on the profile's sensor).
   */
  sensor: { pixelPitchMicrometers?: number; profile?: SensorProfile };
  /**
   * The request's lens: its `catalogue` (an id, or the capture's record {@link SimulateCaptureLensCatalogueRecord}, #838) and focus
   * (default `subjectDistanceM`). The catalogue lens sets the focal length, projection and distortion, so those fields are refused.
   */
  lens: { catalogue: string | SimulateCaptureLensCatalogueRecord; focusDistanceM?: number };
}

/** The catalogue form's `sensor` and `lens`, resolved as `simulateCapture` resolves them. */
function catalogueLens(sensorInput: unknown, lensInput: unknown, subjectDistanceM: number, W: number, H: number): LayeredPixelQueryLens {
  const sensor = record(sensorInput, "sensor", ["pixelPitchMicrometers", "profile"]);
  const lens = record(lensInput, "lens", ["focalLengthMm", "focusDistanceM", "projection", "distortion", "catalogue"]), given = lens.catalogue;
  if (given === undefined) fail("lens.catalogue is required: a catalogue lens id or a record as simulateCapture takes it. For a lens given by its focal length, call calculateLayeredChartSurfaceAtPixel.");
  // #838: read and checked by the capture's parser (each field once, the record and the values copied), the record checked and the values merged as there.
  const option = parseCatalogueLensOption(given);
  for (const key of ["focalLengthMm", "projection", "distortion"]) if (lens[key] !== undefined) fail("lens.catalogue cannot be combined with lens." + key + ": the catalogue lens sets its own optics.");
  // #924: checked before the lens is resolved on the frame, which a pitch near 0 would leave without a size.
  const explicitPitch = sensor.pixelPitchMicrometers === undefined ? undefined : pitchOf(sensor.pixelPitchMicrometers);
  // A sensor profile frames as the capture does (sensor.profileView): the lens is resolved on its whole sensor, the output a centered frame of it.
  const profile = sensor.profile === undefined ? undefined : parseSensorProfile(sensor.profile);
  const view = profile && sensorProfileFrame(profile, W, H, explicitPitch, true);
  const pitch = view ? view.pixelPitchMicrometers : positive(explicitPitch, "sensor.pixelPitchMicrometers");
  const focusDistanceM = lens.focusDistanceM === undefined ? subjectDistanceM : distance(lens.focusDistanceM, "lens.focusDistanceM");
  // The capture's resolution (generic-lens-capture.ts, genericLensResolver) without its labels: a checked or merged record through
  // resolveGenericLensRecordFor, an id through resolveCatalogueLens. Not that module itself, which is the capture's on-demand catalogue chunk:
  // a bundle with simulateCapture and this query would then load it at start. Only the labels differ (evidence, limitations), which are not read here.
  // #883: an id is refused by the caller's option, as in the capture.
  if (option[1] === undefined) genericLensEntry(option[0], option[6]);
  const [checked] = catalogueLensRecord(option, checkGenericLensRecord, mergeGenericLensValues, resolveGenericLensRecord);
  const area = view ? { widthMm: view.sensorWidthMm, heightMm: view.sensorHeightMm } : { widthMm: W * pitch / 1000, heightMm: H * pitch / 1000 };
  const resolved = checked ? resolveGenericLensRecordFor(checked, area, undefined, undefined) : resolveCatalogueLens(option[0], area);
  if ((resolved.set === "phone") !== (profile?.fixedLenses === "phone")) fail("lens.catalogue: the phone lenses go only with a phone sensor.profile (fixedLenses \"phone\"), which takes only them.");
  const closest = resolved.minimumFocusDistanceM;
  if (subjectDistanceM < closest || focusDistanceM < closest) fail("The " + resolved.name + " focuses no closer than " + distanceText(closest) + "; subjectDistanceM and lens.focusDistanceM must be at least that.");
  return [pitch, resolved.focalLengthMm, focusDistanceM, resolved.projection, { kind: "radial", profile: resolved.character.distortion.profile },
    option[5] ? genericLensBreathingScale(resolved, focusDistanceM) : 1];
}

/**
 * From 2.30.0 (#811): `calculateLayeredChartSurfaceAtPixel` through a catalogue lens or a lens record. The surface of a layered chart
 * scene that output pixel (x, y)'s center sees, or null where the pixel sees no scene (at 90° and beyond, or outside a circular fisheye's
 * image circle). `lens.catalogue` is resolved as `simulateCapture` resolves it: on the frame (output × pitch), or on `sensor.profile`'s
 * whole sensor; its focal length, projection, distortion and image circle, and its focus breathing with `breathing: true`. So for a
 * capture or view of the same request the answer is the surface the display view's pilot and metering read at that pixel (`framePoint`
 * is the mapped frame point, in the scene's units; `distanceM` the distance along the axis, the value of a `finite-surface` focus target).
 *
 * A separate function from `calculateLayeredChartSurfaceAtPixel` so that a caller of that one alone bundles no lens catalogue; the rest
 * of the input (`scene`, `output`, `pixel`, `subjectDistanceM`, `chartSize`) and its validation are the same. As in a capture,
 * `lens.catalogue` is refused with `lens.focalLengthMm`, `projection` or `distortion`, a phone lens needs a phone `sensor.profile` (which
 * takes only the phone lenses), and a subject or focus distance closer than the lens's minimum focus is refused
 * (`InvalidConfigurationError`).
 *
 * From 2.31.0 (#838) `lens.catalogue` is any a capture takes, read, checked and refused as a capture reads it, with the capture's texts:
 * an id, or `{ kind, record, values, bokeh, fast, flare, breathing }` ({@link SimulateCaptureLensCatalogueRecord}). `values` are merged
 * over the catalogue lens as in a capture, and two of them move the frame point as in the render: `values.distortionMagnitude` (the
 * corner distortion) and, with `breathing: true`, `values.breathingFraction`. The rest are accepted and ignored, since they do not move
 * the frame point: `fast`, `flare`, `bokeh` and the other values (each still checked as a capture checks it).
 */
export function calculateLayeredChartSurfaceAtPixelWithCatalogueLens(input: LayeredChartSurfaceAtPixelWithCatalogueLensInput): LayeredChartSurfaceAt | null {
  return layeredChartSurfaceAtPixel(input, "calculateLayeredChartSurfaceAtPixelWithCatalogueLens input", catalogueLens);
}
