// SPDX-License-Identifier: Apache-2.0

/**
 * #747 (2.29.0, wave-3 wiring): the surface of a layered chart scene at an output pixel, through the request's lens. Its own module, so
 * that `calculateLayeredChartSurfaceAt` (`layered-chart-query.ts`) alone carries no lens mapping code.
 *
 * The pixel centre's sensor point goes through the lens with the engine's own mapping functions: the environment's lens field mapping
 * (`prepareEnvironmentLensFieldMapping`: the projection and the inverse distortion) in the capture's prepared lens geometry
 * (`prepareDefocusImageSpaceGeometry`, still camera), as a layered lattice point's frame point (`createLayeredLensMap`, then the
 * lattice geometry's `rasterFramePoint`, the mapping the display view's pilot reads). Then `calculateLayeredChartSurfaceAt`'s chief-ray
 * lookup at that frame point.
 *
 * #811 (2.30.0): `lens.catalogue` (an id, `{ kind, breathing? }` or `{ record, breathing? }`) is resolved as a capture resolves it
 * (`simulate-capture.ts`): on the frame (output × pitch), or with `sensor.profile` on the profile's whole sensor (`sensorProfileFrame`);
 * its focal length, its projection, its radial distortion (`character.distortion`, the coefficients the capture's profile has; only the
 * profile's operating range differs, so the inverse mapping agrees to rounding) and its image circle (a fisheye's backward rays); with
 * `breathing`, the lattice geometry's frame scale 1 / (1 + Δ) at the focus distance (`genericLensBreathingScale`, the capture's ratio
 * framedWidthM / (2·metresPerFrameUnit)). The id or record is checked by `genericLensResolver`, the catalogue's own check.
 */

import { InvalidConfigurationError } from "../core/configuration-error.js";
import { parseLensProjectionModel, type LensProjectionModel } from "../camera/lens-projection.js";
import { prepareEnvironmentLensFieldMapping } from "../optics/sensor-environment-query.js";
import { prepareDefocusImageSpaceGeometry } from "./defocus-image-space-provider.js";
import { createLayeredLatticeGeometry, createLayeredLensMap } from "./layered-lattice-geometry.js";
import { calculateLayeredChartSurfaceAt, type LayeredChartSurfaceAt } from "./layered-chart-query.js";
import type { LayeredChartScene } from "./layered-chart-scene.js";
import { genericLensResolver, type GenericLensRecord } from "../equipment/generic-lens-catalogue.js";
import { genericLensBreathingScale } from "../equipment/generic-lens-framing.js";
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
/** A distance a person reads (rule 10 of the 2.30.0 plan): whole mm under 1 m (0.1 mm under 10 mm), m with 3 significant figures, whole m from 100 m. */
function distanceText(m: number): string {
  const mm = m * 1000;
  return mm < 9.95 ? mm.toFixed(1) + " mm" : mm < 999.5 ? Math.round(mm) + " mm" : m < 99.95 ? Number(m.toPrecision(3)) + " m" : Math.round(m) + " m";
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
  /** The output pixel, from the top-left (0 to width − 1, 0 to height − 1); its centre is mapped. */
  pixel: { x: number; y: number };
  /**
   * The sensor: the pixel pitch (the request's `sensor.pixelPitchMicrometers`, or its camera's) and, from 2.30.0 (#811), the request's
   * `sensor.profile` when it has one (the pitch is then optional and defaults as in a capture, `calculateSensorProfileFrame`).
   */
  sensor: { pixelPitchMicrometers?: number; profile?: SensorProfile };
  /**
   * The request's lens: focal length, focus (default `subjectDistanceM`), and its `projection` and `distortion` when it has them; or, from
   * 2.30.0 (#811), its `catalogue` (an id, `{ kind, breathing? }` or `{ record, breathing? }`) in place of the focal length, projection
   * and distortion.
   */
  lens: { focalLengthMm?: number; focusDistanceM?: number; projection?: string; distortion?: unknown;
    catalogue?: string | { kind?: string; record?: GenericLensRecord; breathing?: boolean } };
  /** The request's `subjectDistanceM` (the frame's reference plane). */
  subjectDistanceM: number;
  /** The request's `chartSize`, when it has one: the scene's cards are then in chart units (u = ±1 at the chart's left and right edges). */
  chartSize?: { widthM: number; heightM?: number };
}

/**
 * From 2.29.0 (#747): the surface of a layered chart scene that output pixel (x, y)'s centre sees through the request's lens, or null
 * where the pixel sees no scene (at 90° and beyond, or outside a circular fisheye's image circle). The lens is the rectilinear thin lens,
 * a `projection` and `distortion` as `simulateCapture` takes them, or (2.30.0, #811) a catalogue lens or lens record, `lens.catalogue`,
 * resolved as the capture resolves it: on the frame, or on `sensor.profile`'s whole sensor; its focal length, projection, distortion and
 * image circle, and its focus breathing with `breathing: true`. The answer is the surface the display view's pilot and metering read at
 * that pixel (`calculateLayeredChartSurfaceAt` at the mapped frame point; `framePoint` is that
 * point, in the scene's units). `distanceM` is the distance along the axis, the value of a `finite-surface` focus target. Validation as
 * `calculateLayeredChartSurfaceAt`, and `InvalidConfigurationError` for an invalid lens, pixel or size.
 */
