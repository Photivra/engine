# facade/layered-chart-scene.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## calculateLayeredChartDepths

The depth report of a layered chart scene as a request writes it (`result.scene.layers` reports the same records): per surface,
nearest first, its distance, blur diameter, signed blur radius and whether it lies within the depth of field. The scene is
validated as a request's is (unknown fields and values out of range fail with `InvalidConfigurationError`); the depths do not
depend on the frame's aspect.

```ts
export function calculateLayeredChartDepths(input: { scene: LayeredChartScene; focalLengthMm: number; aperture: number; focusDistanceM: number; circleOfConfusionMm: number;
  pixelPitchMicrometers: number }): LayeredChartDepth[];
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## calculateLayeredChartKernelRadii

From 2.29.0 (#764): the defocus kernel radius of each surface of a layered chart scene, nearest first, and whether it is within
the bound the renderer applies, without building a kernel or rendering. The radius is the one the facade builds: the disc of
`createDefocusDiscSiteKernel` (⌈c/2 − ½⌉ for the blur diameter c in sites, `calculateDefocusCircle`), or with `defocus` bokeh
options (`blades`, `sphericalAberration`, `catsEye`, as `lens.defocus` takes them) the shaped kernel's reach on the surface's
side of the focus plane, on axis (a cat's eye's field zones keep the axis kernel's radius), from the same function the kernel
builder uses.

The bound: a scene of more than one surface takes the layered sum, which refuses a kernel radius above
`LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites` (`disc` without bokeh options, `shaped` with them). A scene of one card and no
back plane renders on the single-plane path: there the bound is `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES` (512), and with a cat's eye
the capture's 64 sites. Only the kernel size is checked: other refusals (options layered scenes do not support, a cat's eye with
`lens.diffraction`) are not. The scene and the bokeh options are validated as a request's are; the lens values follow
`calculateDefocusCircle` (positive and finite, distances beyond the focal length), failing with `InvalidScientificInputError`.
Geometric thin-lens blur (no diffraction), an approximation. It does not take `lens.catalogue` (a catalogue lens's kernels are the
lens's bokeh less its PSF's balancing defocus, formed when the request renders).

```ts
export function calculateLayeredChartKernelRadii(input: { scene: LayeredChartScene; focalLengthMm: number; aperture: number; focusDistanceM: number;
  pixelPitchMicrometers: number; defocus?: { model: "geometric-disc" } & DefocusBokehOptions }): LayeredChartKernelRadius[];
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## LAYERED_CHART_LIMITS

