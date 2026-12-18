# Display view

`simulateDisplayView(options, view)` returns the image that the real full-resolution capture of a
`simulateCapture` request would give after it is resized to a small display size, without rendering
the full-resolution capture. Use it for on-screen previews of a whole frame; use `simulateCapture`
for the files people keep (exports stay real captures).

```ts
import { NATIVE_RAW_LIMITS, simulateDisplayView } from "@photivra/engine";

// A 24 MP full-frame capture (6000 × 4000 sites of 6 µm) shown at 384 × 256.
const request = { scene: { preset: "siemens-star" as const }, lens: { prime: 50, fNumber: 8 }, sensor: { pixelPitchMicrometers: 6 },
  output: { width: 6000, height: 4000, maximumPixels: NATIVE_RAW_LIMITS.ceilingPixels } };
const view = await simulateDisplayView(request, { width: 384, height: 256 });
console.log(view.kind, view.view.scaleX, view.image.samples.length, view.diagnostics.timingsMs.view);
```

The request is the one you would pass to `simulateCapture` for the export, so exposure, white
balance, tone curve and framing are the capture's by construction (the same code resolves them).
The result is labelled `kind: "display-view"` and has no RAW, plan or file: it is not a capture.

## The problem with giant pixels

Before the display view, a small whole-frame view was rendered by simulating a camera whose pixel
pitch is sensor width ÷ output width (2.5 whole-frame views, assumption `sensor.wholeFrameView`):
36 mm at 384 pixels is a 93.75 µm pixel. Everything that happens at the pixel scale then belongs to
that giant-pixel camera, not to the real one:

- the colour mosaic samples the scene every 93.75 µm instead of every 6 µm, so mosaic aliasing and
  demosaic false colour appear at the display scale, where a real 24 MP capture has averaged them away;
- diffraction, the anti-aliasing filter and the pixel aperture act relative to the giant pixel (an
  Airy disc of a few µm inside a 94 µm pixel does nothing), not relative to the real 6 µm pixel;
- the noise is that of one giant photosite (binned charge, one read noise), not the average of the
  roughly 244 real pixels that form each display pixel, each with its own shot and read noise, after a
  demosaic that correlates neighbours.

The whole-frame views stay available unchanged; the display view is a separate function.

## What the display view computes