export function calculateLayeredChartSurfaceAtPixel(input: LayeredChartSurfaceAtPixelInput): LayeredChartSurfaceAt | null {
  const top = record(input, "calculateLayeredChartSurfaceAtPixel input", ["scene", "output", "pixel", "sensor", "lens", "subjectDistanceM", "chartSize"]);
  const output = record(top.output, "output", ["width", "height"]), W = whole(output.width, "output.width", 2, 65535), H = whole(output.height, "output.height", 2, 65535);
  const pixel = record(top.pixel, "pixel", ["x", "y"]), x = whole(pixel.x, "pixel.x", 0, W - 1), y = whole(pixel.y, "pixel.y", 0, H - 1);
  const sensor = record(top.sensor, "sensor", ["pixelPitchMicrometers", "profile"]);
  const lens = record(top.lens, "lens", ["focalLengthMm", "focusDistanceM", "projection", "distortion", "catalogue"]), given = lens.catalogue;
  const explicitPitch = sensor.pixelPitchMicrometers === undefined ? undefined : positive(sensor.pixelPitchMicrometers, "sensor.pixelPitchMicrometers");
  // #811: a sensor profile frames as the capture does (sensor.profileView): with a catalogue lens the lens is resolved on its whole sensor.
  const profile = sensor.profile === undefined ? undefined : parseSensorProfile(sensor.profile);
  const view = profile && sensorProfileFrame(profile, W, H, explicitPitch, given !== undefined);
  const pitch = view ? view.pixelPitchMicrometers : positive(explicitPitch, "sensor.pixelPitchMicrometers");
  const subjectDistanceM = positive(top.subjectDistanceM, "subjectDistanceM"), focusDistanceM = lens.focusDistanceM === undefined ? subjectDistanceM : positive(lens.focusDistanceM, "lens.focusDistanceM");
  let focalLengthMm: number, projection: LensProjectionModel, distortion = lens.distortion, breathingScale = 1;
  if (given !== undefined) {
    for (const key of ["focalLengthMm", "projection", "distortion"]) if (lens[key] !== undefined) fail("lens.catalogue cannot be combined with lens." + key + ": the catalogue lens sets its own optics.");
    const choice = typeof given === "object" && given !== null ? record(given, "lens.catalogue", ["kind", "record", "breathing"]) : { kind: given };
    if (choice.breathing !== undefined && typeof choice.breathing !== "boolean") fail("lens.catalogue.breathing must be a boolean.");
    const resolved = genericLensResolver(choice.kind, choice.record, "lens.catalogue.record")(view?.lensFramedOnSensor ? { widthMm: view.sensorWidthMm, heightMm: view.sensorHeightMm } :
      { widthMm: W * pitch / 1000, heightMm: H * pitch / 1000 });
    if ((resolved.set === "phone") !== (profile?.fixedLenses === "phone")) fail("lens.catalogue: the phone lenses go only with a phone sensor.profile (fixedLenses \"phone\"), which takes only them.");
    const closest = resolved.minimumFocusDistanceM;
    if (subjectDistanceM < closest || focusDistanceM < closest) fail("The " + resolved.name + " focuses no closer than " + distanceText(closest) + "; subjectDistanceM and lens.focusDistanceM must be at least that.");
    focalLengthMm = resolved.focalLengthMm; projection = resolved.projection; distortion = { kind: "radial", profile: resolved.character.distortion.profile };
    if (choice.breathing === true) breathingScale = genericLensBreathingScale(resolved, focusDistanceM);
  } else {
    focalLengthMm = positive(lens.focalLengthMm, "lens.focalLengthMm");
    projection = lens.projection === undefined ? "rectilinear" : parseLensProjectionModel(lens.projection);
    if (distortion !== undefined && !["radial", "brown-conrady"].includes(record(distortion, "lens.distortion", ["kind", "profile"]).kind as string))
      fail("lens.distortion.kind must be radial or brown-conrady.");
  }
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
    // #811: focus breathing as the capture's geometry takes it (its scale is framedWidthM / (2·metresPerFrameUnit), so the same rounding).
    const scale = 2 * metresPerFrameUnit * breathingScale / (2 * metresPerFrameUnit);
    const lattice = createLayeredLatticeGeometry({ nativeWidth: W, nativeHeight: H, outputWidth: W, layers: [{ rect: null, blurRadiusSites: 0, kernel: null }], lensMap,
      ...(scale === 1 ? {} : { frameScale: 1 / scale }) });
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