Limits of layered chart scenes. `maximumEdgeKernelRadiusSites` (from 2.29.0, #764): the largest defocus kernel radius, in sites,
the layered sum takes at card edges, for the uniform disc (`disc`, 512: `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES`, as a single
plane) and for a kernel shaped by `lens.defocus` bokeh options (`shaped`, 128; #749); a scene of more than one surface whose
kernel is larger is refused. {@link calculateLayeredChartKernelRadii} checks
a request against them before rendering.

```ts
LAYERED_CHART_LIMITS = Object.freeze({ maximumCards: 16, maximumLightsAcross: 256, maximumCandela: 1e7,
  maximumEdgeKernelRadiusSites: Object.freeze({ disc: DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES, shaped: 128 }) })
```

## LAYERED_VIEW_CPU_SECONDS_BOUND

#807 (2.30.0): the most CPU seconds a display-view render of a layered scene may be estimated at; above it a CPU render is refused
before any site is computed (when it opens its first window; a render the GPU covers opens none and is not bounded), naming the
estimate, the aperture and the largest kernel. The estimate (`estimateDisplayViewRender`'s `cpuSeconds`) is
fitted to seven whole-frame renders of the preset (#822's sweep scenes, 6000 × 4000 sites, 384 px, f/2 to f/8, largest kernel radius 8 to
136 sites; Apple M5 Pro under load), within 21 %: per frame 1.76·10⁻⁸·G·E·R + 1.39·R + 15.1 s, for the largest kernel radius R, G
lattice groups (query offsets) and E point rows in the card edges' bands; a region is estimated by the card edges inside it, each
widened by its card's blur band, and by its own sites (#843, 2.31.0; before, at its share of the frame's sites), times the temporal
midpoints. The second and third terms are per site of the fitted frame (÷ 24·10⁶), so a smaller sensor's frame costs less:
measured on a 600 × 400 frame (96 px, fast, under load) 18.7 s at f/8 and 64.9 s at f/4 against estimates of 17 and 123 s (the edge
term is high where bands of neighboring cards overlap). Paths the fit did not measure (a lens map, a catalogue lens, a moving camera,
`fast: false`) can cost more.

```ts
LAYERED_VIEW_CPU_SECONDS_BOUND = 600
```

## LayeredChartBackPlane

The back plane: an unbounded, lit, neutral or spectral surface behind every card.

```ts
export interface LayeredChartBackPlane {
  distanceM: number;
  /** Default 0.18. */
  reflectance?: ChartReflectance;
  pointLights?: LayeredChartPointLights;
}
```

## LayeredChartCard

One opaque card, in frame units as seen from the lens.

```ts
export interface LayeredChartCard {
  /** Distance from the lens plane, metres. */
  distanceM: number;
  centerU: number;
  centerV: number;
  width: number;
  height: number;
  /** The card's print, resolved in the card's own frame (aspect height / width). */
  scene: ChartScene;
  /**
   * Prints the card's distance in its top-right corner, in the style of seven-segment digits, dark on a light plate. Default false.
   * From 2.30.0 (#813) with its unit: whole millimeters and "mm" under 1 m (tenths under 10 mm), meters and "m" from 1 m with three
   * significant figures, and more decimals (up to three; from 2.31.0, #878, up to five) where the scene's labeled cards would otherwise
   * print the same text. From 2.31.0 (#832) labels under 1 m likewise gain tenths, then hundredths, of a millimeter where they would
   * print the same text.
   */
  depthLabel?: boolean;
  /**
   * From 2.30.0 (#816): prints a dark border (reflectance 0.05, the label's ink) along the card's four edges, 2 % of its shorter
   * side wide, over the chart and the label. Default false; the preset's cards have it unless `border: false`.
   */
  border?: boolean;
  /**
   * From 2.30.0 (#819), derived, on the preset's cards: the characters the depth label prints. A scene ignores it (the label is drawn
   * from `distanceM` and the scene's other labeled cards).
   */
  depthLabelText?: string;
  /**
   * From 2.30.0 (#819), derived, on the preset's cards: the center of the card's Siemens star in frame units (u, v as the card's
   * center), where a distortion-free rectilinear capture renders it. A scene ignores it.
   */
  starCenter?: { u: number; v: number };
}
```

## LayeredChartDepth

Per surface: its distance, blur diameter and whether it lies within the depth of field.

```ts
export interface LayeredChartDepth {
  kind: "card" | "back-plane";
  index: number;
  distanceM: number;
  /** Geometric blur-circle diameter in sites (`calculateDefocusCircle` / pitch); 0 at the focus distance. */
  defocusDiameterSites: number;
  /**
   * Signed blur radius in sites, +c/2 behind the focus plane and −c/2 in front of it: the layered sum's ray map (the image of
   * pupil point P at this surface is offset by this radius times P).
   */
  signedBlurRadiusSites: number;
  /** Between the near and far limits of `calculateDepthOfField` at the circle of confusion. */
  withinDepthOfField: boolean;
}
```

## LayeredChartKernelRadius

Per surface: the defocus kernel radius a request needs and whether the renderer takes it (#764).

```ts
export interface LayeredChartKernelRadius {
  kind: "card" | "back-plane";
  /** Card index in the scene's `cards`, or −1 for the back plane. */
  index: number;
  /** Radius R of the surface's defocus kernel, sites (0 in focus): the kernel the request renders, (2R + 1)² taps. */
  kernelRadiusSites: number;
  /** True when R is within the bound the request's route applies (see {@link calculateLayeredChartKernelRadii}): the request renders this surface's blur. */
  withinBound: boolean;
}
```

## LayeredChartPointLights

Point lights on the back plane: a seeded, jittered grid over the frame.

```ts
export interface LayeredChartPointLights {
  /** Seed of the jitter (an unsigned 32-bit integer). */
  seed: number;
  /** Grid columns and rows over the frame, 1 to 256 each. */
  columns: number;
  rows: number;
  /** Jitter of each light within its grid cell, a fraction of the cell in [0, 1). Default 0.5. */
  jitter?: number;
  /** Luminous intensity of each light, candela, (0, 1e7]. */
  luminousIntensityCandela: number;
  /**
   * From 2.31.0 (#830), derived, on the preset's lights when their intensity is held at `LAYERED_CHART_LIMITS.maximumCandela`: the
   * intensity the preset's rule gives before the hold, candela. A scene ignores it.
   */
  uncappedLuminousIntensityCandela?: number;
  /** Relative spectrum of the lights. Default CIE illuminant A. */
  spectrum?: CaptureIlluminant;
}
```

## LayeredChartScene

A layered chart scene (`scene.kind: "layered-chart"`).

```ts
export interface LayeredChartScene {
  kind: "layered-chart";
  /** 1 to {@link LAYERED_CHART_LIMITS}.maximumCards cards, nearest first, at strictly increasing distances. */
  cards: readonly LayeredChartCard[];
  backPlane?: LayeredChartBackPlane;
}
```

## LayeredFrameRectangle

A frame-unit rectangle, u0 ≤ u ≤ u1, v0 ≤ v ≤ v1.

```ts
export interface LayeredFrameRectangle { u0: number; v0: number; u1: number; v1: number }
```

## ResolvedLayeredChartScene

The exact contract is declared below; use the domain guide for assumptions and staged integration.

```ts
export interface ResolvedLayeredChartScene {
  kind: "layered-chart";
  /** Cards nearest first, then the back plane when there is one. The last surface is the far surface (rect null). */
  surfaces: readonly ResolvedLayeredSurface[];
  /** True for one card and no back plane: a single-plane chart scene (the facade's existing path). */
  singlePlane: boolean;
  /** Frame aspect (height / width) the scene was resolved for. */
  aspect: number;
}
```

## ResolvedLayeredSurface

One resolved surface, nearest first.

```ts
export interface ResolvedLayeredSurface {
  kind: "card" | "back-plane";
  /** Card index in the scene's `cards`, or −1 for the back plane. */
  index: number;
  distanceM: number;
  /** The surface's rectangle in frame units; null for the far surface, which has no edge. */
  rect: LayeredFrameRectangle | null;
  /** Reflectance materials of the surface's print. */
  materials: ResolvedChartScene["materials"];
  /** The material at a frame point (u, v as seen from the lens), defined everywhere (prints continue beyond their card). */
  materialAt(u: number, v: number): number;
  /** Back plane with lights: the lights' frame positions and spectral intensity, W·sr⁻¹·nm⁻¹. */
  lights?: { u: Float64Array; v: Float64Array; pitchU: number; pitchV: number; columns: number; rows: number; intensityAt(nm: number): number };
}
```
