# Layered chart scenes

A layered chart scene (#652, 2.27.0) puts several flat, opaque, fronto-parallel cards at different distances in one frame,
in front of an optional back plane with point lights, so that focus, background blur and the shape of out-of-focus
highlights can be seen side by side. Each site's defocus comes from the depth of the surface it sees, integrated per site
on every render path, with occlusion handled in both directions: a blurred front card spreads over the card behind it, and
a blurred background is cut off at a sharp front edge.

Source: `src/facade/layered-chart-scene.ts` (schema, validation, presets, depth report), `src/facade/layered-scene-signal.ts`
(the layered sum and the display view's expected signal), `src/facade/layered-scene-provider.ts` (the capture's and ideal
reference's scene provider).

## Using it

```ts
import { prepareLayeredChartScenes, resolveLayeredChartPreset, simulateCapture } from "@photivra/engine";

await prepareLayeredChartScenes(); // once per realm: loads the layered-scene code (a lazy chunk)
const scene = resolveLayeredChartPreset({ scale: "tabletop", focusDistanceM: 1, lens: { focalLengthMm: 50 } });
const result = await simulateCapture({ scene, subjectDistanceM: 1, lens: { focalLengthMm: 50, fNumber: 4, focusDistanceM: 1 },
  exposure: { mode: "manual", shutterSeconds: 1 / 125, iso: 100 }, output: { width: 600, height: 400 } });
result.scene.layers; // per card and the back plane: distance, blur diameter, within the depth of field
```

The centers of the Siemens stars hold detail finer than one pixel. With the defaults this capture samples each site at its
center, has no anti-aliasing filter and demosaics bilinearly, so that detail aliases: the star centers show false patterns and
false color. [Pixel aperture](QUICK_START.md#pixel-aperture-23) and [Anti-aliasing filter](QUICK_START.md#anti-aliasing-filter)
in the quick start describe the options that reduce it, and what each costs.

- `simulateCapture`, `simulateIdealReference`, `simulateDisplayView` and `prepareDisplayView` take `scene.kind: "layered-chart"`
  once `prepareLayeredChartScenes()` has run in the realm; before it a layered request fails with a message saying so. As for
  image-plane scenes (`prepareImagePlaneScenes()`), the dynamic import in that function is the only reference to the layered code,
  so a bundle that never imports it carries none of its bytes (about 10 KB gzip).
- A layered scene implies `lens.defocus: { model: "geometric-disc" }` (recorded as a `lens.defocus` default); the bokeh options
  of `lens.defocus` (blades, spherical aberration, the cat's eye) shape every surface's kernel.
- `subjectDistanceM` is the framing reference: the frame's width in metres is taken at that distance (frame units are angles, so
  each surface's metres per frame unit scale with its own distance). Each surface's defocus is that of its own distance.
- The result's `scene.layers` is the depth report below; `scene.preset` is `"layered-chart"`; the `scene.layers` assumption
  records the route, the occlusion rows, each surface's kernel radius and whether a cat's eye shapes them.
- Metering, white balance and the display view's pilot read, at each frame point, the surface its chief ray meets, sharp and
  without the point lights (the meter reads the scene before the lens; the lights are single lattice cells).
- The ideal reference of a layered scene reads the layered sum without diffraction (defocus and occlusion are the scene's depth
  structure) at the pixel-aperture nodes, with the full occlusion rows by default. It keeps the rectilinear, distortion-free
  lattice (no camera effects), whatever the request's lens.
- From 2.29.0 (#744): `lens.projection`, `lens.distortion` and `lens.vignetting` apply to layered scenes. The sum moves to the
  sensor's site lattice through the lens (see [Through a lens](#through-a-lens-2290)). A fisheye renders only while every point the
  request reads stays under 75° off the axis (15° inside the horizon); beyond that it is refused with the angle found.
- From 2.29.0 (#745): `illumination` (mixed lighting) lights each surface point by the blend and point sources at its own frame
  point, as one light field over the frame's angles: an approximation, with no shadows between surfaces and no falloff with depth.
  A back plane's point lights keep their own spectrum. Metering, white balance and the pilot read the chief ray's surface under the
  blend, as the single-plane mixed path does.
- From 2.29.0 (#761): `chartSize` sets the meters per frame unit of the cards: they are placed in chart units, u = ±1 at the chart's
  left and right edges at `subjectDistanceM` (and v = ±heightM / widthM at its top and bottom), and the far surface continues
  beyond the chart, as the frame does without it; there is no surround, so `chartSize.surroundReflectance` is refused.
  `scene.chart` reports the chart's image size as for a single-plane chart.
- From 2.29.0: `view.focusMask` on `simulateDisplayView` and `PreparedDisplayView.render` returns an in-focus guide per display
  pixel ([DISPLAY_VIEW.md](DISPLAY_VIEW.md#in-focus-mask-2290)): for a layered scene the chief ray's surface at each pixel center,
  through the lens.

### Tap to focus (#747)

`calculateLayeredChartSurfaceAt({ scene, aspect, u, v })` gives the surface the chief ray through a frame point sees and its
distance along the axis (the `finite-surface` focus target). With a rectilinear lens a pixel center (x, y) of a W × H frame is
u = (x + ½ − W/2)·2/W, v = −(y + ½ − H/2)·2/W:

```ts
const at = calculateLayeredChartSurfaceAt({ scene, aspect: H / W, u: (x + 0.5 - W / 2) * 2 / W, v: -(y + 0.5 - H / 2) * 2 / W });
const focused = await simulateCapture({ ...options, lens: { ...options.lens, focusDistanceM: at.distanceM } });
```

`calculateLayeredChartSurfaceAtPixel({ scene, output: { width, height }, pixel: { x, y }, sensor: { pixelPitchMicrometers }, lens:
{ focalLengthMm, focusDistanceM?, projection?, distortion? }, subjectDistanceM, chartSize? })` maps the output pixel's center through
the request's lens with the engine's own mapping (the one the view's pilot reads) and returns the same record, or null where the
pixel sees no scene (90° and beyond, or outside a fisheye's image circle). For a catalogue lens or a lens record, call
`calculateLayeredChartSurfaceAtPixelWithCatalogueLens` (2.30.0, [#811](https://github.com/Photivra/engine/issues/811)) with the
same input and `lens: { catalogue, focusDistanceM? }` (an id, or a capture's whole `lens.catalogue` record), `sensor:
{ pixelPitchMicrometers?, profile? }`. It resolves them as a capture does: the lens on the frame or on the profile's whole sensor,
with its projection, distortion, image circle and, with `breathing: true`, its focus breathing. From 2.31.0
([#838](https://github.com/Photivra/engine/issues/838)) it takes a capture's whole `lens.catalogue`, read and refused as a capture
reads it: `values.distortionMagnitude` and, with `breathing: true`, `values.breathingFraction` move the frame point as in the
render; `fast`, `flare`, `bokeh` and the other values are checked and ignored. It is a separate function so that an application using only
`calculateLayeredChartSurfaceAtPixel` bundles no lens catalogue.

## The scene

```ts
scene: {
  kind: "layered-chart";
  cards: { distanceM: number; centerU: number; centerV: number; width: number; height: number;
           scene: ChartScene; depthLabel?: boolean; border?: boolean }[];
  backPlane?: { distanceM: number; reflectance?: ChartReflectance;
                pointLights?: { seed: number; columns: number; rows: number; jitter?: number;
                                luminousIntensityCandela: number; spectrum?: CaptureIlluminant } };
}
```

- **Cards** (1 to 16) are listed nearest first, at strictly increasing distances. Each is placed in frame units **as seen
  from the lens** (u = ±1 at the frame's left and right edges, v up): a frame unit is the same angle at every depth, so a
  farther card covers more metres for the same frame units. `centerU` and `centerV` are within ±10 (from 2.31.0, #830; ±4
  before), the frame's reach at the largest aspect the preset takes. A card's `scene` is any chart preset, resolved in the card's
  own frame (u = ±1 at its left and right edges, aspect = height / width), as a composite element is. Cards are opaque.
  `depthLabel: true` prints the card's distance with its unit (seven-segment-style glyphs, dark on a light plate) in its
  top-right corner (2.30.0, #813): whole millimeters and `mm` under 1 m (tenths under 10 mm), meters and `m` from 1 m with
  three significant figures (whole meters from 100 m), and, where two labeled cards of the scene would print the same text,
  the fewest extra decimals (up to three; from 2.31.0, #878, up to five, hundredths of a millimeter: "1.9998 m",
  "998999.99988 m") that tell them apart. From 2.31.0 (#832) the labels under 1 m are told apart the same way, with tenths
  and then hundredths of a millimeter ("299.5 mm", "299.8 mm"). Labels that did not repeat are unchanged. Past hundredths of
  a millimeter a caller's scene is drawn as given; the preset refuses labels that still repeat, in either unit (#832, #878):
  with `spacing`, naming `spacing.firstStepM`; without it, naming `focusDistanceM` (a focus distance far smaller than the
  scale's first step). The glyphs shrink if the text would not fit the card's width.
  `border: true` (2.30.0, #816) prints a dark border (reflectance 0.05, the label's ink) along the card's four edges, 2 % of
  its shorter side wide, over the chart and the label; it is part of the card's print, so it takes the card's distance,
  defocus and light. A card's print is drawn by code loaded with `prepareLayeredChartScenes()` (a chunk of its own, shared
  with the preset).
- **The back plane** is an unbounded surface beyond the farthest card, neutral or spectral (default reflectance 0.18), lit
  by the scene's illuminant like the cards.
- **The far surface** (the back plane, or the farthest card without one) has no edge: its print continues beyond its
  rectangle, as a single-plane chart's does. One card without a back plane is therefore a single-plane chart scene and
  renders on the single-plane path, byte for byte as before.
- **Point lights** are a seeded, jittered grid over the frame (`columns` × `rows`, each light within `jitter` × its grid cell
  of the cell's centre, default 0.5). Each light has luminous intensity I_v (cd) and the relative spectrum S of `spectrum`
  (default CIE illuminant A), so its spectral intensity is I_e(λ) = k·S(λ) W·sr⁻¹·nm⁻¹ with k = I_v / (683 ∫ S ȳ dλ), the
  photometric definition evaluated with the same 1 nm quadrature as the illuminant scale.

## The depth report

Per card and for the back plane, nearest first: `{ kind, index, distanceM, defocusDiameterSites, signedBlurRadiusSites,
withinDepthOfField }`. `kind` is `"card"` or `"back-plane"` and `index` the card's index in `cards` (−1 for the back plane);
`defocusDiameterSites` is the blur circle c = f²·|s − d| / (N·d·(s − f)) of `calculateDefocusCircle` divided by the site pitch;
`signedBlurRadiusSites` is +c/2 behind the focus plane and −c/2 in front of it (the layered sum's ray map); and
`withinDepthOfField` is true between the near and far limits of `calculateDepthOfField` at the request's circle of confusion,
so callers can label the cards. `result.scene.layers` reports these records, and `calculateLayeredChartDepths({ scene,
focalLengthMm, aperture, focusDistanceM, circleOfConfusionMm, pixelPitchMicrometers })` returns them for a scene as a request
writes it (validated as a request's is; the depths do not depend on the frame's aspect).

## Model

A thin lens focused at s, geometric optics. The ray through image point p and pupil point P (pupil-radius units) meets the
surface at depth d at p − ρ_d·P on the site lattice, with ρ_d = σ·c_d/2 the signed blur radius in sites (σ = +1 behind the
focus plane, −1 in front of it). Because frame units are angles, the chief ray's point is the same lattice point at every
depth, and the pupil's image turns over between the two sides of the focus plane. The irradiance at p is the mean over the
pupil of the radiance of the first surface each ray meets:

```formula
E(p, λ) ∝ ∫ P(a) · L_first(p, a, λ) da / ∫ P(a) da
```

This is the thin-lens camera of distributed ray tracing (Cook, Porter and Carpenter, "Distributed ray tracing", SIGGRAPH
1984; Pharr, Jakob and Humphreys, *Physically Based Rendering*, 4th ed., §5.2.3, free online; survey: Barsky and Kosloff,
"Algorithms for rendering depth of field effects in computer graphics", 2008). It is an approximation: geometric optics, an
ideal thin lens, flat opaque Lambertian cards, no light scattered between surfaces.

## Evaluation on the site lattice

Surface k's defocus kernel D_k is the single-plane path's own kernel at its depth: the disc of `lens.defocus` (the exact
cell areas of `createDefocusDiscSiteKernel`), or the shaped kernel of the blades and spherical aberration. Its tap t stands
for the pupil region P ∈ cell(t)/ρ_k (the whole pupil for a kernel of radius 0). The spectral radiance reaching lattice
point p is

```formula
S(p)[n] = Σ_k Σ_t D_k(t) · V_k(p, t) · L_k(p − t)[n]
```

with V_k(p, t) the share of tap t's pupil region whose rays hit surface k (inside its rectangle) and pass every nearer
card. Cards are axis-aligned rectangles, so each card edge is a line of constant Px or Py in the pupil:

- V is 0 or 1 when the region's ray boxes lie inside or outside the rectangles.
- Otherwise the region is integrated in rows of Py. Along a row the open part is exact: the pupil's chord, minus (or within)
  each rectangle's interval in Px. The rows are split at every card edge's Py, so within a segment only the chord changes.
  There are n rows per site of the widest footprint the region's rays have on a card they cross, and at least n per region:
  n = 4 (fast) or 16 (full), midpoints weighted by row height.

Each site integrates its own channel response at the site, from the spectra, as on every other path:
μ_c(x) = Σ_o w_o Σ_n A_c(λ_n) · Σ_s K_n(s) · S(x + o − s)[n], over the query offsets o (pixel aperture, anti-aliasing spots)
and, with `lens.diffraction`, each node's diffraction kernel K_n (the single-plane path's "diffraction convolved with the
disc" approximation, applied per layer).

- **Away from card edges** a lattice point whose rays all reach one surface has V = 1 there and 0 elsewhere: its value is
  that surface's single-plane sum. A site whose lattice points all see one surface takes the single-plane sum of that
  surface with its combined kernels (the per-layer kernel convolved with each node's diffraction kernel; never the regrouped
  runs); the other sites ("edge sites") take the layered sum. Both use the
  same per-layer kernels, so there is no seam between them beyond rounding.
- **Point lights** are part of the back plane's radiance on the lattice: the lattice cell that holds a light has its radiance
  raised by I_e / A, A the cell's area on the back plane (paraxial, (g·m_B)² with g the frame units per site and m_B the back
  plane's metres per frame unit), so the cell emits the light's power. The sum then spreads it exactly as it spreads the back
  plane: a light renders as the back plane's aperture image (disc, blades, cat's eye) at the back plane's blur, cut by nearer
  cards. In focus a light's energy goes to the site that holds it. A light's position is quantized to its lattice cell (at
  most half a site), and two lights may not share a cell: a request where two lights lie closer than one site on both axes
  (a grid pitch of at most one site, or neighbours brought together by the jitter) is refused, rather than one light being
  lost.
- **The cat's eye** (`lens.defocus.catsEye`): the single-plane display view refuses it (its tables hold one kernel), but the
  layered sum reads each lattice point's kernel from the capture's field zones (each zone's shaped kernel at its centre's field
  point), so layered scenes render it in the view as the capture does. Those sites all take the layered sum.

### Fast and full

The row count is the one choice: `fast` takes 4 rows per site of footprint and the full method 16. They differ by more than
the equivalence tolerance, so both are kept, as `fast` (registry entry `scene.layers/occlusion-samples`): fast for the
display view and sRGB samples, full for exports, `simulateIdealReference` and `fast: false`.

### Caches

Spectral lattice tiles (`spectral-lattice-tiles.ts`, 32 × 32 points) hold, per surface and lattice group, each lattice
point's spectral radiance L_k at the nodes, and per lattice group the sum S at the nodes. Nothing holds a channel response
summed over the spectrum, and nothing is keyed by material or level. Every value depends only on its lattice point, so
regions and parts equal the whole view bit for bit, and tiles dropped and recomputed have the same bits. The store is
bounded: 64 MiB by default, half for the surfaces' radiance with its row sums and half for S. The 16 surface tiles summed last
stay in memory after the store drops them, up to 16 tiles more (2.9 MiB at 20 spectral nodes).

The layered sum reads each surface in bands of 32 lattice rows, or point by point where the store keeps every point's kernel
but not the block's tiles (2.31.0, [#888](https://github.com/Photivra/engine/issues/888)). In a band, the kernel rows that fall
in one band of 32 lattice rows are summed for every point of a row of S before the next band, so the store needs one band of
one surface at a time, at most ⌈(2R + 32)/32⌉ + 1 tiles for a kernel radius of R sites: 34 tiles at the 512-site bound, where
the default store holds 177 tiles at 20 spectral nodes (a 20 nm step). The tile-aligned blocks a capture reads need
2⌈R/32⌉ + 1 tiles (33 at the 512-site bound), the count the surface tiles' node chunks are sized for. At a spectral step so fine that the store cannot hold
one band, the surface tiles hold the nodes in chunks (107 nodes at a 512-site radius), and each chunk's fill computes the
point's whole spectrum. A capture fills the rows of S that the sites below in its band of 32 rows will read, where the store
keeps the band's tiles of S. Before 2.31.0 the sum read point by point and needed one point's whole disc (about 900 tiles at
512 sites); a disc larger than the store was filled again for each lattice point. Measured on a 12 × 8 capture of a card at
1 m in front of a back plane at 100 m, 20 nm step (4 CPUs, load 5.5 to 7.8, one or two runs each): radius 300 sites 21.3 s
before and 1.8 to 2.1 s after, radius 512 66.1 s and 4.8 to 5.1 s, radius 150 0.53 s and 0.58 s; the same bits. What
remains: each row of S fills the tiles of its reach again when the surfaces' tiles over that reach are more than the store
holds.

### The capture

The capture's and ideal reference's provider answers each environment query of a lattice point with that point's value of
the same sum (after diffraction), and the environment declares no further PSF. Capture and view therefore form the same
per-site sum and agree within 1e-9 relative.

2.29.0 (#751): a capture's expected electrons per site are the layered signal of the capture's own lattice (the values its provider
answers with, integrated against each site's channel response over its query offsets, spectral nodes and temporal midpoints), the
tabulated native RAW path that single-plane charts take. One site of each CFA phase runs the full environment chain, and its readout
must be reproduced bit for bit and its electrons within 1e-9; otherwise the environment chain renders the frame. The sensor stage
is the native one with each site's own seeds. Measured on the issue's frame (the tabletop preset, 192 × 128 output of 187.5 µm
sites, 50 mm at f/4 focused at 1 m, default options; Apple M5 Pro, Node 26.13.1, load average about 4, the fastest of four runs in
one process): the environment chain 238 ms, the tabulated path 22 ms, a single-plane Siemens star 16 ms. The RAW codes equal the
chain's code for code there and in `test/layered-scene-wiring-wave4.test.ts` (still, rolling-shutter rotation and a catalogue lens). A
profile of the chain on that frame puts most of its time in the per-site record checks of the environment and almost none in the
layered sum itself.

### Through a lens (2.29.0)

With `lens.projection`, `lens.distortion` or `lens.vignetting` (#744) the lattice is the sensor's site lattice in image space, as
the single-plane image-space path has it (#548). A lattice point's sensor point goes through the lens (the inverse distortion,
then the projection) to a field direction, which is one frame point on every surface (frame units are angles); its field factor
(vignetting throughput times the distortion's area factor) multiplies each surface's radiance there. Defocus and occlusion stay on
the lattice. Near a lattice point each card edge, a curve in image space, is taken as its tangent line, an approximation of second
order in the edge's curvature that is measured at every point; where it deviates by more than 1/32 site, each kernel tap takes its
own tangents. Every site takes the layered sum (the single-surface shortcut does not read the lens).

The capture's environment declares the request's lens field mapping and vignetting, and the provider keys each query by its
lattice point through the lens and divides by the query point's field factor, so the capture and the view form the same per-site
sum (within 1e-9 relative, `test/layered-scene-wiring.test.ts`). The display view's pilot reads the frame point its planar point
maps to.

Fisheyes: the frame coordinate (tan θ) grows without bound toward the horizon, so a layered request with a fisheye projection is
refused when any point it reads (the outer sites widened by the lattice's reach) looks 75° or more off the axis at any temporal
midpoint (2.29.0; from 2.30.0 every midpoint of a global shutter is checked, and each row's own under a rolling shutter, so camera
rotation or hand shake that turns the rays past 75° during the exposure is refused; #797). The limit stays in 2.30.0: measured
against a brute-force integration of the aperture on a 12 mm equisolid fisheye, card edges are within the layered bounds under
85° (0.33 % full, 0.90 % fast) but not from 85° to 90° (2.2 %) or where a site's reach crosses the horizon (32 % to 60 %). The two catalogue fisheyes read such points on every frame (their focal lengths scale with the frame), so a
layered request with either is refused.

### A catalogue lens (2.29.0)

With `lens.catalogue` (#741) the lattice maps through the lens's own distortion, vignetting and projection as above. Each surface's
kernel is the lens's bokeh (its blades and spherical aberration, and on the full method its cat's eye per field zone) for the signed
blur σ·c − b, b = 8·N·W040/p the balancing defocus of the lens's PSF, as the single-plane catalogue path forms it. The lens's PSF,
built without a defocus kernel and with its axial and lateral color, follows the sum at each spectral node per field zone: 64 zones
along the long side on the fast method (`lens.catalogue/view-psf-zones`), zones of one site on the full one, for the capture and the
view alike. The axial color stays in the PSF: surfaces on either side of the focus plane do not fringe in opposite colors (a
per-wavelength blur was measured against the lens's defocused wave PSF and not taken). Occlusion uses each
surface's nominal thin-lens ray map σ·c/2 (an approximation, measured in `test/layered-catalogue-kernels.test.ts`). The
`scene.layers` assumption reports `catalogue: { kernels, signedBlurSites, psfZoneSites, breathingScale }`. `lens.catalogue.flare` is
refused with layered scenes (its veil is formed from a single-plane scene's materials).

Focus (#748): with `lens.focusScatter` every surface's blur and kernel are computed at the sampled focus, and `result.scene.layers`
reports the blur there; the frame keeps the requested focus's thin-lens framing, as on the single-plane path, so the depths,
kernels and report equal those of a request focused at the sampled focus but the pixels do not (the framing differs). With
`lens.catalogue.breathing` every surface's frame point scales by 1 + Δ (the lattice's frame scale 1 / (1 + Δ)), as the single plane's
distance does: a card larger than the frame renders as the single-plane catalogue view of its print with breathing (equal there to
1e-9 relative on the full method), and a card edge moves by the predicted u₀·(w/2)·(1/(1 + Δ) − 1) sites within one site.

### Camera motion (2.29.0)

A camera rotation about the entrance pupil has no parallax (#746): frame units are angles, so every surface moves together and the
rotation is a change of the lattice's direction map at each instant. `motion.angularVelocityRadPerSec` and `motion.handheld` turn
each look direction by one rotation matrix per instant; each temporal midpoint is one layered sum, and a site's value is the mean
over its midpoints (the environment's: 8 on a fast request, 16 on an exact one, as on flat scenes). Against the mean of 64 still
renders, 16 midpoints are 0.95 % of the local swing on a moving edge (the temporal quadrature of sharp moving edges, which the
single-plane path shares; `test/layered-scene-motion.test.ts` keeps it below 1 %). A rolling shutter reads every row at its own
instants (no row bands: the bands measured 0.18 code RMS against every row, and every row costs about 1.1× the bands); one whose
rolling readout scans by columns is refused. `motion.subject` stays refused (which surface moves is not defined by the request).

Cost: every site of a moving camera takes the layered sum once per midpoint. Measured at module level (the layered
benchmark's 192 × 128 region on card 2's edge, 50 mm f/2 at 1 m, 6 µm, radii 3 1 0 1 3 8 sites, 21 spectral nodes, load about 7):
15 to 22 µs per site and midpoint, against 15.5 µs per site still through the lens map. A request is refused before any lattice
is built when its sites (a capture's region or raster, a view's footprint with its reach) times its midpoints pass 2²⁴, the layered
sums of a still camera's largest default frame (4096 × 4096 sites); the message gives the numbers. `estimateDisplayViewRender`
counts the midpoints.

### On the GPU (2.29.0)

A layered view on the planar map (a still, rectilinear, distortion-free camera, one illuminant, no cat's eye zones) renders on the
GPU under `gpu: "auto"` or `"require"` (#750): its own on-demand chunk sums the taps and sites in float32 within the a-priori bound
the result reports, each tap's visibility the CPU reference's, computed on the host in float64. Other layered views render on the
CPU, labeled `unsupported-on-backend` with the reason (docs/WEBGPU.md).

## Accuracy

Measured by the module tests (`test/layered-scene-*.test.ts`):

| Check | Full (16 rows) | Fast (4 rows) | Bound |
| --- | --- | --- | --- |
| One surface against the single-plane signal | bit for bit | bit for bit | identical |
| Edge spread of each card against the disc of `calculateDefocusCircle` (edge on a cell boundary) | < 1e-9 | < 1e-9 | lattice bound |
| Occlusion edges against a brute-force aperture integration (64 × 64 staggered pupil points per site; front edge over a far plane), worst share of the local swing | 0.09 % | 0.03 % | 0.5 % full, 2 % fast |
| The same against 1024 × 1024 pupil points | 0.005 % | 0.07 % | |
| Energy: white cards at four depths over a white back plane, worst deviation from flat | 0.009 % | 0.08 % | 0.2 % full, 1 % fast |
| A point light: summed electrons against the in-focus light | < 1e-9 relative | < 1e-9 relative | 1e-9 |
| A point light: radius from the second moment against c/2 | < 1 % | | |
| Capture against view, per site, with a pixel aperture and diffraction | < 1e-9 relative | < 1e-9 relative | 1e-9 |

The brute-force reference staggers its pupil grid (each row and column shifted by an irrational fraction of a step): an
aligned 64 × 64 grid moves a whole column of points across an axis-aligned card edge at once, an error of up to about 1 %
of the pupil on its own.

## Presets

`resolveLayeredChartPreset({ scale, cards?, focusDistanceM, lens, aspect?, pointLights?, spacing?, border? })` lays out a staircase: `cards`
cards (default 5) with one at the focus distance, each farther card up and to the right of the one in front and overlapping
it, each showing a Siemens star and its depth label inside a dark border (`border: false` leaves the border out; 2.30.0,
#816, which changed the preset's pictures for every caller, as the label's unit did), and a back plane with a 12-column grid of point lights two steps beyond
the farthest card (the steps continue the geometric series behind the focus plane: the back plane is at the distance the
series would give a card two places farther back).

- **Spacing**: behind the focus plane the steps grow geometrically from the scale's first step by a ratio of
  1.5, d_i = s + first·(1 + 1.5 + … + 1.5^(i−1)): `macro` 1 mm, `tabletop` 10 mm (at about 1 m), `large` 250 mm (at about 5 m).
  In front of it the cards are symmetric in defocus: c is proportional to |s − d|/d, so the card matching d_i is at
  s·d_i / (2·d_i − s), whatever the lens. More cards therefore sit where sharpness changes fastest.
- **A caller-set spacing** (2.30.0, #812): `spacing: { firstStepM?, stepRatio? }` replaces the scale's first step and the
  ratio (1 to 100; 1 gives equal steps); either may be left out, and without `spacing` the scene is the same as before, bit
  for bit. The mirroring in front and the back plane two steps beyond the farthest card stay. A wider spacing shows more of
  the change in blur and costs more to render: each surface's blur grows with its distance from the focus plane, the layered
  sum's work at a card edge grows with the square of the kernel radius, and a scene whose largest kernel radius is beyond
  `LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites` is refused. `calculateLayeredChartKernelRadii` gives every surface's
  radius for a lens, aperture and pixel pitch before rendering; [Render cost of whole views](#render-cost-of-whole-views-2300)
  gives the measured cost against aperture and spacing and the practical range. Refused, naming the option: a first step that is not above
  0, a ratio under 1, a nearest card within 1 % of the focal length, steps so small that two surfaces fall at one
  distance, a back plane beyond 1e6 m (from 2.31.0, #876, also without `spacing`: a focus distance within the back plane's
  distance behind it of 1e6 m, from 2.5 mm for `macro` with 1 card to 5.2 m for `large` with 9, naming `focusDistanceM`),
  and (2.31.0, #832, #878) cards that print the same depth label at hundredths of a millimeter, in either unit: with
  `spacing`, steps too small (`spacing.firstStepM`); without it, a focus distance far smaller than the scale's first step
  (`focusDistanceM`).
- **What each card shows** (2.30.0, #819): every preset card also carries `depthLabelText`, the characters its label
  prints ("976 mm", "1.01 m"), and `starCenter`, the center of its Siemens star in frame units, where a distortion-free
  rectilinear capture renders it. Both are derived from the code that draws them; a scene ignores them as input.
- **The star's size** (2.31.0, #831): the star is 0.495 of the card's half-width in radius, unless at that size it would
  reach the border's band or the label's plate, as it does on the short cards of a wide frame (for the tabletop preset at
  1 m, below a frame aspect of 0.68 with 1 card to 0.21 with 9; the border alone below 0.43 to 0.13). There it is sized to
  the card's shorter side (its element half that side wide) and clears both; the one-card preset at the default aspect is
  such a case.
- **The closest focus distance** (2.30.0, #818): `calculateLayeredChartPresetFocusLimit({ scale, cards?, lens, spacing?,
  nearestCardDistanceM, focusDistanceM? })` returns `minimumFocusDistanceM`, the smallest focus distance at which the preset
  with the same inputs puts its nearest card at or beyond `nearestCardDistanceM` (a lens's minimum focus distance, say), and
  `depthRange` (the nearest and farthest card and the back plane) at `focusDistanceM`, or at the returned distance without
  it. The nearest card stands at s(s + S)/(s + 2S), S the sum of the first ⌊(cards − 1)/2⌋ steps, so the answer is a closed
  form; it is never a focus distance the preset refuses. From 2.31.0 (#881) the answer is checked as the preset checks
  it, whether or not `focusDistanceM` is given: an answer the preset refuses is thrown, with the preset's own message where
  `spacing` is given, else naming `nearestCardDistanceM` (an answer whose back plane is beyond 1e6 m, or whose depth labels
  repeat). From 2.31.0 (#834), a `focusDistanceM` the preset refuses (a nearest card within 1 % of the focal length, a back
  plane beyond 1e6 m (#876), cards that print the same depth label at hundredths of a millimeter (#832, #878), or with
  `spacing`, two surfaces at one distance) still returns `minimumFocusDistanceM`, with `depthRange: null` and `refusal: { message, details }`, the preset's message
  and the distance it states as data (#820). Without such a distance there is no `refusal`. For the tabletop preset with
  a 50 mm lens, `nearestCardDistanceM: 0.3` and `focusDistanceM: 0.05` (a nearest card at 38 mm), the call returns
  321.6 mm and the refusal.
- The lights' intensity, 0.05 cd per square metre of back-plane distance, gives each scale the same illuminance at the lens;
  it is a starting value, to be revisited with the spacing once the presets can be looked at. From 2.31.0 (#830) it is held
  at the scene's limit, `LAYERED_CHART_LIMITS.maximumCandela` (1e7 cd), which the rule passes for a back plane beyond about
  14,142 m; the lights then carry `uncappedLuminousIntensityCandela`, the rule's value, and are dimmer than the rule gives.
  The scene the preset returns is then one the scene validation accepts (it refused such far scenes before).
- A preset whose nearest card would be within 1 % of the focal length is refused.

## Render cost of whole views (2.30.0)

A layered display view's CPU cost follows the scene's largest defocus kernel radius far more than the view's size: the layered
sum runs on the frame's sites at card edges, whatever the display size, and its work at an edge site grows with the square of the
radius. The radius grows with the aperture (about 1/N) and with each surface's distance from the focus plane, so a wider
`spacing` ([Presets](#presets)) and a back plane far behind the focus cost the most. `calculateLayeredChartKernelRadii` gives every
surface's radius before rendering.

**The bound (#807).** A CPU render of a layered view whose estimated cost is above 600 CPU seconds
(`LAYERED_VIEW_CPU_SECONDS_BOUND`) is refused when it opens its first window, before any site is computed, with a message naming
the estimate, the f-number and the largest kernel's radius. `estimateDisplayViewRender(prepared, view).cpuSeconds` returns the
estimate without rendering (null for other scenes). From 2.31.0 ([#843](https://github.com/Photivra/engine/issues/843)) a
region is estimated by the card edges inside it, each widened by its card's blur band (R_j + 1 sites), and by its own sites, so a
region of a refused view away from the blurred edges can render; a region's render took 0.20 to 1.64 times its estimate on #807's
frame (`docs/benchmarks/2026-12-12-layered-region-estimate.json`). Before 2.31.0 a region was estimated at its share of the
frame's sites; temporal midpoints multiply the cost. A render on the GPU reads the signal's lattice, opens no CPU window and is not
bounded. The estimate is per frame

```formula
t = 1.76·10⁻⁸·G·E·R + 1.39·R + 15.1 s (the last two terms per site of a 6000 × 4000 frame)
```

for the largest kernel radius R, G lattice groups (query offsets) and E point rows in the card edges' bands, fitted by least
squares in relative error to seven whole-frame fast views at 384 px (tabletop 1x and 4x f/2, macro 1x f/2 and 2x f/4, large 4x
f/2, and the #807 frame at f/8 and f/2; 6000 × 4000 sites, an Apple M5 Pro under load). It is within 21 % on all seven (large 4x
f/2 is the worst at −21 %; the #807 frame: 225 s estimated against 218 s measured at f/8, 9,945 s against 10,178 s at f/2). It
scales with the machine's speed, and a render can cost more with `fast: false`, a lens map, a catalogue lens or a moving camera,
which the fit did not measure.

Measured cost (#822's sweep, the 2.30.0 record `docs/benchmarks/2026-12-06-layered-scenes-sweep-after.json`): whole 384 × 256
views of `resolveLayeredChartPreset` scenes on a 6000 × 4000 sensor of 6 µm sites, an ideal 50 mm lens, a 2 × 2 box pixel aperture,
`fast: true`, on the CPU; each cell is the largest kernel radius in sites and the CPU seconds of prepare and render (Apple M5 Pro,
Node 26.13.1, December 6, 2026, three paired processes at a time, load average mostly under the core count). "Refused (cost)" is
the 600 s bound above, "refused (kernel)" the 128-site bound of a shaped kernel, "> 240 s" a render stopped at the sweep's bound,
and "not run" a case whose chain with smaller kernels did not finish within 240 s (at 768 px the same requests are refused by the
cost bound). The 768 × 512 view of the same request costs 1.0 to 1.4 times as much.

| Scene, spacing | f/8 | f/4 | f/2.8 | f/2 | f/1.4 | f/8, 7 blades | f/2, 7 blades |
| --- | --- | --- | --- | --- | --- | --- | --- |
| macro at 0.2 m, default | 7: 20 s | 14: 34 s | 19: 46 s | 27: 72 s | 39: 122 s | 7: 22 s | 29: 106 s |
| macro at 0.2 m, 2x first step | 13: 32 s | 26: 71 s | 37: 119 s | 52: 215 s | 75: refused (cost) | 14: 40 s | 56: > 240 s |
| macro at 0.2 m, 4x first step | 24: 62 s | 49: 200 s | 69: > 240 s | 97: not run | 139: not run | 26: 89 s | 104: refused (cost) |
| tabletop at 1 m, default | 2: 15 s | 4: 17 s | 6: 19 s | 8: 22 s | 12: 29 s | 2: 15 s | 9: 25 s |
| tabletop at 1 m, 2x first step | 4: 16 s | 8: 22 s | 11: 27 s | 15: 36 s | 22: 56 s | 4: 16 s | 16: 46 s |
| tabletop at 1 m, 4x first step | 7: 20 s | 13: 32 s | 19: 49 s | 27: 78 s | 38: 137 s | 7: 21 s | 29: 115 s |
| large at 5 m, default | 2: 14 s | 3: 16 s | 4: 18 s | 6: 20 s | 9: 25 s | 2: 14 s | 7: 20 s |
| large at 5 m, 2x first step | 2: 15 s | 5: 19 s | 7: 22 s | 9: 26 s | 13: 36 s | 3: 16 s | 10: 29 s |
| large at 5 m, 4x first step | 3: 16 s | 7: 22 s | 9: 29 s | 13: 41 s | 19: 67 s | 3: 17 s | 14: 49 s |
| large at 0.6333 m (#807), default | 34: 222 s | 68: refused (cost) | 97: refused (cost) | 136: refused (cost) | 194: refused (cost) | 36: > 240 s | 146: refused (kernel) |
| large at 0.6333 m (#807), 2x first step | 39: > 240 s | 77: not run | 110: not run | 154: not run | 221: not run | 41: > 240 s | 166: refused (kernel) |
| large at 0.6333 m (#807), 4x first step | 41: > 240 s | 83: not run | 118: not run | 166: not run | 237: not run | 44: refused (cost) | 178: refused (kernel) |

Against 2.29.0 in the same paired run (CPU s of 2.29.0 over 2.30.0, the 104 cases that finished on both): about the same where the
largest radius is up to 8 sites (0.87 to 1.33, median 0.96), 1.4 times faster at 9 to 16 sites, 2.2 times at 17 to 30 and 3.7 at
37 (macro 2x f/2.8, 768 px); 16 cases finish only on 2.30.0, among them the #807 frame at f/8 (222 CPU s; 915 s on 2.29.0 in the
before record).

**Practical spacing range.** The table is the guide; a rule of thumb is a largest kernel radius under about 50 sites for a
whole view within a few minutes of CPU time, and the 600 s bound near 70 to 75 sites. On a 6 µm, 6000 × 4000 sensor with a 50 mm
lens: the tabletop and large scales render at every measured spacing (up to 4 times the first step) and aperture (f/1.4 to f/8)
within about 2.5 minutes; the macro scale at the default spacing at every aperture, at 2 times the first step from f/2 (f/1.4 is
refused) and at 4 times the first step from f/4. A scene whose back plane is far behind a close focus (the #807 frame) renders as
a whole view only at f/8 and the default spacing; render a region of it at wider apertures. Other lenses, pixel pitches and
focus distances move these limits: check `calculateLayeredChartKernelRadii` or `cpuSeconds` first.

## Limits and refusals (2.29.0)

- The GPU takes a layered view on the planar map only (above); every other layered view renders on the CPU, labeled
  `unsupported-on-backend` under `gpu: "auto"` (`"require"` fails).
- Refused with layered scenes, each with a message naming the option: `motion.subject`, `lens.catalogue.flare`,
  `lens.pupilSampling`, `lens.psf` (a caller PSF), and `lens.defocus.catsEye` with `lens.diffraction` (as for any scene). A
  single card without a back plane renders on the single-plane path, so `simulateDisplayView` refuses the cat's eye for it. Also
  refused: two lights that can fall in one site (closer than one site on both axes); a fisheye that reads a point 75° or more off
  the axis at any temporal midpoint; `chartSize.surroundReflectance`; and `illumination` with `chartSize` (in 2.29.0: the blend would be placed in chart
  units while the scene's metering reads the frame); a rolling shutter that scans by columns; a moving camera's work above 2²⁴
  layered sums.
- Kernel bounds in a scene of more than one surface (#749): a disc's kernel radius above 512 sites (the single-plane bound,
  `lens.defocus: The blur circle is …`) and a shaped kernel's above 128 (`lens.defocus: a surface's blur needs a kernel radius of …`)
  are refused, every surface checked before any kernel is built. `calculateLayeredChartKernelRadii` gives each surface's radius
  and whether it is within the bound. It does not take `lens.catalogue`.
- The ray map is the aberration-free linear one at every surface; with a shaped kernel, V is the share of the disc's rays in
  the tap's region (the kernel's weight carries the shape).

Cost through the public API (2.27.0, report only; `node scripts/benchmark-layered-scenes.mjs 2` after `npm run build`, on an
Apple M5 Pro, Node 26.13.1, one process, load average 13–19): the tabletop preset on a 6000 × 4000 sensor of 6 µm sites, an ideal
50 mm lens focused at 1 m, a 2 × 2 box pixel aperture, a 192 × 128 region on the right edge of the card at the focus
distance (2.6 % edge sites at f/2 and f/8), CPU time of the process, the second of two runs:

| f-number | View region 1:1, fast | View region 1:1, full | Capture region, fast | Capture region, full |
| --- | --- | --- | --- | --- |
| f/2 (kernel radii 3, 1, 0, 1, 3 and 8 sites) | 0.26 s | 0.20 s | 0.88 s | 0.80 s |
| f/8 (radii 1, 0, 0, 0, 1 and 2) | 0.05 s | 0.05 s | 0.79 s | 0.80 s |

The capture region ran the environment chain per site through the layered provider in 2.27.0; from 2.29.0 it takes the
tabulated path (#751, above).

Cost, module level, for a 192 × 128-site region at a card corner of the tabletop preset (6000 × 4000 sites of 6 µm, 50 mm,
focused at 1 m, a 2 × 2 pixel aperture, one process, CPU time on a machine at load average 80–240): about 2–3 µs per site
for the view at f/2 (5.2 % edge sites) and f/8 (3.9 %), fast or full; reported, with no threshold in CI.