**Definition.** Let L_j be the linear-light value of output pixel j of the real capture: its sRGB
samples (rounded to the view's bit depth) decoded with the sRGB EOTF. Display pixel P covers the
rectangle F_P = [P_x·s_x, (P_x + 1)·s_x) × [P_y·s_y, (P_y + 1)·s_y) of real output pixels, with
s = frame size ÷ view size per axis, and

```formula
D_P = Σ_j (w_j / A) · L_j
```

where w_j is the area of pixel j inside F_P and A = s_x·s_y. D_P is then sRGB-encoded and rounded.
This is area (box) resampling, the standard reduction filter that averages exactly the source area
each output pixel covers (PBRT, §7.8 "Image reconstruction", box filter; OpenCV's `INTER_AREA`),
carried out in linear light so that the average is the average of light, as a shrunk photograph is,
rather than the darker average of gamma-encoded values (Poynton, *Gamma FAQ*). Non-integer scales are
handled exactly by the fractional weights w_j.

That definition is the validation reference: a region of the real capture, rendered with
`output.region` (byte-identical to the whole render), decoded, area-averaged and compared.

## Options studied

| Approach | Exact? | Cost per display pixel | Used for |
| --- | --- | --- | --- |
| (a) Render every real pixel and average | yes | s² real pixels (244 at 6000 → 384; 3 900 at 6000 → 96) | the validation reference |
| (b) Average a random subset of real pixels | unbiased for the mean only | K² pixels | the scene integral (expected value) |
| (c) Linear kernels at display resolution | for the linear chain | O(1) after the scene integral | demosaic, colour and noise |

(a) costs what a 24 MP capture costs (about 3 000 s for a whole frame at the measured 0.12 ms per
site), so it can only be the reference. (b) alone is wrong for the noise: the mean of K² sampled
noisy pixels has the noise of K² pixels, not of the s² pixels the real average contains, and it is
biased wherever a non-linear step meets the noise. (c) alone cannot work for an arbitrary scene: the
expected signal of a display pixel is an integral of the scene over its footprint, through the
optics, at the real sites, and only a quadrature can evaluate that.

The display view therefore combines them:

1. **Expected value by stratified Monte Carlo over real pixels ((b) for the scene integral only).**
   Each sample is a real pixel; for it the expected (noise-free) electrons of the real sites its
   demosaic reads are computed exactly, at the real pitch.
2. **Everything after that analytically ((c)).** Each sampled pixel's noise distribution is
   propagated through the readout, the demosaic kernels, white balance, the highlight clip, the colour
   matrix, the tone curve and the clip to [0, 1]. The noise of the display pixel is the exact variance
   of the area mean of independent site noises, demosaic correlation included.
3. **AHD's non-linear choice by a control-variate correction** where the noise is large enough for it
   to matter (below).

## Expected signal at the real sites

For a still camera, an ideal rectilinear distortion-free lens and the facade's planar Lambertian scene (for projection,
distortion, vignetting and rotation see [below](#lens-projection-distortion-vignetting-and-rotation)),
the environment chain's radiance-to-irradiance factor is the same at every site (paraxial π/(4N_w²),
no cos⁴ term). The expected photo-electrons of site (i, j) with CFA channel c are therefore a linear
functional of the scene radiance,

```formula
μ_c(i, j) = Σ_o w_o Σ_λ A_c(λ) Σ_t K_λ(t) · L(p_o(i, j) − t, λ)
```

with A_c(λ) the electrons per unit spectral radiance at spectral node λ (the facade's own environment
chain evaluated once on the axis, as in the ideal reference: one run per channel with unit radiance at every node, each
node's value its own rate term times the exposure time; it does not depend on the scene, so it is kept across chart,
illuminant and illuminance changes, #443), o the pixel-aperture nodes times the
anti-aliasing split spots with weights w_o, and K_λ the diffraction kernel on the site lattice (one
unit tap without `lens.diffraction`). Dark electrons (1 e⁻/s × exposure) are added.

- Signals are integrated from the material spectrum per site (2.21.0). Each chart material is kept as its spectral
  radiance at the nodes (a neutral one: its reflectance times the white radiance), and a site's signal is formed from the
  spectra of the materials its taps read, against its own channel's response, when the site is read. No per-material
  channel value is precomputed. Each lattice point still costs one material lookup.
- With kernels (diffraction or defocus), a site keeps one set of per-node kernel sums per distinct material its taps read.
  Since #612 a material's set is found in constant time; 2.21.0–2.24.0 searched the site's materials for it, so a kernel
  window over fine chart detail cost about the square of its distinct materials. The sets, their order and every sum are
  unchanged, so the result is bit-identical to 2.24.0. What remains of 2.21.0's cost is the per-node sum itself: one
  addition per tap and spectral node, against one per tap before 2.21.0 ([Cost, defocus](#defocus-1)).
- **Per-tap sum on the CPU (#643, 2.26.0; on every CPU render since 2.28.0, #670).** On every CPU render (a fast method on fast
  requests only in 2.26.0 and 2.27.0), a site whose taps read more than one material adds its taps in order, each integrated from its material's spectrum
  against the tap's kernel at every node (Σ_t Σ_n L_m(t)(λ_n)·C_c(t, n)), instead of first forming the per-material sums; a site
  whose taps read one material takes Σ_n L_m(λ_n)·S_c(n) as before. The same sum regrouped, still integrated per site when the site
  is read; `view.signal` records `{ sum: "per-tap" }` (`fast: true` in it, and the per-material sums with `fast: false`, before 2.28.0). Measured on the
  in-focus Quality frames from 2.20.0 to 2.25.0 (a 768 × 128 band of a 200 mm wall-chart frame, one CPU thread, the same machine):
  2.20.0 8.6 s, 2.21.0–2.24.0 91–95 s, 2.25.0 57.8 s, the same samples throughout. Every site of that band reads about 130
  distinct materials through 400 taps of 20 nodes, so the per-node work, not the material search, is what 2.21.0 added; the
  per-tap sum does that work with one multiply-add per tap and node and no per-material bookkeeping, about 1.6–1.7 times faster
  (see the [2.26.0 measurements](#in-focus-quality-2260)). The rest is the per-site integration itself (2.21.0's design).
- With diffraction, offsets that share a fractional shift (the centred four-spot filter has one
  half-site-shifted lattice) are combined with the kernels in advance, as the capture's object-space
  convolution does, and lattice points are evaluated with the same formula as
  `createDiffractedPlanarProvider`.
- Without diffraction, query points use the environment's own arithmetic (site centre, aperture node,
  split offset, rectilinear ray, planar intersection), so a point that falls exactly on a chart
  boundary (a Siemens star's diagonal) resolves to the same material as in the capture.
- A test evaluates μ for 24 sites in each of seven configurations (point, box plus four-spot,
  diffraction plus four-spot at f/16 with AHD margins, diffraction with mirror borders, a caller
  function, spectral patches on a fixed-size chart) against `calculateEnvironmentSensorPhotoSignal`
  with the capture's own provider: equal within 1e-9 relative.

Because each sample is a real site of the real lattice, the colour mosaic and its aliasing are
represented as they are: the red sites of a 6 µm sensor sample the scene every 12 µm, and content near
that frequency aliases into the display pixel exactly as it does in the real average (the expected
value of the box-averaged mosaic contains Σ_k Ŝ(f − k/(2p)), and the box passes the aliases that land
near zero frequency). Sampling theory: MIT OpenCourseWare 6.003, lectures on sampling and aliasing.

**Development exposure push (#556).** With `output.exposureCompensationStops` the capture multiplies each site's
normalized value by G = 2^stops before the per-site clip at white. The view does the same to its readout moments:
the normalized value per electron k becomes G·k and the constant (read and ADC) variance G²·σ², so the per-site clip,
white balance, demosaic and tone curve act on the pushed distribution, as in the capture. Nothing else in the view
changes, and without the option the moments are unchanged.

### Defocus

**Bokeh character (#553).** With `lens.defocus.blades` or `lens.defocus.sphericalAberration` the view's tables carry the
shaped kernel (`calculateDefocusBokehKernel`) instead of the disc, on the CPU and through the GPU's blocked site sum
unchanged; `view.defocus` records `kernel: "shaped-kernel"`. `lens.defocus.catsEye` varies the kernel over the field and is
refused (`simulateCapture` renders it). Above a kernel radius of 64 sites the shaped kernel takes #564's run path below,
on the CPU, like the disc; spherical aberration's binned kernel is refused there when it needs more than 16,641 reads per
site. See [Bokeh character](QUICK_START.md#bokeh-character-553).

`lens.defocus: { model: "geometric-disc" }` with `lens.focusDistanceM` different from `subjectDistanceM` (#492, step
2b) blurs the view by the defocus of the flat scene plane. The model, an approximation recorded in the `lens.defocus`
assumption, is the thin-lens blur circle of an ideal uniform circular pupil, c = f²·|s − d| / (N·d·(s − f))
(`calculateDefocusCircle`), as a uniform disc D sampled on the site lattice: each site's weight is the exact area of the
disc inside its cell over the disc's area ([Quick start, Optics](QUICK_START.md#optics)). For a plane, defocus is one
convolution of the radiance with D, the same at every wavelength. So the disc enters the expected signal as a site
kernel, and every query stays on the lattice:

```formula
μ_c(i, j) = Σ_o w_o Σ_λ A_c(λ) Σ_t (K_λ ∗ D)(t) · L(p_o(i, j) − t, λ)
```

with K_λ the diffraction kernel (a unit tap without `lens.diffraction`).

- **Without diffraction** every spectral node takes D itself. The view then reads the scene on the lattice, with the
  formula the diffraction path uses, instead of the environment's query points. The tables hold each lattice
  group's kernel per spectral node, so a chart or material scene costs one material lookup per lattice point and one
  multiply-add per tap and node, as with diffraction.
- **With diffraction** node λ takes K_λ ∗ D, the full 2-D convolution of its diffraction kernel with the disc, of
  radius R_diff + R_defocus (`convolveSiteKernels`, `expected-signal-setup.ts`). This is a further approximation: the
  PSF of a defocused wave is not the in-focus Airy pattern convolved with a geometric disc. Where it departs from the
  wave-optics answer is measured in a later step of #492. The convolution is linear, so the result equals the
  diffracted radiance blurred by D.
- The `view.defocus` assumption records the kernel (`"disc"` or `"diffraction-convolved-with-disc"`), the defocus and
  diffraction radii and the combined radius.
- **Unchanged:** both estimators (the exact area mean and the stratified estimate), the noise, the demosaic and the
  development run on the blurred lattice signal as they do on the sharp one. The pilot grid that classifies display
  pixels is widened by the combined radius, so a pixel that the blur reaches from an edge outside it is sampled as detail.
- **Prepared views** build the combined kernels and the tables once per prepared request, as they do the diffraction
  kernels, so regions of one prepared view are byte-identical to the whole view.
- **The same kernels as the capture.** The capture's object-space convolution (#492, step 2a) builds each node's kernel
  the same way (`siteDiffractionKernel`, then `convolveSiteKernels` of `src/optics/defocus-disc-kernel.ts`), so view
  and capture use the same bits.
- **Limits:** the disc's radius is capped at 512 sites since 2.17.0 (`DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES`; 64
  before, #564), the diffraction kernel's at 32, as in the capture. A larger disc fails with a short
  `InvalidConfigurationError` (the blur's size and the largest disc, 1,025 sites); the kernel is never clipped. Up to a
  disc radius of 64 sites the combined kernels above apply, unchanged (combined radius at most 96 sites).
- **Above 64 sites (#564)** the tables keep only the in-focus kernels (each node's diffraction kernel, or a unit tap on the
  lattice formula), and the expected signal applies the disc afterwards, once per channel on the native site lattice:
  μ_c(x) = Σ_s D(s)·E_c(x − s), with E_c the channel's in-focus expected electrons at each site position. Defocus of a plane
  is space-invariant and wavelength-independent, so it commutes with the spectral, offset and diffraction sums: the same
  quantity, regrouped. D ⊛ E is computed by runs of equal kernel weights (prefix-sum differences, exact up to rounding) in
  fixed 128-site tiles, kept per prepared view, so parts and regions stay bit-identical to the whole view. The estimators,
  noise, demosaic and development are unchanged; the pilot grid is widened by the disc's radius. The `view.defocus`
  assumption records `convolution: "runs"`. Method, accuracy and cost:
  [Quick start, Large defocus discs](QUICK_START.md#large-defocus-discs-564). The GPU does not take these discs:
  `gpu: "auto"` renders them on the CPU, labelled. Lattice points
  more than 64 columns beyond the raster edges, which a combined radius above 64 reaches, are looked up directly
  instead of from the lattice rings: the same values, at a higher cost. The cost grows with the square of the radius
  ([Cost, defocus](#defocus-1)).
- **Regrouped on the CPU (#612; on every CPU render since 2.28.0, #670).** On every CPU render (a fast method on fast requests only
  from 2.25.0 to 2.27.0), a
  plain disc much wider than the diffraction kernel, (2R_c + 1)² > 4·(2R_f + 1)² with R_c = R_f + R_d, takes the path above
  64 sites at any radius: the in-focus signal of each channel at every site, then the disc by runs. This is the same sum
  regrouped, so it differs from the combined kernels only by rounding; `view.defocus` records `convolution: "runs"` (and, before
  2.28.0, `fast: "defocus-after-in-focus-signal"`; `fast: false` kept the combined kernels). The GPU keeps the combined kernels. Shaped bokeh kernels and
  the lens path keep their own routes. Measured on one test chart's Guide views (768 × 512, Quality, one CPU thread, the
  machine heavily loaded, CPU time of the same region back to back): f/2 focused in front, a 16 × 8 region, 5.8–5.9 s with the
  combined kernels, 0.74–0.82 s regrouped (2.20.0: 2.0–2.1 s); f/2 focused behind 3.6–3.7 s, 0.72–0.83 s (2.20.0: 1.2 s). f/16
  focused behind keeps the combined kernels (a 9-site disc beside a 17-site diffraction kernel). The rendered samples of those
  regions are identical under both methods.
  On the GPU (`gpu: "auto"`) the pixels a renderer flags are recomputed on the host with this same regrouped signal
  (`DisplayViewGpuSetup.reference`), so they equal the CPU reference; the GPU's own pass keeps the combined kernels.
  #642 (2.26.0): the regrouped path computes the in-focus signal in fixed tiles (128-site output tiles, 64-site in-focus tiles,
  widened by the disc radius), so a region of a few pixels paid for whole tiles: 8–15 times the combined kernels' time for a
  4 × 2 region. Each render now takes it only where its own count of operations is lower (`regroupedDefocusCheaper`, internal):
  the combined kernels' (2R_c + 1)² taps for each site it reads (its native footprint widened by the reach, and at most 25 sites
  per sampled real pixel with AHD, 9 with the bilinear demosaic, measured) against the in-focus tiles' 3·(2R_f + 1)² taps and the
  runs. A whole view or a large region still takes the regrouped path; a small one keeps the combined kernels. Two renders that
  take different paths agree to rounding (the regrouped test: within 1e-9 relative and one 8-bit code); renders that take the same
  path are bit-identical where they overlap, as before. Measured on a fine-detail chart at f/2.8 focused at 1.4 m (R_c 19, R_f 2;
  one CPU thread, the machine heavily loaded): the model's ratio and the measured one fall on the same side of 1 for regions of
  4 × 2 to 100 × 50 pixels at 1 and 2 samples per axis with both demosaics, and the samples of every measured region were
  identical under both paths.
- **In-focus tiles, rows on demand and pre-integrated radiance (#653, 2.27.0).** The same sums in another order, so one path and
  no flag (the 2.27.0 rule: per-site electrons within 1e-9 relative and samples within one code of the method they replace).
  (1) Each in-focus tile site forms its spectral radiance S[n] = Σ_t K′(t, n)·L(t)[n] once (K′ the tap kernel per node without the
  channel response) and then the three channels E_c = Σ_n A_c(λ_n)·S[n]: one pass over the taps and nodes instead of one per
  channel. (2) A tile site whose window reads one material takes that material's spectrum times the kernel's sums (the window test
  from summed-area tables of material changes). (3) Output tiles compute fixed blocks of 8 rows and in-focus tiles single rows, only
  where a render reads them, so a band of rows costs its rows and the disc's reach, not whole tiles; `regroupedDefocusCheaper` drops
  its 192-site widening, so smaller regions take the regrouped path too. (4) In focus, the per-tap chart signal reads pre-integrated
  spectral radiance B(s)[n] = Σ_o w_o·L(o, s)(λ_n) per site position (the query offsets summed first) from fixed 16-site spectral
  lattice tiles, at most 48 MiB per render: (2R + 1)² taps of a spectral value per site instead of one per lattice group, offset
  and tap. Every cache holds spectral radiance, material indices or geometry, never a channel response summed over the spectrum.
  Measured: per-site electrons within 1e-15 relative of 2.26.0 on the cost cases' frames, samples identical there. Elsewhere samples
  can move by one code where AHD's direction choice sits at a tie and a rounding of the site electrons flips it (a 64 × 24 region of
  the 200 mm Quality frame at 1:1: 2 of 4,608 samples one code apart, and 9 expected values beyond 1e-9, largest 2.3e-3 absolute,
  with site electrons within 2.2e-15 relative); with the bilinear demosaic the same region agrees within 1.7e-15. The hash locks of the
  three diffraction chart cases of `test/display-view.test.ts` and one of `test/display-view-pixel-memo.test.ts` were re-recorded
  (samples unchanged, expected values within 1.4e-14 relative). Cost: [2.27.0 cost cases](#2270-cost-cases).
- **In focus** (c = 0), or without the option, nothing changes: the view is byte-identical to the request without it,
  and every display-view hash lock holds.
- **The GPU** renders defocus too (#492 step 2c; `docs/WEBGPU.md`, "Defocus on the GPU"). The engine's renderer gathers
  these same kernels (the disc, or each node's diffraction kernel convolved with it, rounded once to float32) in its
  Quality site pass, for Speed and Quality requests alike, up to the same caps; a defocused Speed request runs the Quality
  passes with its own bilinear demosaic. The result is labelled `webgpu-f32` with its a-priori bound, as every GPU
  display view. A device whose storage binding limit cannot hold a render's kernel table refuses it with
  `insufficient-limits`, and `gpu: "auto"` then renders that part on this CPU path, labelled. The Speed-only renderer
  (`registerDisplayViewSpeedGpuRenderer`) still refuses a view with site kernels at render time.

**Validation** (`test/display-view-defocus.test.mjs`; `scripts/accept-display-view-defocus.mjs` for the whole matrix):

- *Analytic.* A straight edge blurred by a uniform disc has a closed-form edge-spread function, the circular-segment
  area fraction. The defocused view of a sharp edge is compared with the in-focus view of a reflectance-function scene
  whose reflectance is that closed form. Setup: 6 µm full frame, 50 mm, subject at 2 m, focus at 1.6 m, f/2.8 and
  f/16, at 1, 3 and 8 real pixels per display pixel (exact area mean and stratified).
  - An axis-aligned edge on a cell boundary, where the lattice blur equals the closed form at every site centre: they
    agree within 7.3e-15 in linear light.
  - An edge slanted by 5°: the lattice counts each kernel cell the edge crosses on the side of its centre. The
    difference stays within the summed weight of the crossed cells times the display swing: 14 % of that bound at
    f/2.8 (disc radius 9.6 sites) and 57 % at f/16 (1.68 sites), at 1:1.
- *Against the capture.* The capture's defocus (#492, step 2a) is a convolution of the radiance on the site
  lattice. So the reference is the in-focus view (validated against the capture above and by the #480 harness) of the
  same scene blurred beforehand by D on the lattice, in plain JavaScript, at the same focus distance (the same framing,
  exposure and diffraction kernels). The cases are focus at 0.8× and 1.25× the 2 m subject distance; f/2.8, f/8 and
  f/16; 6 µm (50 mm-equivalent prime) and 1.4 µm (300 mm-equivalent, about 48 mm) pitch; Speed (2 × 2 box) and
  Quality (diffraction, four-spot filter, AHD); 1, 4 and 8 real pixels per display pixel. Thresholds of #480.
  - `node scripts/accept-display-view-defocus.mjs --block 96x64 --capture` (October 27, 2026; Node 24.21.0, built
    from this change): all 24 cases at all three scales (72 renders) pass. Every pixel is within ΔE2000 1. The largest
    ΔE2000 is 6.6e-11 on the exact area mean and 1.6e-7 on the stratified estimate, where the two scenes' pilot grids
    can classify a pixel differently. That changes its sample count, not its expectation. The largest |Δ|/σ is 1.3e-7,
    and the largest difference is 2.5e-7 of an 8-bit code. No difference image can show structure at 1:1.
  - Disc diameters run from 2.7 sites (6 µm, f/16, 1.25×) to 77.5 sites (1.4 µm, f/2.8, 0.8×). Combined Quality
    radii run up to 45 sites.
  - The test runs six of the cases.
  The test and the script's `--capture` also compare the capture with the option against the capture of the
  pre-blurred scene at the same noise seed: in 8 cases (both pitches, f/2.8 to f/16, Speed and Quality; 96 × 64
  blocks) every RAW code was identical. A rerun of those 8 cases after merging step 2a gave the same view numbers as the
  table run. This closes the chain: the view with the option equals
  the view of the pre-blurred scene, which matches its capture (#480), which equals the capture with the option.

### Layered chart scenes (#652)

Layered chart scenes (#652): a site whose lattice points all see one surface takes that surface's single-plane path
unchanged. Sites within a blur of a card edge take the layered sum of layered-scene-signal.ts: per-layer disc kernels, the
visible share of each tap's pupil region past the nearer cards (rows exact along Px, 4 rows per site of footprint fast, 16
full), and spectra integrated per site. lens.defocus.catsEye renders for layered scenes only, by the capture's field zones.
CPU only in 2.27.0. See [Layered scenes](LAYERED_SCENES.md).

The pilot grid is widened by the largest surface kernel radius on top of the diffraction radius, and the layered signal reports
no uniform material (`uniformMaterial` −1, `tracksMaterial` and `marksReads` false), so the pilot reads each frame point's
chief-ray surface and material. The capture's provider answers each query of a lattice point with the same sum, so capture and
view agree per site within 1e-9 relative (`test/layered-scene-facade.test.ts`).

From 2.29.0, with `lens.projection`, `lens.distortion` or `lens.vignetting` (#744) a layered view's lattice goes through the
capture's lens geometry, every site takes the layered sum (the single-surface shortcut does not read the lens), and the pilot reads
the frame point its planar point maps to (`rasterFramePoint`); the view does not build the single-plane lens signal of the next
section for a layered scene. With `illumination` (#745) each surface point is lit by the blend at its own frame point. Capture and
view agree per site within 1e-9 relative through the lens and the blend (`test/layered-scene-wiring.test.ts`).

### In-focus mask (2.29.0)

`view.focusMask: true | { circleOfConfusionMm }` (#752; false or omitted: none) adds `view.focusMask = { width, height,
circleOfConfusionMm, score, label }` to the result, for the rendered rectangle, row-major. Per display pixel, `score` is
max(0, 1 − c / c₀): c the geometric blur-circle diameter (`calculateDefocusCircle`, thin lens) of the surface the pixel center
sees, at the resolved focus (with `lens.focusScatter` the sampled one), and c₀ the circle of confusion (default the frame's
diagonal / 1500, as `scene.layers`). A score above 0 is "within the depth of field" by the same limits as
`scene.layers[].withinDepthOfField`.

- A layered scene: each pixel center's chief-ray surface, through the lens (projection, distortion) and in chart units with
  `chartSize`; a pixel that sees no scene scores 0.
- Any other scene: one value for the frame, the subject distance's blur circle.
- It is analytic: no image is analyzed and nothing is rendered for it, so it is the same with `fast` true or false and on the CPU
  and GPU routes, and a region's mask equals the same pixels of the whole view's. `label` says it is a geometric thin-lens guide
  without diffraction or aberrations.

Without a render (2.30.0, [#821](https://github.com/Photivra/engine/issues/821)): `PreparedDisplayView.focusMask({ width, height,
region?, circleOfConfusionMm? })` returns the same `DisplayViewFocusMask` for a view of the prepared request, equal value for value
to `render`'s `view.focusMask` for the same view on the CPU and the GPU (`render` calls the same function). The view is checked as
`render` checks it. It reads no pixels and uses no GPU, so it still answers after `dispose()`. Measured on the tabletop preset
(1000 × 666 frame, 384 × 256 view, CPU time, median of 9): 2.2 ms at f/2 and 2.0 ms at f/8, against 1,405 ms and 1,142 ms for the
render (`test/layered-scene-focus-mask-view.test.ts`).

### Lens projection, distortion, vignetting and rotation

(2.22.0, #551: `motion.subject` takes this path too. Its sideways motion, under a global shutter, is read at each temporal
midpoint t of the sum below, L(D_t(s), λ) then being the moving scene at t. The view refuses a rotating subject and a
rolling shutter; `simulateCapture` renders both.)

From #563 the view accepts `lens.projection`, `lens.distortion`, `lens.vignetting` and camera rotation
(`motion.angularVelocityRadPerSec`, global shutter), in focus and with `lens.defocus` out of focus, the combinations
`simulateCapture` renders (#548). Each of them moves the scene points a site sees off the plane lattice, or (vignetting,
the distortion's area factor) gives each point its own radiance-to-irradiance factor, so the tables above no longer
describe the capture. The view then forms the sum the capture's environment chain forms:

```formula
μ_c(i, j) = Σ_o w_o · (1/T) Σ_t Σ_λ A_c(λ) Σ_k K_λ(k) · F(s) · L(D_t(s), λ)
s = q_o(i, j) − k·p
```

with q_o the query point of offset o, K_λ the site kernel (diffraction, the defocus disc or both; one unit tap
without them), D_t the scene ray of sensor point s at temporal midpoint t (the inverse distortion, the declared
projection and the camera rotation at t), F = T·A its field factor (vignetting throughput × distortion area factor
1/det J) and A_c(λ) the channel response on the axis, as before. The field factor applies at the source point, before
the kernel spreads its light, as for any environment PSF.

- **Scene points.** Without a kernel each query point is formed with the environment's own arithmetic (site centre,
  aperture node, split offset), then the scene ray and field factor of #548's geometry (`prepareDefocusImageSpaceGeometry`,
  the environment's mapping, rotation and vignetting) and the planar provider's own plane-point arithmetic. With a
  kernel the sources run over the site lattice of each fractional offset, with #548's lattice formula. The combined
  kernels and per-material sums are the view's own tables, unchanged.
- **What it equals.** In focus without a kernel: the environment's per-query sum. In focus with `lens.diffraction`: the
  environment PSF quadrature (one scene query per tap) where the capture takes it, and, where the taps pass 100 000 scene
  queries per site, the capture's image-space lattice sum of #761 (the same terms in another order); the view's
  `lens.diffraction` assumption reports the capture's `execution` for the request (2.29.0, #767: before, a view always
  reported `"environment-psf-quadrature"`). Out of focus: #548's image-space disc, and the view records the
  capture's `lens.defocus` assumption (`execution: "image-space-convolution"`, `imageSpaceOptions`, `fieldVariation`).
  The disc's own approximations, and its field-variation bounds, are #548's ([Quick start, Optics](QUICK_START.md#optics)).
- **Unchanged:** both estimators, the noise, AHD and its correction, the development and the highlight count run on
  these site values as on the rectilinear ones. The pilot maps its points through the lens at every temporal midpoint
  and counts a point whose scene value changes between the midpoints as detail.
- **Large discs (2.17.0 integration of #563 with #564).** Above a disc radius of 64 sites the lens signal applies the disc
  as the rectilinear view does: E_c, each channel's in-focus sum above (through the diffraction kernels or a unit tap,
  with each source point's field factor), in fixed 64-site tiles, then D ⊛ E_c by runs in fixed 128-site tiles, each site
  taking its own channel. Because the disc is the same at every lattice group, node and midpoint, this equals the sum above
  with K_λ ⊛ D. The tiles never map points more than the disc's radius beyond the raster, so the profiles only need to
  reach what the error message names. Tested at R = 179 with radial distortion, vignetting and the box aperture: every
  site matches the capture's image-space provider within 1e-9 relative, and regions equal the whole view
  (`test/defocus-integration-2-17.test.ts`). The cost grows with R, as in [Large defocus discs](QUICK_START.md#large-defocus-discs-564),
  on top of the lens mapping's own cost (below).
- **Rectilinear requests keep their bytes.** The code is a separate module (`src/facade/display-view-lens-signal.ts`)
  that `runCapture` loads on demand only for these options; every hash lock holds.
- **Rolling shutter (#640):** with camera rotation under `motion.shutter: "rolling"` each site reads the scene at its own
  exposure window's temporal midpoints (start + (i + ½)·d/T, as the environment forms them, kept per scan line), and every
  kernel tap of a site at the site's instants; the lattice cache is tagged with the instant, so it is reused along a row and
  not across rows. Each site's expected electrons equal the capture's within 1e-9 relative. A defocus kernel above 64 sites
  radius is refused with a rolling shutter and rotation, as in the capture.
- **Refused:** a mapping or vignetting profile that does not reach the farthest source point the view reads: the outer site centres
  plus the kernel radius and the largest query offset (the message names the reach and the point). `lens.pupilSampling`
  and `lens.psf` stay refused. The capture's own request limits apply first, counted as the capture counts them
  (2.29.0, #767): where the capture sums the diffraction taps on the site lattice (#761), the view leaves them out of its
  count too (temporal samples × spectral nodes × filter spots × pixel-aperture nodes), so camera rotation, hand shake or a
  moving subject with `lens.diffraction`, the four-spot filter and the box aperture render, fast and with `fast: false`,
  with or without `lens.defocus` and AHD. Before 2.29.0 the view counted every tap and refused them (the app's Quality
  options at f/8 with the default eight midpoints needed 217 728). Still refused, by both the capture and the view: a
  catalogue lens with motion and the filter over the bound, and a count over 100 000 without the taps (for example 128
  temporal samples at a 5 nm step: 128 × 81 × 1 × 4 × 4 × 1 = 165 888). The view's own refusal of a rotating subject and
  of `motion.subject` under a rolling shutter is unchanged. One request renders as a view and not as a capture: camera
  rotation under a rolling shutter on a fast request, where the capture's fast method takes each tap's own point
  (`lens.diffraction/rolling-shutter-taps`) and is over the bound; the view has one method there, the lattice one (each
  site at its own instants), so it renders in both modes. Each site's expected electrons equal the capture's within 1e-9
  relative (measured 4e-15 at most), and the view matches the box-downsized capture
  (`test/display-view-motion-diffraction-lattice-1.test.ts` to `-3.test.ts`).
- **GPU:** these requests stay on the CPU reference. With `gpu: "auto"` the prepared view runs the CPU path labelled
  `unsupported-on-backend` (the limitation names #563), and no device is requested; `"require"` fails with that reason.
  An app can show "estimated on the CPU" from `diagnostics.fast.execution`. No `src/gpu` code changed.
- **Caches** change memory only: site values in a ring of native rows, and with a kernel each lattice point's material
  (or radiance per node) and field factor per lattice group and temporal midpoint, in a ring tagged with the point. A
  material ring (a chart) has power-of-two rows and columns, at most 2²² entries. From 2.30.0
  ([#798](https://github.com/Photivra/engine/issues/798)) a radiance ring (a scene read as spectral radiance, such as a moving
  subject) is sized exactly to the window, its rows and columns wrapping by modulo, and an entry counts its nodes at half, so it
  holds up to 2 × 2²² values: 64 MiB of values plus 24 B an entry, 73 MiB at 21 nodes. Exact sizing applies to radiance rings
  only; a material ring keeps its power-of-two sizes, which the kernel's inline ring read relies on.

**Validation** (`test/display-view-lens.test.ts`):

- *Against the capture, per site.* As for the rectilinear view, every native site's expected electrons are compared
  with `calculateEnvironmentSensorPhotoSignal` on the capture's own site record and provider: in focus with vignetting,
  an equisolid fisheye, radial distortion with the box aperture and four-spot filter, Brown–Conrady distortion with
  vignetting, rotation (3 midpoints), distortion and vignetting with diffraction (the PSF quadrature), a radiance scene
  through an equidistant fisheye with vignetting, and all of them together; out of focus against #548's image-space
  provider with vignetting and distortion (box and filter), and with all four options, diffraction and AHD. Every case
  agrees within 1e-9 relative, the rectilinear view's tolerance.
- *Ties on chart boundaries.* With a kernel the view rounds as the lattice does (as the rectilinear view and the
  out-of-focus capture do): an identity vignetting profile gives the rectilinear view's bytes. Since 2.20.0 the in-focus
  capture with `lens.diffraction` does too: its PSF quadrature reads each tap's source at the lattice point's own plane
  point (#548's lattice formula), so a source point exactly on a chart boundary (a Siemens star's diagonals through a
  symmetric frame's centre, its vertical spokes through an odd frame's centre column) resolves to the same material on
  every path. Before, on a 20 × 14 star at f/11 next to the centre, the capture gave 12 663 against 3 560 electrons with
  and without an identity vignetting profile; now the two agree within 1e-9 relative at every site and give the same RAW
  (`test/simulate-capture-boundary-ties.test.ts`, [#565](https://github.com/Photivra/engine/issues/565)). With camera
  rotation under `motion.shutter: "rolling"` the lattice reading is `lens.diffraction`'s exact method and each tap's own point its fast
  one (2.20.0: the format default decides, fast for sRGB samples and exact for DNG, JPEG and PNG; [Quick start, Optics](QUICK_START.md#optics)).
- *Against the box-downsized capture.* A slanted edge through radial distortion and vignetting, in focus and out of
  focus (3 µm, 192 × 128 shown at 24 × 16): expected-value RMS below 0.6 code and maximum below 3 codes, the thresholds of
  the rectilinear slanted-edge test.
- Regions are byte-identical to the whole view, and prepared renders to `simulateDisplayView`.

*Against real captures, at the app's scale.* Blocks of a 6000 × 4000, 6 µm request near the bottom-right corner (display
pixels (1330, 870) onward, about 0.85 of the half diagonal, where distortion and vignetting are strongest) shown at
1500 × 1000 (4 × 4 real pixels per display pixel), on a 74-square caller material checkerboard (block standard deviation
36–44 codes), ISO 100, 50 mm-equivalent prime at f/8, subject 2 m. Reference: the capture of the block (`output.region`,
16-bit) at three noise seeds, area-averaged in linear light; candidate: the view's noise-free expected value. Lens variants
as in the cost table below; defocus is focus 1.6 m with distortion and vignetting. Speed is the 2 × 2 box (24 × 24 display
pixels); Quality adds diffraction, the four-spot filter and AHD at a 40 nm spectral step (12 × 12 pixels out of focus, 6 × 6
in focus, where the capture's PSF quadrature costs about 35 s per seed for 24 × 24 real pixels). Errors in 8-bit codes;
the reference's own noise is the standard error of its three-seed mean (scratch script, November 7, 2026):

| Options | Lens | RMS | Largest | Reference noise (RMS) | Mean error per channel |
| --- | --- | --- | --- | --- | --- |
| Speed | distortion + vignetting | 0.291 | 1.34 | 0.303 | −0.003, −0.010, −0.001 |
| Speed | equisolid fisheye | 0.286 | 1.36 | 0.300 | 0.008, −0.009, −0.001 |
| Speed | rotation | 0.285 | 1.20 | 0.301 | −0.001, −0.007, −0.002 |
| Speed | defocus + distortion + vignetting | 0.292 | 1.33 | 0.303 | −0.003, −0.010, −0.001 |
| Quality | equisolid fisheye | 0.271 | 0.97 | 0.337 | −0.039, 0.013, 0.009 |
| Quality | distortion + vignetting | 0.248 | 0.82 | 0.315 | −0.013, −0.011, −0.038 |
| Quality | defocus + distortion + vignetting | 0.282 | 1.22 | 0.307 | −0.032, −0.010, 0.034 |

In every case the RMS difference is no larger than the reference's own noise, so the view's error is below what these
blocks resolve; every mean error is within 0.04 code (the validation's limit is 0.5). The Quality distortion block (6 × 6)
fell on a flat square. Quality with rotation was refused until 2.29.0 (#767); its cost is below, and it is checked against the
capture per site and against the box-downsized capture (`test/display-view-motion-diffraction-lattice-1.test.ts` to `-3.test.ts`).

**Cost** (the app request of [A device-pixel view rendered in parts](#a-device-pixel-view-rendered-in-parts), f/8, 2028 × 1352
in 96 × 96 parts, 30 of 294 parts timed, two repeats interleaved:
`ROWS=0,2 LENS=none,vignetting,distortion,fisheye,rotation node scripts/benchmark-display-view.mjs --app`, November 7, 2026,
built from this change, Node 24.19.0, Apple M5 Pro, one thread per process, load average 9.6–32.9 from other work, so
absolute times are upper bounds and the ratios are the measure). Lens variants: `vignetting` r2 −0.5 at 21.7 mm (−1 stop
at the corner); `distortion` that profile plus radial distortion k1 −0.05, k2 0.005 at 21.7 mm; `fisheye` the equisolid
projection; `rotation` yaw 0.05 and pitch 0.03 rad/s at 1/125 s, the default eight midpoints.

| Options | Lens | Part median | µs per display pixel, median | Against no lens | Whole view, one thread (extrapolated) |
| --- | --- | --- | --- | --- | --- |
| Speed | none | 43–48 ms | 4.6–5.2 | 1 | 16–18 s |
| Speed | vignetting | 53–59 ms | 5.7–6.3 | 1.2× | 19–20 s |
| Speed | fisheye | 66–73 ms | 7.2–7.8 | 1.5× | 22–24 s |
| Speed | distortion + vignetting | 169–179 ms | 18.2–19.3 | 3.8× | 51–55 s |
| Speed | rotation (8 midpoints) | 284–307 ms | 30.4–32.7 | 6.5× | 87–93 s |
| Quality | none | 75–79 ms | 8.1–8.4 | 1 | 30–33 s |
| Quality | vignetting | 389–415 ms | 41.8–44.1 | 5.2× | 117–123 s |
| Quality | fisheye | 350 ms | 37.5 | 4.5× | 104 s |
| Quality | distortion + vignetting | 510–526 ms | 54.8–56.5 | 6.7× | 151–156 s |
| Quality | rotation (8 midpoints; 2.29.0, #767) | 3338–3376 ms | 357.0–362.0 | 26× (against 127–131 ms, 13.6–13.9 µs, measured with it) | 989–1006 s |

- Prepare times do not change (28–55 ms over every row).
- **Speed** reads one scene point per query offset per midpoint, through the lens. Its cost is the mapping: radial
  distortion is inverted by the capture's own bisection per point (about 40 % of the profile), rotation multiplies the
  points by the midpoints.
- **Quality** sums every kernel tap with its own field factor, so the rectilinear view's shortcut (a site whose kernel
  reads one material takes a precomputed value) does not apply; most of the time is that sum (about 400 taps per site
  here), the lattice points themselves are cached.
- **Quality with rotation** renders since 2.29.0 (#767). It was refused by the per-tap count (217 728 scene queries per site
  against the environment's 100 000); the view now counts as the capture does, without the taps (see the refusals above).
  Its row was measured on its own, against its own no-lens row: `ROWS=2 LENS=none,rotation node scripts/benchmark-display-view.mjs --app`,
  November 23, 2026, commit a23aa32, Node 26.13.1, Apple M5 Pro, load average 5.6–8.2 from other work, two repeats. Each site
  sums 8 midpoints × 4 lattice groups × 49 taps (the fast kernel window) per spectral node, each tap with its own field factor,
  so it is the slowest row; a whole 2028 × 1352 view takes about 17 minutes on one thread. It stays on the CPU reference.
- **Coarse views of a moving subject** (2.30.0, [#798](https://github.com/Photivra/engine/issues/798)). A moving subject is
  read as spectral radiance, one value per spectral node in each ring entry. Up to 2.29.0 a coarse view's window (16
  midpoints, 4 lattice groups, 21 nodes, dozens of real pixels a side) did not fit the ring, and the points were read again
  for each kernel tap: correct, about an order of magnitude slower. The radiance ring is now sized to the window (above), so
  these views read each lattice point about once per midpoint, group and node; pixels are unchanged (a tagged cache).
  Measured on a 6000 × 4000 frame (6 µm, 50 mm f/8 with `lens.diffraction`, the four-spot filter and a 2 × 2 box, slanted
  edge, a 2 × 2 display-pixel region on the edge; moving subject 0.5 m/s at 1/60 s; paired and alternating on a machine at load
  average 16 to 25, so upper bounds; every pair gave the same samples), CPU s before → after: 192 wide, `fast: false`
  14.1–14.3 → 1.5–1.9; 96 wide, fast 7.7–8.0 → 1.2–1.4, `fast: false` 25.6–28.0 → 2.8–3.8. Camera yaw (a chart) and the
  192-wide fast view are unchanged within the scatter. Peak memory of the process 202 to 217 MiB for these views
  (`test/display-view-lens-radiance-ring.test.ts` checks the lookups).
- The capture's own cost with these options (#548's table in [Quick start, Optics](QUICK_START.md#optics)) is far higher;
  the view's follows the display pixels as before.

**2.27.0: defocus regrouped through the lens (#651), and the view's distortion inverse (#655).**

- *Global shutter.* A plain disc through the lens takes the regrouped path of [Defocus](#defocus) on fast requests (fixed 64-site
  in-focus tiles, each lattice group's points mapped once per tile and midpoint, then the disc by runs) where the lens's cost rule
  (`regroupedLensDefocusCheaper`, the rectilinear rule with the temporal midpoints) finds it cheaper for the render; a small region
  keeps the tap sum. The same sum regrouped: per-site electrons within 1e-9 relative of the tap sum and samples within one code on
  the out-of-focus lens cases (vignetting and distortion still, rotation with 3 and 8 midpoints, at disc radii 3, 11 and about 40;
  `test/display-view-lens-regrouped.test.ts`).
- *Rolling shutter, full method.* Each native row has its own instants. Sites are computed in fixed blocks of rows × 128 columns at
  absolute positions: a block reads the in-focus signal of its rows widened by the disc radius at the row's own instants (all three
  channels from one lattice lookup per point), then the disc by runs, so a row costs 2R + 1 in-focus rows instead of (2R + 1)² taps
  per site. It is the tap sum regrouped (the same tolerance), so it runs with `fast: false` too, and `view.defocus` then reports
  `convolution: "runs"` without a `fast` label. Under a rolling shutter every render of the request takes the row blocks, whatever
  the region's size (row bands when fast, single rows with `fast: false`; the cost rule acts under a global shutter only), so a request
  takes one method and a region equals the same pixels of a larger region and of the whole view bit for bit
  (`test/display-view-lens-rolling-regions.test.ts`). The refusal above 64 sites under a rolling shutter stays, as in the capture.
- *Rolling shutter, fast method (`motion.shutter.rolling/view-row-bands`).* Rows are grouped into fixed bands of h rows (odd, at most
  63) that all read the scene at the band's middle row's instants, so a band is one global-shutter problem: (h + 2R)/h in-focus rows
  per row. h is the largest height for which the in-focus image at each band's first and last rows (three columns, every midpoint)
  moves at most 1/128 site between the row's own instants and the band's. `view.defocus` reports `rollingBands: { rows, shiftSites }`
  (rows 1 and shift 0 with `fast: false`). Go/no-go against the full method on the validation charts (expected values within
  0.1 code RMS and 1 code at most): the plan's 1/32 site failed on a Siemens star through the frame centre (0.14 code RMS: the
  point-sampled in-focus image is aliased there, so the error does not shrink with the shift as a gradient bound would; 0.106 at
  1/64), and 1/128 passes (0.094 code RMS), so the method ships at 1/128.
- *Newton inverse of radial distortion.* The view's lattice points invert a radial distortion by Newton steps from the start point
  r₀ = d / s(d), which depends on that point alone (so regions stay equal to the whole view), then the bisection's own final bracket test, falling back to the bisection when a step leaves the bracket
  (`src/optics/radial-distortion-newton.ts`; the geometry's `undistort` hook). Within 4 ULP of the bisection over 10⁶ radii of each
  of the 33 catalogue profiles, so no flag; the capture keeps the bisection.
- Cost: [2.27.0 cost cases](#2270-cost-cases).

### Front-of-lens filter (#624)

`lens.filter` (docs/USAGE.md, "A filter in front of the capture's lens") multiplies the lens transmission by the filter stack's
transmission T(λ) at each sample wavelength. The view's expected signal takes its electrons per unit radiance at each spectral
node from the capture's own environment chain, so each node's value carries T(λ) and every site of the view integrates through the
filter, on the CPU and in the WebGPU kernels alike (they read the same per-node tables; no per-channel factor is formed). The
exposure the view shows is the capture's, metered through the filter. A flat filter of transmittance 2^-k gives the same view, bit
for bit, as the unfiltered request at 2^-k times the illuminance (test/simulate-capture-lens-filter.test.ts).

### Lens corrections and sharpening (#628)

From 2.25.0 the view accepts `output.lensCorrections` (a catalogue lens's distortion, lateral colour and vignetting corrections) and
`output.sharpening` (the unsharp mask), so a corrected or sharpened capture can be shown on screen as it is saved
(`src/facade/display-view-detail.ts`, loaded on demand with the opt-in kit). `output.diffractionCorrection` stays refused.

**Lens corrections.** The capture corrects its developed linear colour before the tone curve: output channel c of pixel q reads the
developed image bilinearly at its source point s_c(q) = q′(1 + k1|q′|²/R²), q′ = m·a_c·q (frame centre at the origin), times the
vignetting gain det J/E at that point ([Lens corrections in the development](DIGITAL_OPTICS_FOUNDATION.md#lens-corrections-in-the-development-570)). The view's renderer takes a correction hook
(`DisplayViewSetup.correction`) and reads, for each display pixel, the developed image where the capture's corrected pixels read it,
with the gain applied to each developed pixel's linear colour before the tone curve (its moments scaled by G and G², its slopes by G).
With lateral colour each channel has its own map, so the view renders three passes and takes each component's mean from its own pass
and the noise covariance from the green pass (the channels' footprints differ by a fraction of a display pixel there).

- **Fast (the default; registry `output.lensCorrections/view-footprint`).** A display pixel reads the developed rectangle between the
  maps of its edges' midpoints (neighbouring display pixels share those points, so the rectangles tile the frame along rows and
  columns), area-averaged with the exact overlap weights or the stratified samples, each developed pixel with the gain at its own centre.
  Approximations: the rectangle for the mapped quadrilateral, the gain at the developed pixel's centre for the one at each source point,
  and, on the exact area mean, the area mean of rendered pixels for the capture's bilinear reading of developed ones. Since 2.30.0
  ([#808](https://github.com/Photivra/engine/issues/808)), on the stratified estimate (a display pixel of more than 25 real pixels or
  more than samplesPerAxis²) each sample is one of the exact method's output pixels (the same jitter), read at its source point on the
  rectangle's linear map with the capture's bilinear weights: within mean 0.04 and worst 2 ΔE00 of the exact method on #808's band
  (AHD; 2.29.0: 0.28 and 12.9), and worst 4.7 with the bilinear demosaic (2.29.0: 18.7). This takes 30 to 60 % more CPU time than
  2.29.0 where the stratified estimate runs (about 30 % on #808's band, where it stays about 11 times faster than exact).
- **Exact (`fast: false`).** Each output pixel of the display pixel reads its source point's four developed pixels with the capture's
  bilinear weights and gain. With the bilinear demosaic and a per-component tone curve the output pixel's expected value is rendered from
  the weighted sum of its sources' developed moments (independent sources: the means add with b, the variances with b², the third
  cumulants with b³), as the capture interpolates before its tone curve; with AHD or the coupled rendering steps each source is rendered
  first (an approximation). The noise terms keep each source's slopes. The real pixels' memos are off on this path (each sample carries
  its own gain), so it costs several times the fast one.
- The vignetting correction is refused with `highlightMode` `"reconstruct"` or `"reconstruct-neighbors"` and with
  `gamutHandling: "desaturate-to-luminance"` (the view integrates those steps over the camera channels, before the gain);
  `simulateCapture` renders them.
- The `view.lensCorrections` assumption records the selection, the method and the number of passes.

**Sharpening.** The capture's mask acts on the encoded rendered values before quantization: y = x + a·(x − G_σ∗x) where
|x − G_σ∗x| ≥ threshold, clipped to [0, 1]. The view renders the real output pixels of the region and the mask's reach ⌈3σ⌉ (a 1:1 render,
with the lens corrections when the request has them), applies the capture's own mask (`applyUnsharpMask`) to their encoded expected values
and area-averages the result in linear light. The noise is the unsharpened view's covariance times the mask's noise gain at display
scale, Σh² with h = (1 + a)·δ − a·(W ⊗ W) and W_n = Σ_j Σ_k ω₀(j)·ω_n(k)·g(j − k)/s, the capture's Gaussian g averaged over display
pixels of s real pixels: the capture's own gain at 1:1, tending to 1 as display pixels grow. Approximations: the mask acts on expected
values (the noise's interaction with the threshold and the clip is not modelled), and the gain treats display pixels as independent.
There is one method. A display-scale mask (the encoded expected display pixels with W) was measured and left out: at 8 and 2 real
pixels per display pixel it was 1.6 and 2.1 codes RMS (12 and 37 at most) from the sharpened capture, against 1.5 and 2.4 (12.5 and
40) for no mask at all, because the mask's effect on a downsized image is the non-linear residue of its halos within each display pixel.
The cost of the 1:1 render follows the real pixels of the region: about the view's own cost where a display pixel holds no more real
pixels than its samples (K² = 256 by default), more on coarser views. The `view.sharpening` assumption records the settings.

**GPU.** Both run on the CPU reference: `gpu: "auto"` renders them on the CPU, labelled `unsupported-on-backend`.

**Validation** (`test/display-view-lens-corrections.test.ts`; November 15, 2026, Node 26, the machine heavily loaded). The reference is
the definition of the view: the capture with the same options (16-bit sRGB), decoded and area-averaged over each display pixel. A slanted
edge (20°) on a 192 × 128 frame at 187.5 µm, 8-bit codes of each component's expected value:

| Request | View | Fast: RMS, largest | Exact: RMS, largest |
| --- | --- | --- | --- |
| PV 24 1.8 wide open, distortion + lateral color + vignetting (the uncorrected view is 25.8 codes RMS from it) | 24 × 16 (8×) | 0.077, 1.3 (2.30.0, #808; 2.29.0: 0.16, 2.2) | 0.011, 0.057 |
| the same | 96 × 64 (2×) | 0.26, 12.1 | 0.031, 0.18 |
| the same | 192 × 128 (1:1) | 1.15, 85 | |
| 50 mm prime at f/8, `sharpening: { radiusPixels: 1, amount: 1 }` (the unsharpened view: 1.47, 12.5 at 8×; 2.35, 39.9 at 2×) | 8×, 2×, 1:1 | 0.010, 0.054; 0.039, 0.24; 0.054, 0.40 (one method) | |

- The fast method's largest differences are at the edge's demosaic overshoot: the capture interpolates developed values beyond [0, 1]
  before its tone curve clips them, and the fast method averages rendered (clipped) pixels. They fall as display pixels grow; the exact
  method removes them. The uncorrected view against the uncorrected capture on the same frame: 0.03 code RMS, 0.17 at most (2×).
- Distortion alone at 2×: fast 0.24 code RMS, 11.8 at most; exact 0.026, 0.16. Lateral colour alone: fast 0.04, 1.5. Vignetting alone:
  fast 0.03, 0.19.
- Regions are byte-identical to the whole view (three passes and sharpening), and prepared renders equal `simulateDisplayView`.
- *Noise with sharpening* (a uniform 18 % patch, 4 µm pitch, ISO 3200, σ = 1, amount 1; standard deviation of the green channel in linear
  light over the patch): at 1:1 the view 0.0549 against the capture's 0.0488 (12 % high: the gain treats pixels as independent, while
  the capture's demosaic correlates neighbours, so its mask amplifies less); at 4 real pixels per display pixel 0.0170 against 0.0161.
  Without the mask: 0.0296 against 0.0298 and 0.0127 against 0.0130.
- *Cost.* The fast corrections cost about one view per channel map (three with lateral colour); the exact method several times more
  (memos off; on the 192 × 128 frame at 8× about 18 s against 2 s for the fast one, the machine heavily loaded). Sharpening adds a 1:1
  render of the region and the mask's reach.
- *Shared passes (#649, 2.27.0).* The passes of one call share a site store (each native site's expected electrons, the value the
  signal integrated for that site, in fixed 64 × 64 tiles keyed by the site's coordinates, 32 MiB, least recently used first) and a
  store of the real pixels' recorded terms (the renderer's per-real-pixel memo, which under the fast method does not depend on the
  channel map: the gain is taken at the developed pixel's centre; 32 MiB). Both are dropped when the call returns; the passes run
  band by band of whole rows so a band's records are still held when its next pass reads them. With sharpening the view-size render
  runs for the first channel map only (the mask replaces every component's mean), and passes whose samples are not used draw no
  noise. The same operations on the same operands, so the samples, expected values and noise equal 2.26.0's byte for byte where
  #655 does not act (sharpening on a prime lens at 8×, 4× and 1:1, measured against 2.26.0). The 17 hash locks of
  `test/display-view-detail-shared.test.ts` use a catalogue lens, which #655's one kernel pass moves by rounding, so they were
  re-recorded on 2.27.0 (samples unchanged; see the changelog) and lock 2.27.0's own results. Reported counts follow the passes as they now run:
  `diagnostics.sampleCount`, `siteEvaluations` and `sceneLookups` and `view.estimation`'s `evaluatedRealPixels` are lower than in
  2.26.0 for these requests. The exact correction keeps its memos off, as before. Cost: [2.27.0 cost cases](#2270-cost-cases).

### Catalogue lenses (#569)

From #569 the view accepts `lens.catalogue` (the 33 generic lenses of [the lens catalogue](LENS_CATALOGUE.md); the three phone lenses with a phone `sensor.profile`), at every
f-number of each lens's range and down to its close focus, with `lens.defocus` and `lens.focusScatter`, the combinations
`simulateCapture` renders. The lens's distortion, vignetting and (for the fisheyes) projection go through the
[lens signal](#lens-projection-distortion-vignetting-and-rotation) as above; its PSF is the new part. With
`lens.catalogue: { kind, flare: true }` (#632) each site's expected electrons take the capture's veiling glare, (1 − g)·μ + g·Σ_λ A_c(λ)·Ē(λ),
with the frame's mean Ē read on the site lattice by the same rule; with `breathing: true` the view reads the plane at d·(1 + Δ)
as the capture does ([Flare and breathing](LENS_CATALOGUE.md#flare-and-breathing-632)).

- **What the capture does.** The catalogue lens's sampled PSF (5 × 5 field nodes × 5 wavelengths, centroid-aligned
  interpolation, diffraction and the lens's aberrations included) is resolved by the environment PSF quadrature at each
  query point's own field position and spectral node, and each of its (2R + 1)² taps reads the scene through the lens with its
  own field factor.
- **What the view does (an approximation, the `view.lensPsf` assumption).** The native raster is cut into square field
  zones of Z = ⌈max(W, H) / 64⌉ sites (94 on a 6000 × 4000 frame: 64 × 43 zones; one site on frames of at most 64 sites a
  side). Every site of a zone takes the PSF the capture's own resolver (`resolveLensSampledPsfKernel`) gives at the zone's
  centre, at each spectral node. Everything else is the capture's sum: every tap reads the lattice source point through the
  distortion and projection, with its own vignetting and distortion area factor. The error is the PSF's change across half a
  zone, plus, with the box aperture or the four-spot filter, the capture's per-query PSF positions (a fraction of a site
  from the site centre). `createDisplayViewLensPsf` in `src/facade/display-view-lens-signal.ts`, loaded on demand.
- **Fisheyes.** A ray at or beyond 90° from the axis sees no scene (zero radiance), and a sensor point outside the
  equisolid image circle looks straight back, as in the capture, so the 8 mm's view is black outside its 180° circle. The
  lens signal reads such a ray as zero instead of refusing it; the profiles' reach check skips it.
- **Tables.** Each zone's combined kernels (per lattice group, channel and spectral node; no material folded in) are the
  expected signal's own tables built with the zone's kernels, when a site of the zone is first read, and kept per prepared
  request in a least-recently-used cache of at most 64 MB (at least four zones). They change time and memory only. A zone
  costs about 0.7 ms at R = 4 with 20 spectral nodes (a 64 × 43 view of a 6 µm full frame, which reads every one of the
  2,752 zones once, took 1.9 s against 0.04–0.09 s with `lens.prime` and vignetting, for dead leaves and a radiance scene
  alike; Apple M5 Pro, Node 24.19.0); a 96 × 96 part of the app's view (about 284 native sites a side, plus the kernel's reach) reads at most 5 × 5 zones.
- **GPU:** these requests stay on the CPU reference, labelled `unsupported-on-backend` with `gpu: "auto"`, as for #563.
  No `src/gpu` code changed.
- **Limits:** the capture's own. `lens.diffraction`, `lens.psf` and the bokeh options are refused with the lens (it sets its own
  bokeh, #567, which the view reads in the PSF), a catalogue PSF with a defocus kernel above a combined radius of 16 sites is refused, and with the four-spot filter a large PSF can pass
  the environment's 100 000 scene queries per site (*PV 100 2.8 Macro Pro* at f/22 on 6 µm: 210 000), refused by both.

**2.27.0 (#655, CPU).** The same zones; the sum and its tables change:

- *One kernel pass per site.* Each site is Σ_n A_c(λ_n)·Σ_t K_{z,n}(t)·B(x − t)[n], with K_{z,n} its zone's PSF at node n and
  B(p)[n] = Σ_o w_o·F(p + o)·L(p + o)[n] the lattice point's spectral radiance pre-integrated over the query offsets (pixel-aperture
  nodes and filter spots) with each point's field factor F: (2R + 1)² taps per site instead of one combined kernel per lattice group
  and per-material sums, and the box aperture costs about what the point aperture does. The same sum regrouped: every site within
  1e-9 relative of 2.26.0's sum with one zone (`test/display-view-lens-catalogue-regrouped-1.test.ts`; the uniform-window check in `-1` and `-2`). B is spectral radiance (no
  channel response), kept per lattice point and midpoint in a ring as the lattice points are.
- *Zone kernels without the copies, kept across prepared views.* A zone builds only its PSF kernels (with their sums and first and
  second moments per node), not tables with every material's spectrum; they are kept by content (lens, f-number, focus, pitch,
  raster, nodes, zone) across prepared views, least recently used first, within 32 MiB. They hold optics only: no channel response,
  no scene.
- *Uniform windows, fast method (`lens.catalogue/view-uniform-window`, `lens.catalogue`'s `fast`).* On chart and material scenes a
  site whose every kernel tap reads one material takes Σ_n L_m(λ_n)·A_c(λ_n)·(F̄₀·S_n + ∇F̄·M_n + ½·Σ H_ij·M_ij,n): the
  pre-integrated field factor F̄ = Σ_o w_o·F(· + o) to second order about the site (its derivatives by central differences of the
  neighbouring lattice points), with S_n, M_n and M_ij,n the zone kernel's sum and first and second moments at node n. Go/no-go:
  every site within 1e-6 relative of the full method on every catalogue lens at its widest and narrowest aperture. The plan's
  first-order form failed it; the second-order form measures within 2.7e-8 and ships. `fast: false` (and
  `lens.catalogue: { kind, fast: false }`) sums every tap with its own factor; `view.lensPsf` reports
  `uniformWindows: "field-factor-second-order"` when the method is on.
- *Offset expansion, fast method (2.28.0, #685, `lens.catalogue/view-offset-expansion`, `lens.catalogue`'s `fast`).* With more than
  one query offset (the box pixel aperture, the four-spot filter) each pre-integrated lattice point B(p) = Σ_o w_o·F(p + o)·L(p + o)
  mapped every offset through the lens: four mappings per point for a 2 × 2 box, 64 % of the box's extra cost. On a fast request
  each offset's plane point and field factor come instead from a second-order expansion about its nearest site centre (value,
  central-difference gradient and Hessian of the 3 × 3 mapped site centres; offsets within half a site), each offset still reads
  its own material there, and a point whose offsets all read one material takes (Σ_o w_o·F_o)·L_m per node. A centre's coefficients
  depend only on its 3 × 3 centres, so regions equal the whole view. Go/no-go: every site within 1e-6 relative of the full method on
  every catalogue lens but the fisheyes and phones, wide open and at the narrowest f-number, 2 × 2 box, dead leaves at 12 µm
  (measured: 1.9e-11 at most), and with the four-spot filter and under a rolling shutter with rotation
  (`test/display-view-lens-offset-expansion-1.test.ts` to `-6.test.ts`). Fisheyes (rays beyond 90°) and radiance scenes keep the full method;
  `fast: false` maps every offset. `view.lensPsf` reports `offsetMapping: "second-order-expansion"`. The code is in the Quality kit.
- The distortion inverse is the Newton inverse of the lens section above. Cost: [2.27.0 cost cases](#2270-cost-cases). Since 2.28.0
  (#661) a still, rectilinear view in field zones renders on `webgpu-f32` with `gpu: "auto"` ([WebGPU, Catalogue lenses on the
  GPU](WEBGPU.md#catalogue-lenses-on-the-gpu-655)); the other catalogue-lens requests render on the CPU, labelled
  `unsupported-on-backend`.

**Two capture fixes this needed** (each changes only requests that failed before):

- `subjectDistanceM` may now equal twice the focal length (it had to exceed it), so *PV 100 2.8 Macro Pro* renders at its
  1:1 close focus f·(1 + 1/1) = 2f, in the capture and the view.
- A lens whose range excludes f/8 (*PV 800 9*, f/9–f/32) failed every request: the exposure anchor f/8, 1/125 s, ISO 100 lay
  outside its range. Such a lens now takes the same reference exposure at the aperture of its range nearest f/8, here its widest
  (t = 1/125 s × (N₀/8)², the same N²/t and so the same reference luminance); every other lens keeps f/8. (An ideal lens with a
  narrowed range, 2.18.0, takes the same rule.)

**Validation** (`test/display-view-lens-catalogue.test.ts`; reference: `calculateEnvironmentSensorPhotoSignal` on the
capture's own site record, its catalogue PSF quadrature, evaluated with the capture's scene):

| Case | Zones | Largest per-site difference | Mean |
| --- | --- | --- | --- |
| 60 × 40 sites of 1.5 µm, dead leaves or a radiance scene: PV 50 1.2 Pro, PV 8 and PV 15 fisheyes, PV 50 1.8 (kernel radius 3–10) | 1 site | ≤ 2e-15 (test: 1e-12) | |
| The same frame, PV 24 1.4 Pro at f/2 with the 2 × 2 box, four-spot filter, AHD, `lens.defocus` and `lens.focusScatter` | 1 site | 2.5e-3 (test: 5e-3) | |
| Whole 6 µm full frame (6000 × 4000), 300 sites, dead leaves: PV 24 1.8 and PV 16 2.8 wide open, PV 100 Macro at 1:1 f/22, PV 8 fisheye | 94 sites | 0.66 % (test: 1 %) | ≤ 1.2e-4 (test: 3e-4) |
| The 30 lenses other than the phone lenses, at their widest and narrowest f-number at their close focus, 12 µm full frame, 12 sites each | 47 sites | below 1 % (test) | |

- *Ties on chart boundaries.* Lattice source points that fall exactly on a chart boundary (a Siemens star's spokes through the
  frame centre) round as the lattice does in the view and, since 2.21.0, in the capture's quadrature too, which reads each tap at
  its lattice point ([#588](https://github.com/Photivra/engine/issues/588), as [#565](https://github.com/Photivra/engine/issues/565)
  does for `lens.diffraction`; [Generic lens catalogue](LENS_CATALOGUE.md)), so both resolve a tie to the same material. The table
  uses dead leaves and radiance scenes, which have no such ties.
- *Against the box-downsized capture:* a slanted edge through *PV 24 1.8* wide open (6 µm, 192 × 128 shown at 24 × 16)
  within the rectilinear test's 0.6-code RMS and 3-code maximum.
- Regions are byte-identical to the whole view, and prepared renders (also with `gpu: "auto"`) to `simulateDisplayView`.

**Cost** (the app request of [A device-pixel view rendered in parts](#a-device-pixel-view-rendered-in-parts): 6000 × 4000 at
6 µm, 2028 × 1352 in 96 × 96 parts, the app's composite chart at 0.63 m, 30 of 294 parts timed, two repeats interleaved;
`ROWS=0,2 PARTS=30 REPEATS=2 LENS=none,catalogue:pv-50-1.2-pro,catalogue:pv-50-1.2-pro:open,catalogue:pv-24-1.8:open,catalogue:pv-16-2.8:open,catalogue:pv-100-2.8-macro-pro:22 node scripts/benchmark-display-view.mjs --app`,
November 9, 2026, built from this change, Node 24.19.0, Apple M5 Pro, one thread per process, load average 7.7–40.4 from
other work, so absolute times are upper bounds and the ratios are the measure). The catalogue rows replace the prime with the
lens (no `lens.diffraction`: the lens's PSF includes it) and keep the row's exposure; R is the PSF's kernel radius.

| Options | Lens | Prepare | Part median | µs per display pixel, median | Against no lens | Whole view, one thread (extrapolated) |
| --- | --- | --- | --- | --- | --- | --- |
| Speed | none (`lens.prime` 50, f/8) | 32–45 ms | 47–77 ms | 5.0–8.3 | 1 | 18–26 s |
| Speed | PV 50 1.2 Pro, f/1.2 | 71–91 ms | 211–321 ms | 22.6–34.3 | 4.2–4.5× | 63–96 s |
| Speed | PV 24 1.8, f/1.8 | 81–93 ms | 372–420 ms | 40.0–44.8 | 5.4–8.0× | 119–124 s |
| Speed | PV 50 1.2 Pro, f/8 | 52–65 ms | 436–720 ms | 46.8–77.1 | 9.3–9.4× | 129–212 s |
| Speed | PV 16 2.8, f/2.8 | 84–86 ms | 590–655 ms | 62.8–69.9 | 8.4–12.6× | 174–193 s |
| Speed | PV 100 2.8 Macro Pro, f/22 | 65–71 ms | 1.80–1.91 s | 193–204 | 25–39× | 531–559 s |
| Quality | none (`lens.prime` 50, f/8, diffraction) | 49–81 ms | 74–165 ms | 8.0–17.6 | 1 | 30–63 s |
| Quality | PV 50 1.2 Pro, f/1.2 | 75–82 ms | 299–318 ms | 32.1–33.9 | 1.9–4.0× | 90–94 s |
| Quality | PV 24 1.8, f/1.8 | 90–98 ms | 514–533 ms | 55.0–57.2 | 3.2–6.9× | 152–157 s |
| Quality | PV 50 1.2 Pro, f/8 | 51–84 ms | 522–637 ms | 55.7–68.4 | 3.9–7.0× | 154–248 s |
| Quality | PV 16 2.8, f/2.8 | 91–95 ms | 766–789 ms | 82.4–84.4 | 4.8–10.3× | 228–232 s |
| Quality | PV 100 2.8 Macro Pro, f/22 | refused (210 000 scene queries per site) | | | | |

- The cost is the tap sum, as for Quality with a lens (#563): every tap of every lattice group with its own field factor,
  about (2R + 2)² × 4 taps per site with the 2 × 2 box. It grows with R², so it is lowest wide open for the sharp lenses and
  highest stopped down (diffraction) and for the softer wide lenses. The ratios pair the extremes of the two rows' medians.
  Prepare grows from 32–81 ms to 51–98 ms (the lens's PSF profile); the zone tables are built during the renders and are
  inside the part times.
- **For interactive use:** a 96 × 96 part takes about 0.2–0.8 s on one thread for most lenses and settings (1.9 s at the
  Macro's f/22), against 50–80 ms without a lens, so a whole 2028 × 1352 view takes about 1–3 minutes of CPU (9 minutes for the
  Macro stopped down), divided by the workers rendering parts. A progressive viewer should render the visible parts first, or a
  coarser view (cost follows the display pixels), until the GPU renders these requests.
- The capture's own cost with a catalogue lens is far higher ([Lens catalogue, Cost](LENS_CATALOGUE.md)); the view's follows
  the display pixels as before.

### Monte Carlo estimator and its error

A point drawn uniformly in F_P lands in real pixel j with probability w_j/A, so the mean of
E[L_j] over such points is unbiased for E[D_P]. The rectangle is split into K × K strata with one
seeded, uniformly jittered point in each (stratified sampling; Owen, *Monte Carlo theory, methods and
examples*, §8.4; PBRT §13.8):

- where E[L] is constant over the footprint the estimate is exact for any K;
- at a straight edge of contrast C, about K strata are cut and each contributes a variance of at most
  C²·f(1 − f)/K⁴, so σ ≈ C/(√6·K^{3/2}): 0.6 % of the contrast at K = 16;
- n edges in a pixel add their variances: σ ≈ C·√(n/(6K³)).

Measured at the centre of a 36-cycle Siemens star (every display pixel crossed by many edges), the
RMS error of the expected value fell from 10.1 to 3.8, 1.4 and 0.49 8-bit codes for K = 4, 8, 16 and
32: a factor 2.6–2.8 per doubling of K, as K^{-3/2} predicts.

**Pilot.** A fixed grid (one point per about two sites, 4 to 16 per axis) over the footprint widened by
the demosaic, filter and kernel reach classifies each display pixel. Pixels whose grid returns one
scene value, and whose eight neighbours' grids do too, use K/4 samples per axis (at least 1); the
others use K. The grid is deterministic, so the sample count does not depend on the random draws and
the estimate stays unbiased either way; the neighbour rule catches edges that only clip a corner.

The samples and the noise of each display pixel are seeded by `sensor.noiseSeed` and the display
pixel's index (`view.region` renders are byte-identical to the same pixels of the whole view).

## Readout, demosaic and development of a sampled pixel

**Sites.** Each site's normalized RAW value (code − black)/(white − black) is approximately normal with
mean k_c·e and variance k_c²·(e + σ_read²) + Δ²/12/(W − B)², where e is the expected electrons
(photo plus dark, Poisson, so variance e), k_c = digital gain/(conversion gain·(W − B)), σ_read the
regime's combined read noise and Δ²/12 the ADC rounding (times the digital gain squared, plus a
second rounding when a digital gain applies; EMVA 1288 Release 4.0, §2; Bennett 1948). It is then
clipped at the white level 1, exactly as the development clips sites; for Y ~ N(m, s²) and
z = (1 − m)/s:

```formula
E[min(Y, 1)] = m − s·(φ(z) − z·(1 − Φ(z)))
E[min(Y, 1)²] = m²Φ − 2msφ + s²(Φ − zφ) + (1 − Φ)
```

with Φ from Abramowitz & Stegun 26.2.17 (error below 7.5e-8).

**Demosaic.** The bilinear demosaic is linear: each camera channel of the pixel is Σ_k w_k·n_k, with
mean Σ w_k E[n_k] and, the sites being independent, variance Σ w_k² Var(n_k); the three channels use
disjoint sites, so they are uncorrelated.

**AHD** (Hirakawa & Parks 2005, `createAhdDemosaicTask`) builds two candidates, green along the rows
or the columns with the 5-tap filter, red and blue from colour differences. Each candidate is linear in
the mosaic (`ahdCandidateKernels` derives its kernels as responses to unit sites, reach 3); AHD's only
non-linear step is choosing one per pixel by CIELAB homogeneity. The view propagates both candidates
with their full channel covariance (the colour differences correlate the channels). Their expected value
then follows AHD's choice on the noise-free mosaic ([below](#ahds-choice-where-the-scene-decides-it-457)):
the chosen candidate's where the scene decides the choice, the average of the two on a tie, which is every
flat neighbourhood, where the noise decides it.

### AHD's choice where the scene decides it (#457)

Until this change the view averaged the two candidates' rendered results everywhere. That is right where the
noise decides AHD's choice, but at structure finer than a few sites (a Siemens star's centre, a sharp edge
without the anti-aliasing filter) the scene decides it: on the noise-free mosaic one candidate is
markedly more homogeneous, and with ISO 100 noise the capture takes that candidate in nearly every
realization. The average then differs from the capture's colour by up to half the candidates' difference.
Validation set F found it: on the 24 MP full frame at 2028 wide (2.96 real pixels per display pixel) the
expected value at the star's centre was 5.1 codes RMS and up to 34 codes from the capture, against the
2-code limit; with AHD alone 19.3 codes RMS against the seven-reference mean, where one reference is 3.08
from that mean. Diffraction and the four-spot filter alone matched within 0.2 code, and the miss shrank
as the footprint grew (7.7 codes at 800 wide).

**Model.** For each real pixel whose two candidates' camera-channel means differ, the view runs AHD's own
steps on the expected normalized site values, clipped at white (`createAhdDirectionPlane`: the directional
greens, the candidates, their CIELAB with the white-balanced homogeneity matrix, the homogeneity counts
with their adaptive tolerances and the 3 × 3 sums, reading neighbours at their reflect-101 positions as
`createAhdDemosaicTask` does). A decided direction takes that candidate's rendered mean; a tie keeps the
average. Each position's greens, candidates, CIELAB and homogeneity are computed once per render and
kept in rings of native rows (the exact path keeps the region's columns, the stratified estimator one
display pixel's footprint at a time). One-material samples, whose candidates are equal up to rounding,
skip it. This is a first-order model of the expectation: it takes the noise-free choice as the capture's
choice. Where the noise can flip the choice (a near-tie at a structure, or low signal) the capture's mean
lies between the chosen candidate and the average (2.22.0: see [AHD at low signal](#ahd-at-low-signal), a
labelled approximation). **The noise terms are unchanged** (the candidates' averaged
covariance and the independent choice variance; see the [known limit](#known-limit-quality-noise-at-small-footprints)).

**Evidence.**

- *The direction is the task's.* On a 64 × 48 random mosaic and a 64 × 48 star mosaic the view's direction
  equals `createAhdDemosaicTask`'s direction map at all 3 072 pixels of each, borders included (the task
  keeps its planes in float32, the view in binary64; no decision differed; `test/display-view-ahd-choice.test.ts`).
- *Against the capture* (`node scripts/validate-display-view.mjs --options quality` and `--set F`, seven
  reference seeds, limits unchanged; October 31, 2026, Node 24.19.0, macOS arm64; `main` at `50dfe3e`
  against this change):
  - Set F, star centre, 24 MP at 2028 wide: 5.13 → 0.78 codes RMS (limit 2), at most 34.4 → 9.5; false
    colour 16.72 → 13.32 codes against the reference's 13.32; mean error 0.27 → 0.01 code.
    100 MP at 4000 wide: 3.60 → 1.02 codes RMS, at most 21.7 → 7.5; false colour difference +3.03 → +0.12.
    Against the seven-reference mean the full frame's error is 0.41 codes RMS, below one reference's
    0.67 from that mean. AHD alone: 19.3 → 2.84 codes RMS against the mean (one reference: 3.08).
  - The default 155-case matrix: 50 of its 75 Quality cases change, no Speed case and no uniform patch
    changes, and no metric moves outside its limit. Star centres at ISO 100: expected-value RMS 1.02 →
    0.77 (24 MP, 384 wide), 1.64 → 0.82 (24 MP, 800 wide), 0.88 → 0.73 (100 MP, 800 wide), 2.00 → 1.95
    (1.4 µm, 800 wide); their false-colour differences go from −0.06…+0.77 to −0.24…+0.13 codes. Case 17
    (bar groups, 1.4 µm, 384 wide): false colour +0.41 → +0.01; case 92 (slanted edge, 1.4 µm, 800 wide):
    +0.48 → +0.41 (#379), MTF50 +1.1 % → −0.1 %. The largest mean error of a Quality chart at ISO 100 falls
    from 0.30 to 0.25 code. At ISO 1600 and 6400 the mean errors and expected-value RMS change by at most
    0.01 code.
  - The three re-recorded hash-lock cases against 16 reference captures each: AHD dead leaves with the
    Reinhard curve 0.37 → 0.16 codes RMS; the AHD star of the per-real-pixel memo 1.51 → 0.61; the AHD
    patch edge at ISO 3200 without diffraction 7.56 → 3.88 (at most 55.1 → 17.7), and at ISO 100
    7.50 → 0.68 (at most 40.2 → 2.35).
- *Cost* (`node scripts/benchmark-display-view.mjs`, Node 24.19.0, Apple M5 Pro, three interleaved repeats,
  load average 1.3–6): the app's Quality request (`--app`, 2028 × 1352 in 96 × 96 parts) 23.4–24.4 s →
  26.9–28.0 s for the whole view extrapolated (+12–15 %), part median 60–64 → 66–69 ms; whole Quality
  views on the stratified estimator +12 % to +21 % (24 MP star at 192, 384 and 800 wide, dead leaves at
  384). Speed is unchanged.

**Development.** White balance multiplies each channel; the highlight clip at the smallest gain uses
the same clipped-normal moments; the colour matrix (camera → XYZ → linear sRGB) combines the channels
with their covariance; the tone curve and the clip to [0, 1] act per component (identity in closed form;
positive Reinhard by 16-point Gauss–Legendre quadrature on four panels). The mean of these moments is
the sample's E[L_j], so a clipped noise floor lifts dark tones and a clipped highlight stays white, as
in the real image.

**Skewness at low signal.** Shot noise is Poisson, so with a few electrons per site a pixel's linear
sRGB component is skewed, and the colour matrix amplifies the skew (red takes 3.24 × X, so the X sites'
third cumulant enters 3.24³ times). A normal model then over-states how much the clip at 0 lifts the
mean. Each component is a linear combination Σ_k a_k·n_k of independent sites, so its third cumulant
is exact, κ₃ = Σ_k a_k³·k_c³·e_k (Poisson electrons have κ₃ = e; read and rounding noise add none), and
the mean of the clip carries the first-order Edgeworth term: with γ = κ₃/s³,
E[(Y − t)₊] gains s·γ·z·φ(z)/6 at z = (t − m)/s, so

```formula
E[clip(Y, 0, 1)] = (normal value) + (s·γ/6)·(a·φ(a) − b·φ(b))
a = −m/s
b = (1 − m)/s
```

with |γ| limited to 1. On a 1.4 µm sensor at ISO 6400 (about six electrons per site on an 18 % grey)
this took the red mean error of the bilinear view from +0.8 to +0.0 codes.

## Noise of the display pixel

Linearize the non-linear steps around each sample with their **expected** slopes Γ (Stein's lemma: for
normal X, Cov(g(X), X) = E[g′(X)]·Var(X), so E[g′] is the best linear predictor's slope; Stein 1981). Then

```formula
D_P − E[D_P] ≈ Σ_k (J·M·Γ)_c(k) · β_k · ε_k
```

a weighted sum of the independent site noises ε_k, with β_k = Σ_j (w_j/A)·W_jk the total weight of
site k in the display pixel after demosaicing and averaging. Its covariance is

```formula
Cov(D_P) = Σ_c B_c·σ_c²·a_c·a_cᵀ
a_c = J·M·Γ·e_c
B_c = Σ_{k ∈ c} β_k²
```

with σ_c² the site variance of channel c (variance of the mean of correlated pixels: NIST/SEMATECH
e-Handbook, §2.5.5, propagation of error). B_c holds the demosaic correlation exactly. For the bilinear
kernels it is separable: with w(k) the overlap of real column k,
b(k) = w(k) + ½(w(k − 1) + w(k + 1)) spreads red and blue, so B_red = Σ_even b(k)²·Σ_even b(l)²/A²
(blue on the odd sites), and green's quincunx sums nine separable terms of p(k) = w(k) and
q(k) = ¼(w(k − 1) + w(k + 1)). A test checks the closed form against a brute-force spread of every
pixel's weight through its phase's kernels to 1e-12. For a demosaic whose kernels preserve the mean,
the block mean of a channel is the mean of that channel's sites plus terms that cancel except at the
block edge, so the bilinear B_c also serves AHD.

Two terms are added as independent per-pixel variances, weighted by Σ_j (w_j/A)²:

- what the linearization misses: Var(g(X_j)) − (linear prediction), non-zero only where a clip or the
  tone curve bends within the noise;
- the real pixels' output rounding, Δ²/12 in the encoded domain mapped to linear light;
- with AHD, the variance of its per-pixel choice: where the choice is driven by noise, each pixel
  deviates from the candidates' average by ±½(H − V), variance ¼·Var(H − V), linear in the sites.
  AHD sums homogeneity over 3 × 3 pixels, so neighbouring choices are correlated and this
  independent-pixel term under-states the block variance somewhat (see the Quality noise rows).

D_P is the mean of hundreds of independent site noises, so one correlated normal draw (Cholesky
factor of the 3 × 3 covariance) gives its noise (central limit theorem). It has the statistics of the
resized capture, not the same realization.

## AHD at low signal

AHD's choice between its candidates depends on the noise: with a few electrons per site it prefers
neighbourhoods that look homogeneous, and that shifts the colour. The view follows AHD's choice on the
noise-free mosaic (see above) but does not model how the noise moves that choice. **This is a labelled
approximation** (`view.demosaic` reports `lowSignalNoiseChoice: "not-modelled"`, `scientificStatus:
"approximation"` and the measured bias below).

**Measured bias (2.22.0).** The difference the noise-driven choice makes, in 8-bit codes, mean over a
centred 32 × 32 block, f/8, 2.21.0's correction as the reference (Node 24.19.0, macOS arm64):

| Request | Mean shift of the view (red, green, blue) | Largest per pixel |
| --- | --- | --- |
| 1.4 µm, 12 MP, 18 % grey, ISO 6400, 96–800 wide | red +3.8 to +4.2, green and blue within 0.15 | 6.7 (one 23-code outlier at 800 wide, at a clip) |
| 1.4 µm, 12 MP, 3 % grey, ISO 6400, 384 wide | −0.9, −1.6, −2.2 (the correction raised them) | 5.7 |
| 1.4 µm, step wedge and dead leaves, ISO 6400, 384 wide | red +4.0 and +4.6 | 6.0 and 6.5 |
| 6 µm, 24 MP, 18 % and 3 % grey, ISO 6400, 384 wide | within 0.26 | 0.28 |
| The app's Quality request, 6 µm, ISO 400, one centre part | within 0.001 | 0.01 |

A positive red shift means the view's red is above the resized capture's: on a phone-size sensor at ISO
6400 the capture's red is about 4 codes below what the averaged candidates predict. On full-frame pixels
the shift stays under 0.3 code.

**History.** From 2.6 to 2.21 the view added a low-signal correction: where a sampled pixel's noise
exceeded 0.01 in linear light, it added AHD's bias for a flat neighbourhood with its channel means,
estimated by Monte Carlo draws (2048 per state, 8192 with `fast: false`) and kept per setup on a
logarithmic grid of the three channel means, interpolated trilinearly. 2.22.0 removes it
(2026-11-11): the view keeps no precomputed values indexed by channel signal levels, and its
signals are integrated per site at use. Computing the correction per site at use instead was measured and
rejected: one evaluation costs about 18 ms (2048 draws, about 10 µs each) or 74 ms (8192), so the 16 384
samples of the 1.4 µm 32 × 32 block above would take about 290 s (fast) and 5.4 h (`fast: false`), against
0.2 s and 0.9 s with the grid, and the app's centre part about 970 s against 4 s. Fewer draws per site
leave the per-pixel sampling noise the grid avoided (the spread of one draw is about 0.1 linear against a
bias of about 0.01), and antithetic draws reduced the variance only 1.0–2.9×.

**Deprecated API (2.10, kept until 3.0.0).** The operations that moved correction states between realms
remain as checked no-ops: `prepared.correctionKey()` returns null; `prepared.collectCorrectionStates(view)`
checks the view and returns `{ key: "", gridKeys }` with no keys; `prepared.computeCorrectionStates(gridKeys)`
checks the keys (an `Int32Array` of integers in [0, 97³)) and returns no states;
`serializeDisplayViewCorrectionStates()` returns `[]`; `bindDisplayViewCorrectionStates(entries)` checks the
entries as before (an `InvalidConfigurationError` for a malformed one) and returns 0. `diagnostics.ahdCorrectedPixelCount`
is always 0. They change no byte of a render.

## Coupled rendering (#593, #601)

The luminance tone curves (`extended-reinhard-luminance`, `naka-rushton-luminance`), `highlightMode: "reconstruct"` and the
hue-preserving `gamutHandling: "desaturate-to-luminance"` (#601) act on all three components of a pixel together, so the
per-component moments above do not apply. `src/facade/display-view-rendering.ts` gives the view their moments; requests without
them run the per-component arithmetic unchanged (the hash locks are unchanged).

- **Tone curves, by conditioning on luminance.** The developed linear sRGB is normal, y ~ N(μ, Σ) (Σ from the clipped channel
  variances and the slopes, as for the per-component path). With L = wᵀy (w the sRGB Y row), y_k given L is normal with mean
  μ_k + β_k(L − μ_L), β = Σw/(wᵀΣw), and variance Σ_kk − β_k(Σw)_k (standard Gaussian conditioning). For each L the rendered
  component clip(y_k·r(L), 0, 1), r = f(L)/L (r = 1 for L ≤ 0, as `prepareSdrPixelTone`), has the closed-form clipped-normal
  moments, so the mean and variance are 1-D integrals over L. **Full:** a composite 16-point Gauss–Legendre rule over
  μ_L ± 8.5σ_L in 4 panels, split at L = 0, in standardized units. **Fast:** an 8-point Gauss–Hermite rule where μ_L > 17σ_L
  (the ratio is smooth over the range), else the full rule. Expected slopes for the noise split (Stein's lemma):
  E[∂out_k/∂y_j] = E[1_in·(δ_kj·r + y_k·r′(L)·w_j)], plus, where the ratio jumps at L = 0 (Naka–Rushton with n ≠ 1), the
  jump's term p_L(0)·E[out(0+) − out(0−) | L = 0]·w_j.
- **Reconstruct and desaturation, by a 3-D rule.** Where a pixel's camera channels reach the reconstruct blend (any channel
  within 8.5σ of 0.8 of white or above) or, with the desaturation, a rendered component reaches 1 within reach, the whole chain
  (white balance, highlight, matrix, tone curve, desaturation, clip) is integrated over the pixel's normal camera channels with a
  tensor Gauss–Hermite rule in Cholesky coordinates, with the chain's slopes (a.e.) at each node. **Full:** 16 points per axis
  (4,096 nodes). **Fast:** since 2.27.0 (#656) 3 per axis (27 nodes) where every channel's standard deviation is below 0.01 and a
  kink probe finds no output clip, desaturation start or zero luminance within 8.5σ of the mean, else 6 per axis (216);
  `view.rendering` reports `chainPointsPerAxis: "3-or-6"` (16 with `fast: false`). The GPU kernels take the same order and probe;
  a decision inside their float32 bound flags the pixel for the host's reference. Elsewhere `reconstruct` is the unclipped white balance (exactly linear) and the
  desaturation changes nothing. The Gauss–Hermite nodes are the eigenvalues of the Jacobi matrix (Golub & Welsch 1969), found by
  Sturm-sequence bisection with correctly rounded operations only (the same bits in every engine).
  2.28.0 (#662): with the identity tone curve and the component clip (Recover without a tone curve) the tone and gamut slopes
  are the identity at every node and the clip's is diag(inside), so the chain takes them as such instead of forming the 3 × 3
  products; the results are the same bits (a `+0` term leaves a sum that starts at `+0` unchanged), fast and full.

**Accuracy (measured, `test/display-view-coupled-rendering.test.ts`).** Against seeded Monte Carlo of the same chain (400,000
draws): tone-curve means within four standard errors and variances within 2 %; the chain's means within 1·10⁻³ plus four
standard errors (the 16-point rule's own error at kinks, measured ≤ 5.3·10⁻⁴ against a 48-point rule at channel σ up to 0.1)
and variances within 10 %. Fast against full over a seeded sweep (300 means and covariances, channel σ up to 0.076): tone
6.7·10⁻⁶; chain 1.5·10⁻² (2.4·10⁻⁴ for σ ≤ 0.01, base-ISO noise), in linear light; with the 3-or-6 order (#656; 24 of the
300 take 3 points) 1.45·10⁻² and 2.41·10⁻⁴. A sweep of means within 3σ of 0.8 of white, of white and of a channel's clip level
(the kinks the 3-point order must not cross unseen): the 42 of 300 that take 3 points are within 1.9·10⁻³ of the full rule, inside
the 6-point rule's own 2.5·10⁻³ for σ ≤ 0.01 on that sweep. Against the downsized capture
(24 × 16 views of a 192 × 128 frame): the Standard and Flat looks, extended Reinhard, reconstruct and the desaturation agree in
every channel's mean within 0.5–0.6 codes plus three standard errors, fast and full.

**Scientific status.** Full: exact in the limit of the view's normal model. Fast: an approximation within the bounds above.

**Highlight reconstruction from neighbors (#602).** `highlightMode: "reconstruct-neighbors"` rebuilds clipped channels from the
color ratios around each clipped region (src/color/neighbor-highlight-reconstruction.ts): pixels within 2 of a clipped pixel
(whose demosaic reads clipped sites) are widened into the region; the region takes the mean ratios of the unclipped pixels within
2 more pixels (fast) or their harmonic interpolation inward (full, successive over-relaxation; since 2.23.0 with the optimal
relaxation factor of the region's bounding rectangle, `neighborHighlightOmega`). The view finds each clipped region
on demand from the render's noise-free channels (the expected sites through the bilinear kernels) and integrates each real
pixel's rebuild over its normal channels with the 3-D rule above. Measured against the downsized capture of an over-exposed
color chart (24 × 16 views of 192 × 128): channel means within 0.03 codes; per display pixel within 2.1 codes fast (the clip
mode's own 2.1, the capture's noise) and 4.4 full (the capture's noisy boundary values against the view's noise-free ones). A
region larger than 65,536 (fast) or 262,144 (full) pixels is solved per tile of 256 × 256 or 512 × 512 pixels (since 2.23.0,
#605: its part in each tile, with the members in raster order, so the result does not depend on where a render first reaches
the region; 2.22.0 took the part its search from that pixel found).

**GPU.** The Speed and Quality kernels run the luminance tone curves, `reconstruct` and the desaturation, with the fast and the
full rules ([WEBGPU.md](WEBGPU.md#coupled-rendering-steps-593-601)). Since 2.23.0 (#605) they run `reconstruct-neighbors` too, fast
and full, with the regions' ratios found on the host by the reference's own code ([WEBGPU.md](WEBGPU.md#neighbor-highlight-reconstruction-605)).

## Drawing the noise near a bound

The drawn display value is clipped to [0, 1] like any light level. Where its noise reaches 0 or 1
(within 4σ), a normal centred on the expected value would have a clipped mean above (or below) it,
while the real average of pixels in [0, 1] is unbiased. The centre of the normal is therefore moved,
by bisection on the clipped-normal mean, so that the clipped draw keeps the expected value. This
matters only where each display pixel averages few, very noisy real pixels (a 1.4 µm sensor at
ISO 6400 shown 800 pixels wide: the red error was +3.5 codes before, within ±0.4 after).

## Highlight count (#533)

`diagnostics.highlight` reports how many of the real capture's output pixels in the rendered region are saturated
(clipped highlights), the count `simulateCapture` reports as `diagnostics.highlight.saturatedPixelCount`.

**The capture's count is one noise sample.** The capture counts an output pixel when at least one RAW site its demosaic
reads is clipped (flagged saturated, or at the white level). That count depends on the drawn noise
(`sensor.noiseSeed`): a pixel whose sites sit near white is counted on some seeds and not on others.

**The view reports its expected value.** The view renders no RAW, so it reports the count's expected value over the noise:

```formula
saturatedPixelCount = Σ_j w_j·P_j
P_j = 1 − Π_k (1 − p_k)
p_k = P(value_k ≥ 1)
```

- j runs over the real output pixels of the region, and w_j is the part of pixel j inside it: 1 inside, a fraction
  where a region edge cuts a real pixel.
- k runs over the distinct sites pixel j's demosaic reads. A site read twice through a mirrored border counts once.
- p_k comes from the site model the expected value already uses (["Readout"](#readout-demosaic-and-development-of-a-sampled-pixel)):
  the site's normalized value is normal with mean k·e and variance k²·e + c₀ (shot, dark, read and ADC noise). So
  p_k = 1 − Φ((1 − k·e)/σ) is the clip's own slope, `upperClip`'s third moment.
- p_k is exactly 0 or 1 beyond 8.5 σ from white, where the clip itself is out of reach.
- The sites' noises are independent, so P_j is the probability that pixel j is counted.
- The count is estimated the way the expected value is (`view.estimation`):
  - exactly over every real pixel of the footprint (the exact area mean);
  - or as A times the mean of P over the stratified samples (A real pixels per display pixel), which is unbiased.

So the count is a real number, not an integer. The per-real-pixel memos, the one-material replay and the site ring carry
P_j with the other recorded terms. The count reads no extra site and draws nothing, so no sample, expected value, noise
σ or other diagnostic changes: the hash locks of `test/display-view.test.ts`, `display-view-pixel-memo.test.ts` and
`display-view-speed-material.test.ts` leave `diagnostics.highlight` out and keep their hashes.

**Agreement with the capture** (`test/display-view-highlight.test.ts`):

- **Every site far from white.** Every P_j is then exactly 0 or 1, and the view's count equals the capture's count of
  the same pixels exactly. A checkerboard 3 stops over white with point sites gives 1 632 pixels (bilinear) and 2 208
  pixels (AHD) of 2 400, at 1:1, at 2 × 2 and at 3 × 4 real pixels per display pixel. A 6 × 5 footprint (stratified)
  is within 1 %.
- **Near white.** A uniform grey with its green sites at the white level, 40 × 30. Over noise seeds 1–3 the capture
  counts 709, 702 and 696 pixels; the view's expected count is 697.4. The test checks the view against the mean of 8
  seeds at three view sizes.
- **Regions are additive.** A display pixel's share is the same in every region that renders it, so the counts of
  regions that tile the view sum to the whole view's count, up to floating-point summation order (tested per pixel
  and summed).

**AHD is an approximation here.** With AHD the capture counts every site within 3 sites of the pixel, clipped to the
raster (`AHD_VALUE_REACH`, its interpolation reach). That is 49 sites. The view counts only the 25–29 of them that its
AHD candidates read. Reading the other sites would change `sceneLookups` and cost site evaluations the image does not
need. The two counts agree along a straight clipped edge: each candidate reads a site 3 away in every row and column
direction. The view's count can be lower where a clipped area ends in a corner, or at a clipped speck 2–3 sites away
diagonally. On the checkerboard above they agree exactly.

**The capture's other saturation flag.** The capture also flags a site whose electrons reach the full well before the
ADC. The view assumes that this happens only at or above the white level. That holds because the white level is the
code of the smaller of the full well and the pre-ADC saturation, capped by the ADC's and the digital top codes
(`calculateSiteEffectiveSaturationCode`). A site at its full well is therefore at the white level or above.

**Cost.** Each sample now forms one product over its read sites, and the clip's slope that it uses is already computed.
On the app request ([the 2.15.0 table](#a-device-pixel-view-rendered-in-parts)), this build against 2.15.0 in the same run
gave part medians of 38–41 ms against 39 ms (Speed) and 74–79 ms against 74–78 ms (Quality). The extrapolated whole view
was 0–4 % slower; the two repeats of one build differed by up to 3 %.

**On the GPU** ([Rendering on the GPU](#rendering-on-the-gpu)) the count is the CPU reference's, bit for bit:

1. The kernels mark each site as certainly below white, certainly at or above it, or undecided. A site is certain
   only beyond twice the reference's 8.5 σ, after moving its mean by twice its error bound and raising its variance
   by twice its bound. There the reference's p_k is exactly 0 or 1.
2. A real pixel is certainly saturated (P_j = 1) when it reads a certainly clipped site. It is certainly not saturated
   when every site it reads is certainly below white.
3. The host forms the share of a display pixel whose real pixels are all certain from the kernel's mask, with the
   reference's own arithmetic.
4. For a display pixel with an undecided real pixel, the host takes only the count from the reference's render of that
   pixel. Its samples stay the kernel's.

`diagnosticsExact` therefore stays true. The run-time self-checks compare the count, and so do the float32 emulation
tests: the checkerboard's light squares are decided by the mask, and the near-white grey is undecided and recomputed.

## Validation

See [Validation results](#validation-results) below for the tables; this section defines what was
measured.

**Reference.** For each case the real capture of the request is rendered at full resolution over a
block of display pixels (`output.region`, byte-identical to the whole render), as 16-bit sRGB, decoded,
and area-averaged in linear light with the exact fractional weights: approach (a) on the block. The
display view renders the same block with `view.region` (16-bit). One process per case, built `dist`.

**Seven reference seeds.** The reference block is rendered at seven noise seeds (`sensor.noiseSeed` 1 to 7) and every
reference-side metric below is the mean of its seven values (standard deviations: the root of the mean variance); the
view is rendered once, at the request's default seed (1). One realization of the reference varies too much for the
limits: on the 100 MP sensor at 800 pixels wide its slanted-edge MTF50 ranged 0.521–0.554 cycles per display pixel over
the seven seeds (standard deviation 2.1 % of the mean), so the difference between two single realizations varies by
about 3 %, the size of the MTF50 limit. A single seed decided case 102 of the October 19 record (−4.4 %), whose seed-1
reference was the sharpest of the seven; against the seven-seed mean it is −0.9 %. The limits did not change. The
standard error of a mean difference is then that of the view plus that of the seven-seed mean, √((1 + 1/7)·σ²/n).

**Matrix.** Five charts (slanted edge, 36-cycle Siemens star, bar groups at 100–800 LW/PH, dead leaves,
an 11-step grey wedge) and uniform grey patches; three sensors (full frame 6000 × 4000 at 6 µm,
24 MP; phone 4000 × 3000 at 1.4 µm, 12 MP; medium format 11 648 × 8 736 at 3.76 µm, 100 MP); the
50 mm-equivalent generic prime at f/2.8, f/8 and f/16; ISO 100, 1600 and 6400 (the shutter scaled to the
same exposure); display widths 96, 192, 384 and 800; Speed (the engine defaults) and Quality
(diffraction, four-spot anti-aliasing filter, AHD). Blocks are 16 × 16 or 32 × 32 display pixels
(8 × 8 at width 96) at the chart's busiest place.

**Metrics.**

- *Mean error per channel* (8-bit codes): code(mean of the view's linear values) − code(mean of the
  reference's), with its standard error from both blocks' spreads. In the encoded domain a mean of
  noisy values also depends on the noise's shape through the concave sRGB curve, so the mean is taken
  in linear light and only then expressed in codes.
- *Expected-value RMS and maximum* (8-bit): the view's noise-free estimate against the reference, per
  display pixel; at ISO 100 the reference's own noise is a fraction of a code, so this is the estimator
  error (Monte Carlo plus model), at high ISO it is dominated by the reference's noise.
- *Noise ratio*: the standard deviation of the view's display pixels over a uniform patch divided by
  the reference's (and the view's predicted standard deviation divided by the reference's, which has no
  sampling error on the view side).
- *MTF50* of the slanted edge in cycles per display pixel (Burns 2000; ISO 12233 method: edge
  centroids, a fitted line, 4× oversampled ESF, Hamming window).
- *SSIM* of the two blocks' encoded luma (Wang et al. 2004; 7 × 7 uniform window).
- *False colour*: mean |R − G| + |B − G| in 8-bit codes for the neutral charts.

**Acceptance limits.**

| Metric | Limit | Why |
| --- | --- | --- |
| Mean error per channel | ≤ 0.5 code, or ≤ 3 standard errors when noise dominates | Half a code is below the 8-bit rounding of the output itself; a block of n display pixels cannot resolve a difference below a few σ/√n. The matrix makes 465 channel tests: at 2 standard errors about 4.6 % of unbiased tests (up to 21) would fail by chance, at 3 about 0.27 % (about 1). Both counts are reported. |
| Noise ratio (predicted ÷ reference) | 0.85–1.15 on 16 × 16 blocks, 0.75–1.25 on 8 × 8 | The reference's standard deviation from n pixels has a relative sampling error of 1/√(2(n − 1)): 4.4 % at n = 256, 8.9 % at n = 64; the limits are about 3 such errors. |
| Expected-value RMS at ISO 100 | ≤ 1 code on edges, ≤ 2 codes in the busiest pixels (star centre) | The Monte Carlo error at K = 16 (σ ≈ 0.006·C per edge); it averages out over any feature larger than a display pixel. |
| MTF50 difference at ISO 100 | ≤ 3 % | Slanted-edge MTF50 repeatability between noise realizations is about 1–2 %. |
| SSIM at ISO 100 | ≥ 0.99 | At high ISO SSIM measures two independent noise realizations, so it is reported, not limited. |
| False-colour difference | ≤ 0.5 code, except where the Monte Carlo error itself adds colour (star centre) | The metric is biased upward by any per-channel error. |

## Validation results

**Set F, device-pixel views (October 26, 2026, `65decd1`; [record](validation/display-view-2026-10-26/README.md)).**
`node scripts/validate-display-view.mjs --set F` validates the view where an interactive viewer renders it: 2028 pixels
wide on the 24 MP full frame and 4000 on the 100 MP medium format, about 3 × 3 real pixels per display pixel, on the
[exact area mean](#exact-area-mean) (12 cases, 32 × 32 blocks at the star's centre and on uniform grey at ISO 100 and
6400). Speed passes every limit. Quality misses two: the predicted noise is 1.13–1.20 of the reference's on the uniform
patches (the [known limit](#known-limit-quality-noise-at-small-footprints), #379), and at the star's centre the expected
value is 5.1 codes RMS, at most 34 codes, from the capture (full frame; 3.6 / 22 on the medium format) against the 2-code
limit, because the view's AHD result differs from the capture's where the pattern is finer than the sensor resolves.
Diffraction and the four-spot filter match the capture there within 0.2 code; the AHD miss shrinks with the footprint
(19.3 codes RMS with AHD alone at 2028 wide, 7.7 at 800). Set F is outside the default run. **Since #457** the view takes
[AHD's choice on the noise-free mosaic](#ahds-choice-where-the-scene-decides-it-457) and the star centre is within the
limit: 0.78 codes RMS, at most 9.5 (full frame), and 1.02 / 7.5 (medium format), with seven reference seeds (October 31,
2026); the uniform patches are unchanged, so the noise miss (#379) remains.

**2.8.0 re-run (October 25, 2026, `de77074`; [record](validation/display-view-2026-10-25/README.md)).** 145 cases are
identical to the October 19 results below. The 10 cases on the [exact area mean](#exact-area-mean), the phone at 800
pixels wide, are the same or better against every limit (Siemens star: expected-value RMS 1.78 → 1.35 codes, SSIM
0.9931 → 0.9966). The known noise miss of case 138 (#379) remains at 1.165. The run took about 9 minutes instead of
3 h 27 min, because the reference captures take the tabulated RAW path.

155 cases on `main` at `ea6dbe7` (`node scripts/validate-display-view.mjs`, seven reference seeds; the display views of
`05d24cb` are byte-identical; every row, and the raw lines, in
[the validation record](validation/display-view-2026-10-19/README.md)). Summary by options, ISO and block type:

| Options | ISO | Blocks | Cases | Largest mean error (codes) | Noise, predicted ÷ reference | MTF50 change | Lowest SSIM (blocks ≥ 16) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Speed | ISO 100 | charts | 41 | 0.24 | — | −2.7 to +2.2 % | 0.9873 |
| Speed | ISO 100 | uniform patches | 9 | 0.10 | 0.94–1.03 | — | — |
| Speed | ISO 1600 | charts | 2 | 0.16 | — | −1.4 to −1.4 % | 0.9668 |
| Speed | ISO 1600 | uniform patches | 1 | 0.51 | 0.99–1.01 | — | — |
| Speed | ISO 6400 | charts | 9 | 0.75 | — | −2.9 to +3.4 % | 0.8703 |
| Speed | ISO 6400 | uniform patches | 18 | 1.03 | 0.93–1.06 | — | — |
| Quality | ISO 100 | charts | 39 | 0.30 | — | −1.0 to +1.2 % | 0.9904 |
| Quality | ISO 100 | uniform patches | 8 | 0.22 | 0.89–1.08 | — | — |
| Quality | ISO 1600 | charts | 2 | 0.27 | — | −0.2 to −0.2 % | 0.9631 |
| Quality | ISO 1600 | uniform patches | 1 | 0.37 | 0.97–1.05 | — | — |
| Quality | ISO 6400 | charts | 9 | 0.65 | — | −1.7 to +10.6 % | 0.8598 |
| Quality | ISO 6400 | uniform patches | 16 | 1.30 | 0.90–1.16 | — | — |

Against the limits:

- **Mean error per channel: every channel of every case passes** (|error| ≤ max(0.5 code, 3 standard errors of the
  noise)). At ISO 100 the largest is 0.30 code (Monte Carlo error at a Siemens star's centre). One of the 465 channel
  tests is above 0.5 code and 2 standard errors, fewer than chance alone would give.
- **Expected value at ISO 100:** with the reference's own noise taken out (estimated from each block's standard error,
  √(RMS² − n·SE²/(1 + 1/7)) averaged over the channels, which is crude on high-contrast blocks), the estimator's RMS
  error is at most 0.81 code on edges, bars, dead leaves and grey steps and 1.9 codes in the busiest pixels (star
  centres, many edges per pixel).
- **Noise: one Quality case misses the limit, a documented miss of the known limit below.** The predicted standard
  deviation is 0.93–1.06 of the reference's for Speed and 0.89–1.16 for Quality (8 × 8 blocks at 96 pixels wide have a
  ±25 % limit). The miss is case 138: the 1.4 µm sensor with the Quality options at 800 pixels wide on an 18 % grey
  patch at ISO 6400, predicted ÷ reference R 1.164, G 1.133, B 1.030 against the 0.85–1.15 limit. The limit is
  unchanged; the miss is recorded under #379 with case 92 and is accepted for 2.6.0
  (October 20, 2026).
- **Sharpness:** MTF50 of the slanted edge at ISO 100 changes by −2.7 % to +2.2 % for Speed and −1.0 % to +1.2 % for
  Quality (limit 3 %), over three sensors, f/2.8–f/16 and 192–800 pixels wide. The reference's own MTF50 varies by up to
  2.2 % (one standard deviation) between noise seeds. At ISO 6400 MTF50 measured on a noisy block is dominated by the
  noise and is not a fidelity measure.
- **SSIM** of structured blocks at ISO 100 is 0.9873 or higher. It misses the 0.99 limit only at star centres
  (0.987–0.998), where the Monte Carlo error is largest; a larger `view.samplesPerAxis` reduces it (with stratified
  samples the variance falls at least as 1/K²) at a detail-pixel cost proportional to K² (not measured in this matrix).
  At high ISO SSIM compares independent noise realizations.
- **False colour** of neutral charts at ISO 100 agrees within 0.15 code except on the 1.4 µm sensor with the Quality
  options, within the 0.5-code limit: the slanted edge at 800 pixels wide, +0.48 (case 92, 4.20 → 4.68; the known limit
  below), and bar groups at 384 wide, +0.41 (case 17, 2.90 → 3.31); and star centres, where per-channel Monte Carlo
  error adds up to 1.4 codes of apparent false colour.
- **Aperture:** with the engine defaults (no diffraction) the f-number changes only the exposure, which the matrix
  compensates with the shutter, so Speed results are the same at f/2.8, f/8 and f/16; with diffraction (Quality) the
  slanted-edge MTF50 falls from 0.528 to 0.518 cycles per display pixel between f/2.8 and f/16 on the 24 MP sensor,
  and the view follows within 0.2 %.

### Known limit: Quality noise at small footprints

With the Quality options (AHD) the view's noise has too much colour where a display pixel covers few sensor pixels.
The noise term Σ_c B_c·σ_c²·a_c·a_cᵀ treats output camera channel c as driven only by CFA sites of channel c, with
B_c from the bilinear kernels. AHD forms red and blue from directional green plus interpolated colour differences, so
they read green sites as well, and the output channels share noise. Over a large footprint those green weights sum to
zero and the error vanishes; over a small one they do not. AHD's noise-driven choice between its candidates, which is
correlated over 3 × 3 pixels, changes the covariance as well, so no closed form over the two linear candidates matches
the capture (with one candidate everywhere, 0.89 / 0.89 / 1.07 of the reference's standard deviation; with an
independent choice per pixel, 0.45 / 0.83 / 0.89).

Measured on the 1.4 µm sensor at 800 pixels wide (5 × 5 real pixels per display pixel): on a uniform 18 % grey patch
at ISO 100 the predicted noise is 1.08 / 1.08 / 0.95 of the reference's (pooled over 12 noise seeds: R − G +9 %,
B − G +15 %, and a green–blue correlation of −0.06 where the capture has +0.16), and at ISO 6400 (case 138) R 1.164,
G 1.133, B 1.030, outside the 0.85–1.15 noise limit. On the slanted edge (case 92) R − G is +9 % and B − G +18 %, and the false colour
exceeds the reference's by +0.48 code (+0.49 ± 0.05 over seven view and reference seeds; with the reference's own noise
added to the view's expected image instead of the view's draw, +0.04): the expected value is right and the drawn
noise is not. Since AHD's choice on the noise-free mosaic (#457) case 92's false-colour difference is +0.41 code. Speed (bilinear) is exact. On the 6 µm and 3.76 µm sensors at 800 pixels wide or less, and on the 1.4 µm sensor at
384 pixels wide or less, the predicted noise is within 0.89–1.08. At device-pixel widths, about 3 × 3 real pixels per
display pixel, the 6 µm and 3.76 µm sensors reach 1.13–1.20 as well (set F, October 26, 2026). A redesign of the Quality noise model, from the autocovariance of
the real AHD output, was planned for 2.7.0 and moved to 2.8.0 and then 2.9.0; it is not built, and no release is
scheduled for it. #379 was closed on October 31, 2026 when #527 merged, although #527 fixed
#457 and states that it does not fix #379: the uniform-patch ratios above are unchanged. #379 holds the measured diagnosis
(October 31, 2026): a Monte Carlo through the engine's own AHD on flat mosaics reproduces the capture's noise within
0.97–1.02 in every failing uniform-patch case; the in-engine estimator and its cost are open.

Known-limit misses in the validation, recorded under #379 and accepted for 2.6.0 (October 20, 2026), with
the limits unchanged: case 138 (noise ratio, above) and case 92 (false colour +0.48 code, within its 0.5-code limit with
seven reference seeds but at the limit across seeds).

What changed during validation (each found by this matrix and checked again on it):

1. Lattice points that fall exactly on a chart boundary resolved to different materials than in the capture, giving
   errors up to 15 codes along a star's diagonals; the view now uses the capture's own query arithmetic.
2. AHD at low signal shifted the colour by up to 6.6 codes; the control-variate correction removed it, first with
   per-pixel draws (whose own noise exceeded the display noise at large scales) and then with the shared grid.
3. The normal approximation over-stated the clipped noise floor at a few electrons per site; the skewness term fixed it.
4. Thin edge slivers in a footprint's corner were missed by the pilot (one pixel 10.8 codes off); neighbouring pilots
   now count.
5. The clipped noise draw biased very noisy display pixels upward (+3.5 codes); its centre is now adjusted.
6. At structure finer than a few sites the candidates' average missed the capture's colour by up to 34 codes at device-pixel
   widths (set F); the expected value now follows AHD's choice on the noise-free mosaic (#457).

## Preview acceptance

`scripts/accept-display-view-gpu.mjs` (#480) is the release gate of the GPU display view: it renders the app's request with
the CPU display view (the reference) and a candidate, compares the two noise-free expected images per pixel in ΔE2000 (Sharma,
Wu and Dalal 2005) and in units of the reference's noise σ, writes a difference image per case, and prints pass or fail against
the thresholds of #473 (99 % within ΔE2000 1, none above 2.3, no pixel beyond 1 σ; parameters). With `--gpu` the candidate is
the GPU: the request rendered in headless Chromium through `prepareDisplayView(request, { gpu: "require", gpuDevice })` on the
built engine, so it covers both kernels (Speed, #478, and Quality, #479). Without it the candidate is this CPU display view
again, a self-check that must show exact equality ([record](validation/display-view-acceptance-self-check-2026-10-27/README.md)).
Options, metrics, the GPU producer and the record format: [WebGPU, Preview acceptance](WEBGPU.md#preview-acceptance).

**The maintainer's run on a Mac** (Chrome installed; Node 22.18 or later), from the repository:

```sh
npm ci && npm run build && npm run accept:gpu:hardware -- --record display-view-acceptance-m5-pro-$(date +%Y-%m-%d)
```

- **What it runs:** 26 cases, one after the other, each in its own Node process with its own browser: the app's composite
  chart, the same chart out of focus (`app-defocus`, Speed only) and the five fixture charts, at 2028 × 1352 and 2800 × 1867
  from the 24 MP 6 µm frame, Speed and Quality. Each case renders the whole view on the GPU, then with the CPU reference in the same browser page (the
  reference it is judged against) and in Node (17–46 s per CPU render on the 4-vCPU development host, #486). `--sizes 2028x1352`, `--charts app` or `--options speed` run a subset.
- **What it prints:** the case list and the adapter mode first; per case a `done` line with the largest ΔE2000 and |Δ|/σ and
  where the candidate ran (`webgpu-f32` on the adapter `GPUAdapter.info` reports, conformance self-check passed); then the
  table of every case (fraction within ΔE2000 1, largest and mean ΔE2000, largest |Δ|/σ, largest difference in 8-bit codes,
  identical pixels and samples, the two render times), one `pass` or `FAIL` line per threshold and case, the execution label
  of every case, and the verdict line `PASS: …` or `FAIL: …`; the exit code is non-zero on a failure.
- **Where the files go:** the difference PNGs (|Δ| in 8-bit codes × 16, black is no difference; "Difference image, not a
  capture" in their text metadata) and `results.jsonl` in `./display-view-acceptance/` (`--out` changes it); with `--record`,
  `docs/validation/<name>/README.md` and `results.jsonl` (`--record-images` copies the PNGs there too).
- **How to read it:** the run passes when the verdict line says `PASS` and every case ran on the GPU. A case the GPU could
  not render (no adapter, a software adapter when the hardware is required, a failed self-check, `unsupported-on-backend`, a
  lost device) is an error and fails the run, with the engine's reason: the harness never compares the CPU with itself by
  accident. The one exception is `app-defocus`: until the GPU renders `lens.defocus` (#492, step 2c) it is reported as an
  **expected fallback** with the engine's reason and is not compared; once the GPU covers it, it is compared like the rest.
  The script does not test the difference images for structured difference at 1:1; it lists each with its largest
  difference and its share of identical pixels.
- **If the adapter is wrong:** `--hardware` sets `PHOTIVRA_WEBGPU_ADAPTER=hardware` and `PHOTIVRA_WEBGPU_REQUIRE_HARDWARE=1`, as
  `npm run test:webgpu:hardware` does; a software adapter (SwiftShader) then fails every case. The suite's switches apply:
  `PHOTIVRA_WEBGPU_HEADLESS=0` (a visible window), `PHOTIVRA_WEBGPU_BROWSER=/path/to/chrome`, `PHOTIVRA_WEBGPU_FLAGS="…"`
  ([WebGPU, Running on hardware](WEBGPU.md#running-on-hardware)).

## Cost

Two regimes. Where a display pixel covers more than 25 real pixels (narrower than about a fifth of the frame's width), the
stratified estimator applies and the cost follows the detailed display pixels × K². At or below 25, the
[exact area mean](#exact-area-mean) applies and the cost follows the real pixels the region touches.

### Estimating a render (2.28.0)

`estimateDisplayViewRender(prepared, view)` (#660) counts the work a CPU render of `view` by a view from `prepareDisplayView`
would do, without rendering it, so a caller can choose a view size, a region or `fast` before paying for it, or balance the
regions of a batch across workers. It is synchronous and returns counts, not seconds (except `cpuSeconds` for layered scenes,
below):

- `passes`: the renderer's passes at the view's size (one per distinct channel map of `output.lensCorrections`, one with
  `output.sharpening`) and at 1:1 (with `output.sharpening`).
- `sampleCount` and `siteEvaluations`: the real pixels the passes evaluate and their demosaic site reads, the render's
  `diagnostics.sampleCount` and `siteEvaluations`. Each is a `{ minimum, maximum }` range: exact on the exact area mean, and for the
  sample count of stratified views too (the pilot that chooses each display pixel's samples is run: the scene at its fixed grid,
  no site integration); the site reads of jittered samples, and the samples through the exact lens correction, are bounded.
- `detailPixelCount` and `uniformPixelCount`: the pilot's choice (the render's diagnostics of the same names).
- `nativeSites`: the region's native footprint and its reach, the most sites the expected signal computes per pass.
- `signal`: the method the cost choices take for this render (`"taps"`, `"regrouped"`, `"runs"` or `"point"`), the kernel radius
  and taps per site, the defocus disc's radius when it is applied by runs, the query offsets, spectral nodes and temporal midpoints,
  the rolling-shutter band rows (#651), and the catalogue PSF's zone size and uniform windows (#655).
- `chainPointsPerAxis`: the development chain's rule (`"3-or-6"` fast, 16 full; #656), or null.
- `cpuSeconds` (2.30.0, [#807](https://github.com/Photivra/engine/issues/807)): for a layered chart scene, the estimated CPU
  seconds of a render of the view; null for other scenes. A CPU render estimated above 600 s (`LAYERED_VIEW_CPU_SECONDS_BOUND`)
  is refused when it opens its first window, before any site is computed, with a message naming the estimate, the f-number and
  the largest defocus kernel; a render on the GPU is not bounded. Since 2.31.0 ([#843](https://github.com/Photivra/engine/issues/843))
  a region is estimated by the card edges inside it, each widened by its card's blur band, plus a term per site of the region, so a
  region away from the blurred edges renders where the whole view is refused: a 6 × 256 column through only the in-focus card
  (x = 180) at f/2 is estimated at 14 s and took 9.7 CPU s on a machine about 2.55 times slower than the fitted one. The 6 × 256
  column at x = 0 is estimated at 1,175 s at f/2 and is still refused (2.30.0: 613 s); at f/2.8 it is estimated at 413 s and took
  224 CPU s on that machine, 0.21 of its estimate. Measured on #807's frame, a region's render took 0.20 to 1.64 times its estimate
  (25 regions at f/8, the whole view among them, three at f/2 and two at f/2.8; times divided by 2.55, the measuring machine's whole
  f/8 view, 556.5 CPU s, over the fitted machine's 218 s). The estimate is high on regions with no blurred edge and on narrow
  regions inside a blur band, and low on regions dense with the far cards' edges; the first render of a prepared view also carries
  the view's one-time work and reads high (docs/benchmarks/2026-12-12-layered-region-estimate.json). The
  estimate is fitted on one machine (seven whole-frame fast views of the layered preset, Apple M5 Pro) and is within about 21 %
  on those frames; it scales with the machine's speed, and a render can cost more with `fast: false`, a lens map, a catalogue
  lens or a moving camera. See [Layered scenes, render cost](LAYERED_SCENES.md#render-cost-of-whole-views-2300).

It checks `view` as `render` does and refuses a handle that `prepareDisplayView` did not return. Each call builds the view's setup
(allocation, and on stratified views the pilot's scene reads), as a render does before its first site. A GPU render reports its
own counts. `test/display-view-estimate-render.test.ts` checks the counts against a render's diagnostics on five requests (the
exact area mean, a stratified region, sharpening, lens corrections with lateral color, and AHD with the regrouped defocus and
Recover) and the methods against the render's assumptions.

It is a root function, not a method of the prepared view, so a bundle that does not import it carries none of its code (the
capture-worker shape of `test/capture-bundle.test.ts` does not); a bundle that imports it adds about 1.7 kB gzip to its first load
(1,655 B measured on the worker shape, November 21, 2026).

**As a guide** (the [2.27.0 cost cases](#2270-cost-cases) on 2.27.0, their CPU time divided by the estimate's
`sampleCount.maximum`; one thread): about 1.2–1.6 µs per real pixel for a point signal (a 96 × 64 whole view of the prime, 1.38 M
samples, 1.67 s; a 96 × 96 part at 16 real pixels per display pixel, 147 k, 0.24 s), 1.7 µs for Quality with the regrouped disc
(a 768 × 43 band, 5.05 M, 8.70 s), 2.2 µs for the rolling-shutter row bands at 8 midpoints (48 × 32, 393 k, 0.88 s) and 8.5 µs
for a catalogue lens's 81 taps at 20 nodes (96 × 64, 1.38 M, 11.74 s). Work outside the samples (the in-focus tiles of a
regrouped disc, the zone kernels, a 1:1 sharpening pass) is in these figures, so they hold for requests like these, not as a model.

### 2.27.0 cost cases

The cases of the 2.27.0 plan (`scripts/benchmark-display-view-cases.mjs`: a 6000 × 4000 sensor of 6 µm sites, the app's composite
chart, the fast defaults unless a case says otherwise), measured on the integration branch and on a 2.26.0 build (`94f56f3`) made in
the same session: `JOBS=1 REPEATS=3 node scripts/benchmark-display-view-cases.mjs 649 651 653 655 656`, then the same with
`DIST=<2.26.0 build>/dist/index.js`. November 18, 2026, Apple M5 Pro (18 cores), macOS, Node 26.13.1, one process at a time, load
average 6–33 from other work. The figure is the CPU time of the process for the one render (user + system), the fastest of three;
the ratios are each group's reference (the plain part, the rolling in-focus region, the 200 mm band, the prime, the part without
develop options).

| Case | Request | 2.26.0, s | 2.27.0, s | Speed-up | 2.26.0 ratio | 2.27.0 ratio |
| --- | --- | --- | --- | --- | --- | --- |
| 649-plain | No corrections | 0.93 | 0.52 | 1.8× |  |  |
| 649-corrections | `output.lensCorrections` (distortion, lateral color, vignetting) | 2.22 | 0.73 | 3.0× | 2.38× | 1.42×¹ |
| 649-sharpening | `output.sharpening: { radiusPixels: 1, amount: 1 }` | 1.80 | 0.98 | 1.8× | 1.93× | 1.90×¹ |
| 649-both | Corrections and sharpening | 4.74 | 1.24 | 3.8× | 5.09× | 2.40×¹ |
| 651-still | No motion, in focus, 48 × 32 | 0.30 | 0.29 | 1.0× | 1.25× | 0.69× |
| 651-rolling | Rotation, rolling, in focus, 48 × 32 | 0.24 | 0.42 | 0.6× |  |  |
| 651-rolling-defocus | Rotation, rolling, out of focus, 48 × 32 | 14.45 | 0.88 | 16.5× | 60.59× | 2.09× |
| 651-rolling-defocus-small | Rotation, rolling, out of focus, 24 × 16 | 3.96 | 0.40 | 10.0× | 16.61× | 0.95× |
| 651-global-defocus-small | Rotation, global, out of focus, 24 × 16 | 1.56 | 0.48 | 3.2× | 6.54× | 1.15× |
| 651-still-defocus-small | No motion, out of focus, 24 × 16 | 0.26 | 0.22 | 1.2× | 1.11× | 0.52× |
| 653-near | 50 mm f/2, focus 0.8 × the subject distance, 768 × 43 band | 32.12 | 8.70 | 3.7× | 4.98× | 1.95× |
| 653-far | 50 mm f/2, focus 1.25 × the subject distance, 768 × 43 band | 31.91 | 8.42 | 3.8× | 4.95× | 1.89× |
| 653-200mm | 200 mm f/8, in focus, 768 × 43 band | 6.45 | 4.46 | 1.4× |  |  |
| 653-near-4 | 50 mm f/2, focus 0.8 ×, 768 × 4 band | 4.78 | 1.03 | 4.6× | 0.74× | 0.23× |
| 655-prime-192 | Prime, 192 × 128, point | 2.95 | 2.88 | 1.0× |  |  |
| 655-catalogue-192 | Catalogue, 192 × 128, point | 43.77 | 17.47 | 2.5× | 14.86× | 6.07× |
| 655-prime-96 | Prime, 96 × 64, point | 1.52 | 1.67 | 0.9× |  |  |
| 655-catalogue-96 | Catalogue, 96 × 64, point | 31.91 | 11.74 | 2.7× | 20.99× | 7.02× |
| 655-prime-96-box | Prime, 96 × 64, 2 × 2 box | 2.52 | 2.53 | 1.0× |  |  |
| 655-catalogue-96-box | Catalogue, 96 × 64, 2 × 2 box | 95.71 | 23.05 | 4.2× | 37.96× | 9.12× |
| 656-none | None | 0.24 | 0.24 | 1.0× |  |  |
| 656-recover | Recover | 0.25 | 0.28 | 0.9× | 1.03× | 1.18× |
| 656-push | +1 stop | 0.21 | 0.23 | 0.9× | 0.88× | 0.98× |
| 656-standard | Standard | 0.40 | 0.42 | 0.9× | 1.64× | 1.75× |
| 656-standard-recover | Standard, Recover | 0.39 | 0.43 | 0.9× | 1.61× | 1.81× |
| 656-standard-push | Standard, +1 stop | 0.42 | 0.40 | 1.0× | 1.72× | 1.66× |
| 656-recover-push | Recover, +1 stop | 1.28 | 1.22 | 1.0× | 5.28× | 5.09× |
| 656-standard-recover-push | Standard, Recover, +1 stop | 2.15 | 0.69 | 3.1× | 8.92× | 2.89× |

- The 651 reference (rotation, rolling, in focus, 48 × 32) measured 0.24–0.39 s on 2.26.0 and 0.42–0.48 s here with the same
  work (identical `sampleCount`, `siteEvaluations` and `sceneLookups`); at 0.2–0.5 s a render is within the machine's noise, so
  its ratios read high.
- `fast: false` and the issue's 192 × 128 region (`651` cases with `fast: false` or a 192 × 128 region, three runs each, the same
  conditions): rolling out of focus 48 × 32 with `fast: false` 28.86 → 5.17 s (the full method: each row at its own instants);
  rolling in focus 192 × 128 1.67 → 1.56 s; rolling out of focus 192 × 128 218 → 7.27 s, 4.7× the
  in-focus region.
- Targets not met in 2.27.0: #656 Recover and +1 stop without Standard (1.22 s against 0.8 s; the accuracy is kept), #651's
  192 × 128 region (4.7× its in-focus time against 3×; the 1/128 site band shift is kept), and #655's 2 × 2 box (2.0× the point
  aperture against 1.3×). Where they stand in 2.28.0:
  - #656: met by #662 (next item).
  - #651's 192 × 128 region: not met. #711 shares the in-focus columns of neighbouring row blocks and makes the block lookup
    cheaper, with the same bits; the out-of-focus region is faster but stays above 3× its in-focus time. What is left is the
    in-focus work of the rows above and below each band, which are read at the next band's instants and cannot be shared
    without changing the fast method's output.
  - #655's 2 × 2 box: the lens mapping of a still camera (below) and the offset expansion (`lens.catalogue/view-offset-expansion`,
    #685, a fast method; [Catalogue lenses](#catalogue-lenses-569)) lower the box's extra cost: box over point 1.19–1.32× in
    three paired runs with both (median 1.25×, under the 1.3× target; CHANGELOG.md, 2.28.0).
- 2.28.0 (#662): `656-recover-push` 1.35 → 0.79 s (fastest of five paired runs against 2.27.0's code; median ratio 0.61×,
  load average 16–26), under the 0.8 s target; with `fast: false` 18.8 → 8.1 s. Samples, expected values and noise standard
  deviations are the same bits (SHA-256), fast and full; `656-standard-recover-push` 0.93× and `656-none` 1.00× of 2.27.0.
- 2.28.0 (#685, the lens mapping of a still camera): the mapping skips the rotation and its allocations, the same bits;
  `655-catalogue-96-box` 0.91× and `655-catalogue-96` 0.95× of 2.27.0's code (median of four paired runs, load average
  200–700), box over point 2.13× → 2.03× in those runs.
- ¹ #649's ratios to the plain part move by about 20 % with the machine's load at 0.5–1.9 s per render. Over three runs (this
  table's and two later ones, `REPEATS=2` and `REPEATS=4`, load average 18–100): corrections 1.42–1.79× (target 1.5×, met in this
  table's run only), sharpening 1.78–2.03× (target 1.7×, not met), both 2.40–2.91× (target 2.6×, met in this table's run only).
  The absolute targets (corrections 1.9 s, sharpening 2.1 s, both 3.3 s) are met in every run.
- #649's sharpening alone is 1.78–2.03× the plain part against a target of 1.7×; the plain part itself got 1.8× faster (#653's
  pre-integrated radiance), and the sharpened part's 0.98 s is under the target's 2.1 s.

### A device-pixel view rendered in parts

The request shape of an interactive viewer (#454): a 24 MP, 6 µm, 6000 × 4000 sensor with the 2 × 2 box pixel aperture, a
caller material scene (an engine-authored composite chart plus a stand-in printed label), and a 2028 × 1352 view (a
1440 × 900 window at twice the CSS pixel size), prepared once with `prepareDisplayView` and rendered in 96 × 96 parts,
centre first. Every display pixel covers about 2.96 × 2.96 real pixels, so every part takes the exact area mean. Speed is
the engine defaults plus the box; Quality adds `lens.diffraction: "circular-aperture"`, the four-spot filter and AHD. ISO
100, so no part needs the AHD low-signal correction.

`node scripts/benchmark-display-view.mjs --app`, on `main` at `65decd1` (2.9.0 plus #434): one fresh Node process per row
and repeat, 30 of the 294 parts timed (every ninth in the centre-first order), two repeats; built `dist`, Node 24.21.0,
4-vCPU Intel Xeon 2.80 GHz, Linux, load average 0.3–1.1. To show the noise floor the same build ran a second time as
build B, interleaved with A: the per-part medians of the two builds and two repeats agree within 10 %, the prepare
times within 20 %. Ranges are over both builds and both repeats.

| Options | f | Prepare | Part median | Slowest part | µs per display pixel, median (min–max) | Whole view, one thread |
| --- | --- | --- | --- | --- | --- | --- |
| Speed | f/8 | 195–226 ms | 88–89 ms | 227–291 ms | 9.4–9.5 (8.4–31.3) | 31–33 s |
| Speed | f/11 | 176–197 ms | 86–95 ms | 199–215 ms | 9.2–10.2 (8.5–23.1) | 29–33 s |
| Quality | f/8 | 452–548 ms | 169–181 ms | 510–526 ms | 18.2–19.3 (16.5–57.1) | 63–65 s |
| Quality | f/11 | 461–559 ms | 175–186 ms | 496–535 ms | 18.7–19.9 (16.9–57.5) | 65–67 s |

The whole-view column is an extrapolation from the timed parts (their mean × 294), not a measurement. Quality costs about
twice Speed per part.

**Re-measured on 2.15.0** (#400). The same command, `REPEATS=2 node scripts/benchmark-display-view.mjs --app`, was run on the
`v2.15.0` commit `0e2232f` (build B), interleaved with the #533 build (build A):

- 30 of the 294 parts timed per row, two repeats per build;
- built `dist`, Node 24.19.0, Apple M5 Pro (18 cores), macOS, one thread per process;
- load average 5.7–6.1 from other work, so the times are upper bounds.

Ranges are over the two repeats of build B.

| Options | f | Prepare | Part median | Slowest part | µs per display pixel, median (min–max) | Whole view, one thread (extrapolated) |
| --- | --- | --- | --- | --- | --- | --- |
| Speed | f/8 | 25–26 ms | 39 ms | 150–152 ms | 4.2 (3.6–16.3) | 14.3–14.4 s |
| Speed | f/11 | 26–27 ms | 39 ms | 145 ms | 4.2 (3.7–15.6) | 14.2–14.3 s |
| Quality | f/8 | 49–50 ms | 74 ms | 295–298 ms | 7.9–8.0 (6.8–32.0) | 29.1–29.2 s |
| Quality | f/11 | 50–52 ms | 77–78 ms | 289–307 ms | 8.3–8.4 (7.1–32.9) | 30.1–30.6 s |

The host differs from the 2.9.0 table's, so the two tables do not measure the speed-ups between them. The prepare column
already includes #443 and #446 (above). The slowest parts are the first one (its own warm-up) and those over the chart's busiest areas. The
stand-in label costs a few comparisons per lookup; a caller's label tested by polygon winding costs more (about 3 % of the
self time in one caller's profile). Comparing two builds: `DIST_B=<other dist/index.js> node
scripts/benchmark-display-view.mjs --app` runs them interleaved, alternating which goes first.

The prepare column above predates #443, which runs the channel response's sensor chain once per channel instead of once
per spectral node and keeps it across chart, illuminant and illuminance changes, with the same bytes. Prepares in one process after a
warm-up, the app-request shape, five rounds alternating the builds (Node 24.21.0, load average 1.3): after an aperture
change 378–430 ms → 54–67 ms (Quality) and 110–142 ms → 15–19 ms (Speed); after a chart change 379–435 ms → 34–39 ms
and 108–115 ms → 6–7 ms; after an illuminant change 370–385 ms → 35–47 ms and 108–120 ms → 6–7 ms.

With diffraction on, a prepare also needs one site diffraction kernel per spectral node, which depends only on the
optics (f-number, focal length, focus), the pitch, the kernel radius, the spectral nodes and the field extent. Since #446
the kernels are kept by value for the last four such optics settings, so a prepare after an ISO, white-balance or shutter
change, or a repeat of the same request, reuses them with the same bytes; an aperture, focal-length, focus or pitch change
resolves them again. Prepares in one process, the app-request shape, five rounds alternating the builds: after an ISO
change 37–45 → 9–16 ms at 6 µm f/11, 76–84 → 10–12 ms at 6 µm f/22 and 241–276 → 15–19 ms at
1.4 µm f/11 (Node 24.21.0, one thread, five rounds alternating the builds).

### Defocus

The app-request shape above with `lens.defocus` at kernel radii of 4–60 sites (#492, step 2b). The focus distance is
solved for a disc of 2R + 0.6 sites, in front of the 0.63 m subject or, where the prime cannot focus that close, behind
it. Run as `DEFOCUS_RADII=0,4,8,16,28 ROWS=0,2 PARTS=12 node scripts/benchmark-display-view.mjs --app` at f/8, where the
geometry reaches at most about 30 sites, and `DEFOCUS_RADII=0,32,48,60 ROWS=4,5 PARTS=8` at f/2.8 (opt-in rows).
Conditions: two repeats with the radii interleaved and their order alternating, one fresh Node process per run, one
thread, built from this change on `ef47d7e`, Node 24.21.0, a 4-vCPU Xeon shared with other work (load average 3.9–6.7,
so absolute times run above the table above). Ranges are over the repeats; "view radius" is the combined kernel radius.

| Options | f | Defocus radius (view radius) | Part median | Slowest part | µs per display pixel, median | Whole view, one thread (extrapolated) |
| --- | --- | --- | --- | --- | --- | --- |
| Speed | f/8 | none | 109–119 ms | 292–474 ms | 11.8–12.9 | 36–44 s |
| Speed | f/8 | 4 (4) | 115–141 ms | 305–354 ms | 12.5–15.2 | 41–50 s |
| Speed | f/8 | 8 (8) | 146–198 ms | 431–503 ms | 15.5–21.2 | 52–64 s |
| Speed | f/8 | 16 (16) | 357–359 ms | 872–883 ms | 38.8–39.0 | 121 s |
| Speed | f/8 | 28 (28) | 944–977 ms | 1.82–1.93 s | 102–106 | 292–293 s |
| Speed | f/2.8 | none | 142–199 ms | 461–552 ms | 15.1–21.2 | 61–62 s |
| Speed | f/2.8 | 32 (32) | 1.56 s | 2.76–2.90 s | 165–166 | 448–468 s |
| Speed | f/2.8 | 48 (48) | 3.42–3.45 s | 5.31–5.86 s | 364–367 | 966–979 s |
| Speed | f/2.8 | 60 (60) | 6.39–6.43 s | 8.52–8.62 s | 679–683 | 1672–1679 s |
| Quality | f/8 | none | 150–171 ms | 496–888 ms | 16.0–18.3 | 62–84 s |
| Quality | f/8 | 4 (8) | 250–252 ms | 598–842 ms | 26.8–27.0 | 84–104 s |
| Quality | f/8 | 8 (12) | 355–393 ms | 884–900 ms | 38.5–42.0 | 117–118 s |
| Quality | f/8 | 16 (20) | 579–690 ms | 1.33–1.48 s | 62.2–73.3 | 202–205 s |
| Quality | f/8 | 28 (32) | 1.47–1.49 s | 2.77–2.91 s | 160–162 | 463–479 s |
| Quality | f/2.8 | none | 150–276 ms | 564–831 ms | 16.0–29.6 | 66–99 s |
| Quality | f/2.8 | 32 (34) | 1.68–1.87 s | 3.01–3.41 s | 179–199 | 516–554 s |
| Quality | f/2.8 | 48 (50) | 4.28–4.30 s | 6.32–6.83 s | 455–457 | 1168–1205 s |
| Quality | f/2.8 | 60 (62) | 7.91–8.05 s | 11.6 s | 840–856 | 2126–2129 s |

The prepare time does not grow with the radius here (76–320 ms over every row). Building the combined kernels was timed
apart, in one process, five repeats: one node's diffraction kernel of radius 32 convolved with a disc of radius 32 takes
about 31 ms, so about 0.6 s per prepare at 20 spectral nodes. Smaller combinations take 0.5–6 ms per node.

Without the disc a site reads one point per query offset. With it, a site's expected electrons sum (2R + 1)² taps per
lattice group (four groups for the 2 × 2 box). Sites whose whole window reads one material take the precomputed value,
so the cost is in the parts with edges. It grows about as R². Speed's median per-pixel cost is 1.0–1.3× that of the sharp
view at R = 4 (f/8) and 32–45× at R = 60 (f/2.8), with medians and ranges as in the table.

Up to a disc radius of 64 sites the direct gather above applies. At radii of 30 sites and above, a 96 × 96 part takes
seconds on one thread. The GPU gather of #492 (step 2c, `docs/WEBGPU.md`) is the route for interactive use; its hardware
timing is TBD-TIMING (#475; runs are recorded per device in [the hardware record](WEBGPU_DEVICES.md)).

Above 64 sites (#564) the disc is applied by runs after the in-focus signal, whose cost grows with R rather than R². On the
app's request with an 85 mm-equivalent f/1.4 prime (Speed, subject 3 m; Apple M5 Pro, Node 24.19.0, 8 parts timed, one
round, load average about 5): part medians of 274 ms at R = 64 (direct), 327 ms at R = 179 and 1.10 s at R = 512, and
extrapolated whole views of 431 s, 98 s and 296 s
([Quick start, Large defocus discs](QUICK_START.md#large-defocus-discs-564)).

### In-focus Quality (2.26.0)

#643. In-focus Quality views of charts became slower in 2.21.0, when chart signals came to be integrated from the material
spectrum per site. Measured on one band of a Guide frame (the 2 m wall chart at 200 mm, f/8, the 6 µm full-frame raster,
diffraction, four-spot filter, 2 × 2 box, AHD; a 768 × 128 band of the 768 × 512 view at 4 × 4 samples; `gpu: "off"`), CPU
time of one Node.js process on the same machine:

| Engine | CPU time | Samples |
| --- | --- | --- |
| 2.20.0 | 8.6 s | reference |
| 2.21.0, 2.22.0, 2.23.0, 2.24.0 | 91.4 s, 95.1 s, 91.9 s, 91.9 s | identical |
| 2.25.0 | 57.8 s | identical |

Profiled on 2.25.0 (a 768 × 16 band): 65 % of the time is in the per-material sums (`createMaterialSums`: the slot lookup,
the per-node additions and the final integration); every one of the band's 803,139 sites reads 4 lattice groups of 10 × 10
taps at 20 spectral nodes, about 130 distinct materials per site, and none reads only one material. So the time 2.21.0 added
is the per-node work of every tap (about 8,000 multiply-adds per site against 400 table reads before), and 2.25.0's
constant-time slot lookup (#612) removed the rest. The per-tap sum (above, "Signals are integrated…") does the same work
with one multiply-add per tap and node and no per-material bookkeeping: that band 7.8 s → 4.5–4.8 s, the same samples. The
whole frame in its twelve bands (768 × 512 and 1536 × 1024, both runs side by side on a machine under heavy load, so the
figures are indicative): 887 CPU-seconds on 2.25.0, 489 on 2.26.0, byte-identical. The f/16 frame focused behind the chart
(combined kernels, no regrouping): one band 237 s → 113 s, byte-identical. What remains over 2.20.0 is the per-site
integration itself.

### Whole views against the 2.5 whole-frame view (2.6.0)

The table below is the 2.6.0 record: whole views of 96–800 pixels wide, mostly on the stratified estimator, against the
2.5 whole-frame view, which no caller renders any more. Both columns have changed since: re-run on `main` at `65decd1`
(Node 24.21.0, same host, load average 4.4), the full-frame star at 384 wide takes 5.7–6.0 s (Speed) and 13.1–13.8 s
(Quality) as a display view, and 0.16–0.20 s and 0.54–0.56 s as a whole-frame view, now that captures take the tabulated
RAW path (2.8.0).

**Method.** `node scripts/benchmark-display-view.mjs`: one fresh Node process per row, a 16 × 16 warm-up capture,
then one timed `simulateDisplayView` of the whole view and one timed 2.5 whole-frame view (a `simulateCapture` at
pitch = sensor width ÷ view width) of the same scene, lens, exposure and options. f/8, ISO 100, default
`samplesPerAxis` (16). Speed is the engine defaults; Quality is `lens.diffraction: "circular-aperture"`, the four-spot
anti-aliasing filter and AHD. "Before" is the display view as first merged (#368), "after" the
[exact speed-ups](#exact-speed-ups). The script times one build per run (its `DIST_B` A/B option is for `--app`
only), so the two columns are two builds run by hand, interleaved row by row, on the same host (built `dist`,
Node 24.21.0, 4-vCPU Intel Xeon 2.80 GHz, Linux, nothing else running). The whole-frame column is the after build's.
One run per cell on one machine: not a performance claim. Rows within about ±10 % are within this host's run-to-run
spread (Speed did not change: six alternating runs of the phone at 384 wide took a median 12.7 s before and 12.8 s
after).

| Chart | Sensor | Options | View | Display view before | Display view after | Speed-up | Whole-frame view (2.5) | Ratio after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Siemens star | 24 MP full frame, 6 µm | Speed | 96 × 64 | 1.9 s | 2.4 s | 0.8× | 1.0 s | 2.3× |
| Siemens star | 24 MP full frame, 6 µm | Speed | 192 × 128 | 4.9 s | 5.1 s | 1.0× | 3.3 s | 1.5× |
| Siemens star | 24 MP full frame, 6 µm | Speed | 384 × 256 | 10.3 s | 10.6 s | 1.0× | 11.5 s | 0.92× |
| Siemens star | 24 MP full frame, 6 µm | Speed | 800 × 533 | 25.0 s | 26.6 s | 0.9× | 40.9 s | 0.65× |
| Siemens star | 24 MP full frame, 6 µm | Quality | 96 × 64 | 15.5 s | 5.2 s | 3.0× | 3.3 s | 1.6× |
| Siemens star | 24 MP full frame, 6 µm | Quality | 192 × 128 | 28.3 s | 10.8 s | 2.6× | 7.0 s | 1.5× |
| Siemens star | 24 MP full frame, 6 µm | Quality | 384 × 256 | 65.0 s | 30.9 s | 2.1× | 24.6 s | 1.3× |
| Siemens star | 24 MP full frame, 6 µm | Quality | 800 × 533 | 162.4 s | 84.3 s | 1.9× | 110.4 s | 0.76× |
| Siemens star | 12 MP phone, 1.4 µm | Speed | 96 × 72 | 2.0 s | 2.2 s | 0.9× | 0.9 s | 2.4× |
| Siemens star | 12 MP phone, 1.4 µm | Speed | 192 × 144 | 5.5 s | 6.3 s | 0.9× | 3.5 s | 1.8× |
| Siemens star | 12 MP phone, 1.4 µm | Speed | 384 × 288 | 12.4 s | 11.7 s | 1.1× | 12.7 s | 0.92× |
| Siemens star | 12 MP phone, 1.4 µm | Speed | 800 × 600 | 32.9 s | 32.1 s | 1.0× | 54.1 s | 0.59× |
| Siemens star | 12 MP phone, 1.4 µm | Quality | 96 × 72 | 221.8 s | 49.7 s | 4.5× | 2.5 s | 20× |
| Siemens star | 12 MP phone, 1.4 µm | Quality | 192 × 144 | 300.9 s | 63.0 s | 4.8× | 7.8 s | 8.1× |
| Siemens star | 12 MP phone, 1.4 µm | Quality | 384 × 288 | 450.3 s | 106.1 s | 4.2× | 27.7 s | 3.8× |
| Siemens star | 12 MP phone, 1.4 µm | Quality | 800 × 600 | 836.6 s | 272.4 s | 3.1× | 126.1 s | 2.2× |
| Siemens star | 100 MP medium format, 3.76 µm | Speed | 96 × 72 | 2.5 s | 2.7 s | 0.9× | 1.2 s | 2.3× |
| Siemens star | 100 MP medium format, 3.76 µm | Speed | 192 × 144 | 7.7 s | 8.0 s | 1.0× | 3.4 s | 2.4× |
| Siemens star | 100 MP medium format, 3.76 µm | Speed | 384 × 288 | 15.7 s | 15.8 s | 1.0× | 13.3 s | 1.2× |
| Siemens star | 100 MP medium format, 3.76 µm | Speed | 800 × 600 | 35.4 s | 32.6 s | 1.1× | 49.7 s | 0.66× |
| Siemens star | 100 MP medium format, 3.76 µm | Quality | 96 × 72 | 64.9 s | 18.2 s | 3.6× | 4.9 s | 3.7× |
| Siemens star | 100 MP medium format, 3.76 µm | Quality | 192 × 144 | 145.3 s | 29.3 s | 5.0× | 8.1 s | 3.6× |
| Siemens star | 100 MP medium format, 3.76 µm | Quality | 384 × 288 | 207.6 s | 49.7 s | 4.2× | 27.5 s | 1.8× |
| Siemens star | 100 MP medium format, 3.76 µm | Quality | 800 × 600 | 423.8 s | 125.8 s | 3.4× | 119.9 s | 1.0× |
| Dead leaves | 24 MP full frame | Speed | 384 × 256 | 19.2 s | 19.1 s | 1.0× | 11.3 s | 1.7× |
| Dead leaves | 24 MP full frame | Quality | 384 × 256 | 95.9 s | 54.3 s | 1.8× | 28.1 s | 1.9× |
| Dead leaves | 12 MP phone | Speed | 384 × 288 | 19.8 s | 18.7 s | 1.1× | 11.5 s | 1.6× |
| Dead leaves | 12 MP phone | Quality | 384 × 288 | 407.8 s | 124.3 s | 3.3× | 29.8 s | 4.2× |
| Dead leaves | 100 MP medium format | Speed | 384 × 288 | 27.7 s | 28.9 s | 1.0× | 12.3 s | 2.3× |
| Dead leaves | 100 MP medium format | Quality | 384 × 288 | 282.3 s | 68.2 s | 4.1× | 26.7 s | 2.6× |

**Speed** costs 0.6–2.4× the whole-frame view at every size and sensor: 0.9–1.2× for the star and 1.6–2.3× for dead
leaves at 384 pixels wide (2.6.0). In 2.6.0 every row was on the stratified estimator, whose cost follows the detailed
display pixels × K², not the 12–100 million real pixels. Since 2.8.0 a display pixel that covers 25 real pixels or
fewer takes the [exact area mean](#exact-area-mean) instead (in this table, the phone's 800-wide rows at 5 × 5 real
pixels), whose cost follows the real pixels it touches: the two regimes at the start of [Cost](#cost).

**Quality** costs more on small pixels, for two reasons that the accuracy requirements impose (12 MP phone star at
96 × 72, one option at a time, before → after: diffraction 55.6 → 8.2 s, AHD 312.5 → 100.1 s):

- *Diffraction at the real pitch.* The Airy pattern's first dark ring at f/8 and 550 nm has a radius of
  1.22·λ·N ≈ 5.4 µm: under one site at 6 µm but almost four at 1.4 µm, so a site's expectation sums 32 × 32 kernel
  taps at 1.4 µm (10 × 10 at 6 µm). At the whole-frame view's giant pitch the kernel is far below one pixel.
- *AHD at low signal.* At ISO 100 a 1.4 µm pixel already has a linear noise of 0.014–0.018, above the 0.01 threshold,
  so every sampled pixel takes the correction. Each grid state the image touches costs 2048 drawn neighbourhoods
  through the AHD steps: about 0.11 s before, about 0.035 s after. The star touches 2 779 states at 96 × 72 without
  diffraction and 1 155 with the Quality options at 384 × 288 (the eight corners around every pixel's channel means
  on the logarithmic grid). With the correction off, a uniform 18 % grey at ISO 100 on that sensor moves by
  −0.11 code in red (+0.05 in blue); at ISO 1600 by −1.07 code. Those are the biases the correction removes.

**Where the phone's 106 s at 384 × 288 went in 2.6.0** (the 2.6.0 profile: a CPU profile of the after build, 108 s under
the profiler; not re-profiled since): the AHD
correction states 40 s (1 155 states × about 35 ms: the 248 000 Poisson and normal draws of each state and its 2048 AHD
evaluations), the per-sample statistics 42 s (14.3 million samples: the site reads, the clips, the two candidates'
moments and the noise terms), the diffraction sums 13 s, the per-sample correction interpolation 2.4 s and the rest
about 10 s. The 60 s aimed for was not reached: the draws of a state, the order of each kernel sum and the
per-sample arithmetic are what the exact result is made of, and the remaining ways to go below them are approximations
(fewer draws per state, a reassociated or transformed convolution) or parallel work in workers, which were not part of
this change. A second view in the same JavaScript realm with the same sensor, exposure and development reuses the
correction states: the same 384 × 288 view again took 72.8 s instead of 102.7 s, a 192 × 144 view after it 29.6 s
instead of 63.0 s; a different scene needs mostly different states (dead leaves after the star: 123.9 s, as cold).

The whole-frame view has neither cost because its giant pixels make one tap and almost no noise per pixel.

**Cost of the portable functions** ([Same bytes in every engine](#same-bytes-in-every-engine)). They take more
operations than the engines' native `Math` (on this host about 39 ns per logarithm against 12 ns, 38 ns per cube
root against 10 ns), which matters where the display view calls them most: the AHD correction states (a normal draw,
some Poisson rejection tests and 126 CIELAB cube roots per drawn neighbourhood). Two changes made with the move recover
part of it: the states use both values of each Box–Muller pair and no longer draw for the 16 sites AHD never reads.
Same benchmark, main before the change and this build, one run each on the same host (the unchanged whole-frame view
varied by up to 26 % between the two runs of a row): Speed, Siemens star at 384 wide, 9.5 → 10.6 s (full frame) and
12.3 → 13.2 s (phone); Quality, full frame star 27.0 → 28.2 s, phone star 47.5 → 60.2 s at 96 wide and 97.2 →
114.6 s at 384 wide, phone dead leaves 117.0 → 122.0 s at 384 wide. The table above is from before the change.

### Exact speed-ups

Quality was made cheaper without changing a byte of any display view: the samples, the expected values, the noise and
every diagnostic, including `sceneLookups`, are the same as before for every request and seed. Each change computes the
same values with the same operations in the same order; none reassociates a floating-point sum.

- **AHD correction states are shared** (2.10–2.21; 2.22.0 removed the correction, see [AHD at low signal](#ahd-at-low-signal)). A grid state depends only on its indices and the inputs listed in
  [AHD at low signal](#ahd-at-low-signal), so it is computed once and kept, for the rest of the view and for later
  calls with the same inputs (another view size, region or scene of the same sensor, exposure and development): up to
  65 536 states for each of the 4 most recently used input sets, about 50 bytes per state (13 MB at most). A state is also cheaper to
  compute: ln n! for the Poisson sampler comes from a table of the same partial sums, the sampler's per-mean constants
  are computed once per state, the xorshift stream keeps its state in a `Uint32Array` (a uint32 in a closure variable
  was boxed on every step; this speeds every seeded draw in the engine), the AHD steps run on flat arrays without
  temporary objects and skip the four corner candidates their homogeneity step never reads, and the 16 patch sites the
  steps never read skip the normal transform (their uniforms were still drawn, so the stream was where it was; since the
  move to the portable functions below, those sites are not drawn at all and the normals come in Box–Muller pairs).
  The cache belongs to one JavaScript realm (a page, a Web Worker, a Node process); since 2.10 a realm can export its
  states, another can import them, and a prepared view can collect the keys a region needs and compute an assigned
  share, with the same bytes ([AHD at low signal](#ahd-at-low-signal), #447).
- **Diffraction sums are shared, not rearranged.** A site's expected electrons are a sum of kernel taps in a fixed
  order; a separable, summed-area or transform evaluation would reassociate it and change the last bits, so the sum
  itself is kept. With chart materials (every preset): each lattice point is looked up once per display row (a band
  that grows to the right with the windows) instead of once per display pixel; a site whose whole kernel support reads
  one material, found from summed-area tables of material changes, takes that material's value, precomputed once with
  the same sum; other sites run the sum from the band; and site values are kept across the windows of neighbouring
  display pixels (a ring of site rows). The scene lookup count is still the count of the per-pixel lazy cache,
  reconstructed from the sites each display pixel reads. Radiance scenes (caller functions) keep the per-pixel path.
- **One-material samples are replayed.** A sampled pixel whose demosaic sites all read one material has the statistics
  of every other such sample of that material and CFA phase, so the terms it adds to the display pixel's sums are
  recorded once and added again in the same order (with the display pixel's own footprint weights).
- **Zero terms are skipped.** The covariance and third-cumulant sums of each AHD candidate skip the sites where its
  weights are zero (adding ±0 to a sum that starts at +0 changes nothing).
- **Site values and moments are kept per render (#441).** On the exact area mean with diffraction on chart materials
  (filled windows), a real pixel's demosaic reads 27 (AHD) or 7 (bilinear) native sites, and neighbouring real pixels
  read mostly the same ones. A ring of native rows over the
  part's columns keeps each site's expected electrons, chart material and readout moments (mean, variance and third
  cumulant after the white-level clip) after its first read; later reads copy them. The expected signal's window is told
  which of its sites were read this way (`markReads`), which does for each site what a first `site` call does for the
  window's lookup count, so `sceneLookups` is unchanged. Every real pixel still receives the same values in the same
  order. Coarse (stratified) views, views without diffraction (whose sites the signal's direct ring already serves; the
  ring measured 2–4 % slower there) and radiance scenes with diffraction (lazy window caches) keep the per-read path.
  Measured on the app-request shape (Node 24.21.0, one thread, two runs of three repeats, builds alternated): Quality
  part medians 169–194 → 148–164 ms at f/8 and 177–187 → 154–164 ms at f/11; Speed, which does not use the ring, within ±3 %.
- **The lookup count is computed once per group shape (#445).** `sceneLookups` counts, for each filled window, the
  lattice points the per-pixel lazy caches would have looked up (a box dilation of the sites the window computed, per
  lattice group). The count depends only on those sites and the group's rectangle and cache sizes, so groups of one shape
  (the four lattice groups of four-spot anti-aliasing with the 2 × 2 box) share one count; the OR of a cache row's site
  rows comes from prefix and suffix ORs; and a window whose every site was computed counts its whole caches. The count
  is the same integer as before (a test compares it with the previous algorithm and with the definition on random
  windows); no image value is involved.
- **The render loop's tables have one element kind each (#442).** The readout tables (gain, dark electrons, read
  variance and its square root) and the homogeneity white are `Float64Array`s instead of plain arrays, the per-phase
  candidate tables are flat arrays of typed arrays (index phase·2 + candidate, and ·3 + channel) instead of nested
  arrays, and a site's window offset comes from two per-render integer tables instead of a modulo and a division per
  read. They hold the same numbers and the loop does the same arithmetic on them in the same order; the change only
  stops V8 from discarding the render loop's optimized code when its loads met another array shape. Measured on the
  app-request shape (Node 24.21.0, one thread, three repeats, builds alternated, against #441): Quality part medians
  148–156 → 143–151 ms, Speed 83–91 → 79–84 ms.
- **One-material samples are replayed without diffraction too (#444).** Without diffraction a site's expected
  electrons are the weighted sum of the scene at its query points (four with the 2 × 2 box); the expected signal now
  reports the chart material when every point read the same one, and its direct ring and window cache keep that material
  beside the value, so the one-material memo applies on the Speed path as it does with diffraction. A one-material site
  sums the same operands in the same order as every other such site of its channel, so it holds the same value. A sample
  whose sites read two materials is not replayed; it takes its site statistics as it reads its sites from the first site
  of a second material on, rather than in a second pass. Radiance scenes are not tracked. Measured on the app-request
  shape (Node 24.21.0, one thread, four repeats, builds alternated, against #445): Speed whole-view CPU, extrapolated
  from 30 parts, 31.0–32.1 → 28.8–32.0 s (part medians 82–89 → 73–89 ms); the Siemens-star centre part, whose samples
  read two materials, is slower, 202–342 → 234–341 ms (one part per process, six repeats). Quality is unchanged.
- **Chart tables are shared by requests of equal numbers (#449).** The expected signal's tables (materials, lattice
  groups, combined diffraction kernels, whole-kernel material sums) are a function of the spectral nodes, channel
  responses, query offsets, kernel taps and material values alone, so for chart materials they are kept by those numbers
  (compared bit for bit, the 4 most recently used) as well as per prepared view: single `simulateDisplayView` calls and
  captures of one request build them once. Each render keeps its own window state, and the lattice material rings stay
  per prepared view. Radiance scenes are not shared. Measured on the app-request shape (Node 24.21.0, one
  thread, builds alternated, against #444): a prepared view's parts are unchanged (medians 68–73 ms in Speed and
  124–135 ms in Quality with both builds); the capture of the Quality 96 × 64 detail tile, median 116 → 95 ms per call.

**Proof of byte identity.** The display views of all 155 validation cases at their seeds (the requests of
`validate-display-view.mjs`, Speed and Quality, three sensors) were hashed before and after (SHA-256 of the samples, of
the expected values and noise, and of the whole result with the timings removed): all identical, with the later cases
reusing the earlier cases' correction states in the same process. A test locks six more requests that exercise each
path (uniform and mixed diffraction sites, the AHD correction, spectral materials with mirror borders, a radiance
scene, AHD with a tone curve, Speed) to hashes recorded before the change, and another checks that shared states give
the same bytes as fresh ones (at that time the display view still used `Math.pow`, whose last bit differs between
Node 22 and Node 24, so the test held each runtime to its own recording; byte identity before and after was checked on
both). The capture hash locks and the facade fingerprints of 15 default-path results are unchanged. The display view
has since moved to the engine's portable functions (next section), which changed its last bits once; the six requests
are now locked to one set of hashes for every runtime.

### Exact area mean

From 2.8.0 (#393), a display pixel whose rectangle holds at most 25 real pixels (and at most `view.samplesPerAxis`²,
so views at least 1/5 of the frame's width) is not sampled: every real pixel it touches is evaluated once and
weighted by its exact overlap, w_j / A, so its expected value is the definition D_P = Σ_j (w_j/A)·E[L_j] with no
sampling error. The linear noise keeps the closed-form term and the independent residual becomes Σ_j (w_j/A)²·r_j. A
real pixel's terms are recorded once and shared by the display pixels that touch it (a ring of native rows), so at
device-pixel sizes the view does about one real pixel's work per real pixel. Coarser views keep the stratified estimator
and their bytes; the `view.estimation` assumption names the method used. This is a deliberate reference change, not a
byte-identical speed-up: the views that take the exact path have new hashes, and a test checks that a half-size and a
2/3-size view equal the overlap-weighted means of the frame-size view's per-pixel expected values. On the app's 8-row
strips of a 24 MP frame at 2028 × 1352 (one thread, one run) Speed went from 0.97–1.04 s to 0.77–0.85 s against 2.7.0.
The limit of 25 real pixels is where the exact path stops paying: on 8-row strips of a 24 MP view (Siemens star and dead
leaves, f/2.8, one thread, one run each) it took the stratified estimator's time within run-to-run spread up to 25 real
pixels per display pixel and longer above (1.1–1.2× at 36, 1.4–1.5× at 64, 1.5–2.4× at 144), because it evaluates every
real pixel while the estimator takes a quarter of its samples per axis where the pilot finds no detail. The validation
cases are re-run on this reference before the release.

## Bundle size

Measured October 31, 2026 (#383) on 2.11.1 with rolldown 1.2.9, the bundler Vite 8 uses: consumers that import only the named
root exports of the built package, minified, gzip level 9; `test/capture-bundle.test.ts` measures the same bundles from `src/`.

| Consumer imports | Split ESM (a page): first load | One file, no splitting (Vite's default `iife` worker) |
| --- | --- | --- |
| `simulateCapture`, `simulateIdealReference` | 846,928 B / 229,007 B gzip | 851,205 B / 230,679 B gzip |
| the same and `simulateDisplayView` | 889,156 B / 245,895 B gzip | 893,562 B / 247,758 B gzip |
| `simulateCapture`, `simulateDisplayView`, `prepareDisplayView` | 892,566 B / 247,193 B gzip | 1,055,900 B / 302,217 B gzip |

- **The display view adds 42,228 B minified and 16,888 B gzip (16.5 KiB) to a capture bundle** (42,239 B and 16,888 B in
  the test's build from `src/`), the "about 16.9 KiB" of #383. By rendered (unminified) size the addition is the renderer `facade/display-view.ts` (55 %), its setup and result in
  `facade/simulate-display-view.ts` (21 %, much of it the assumptions' explanations, which are part of the result), the
  portable functions of [Same bytes in every engine](#same-bytes-in-every-engine) (13 %), and shared readout, chart and
  illuminant code and the GPU option parsing (11 %). #383's target, 40 % of the gzip addition (6.8 kB), is about three
  quarters of the renderer if its gzip share follows its rendered share; the renderer's repeated site loops are written out
  for speed (#441, #442, #444), so the target is not met here: no smaller form was found that keeps every result's bytes and
  the measured render times. #457's AHD choice (#527) then added 3,307 B minified and 1,294 B gzip, all in the renderer
  (rendered 55,908 → 64,855 B): the test's build measures 45,546 B and 18,186 B gzip. The test keeps the addition within
  46,500 B minified and 18,550 B gzip (about 2 % above the measured size; 43,100 B and 17,250 B before #527); a change that
  adds to the display view raises the budget there and records its delta.
- **Lens character is loaded on demand (#563).** The expected signal through a lens mapping, vignetting or rotation
  (`facade/display-view-lens-signal.ts`) is imported dynamically by `runCapture`, only for a display view with those
  options: a 4,380 B (2,173 B gzip) chunk. The display view's addition is then 46,341 B minified and 18,527 B gzip
  (rolldown 1.2.9; 46,380 B and 18,540 B before: a simpler Kelvin white-balance branch and one view-region expression
  more than pay for the lens hook), within the unchanged budget; the capture-only entry grows by 642 B (212 B gzip) for
  the request setup in `runCapture`, and a splitting bundler emits the chunk for capture-only consumers too, never loaded.
- **`simulateFalseColor` is loaded on demand (#739, 2.28.0).** Its body (`facade/false-color.ts`) is one chunk that imports no
  module and loads at the first call; the capture worker does not import the function, so its rows are unchanged. Measured with
  rolldown 1.2.14: the chunk 5,094 B gzip (its own row, "false color", limit 5,100 B); a bundle that imports the function adds
  348 B to its first load, and it also takes the display view's code, which the function is built on.
- **The GPU display view is loaded on demand.** `prepareDisplayView` imports `facade/display-view-gpu-session.ts` (the GPU
  session, the Speed and Quality renderers and their WGSL) dynamically, and only when `gpu` is `"auto"` or `"require"`, so a
  bundler that splits dynamic imports puts it in a chunk the default `gpu: "off"` never loads (52 kB gzip, 15 `src/gpu`
  modules). The package is `"sideEffects": false` and the root barrel's GPU exports drop out when they are not imported. A
  build that cannot split inlines every dynamic import: Vite builds workers as `iife` by default, which adds the GPU code to a
  worker that calls `prepareDisplayView` (55 kB gzip above). Build such workers as ES modules (Vite: `worker: { format: "es" }`;
  the worker must then be created with `{ type: "module" }`) to keep it out. Measured on the Photivra app's production build
  (Vite 8.3.2, engine 2.11.1): its capture worker went from 1,093,459 B / 317,120 B gzip to 921,285 B / 258,618 B gzip, with
  the GPU session in a separate chunk, and its page entry was unchanged.
- **The GPU Quality host is loaded on demand too (2.22.0, #594).** The Quality kernels' host and WGSL
  (`gpu/display-view-quality-gpu.ts`, `gpu/wgsl-display-view-quality-kernel.ts`, `gpu/wgsl-exact-sum.ts`) are imported
  dynamically by the renderer (`gpu/display-view-gpu-renderer.ts`) at the first render that takes the Quality passes
  (diffraction, AHD, a defocused view, an image-plane print), so a page that renders only Speed views on the GPU never loads
  them. Their self-check cases run then too (see [Rendering on the GPU](#rendering-on-the-gpu), "At render time"). Measured November 11,
  2026 on the app's capture-worker shape (`test/capture-bundle.test.ts`, rolldown 1.2.9, minified, gzip level 9), 2.21.0
  before and after the split:

  | Chunk | Before | After |
  | --- | --- | --- |
  | entry and its shared chunks (every worker) | 291,577 B | 291,010 B |
  | GPU session (Speed renderer, composite material module, runtime) | 55,177 B | 36,301 B |
  | GPU Quality host (on demand) | in the session chunk | 20,025 B |
  | catalogue (`lens.catalogue`) and view lens signal | 16,941 B | 16,926 B |
  | **fast worker** (every chunk but the on-demand ones) | **363,695 B** | **344,237 B** (−19,458 B) |
  | all chunks | 363,695 B | 364,262 B (+567 B) |

  The all-chunk total grows because the Quality chunk compresses without the session chunk's dictionary (their WGSL shares
  much text) and the two chunks name their shared bindings. With the load-failure fallback below the rows measure 344,287 B
  (fast) and 20,026 B (on demand), 364,313 B in all.

  **Two budget rows (2026-11-10).** `test/capture-bundle.test.ts` checks the worker shape as two rows in place
  of one all-chunk limit: the *fast worker* (every chunk except the on-demand Quality chunks; the GPU Speed session,
  catalogue and lens-signal chunks included) at most 344,300 B, and *on demand* (the chunks holding the Quality modules,
  found by module membership, not file name) at most 20,100 B, each its measurement rounded up to the next 100 B (after the
  CPU split below: 337,500 B and 47,000 B; raised on 2026-11-16 for 2.25.0's named-lens work to
  338,900 B and 47,400 B, the measured 338,815 B and 47,358 B rounded up to the next 100 B). The
  Photivra app's bundle budget adopts the same two rows, with the same definitions, at app round 16.

  **Preload and load failure.** `prepareQualityPaths()` (root export) loads the on-demand code ahead of time: single flight,
  idempotent, and it changes no result ([USAGE](USAGE.md#loading-the-full-quality-code-ahead-of-time-222-594)). If the
  Quality chunk does not load, that render runs the CPU reference, labelled `quality-code-unavailable` (with `"require"`, it
  fails with that reason); the failure is not remembered, so the next render that needs the code loads it again. A failed
  self-check, by contrast, keeps the view on the CPU.

  **The CPU kits (2.22.0, #594).** The CPU full-quality code is one on-demand chunk, the *Quality kit*
  (`src/facade/quality-kit.ts`: diffraction, the capture's AHD demosaic, `lens.defocus` beyond the geometric disc, the
  image-space provider of lens projection, distortion, vignetting, rotation and moving subjects, the view's coupled rendering
  steps and the neighbor highlight reconstruction), and the opt-in features another, the *opt-in kit*
  (`src/facade/opt-in-kit.ts`: `sensor.profile`, `illumination`, `motion.subject`). Each loads once, where `simulateCapture`,
  the display view or `prepareDisplayView` parses a request that uses it, and is then called synchronously, so results are
  those of a static import (every hash lock passes). `prepareQualityPaths()` loads both. On the CPU there is no other path:
  a request whose kit does not load fails with `ImageKernelExecutionError` reason `quality-code-unavailable`, and the next
  request tries again. The native-photosite report (#595, `result.sensor.native`) stays on the default path, because every
  capture reports it; the view's AHD candidates stay inline in the display view (a refactor first).

  | Row (worker shape, gzip) | 2.22.0 parts merged | After the CPU split | Limit |
  | --- | --- | --- | --- |
  | fast worker | 358,680 B | **337,413 B** | 337,500 B (2.25.0: 338,900 B) |
  | on demand | 19,379 B (GPU Quality) | **46,977 B** (GPU Quality 19,401 B, CPU Quality kit 18,249 B, GPU coupled steps 5,159 B, opt-in kit 4,168 B) | 47,000 B (2.25.0: 47,400 B) |
  | all chunks | 378,059 B | 384,390 B | — |

  **The export kit: a third row (2026-11-16, "Move export code out", for 2.26.0).** The JPEG and PNG writers
  (`src/facade/export-kit.ts`: the print JPEG encoder and the export JPEG coder it uses, the PNG encoder, and the JPEG and PNG
  text-metadata writers, split from `output/text-metadata.ts` into `output/text-metadata-writers.ts`) are one chunk that
  `simulateCapture` loads where it parses `output.format` "jpeg" or "png". Its bytes are those of a static import (every export
  hash passes). `test/capture-bundle.test.ts` measures it as its own row, *export*, not in the on-demand Quality row, with its own
  limit, its measurement rounded up to the next 100 B; the fast worker is every chunk outside both. The other two limits are
  unchanged. A failed load fails that request with `ImageKernelExecutionError` reason `quality-code-unavailable`, and the next
  request tries again.

  | Row (worker shape, gzip) | release-2.26.0 before the move | After it | Limit |
  | --- | --- | --- | --- |
  | fast worker | 340,300 B | **331,482 B** | 338,900 B |
  | on demand | 49,357 B | **49,382 B** | 49,400 B (2026-11-16; was 47,400 B) |
  | export | in the fast worker | **10,403 B** | 10,500 B |

  The GPU coupled steps (#593) load on demand too and count in that row. The bundler now gives the entry ten small chunks it
  shares with the kits (imported statically; 252,371 B of entry plus 27,348 B), so the display view's addition is measured on
  the entry and those chunks together: 38,370 B minified and 14,126 B gzip (2.21.0: 46,270 B and 18,327 B).

  **The bundler version and the 2.28.0 limits (#690, #691).** The rows are measured with the measured bundler version
  (rolldown 1.2.14; 2.27.0's rows were measured with 1.2.9). #690 lets a bundler drop the SDR and luminance shader text that
  the GPU session chunk carried unused (session chunk 33,950 → 32,182 B). Each limit is its row's measurement on the release
  tree rounded up to the next 100 B, at or below 2.27.0's limits:

  | Row (worker shape, gzip) | 2.27.0 (rolldown 1.2.9) | After #690 (rolldown 1.2.9) | After #691 (rolldown 1.2.14) |
  | --- | --- | --- | --- |
  | fast worker | 338,380 B | 336,612 B | 336,616 B |
  | on demand | 51,999 B | 51,999 B | 51,987 B |
  | export | 10,399 B | 10,399 B | 10,399 B |

  Rolldown 1.2.14 builds the same 25 chunks as 1.2.9.

  **The on-demand row and #658.** Measured with rolldown 1.2.14 after #675 and #692 (fast 336,700 B, on demand 51,990 B), each
  change on the previous one, results and shader tokens unchanged:

  | Change | On demand | Fast worker |
  | --- | --- | --- |
  | named re-exports in the Quality kit (no namespace object) | 51,828 B | 336,685 B |
  | the renderer reads three names of the GPU Quality host | 51,704 B | 336,713 B |
  | one loader for the GPU coupled steps | 51,569 B | 336,742 B |
  | the Speed kernel's helper functions shared with the Quality kernels (same tokens) | 51,092 B | 336,826 B |
  | the CPU kits read by position (`QK_*`, `OK_*` in `src/facade/on-demand-kits.ts`) | 50,745 B | 336,552 B |
  | the GPU Quality host and coupled chunk read by position | 50,684 B | 336,558 B |
  | shorter result texts (limitations, assumptions) and refusal messages in the kits and the GPU Quality host | **50,178 B** | **336,556 B** |

  A read of the two CPU kits for code no request reaches found only test instrumentation and a few dozen bytes of fallbacks.
  This release's later additions to the on-demand code (among them #662's chain slopes, #685's offset expansion, #715's band
  size, #734's single pass and the GPU Quality host's lens hook) bring the row to 51,977 B on the release tree: the 49,400 B
  target was not met, and #658 stays open.

  **The lens passes and false color (#661, #739).** The catalogue-lens passes are their own on-demand chunk and their own row,
  "lens passes", which only the GPU Quality host loads; `simulateFalseColor`'s body is another, "false color". The rows are not
  additive: the entry's small chunks fold differently once the lens chunk exists (24 chunks).

  **2.28.0 (the release tree).** Measured with rolldown 1.2.14 on Node 26 (`test/capture-bundle.test.ts`):

  | Row (worker shape, gzip) | 2.28.0 | Limit | 2.27.0's limit |
  | --- | --- | --- | --- |
  | fast worker | **338,840 B** | 338,900 B | 338,900 B |
  | on demand | **51,977 B** | 52,000 B | 52,000 B |
  | export | **10,395 B** | 10,400 B | 10,500 B |
  | lens passes | **10,200 B** | 10,200 B | (no row) |
  | false color | **5,094 B** | 5,100 B | (no row) |
- **Shipped shaders are minified (2.14, #536; tighter from 2.29.0, #658).** `npm run build` strips comments, indentation and
  the blankspace between tokens that cannot join them from the WGSL source
  (`scripts/minify-wgsl-dist.mjs`, see [WebGPU, Shipped shader text](WEBGPU.md#shipped-shader-text)). Measured on the app's
  production build (Vite 8, app 0.50.0 at `a82a5eb`, engine `main` at `42ec9d8` packed before and after): the GPU session
  chunk went from 159,675 B / 52,917 B gzip to 142,399 B / 46,430 B gzip (−6,487 B gzip), and the app's total JavaScript from
  500.7 KiB to 494.1 KiB gzip.
- **Module-level frozen tables are `/* @__PURE__ */` (2.14, #536).** 110 `Object.freeze(<literal>)` calls that build
  module-level constants carry the annotation, so a bundler drops a table nothing imports. A consumer that imports only
  `SIMULATE_CAPTURE_DEFAULT_ILLUMINANCE_LUX` went from 2,542 B / 1,175 B gzip to 729 B / 457 B gzip (rolldown, minified).
  Freezes inside functions and initializers that call other code are unchanged.

## Same bytes in every engine

ECMAScript defines `+`, `−`, `×`, `÷` and `Math.sqrt` as correctly rounded binary64 operations, but leaves `Math.pow`
(and `**`), `Math.exp`, `Math.log`, `Math.cbrt`, `Math.cos` and the other transcendental functions
"implementation-approximated" (ECMA-262, `Number::exponentiate` and §21.3.2, "Function Properties of the Math Object"). They do differ: measured on
200 000 arguments each, Node 22 (V8 12) and Node 24 (V8 13) differ in the last bit of `x ** (1/2.4)`, `x ** 2.4`,
`x ** 1.4` and integer powers such as `λ ** 5` (V8 13 rounds `x ** 5` correctly in 99.9 % of cases, V8 12 in 90 %), but
agree on `exp`, `log`, `cbrt`, `sin` and `cos`; Chromium 141 also differs from Node in `sin` and `cos`, and Chromium 153
and Bun 1.4 (JavaScriptCore) in nearly all of them.

So the display view's own arithmetic uses only correctly rounded operations and the engine's portable functions
(`src/core/portable-math.ts`): logarithm, exponential, power, cube root, e^x − 1 and cos/sin of 2πu, each a fixed
sequence of `+ − × ÷`, exact power-of-two scaling and integer operations, within 1 ulp (2 ulps for e^x − 1, cos and
sin) of the exact function. Methods: double-double arithmetic (Dekker 1971; Knuth, TAOCP vol. 2, §4.2.2), log via
2·atanh((m − 1)/(m + 1)) and 2^r by its Taylor series after additive range reduction (J.-M. Muller, *Elementary
Functions*, 3rd ed., 2016, ch. 11); the bounds were checked against 60-digit decimal references. They replace:

- the sRGB encoding of the drawn value and the slope of its quantization variance (x^(1/2.4), x^1.4);
- the normal density in the clip moments (exp), the Gauss–Legendre starting points (cos), CIELAB's cube root in the AHD
  correction, the correction grid (2^x, log2) and squares (`**2` becomes a product);
- the Box–Muller normal draws (log, cos and sin; the correction states use both values of each pair and no longer draw
  for the 16 sites AHD never reads) and the Poisson draws of the AHD correction states (exp, log, ln n!);
- the scene illuminant: the engine's own formulas (Planck's law, CIE illuminant A, the daylight-locus polynomial) are
  evaluated with the portable power and e^x − 1, and the view's irradiance scale, radiances and scene-illuminant white
  balance are computed from that evaluation; a Kelvin white balance takes its white point from the Planckian locus
  evaluated the same way; a step wedge's equal-density levels use the portable power. These differ from the
  capture's own values by at most a few ulps.

Captures keep `Math` and `**`: their bytes are a 2.x guarantee. The display view therefore still takes some inputs
from the capture's code: the sensor's spectral response, the CIE 1931 colour-matching fit (`Math.exp`), the diffraction
kernels (`Math.sin`, `Math.cos` and others), the chart geometry (`Math.atan2` and others) and an automatic exposure.
The capture's query arithmetic and the view's copy of it no longer use `Math.hypot`: both take `hypot3`, V8's
three-argument `Math.hypot` sequence written as correctly rounded operations, so the query points have V8's bits in
every engine (#452; on V8 nothing changed). Their bits are the same on every Node.js version tested, so the
display view is byte-identical across them: the six hash-locked requests give one set of hashes on Node 22.13.0,
22.22.0, 24.21.0 and 26.12.0, and so did 156 other requests on Node 22.13.0, 24.21.0 and 26.12.0 (three sensors, Speed
and Quality, six charts, four f-number and ISO pairs; plus CIE A, a 3200 K blackbody, a daylight basis, Kelvin, fixed
and no white balance, the tone curve, mirror borders, a 21-step equal-density wedge, a composite chart, and
aperture-priority and program exposure). In browsers whose `Math` differs (Chromium 141 with diffraction, Chromium 153,
Bun/JavaScriptCore) those inputs, and with them the expected values and noise, differ in the last bits; the samples of
the six requests were identical there too. The capture's own floating-point results differ in the same browsers (for
example its diffraction kernels), while its samples were identical in every case tested.

Those Node.js measurements were on x64. V8's `Math` also differs by one ulp between arm64 and x64 for some arguments
(#508: `sin`, `cos`, `asin`, `atan2` and `log`; first `Math.log(14)` in the first hash-locked request), so on arm64 (Apple
silicon, Linux arm64) five of the six hash-locked requests give other bytes, the same on macOS and Linux. The tests lock
them to their own arm64 hashes ([numerical correctness](NUMERICAL_CORRECTNESS.md), "Test hash locks and platforms").

## Rendering on the GPU

2.11 (#481) adds the engine API through which a prepared display view chooses between a WebGPU renderer and the CPU
reference and labels which ran. The engine's renderer (registered when the GPU session module loads) runs the Speed kernel of
#478 for requests without diffraction and AHD (the exact area mean, bilinear; `docs/WEBGPU.md`, "Display view (Speed) on the
GPU") and the Quality kernels of #479 for the rest of what it covers: diffraction kernels, the anti-aliasing filter's spots, the
AHD candidates (2.22.0: with no low-signal correction, on the CPU or the GPU;
`docs/WEBGPU.md`, "Display view (Quality) on the GPU": the three passes, the running bounds, the measured agreement and the
AHD placement decision). Both render every engine chart (the 2.0 presets, composite charts, the 2.3 elements, fixed-size charts)
and, since #491, declared `material-layers` scenes: a chart under shape-mask layers, the form in which an application gives a
printed label (`resolveChartMaterialLayers`; `scene: { kind: "material-layers", sceneId, chart, layers }` is accepted by
`prepareDisplayView`, `simulateDisplayView` and `simulateCapture` directly and evaluated exactly as its `callerScene`, so a CPU
render is byte-identical to the caller-scene form). Since #581 both paths also render `image-plane` prints (a photo as a
print; [Image-plane scene, On the GPU](IMAGE_PLANE.md#on-the-gpu)). A request it does not cover (a caller scene function, a coarser view than the
exact area mean, a footprint above 6 real pixels per axis) runs the CPU reference labelled `unsupported-on-backend` (or fails with
it). A GPU render of the Quality options inherits the estimate's [known limit](#known-limit-quality-noise-at-small-footprints)
(#379): it agrees with the CPU reference within its bound, not with the real AHD capture any better than the reference does.
The Quality kernel does not compute [AHD's choice on the noise-free mosaic](#ahds-choice-where-the-scene-decides-it-457) (#457):
it renders the candidates' average and flags a display pixel for recomputation with the CPU reference where the choice could
move it by more than 2⁻¹⁰ of its noise σ (`docs/WEBGPU.md`, "Flags and host recomputation"), so a GPU render keeps the
reference's values at structure at the cost of recomputing those pixels on the CPU. The [highlight count](#highlight-count-533)
(#533) is the reference's too: the kernels decide each real pixel's saturation where it is certainly 0 or 1, and the host
computes the count of any other display pixel with the reference, without changing its samples. The speed-up over the CPU is
not measured yet (#475).

```ts
import { prepareDisplayView, type SimulateCaptureOptions } from "@photivra/engine";

const request: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, sensor: { pixelPitchMicrometers: 4 }, output: { width: 600, height: 400 } };
// "off" (the default) is the CPU reference, today's bytes. "auto": the GPU when a conforming device is available and
// the request is supported, else the CPU, labelled. "require": fail instead of falling back.
const prepared = await prepareDisplayView(request, { gpu: "auto" });
const part = await prepared.render({ width: 200, height: 133, region: { x: 90, y: 60, width: 24, height: 24 } });
const ran = part.diagnostics.fast.execution;
console.log(ran.backend, ran.fallbackReason, ran.errorBound, ran.adapter?.description); // in Node: "cpu-reference" "unsupported-on-backend" null undefined
prepared.dispose(); // releases a device the view acquired
```

**The option.** `prepareDisplayView(request, { gpu, gpuDevice })`:

- `gpu: "off" | "auto" | "require"`, default `"off"`. The words are the accelerator's (`docs/WEBGPU.md`): `"auto"` is
  `backend: "webgpu-f32"` with `fallback: "cpu-reference"`, `"require"` is `fallback: "fail"`, `"off"` is `backend: "cpu-reference"`.
  With `"off"` every byte is as before; the hash locks of `test/display-view.test.ts` leave `diagnostics.fast` out and are unchanged.
- `gpuDevice`: where the device comes from. A worker's `navigator.gpu` (the engine acquires a device from it), or an
  `ImageKernelAccelerator` whose device the view shares and leaves to its owner (the app's design has one dedicated GPU
  worker own one device for the page, Photivra/apps#126). Without it, and only with `"auto"` or `"require"`, the engine
  acquires one device from `globalThis.navigator.gpu` for the prepared view. It is refused with `"off"`.
- `backends: { webgpu?, wasm? }` (2.32.0, [#948](https://github.com/Photivra/engine/issues/948)): `backends.webgpu` is `gpu` under
  the name the engine's backend setting uses (giving both is refused); `backends.wasm` chooses WebAssembly kernels for the view, read
  when it is prepared, and `diagnostics.kernels` reports what ran (docs/USAGE.md, "Choosing the backends"). A view's request takes
  no `backends`; they go here.
- `simulateDisplayView` has no GPU option; it is the CPU reference.

**Order of decisions** when the view is prepared, each a fallback reason for `"auto"` and an `ImageKernelExecutionError`
with that reason for `"require"`:

1. The realm's switch: `setBackends({ webgpu: false })` or its shorthand `setWebGpuEnabled(false)` gives `webgpu-disabled`, and no adapter is requested. It is read again at every
   render (`gpu-05` in [#702](https://github.com/Photivra/engine/issues/702)): a view prepared while it was on renders on the CPU,
   `webgpu-disabled`, while it is off.
2. No GPU display-view renderer registered (this version): `unsupported-on-backend`, no adapter requested.
3. The device: the handle's, or acquired with the accelerator's rules and reasons (`webgpu-unavailable`,
   `adapter-unavailable`, `device-request-failed`, `insufficient-limits`, `unsupported-platform-endianness`). The request's
   own `signal` aborts the acquisition. A disposed accelerator handle is a configuration error; one on the CPU reference
   gives its own fallback reason (`webgpu-unavailable` when it has none).
4. A request with `lens.projection`, `lens.distortion`, `lens.vignetting` or camera rotation (#563) gives
   `unsupported-on-backend` before the device step, with no adapter requested: the CPU reference renders it. #661: a
   `lens.catalogue` view with a radial distortion is the exception; the request describes it (`lensView`) and the renderer
   takes a still, rectilinear view in field zones without `flare` on its lens passes ([WebGPU, Catalogue lenses on the
   GPU](WEBGPU.md#catalogue-lenses-on-the-gpu-655)); rotation, hand shake, a moving subject, `fast: false`, a fisheye and
   `flare` run the CPU reference labelled `unsupported-on-backend` with the reason. With the box pixel aperture the lens
   passes map every query offset through the lens (the full method's mapping), not the CPU fast reference's second-order
   offset expansion (#685); the two agree within its 1e-6 relative go/no-go, outside the GPU's a-priori bound. Such a render
   reports `offsetMapping: "lens-mapping-per-offset"` in its `view.execution` assumption.
5. The renderer must support the request (AHD, diffraction, the anti-aliasing filter, the pixel aperture, the tone curve
   and the scene kind: a chart or `material-layers`, not a caller function): `unsupported-on-backend` otherwise, and a device
   the view acquired is released.

**At render time**, one device per prepared view, shared by its parts:

- *Conformance self-check.* Before the device's first display-view render, once per prepared view and single-flight (concurrent
  first renders wait for the one check), a handful of conformance cases run on the device: the built-in cases run the existing
  `webgpu-f32` convolution kernel on two small seeded images (16 × 12, radius 1; 32 × 24, radius 3 with 2 × 2 patches) and
  compare every output with the float64 reference within the kernel's a-priori bound; the renderer's own cases follow (the hook
  for #478's preview-kernel cases). A failed case, or a device error during a case, keeps the whole view on the CPU, labelled
  `conformance-failed`, with the adapter, the case ids and the failing case recorded in `diagnostics.fast.execution.conformance`.
  Since 2.22.0 (#594) the engine renderer's own case at that point is the Speed case; its two Quality cases run once, before
  the view's first render that takes the Quality passes, after the Quality code has loaded on demand. Their ids are then
  appended to `conformance.cases`, and a failure keeps that render and every later one on the CPU, labelled as above. Results
  do not change: only when the Quality cases run, and so which ids a Speed-only view's record lists (the two built-in cases
  and the Speed case). Both checks belong to the view, not to the render that started them (2.28.0, #675): a render's
  `signal` ends only that render's wait, so a concurrent render that was not aborted still gets the check's outcome, and
  `prepared.dispose()` ends a running check; a render that was waiting for it runs as one started after `dispose()`
  (`disposed`).
- *Single flight.* GPU renders of one view run one at a time on its device; concurrent `render` calls queue rather than
  reject with `busy`. CPU renders are unaffected.
- *Refused at render time.* What only a render can tell (a view coarser than the exact area mean, a footprint above 6 real
  pixels per axis, a device on which neither product path of the composite chart kernel's arithmetic probe holds, #491 and
  2.11.0) makes the renderer throw
  `unsupported-on-backend`; that render runs the CPU reference with that label, or fails under `"require"`, and the next
  render asks the renderer again.
- *Device loss.* A render during which the device is lost falls back to the CPU for that render, and every later render of the
  view runs on the CPU, labelled `device-lost`. With `"require"` that event is an error.
- *Compile and memory failures (2.28.0, #692, 2026-11-21).* The self-check does not build every pipeline a render
  uses (the composite material module and probe, the coupled and neighbor variants, the image-plane module). Under `"auto"` a
  render whose kernel the device does not compile runs the CPU reference, labelled `gpu-validation`, and that kernel is not
  compiled again for the view's device, so later renders that use it fall back the same way; a render during which the device
  runs out of memory runs the CPU reference, labelled `out-of-memory`, and the next render tries the GPU again. With
  `"require"` both are thrown as `ImageKernelExecutionError` with that reason, as before.
- *Abort.* A render's `signal` aborts its GPU dispatch; the render rejects with the engine's abort error, as a CPU render does.
- `dispose()` releases a device the view acquired (not one an accelerator handle shares) and the scene records the renderer
  uploaded for it. Later renders run on the CPU
  labelled `disposed`, or fail with it.

**The label.** `diagnostics.fast` (#395's report) gains `execution`, a `DisplayViewExecution`: `ImageKernelExecution`'s
fields (`backend`, `requestedBackend`, `fallbackReason`, `arithmetic`, `assurance`, `fast`, `bitIdenticalToReference`,
`errorBound`, `diagnosticsExact`, `diagnosticUncertaintySampleCount`, `limitations`) plus `gpu` (the mode), `adapter`
(the device's `GPUAdapter.info`, recorded whenever a device was involved, also when the view then fell back) and
`conformance` (the self-check once it has run), and since 2.11.0 `compositeProbe`: the composite chart kernel's device probe
when the render needed it (composite charts, the 2.3 elements, `material-layers` scenes), with the device class (`exact`,
`contracted`, `reassociated`, `other`), the product path the kernel ran with (`dekker`, `fma`, or null on a refusal), whether
`fma` is fused, and the differing components with their probe inputs and float32 bits; on a refusal it is on the CPU
fallback's label (`"auto"`) and on the error `"require"` throws (`probe`), so the fallback says why; null otherwise
([WebGPU, the device probe](WEBGPU.md#composite-charts-chart-elements-and-mask-layers-477)). A CPU render, with or without a GPU request, keeps `backend: "cpu-reference"`,
`assurance: "engine-reference"`, `fast: false` and `errorBound: null`; a fallback names its reason and, in `limitations`, a
sentence saying why. A GPU render reports `backend: "webgpu-f32"`, `arithmetic: "float32"`, `fast: true`,
`assurance: "approximation-with-a-priori-bound"`, its `errorBound`, the adapter, and `diagnostics.fast.assurance` follows it;
it also adds the assumption `view.execution`, so the comparison rule (everything that differs between two results is
listed) holds and an app can show "estimated on the GPU". `simulateDisplayView` and `gpu: "off"` report `gpu: "off"`,
`requestedBackend: "cpu-reference"` and no fallback reason.

**The renderer contract** (internal, `src/facade/display-view-gpu.ts`), which #478 implements: a factory
`(runtime: DisplayViewGpuRuntimeHandle) => DisplayViewGpuRenderer` registered with `setDisplayViewGpuRendererFactory` (the handle
is the engine's `WebGpuRuntime` seen through its WebGPU-free members, so no WebGPU type reaches the published declarations;
a renderer in the engine casts it), where a renderer has an `id`,
`supports(request)` (true, or a sentence saying why not), `render({ setup, signal })` returning the CPU renderer's result
shape (samples, expected values, noise, counts, estimation) plus the a-priori `errorBound` of its values, and optional
`conformanceCases` and (2.22.0, #594) `onDemandConformanceCases(setup)`: the cases of code the renderer loads on demand that a
render needs, or null. A render must throw `ImageKernelExecutionError` with reason `device-lost` or `aborted` for those two
events, as the accelerator's operations do. The only implementation today is the test fake of
`test/display-view-gpu-option.test.ts`, which returns the CPU result (or one perturbed sample) with a declared bound.

**Evidence.** `test/display-view-gpu-option.test.ts`, with the accelerator tests' fake WebGPU device (a float32 emulation
of the kernels) and the fake renderer: the option's validation; `"off"` and the default equal `simulateDisplayView` byte
for byte and carry the CPU label; without a renderer `"auto"` falls back and `"require"` fails with
`unsupported-on-backend` and no adapter is requested; the switch's veto; a GPU render's label, bound, adapter and passed
self-check, the self-check running once (two dispatches, one per built-in case) and `dispose()` releasing the device;
single flight under concurrent renders; a failed renderer case and a device that rejects the convolution kernel
(`conformance-failed`, adapter recorded, not repeated; `"require"` throws); loss during a render and between renders;
an unsupported request releasing the device; a missing adapter; the accelerator handle sharing its device without
destroying it, a disposed one refused, a CPU one falling back; `globalThis.navigator.gpu` absent in Node; and a render's
signal aborting a GPU render. The host of this work has no GPU. On hardware, the #480 harness renders through this API
(`gpu: "require"`); an Apple M5 Pro passed it, 26 of 26 cases, at the 2.11.0 release gate (October 28, 2026,
`main` at 78f2731; [hardware record](WEBGPU_DEVICES.md)). Other devices are #475.

## Limits and refusals

`simulateDisplayView` refuses, with an `InvalidConfigurationError` that names the option, the capture
options whose expected signal it cannot tabulate on the site lattice or whose statistics it does not
model:

- `lens.pupilSampling` and `lens.psf`: pupil rays and caller PSFs are not tabulated (for defocus use `lens.defocus`:
  [Defocus](#defocus));
- a defocus kernel above 64 sites radius with camera rotation and `motion.shutter: "rolling"` (#640: rotation with a
  rolling shutter itself renders), and a lens mapping or vignetting profile that does not reach the view's farthest source point ([Lens projection, distortion, vignetting and rotation](#lens-projection-distortion-vignetting-and-rotation));
  projection, distortion, vignetting and rotation themselves render since #563, and `lens.catalogue` since #569
  ([Catalogue lenses](#catalogue-lenses-569));
- `lens.defocus` with a disc radius above 512 sites (as the capture refuses it; 64 before 2.17.0);
- the capture's bound of 100 000 scene queries per site, counted as the capture counts it: since 2.29.0 (#767) without the
  diffraction taps where the capture sums them on the site lattice, so camera rotation, hand shake or a moving subject with
  `lens.diffraction` and the four-spot filter render. A catalogue lens with motion and the filter over the bound stays refused,
  as in the capture, and so do a rotating subject and `motion.subject` under a rolling shutter
  ([Lens projection, distortion, vignetting and rotation](#lens-projection-distortion-vignetting-and-rotation));
- `output.whiteBalance: "auto"`: the capture measures it from its noisy full-resolution RAW (use
  `"scene-illuminant"` or a fixed white balance, as for region tiles);
- luminance tone curves (`extended-reinhard-luminance`, `naka-rushton-luminance`) and
  `output.highlightMode: "reconstruct"`, which couple the channels non-linearly;
- `output.region` (pass `view.region` in display pixels instead);
- `output.diffractionCorrection`, and `output.lensCorrections.vignetting` with `highlightMode` `"reconstruct"` or
  `"reconstruct-neighbors"` or `gamutHandling: "desaturate-to-luminance"` (2.25.0: the lens corrections and sharpening render otherwise;
  [Lens corrections and sharpening](#lens-corrections-and-sharpening-628)).

A still camera with a rolling shutter is accepted (each site's window has the same length, so the
expected signal is unchanged). The capture's file-format options (`format`, `colorEncoding`,
`bitDepth`, `gamutMapping`, `jpegQuantizationStep`, `dng`, `metadata`) do not apply: the view shows the
capture's sRGB rendering, as `srgb-8` (default) or `srgb-16`. `onProgress` is not called; `signal`
cancels the view.

Approximations, recorded in the `view.*` assumptions:

- each sampled pixel's noise is treated as normal for the non-linear steps, with the first-order
  Edgeworth (skewness) term on the clip at 0; higher cumulants are not modelled;
- the noise of the display pixel is drawn as one correlated normal value;
- the residual variance of the clips is treated as independent between neighbouring pixels;
- AHD's candidates are averaged, and its choice is corrected only where a pixel's noise exceeds 0.01,
  with the bias of a flat neighbourhood of the pixel's channel means (an approximation at edges);
- JPEG compression of a JPEG export is not part of the view.

## Sources

- M. Pharr, W. Jakob, G. Humphreys, *Physically Based Rendering: From Theory to Implementation*, 3rd ed.,
  free at <https://pbr-book.org/3ed-2018/> (§7.8 image reconstruction and the box filter; §13.8
  stratified sampling).
- OpenCV documentation, `cv::resize` interpolation flags (`INTER_AREA`: resampling using pixel area
  relation), free at <https://docs.opencv.org/4.x/da/d54/group__imgproc__transform.html>.
- C. Poynton, *Frequently Asked Questions about Gamma* (1998), free at
  <https://poynton.ca/GammaFAQ.html> (linear-light versus gamma-encoded arithmetic); W3C CSS Color
  Module Level 4 (sRGB transfer functions), free at <https://www.w3.org/TR/css-color-4/>.
- MIT OpenCourseWare 6.003 *Signals and Systems* (Fall 2011), lectures on sampling and aliasing, free at
  <https://ocw.mit.edu/courses/6-003-signals-and-systems-fall-2011/>.
- A. B. Owen, *Monte Carlo theory, methods and examples* (2013), free at
  <https://artowen.su.domains/mc/> (§8.4 stratification, §8.9 control variates).
- C. M. Stein, "Estimation of the mean of a multivariate normal distribution", *Annals of Statistics*
  9(6), 1981, free at <https://projecteuclid.org/journals/annals-of-statistics/volume-9/issue-6/>
  (Stein's lemma: Cov(g(X), X) = E[g′(X)]·Var(X) for normal X).
- NIST/SEMATECH *e-Handbook of Statistical Methods*, §2.5.5 propagation of error, free at
  <https://www.itl.nist.gov/div898/handbook/>.
- W. R. Bennett, "Spectra of quantized signals", *Bell System Technical Journal* 27(3), 1948, free at
  <https://archive.org/details/bstj27-3-446> (quantization noise Δ²/12).
- G. H. Golub, J. H. Welsch, "Calculation of Gauss quadrature rules", *Mathematics of Computation* 23(106), 1969, free at
  <https://www.ams.org/journals/mcom/1969-23-106/> (nodes as the Jacobi matrix's eigenvalues); NIST *Digital Library of
  Mathematical Functions* §3.5(v), Gauss quadrature, free at <https://dlmf.nist.gov/3.5#v>.
- E. Reinhard, M. Stark, P. Shirley, J. Ferwerda, "Photographic tone reproduction for digital images", *ACM SIGGRAPH* 2002
  (eq. 4, extended Reinhard), and K. I. Naka, W. A. H. Rushton (1966), via E. Reinhard, K. Devlin, "Dynamic range reduction
  inspired by photoreceptor physiology", *IEEE TVCG* 11(1), 2005: the tone curves' forms, as cited in src/output/sdr-rendering.ts.
- M. Abramowitz, I. A. Stegun, *Handbook of Mathematical Functions*, NBS AMS 55 (1964), free US government
  work (26.2.17 normal distribution function; 25.4.29 Gauss–Legendre quadrature).
- EMVA Standard 1288 Release 4.0 Linear, free at <https://www.emva.org/standards-technology/emva-1288/>
  (photon transfer: shot, read and quantization noise of a pixel).
- K. Hirakawa, T. W. Parks, "Adaptive homogeneity-directed demosaicing algorithm", *IEEE Transactions on
  Image Processing* 14(3), 2005 (the AHD candidates and homogeneity choice, as in `createAhdDemosaicTask`).
- P. D. Burns, "Slanted-Edge MTF for Digital Camera and Scanner Analysis", Proc. IS&T PICS 2000, free at
  <https://www.imaging.org/common/uploaded%20files/pdfs/Papers/2000/PICS-0-81/1621.pdf>.
- Z. Wang, A. C. Bovik, H. R. Sheikh, E. P. Simoncelli, "Image quality assessment: from error visibility
  to structural similarity", *IEEE Transactions on Image Processing* 13(4), 2004, free at
  <https://www.cns.nyu.edu/pub/eero/wang03-reprint.pdf>.
