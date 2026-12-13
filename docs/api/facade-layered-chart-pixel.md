# facade/layered-chart-pixel.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## calculateLayeredChartSurfaceAtPixel

From 2.29.0 (#747): the surface of a layered chart scene that output pixel (x, y)'s center sees through the request's lens, or null
where the pixel sees no scene (at 90° and beyond, or outside a circular fisheye's image circle). The lens is the rectilinear thin lens,
or a `projection` and `distortion` as `simulateCapture` takes them. For a catalogue lens or a lens record (`lens.catalogue`), and for
`sensor.profile`, call `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` (2.30.0, #811), a separate function so that this one
bundles no lens catalogue; here `lens.catalogue` and `sensor.profile` are refused as unknown fields. The answer is the surface the
display view's pilot and metering read at that pixel (`calculateLayeredChartSurfaceAt` at the mapped frame point; `framePoint` is that
point, in the scene's units). `distanceM` is the distance along the axis, the value of a `finite-surface` focus target. Validation as
`calculateLayeredChartSurfaceAt`, and `InvalidConfigurationError` for an invalid lens, pixel or size.

```ts
export function calculateLayeredChartSurfaceAtPixel(input: LayeredChartSurfaceAtPixelInput): LayeredChartSurfaceAt | null;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## calculateLayeredChartSurfaceAtPixelWithCatalogueLens

From 2.30.0 (#811): `calculateLayeredChartSurfaceAtPixel` through a catalogue lens or a lens record. The surface of a layered chart
scene that output pixel (x, y)'s center sees, or null where the pixel sees no scene (at 90° and beyond, or outside a circular fisheye's
image circle). `lens.catalogue` is resolved as `simulateCapture` resolves it: on the frame (output × pitch), or on `sensor.profile`'s
whole sensor; its focal length, projection, distortion and image circle, and its focus breathing with `breathing: true`. So for a
capture or view of the same request the answer is the surface the display view's pilot and metering read at that pixel (`framePoint`
is the mapped frame point, in the scene's units; `distanceM` the distance along the axis, the value of a `finite-surface` focus target).

A separate function from `calculateLayeredChartSurfaceAtPixel` so that a caller of that one alone bundles no lens catalogue; the rest
of the input (`scene`, `output`, `pixel`, `subjectDistanceM`, `chartSize`) and its validation are the same. As in a capture,
`lens.catalogue` is refused with `lens.focalLengthMm`, `projection` or `distortion`, a phone lens needs a phone `sensor.profile` (which
takes only the phone lenses), and a subject or focus distance closer than the lens's minimum focus is refused
(`InvalidConfigurationError`).

From 2.31.0 (#838) `lens.catalogue` is any a capture takes, read, checked and refused as a capture reads it, with the capture's texts:
an id, or `{ kind, record, values, bokeh, fast, flare, breathing }` ({@link SimulateCaptureLensCatalogueRecord}). `values` are merged
over the catalogue lens as in a capture, and two of them move the frame point as in the render: `values.distortionMagnitude` (the
corner distortion) and, with `breathing: true`, `values.breathingFraction`. The rest are accepted and ignored, since they do not move
the frame point: `fast`, `flare`, `bokeh` and the other values (each still checked as a capture checks it).

```ts
export function calculateLayeredChartSurfaceAtPixelWithCatalogueLens(input: LayeredChartSurfaceAtPixelWithCatalogueLensInput): LayeredChartSurfaceAt | null;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## LayeredChartSurfaceAtPixelInput

The input of {@link calculateLayeredChartSurfaceAtPixel}: the request's values (see there).

```ts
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
```

## LayeredChartSurfaceAtPixelWithCatalogueLensInput

The input of {@link calculateLayeredChartSurfaceAtPixelWithCatalogueLens}: {@link LayeredChartSurfaceAtPixelInput} with the request's
catalogue lens and, when it has one, its sensor profile.

```ts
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
```
