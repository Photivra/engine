# Changelog

## 2.32.1 — release candidate prepared December 19, 2026; not yet published

A patch release that moves code between modules so an application's page can resolve catalogue lenses by id without carrying the
lens record check (#968). **No API, behavior or value change from 2.32.0:** the root's names and kinds are unchanged (2,161;
runtime exports 743), and captures, views, files and assumptions are the same.

- **The by-id path no longer imports the lens record check (#968).** `generic-lens-record.js` held
  `resolveGenericLensFromRecord`, which imports `parseGenericLensRecord`, and the root exported every generic lens name through
  the catalogue facade, so a bundler that keeps modules whole put the check into any chunk that resolved a catalogue lens by id
  (Photivra/apps' camera page). `resolveGenericLensFromRecord` and its input type move to `generic-lens-from-record.js`,
  `GENERIC_LENS_RECORD_RANGES` to `generic-lens-record-ranges.js` (the check re-exports it), and the root exports each generic
  lens name from the module that defines it. A test bundles a page that imports the by-id resolver, the catalogue and the ranges
  and a lazy chunk that parses a record, with code splitting, and checks that no chunk the page loads holds the check; it fails
  on 2.32.0.
- **Sizes.** The fast worker measures 340,357 B gzip, 2 B over 2.32.0's 340,355 B from the version number alone (with "2.32.0" the
  row is unchanged); the maintainer raised its limit to the measured row. The other rows are unchanged; the opt-in kit lists the
  ranges module beside the check.

## 2.32.0 — published December 18, 2026

A minor release: one setting for WebGPU and WebAssembly, on the engine and per call (#948); the first WebAssembly kernels, the
catalogue grid, the diffraction per-tap sum, a radiance scene's sites, the defocus disc by runs and the GPU view's host finishing,
each the same bytes as its JavaScript loop (#897, #898, #903, #902), in one fixed memory (#958); faster JavaScript paths with the
same bytes (#950, #951, #900, #899, #947, #901); scene-illuminant white balance from the
capture's own channel response (#942); a grid kernel per anti-aliasing spot on exact catalogue requests (#907); a sensor profile
check and framing by catalogue id as root exports (#938 to #941, #945); a faster exact finite scan (#957); and a profile script
and a worker-split measurement (#896, #954). It is minor because it changes default outputs (listed under "Output and behavior changes") and adds 10 root exports
(2,151 → 2,161; runtime exports 738 → 743).

- **A check for a caller's sensor profile record (#938).** `parseSensorProfile(record, path?)` is exported from the package root:
  the capture's own check of `sensor.profile`, so an application can refuse a person's own profile when it is entered. It returns
  a plain-data copy, frozen all the way down, or throws an `InvalidConfigurationError` naming the field under `path` (default
  `"sensor.profile"`). One new root export.
- **Fixes, each with a test that fails without it:**
  - *A record the check accepted could be refused by the capture (#939).* The record's ranges now include the body's own limits:
    `fixedPattern.prnu` 0 to 0.5 (was 0 to 1), `fixedPattern.dsnu` 0 to 5 (was 0 to 100), and with a dual-gain switch at or below
    `maximumIso`, `highGainFullWellElectrons` at least full well / min(switch ISO / base ISO, `maximumAnalogGain`). Each such record
    was already refused by `simulateCapture`; `calculateSensorProfileFrame` and `resolveSensorProfileIsoSettings` now refuse it too.
    Every catalogue profile passes unchanged. A seeded test of 160 in-range records checks that each one the check accepts renders,
    with and without fixed-pattern noise.
  - *The record is read once (#940).* The check reads each of the record's own enumerable fields once into a copy and checks that;
    the capture, the frame and the ISO settings use the copy. An inherited or non-enumerable field is missing (as for the lens record,
    #882), and a getter can no longer pass the check with one value and reach the capture with another.
  - *A profile whose ISO range ends below ISO 100 (#941)* defaults to its highest ISO, with the exposure anchor at that ISO; before,
    it rendered only with a manual `exposure.iso`.
- **Sizes.** The capture worker's on-demand row measures 52,033 B gzip (2.31.0: 51,970 B), its limit set to that row (the owner
  accepted the raise); the fast row stays within its limit (338,636 B). The lens record check and the sensor profile check share one
  read-once copy function.
- **One setting for WebGPU and WebAssembly (#948).** `setBackends({ webgpu?, wasm? })` and `getBackends()` set and read the
  realm's backends, both on by default; `setWebGpuEnabled` and `getWebGpuEnabled` stay as shorthands of the `webgpu` field. Per
  call, `backends: { webgpu?, wasm? }` takes `"auto"` (the default), `"off"` or `"require"` on `simulateCapture` (exports
  included) and in `prepareDisplayView`'s options; the engine-wide setting is a veto. A capture refuses `webgpu: "require"`; on a
  view `backends.webgpu` is the `gpu` option, and giving both is refused. `diagnostics.kernels` reports the WebAssembly side: the
  backend used (`"wasm-simd128"` or `"js"`) and, for `"js"`, why (`"off"`, `"disabled"`, `"no-kernel"`, `"no-webassembly"`,
  `"no-simd"`, `"compile-refused"`, `"kit-load-failed"`); `"require"` throws `ImageKernelExecutionError` with the reason.
- **WebAssembly kernels (#897, #898, #903, #902).** The kernel kit is an on-demand module with one embedded WebAssembly module (10,113
  bytes, 128-bit SIMD, one fixed 32 MiB memory: #958), built from the Rust sources in `src/kernels/rust` with the toolchain pinned in `rust-toolchain.toml`
  (`npm run build:kernels`; CI rebuilds it and compares the bytes). The package holds no `.wasm` file and fetches nothing; a
  page's Content Security Policy needs `'wasm-unsafe-eval'` for it, and without it the engine runs JavaScript. Each kernel is the
  exact counterpart of a JavaScript loop, which stays the reference and the fallback: the same operations in the same order, so
  the same RAW codes and images with the kit on or off. Five kernels, measured in paired runs (Node.js 22, a 4-CPU Linux machine,
  `backends.wasm` off against auto, with the fixed memory):
  - the fast catalogue method's field-grid sum per site (#897): `catalogue-fast` 5.06/5.18 CPU s against 3.30/3.30 (about 1.5×);
  - the diffraction path's pre-integrated per-tap sum (#898): `quality-capture` 8.06/8.00 against 6.10/6.30 (1.3×),
    `bokeh-view` 9.59/9.09 against 5.78/5.84 (1.6×); figure views with diffraction measure no change;
  - a radiance scene's sites through the combined kernels, as under mixed light (#903): `mixed-light` 16.13/15.61 against
    12.48/12.52 (1.3×);
  - the defocus disc by runs (#903; a capture's disc over 64 sites, the view's regrouped disc and a view's large disc):
    `dof-near-s1` 4.79/4.94/4.78/4.62 against 4.40/4.33/4.43/4.08 (about 1.1×);
  - the GPU display view's float64 host finishing (#902; the portable logarithm, exponential, power and cosine, the seeded noise
    draw, the clipped-normal centre and the sRGB encode, ported operation for operation): a 2028 × 1352 view's finishing 4.9 to
    3.9 CPU s with mid-tones, 10.3 to 7.7 CPU s with a fifth of the pixels at the clip edges (the same 8,225,568 values); on
    an Apple M5 Pro, 2.63 to 2.03 CPU s and 6.19 to 5.11 CPU s. The WebGPU stage times on that Mac are unchanged from 2.31.0
    (`docs/RELEASE_2_32_0.md`, "On the maintainer's Mac"). A GPU view now reports the finishing's decision as `diagnostics.kernels`.
- **Speed without WebAssembly, the same bytes (#950, #951, #900, #899, #947).** Paired runs of `scripts/profile-user-paths.mjs`:
  - the display view's camera rotation prepares each instant's rotation once and computes on plain numbers (#950): `motion-yaw`
    about 22 % less CPU time, `rolling-yaw` about 12 %;
  - the coupled rendering's chain quadrature forms each node's channels once per outer node (#951): `dr-recover-push` about 4.5 %;
  - the exact catalogue resolver keeps its brackets and blend buffers (#900): `catalogue-768-exact` about 14 %;
  - the pre-integrated fill keeps each window column's last lattice row (#899): `quality-capture` about 9 %, `frame-768` 1 to 4 %.
    The views' `sceneLookups` count falls (dof-near-s1 198,096 → 187,912);
  - the direct path reads each material's channel signal from a table (#947), on exact requests with the four-spot filter;
  - the PNG encoder's compressor skips hash-chain entries whose first three bytes differ (#901): its deflate of a 3072 × 2048
    dead-leaves frame 1.56 to 1.45 CPU s; the `png-export` case (capture and export) stays within its run-to-run noise. The JPEG
    encoder's transform is unchanged: an unrolled form measured slower (0.70 to 0.78 CPU s).
- **Framing by catalogue id without the lens record check (#945).** `calculateChartFramingById` and
  `calculateSubjectDistanceForFramingById` give the full functions' results for a thin lens, a sensor profile or a catalogue id,
  and refuse `catalogue.record`, `.values` and `.bokeh` naming the full function. A bundle of the two is 11,705 B gzip against the
  full functions' 12,705 B. Two new root exports.
- **A profile script (#896).** `scripts/profile-user-paths.mjs` runs 22 user paths (captures, views, exports, layered, spectral),
  one Node.js process per case, and reports CPU and elapsed seconds and each render's counts; `--cpu-prof` writes a CPU profile
  per case. Repository only; CI runs its `--quick` form.
- **CI: the whole suite once per pull request (#956).** A pull request runs the suite once, under coverage on the primary
  leg; the other Node.js lines run the package part and a smoke list (`.github/line-smoke.mjs`). Pushes to `main` run every
  line's four full parts, and `publish.yml` requires them on the tree it publishes. Repository only.
- **CI: a test-only fix after a failed run reruns only what it fixed (#955).** `.github/test-only-fix.mjs` decides, from the
  earlier run and the change, whether a commit that changes only test files can take the earlier run's passed work: its targets
  run, the coverage shards that hold one rerun and the others reuse the earlier blob reports, and the thresholds still hold on
  the whole suite (`docs/DEVELOPERS.md`). Repository only.
- **A worker-split measurement (#954).** `scripts/measure-worker-split.mjs` renders a profile case in N bands of rows across N
  Node.js worker threads through the engine's region option, copying or (`--move`) transferring each band's samples, and records
  wall and CPU seconds, each worker's module load, setup and render, and the post-to-receipt time. Repository only; CI runs its
  `--quick` form. Results: `docs/benchmarks/worker-split-2.32.0.md`.
- **Fixes, each with a test that fails without it (continued):**
  - *Published declarations without the DOM lib (#960).* The kernel kit typed its module's exports with the `WebAssembly`
    namespace, which only the DOM lib declares, and the type reached `dist/kernels/kernel-kit.d.ts`; a consumer compiling with lib
    es2022 alone failed with "Cannot find namespace 'WebAssembly'". The exports are now typed by the members the kit reads. Not
    in a published version (since #897).
  - *Scene-illuminant white balance (#942).* The white was integrated from the illuminant at 1 nm through the 3 × 3 camera matrix
    while the capture integrates at its spectral step; at the default 20 nm a neutral came out 0.6 % low in blue, up to 2 code
    values of warm cast in sRGB-8. The white is now the capture's own channel response to the illuminant, measured without
    `lens.filter` (a spectral filter keeps its colour).
  - *A slow exact finite scan (#957).* Results past 65,536 object visits kept the visited objects in a `WeakSet`, whose cost grew
    faster than the tree: a 2 × 2 capture with 400,000 scene queries took 112 to 129 s in the scan. A `Set` takes 13.8 s.
  - *Growing the kernel kit's memory slowed all JavaScript (#958).* `memory.grow` detaches the memory's old buffer, and in V8 the
    first detached `ArrayBuffer` of a realm slows every later typed-array access: about 20 % on the whole render (`dof-near-s1` with
    WebAssembly off 4.4–4.8 to 5.4–5.5 CPU s after one unrelated buffer was transferred). The kit's module has one fixed 32 MiB
    memory and no `memory.grow`; inputs that do not fit take the JavaScript loop. Transferring a buffer to or from a worker
    detaches it the same way (an application's concern; see #954's record).

### Output and behavior changes (migration)

- **Default captures move by a few code values (#942).** Every capture, display view and ideal reference with the default
  `"scene-illuminant"` white balance changes: neutrals now develop with equal channels at every spectral step (0.8 reflectance
  rendered 189, 188, 187 in sRGB-8 before, equal channels now). The x64 and arm64 hash locks are re-recorded. The DNG white
  read-back at 20 nm is 6445.5 K (6497.7 K at 5 nm, as before).
- **Exact catalogue requests with the anti-aliasing filter (#907).** Each filter spot gets its own grid kernel, blended at the
  spot's point, instead of the exact method. Such requests report `applied["lens.catalogue"]` true, and their electrons move by at
  most 4.23e-5 of the peak (one kernel for every spot measured 1.54e-3): in a 96 × 64 region of PV 50 1.8 at f/1.8, 34 of 18,432
  8-bit samples moved by one code. That region takes 1.8 CPU s against 7.9.
- **New result field (#948).** `diagnostics.kernels` on captures and display view renders. A display view rendered on the GPU
  reports the host finishing's kernel (#902); a view whose regrouped or large disc ran in the kit reports `"wasm-simd128"` (#903).
- **Hash locks of work counts (#899).** The `sceneLookups` of dof-near-s1 and dof-near-s4 are re-recorded (samples unchanged).

### Sizes

The capture worker's rows grew; the maintainer accepted the measured rows as the limits
(`docs/RELEASE_2_32_0.md`, "Sizes"). Fast worker 340,355 B (2.31.0's limit 338,641 B), on demand 52,344 B, exact grid
1,998 B, the new kernels row 9,022 B (loaded only on a path with a kernel), the display view added to a capture bundle 18,650 B.
- **Refusal text.** An unknown field of a sensor profile record is refused as `sensor.profile has unknown field "x".` (was
  `Unknown sensor.profile field: x.`), as the other record parsers refuse it.

## 2.31.0 — published December 14, 2026

A minor release: refusals that name the caller's option in place of late failures, for camera presets and Auto ISO, settings,
light and scene levels, spectral steps, camera rotation, projection lenses, `lens.psf` and `lens.vignetting` (#879, #880,
#885, #886, #891, #895, #906, #908, #909, #828); one spectral node per subinterval at steps of 400/N nm (#892); the catalogue lens's field grid on exact requests with kink lines and an edge check,
the fast method with the anti-aliasing filter and a 10-cell grid for fisheye lenses (#825, #826, #839, #855, #874, #905); a
capture's whole `lens.catalogue` in the pixel query and the framing functions, and stricter lens records (#838, #842, #854, #867,
#868, #882, #883, #884); layered captures back to 2.29.0's CPU time and large blurs read in bands (#848, #888), layered preset
fixes (#830 to #834, #876, #878, #881), a region estimate by content (#843) and clearer layered refusals (#841, #889); portable
powers (#829, #861 to #863); GPU allocation errors (#836, #887); bundles (#658, #844); and the documentation site's tables, text
weight, search page and local preview (#835, #846, #847, #849 to #853, #859, #860, #864, #865, #869, #875, #912, #935, #936); and the fixes of
the release review: refusals by name for hostile or out-of-range input, requests read once, the layered digest and texts (#913 to
#933). It is minor because it
changes some outputs, refusals and result types (listed first below) and adds 2 root exports (2,149 → 2,151; runtime exports
737 → 738) and result fields; no root export is removed and none changes kind. See the
[2.31.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_31_0.md).

### Output and behavior changes (migration)

Each item is described in its entry below.

- **Steps of 400/N nm use N spectral nodes (#892).** When `sensor.spectralStepNanometers` equals 400/N and is not exact in
  binary, or is 1 or 2 ulp above 400/N, some of the N subintervals were split in two: 1.6 nm used 499 nodes per channel instead of
  250, and 3.2 nm 207 instead of 125. Every step now has ⌈400/step⌉ nodes. Output changes for the 176 steps equal to 400/N that ran
  before (1.6 nm and 3.2 nm are the only ones that are multiples of 0.001 nm), and for the steps 1 or 2 ulp above 400/N (for
  example 1.6000000000000003 or 44.44444444444445, reached only by arithmetic): for the ideal reference of a uniform gray, 0 16-bit
  codes below 2 nm, at most 3 below 20 nm and at most 29 (of about 41,740) at 44.4 nm. Accuracy against a 1 nm step is not better
  or worse on the whole. Integer steps, the default steps and every other step that was not split give the same bytes.
- **Spectral steps that were refused now run (#891).** 39 of the 100 integer steps and 191 of the 397 subinterval counts were
  refused with "Requested wavelength range must remain inside the usable spectral-response range"; every step from 1 to 100 nm
  now runs. Steps that ran before give the same bytes.
- **The spectral query bound counts the nodes used (#895).** The refusal "These options need ... scene queries per site" counted
  ⌈400/step⌉ + 1 spectral nodes and printed that count; it now takes ⌈400/step⌉, the nodes the quadrature uses. Requests whose
  real count is at most 100,000 queries per site, refused before (at 20 nm, real counts from 95,239 to 100,000), now render, and
  the printed factors are one node lower. No working request and no digest moves.
- **Scenes that meter above 0 and below 1e-290 cd/m² are refused (#885).** After the first meter reading, and after the
  flash's second, a metered luminance above 0 and below 1e-290 cd/m² is refused with InvalidConfigurationError: "The scene's
  metered luminance (<L> cd/m²) is below 1e-290 cd/m²: raise illuminanceLux or the lights of illumination, or the scene's
  reflectance; a reflectance of 0 renders black in manual mode with a fixed ISO." (with ", through lens.filter" and ", or lessen
  lens.filter" when a filter is in the path). Uniform scenes of about 6.8e-300 to 1e-290 cd/m², which rendered (one request, at reflectance 1e-303 with f/16 and 1/8000 s,
  failed late), are now refused
  (reflectance 1e-295 to 1e-303 at the default light, luminance 6.8e-292 to 6.8e-300); below them, at reflectance 1e-305 to
  1e-315, 13 of 15 requests failed late (two at 1e-305 rendered) and all are now refused. The least flash #828 accepts is refused
  on reflectance 1e-40 (it rendered) and 1e-45 (it failed late); a point of 1e-80 cd is refused on reflectance 1e-190 and 1e-200
  (rendered) and 1e-210 (failed late). The check is on any scene's metered mean, not only a uniform one: a caller
  `radiance-function` scene returning 1e-300 or 1e-295 rendered on 2.30.0 in manual mode, program mode and manual mode with Auto
  ISO, and is refused. For a `radiance-function` scene the text reads "raise the scene's radiance; a radiance of 0 renders black
  ..." (#921, below). A luminance of 0
  (a black scene) is not refused.
- **A scene that meters 0 cd/m² in an automatic mode or with Auto ISO (#909)** is refused with 'The scene meters 0 cd/m², so
  exposure.mode "program" with exposure.iso "auto" has nothing to set the exposure from: raise illuminanceLux, the lights of
  illumination or the scene's reflectance, or use exposure.mode "manual" with a fixed exposure.iso, which renders black.' (the mode
  and the Auto ISO clause as requested). It read "Exposure could not be resolved (blocked); the scene may have no signal." For a
  `radiance-function` scene it says "raise the scene's radiance" in place of the light and the reflectance, which do not change
  its reading (#921).
- **Caller camera presets: ranges checked when the request is read (#879, #906).** A caller camera preset is refused by the
  field's name when its shortest shutter is below 1 ns ("camera.body.exposure.shutter.durationSecondsRange.value.minimum must be at
  least 1e-9 s."), its longest shutter above 1e12 s ("... .maximum must be at most 1e12 s."), its widest f-number below f/0.5, its
  narrowest above f/1000, `lens.matchedReference.transmission` outside 0 to 1, or its ISO range outside 1 to 1e9
  ("camera.body.exposure.iso.range.value.minimum must be at least 1." / "camera.body.exposure.iso.range.value.maximum must be at
  most 1e9."). Before, such presets passed validation; with a close flash a shutter from about 1e-15 s failed after validation,
  and without lights from 1e-310 s.
- **Caller camera presets must offer the capture's exposure reference, ISO 100, f/8 and 1/125 s (#906).** Refused at the request
  in every exposure mode: "camera.body.exposure.iso must offer ISO 100, the capture's exposure reference.", "camera.lens.exposure.
  aperture must offer f/8, the capture's exposure reference." and "camera.body.exposure.shutter must offer 1/125 s (0.008 s), the
  capture's exposure reference." An ISO the preset offers that its ISO, signal-chain and readout profiles do not resolve is refused
  with "camera.body.exposure.iso offers ISO <n>, which camera.body.iso, camera.body.signalChain and camera.body.readout do not
  resolve: ..." Before, these presets failed after validation or were refused by a setting the request did not give. Auto ISO
  requests on a preset whose lowest ISO is 1 are refused by name.
- **Fixed settings outside the camera's range are refused by their option (#886).** A fixed `lens.fNumber`,
  `exposure.shutterSeconds` or `exposure.iso` outside the camera's range reads, for example, "lens.fNumber 2.8 is outside the
  camera's lens range f/4–f/16.", "exposure.shutterSeconds 60 is outside the body's shutter range, 0.000125 s to 30 s." or
  "exposure.iso 50 is outside the body's ISO range, ISO 100 to 25600.", and a value off a discrete grid "... is not one of the
  camera's settings: <list>." The class is InvalidConfigurationError (it was InvalidScientificInputError, with the resolvers'
  field names and no range). `lens.focalLengthMm` outside the camera's own lens and `lens.projection` are refused by name, and
  `calculateSensorFigures` names its own `iso` option. No request that rendered changes.
- **Camera rotation past 90° (#908, #929).** A rotation that turns part of the frame to or past 90° from where the exposure
  started, at one of the capture's sampled instants, is refused with InvalidConfigurationError: "motion.angularVelocityRadPerSec or
  motion.handheld turns part of the frame to or past 90° from where the exposure started at one of its sampled instants
  (sensor.temporalSampleCount): lower the rotation or exposure.shutterSeconds." The sampled instants are the temporal midpoints
  (i + 1/2)/N of the exposure, per row under a rolling shutter, so a turn to or past 90° between them renders: a turn of exactly
  90° over the exposure renders, with 8 samples the refusal starts between 95° and 97°, and a yaw of 92.7° over 30 s renders with
  the default samples and is refused with `sensor.temporalSampleCount: 64`. Each instant read sees the scene plane, so those
  renders are correct; the text states the sampled instants since #929. Before, such a rotation failed with
  InvalidScientificInputError ("Inverse camera rotation maps ..." or a `lens.defocus` text). The layered display view and
  prepared render refuse it the same way, and so do `simulateDisplayView` and a prepared view's `render()` with
  `lens.projection` when the ray at a corner the view reads points toward the scene at the exposure's start and not at a later
  instant (before, they read "simulateDisplayView with
  lens.projection, camera rotation reads the scene through the lens ... its ray does not point toward the scene plane."). In a
  capture with rotation, "Planar scene query does not point toward the scene plane." and "lens.defocus: a lattice point's ray does
  not point toward the scene plane." become the same text.
- **A projection lens whose field ends inside the frame (#908).** A capture or build-up with a non-rectilinear `lens.projection`
  (not a catalogue fisheye; not the display view, the ideal reference or a layered scene) checks the corner sites it renders
  (each site center plus each query offset, widened by `lens.psf`'s farthest kernel tap and by `lens.diffraction`'s kernel radius;
  with `output.region`, the corners of the region's native rectangle) before rendering. Where the ray points away from the scene,
  or the point is outside the lens's image circle or equirectangular domain, the request is refused with
  "lens.projection: A ray does not point toward the scene plane." (or the lens's own image-circle or domain text) and " The frame
  reaches past what this lens projects onto the scene plane: use a longer lens.focalLengthMm or a smaller frame."; with
  `lens.distortion` both options are named. Before, these requests failed with "Planar scene query does not point toward the scene
  plane.", an InvalidScientificInputError for the image circle or the domain, a `lens.defocus` text, "subjectDistanceM must be a
  finite number greater than zero." or "needs at least one part". No request that rendered is refused (probed on 246 requests,
  and 42 with `output.region`).
- **`lens.defocus` with a projection lens (#908).** The disc's field variation is evaluated on a 9 × 9 grid over the frame's
  edges. Where that grid passes a projection lens's field (its ray points away from the scene, or it leaves the image circle or
  the equirectangular domain), the request is refused with "lens.defocus with lens.projection: the frame's edge passes the lens's
  field, and the disc's field variation is evaluated on the frame's edges. Use a longer lens.focalLengthMm or a smaller frame."
  Before, it failed with InvalidScientificInputError "subjectDistanceM must be a finite number greater than zero." or the
  projection's own text (for example a 1 mm equidistant fisheye on 8 × 8 sites of 224 to 245 µm at focus 3 m). Requests that rendered render
  with the same field variation, bit for bit. Rendering this band is #911.
- **`lens.vignetting` and `lens.psf` are checked when the request is read (#908, #919, #928, #920, #931).** A `lens.vignetting`
  profile without coefficients, with wrong types, a negative radius or a throughput reaching zero is refused with
  "lens.vignetting: " and the profile's message; it failed later with "Radial throughput requires a declared profile and
  coefficients." or "profile.coefficients must be an object.". A field other than `normalizationRadiusMm`,
  `maximumNormalizedRadius` and `coefficients`, a `kind` among them, and a coefficient other than `r2`, `r4` and `r6` are refused
  by name ("Unknown lens.vignetting field: foo.", "Unknown lens.vignetting.coefficients field: r8."); they were ignored, so a
  `kind` with coefficients rendered (#928). The profile and `lens.psf` are read once, as plain-data copies, when the request is
  read; a value that changed after its check (an accessor) could reach the render (#928, #920). A malformed `lens.psf` profile is
  refused with "lens.psf: " and the parser's message (it failed with a TypeError or the parser's text without the option);
  with `lens.defocus`, `lens.diffraction` or `lens.pupilSampling`, in a layered scene or in the display view the request keeps
  that refusal whatever the profile is. The rest of `lens.psf.configuration` is checked too (#931): unknown fields of the
  configuration and of its `psf`, the spatial model's kind and limitation (`spatialModel` null or missing included), its
  evidence, the wavelength basis ("vacuum") and its evidence, and the kernels' taps at a finite distance are refused under their
  `lens.psf.configuration` path; they failed in the calculation without naming `lens.psf` ("PSF execution requires explicit
  pre-PSF light ...", "calculateSensorPsfIrradianceQuadrature input has unknown field ...", "Invalid native scene binding.",
  "sourcePointNativeSensorMm.x must be finite." and others). An unknown field inside `spatialModel` or `psfWavelengthBasis` is
  still ignored. A `lens.psf` profile whose field grid
  does not cover the sites the capture reads (the corner sites of the frame, or of `output.region`'s native rectangle, plus each
  query offset, and the point read nearest the axis) is refused with "lens.psf: " and the resolver's message, followed, for a
  field-axis failure, by " The profile's field grid must cover the frame's sites (to <x> mm by <y> mm from the axis)."; it failed
  in the calculation with "fieldPointMm.x lies outside the declared PSF profile grid; extrapolation is not permitted." or the
  rotational form. The field grid of a catalogue lens's built profile is not checked, nor in the ideal reference, which refuses a
  malformed profile the same way. A caller `lens.vignetting` must cover the points the capture reads (#919): the outer sites,
  their query offsets and `lens.psf`'s or `lens.diffraction`'s taps, in any projection, in the capture and the build-up; a
  profile short of them is refused with "lens.vignetting covers R mm from the axis (normalizationRadiusMm ×
  maximumNormalizedRadius), and the capture reads the lens r mm from the axis: extend the profile, or narrow the frame
  (output.width, output.height, sensor.pixelPitchMicrometers or output.region)." In a layered scene and the layered display
  view, whose lattice reads the lens further out (its kernels' reach beyond the frame), the same text refuses the first point
  read outside the profile, when the lattice is filled; with a caller fisheye such a profile is refused by `lens.vignetting`,
  where the 75° fisheye text refused it. Before, these requests failed with "imagePointMm lies outside the illumination
  vignetting profile maximumNormalizedRadius." (InvalidScientificInputError); the bug was also in 2.30.0. The single-plane
  display view keeps its own refusal, and the ideal reference does not apply the profile. Every request that rendered renders,
  except one with a `lens.vignetting` field or coefficient other than those named above (#928). Migration: remove the other
  fields; extend a short profile or narrow the frame.
- **A catalogue fisheye past 90° of rotation (#908).** A point outside the lens's image circle sees no scene at every instant,
  as for a still camera; before, its ray turned with the camera and, past 90°, read the scene. Values change at and near the
  edge of the image circle (sites within the PSF's reach of it) in the display view, its rolling-shutter form and the
  rolling-shutter fast capture; before 90° nothing changes. Captures and the build-up that failed with "Defocus query
  is off the sensor site lattice; the image-space convolution does not apply." now render (PV 8 3.5 Fisheye Pro on 60 × 40 sites
  of 600 µm at yaw 0.1 rad/s over 30 s; PV 15 2.8 Fisheye Pro from 17 s at 0.1 rad/s).
- **Light levels (#828, #880, #879).** The flash's `luxSeconds × distanceM²` is held to 1e9 cd·s, the `candelaSeconds` limit. A
  point source's intensity in both forms, the flash's output in every form, its `powerFraction` and each blend source's
  `illuminanceLux` are at least 1e-80; values below it are refused with InvalidConfigurationError naming the option (1e-300 cd,
  which rendered, and 1e-320 cd and 1e-320 lux, which failed after validation). The range refusals of `illumination` read
  '... must be positive, up to <max>, and at least 1e-80.' (they ended at '<max>.'). `illumination.sources[i].illuminanceLux` is
  refused by name and replaces 'Illuminance must be a positive number of lux up to 1e7.' A point's or the flash's `heightM` outside
  1 mm to 10 km is refused with '... heightM must be at least 1 mm, up to 10 km.' (below 1 mm it read '... must be at least 1 mm.',
  above 1e4 '... must be positive, up to 10000.'). A top-level `illuminanceLux` below 1e-80 is refused with "illuminanceLux must be at
  least 1e-80 lux." (1e-320 failed after validation; 1e-300 rendered). With `illumination` the capture declares its sensor's linear
  response up to 1e15 W per pixel (1 W without), so a light close to the plane renders overexposed where it failed after validation
  with a message about the sensor's operating range.
- **Catalogue lenses on exact requests (#855, #874).** Where the field-grid method runs on an exact request (`lens.catalogue`
  `fast: true` with an export, or `fast: false`), its grid has at least 20 cells per field interval (10 from 2.22.0 to 2.30.0) and a
  0.025-site step, with a grid line at each kink of the kernels, and an edge check sends a grid whose edge difference is over its
  tolerance (1e-3) to the exact chain. Outputs of those requests change. The 2.30.0 advice to set `fast: false` above a
  `lateralColorFraction` of 0.0008 no longer applies. Re-recorded: the `assumptions` digests of PV 24 1.8 fast and PV 100 2.8
  Macro Pro close in `test/lens-catalogue-optics-pins.test.ts`.
- **PV 8 3.5 Fisheye Pro on fast requests (#839).** A lens with the fisheye projection, by id or by record, gets 10 grid cells per
  field interval on fast requests (it had 4 unless its id was listed): its fast frames take a 41 × 41 grid in place of 17 × 17;
  7.6 to 11.3 % of sRGB 16-bit codes differ, by at most 593, at 1.05 to 1.10 times the time (Siemens star, f/3.5, 192 × 128 to
  768 × 512). Re-recorded in `test/lens-catalogue-optics-pins.test.ts`: the `samples` and `codes` of "PV 8 3.5 Fisheye Pro fast,
  chart size", and the `assumptions` digests of PV 24 1.8 fast and PV 100 2.8 Macro Pro close a second time (the
  `fast.lens.catalogue` explanation reads "10 for a fisheye").
- **Catalogue lenses with the anti-aliasing filter (#825, #826).** In 2.31.0 only fast requests change: with
  `sensor.antiAliasing`, `lens.catalogue` takes the fast method, with the filter's spots as query offsets (it took the exact
  method); an exact request with the filter keeps the exact method. `lens.catalogue.flare` is accepted with the filter, and the
  veil's refusal names `sensor.pixelAperture` only. `test/fast-flag-convention.test.ts`'s catalogue request now reports
  `lens.catalogue` true.
- **Lens records and `lens.catalogue` (#838, #842, #867, #868, #882, #883, #884).**
  - `parseGenericLensRecord` reads own enumerable fields only: a record whose fields are inherited or not enumerable is refused
    with "<path>.<field> is required." in `parseGenericLensRecord`, `resolveGenericLens({ record })`,
    `resolveGenericLensFromRecord`, `simulateGenericLensFocusError`, `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` and
    the framing functions, as a capture refuses it (#882).
  - `parseGenericLensRecord` returns a frozen plain-data copy of the record it checked, read once, in place of the caller's object
    (`parseGenericLensRecord(r) !== r`). A record whose getters or Proxy gave the check and the resolution different values now
    resolves the checked value; `resolveGenericLens({ record })`, `resolveGenericLensFromRecord` and the framing functions resolve
    the copy. Refusal texts are unchanged (#842).
  - An own `"__proto__"` key (as `JSON.parse` makes it) is refused as an unknown field in `lens.catalogue.record` (at the top and
    in `values`, `bokeh` and `bokeh.blades`: `lens.catalogue.record has unknown field "__proto__".` and likewise), in
    `lens.catalogue.values`, `.bokeh` and `.bokeh.blades`, and in `resolveGenericLens`'s `values`, `bokeh` and `bokeh.blades`
    (`resolveGenericLens.values has unknown field "__proto__".` and likewise). Before, the capture accepted such a record and could
    read a missing field through the key (#868).
  - An unknown catalogue id is refused under the caller's option: "lens.catalogue must be a generic lens catalogue id
    (GENERIC_LENS_IDS), for example ...", and likewise `lens.catalogue.kind`, the framing functions' `catalogue` and
    `catalogue.kind`; they read "lensId must be ..." (#883).
  - The pixel query `calculateLayeredChartSurfaceAtPixelWithCatalogueLens`: an unknown field reads "Unknown lens.catalogue field:
    <key>." (was 'lens.catalogue has unknown field "<key>".'); kind with record "lens.catalogue takes kind or record, not both.";
    a missing or non-string kind "lens.catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS)." (both read "Give exactly
    one lens: a catalogue id or a record." or the lensId text) (#838).
  - The framing functions: `catalogue` with both kind and record reads `catalogue takes kind or record, not both.`; with neither,
    or a kind that is not a string, `catalogue.kind must be a catalogue lens id (GENERIC_LENS_IDS).`; an array `catalogue must be
    an object.` (they read `Give exactly one lens: a catalogue id or a record.` or the lensId text). `catalogue.values.ghostFraction`
    other than the lens's own is refused, as in a capture (#884).
  - `calculateLateralColorFringe` and `createGenericLensCorrectionProfile` without `lensId` are refused with "lensId must be a
    generic lens catalogue id (GENERIC_LENS_IDS), for example "pv-50-1.2-pro" or "pv-50-1.8"." in place of "Give exactly one lens:
    a catalogue id or a record." (#867).
- **`PreparedDisplayView.focusMask()` takes only its own options (#840):** `width`, `height`, `region` and
  `circleOfConfusionMm`. `samplesPerAxis` and `format`, which were checked and ignored, and any other key are refused with
  "Unknown focusMask field: <key>.", and the refusals name `focusMask.width`, `focusMask.region.x` and so on in place of `view.*`.
  The render's view texts are unchanged.
- **Layered scenes.**
  - Every layered scene's `scene.sourceSha256` changes once: it is taken from the resolved scene, not the caller's object, so the
    preset's derived `depthLabelText`, `starCenter` and `uncappedLuminousIntensityCandela`, defaults written out, and the key order
    and label of the lights' spectrum no longer change it, and `spectrum: null` is CIE A as an omitted spectrum is (it threw a
    TypeError) (#833). A tabulated spectrum (a card's or the back plane's reflectance, a point light's caller spectrum) and a
    daylight point light's spectrum enter the digest as their (wavelength, value) pairs, as for a flat chart, so scenes whose
    spectra differ only between whole nanometers get different digests; a function spectrum enters as its values at 1 nm (#922;
    #833's resolved form gave such scenes one digest, and 2.30.0 two). This is the digest's final form in 2.31.0.
  - `calculateLayeredChartPresetFocusLimit` returns `minimumFocusDistanceM` with `depthRange: null` and `refusal: { message,
    details }` when the given `focusDistanceM` is one the preset refuses (it threw) (#834), and throws the preset's refusal when its
    answer is a focus distance the preset refuses, also when `focusDistanceM` is given (it returned that answer) (#881).
  - The preset holds its back plane lights at `LAYERED_CHART_LIMITS.maximumCandela` (1e7 cd, back planes beyond about 14,142 m)
    and reports `uncappedLuminousIntensityCandela`; card `centerU` and `centerV` are accepted within ±10 (±4 before) (#830).
  - The star is sized to the card's shorter side where it would reach the border or the label's plate, the one-card preset at the
    default aspect included (#831).
  - Depth labels under 1 m gain tenths, then hundredths, of a millimeter where two labeled cards would print the same text, with
    the default spacing too. With a 50 mm lens: macro with 3 or more cards, in a narrow window of focus distances near every half
    millimeter from 51 mm up to 1 m (a share of about 2 mm / (focus distance + 2 mm): 3.8 % at 51 mm, 0.2 % at 1 m); macro with 2
    cards at focus distances that are a tie at a half millimeter (499.5 mm); large with 9 cards in parts of 98.7 mm to 110.1 mm;
    tabletop never. Labels that did not repeat are unchanged (#832).
  - Depth labels from 1 m gain a fourth and a fifth decimal where two labeled cards would still print the same text at three (a
    caller's scene and the preset), with the default spacing too: macro from 3 cards, in the same windows from 1 m (1.5005 m
    printed "1.500 m|1.500 m|1.501 m", now "1.4995 m|1.5005 m|1.5015 m"); macro with 2 cards only at focus distances that are a
    tie at a half millimeter (1.0355 m printed "1.036 m|1.036 m", now "1.0355 m|1.0365 m"). Labels that did not repeat are
    unchanged (#878).
  - The preset refuses labels that still repeat at hundredths of a millimeter, in either unit: with `spacing`, naming
    `spacing.firstStepM` (new from 1 m: steps under 0.01 mm); without `spacing`, naming `focusDistanceM` (a focus distance far
    smaller than the scale's first step) (#832, #878).
  - `resolveLayeredChartPreset` without `spacing` refuses a `focusDistanceM` whose back plane would be beyond 1e6 m (1e6 m less
    2.5 mm for macro with 1 card to 5.2 m for large with 9 cards, up to 1e6 m); it returned a scene that every render and depth
    calculation refused. `calculateLayeredChartPresetFocusLimit` reports the same refusal for a given `focusDistanceM` (#876).
  - The layered fisheye refusal names its cause: where the camera's motion turns a frame that is within 75° at the start of the
    exposure past it, the message gives both angles and suggests less camera motion or a shorter exposure first; an
    equirectangular projection is "a non-rectilinear lens" (#841). For a moving camera the check also reads the start of the
    exposure (t = 0), so a frame at or past 75° at the start is refused even where every sampled instant is inside; the release
    review found no request where this differs from 2.30.0. A `lens.catalogue` fisheye's refusal suggests "a lens with a longer
    focal length or less defocus", in place of a longer focal length or a smaller frame, which a catalogue lens cannot take
    (#889).
  - The preset's three refusals without `spacing` (the nearest card within the focal length, the back plane beyond 1e6 m, two
    depth labels alike) offer "or use a smaller scale" for tabletop and large only; for macro, the smallest scale, they end at the
    focus option ("focus farther." or "focus closer.") (#932).
  - The layered pixel queries (`calculateLayeredChartSurfaceAtPixel` and its catalogue form) refuse `subjectDistanceM` or
    `lens.focusDistanceM` above 1e7 m, and any value that is not a positive finite number, with "<option> must be a positive
    finite number, at most 1e7." (the capture's text, #923); near the double limit they failed with a raw non-finite result
    error. They check `sensor.pixelPitchMicrometers` as the capture does (a positive finite number, then 0.5 to 1000 µm, with its
    texts), the catalogue form before the lens is resolved, where a pitch near 0 failed with a raw crop-factor error (#925,
    #924). Migration: a distance above 1e7 m or a pitch outside 0.5 to 1000 µm is refused, as the capture refuses it.
  - A point light's `position.heightM` is read once, checked and used; a getter that changed after the check passed NaN or a
    string to the render (#918).
  - A display-view region of a layered scene is estimated by the card edges it holds, not by its share of the frame, so a region
    away from the blurred edges renders where the whole view is refused (#843).
  - `diagnostics.providerEvaluationCount` of a layered capture moves with the surface tile fills (#888): on #848's request
    115,725,568 before the band order, 9,917,696 after, and it grows with the number of node chunks.
- **Exposure fusion (#829, #862).** `createExposureFusionTask`'s contrast, saturation and well-exposedness powers are exact for
  the exponents 0, 1 and 2 and use `portablePow` for every other exponent, so the result is the same on every supported Node
  version. For other exponents the weights' float64 values can change in the last bit; the weights are stored as 32-bit floats,
  and in the test fixtures (exponents 3/5/16, 0.5 and 1.25/0.75/2.5) no fused output bit moved on Node 22.23.5 and Node 24.22.3.
  A `wellExposednessSigma` below 1e-150 is refused at validation: "wellExposednessSigma must be a finite number in [1e-150, 10]."
  2.30.0 failed late below about 1.5e-162 and completed between there and 1e-150.
- **Integer powers (#861).** Results through the powers listed under "Portable powers" below can differ from 2.30.0 in the last
  bits, and by more where terms cancel or a fit is ill-conditioned. Re-recorded: the `lens.catalogue.character` assumption digest
  of one program-line lock, and the internals digests of the catalogue-768 and catalogue-corrected figure locks.
- **Texts of the ND filter presets and two catalogue lenses (#846).** The evidence note of the `generic-nd-<n>-stop` filter
  presets reads "Idealized: transmittance exactly 2^-<n> by the definition of a <n>-stop filter; not measured, not modelled on any
  product." (it had "(owner decision 2026-11-09)" before the semicolon), and it reaches a capture's provenance with the filter.
  The `note` of `pv-50-1.8` reads "A simple, well-corrected normal design: quite good for its set." and that of `pv-600-6.3`
  "Soft at the edges and wide open." (each ended with "(owner's example)"). No other value changes.
- **`calculateCameraChannelResponse`'s nodes (#891).** Its `wavelengthsNm` are the midpoints of 380 + kΔ nm; for a step not exact
  in binary the capture's own nodes equal them to within 1.5e-11 nm (arithmetic). Its values are unchanged.
- **Auto ISO reads the ISO profile (#906).** A caller preset describes Auto ISO twice: `camera.body.exposure.iso.autoIso` and the
  ISO profile's `camera.body.iso.autoIso` (or, where the profile has a policy for the capture's mode, "native-still",
  `camera.body.iso.captureModePolicies[i].autoIso`). Auto ISO now needs both to be "supported"; a profile that states
  "unsupported" or "unknown" is refused with 'exposure.iso "auto" needs a body with Auto ISO; camera.body.iso.autoIso.availability
  is "unsupported".' or '... is "unknown".' (with the policy's path where one applies). The Auto ISO range is the body's ISO range intersected with the
  profile's `standardExposureIndexRange`: it narrows, never widens, and `exposure.autoIso.limits` outside it are refused by the
  existing limits text. A range that holds none of the body's settings is refused with
  "camera.body.iso.autoIso.standardExposureIndexRange (ISO 101 to 120) holds none of camera.body.exposure.iso's settings." In whole
  stops, where no whole stop lies inside the range, Auto ISO steps over every setting inside it (a profile Auto ISO of 120 to 180
  gives ISO 125 or 160). Migration: a caller preset whose ISO profile declares a narrower Auto ISO range, or no Auto ISO, now gets
  what it declares; before, Auto ISO used the whole `body.exposure.iso` range (a profile Auto ISO of 100 to 800 gave ISO 25600 in
  the dark, now 800; 150 to 900 gives ISO 200 to 800). With a continuous `body.exposure.iso` grid and a profile Auto ISO of 150 to 900, Auto ISO picks ISO 150, ISO
  900 or an ISO between them; a pick that is not one of the ISOs of the profile's discrete grid is refused by #906's text
  ("camera.body.exposure.iso offers ISO 150, which ... do not resolve"); before, such a preset rendered Auto ISO only when the
  pick was ISO 100 or 25600. A fixed ISO on the profile's grid renders on each of these presets, and the tier presets and the
  sensor profiles give the same results.
- **Release review fixes (#913 to #917, #920, #923, #924, #926, #927, #933).** Each was found by the release review of 2.31.0.
  - `subjectDistanceM` and `lens.focusDistanceM` are at most 1e7 m, the bound of the framing functions; above it, and for any
    value that is not positive and finite, the capture refuses with "subjectDistanceM must be a positive finite number, at most
    1e7." (likewise `lens.focusDistanceM`). Near the double limit they failed with an InvalidScientificResultError
    ("non-finite number at value.imageDistanceMm"; 1e300 rendered, 1e308 did not), older than 2.31.0 (#923). The framing
    functions' refusal of a value above 1e7 states the bound with the same text (#926). Migration: a distance above 1e7 m,
    which rendered, is refused; use at most 1e7 m.
  - `sensor.pixelPitchMicrometers` outside 0.5 to 1000 µm is refused by its own text, "sensor.pixelPitchMicrometers must be
    0.5-1000.", with `lens.catalogue` and `lens.prime` too; a tiny pitch with a catalogue lens failed in the lens's resolution
    with a raw "non-finite ... cropFactor35Mm" error (#924).
  - A caller camera preset whose lens range or shutter range leaves out an end of the program line (f/4, f/16, 1/2000 s,
    1.024 s) is refused in program mode by its fields: 'exposure.mode "program" needs camera.lens.exposure.aperture to offer f/4
    to f/16 and camera.body.exposure.shutter 1/2000 s to 1.024 s, the program line's ends; use another exposure.mode.' It failed
    in the resolver with an InvalidScientificInputError (#916; also in 2.30.0). Migration: use another `exposure.mode` with such
    a preset.
  - A fixed `exposure.iso` that is within 32 ulp of one of the camera's ISO settings but not equal to it is refused by
    `exposure.iso` with the camera's settings ("exposure.iso <n> is not one of the camera's settings: ..."); it was refused
    with the camera preset's text, which does not name `exposure.iso` and is false for a tier (#917).
  - A caller camera preset's profile refusals start with the option's path (`camera.body.exposure: ...`,
    `camera.body.readout[0].profile: ...`, `camera.lens.exposure: ...`) for each of its 13 profiles; they started with the
    parser's type name (`genericBodyExposureCapabilityProfile...`). The error's class is kept; the texts changed (#927).
  - A caller camera preset is read once, as a plain-data copy, when the request is read: a value that changed after its check
    (an accessor) could reach the resolvers: a shutter minimum that read 1/8000 s at #879's check and 1e-320 s later failed with
    "Exposure target residual must remain finite." A cyclic preset or `lens.psf` is refused by its parser with
    InvalidConfigurationError (#920; the preset also in 2.30.0).
  - A capture, a build-up or a refused request no longer freezes the objects of the caller's `lens.psf`, so the same object can
    be changed and passed again (#933; also in 2.30.0).
  - A cyclic or deeply nested `lens.catalogue` `record`, `values` or `bokeh` is refused by name (InvalidConfigurationError) in
    the capture, the framing functions and the catalogue pixel query; it gave a RangeError (#913; the framing functions and the
    pixel query since 2.31.0, the capture's cyclic case also in 2.30.0).
  - A caller callback (`onProgress`, a scene's `evaluate`) that throws `null` or `undefined` makes the request reject with that
    value again, not a TypeError (#915; since 2.31.0's rotation wrapper).
  - When the exact catalogue grid's code does not load, the capture rejects with ImageKernelExecutionError
    `quality-code-unavailable`, as documented, not the raw import error (#914; since 2.31.0).

### New API

- `fast.lens.catalogue`'s value reports `kinkLines`, `edgeDifference` and `tolerance` on an exact request's grid (#855).
- `LayeredChartPointLights.uncappedLuminousIntensityCandela` (optional, derived) (#830).
- `calculateLayeredChartPresetFocusLimit` returns `depthRange: LayeredChartPresetDepthRange | null` and an optional
  `refusal: { message, details: DistanceErrorDetails }` (#834).
- `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` and the framing functions take a capture's whole `lens.catalogue` as
  `catalogue` (#838, #884).
- `resolveGenericLensById` and `ResolveGenericLensByIdInput` (#854): a catalogue lens by id, with the same result as
  `resolveGenericLens({ lensId, ... })`, without the lens record check (a bundle that calls only it is 5,713 B gzip).

### Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) and the bundles of `test/framing-bundle.test.ts`,
`test/typical-processing-bundle.test.ts` and `test/calculation-bundles.test.ts` with rolldown 1.2.14, Node 24.22.3, gzip level 9,
on the tree with the release review's fixes; the 2.30.0 column is measured again on the tag `v2.30.0` with the same bundles. No
limit is raised. The fast-worker and layered limits were lowered to the rows measured before the release review (#844), and
stay there. Three rows are new, each limited at its size measured then: the exact catalogue grid (#855), an on-demand chunk
loaded only on exact catalogue requests and no longer counted in the fast worker, `resolveGenericLensById` (#854), and a bundle
of the layered preset's exports (#844).

| Row | 2.30.0 | 2.31.0 | Limit |
| --- | --- | --- | --- |
| fast worker | 338,893 B | **338,436 B** | 338,641 B (was 338,893 B) |
| exact catalogue grid (#855, new) | — | **1,765 B** | 1,765 B |
| on demand | 51,980 B | **51,970 B** | 51,980 B (#658's budget) |
| export kit | 10,395 B | **10,354 B** | 10,400 B |
| lens passes | 9,778 B | **9,784 B** | 10,200 B |
| false-color body; entry delta | 5,094 B; 374 B | **5,094 B; 374 B** | 5,100 B; 400 B |
| false-color noise | 3,572 B | **3,572 B** | 3,600 B |
| layered chunk | 22,788 B | **22,489 B** | 22,518 B (was 22,800 B) |
| layered preset | 2,737 B | **2,699 B** | 2,737 B |
| the layered preset's exports (#844, new) | 2,253 B | **2,825 B** | 2,835 B |
| layered GPU chunk | 8,301 B | **8,209 B** | 8,400 B |
| typical processing: body; entry delta | 17,891 B; 1,360 B | **17,893 B; 1,369 B** | 17,900 B; 1,400 B |
| `calculateProgramLine` | 14,500 B | **14,551 B** | 14,600 B |
| `calculateIdealLensDetailLimit`; `calculateDetailLimit` | 4,956 B; 10,292 B | **4,956 B; 9,947 B** | 5,000 B; 10,300 B |
| framing: thin lens; full | 5,930 B; 13,413 B | **4,243 B; 12,429 B** | 6,500 B; 13,500 B |
| `resolveGenericLensById` (#854, new) | — | **5,713 B** | 5,713 B |
| display view added to a capture bundle: minified; gzip | 45,333 B; 17,222 B | **45,333 B; 18,434 B** | 46,500 B; 18,550 B |

The display view's row is the difference of two bundles' eager gzip: it rose because the capture bundle alone shrank (264,297 B
→ 263,325 B) and the same bundle with the view grew (281,519 B → 281,759 B).

### Layered chart scenes

- **Layered captures and ideal references are back to 2.29.0's CPU time (#848).** 2.30.0 filled the layered sum in tiles of 8
  lattice points for every reader, and the capture and the reference, which read whole rows of a region, filled the surfaces'
  tiles again for each block. They keep the surface tiles' side again (32 still, 8 moving); the display view keeps 8. No value
  changes. Measured on the `large` preset focused at 0.633 m, 50 mm at f/2, with other work running on the machine (median render
  CPU s): a 96 × 72 region 49.3 on 2.29.0, 99.8 on 2.30.0, 49.2 and 47.5 with the fix; a 384 × 288 region 592.1, 1,384.1, 594.3 and
  608.7 (`docs/benchmarks/2026-12-10-layered-capture-region-2.29.0-2.30.0-2.31.0.json`).
- **Large blurs are read in bands (#888).** The layered sum read a surface point by point, so the surface tile store had to hold
  one point's whole defocus disc, and a larger disc was computed again for every lattice point. The sum now reads each surface in
  bands of 32 lattice rows for a row of points, or point by point where the store keeps every point's kernel but not the block's
  tiles, and a capture fills ahead the rows of S that its band will read where the
  store keeps the band's tiles of S. A 12 × 8 capture of a card in front of a back plane at 20 nm (one machine, 4 CPUs, load 5.5 to
  7.8): radius 300 sites 21.3 s → 1.8 to 2.1 s, radius 512 66.1 s → 4.8 to 5.1 s, radius 150 0.53 and 0.58 s; #848's 96 × 72
  request 33.5 s → 18.8 s. Outputs are the same bits. `test/layered-capture-sum-tiles.test.ts`: the pinned count of surface tiles
  filled with a 1 MiB store is 465 (464 in 2.30.0, 467 with bands only): blocks in which every point's kernel fits the store are
  read point by point again. Not changed: each row of S fills the tiles of its reach again when they are more than the store holds
  (`docs/LAYERED_SCENES.md`, "Caches").
- **A region's CPU estimate follows its content (#843).** A region is estimated by the card edges inside it, each widened by its
  card's blur band, plus a term per site. A 6 × 256 column through only the in-focus card (x = 180) at f/2 is estimated at
  13.6 s (2.30.0: 613 s, refused) and took 9.7 CPU s on a machine about 2.55 times slower than the fitted one; the 6 × 256 column
  at x = 0 is estimated at 1,175 s at f/2 and is still refused. On #807's frame a region's render took 0.20 to 1.64 times its estimate (31 renders of 30
  regions: 25 at f/8, the whole view among them, three at f/2 and two at f/2.8;
  `docs/benchmarks/2026-12-12-layered-region-estimate.json`).
- The preset items (#830 to #834, #876, #878, #881), the digest (#833) and the refusals (#841, #889) are listed under "Output and
  behavior changes". The preset chunk's loader keeps six items, the card overlay and five texts that load in the preset chunk:
  the `scene.layers`, `raw.expectedSignal`, `lens.defocus` and `fast.lens.catalogue.catsEye` texts, and the end of the shaped
  kernel's refusal; the texts are unchanged and no output changes (#844).

### Catalogue lenses

- **Exact requests (#855, #874).** Before 2.31.0 the 10-cell exact grid was over 1e-3 of the peak at some sites: 1.10e-3 at
  768 × 512 (PV 50 1.8, `lateralColorFraction` 0.001, f/4) and 1.37e-3 to 1.58e-3 in 6000 × 4000 blocks at the lenses' own values.
  An exact request's grid now has 20 cells per field interval, a 0.025-site step and a grid line at each kink (an on-demand chunk);
  its edge check, at the cell centers on the segment from the axis to the frame's corner, sends a grid over its tolerance (1e-3) to
  the exact chain. The cost of exact requests is in `docs/LENS_CATALOGUE.md`, "Exact requests".
- **The fast figure (#905).** A fast request's 2e-3 of the peak is a measured figure for the built-in lights (closest 1.91e-3),
  not a bound: light at 405 nm and 455 nm given through illuminant kind "spectrum" reads 2.49e-3 to 4.22e-3. What a fast request
  enforces is its run-time check (eight verification sites against the exact chain, 0.5 %).
- **The anti-aliasing filter (#825, #826).** On fast requests the filter's spots join the box aperture's nodes as query offsets
  with the spots' weights. A 192 × 128 fast request (PV 50 1.8 at f/1.8, Siemens star, the four-spot filter) took 1.41 s, against
  24.78 s in 2.30.0 (the exact method) and 1.24 s without the filter (medians of 5 on a shared 4-CPU machine).
  The flare veil's mean is read through the filter's spots.
- **Fisheye lenses (#839)** take 10 cells on fast requests by projection, not by id; a copied record of each fisheye gets the
  id's grid and samples.
- **The pixel query and the framing functions (#838, #884)** take a capture's whole `lens.catalogue`, read and refused by the
  capture's own parser: `values.distortionMagnitude` and, with `breathing: true`, `values.breathingFraction` move the frame point
  or change the framing as they change the render; `fast`, `flare`, `bokeh` and the other values are checked and ignored. The
  `model.catalogue-lens-framing` assumption lists the values given.
- **Lens by id (#854, #867).** `resolveGenericLensById` resolves an id without the lens record check, and
  `calculateLateralColorFringe` and `createGenericLensCorrectionProfile` resolve their `lensId` through it, so their bundles no
  longer carry the record check.

### Fixes by area

- **Spectral steps (#891, #892).** `sensor.spectralStepNanometers` accepts 1 to 100 nm, but 39 of the 100 integer steps (3, 7,
  12–15, 17, 19, 23, 24, 27–33 and 58–79 nm) and 191 of the 397 subinterval counts were refused: the sensor's response curve ended
  up to 1.5e-11 nm below 780 nm, from rounding in the sum that places its breakpoints. `simulateCapture`,
  `simulateIdealReference`, `simulateDisplayView` and `prepareDisplayView` were affected, for single-plane and layered scenes. The
  curve's last breakpoint is now 780 nm, and the quadrature and the sensor's operating range take the widest subinterval as their
  bound (the step itself for every other step), so a subinterval wider than the step by up to 1.3e-11 nm is no longer split in
  two: 176 of the 208 working steps of the form 400/N were affected, with up to 1.997 × the nodes. 298 working steps were compared
  before and after: the channel responses, in float64, and the outputs are bit-identical. For 23 counts (400/29, 400/31, ...) the
  double 400/N is below the quotient and ⌈400/step⌉ is N + 1, as before. Tests: `test/spectral-step-range.test.ts`.
- **Portable powers (#861, #863).** Powers with an integer exponent of 3 or more differ between Node 22 and Node 24 in about 10 %
  of results. The 22 such uses in `src/`, and the radial power of the Zernike polynomials, now take fixed products, `portablePow`
  or exact forms and give the same bits on every Node line: the Planckian and illuminant A spectra, the Planckian locus, the
  daylight chromaticity, McCamy's CCT, the CIELAB inverse, CIEDE2000, the 3 × 3 inverse's singularity guard, the Seidel W311 term,
  the Zernike radial polynomials of order 3 and above, the DNG vignette fit and warp opcodes, the catalogue lens's spherical and
  coma coefficients, and the TIFF and DNG rational denominators. Results through these can differ from 2.30.0 in the last bits
  (within 1 ulp per power with `portablePow`, up to 2.6 ulp for the seventh power, up to 5 ulp for a tenth power). A high-order
  Zernike polynomial sums terms that cancel, so its value can move by more (1.9e-13 relative in the measured case), and the DNG
  vignette fit's normal equations are ill-conditioned, so its FixVignetteRadial coefficients move by 2e-12 to 1.7e-8 relative
  (pv-50-1.8, f/4). `test/portable-powers.test.ts` lists every power that is not portable by its form, and parses only the files
  that can hold one (#863).
- **GPU (#836, #887).** A GPU pass that fails validation is reported as out-of-memory only when a buffer of its own operation, or
  of a cache it binds, could not be allocated; before, a failed allocation of another operation on the same device was enough.
  Scene records and photo signals kept on the device are uploaded again after an allocation the device could not make; before,
  every later operation on that scene reported out-of-memory until the entry left the cache, and a large photo rendered in bands
  could resolve with wrong rows after a band the device could not allocate. A test pins #887 on the public path
  (`test/display-view-gpu-option.test.ts`): after a cached upload the device could not allocate, one render of a prepared
  display view falls back (`gpu: "auto"`) or throws (`"require"`) with out-of-memory, and the next renders of the same view run
  on the GPU.
- **Tests.** The two lateral color assertions of the catalogue PSF builder test derive their tolerance from the centroid alignment
  (#837); the kernel radius sweep test of the layered chart no longer passes its timeout under load (#866); the 2.30.0 review test
  expects #868's refusal of a record with an own `__proto__` key (#877). `test/layered-capture-sum-tiles.test.ts` compares #888's
  band reads with point reads bit for bit through a fisheye lens map, a cat's eye, a moving camera and a catalogue lens, as well
  as the planar still scene.
- **Release review.** `test/public-surface-2-31-review.test.ts`: hostile and boundary input through the root exports (lens records
  read once, `resolveGenericLensById`, `lens.catalogue` in the pixel query and the framing functions, the layered preset's focus
  limit, `focusMask()` options, caller camera presets, light levels and spectral steps, `lens.psf` and `lens.vignetting`, camera
  rotation at its sampled instants, and the review's fixes #916, #919 and #923 to #929).
- **CI.** The coverage shards' time limit is 30 minutes in `ci.yml` (it was 20) and in `publish.yml` (it was 25): the same shard
  files took 9 to 18 minutes on one run and up to 20 on the next (runs 47710491350 and 47715603947).
- **Licence scan (#851).** `THIRD_PARTY.md`, a packed document, records Tailwind CSS's compiled preflight (MIT) in the site's
  design screens (`docs/design/screens/site-231-*.html`), and the licence policy (`scripts/check-scancode-policy.mjs`)
  allowlists those screens and the SPDX header embedded in a benchmark record's stored script.

### Bundles

- **Smaller on-demand chunks (#658, #844).** The layered loaders and the display-view lens loader keep only the exports they read,
  and the layered sum's modules share one copy of their input checks. The generic exposure-capability ranges and the
  front-of-lens filter ranges share one range parser, each with its own number check, so the refusal texts are unchanged. GPU bind
  groups are built from buffer lists by one helper. No output changes.
- **Room for the release review's fixes.** The dark-current and accumulated-charge compositions share one photo-signal-only
  check (fast chunks −578 B gzip); results, refusal texts and the order of field reads are unchanged. The capture uses
  `chart-scenes.ts`'s integer check (−38 B). The end of the shaped-kernel refusal loads in the layered preset's chunk (layered
  −44 B) and the end of the layered motion-work refusal is in the fast chunks' refusal texts (layered −41 B); both texts are
  unchanged. The preset's depth arithmetic is shorter with the same values (preset exports −26 B). `./exposure/flash.js` is
  exported first in `src/index.ts`, which changes the order of the minified names: fast −406 B, the typical-processing stub
  −47 B (an order effect, not less code).

### Site and docs

- **Documentation site.** The body text reads as regular weight on macOS (grayscale antialiasing on screens) and emphasis is set
  at 700 (#853). Tables follow one pattern: names in the first column, short code, hex values, number groups, numbers with units,
  hyphenated codes and short parentheses never break inside themselves; a before → after pair breaks only before its arrow; long
  code breaks only after . ( , _, a space, a hyphen or before an inner capital of a long name; row headers, right-aligned number
  columns, a pinned short name column and a fade at a scrolling edge for wide tables (#850, #852). Every sRGB hex value in a table
  carries a swatch of its own color (#851). The Color patches figure labels each patch with its code over the unchanged picture
  and has a patch key with each patch's published color and its color in the picture (#851). A formula line that starts with ≈,
  ∝, ≤ or ≥ aligns its sign with the = signs. The site has one dark theme, whatever the reader's color-scheme setting, with
  section headings in yellow (#e6c02a); print sets black on white with its own tokens.
- **Print layout and the focused header link (#935, #936).** A documentation page prints in one column at any paper width;
  when the printable width was 64rem or more (A4 landscape with common margins; US Letter landscape only without margins)
  the article printed in the hidden side column's 15rem track, about 240 px
  wide. At 320 px a header link reached by keyboard is shown in full with its outline: Releases, the row's last link, stayed
  under the row's end fade and past the screen's edge (about 328 px in a 320 px viewport), since browsers do not scroll a link
  that is already partly in view. The focused link is now the row's scroll snap area, so the row scrolls it in. The site
  checks' browser pass covers both, each with a failing fixture.
- **Search page (#847, #875).** Only the result lists near the screen are laid out (`content-visibility: auto`), and the "needs
  JavaScript" notice is inside `<noscript>`, so the lists no longer move up about 156 px after the first paint.
- **Local preview (#849, #859, #860, #864, #865).** The documentation site can be built and viewed locally with one command, `npm
  run site:preview` (also `npm run preview --prefix site`). It serves the build on 127.0.0.1 only (port 8053, or the next free port
  up to 8062), opens the browser unless `--no-open`, builds again on Return and stops with Ctrl-C; `--release` builds as the
  deployment after a publish does. It never publishes, and the served pages are the build's files unchanged. It installs tools
  when the installed lockfile differs from `package-lock.json`, and runs no install through a linked `node_modules` (#859).
  Documented in `docs/DEVELOPERS.md` and `CONTRIBUTING.md`. The site checks' server reports a port that is in use in one line and
  exits with status 1 (#860), and answers a request it cannot serve with 400, 404 or 500 and keeps running (#864). The
  preview sends its pages with `cache-control: no-cache`, so a page opened again after a rebuild shows the new build; it sent
  `max-age=600` (#930). The checks' server keeps `max-age=600`.
- **Formula blocks (#835).** Displayed equations in the guides are formula blocks: on the site each is set one equation per line,
  aligned at "=", with a list of its variables where the text does not define them; on GitHub it shows as a code block. Packed
  documents changed: `docs/QUICK_START.md` and `docs/USAGE.md`.
- **Indented code fences (#912).** The docs checks, the packed-consumer check and the site's example reader read an indented code
  fence to its own closing fence. Before, the indented example at `docs/SENSOR_PROFILES.md:102` ran on to the next unindented
  fence, and `npm run release:consumer-check` type-checked the prose between as code. No packed document changes.
- **Docs (#846).** `THIRD_PARTY.md` and the other public docs state licence, source and evidence facts only: the review-process
  narration, the legal and patent disclaimers and the patent analysis are removed, the Adobe DNG patent licence notice stays,
  process steps name the maintainer, and the docs no longer call people "humans". `scripts/accept-display-view-gpu.mjs` records
  what each difference image compares and its largest difference and share of identical pixels, and states that it does not test
  the images for structured difference at 1:1; the committed display-view acceptance records follow. The code comments, test titles, workflow and
  script comments and four guide lines that recorded who decided now give the fact, the issue and the date, or name the machine
  (an Apple M5 Pro) or the issue's case (`docs/DISPLAY_VIEW.md`, `docs/PHOTOGRAPHIC_EXPORT.md`). Packed document changed:
  `docs/QUICK_START.md`.
- **The lens catalogue's 33 lenses (#869).** The guides state the catalogue's 33 lenses, the three phone lenses included. Packed
  documents changed: `docs/QUICK_START.md`, `docs/USAGE.md`, `docs/AGENT_GUIDE.md` and `llms.txt`.
- The catalogue PSF window's cut-off light is documented as reported, not refused (#870).
- `docs/QUICK_START.md` states that 39 integer spectral steps were refused until 2.31.0 (#891), and `docs/LAYERED_SCENES.md`
  gives the tiles of a capture's tile-aligned blocks, 33 at the 512-site bound, beside the 34 of any band. Packed document
  changed: `docs/QUICK_START.md`.

## 2.30.0 — published December 6, 2026

A minor release: the layered preset with a caller-set depth spacing, labels that print their unit, card borders, the closest
focus distance and each card's label text and star center (#812, #813, #816, #818, #819); a bounded, faster CPU cost for layered
display views (#807) with a sweep benchmark (#822) and the in-focus mask without a render (#821); lens records and a request's
lens values for catalogue lenses (#809, #810) and the pixel query through a catalogue lens (#811); one rule for distances in
texts, with the values as data (#820); faster coarse views of a moving subject (#798) and of corrected fast views (#808); smaller
bundles (#658) and the fixes, tests and docs of #766, #768 to #785, #787 to #796, #800, #803 and #805; the documentation site's
phone layout, headings, formulas and copyright range (#806, #814, #815, #824). It is minor because it adds 16 root exports (2,133
→ 2,149; runtime exports 730 → 737) and new options and result fields, and changes some outputs and refusals (listed first
below); nothing is removed from the root, no export changes kind and no fast method is added. See the
[2.30.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_30_0.md).

### Output and behavior changes (migration)

Each item is described in its entry below.

- **Every `resolveLayeredChartPreset` scene's pixels change (#813, #816).** The depth labels print their unit (whole mm under
  1 m, m from 1 m with the fewest decimals at which the preset's cards differ: "976 mm", "1.01 m"), and the cards print a dark
  border by default (`border: false` leaves it out). Any card with `depthLabel: true` prints the unit. Without `spacing` the
  preset's geometry is unchanged. The layered seam locks and the `layered-tabletop` figure-batch locks are re-recorded.
- **Layered display views over 600 estimated CPU seconds are refused (#807).** A CPU render of a layered scene's view whose
  estimate (`estimateDisplayViewRender(...).cpuSeconds`) is above `LAYERED_VIEW_CPU_SECONDS_BOUND` (600) is refused when it
  opens its first window, before any site is computed: `scene.kind "layered-chart": this render is estimated at <n> CPU seconds,
  above the bound of 600: at f/<N> the largest defocus kernel has a radius of <r> sites. Render a region, or use a larger
  f-number.` A region is estimated at its share of the frame; a render on the GPU is not bounded. These renders ran before, for
  over 10 minutes of CPU time each.
- **Layered fisheye refusal at every temporal midpoint (#797).** A fisheye request is now refused when it reads a point 75° or
  more off the axis at any temporal midpoint (each row's own under a rolling shutter), not only at the first instant, so camera
  rotation or hand shake that turns the rays past 75° during the exposure is refused.
- **Layered message texts (#807).** The rolling shutter's row-frame refusal names `sensor.temporalSampleCount`; six internal
  invariant messages are now `Layered scene: invalid input.` or `Layered scene: invalid kernel.`.
- **Message texts with distances (#820).** The `lens.prime` and `lens.catalogue` close-focus refusals now read, for example,
  `focuses no closer than 383 mm (max(100 mm, ...))` instead of `0.38333... m (max(0.10 m, ...))`; the `lens.focusScatter`
  assumption writes its two distances in the same form, and the `lens.prime` and `lens.catalogue` assumptions write the
  close-focus floor as 100 mm. `resolveGenericLens`'s close-focus message states mm under 1 m. The chart framing refusal for a
  distance at or inside the focal length names the nearer of `subjectDistanceM` and `focusDistanceM` and states the focal length in
  mm ("(50 mm)"); the framing calculations' `minimumFocus` rule and `resolveGenericPrimeLens`'s limitation write
  `max(100 mm, f·(1 + 1/0.15))`. The layered preset's four distance refusals (nearest card within the focal length, two surfaces
  at one distance, back plane beyond 1000000 m, focus beyond 1000000 m) write distances the same way. Each of these errors carries
  the values as `details` (`{ option, valueM, limitM? }`, meters); a caller that matched on the texts reads `error.details`
  instead.
- **#808: corrected fast display views.** With `output.lensCorrections` and `fast` (the default), where a display pixel holds more
  than 25 real pixels or more than samplesPerAxis², each sample now reads the exact method's output pixel and the developed pixels
  around its source point bilinearly. Expected values, noise and samples of those views change and `sampleCount` counts the
  developed pixels read; the fast view stays within mean 0.04 and worst 2 ΔE00 of `fast: false` on the issue's band (2.29.0: 0.28
  and 12.9); with the bilinear demosaic the worst measured difference is 4.7 (2.29.0: 18.7). The fast view with corrections takes
  30 to 60 % more CPU time on these views (about 30 % on the issue's band, where it stays about 11 times faster than exact). Locks
  re-recorded: `test/display-view-detail-shared.test.ts` corrections-8x (samples, internals) and both-8x (internals), the
  corrections-8x expected values within 0.077 code RMS and 1.34 at most of the exact method (2.29.0: 0.16, 2.18); the
  `catalogue-corrected` figure-batch lock (default flag), whose samples are now the exact flag's.
- **#798: coarse display views of a moving subject through the lens are much faster.** The radiance lattice ring is sized to the
  view's window, so a coarse view no longer reads its lattice points again for each tap. Pixels are unchanged; a 96-wide
  full-quality view of the measured case went from 25.6–28.0 to 2.8–3.8 CPU s (paired on a loaded machine).
- **#803: identical bits across Node versions.** `calculateSunnySixteenExposure` on Node 22 only: the aperture for slight
  overcast 11.31370849898476 → 11.313708498984761 and heavy overcast 5.65685424949238 → 5.656854249492381 (now Node 24 and 26's
  values; EV and luminance follow). Durand–Dorsey tone mapping (fast and direct): 10^z is now `portablePow(10, z)`; no Float32
  output changed in the test image on Node 22, 24 or 26, but a component may move by one Float32 ulp.
- **Newly refused (#772, #778, #779, #781, #790).** `null` for `wavelengthNm`, `fieldPosition` and `sensor.colorFilterArray` in
  `calculateDetailLimit` (was the default); a `cancelledAtSeconds` of `createCancelledReleaseSequence` before the release
  request, before the end of the last completed frame, or at or after the end of the next frame; sites of
  `createNativeEnvironmentRawTask` whose `lensFieldMapping` differs (as `simulateEnvironmentSensorRawFrame` refuses them); a point
  source over 1e9 cd by `illuminanceLux`·`distanceM`² or with `position.heightM` below 1 mm (point sources and the flash; they
  rendered before).
- **#781: affine transforms by condition number.** `parseDigitalGeometricTransform` limits an affine matrix's condition number
  (about 1e12) instead of its determinant (1e-12): small well-conditioned scales are accepted, nearly singular maps of normal scale
  are refused.
- **Error message texts (#768, #770, #771, #788).** The rotational PSF grid error names the field radius; a hole in
  `createDiffractionLimitedPsfProfile`'s `wavelengthsNm` is refused by entry; the front-of-lens filter's two modeled-behavior
  checks have their own messages; an unknown illuminant string or kind gets `illuminant.kind must be planckian, cie-a, daylight or
  spectrum.`, and a caller illuminant is checked at every evaluation.
- **#800: a new assumption.** In manual mode with a fixed ISO, a nonzero `exposure.compensationStops` adds a `model` assumption
  `exposure.compensationStops` (value: the stops) saying the compensation moves only the meter target
  (`exposure.resolution.targetResidual`), not the settings. Settings and samples are unchanged.
- **#791: eight verification sites.** A tabulated capture runs eight verification sites instead of four (a region reads the
  frame's two blocks, as the catalogue path does); pixels are unchanged, and the work counts of four figure-batch locks
  (`detail-noise`, `detail-star-f8`, `detail-star-f22`, `detail-perceptual-png`) are re-recorded.
- **Types (#809).** `ResolveGenericLensInput.lensId` and `SimulateGenericLensFocusErrorInput.lensId` are optional (exactly one of
  `lensId` and `record`).
- **Assumption digests.** The `lens.catalogue` assumption's text (#820) moves two digests in
  `test/lens-catalogue-optics-pins.test.ts` (re-recorded).
- **Other locks re-recorded, metadata and counts only.** `test/simulate-capture-optics.test.ts` (six metadata digests) and
  `test/mixed-illumination-spectrum.test.ts` for `providerEvaluationCount` (#791); `test/program-line-lens-range.test.ts` (three
  assumption digests) and the phone lens of `test/sensor-profile-pins.test.ts` for the minimum focus in millimeters (#820); two
  sensor digests of `test/sensor-profile-pins.test.ts` for the exact `framePhotosites` (#775). Every image, RAW and output byte
  digest in these files is unchanged.

### New API

- `resolveLayeredChartPreset`'s `spacing: { firstStepM?, stepRatio? }` (#812) and `border` (#816);
  `calculateLayeredChartPresetFocusLimit` (#818); each preset card's `depthLabelText` and `starCenter` (#819);
  `LayeredChartCard.border` (#816); types `LayeredChartPresetSpacing`, `LayeredChartPresetDepthRange`, `LayeredChartPresetCard` and
  `LayeredChartPresetScene`. The preset's exports now come from its own module (`layered-chart-preset.js`), which loads as its own
  chunk with `prepareLayeredChartScenes()`.
- `PreparedDisplayView.focusMask({ width, height, region?, circleOfConfusionMm? })` (#821); `DisplayViewRenderEstimate.cpuSeconds`
  and `LAYERED_VIEW_CPU_SECONDS_BOUND` (#807).
- `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` and `LayeredChartSurfaceAtPixelWithCatalogueLensInput` (#811).
- Lens records (#809): `GenericLensRecord`, `parseGenericLensRecord`, `GENERIC_LENS_RECORD_RANGES`, `resolveGenericLensRecord`,
  `resolveGenericLensFromRecord` and `ResolveGenericLensFromRecordInput`; `record` in `resolveGenericLens`,
  `simulateGenericLensFocusError` and the framing functions' `catalogue`; `lens.catalogue.record` in `simulateCapture`, the display
  view and `simulateIdealReference`.
- A request's lens values (#810): `values` and `bokeh` next to a catalogue id in `resolveGenericLens` and `lens.catalogue`;
  `GenericLensValues`.
- `InvalidConfigurationError.details` and `InvalidScientificInputError.details`, typed `DistanceErrorDetails` (#820).

### Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) with rolldown 1.2.14, Node 26, gzip level 9, on the
integration tree. No limit is raised by this integration; the fast-worker, on-demand and layered limits are lowered to the
measured rows. The layered preset's new row was set to its measurement (owner decision 2) and raised to 2,737 B by the owner for
the #820 refusals (December 6, 2026).

| Row | 2.29.0 | 2.30.0 | Limit |
| --- | --- | --- | --- |
| fast worker | 338,820 B | **338,893 B** | 338,893 B (was 338,900 B) |
| on demand | 51,743 B | **51,980 B** | 51,980 B (was 52,000 B; #658's target: 49,400 B) |
| export kit | 10,393 B | **10,395 B** | 10,400 B |
| lens passes | 9,919 B | **9,778 B** | 10,200 B |
| false-color body; entry delta | 5,094 B; 355 B | **5,094 B; 374 B** | 5,100 B; 400 B |
| false-color noise | 3,572 B | **3,572 B** | 3,600 B |
| layered chunk | 22,962 B | **22,788 B** | 22,800 B (was 23,000 B) |
| layered preset (new) | — | **2,737 B** | 2,737 B |
| layered GPU chunk | 8,331 B | **8,301 B** | 8,400 B |
| typical processing: body; entry delta | 17,889 B; 1,331 B | **17,891 B; 1,360 B** | 17,900 B; 1,400 B |
| `calculateProgramLine` | 14,500 B | **14,500 B** | 14,600 B |
| `calculateIdealLensDetailLimit`; `calculateDetailLimit` | 4,954 B; 10,299 B | **4,956 B; 10,292 B** | 5,000 B; 10,300 B |
| display view added to a capture bundle: minified; gzip | 45,124 B; 17,150 B | **45,333 B; 17,222 B** | 46,500 B; 18,550 B |

### Benchmarks

`docs/benchmarks/2026-12-06-layered-scenes-sweep-after.json` records #822's sweep after #807, every one of its 168 CPU cases (the
60 768 px cases the before record cut included) on 2.29.0 and 2.30.0 in pairs started together: 120 cases finish within the
sweep's bound on 2.30.0 against 104 on 2.29.0, none finishes only on 2.29.0, and 26 are refused (20 by the 600 s bound, 6 by the
shaped kernel bound, as before). CPU s of 2.29.0 over 2.30.0 where both finish: median 0.96 at a largest kernel radius up to 8
sites (2.30.0 up to about 2 CPU s slower on these 12 to 25 s views), 1.38 at 9 to 16, 2.16 at 17 to 30, 3.71 at 37. The #807 frame
at f/8 renders in 222 CPU s (384 px; 915 s on 2.29.0 in the before record).
`docs/benchmarks/2026-12-06-figure-batch-2.29.0-2.30.0.json` pairs the #670 figure batch (44 parts) on 2.29.0 and 2.30.0: 140.9 →
140.3 CPU s at `fast: false` and 56.8 → 57.7 CPU s by default, samples equal except the intended changes (#808, #813, #816);
catalogue-corrected by default is 1.23× slower, the cost of #808's exact-equal fast view. Times are host-dependent and not run by
CI.

### Known limitations

- **#797 (stays open): the 75° fisheye refusal is not lifted.** Measured against a brute-force integration of the aperture (64 ×
  64 pupil points) on the 12 mm equisolid fisheye, five card placements: the curved card edges are within the layered bounds
  (0.5 % full, 2 % fast) under 85° (worst 0.33 % full, 0.90 % fast), but not from 85° to 90° (2.21 % full, 2.20 % fast) or where
  a site's reach crosses the horizon (32 % to 60 %). The refusal stays; only its check at every midpoint (above) ships.
- **#799 (stays open): neither half is built.** The layered half (the kernel's cubic ray map in the visibility): a uniform scene
  across card edges is off by 2.6 % (PV 20 1.4 Pro) to 23.4 % (PV 800 9) of the level today; a prototype that freezes each
  surface's ray-map scale per tap made the uniform scene exact for all 33 catalogue lenses but was off a
  brute-force integration of the cubic ray map (1.67 % to 11.4 % for four lenses; bounds 0.5 % full, 2 % fast), worse than today in front of a near-focus plane,
  and 431 B over the layered chunk's limit; it was not kept. The axial-color half depends on it (the occlusion it needs is 4.9 %
  off with the linear visibility), and the single-plane half applies the axial-color model, so both move too. A test pins
  today's uniform-scene error at 4 % to 7 % of the level per site of blur, so a fix shows there.
- **#807:** the cost is bounded, not removed: a layered view at f/2 of the #807 frame is still estimated at 9,945 CPU s and is
  refused; render a region, a larger f-number or a narrower spacing (the cost table in docs/LAYERED_SCENES.md). The estimate is
  within about 21 % on the fitted frames and can be low for `fast: false`, a lens map, a catalogue lens or a moving camera. A
  region is estimated at its share of the frame's sites, while the cost is concentrated at card edges with large kernels:
  sixteen 96 × 64 regions that tile the #807 frame's 384 × 256 view at f/8, each estimated at 15.8 s, took 2.0 to 58.9 CPU s
  (Apple M5 Pro, four at a time, under load), so a region's estimate can be several times off in either direction.
- **#658 (stays open):** the on-demand row is above its 49,400 B target.
- **#810:** `ghostFraction` is not rendered on any path, and `veilingGlareFraction` is refused with layered scenes (flare);
  `lateralColorFraction` from 0.0009 is outside the exact request's per-site grid bound (0.53 % at 0.001 against 0.5 %;
  docs/LENS_CATALOGUE.md). `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` takes a `lens.catalogue` id or record with
  `kind`, `record` and `breathing` only: it refuses `values`, `bokeh`, `fast` and `flare`.

### Layered chart scenes

- **A caller-set spacing (#812).** `spacing: { firstStepM?, stepRatio? }` replaces the scale's first step and the ratio (1 to
  100); without it the scene is the same as before, bit for bit. Refused, naming the option: a first step not above 0, a ratio
  under 1, a nearest card within 1 % of the focal length, steps so small that two surfaces fall at one distance, a back plane
  beyond 1e6 m. docs/LAYERED_SCENES.md gives the render cost against aperture and spacing.
- **The closest focus distance (#818).** `calculateLayeredChartPresetFocusLimit({ scale, cards?, lens, spacing?,
  nearestCardDistanceM, focusDistanceM? })` returns the smallest focus distance at which the preset puts its nearest card at or
  beyond a distance, in closed form, and the depth range.
- **Labels, borders and what each card shows (#813, #816, #819).** Above; each preset card reports `depthLabelText` and
  `starCenter`, derived from the code that draws them.
- **Faster layered views (#807).** A site whose lattice points all see one surface applies that surface's defocus by runs, and
  the layered sum is kept in tiles of 8 lattice points a side (was 32). Results are unchanged (within 1e-9 relative per site; the
  seam locks keep their image and RAW bits). Whole-frame views at f/2 to f/4 take about a third of the time, and the f/8 frame of
  #807 about a quarter (915 → 218 CPU s, loaded machine). Above the cost bound a CPU render is refused (above).
- **The in-focus mask without a render (#821).** `PreparedDisplayView.focusMask(...)` returns the mask of a view, equal value for
  value to `render`'s `view.focusMask` on the CPU and the GPU, in a few milliseconds (2.2 ms against 1,405 ms for the render on
  the measured view); it uses no GPU and answers after `dispose()`.
- **The pixel query through a catalogue lens (#811).** `calculateLayeredChartSurfaceAtPixelWithCatalogueLens` is
  `calculateLayeredChartSurfaceAtPixel` through a catalogue lens or a lens record: `lens: { catalogue, focusDistanceM? }` (an id,
  `{ kind, breathing? }` or `{ record, breathing? }`) and `sensor: { pixelPitchMicrometers?, profile? }`, resolved as
  `simulateCapture` resolves them (on the frame or the profile's whole sensor; focal length, projection, distortion, image circle,
  and focus breathing with `breathing: true`); null outside a circular fisheye's image circle. It is a separate function, so
  `calculateLayeredChartSurfaceAtPixel` alone bundles no lens catalogue; that function is unchanged and still refuses
  `lens.catalogue`.
- **Fisheye midpoints (#797).** Above.

### Catalogue lenses

- **Lens records (#809).** A lens described by the catalogue's fields (`GenericLensRecord`), checked strictly
  (`parseGenericLensRecord`, `GENERIC_LENS_RECORD_RANGES`). `resolveGenericLensRecord(id)` writes a catalogue lens as a record;
  `resolveGenericLens` and `simulateGenericLensFocusError` take `record` in place of `lensId`, the framing functions `catalogue: {
  record }`, and `resolveGenericLensFromRecord` resolves a record without the catalogue's data. An id and its record resolve to the
  same lens. `lens.catalogue.record`: `simulateCapture`, the display view and `simulateIdealReference` take a record in place of a
  catalogue id, checked as `parseGenericLensRecord` checks it and copied when the request is read; `resolveGenericLensRecord(id)`
  passed as the record renders as the id does on every path. The record check loads on demand only when a record is given.
  `GENERIC_LENS_RECORD_RANGES` is frozen all the way down, each range too (#683's rule for exported constants).
- **A request's values (#810).** `resolveGenericLens` and `lens.catalogue` take `values` and `bokeh`: a catalogue lens with some
  of its values changed, merged over its record and checked once. docs/LENS_CATALOGUE.md lists where each value is rendered
  (the go/no-go table per value and path) and the measured cost (`node scripts/benchmark-catalogue-capture.mjs` with
  `MODE=values`: within 0.95 to 1.08 of the id's time, 1.15 for `lateralColorFraction`, whose finer field grid it needs).

### Capture and display view

- **#798, #808:** above.
- **#791:** a region's tabulated RAW check reads the frame's two blocks, as the catalogue path does since #733, so a region and
  the whole frame take the same path.
- **#784:** `onProgress` is not called after the signal is aborted.
- **#775:** `normalized8Megapixel.framePhotosites` is exact at a profile's own pitch.
- **#792, #793 (WebGPU).** A WebGPU buffer allocation that fails now reports out-of-memory instead of a validation error,
  releases every buffer of the pass, and the next operation runs; GPU temporal exposure sums keep the per-row weight buffer within
  the band budget by splitting rows further.

### Fixes by area

- **Optics and light (#768 to #772, #788, #790).** The messages and refusals above; PSF node and Newton inverse exactness
  statements match the code (#769).
- **Capture (#774, #776 to #779, #781).** The capture-mode-timing profile parser accepts a resolved boundary's `unitVectorNative`
  (#774); the shared temporal row sum checks its row range and array lengths (#776); the focus-control event clock is documented
  (#777); #778, #779 and #781 above.
- **Portable powers (#803).** The sunny-16 aperture and the Durand–Dorsey last pass give the same bits on every Node version, and
  a static check (`test/portable-powers.test.ts`) flags new non-integer powers in `src/`.
- **Documentation (#773, #780, #782, #783, #785, #787).** NUMERICAL_CORRECTNESS.md scopes the RAW-code identity (#773); the
  lens-correction JSDoc states the coordinates of a gain without `distortionAreaFactor` (#780); PRINT_CONTRAST_REFERENCE.md
  records the transcription check (#782); `scene.sourceSha256` identifies the static scene, `motion.subject` not being part of it
  (#785); `simulateIdealReference` renders neither flare nor focus breathing (#783); the camera preset comment names the readout
  timing `simulateCapture` reads (#787).

### Bundles

- **#658.** The on-demand bundle is 471 B smaller and the fast worker 102 B smaller: WGSL layout offsets are folded into the
  shader text, the Speed and Quality kernels share the footprint's axis-sum block, and two duplicate validation helpers are
  shared. The build's WGSL minifier also gives the shaders' own names shorter ones (one global, one-to-one rename to unused
  names, the same in tests, bundles and the package); words that code reads or builds shader text with stay as written. The WGSL
  token streams map back to the source's exactly; output is unchanged. Fast worker −556 B, on demand −526 B, lens passes −141 B,
  layered GPU chunk −32 B. Both changes alter the text of every shader (SwiftShader and hardware runs: Gates). The on-demand
  target is not met; #658 stays open.
- **The layered preset's own chunk (owner decision 2).** The preset and the cards' prints load as their own chunk with
  `prepareLayeredChartScenes()`; a bundle that imports `resolveLayeredChartPreset` no longer carries the layered scene module in
  its first load.

### Gates, tests and CI

- **Tests (#789, #794, #795).** Bokeh orientation in a render and flash with Auto ISO, compensation, build-up and a rolling
  shutter (#789); a moving subject through the lens projection, distortion and vignetting, and the distortion streak kept below
  the white clip (#794); the wide absolute tolerances derived from noise or rounding (#795).
- **Benchmarks (#766, #822).** A manual `Benchmark record` workflow (`.github/workflows/benchmark-record.yml`,
  `scripts/record-benchmark-pair.mjs`) runs a named benchmark on a hosted runner in the paired, alternating way;
  docs/DEVELOPERS.md, "Benchmark records". `scripts/benchmark-layered-scenes.mjs` gains the #822 sweep (`sweep`, `pair`, `radii`)
  and a `--quick` case, which CI runs after the build (`verify (lts/*)`).
- **Release review.** `test/public-surface-2-30-review.test.ts`: hostile and boundary input through the root exports (lens records
  and values, the fisheye refusal with rotation and hand shake, `focusMask()` options, `cpuSeconds` against the refusal).
- **Shard weights.** Each new 2.30.0 test file is entered by hand at its local time under coverage × 2.8.
- `vh-branch.txt` is removed (#796); the README says how to pronounce Photivra (#805).

### Site and docs

The documentation site has a phone header with one row of links, no breadcrumb on top-level pages, edges on code blocks, a
section-heading color in light and dark mode, formula blocks from math fences, list numbers kept on screen and a cleaner home
figure card (#824, #806, #814). The footer carries the copyright range and the site is rebuilt each January 1 when its sources
match the newest release (#815); NOTICE and LICENSE carry the range "Copyright 2026[–<year>] Shackelford Creative, LLC", written
by `npm run release:prepare`, and docs:check fails when the last year is not the release year. docs/LAYERED_SCENES.md has the
render cost table of #822 and the practical spacing range; docs/DISPLAY_VIEW.md, docs/LENS_CATALOGUE.md, docs/WEBGPU.md,
docs/MIXED_ILLUMINATION.md, docs/NUMERICAL_CORRECTNESS.md and docs/API_STYLE.md describe the changes above.

## 2.29.0 — published November 23, 2026

A minor release: layered chart scenes through a lens (projection, distortion, vignetting, a catalogue lens), under mixed light,
with camera motion, focus scatter and breathing, larger blur at card edges and on the GPU (#741, #744–#751); tap to focus and an
in-focus mask (#747, #752); `simulateTypicalProcessing` (#740) and false color with noise (#743); full-quality motion with
diffraction and the anti-aliasing filter in captures and display views (#761, #762, #767); faster full-quality catalogue-lens and
mixed-light frames (#760); smaller bundles (#658, #765) and the low-severity fixes of #730, #738, #742 and #753. It is minor
because it adds 16 root exports (2,117 → 2,133; runtime exports 725 → 730), new options and result fields and one fast method
(`simulateTypicalProcessing/local-tone-mapping`), and changes some outputs and refusals (listed first below); nothing is removed
from the root and no export changes kind. See the
[2.29.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_29_0.md).

### Output and behavior changes (migration)

Each item is described in its entry below.

- **Layered chart scenes render requests they refused (#741, #744–#746, #748, #761).** With `lens.projection`,
  `lens.distortion`, `lens.vignetting`, `lens.catalogue`, `illumination`, `chartSize`, camera rotation, `motion.handheld` or a
  rolling shutter. `motion.subject` stays refused, now with the reason ("which surface moves is not defined by the request");
  newly refused with layered scenes: `lens.catalogue.flare`, `chartSize.surroundReflectance`, `illumination` with `chartSize`, a
  fisheye point 75° or more off the axis (a fisheye projection or a catalogue fisheye; follow-up #797), a rolling readout that scans by columns, and a moving camera's work above 2²⁴ layered
  sums.
- **Layered kernel refusals (#749).** Card-edge kernels are taken to 512 sites (disc) and 128 (shaped kernels) instead of 64; a
  larger one is refused before any kernel is built, and the two messages start with `lens.defocus:`. With a catalogue lens whose
  cat's eye closes the pupil in part of the frame, a layered request is refused ("lens.defocus.catsEye: the clipping apertures
  close the pupil in part of the frame; …", #741).
- **Layered refusal texts name 2.29.0.** `scene.kind "layered-chart" does not support <option> in 2.29.0: …` (2.27.0 and
  2.28.0 named 2.27.0) for `motion.subject`, `lens.catalogue.flare`, `lens.pupilSampling` and `lens.psf`.
- **Layered output (#749, #751, #746, #741).** The run sum replaces the direct sum at disc edges (within 1e-9 relative per site,
  rule 3; the layered seam locks are re-recorded). Layered captures take the tabulated native RAW path (the same RAW codes in every
  test case). A radiance plane's pilot material is −1 (the seams test's lattice lock is re-recorded; values unchanged).
  Lens-mapped layered views choose their uniform pixels with the pilot mapped once. Layered views on the planar map under
  `gpu: "auto"` ask the device.
- **#748: focus scatter keeps the requested focus's framing.** On a layered scene with `lens.focusScatter`, every surface's blur,
  kernel and `scene.layers` report are those of the sampled focus, but the frame keeps the requested focus's thin-lens framing (as
  on the single-plane path), so the pixels are not those of a request focused at the sampled focus (documented).
- **#741 without axial color as a per-wavelength blur.** Owner decision 4's go/no-go did not pass; the axial color stays in the
  lens's PSF on layered scenes (no opposite fringes on either side of the focus plane). Follow-up: #799.
- **#746: 16 temporal midpoints on a layered scene are 0.95 % of the local swing** from the mean of 64 still renders on a moving
  edge (the plan's target was 0.5 %; documented, and the test keeps it below 1 %).
- **#767: a display view's `lens.diffraction` assumption reports `execution: "image-space-convolution"`** where the diffraction
  taps pass 100,000 scene queries per site (for example rotation with diffraction and a 2 × 2 box at 16 midpoints), as the
  capture does; it reported `"environment-psf-quadrature"`. No sample changes on views that rendered before. A view's refusal
  with the filter now gives the capture's count (the taps' factor 1).
- **#743: `measure.noise`** of `simulateFalseColor`: `undefined` is the key left out; `false` and `null` are refused
  ("simulateFalseColor: measure.noise must be true or { seed }.").
- **Registry text:** `lens.catalogue/view-psf-zones`'s `fast` text says "center" (it said "centre") and adds its layered use.
- **#786: `motion.subject: {}` is refused** ("motion.subject needs velocityMPerSec or angularVelocityRadPerSec."); it was
  documented as a subject at rest (a zero velocity still is one). Also refused: `null` for `output.gamutHandling`,
  `motion.handheld.seed` and `motion.handheld.stabilizationStops`; `sensor.readNoise: {}`; a part's `fast` or `region.fast` that
  is not a boolean in both from-parts calls.
- **`calculateProgramLine` with `ev100`: results are identical across Node versions.** `standardExposureLuminance` takes
  2^EV100 by `portableExp2` (V8's `2 ** x` rounds some non-integer x differently on Node 22 and on Node 24 and 26). For some
  non-integer `ev100` (on every Node version; integers do not move) 2^EV100 moves by 1 ulp: the selection's
  `luminanceCdPerSquareMeter` by at most 2 ulps, and with it `sceneEv100`, `standardExposureDeviationStops` (a rounding
  residual near 1e-14) and, for some values, the continuous `shutterSeconds`/`idealShutterSeconds` and
  `aperture`/`idealAperture` in their last digits (about 1e-15 relative). In the 135-result lock of
  `test/calculation-bundles.test.ts`, the 27 results with `ev100: 11.5` move on Node 24 and 26 (luminance by 1 ulp and the
  deviation; the lock is re-recorded); on Node 22 the lock's results are unchanged.
- **Ties of the ISO, shutter and aperture snaps (`foundation-05`, #753).** Requests within 1e-9 stops of a tie take the
  documented side (the lower ISO, the shorter shutter, the narrower aperture): compensation 0.5 and 1.5 give ISO 100 and 200
  (200 and 400 before), third-stop compensation 0.5 gives ISO 125 (160 before).
- **#738:** Auto ISO in whole stops on a caller sensor profile with base ISO 160, 320 or 640 lists base × 2^k up to the highest
  ISO (it ended at 640). Built-in profiles are unchanged.
- **Sensor (`sensor-03`, `sensor-04`, #753).** `sensor.readNoise.highGainElectrons` on a single-gain sensor without
  `highGainFromIso` is refused (it had no effect); `highGainFromIso` may be set from ISO 32.
  `result.sensor.readNoise.lowGainElectrons` is the resolved low gain when the switch is at or below base ISO.
- **Optics (`optics-22`, `optics-26`, #753).** Polarizer stacks are computed without cancellation: a crossed pair transmits
  k1·k2 at any extinction ratio (it read high from 1e15 and was refused from 1e17); other polarizer results move by a few ulp.
  `calculateLateralColorFringe` defaults to the image circle's edge on a circular fisheye and refuses a position outside it.
- **#742: Celsius temperatures at or below absolute zero are refused** in the dark-current, charge-capacity,
  saturation-capacity, spectral-response, air-index and browser-native inputs.
- **Facade (#730).** The two from-parts functions refuse undefined parts (`facade-03`); dead-leaves charts whose coarse lookup
  grid overflowed render, and a composite element of width or height at or below 1e-300 is refused (`facade-15`); flat
  `lens.filter` profiles of either wavelength basis stack with a spectral one (`facade-16`); the catalogue lens, the display
  view's lens signal and the image-plane and layered scene code fail to load with `ImageKernelExecutionError`
  `"quality-code-unavailable"` (`facade-18`); a two-row frame with rotation under a rolling shutter and `lens.defocus` renders as
  a view (`facade-17`); the last bits of expected electrons of image-space `lens.defocus` on material scenes can change, about
  1e-16 relative (`facade-14`).
- **Now render (refused before):** motion (camera rotation, hand shake, a moving subject) with `lens.diffraction`, the
  four-spot filter and a box at full quality in captures (#761, #762) and display views (#767).
- **Held for a later release:** `facade-04` (an assumption noting that `exposure.compensationStops` in manual mode with a fixed
  ISO changes no setting; follow-up #800), `facade-05`, `-06` and `-07` (owner decision 2: the fast row's room).

### New API

- `simulateTypicalProcessing(input, provider?)`, with `SimulateTypicalProcessingInput`, `TypicalProcessingDevelopOptions`,
  `TypicalProcessingResult` and `TypicalProcessingStage` (#740; Processing, below).
- `calculateLayeredChartSurfaceAt` and `LayeredChartSurfaceAt` (#747); `calculateLayeredChartSurfaceAtPixel` and
  `LayeredChartSurfaceAtPixelInput` (#747); `calculateLayeredChartKernelRadii` and `LayeredChartKernelRadius` (#764);
  `DisplayViewFocusMask` (#752); `LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites` (#764).
- `calculateIdealLensDetailLimit` and `CalculateIdealLensDetailLimitInput` (#765).
- `FalseColorNoise` and `FalseColorStatistics`, with `measure.noise` and `result.noise` on `simulateFalseColor` (#743).
- The display view's `focusMask` option and `view.focusMask` (#752).

### Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) with rolldown 1.2.14, Node 26, gzip level 9, on the
integration tree. No limit is raised; the new rows' limits are their measurements rounded up to the next 100 B (owner decision 3).

| Row | 2.28.0 | 2.29.0 | Limit |
| --- | --- | --- | --- |
| fast worker | 338,840 B | **338,820 B** | 338,900 B |
| on demand | 51,977 B | **51,743 B** | 52,000 B (#658's target: 49,400 B) |
| export kit | 10,395 B | **10,393 B** | 10,400 B |
| lens passes | 10,200 B | **9,919 B** | 10,200 B |
| false-color body; entry delta | 5,094 B; 348 B | **5,094 B; 355 B** | 5,100 B; 400 B |
| false-color noise (#743, new) | — | **3,572 B** | 3,600 B |
| layered chunk (new) | — | **22,962 B** | 23,000 B |
| layered GPU chunk (#750, new) | — | **8,331 B** | 8,400 B |
| typical processing (#740, new): body; entry delta | — | **17,889 B; 1,331 B** | 17,900 B; 1,400 B |
| `calculateProgramLine` (#765, new) | 24,838 B | **14,500 B** | 14,600 B |
| `calculateIdealLensDetailLimit`; `calculateDetailLimit` (#765, new) | —; 10,200 B | **4,954 B; 10,299 B** | 5,000 B; 10,300 B |

Savings that made the room: the WGSL minifier tightens blankspace, lines with an interpolation and newlines at brackets,
commas and semicolons, and six untagged shader literals are tagged (#658; tokens unchanged, pinned by lexer hashes; source maps
may point a few columns early inside tightened interpolation lines); shared parser and CFA row-pattern helpers (`gpu-B3`); the
false-color stub uses the shared kit loader. #658's on-demand target is not met and #658 stays open. A bundle with
`prepareLayeredChartScenes` splits the GPU session chunk in two (about +1,020 B over all chunks, as `prepareImagePlaneScenes`
does).

### Benchmarks

`docs/benchmarks/2026-11-23-figure-batch-2.28.0-2.29.0.json` records #760's pair runs of the #670 set's catalogue-768 and
mixed-light parts (shared machine): `fast: false` catalogue-768 39.81 → 18.94 CPU s (2.1×), mixed light 33.97 → 19.46 CPU s
(1.7×), samples equal. Below the plan's 4× estimate, so #760 stays open. Times are host-dependent and not run by CI.

### Known limitations

- **#741:** no axial color as a per-wavelength blur (above). The shaped kernel's taps map to the pupil linearly in the
  visibility, so a uniform scene is within 6.0 % across card edges with a strong spherical aberration (PV 85 1.8; 2.7 % with
  PV 85 1.2 Pro); the existing `lens.defocus` `sphericalAberration` on layered scenes shows 15.2 % and 6.9 % for the same W040,
  discs 0.01 % (#799). Occlusion uses each surface's nominal thin-lens ray map (an approximation).
- **#746:** 16 midpoints at 0.95 % of the local swing (above); a rolling shutter reads every row at its own instants (no row
  bands on layered scenes: they measured 0.18 code RMS against every row).
- **#744:** a layered request with a fisheye projection or a catalogue fisheye is refused where it reads a point 75° or more off
  the axis (#797).
- **#748:** the framing under focus scatter (above).
- **#750:** the GPU takes only layered views on the planar map (a still, rectilinear, distortion-free camera, one illuminant, no
  cat's eye zones, kernels up to 96 sites); other layered views render on the CPU, labeled `unsupported-on-backend`.
- **#767:** coarse display views of a moving subject with diffraction at `fast: false` (below about 550 display pixels across a
  6000-pixel frame) read lattice points without the ring and are slow (15.6 s for 4 display pixels at 192 wide in the
  measured case; follow-up #798). Camera rotation under a rolling shutter on a fast request renders as a view and
  is refused as a capture.
- **#760** (below its estimate) and **#711** (met) are in their entries; #737 (WebAssembly research) is not in this release.

### Layered chart scenes

- **Through a lens (#744).** With `lens.projection`, `lens.distortion` or `lens.vignetting` the layered sum moves to the
  sensor's site lattice in image space: each lattice point maps through the lens to a field direction, one frame point on every
  surface; card edges are taken as their tangent lines near a point (half-planes; where a curved edge leaves its tangent by more
  than the tolerance, the point sums tap by tap). The capture's environment keeps the lens's field mapping and vignetting and
  declares no PSF. A fisheye point 75° or more off the axis is refused.
- **Mixed light (#745).** `illumination` lights each surface point by the blend at its own frame point, as one light field over
  the frame's angles (no shadows between surfaces, no falloff with depth; an approximation, labeled).
- **Larger blur at card edges (#749, #750 CPU).** A disc kernel row is one run of constant weight; the visible part of a pupil
  row is a set of intervals, so an edge site sums rows by prefix differences of the surface's spectral radiance, and shaped
  kernels by runs of equal weight. Bounds 512 (disc) and 128 (shaped), checked before allocation, exported as
  `LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites` and per surface by `calculateLayeredChartKernelRadii` (#764).
- **`chartSize` (#761).** Places the cards in chart units (u = ±1 at the chart's edges at the subject distance); the far surface
  continues beyond the chart.
- **A catalogue lens (#741, #748).** Each surface's blur is the lens's own bokeh (blades, spherical aberration, the cat's eye per
  field zone on the full method) at its signed blur less the PSF's balancing defocus, and the lens's PSF, with its axial and
  lateral color, follows the sum per field zone (64 zones along the long side fast, zones of one site full, for the capture and
  the view; the existing entries `lens.catalogue/view-psf-zones` and `lens.catalogue/cats-eye` cover it). `lens.focusScatter` and
  `lens.catalogue.breathing` apply; the `scene.layers` assumption reports `catalogue.breathingScale`.
- **Camera motion (#746).** Camera rotation and hand shake turn each look direction by one rotation matrix per instant; each
  temporal midpoint is one layered sum (8 fast, 16 full, as on flat scenes), every row of a rolling shutter at its own instants.
  Work above 2²⁴ layered sums is refused with its numbers; `estimateDisplayViewRender` counts the midpoints.
- **On the GPU (#750).** With `gpu` `"auto"` or `"require"`, a layered view on the planar map sums its taps and sites in float32
  within the a-priori bound the result reports; each tap's visibility is the CPU reference's, computed on the host in float64.
  Its own on-demand chunk; the `prepareDisplayView.gpu` entry covers it (docs/WEBGPU.md, "Layered chart scenes on the GPU").
- **Faster whole-frame captures (#751).** A layered capture takes the tabulated native RAW path: each site's expected electrons are
  the layered signal of the capture's own lattice, checked at one site per CFA phase against the environment chain within 1e-9.
  The issue's frame (192 × 128 output) in 22 ms instead of 238 ms (Apple M5 Pro, Node 26.13.1), the same RAW codes.
- **Tap to focus (#747).** `calculateLayeredChartSurfaceAt({ scene, aspect, u, v })` gives the surface the chief ray through a
  frame point sees and its distance along the axis; `calculateLayeredChartSurfaceAtPixel` maps an output pixel through the
  request's lens first (`null` where it sees no scene). The first export bundles without the lens catalogue.
- **In-focus mask (#752).** `view.focusMask: true | { circleOfConfusionMm }` returns a score per display pixel,
  max(0, 1 − c / c₀), from each pixel's chief-ray surface (a single-plane scene: one value), c₀ the frame's diagonal / 1500 by
  default. Analytic: the same fast or full, on the CPU and the GPU; labeled a geometric thin-lens guide.
- **Seams (L0).** The layered sum is split into its modules (geometry, radiance, visibility, edge sum), bit for bit.

### Capture and display view

- **Motion with diffraction and the four-spot filter at full quality (#761, #762).** Camera motion, hand shake or a moving
  subject with `lens.diffraction`, the four-spot filter and a box render at full quality where the per-tap quadrature passed
  100,000 scene queries per site: the scene provider sums the taps on the site lattice at each instant (the same terms in
  another order), within a 64 MiB band budget; a region too wide for it is refused with the numbers. The refusal over the
  per-site bound names its factors (`facade-19`); field zones' kernels are built once per band (`facade-12`); the image-space
  defocus provider's values no longer depend on the window (`facade-14`).
- **Display views of the same requests (#767).** The view counts its scene queries as the capture does, without the diffraction
  taps where the capture sums them on the lattice; each site's expected electrons equal the capture's within 1e-9 relative
  (measured 3.9e-15). A catalogue lens with motion and the filter over the bound, `motion.subject` under a rolling shutter or
  rotating, and a count over 100,000 without the taps stay refused.
- **Faster full-quality catalogue-lens and mixed-light frames (#760).** A catalogue view's lens PSF is resolved per site in one
  batch from the full-quality code (`facade-08`), and a radiance scene sums its taps from a tap-major kernel table, with the
  same results; the flare veil's frame mean is computed once for the regions and parts of one request (`facade-13`).
- **#711: rolling shutter with defocus.** The row blocks of the regrouped lens signal let the view's per-pixel memo replay real
  pixels; on #711's region the rolling, out-of-focus render 5.82–5.88 → 4.69–4.70 CPU s, 2.56–2.68× the in-focus render
  (target 3×, met); byte-identical.
- **Rotation quadrature (`sensor-28`, #753).** The exposure windows and geometry are resolved once for all phases: 256 phases ×
  1 point 1.9 → 1.1 ms, bit for bit.
- **Kit loads (`facade-18`).** The four other on-demand modules load through the kit loader and its error.

### Processing and false color

- **`simulateTypicalProcessing` (#740).** Phone-style processing of a burst of DNG frames as a simulation of typical stages, not
  of a device: the frames' mean before the demosaic, `developDngImage`'s development, bilateral noise reduction, Durand–Dorsey
  local tone mapping and a saturation gain in linear light, then `developDngImage`'s tone curve and encoding. One frame with
  every stage off equals `developDngImage` bit for bit. New fast method `simulateTypicalProcessing/local-tone-mapping`: the
  paper's downsampled piecewise-linear bilateral filter fast, the direct bilateral filter full, refused above 2 × 10¹¹ tap
  evaluations. Its code loads on demand in its own chunk (docs/PROCESSING.md).
- **False color with noise (#743).** `simulateFalseColor` takes `measure.noise`: `result.noise` reports `withNoise` (the
  capture's noisy mosaic, demosaiced), `noiseOnly` (a full-color sensor with noise, without a demosaic) and `demosaicOnly`, each
  against the noise-free full-color reference. The noisy mosaic is the RAW of `simulateCapture` at `fast: false` and the seed.
  Loaded on demand in its own chunk; without `measure.noise` the result is unchanged.

### Bundles and calculations

- **#765.** `calculateProgramLine` reads only the tiers' exposure side (`equipment/generic-tier-exposure.ts`): 24,838 → 14,500 B,
  results pinned by 135 hashes. `calculateIdealLensDetailLimit` is `calculateDetailLimit` for an ideal lens in a module without
  the lens catalogue (4,954 B).
- **#658.** The WGSL savings above; the Speed, Quality and lens shaders' tokens are unchanged (17 pinned lexer hashes), and their
  text needs the SwiftShader and hardware runs (Gates).

### Gates and tests

- **Shard weights (#742).** Re-recorded from two 2.28.0 coverage runs (the mean of each file's two times); the recorder keeps a
  file no report times and drops removed files. New files are entered by hand (local time under coverage × 2.8).
- **#755.** The lens offset-expansion test is back in coverage runs as six files; the coverage-exclusion helper is removed.
  `display-view-speed-gpu.test.ts` is split in two (it recorded 908 s on CI). The `combined` display-view hash locks kept for
  2.28.0 are removed; `samples` and `internals` locks are unchanged.
- **WebGPU.** The layered GPU suite joins the SwiftShader conformance run; the shader-text changes of #658 and the layered passes
  are run on SwiftShader and on hardware (docs/WEBGPU_DEVICES.md).

### Site and docs

Code examples on the documentation site are syntax-colored at build time on a dark ground (#757; new site development
dependency highlight.js 11.12.0, recorded in THIRD_PARTY.md); the site uses the Photivra icon files and a theme color (#758);
docs/COLOR_PATCHES.md names the closest reference colors by set and kind, not by brand (#756). docs/LENS_CATALOGUE.md states the
display view's fast method correctly (`facade-20`).

## 2.28.0 — published November 22, 2026

A minor release: lower CPU cost of full-quality and batch figure renders (#670, #731, #734, #735, #684, #722), catalogue-lens
display views on the GPU (#661), the false color of a demosaic (`simulateFalseColor`, #739), a render estimate
(`estimateDisplayViewRender`, #660), and the low-severity fixes of the 2.27.0 review (#698–#703). It is minor because it adds
7 root exports (2,110 → 2,117; runtime exports 722 → 725) and new result fields, adds two fast methods
(`lens.diffraction/kernel-window`, `lens.catalogue/view-offset-expansion`) and changes some outputs and refusals (listed first
below); nothing is removed from the root and no export changes kind. See the
[2.28.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_28_0.md).

### Output and behaviour changes (migration)

Each item is described in its entry below.

- **Diffraction's default kernel window follows the flag (#732, new fast method `lens.diffraction/kernel-window`).** Fast
  requests without `kernelRadiusSamples` take the Airy window to the second dark ring; their samples change, mostly by one level.
  `fast: false`, the exports, `simulateIdealReference` and an explicit radius are unchanged.
- **The catalogue-lens PSF takes the exact cell integral (#674, profile 1.1.0).** Stopped-down `lens.catalogue` renders change;
  small pixels at large f-numbers that were refused now render.
- **Full-quality display views (#670).** `fast: false` takes the per-tap chart signal and the regrouped defocus disc; the
  registry entries `chart.signal/view-per-tap` and `lens.defocus/view-regrouped` are removed from
  `SIMULATE_CAPTURE_FAST_METHODS`, and `view.signal` and `view.defocus` no longer report them as fast. `fast: false` samples
  change by one level in at most 2 of 99,072 samples in the measured cases.
- **A fast catalogue-lens region takes the whole frame's method (#733)**; some small frames now take the exact one.
- **New default fast method `lens.catalogue/view-offset-expansion` (#685)** for catalogue-lens views with several query
  offsets; `view.lensPsf.offsetMapping` reports it. Samples of the measured cases are unchanged; the default-flag `sceneLookups`
  of the two catalogue cases of `test/figure-batch-hash-locks.test.mjs` rose (6,560 → 11,968 and 15,608 → 20,956).
- **Joins of region parts check the parts (#728).** sRGB parts (fast by the format default) joined into an exact DNG or JPEG are
  refused; parts are keyed by their resolved request (key order, written defaults and a still request's temporal count do not
  matter); exact parts under a `fast: true` join with camera rotation are refused (another temporal sample count).
- **Widened unions:** `ExposureResolutionConstraint` gains `"program-line-minimum"` and `"program-line-maximum"`
  (`foundation-07`); `DisplayViewGpuFallbackReason` gains `"gpu-validation"` and `"out-of-memory"` (#692).
- **33 result and refusal texts are shorter (#658);** bytes and numbers are unchanged.
- **Metric print sizes (#717)** ask for the same pixels as the same size in inches.
- **Report fields:** range ends within 32 ulp are not clamped (#681); a still request reports `{ requested, used: 1 }` temporal
  samples (#729); a `motion.subject` at rest renders as the still scene and is no longer listed in `diagnostics.options` (#688);
  program mode with a fixed ISO names the line's end (`foundation-07`). New fields: `raw.expectedSignal.sum` (#731),
  `region.fast`, `region.requestKey` (#728), `view.lensPsf.offsetMapping` (#685) and, on a `webgpu-f32` render whose lens passes
  map every query offset through the lens (the full method's mapping, within the CPU fast method's 1e-6 go/no-go; not part of the
  GPU's a-priori bound), `view.execution.offsetMapping: "lens-mapping-per-offset"`, `clippedSitesKept` (#679, #719),
  `exposureBracketRealizedOffsetStops` (#680).
- **Automatic exposure uses portable math (`foundation-06`):** 2 of 76 measured requests' settings move by 1 ulp.
- **GPU results (#716, #661, #692, `gpu-05`).** Image-plane prints keep the GPU's value inside its bound; catalogue-lens views in
  field zones render on `webgpu-f32`; `gpu: "auto"` falls back on a compile or out-of-memory failure;
  `setWebGpuEnabled(false)` also stops earlier accelerators and prepared views.
- **Deeply frozen shared records** (#682, #683, #722, `optics-06`): writing into a resolved sensor profile now throws a
  `TypeError` in strict-mode code; copy each nested part you change.
- **Now resolve (refused before):** #672, #673, #680, #718, #671, #678, some Brown–Conrady inverses (#724), `foundation-11`,
  `sensor-20`, #674.
- **Newly refused inputs** (each with a domain error; described in the entries):
  - *Capture and facade:* #728's parts; `simulateFalseColor` with `fast: true` at the top level or on an option record (#739);
    #720, `capture-14`, `capture-15`, `capture-17`, `capture-20`, `capture-29`, `capture-30`, `capture-31`.
  - *Processing:* a Durand–Dorsey image that needs more than 4,096 intensity nodes (`capture-11`; 2.27.0 rendered it with wider
    node spacing); non-finite results of the tone and fusion passes (`capture-10`).
  - *Sensor:* #712, `foundation-04`, `sensor-02`, `sensor-12` to `sensor-19`, `sensor-21`, `sensor-22`, `sensor-25`; with
    `sensor-13`, a spectral channel record whose optional field of another kind is present as `undefined` (2.27.0 accepted it; a
    radiometry requirement accepts it again).
  - *Exposure and colour:* `foundation-08`, `foundation-09` (white-balance fields read by truthiness before), `foundation-10`.
  - *Optics:* #686 (β above 1e5), #687, #726, `optics-08`, `optics-14`, `optics-15`, `optics-17`, `optics-19`, `optics-24`.
  - *Input bounds:* work and memory limits on DNG import and rewrite, release sequences, temporal samples, composite charts
    and diffraction profiles (Input bounds, below).

### New API

- `simulateFalseColor(options, measure?)`, with `SimulateFalseColorOptions`, `FalseColorResult` and
  `SIMULATE_FALSE_COLOR_LIMITS` (#739; False color, below).
- `estimateDisplayViewRender(prepared, view)`, with `DisplayViewRenderEstimate` and `DisplayViewCountRange` (#660; Display view, below).

### Sizes

Measured on the capture worker's shape (`test/capture-bundle.test.ts`) with the measured bundler version (rolldown 1.2.14),
Node 26, gzip. 2.27.0's rows were measured with rolldown 1.2.9.

| Row | 2.27.0 (rolldown 1.2.9) | 2.28.0 | Limit (2.27.0's) |
| --- | --- | --- | --- |
| fast worker | 338,380 B | **338,840 B** | 338,900 B (338,900 B) |
| on demand | 51,999 B | **51,977 B** | 52,000 B (52,000 B) |
| export kit | 10,399 B | **10,395 B** | 10,400 B (10,500 B) |
| lens passes (#661) | (no row) | **10,200 B** | 10,200 B (none) |
| false color (#739) | (no row) | **5,094 B** | 5,100 B (none) |

The on-demand row is 51,977 B: #658's 49,400 B target was not met, and #658 stays open. The lens passes and the false-color
body are on-demand chunks of their own, each measured as its own row; a bundle that imports `simulateFalseColor` adds 348 B to
its first load, and one that imports `estimateDisplayViewRender` 1,655 B.

### Benchmarks

`docs/benchmarks/2026-11-21-figure-batch-2.27.0-2.28.0.json` records the #670 set (22 parts, `fast: false` first, then the
default flag) on 2.27.0 and 2.28.0 in paired runs, and the whole figures `frame-768` and `dof-near-s1` on 2.28.0. Part tier,
CPU seconds of the 22 parts, 2.27.0 → 2.28.0: `fast: false` 435.3 → 190.1 (0.44×);
default flag 94.2 → 57.1 (0.61×). Whole figures on 2.28.0, `fast: false`:
`frame-768` 83.3 CPU s and `dof-near-s1` 70.7 CPU s (6 workers; the 2.27.0 record has 256.8 and 1,535.5 from another session). Per-part figures are in the record. Times are host-dependent and the
benchmark is not run by CI.

### Known limitations

- **GPU hardware run: conformance and the `app-lens` acceptance case.** The conformance suite (`npm run test:webgpu:hardware`)
  passed 205 of 205 tests on an Apple M5 Pro (WebGPU on Metal, Chrome 158, macOS 27.2.1) on the release commit 0aa0e00, #661's
  lens passes (7 of 7, the catalogue part's GPU time 0.57× the prime's) and #716's changed GPU results included. The preview
  acceptance's `app-lens` case (`accept:gpu:hardware -- --charts app-lens --options speed`) passed 2 of 2 on the same device on
  4ec2508 (0aa0e00 with a documentation-only commit), the GPU's expected images identical to the CPU reference's; the other
  acceptance cases were not run on hardware (docs/WEBGPU_DEVICES.md).
- **Brown–Conrady inverse (#724, `optics-13`).** For some targets within 1e-12 of the envelope that 2.27.0 inverted, the inverse
  now throws (7 of 40,000 seeded cases).
- **A `motion.subject` at rest (#688)** is no longer listed in `diagnostics.options`.
- **Targets not met:** #658's on-demand target (above); #711's out-of-focus rolling-shutter region stays above 3× its in-focus
  time (#711, Display view).

### Gates

- **Coverage, shards and conformance; no package, API, output or bundle change.**
  - *Coverage gates decide per shard (#666, with `ci-07`).* Each coverage shard uploads one part, its blob report or a marker
    naming the `coverage` proof it found; `.github/coverage-parts.mjs` merges ten blobs with the thresholds enforced, passes a
    mix of markers and blobs on the proof, and fails on a missing, doubled or unknown part. `publish.yml` no longer reads a
    matrix job's output (the 2.27.0 publish run failed its gate on that), `ci.yml`'s merge-queue path has the same decision, and
    `verify (lts/*)` names a new proof only after a merge. Proof names keep the exact Node.js release.
  - *Test legs in four parts (#668).* The plain test legs run in four parts, and CI timeouts are scaled by 3.
  - *Shard start order (#665).* A test file without a recorded time starts first in its shard; the `alone` list is empty; a test
    fails while a test file has no recorded time in `test/shard-weights.json`, or when a recorded time passes 900 s (#693).
  - *The longest coverage file is split (#693).* `test/display-view-lens-catalogue-regrouped.test.ts` becomes `-1` and `-2`
    (the uniform-window check by lens set; same cases, bounds and timeouts). Its weight is divided between the halves until the
    weights are re-recorded from the first green CI run after the split.
  - *WebGPU conformance (#713).* It also runs on pull requests that change `src/facade/display-view*.ts`,
    `src/facade/simulate-display-view.ts`, `test/helpers/` or `scripts/lib/wgsl-minify.mjs`, and the publish workflow's new
    `WebGPU conformance proofs` job stops a release unless all three parts passed on the tagged tree (CONTRIBUTING.md).
  - *Display-view hash locks (#697).* Each case locks `samples` (image bytes) apart from `internals` (float64 values and
    diagnostics), recorded at 2.27.0's results on x64 and arm64; every earlier lock is kept beside them for this release and
    holds unchanged. A change that claims "samples unchanged" must leave every `samples` lock as it is
    (docs/NUMERICAL_CORRECTNESS.md).
  - *Proof uploads and the macOS check (`ci-20`, `ci-21` in #703).* A failed proof upload no longer fails a job whose work passed;
    `hash locks (macos-latest)` drops `continue-on-error` and is documented as the blocking required check it is.
- **Browser surface and WebAssembly; no package, API, output or bundle change.**
  - *Browser-surface gate (#695, with `capture-12`).* The walk from `src/index.ts` follows `import()` and `require()` as well
    as static imports (339 modules on this tree, the published modules loaded only on demand among them), fails on every Node
    built-in and on any non-relative specifier, names a published `src/` module that no import reaches, and type-checks `src/`
    (without `src/api/`) without Node's type definitions (`tsconfig.browser.json`), so a Node global such as `process` fails. The
    walk is in `scripts/lib/browser-surface.mjs`, with tests. `src/` is unchanged; it already compiles without Node's types.
  - *WebAssembly stays limited to the opt-in JPEG XL decoder (#659).* `npm run check:browser-surface` fails when any file
    under `src/` names the `WebAssembly` global, a `.wasm` file or `application/wasm` in code or strings, or imports a module that
    is not a relative engine module, and when a file other than `src/capture/jpeg-xl-tiles.ts` mentions WebAssembly at all
    (`scripts/lib/webassembly-boundary.mjs`); `test/webassembly-boundary.test.ts` proves the scanner fails on 15 forms and keeps
    `jxl-oxide-wasm` to the JPEG XL DNG test; `pack:check` refuses a packed `.wasm` file or any dependency field. README.md and
    THIRD_PARTY.md state the limit, and the three native-capture "Path B" documents note that an engine-side WebAssembly
    executor is not permitted while it stands.
- **Gates the documentation site needs (#694, #709, #696, `ci-11` in #703).** `docs:check` resolves absolute links to the
  repository again (#694: its pattern named the former repository) and fails if it resolves none; heading ids come from the
  shared `scripts/lib/anchors.mjs`, which skips fenced code (#709). The identity gate reads every tracked text file and any host
  domain (#696). The licence gate reads more than one lockfile (`site/package-lock.json`) and refuses a compound expression with
  `AND` (`ci-11` in #703). Their logic has unit tests (`scripts/test-gates.mjs`). A change confined to `site/` or `docs/design/`
  runs no engine tests (`.github/ci-scope.mjs`).
- **Low-severity tests, CI and scripts findings (#703); no package, API, output or bundle change.**
  - *A leg skips by major (`ci-08`):* `--same-as-primary` compares the leg's Node.js major with the primary leg's (24) from its
    own runtime, with no network call (supersedes the patch-level wording of #231).
  - *Orphan API pages (`ci-09`):* `generate-api-reference.mjs --check` fails on a page in `docs/api` it no longer generates.
  - *A path named in a comment is not "read by a test" (`ci-10`):* `.github/ci-scope.mjs` strips comments before it looks.
  - *Tests:* the on-demand kits' load-failure path (`ci-12`, `kitLoader`, exported for its test only); lean-executor tests require
    success (`ci-14`); `test/image-plane.test.ts` runs a test alone (`ci-23`); the two opt-in tests run nightly in
    `native-performance.yml` (`ci-13`).
  - *Gates:* the SPDX-header gate reads `test/`, `.github/` and the root's source files (`ci-15`); `verify` sets
    `fail-fast: false`, checked by `.github/node-ci-roles.mjs` (`ci-19`); the packed-consumer check refuses the five dependency
    fields `pack:check` refuses, from one shared list (`ci-22`).
- **Workflows; no package, API, output or bundle change.** `main smoke` sets up Node 24, the line `verify (lts/*)` names its
  coverage proof by, so it finds the proof; `verify (lts/*)` requires the scope's tests output to be `true` or `false`;
  `.github/ci-scope.mjs` and `.github/ci-proof.mjs` compare their entry by `pathToFileURL(realpathSync(argv[1]))`, as
  `coverage-parts.mjs` does since #666; `publish.yml` pins `actions/upload-artifact` v7.0.2, as the other workflows do.

### Site

- **Documentation site (#669); no package, API, output or bundle change.** `site/` builds `https://engine.photivra.com/` from the
  repository's own files (design: docs/design/engine-site.md): the README's opening, install and Node support, the quick start
  and nine guides (the three long documents one page per section), one page per API module with a task index, a search page
  that is a complete A to Z index without JavaScript and filters as you type with one small script, release notes from this
  changelog, and the license, notices and third-party inventory. Two figures are the output of guide code blocks, run unchanged
  by the engine built from the same commit. No cookies, no requests to other hosts, a Content-Security-Policy on every page,
  self-hosted Inter subsets (THIRD_PARTY.md) and Tailwind CSS compiled at build. The site's development dependency tree
  (`site/package-lock.json`, with `tslib` under 0BSD, development only) and its icon are approved. `.github/workflows/pages.yml`
  checks every build (HTML validation, links, metadata and sitemap, size budgets, a browser pass with axe-core, Lighthouse
  floors) and deploys after a successful npm publish, or from `main` when the changelog's newest section is the published
  version. The deploy job runs only when the repository variable `PAGES_DEPLOY` is `true`, and a manual run deploys only from
  `main` (docs/DEVELOPERS.md).
  - `docs/COLOR_PATCHES.md` gains a display-view example (the home page's picture); `docs/LAYERED_SCENES.md` says why its
    example's star centers alias.

### Sensor

- **The generic tier assets are frozen as built (#682).** The tier evidence and limitation records, which every tier profile and
  every capture's `provenance.evidence` share, were writable until the public catalogue was first asked for, so one write to a
  result's provenance changed it for every later capture. The presets of both versions are now deep-frozen when they are built.
  No value or output changes.
- **`SENSOR_PROFILES` is frozen all the way down (#683).** Its nested records (`readNoise`, `fixedPattern`, `goodFor`,
  `provenance`) were writable, and the fixed-pattern records are shared by several profiles, so writing into a resolved profile
  changed the catalogue and its siblings for the rest of the session. Writing into a resolved profile now throws a `TypeError` in
  strict-mode code. A modified copy still works; copy each nested part you change (docs/SENSOR_PROFILES.md).
  `SIMULATE_CAPTURE_FAST_METHODS` had the same shallow freeze; the facade's change freezes it (Facade, below). No value or output
  changes.
- **An exposure met exactly at a range end is no longer reported as held there (#681).** When the ideal ISO, shutter or
  f-number came out a few ulp past a range end (ISO 100 as 99.99999999999997, ISO 25 600 as 25600.000000000033), the
  resolvers reported `clamped` and `"iso-minimum"`, `"iso-maximum"`, `"shutter-…"` or `"aperture-…"` for an exposure on target;
  in program-mode daylight about a third of captures did. Within `settingEquals`' tolerance (32 ulp) the end is now met:
  `clamped: false`, `limitingConstraint: "none"`, `quantized: false`. Only these report fields change (in a 600-capture sweep of
  program, shutter and aperture priority, 72 reports and no settings, ideal values or residuals); samples and RAW codes are
  unchanged. One digest of `test/program-line-lens-range.test.ts` (the `exposure` of `catalogue50`) is re-pinned for it.
- **Photosite-scale consistency checks fail when they should (#712).** `calculateSensorEqeElectronRate` and
  `calculateSensorResponsivityPhotocurrent` compared radiant powers with a tolerance that is absolute (1e-10 W) below 1 W, so at a
  photosite (about 1e-15 to 1e-10 W per bin) every pair compared equal: a reduction passed with another chain's operating-range
  authorization, or with per-bin contributions and a total that do not match it. Their three power checks each (per-bin
  contribution, total, operating-range node values) are now purely relative (1e-10; two zeros are equal). Chains the engine builds
  are accepted as before; only inconsistent inputs that were wrongly accepted are now refused. No output change.
  The native capture's lean environment path (`src/capture/native-environment-lean.ts`) makes its per-bin contribution and
  total power checks the same relative way, so it takes the main path's decisions; every hash lock holds.
- **A sensor-profile field named like an `Object.prototype` member is an unknown field (`foundation-04` in #699, `sensor-02` in
  #701).** `sensor.profile` with `constructor` or `toString` was accepted, and `valueOf`, `hasOwnProperty` or an own `__proto__`
  (from `JSON.parse`) threw a plain `TypeError`; each now fails with "Unknown sensor.profile field: <name>."
  (`InvalidConfigurationError`), also through `calculateSensorProfileFrame` and `resolveSensorProfileIsoSettings`. No output change
  for valid requests.
- **Low-severity fixes (#701).** No output change for valid requests; hash locks and image bytes unchanged. The duplicated
  site-applicability, temperature-applicability, uncertainty and reference-conditions parsers are now one copy each.
  - *Domain errors for missing nested records (`sensor-11`).* Exported sensor primitives that read a missing or null nested
    record (compatibility, sensor, wavelength range, quadrature node, exposure binding and rate identity, raw code, centre site,
    sample, site, sample point, capture mode and its dependencies, sample index, grouping anchor, response uncertainty) now fail
    with `InvalidConfigurationError` or `InvalidScientificInputError` instead of a plain `TypeError`.
  - *Sparse arrays (`sensor-12`).* `siteChannelIds`, `interFrameSensorOffsetsNativeSamples.value`, a stabilization trajectory's
    `samples` and a system profile's `axisResponses` with holes are refused.
  - *Fields of another kind (`sensor-13`).* A spectral-response channel and a radiometry-readiness requirement may carry only
    their own kind's or representation's fields; a stray field is refused instead of dropped. A radiometry requirement's field
    of another representation that is present with the value `undefined` counts as left out, as in 2.27.0; on a spectral-response
    channel such a field is refused (2.27.0 accepted it).
  - *Misspelled motion keys (`sensor-14`).* The translation-parallax and extended-object quadratures refuse unknown keys in scene
    samples, points, three-component vectors and `frontoparallelPlane` (a misspelled `subjectVelocityMPS` no longer makes the
    subject still).
  - *Operating range and compatibility (`sensor-15`, `sensor-16`).* `assessSensorResponseOperatingRange` refuses a reduction
    without a finite wavelength range or, for a per-spectral-bin model, without bins; the compatibility check parses
    `operatingConditions` (known keys, angle 0 to 90°, polarization) and refuses an unknown `responseScope`
    (`InvalidConfigurationError`). The operating-range profile's reference-condition messages now read as the response profile's.
  - *RAW code samples (`sensor-17`).* `createSensorRawCaptureSample` requires an integer `rawCode` in
    [0, `digitalSaturationCode`] with integer black and saturation codes; the reconstruction refuses a non-number sample value
    instead of coercing a string.
  - *Video timing (`sensor-18`).* The shutter-angle helpers and `resolveVideoFrameSequence` refuse timings that overflow,
    underflow or collapse to a zero-length exposure at extreme accepted frame rates.
  - *Stabilization (`sensor-19`).* `calculateStabilizedCaptureTemporalSamples` refuses a zero or negative local exposure duration.
  - *Sampling-aperture fit (`sensor-20`).* The "within one lattice cell" test allows 8 ε of the pitch, as the imaging-area fit
    does: apertures touching the cell edge exactly in decimal are accepted (0 of 4,755 refused, from 511).
  - *Timing constructors (`sensor-21`).* `parseCaptureModeTimingProfile` requires a positive traversal and rolling skew;
    `createRollingShutterCaptureExposureSchedule` validates `shutterMechanism`.
  - *Air refractive index (`sensor-22`).* `phaseRefractiveIndex` must be from 1 through 1.01 (a documented sanity bound;
    standard air is about 1.00029).
  - *Dark-current table (`sensor-23`).* A log-linear table whose rate ratio overflows or underflows is evaluated in
    logarithms; other tables keep the same expression and bits.
  - *Lower code clamp report (`sensor-24`).* `lowerCodeClampApplied` is also set when the ADC stage clamps below 0 before a
    declared digital gain; codes unchanged.
  - *ADC bit depth with INL (`sensor-25`).* `sensor.adcBitDepth` other than the readout's is refused, naming
    `sensor.adcBitDepth`, when the ADC declares integral non-linearity (no built-in body does).
  - *Prepared contributor resolver (`sensor-27`).* The RAW-frame and producer paths parse the colour-sampling binding and
    capture mode once per frame: 3.9 → 0.48 µs per site on a 960 × 640 raster; results identical.
  - *Docs (`sensor-05`, `sensor-26`).* docs/SENSOR_PROFILES.md's SNR column is regenerated from
    `calculateSensorFigures({ profile, iso: 3200 })` (Professional tier 15.1 → 15.6) and checked by a test;
    docs/STABILIZATION.md says the rotation mapping rejects only rays on or behind the camera plane.

### Exposure and colour

- **Automatic exposure resolves to the same bits on more Node.js lines (`foundation-06` in #699).** The program line's
  log-interpolation of aperture and shutter, the ISO offset, the meter target and its compensation, and the centre-weighted and
  highlight-weighted meter policies take the engine's portable `log2`, `exp2` and `pow` (src/core/portable-math.ts) instead of
  V8's `Math.log2` and `Math.pow`, whose last bits differ between V8 12, 13 and 14. Manual exposure is unchanged.
  - *Measured effect* (the review's sweep, 76 requests, 24 × 16 Siemens star, DNG: aperture and shutter priority, program, Auto
    ISO): on each of Node 22.13, 24.19 and 26.13 (and x64 Node 24.1 under Rosetta, the same as arm64 Node 24.19), 2 requests'
    settings move by 1 ulp (aperture priority at +1/2 stop on Node 22, −1/2 stop on 24 and 26, its shutter; program at 6,680
    lux, its f-number on 22, and so on); no DNG byte changes. Settings that differ between Node 22 and Node 24/26: 4 → 2. The two
    left (program at 58,568 and 46,989 lux, 5 and 10 ulp) come from the meter's zone signal (2 ulp apart: the scene radiance it
    reads uses `Math`); docs/NUMERICAL_CORRECTNESS.md lists them. `test/exposure-settings-portable.test.ts` locks three
    requests' settings as IEEE-754 hex, the same on Node 22, 24 and 26. No hash lock moved (arm64 and x64).
- **Low-severity fixes (#699); no output change for valid requests except the report field of `foundation-07`.**
  - *Meter targets (`foundation-08`).* The exposure-mode resolvers refuse a resolved target whose `requiredExposureScaleToTarget`
    and `exposureOffsetStopsToTarget` disagree by more than 1e-9 stops (`InvalidScientificInputError`; such a target was placed by
    the stops in program and full auto and by the scale elsewhere), a `sourceMeterSnapshot` with a missing or non-string
    identifier or an unknown `sourceKind` (`InvalidConfigurationError`), and a non-finite `baseTargetRelativeSignal`,
    `meteredRelativeSignal` or `exposureCompensationStops`. Engine-built targets resolve unchanged.
  - *White-balance states (`foundation-09`).* `resolveManualWhiteBalance` refuses a missing `channelGains` and an unknown gain
    key; custom and auto white balance refuse a sample that is not an object and a `clipped` that is not a boolean
    (**newly refused**: `"true"`, `1` and `null` were read by truthiness); `createLockedWhiteBalanceState` refuses a `sourceState`
    that `parseResolvedWhiteBalanceState` refuses, so every lock parses again. Domain errors replace the plain `TypeError`s.
  - *Finite scalar results (`foundation-10`).* `calculatePlanckianSpectralRadiance`, `evaluateSrgbDecoding`, the BT.1886
    `decode`, `calculateFlashGuideNumber` and `calculateFlashPowerForDistance` throw `InvalidScientificResultError` instead of
    returning `Infinity` or `NaN`; Planck's law gives 0 where λ⁵ underflows against an overflowed exponential.
  - *CCT at the Duv limit (`foundation-11`).* `calculateCorrelatedColorTemperature` reads back a chromaticity made at
    |Duv| = 0.05 (within 1e-12 of the limit, Duv reported clamped to ±0.05); before, 19 of 31 such points threw.
  - *Quadrature (`foundation-12`).* `createColorimetricMidpointQuadrature` returns one node when the maximum subinterval is far
    wider than the range (it returned none from 1e12 nm).
  - *Shared checks.* Duplicated checks in the resolver, white balance, colorimetry and Auto ISO slowest-shutter code now call the
    shared record-validation functions (same messages and error classes); an array `camera` in a Kelvin white balance now fails
    with "camera must be an object.".
  - *Program-line ends (`foundation-07`).* Program mode with a fixed ISO reports `targetResidual.limitingConstraint`
    `"program-line-minimum"` or `"program-line-maximum"` when the target lies beyond the line and no aperture or shutter limit
    was hit (it reported `"none"`); settings are unchanged. **`ExposureResolutionConstraint` widens** with the two values: an
    exhaustive `switch` over it needs the two cases (docs/USAGE.md, "Program Auto with manual ISO").
  - *Typed arrays in a result (`foundation-13`).* The result envelope's finite checks scan a typed array with its own `some()`
    instead of one `Object.keys` string per element, which is faster for large arrays. Same answers and the same reported path.

### Capture

- **Capture, processing and output.** No output change for a request that renders today unless an entry says otherwise.
  - *One-frame panorama (#671).* `createPanoramaTask` with one frame and the default `exposureCompensation: "gain"` completed
    the stitch and then failed with "Processing progress accounting disagrees with its plan."; its plan no longer counts the
    gain pass that runs only for two or more frames. Results for two or more frames are unchanged.
  - *Row bands of a large capture (#678).* `calculateNativeRawRowBands` refused every plan that carried `maximumPixels`
    ("unknown field"), which every capture above 24 MP needs; it now checks a plan against the one field list of `NativeRawPlan`.
  - *White-level bookkeeping by phase (#721).* The tabulated native RAW loop (the default for chart scenes) records each site's
    white level by its 2 × 2 CFA phase from `x` and `y` instead of recovering the phase from the row-major index; the per-site
    check that all sites of a phase agree stays. Slightly faster on chart captures; RAW codes, white levels and sRGB samples
    identical (SHA-256).
  - *Fixed-pattern noise per row and column (#689).* The native capture takes each site's row and column offsets from a value
    computed once per row and column (row + column, in that order, as before) and draws every fixed-pattern value from one
    reseeded stream instead of a new one per value, so `sensor.fixedPatternNoise: true` costs less. RAW codes identical (new
    SHA-256 locks, recorded on the unchanged code).
  - *DNG development colour loops (#677).* `developDngImage`'s camera → sRGB loop, its two ProPhoto → sRGB loops and the
    RGBTables pre-pass use scalar locals instead of two arrays and a closure per pixel; every product and sum keeps its operands
    and order, so development is faster, fast and exact (AHD); samples and `clippedPixelCount` identical.
  - *Linear encoding with a full-scale white code (#718).* `calculateLinearCaptureEncoding` refused about 7 % of reference-white
    values with `referenceWhiteCode: 65535` ("cannot represent the declared finite range"; `65535 / (65535 / 0.9)` is one ulp
    below 0.9). The largest representable value is now never below reference white. A wrong refusal becomes an encoding; codes of
    inputs that encoded before are unchanged (docs/LINEAR_CAPTURE_ENCODING.md).
  - *Metric print sizes at a manual or lab PPI (#717).* `calculatePrintPlan` asked for up to one ratio unit more pixels for a
    size in mm, cm or m than for the same size in inches (`30.48 × 10 / 25.4 × 300` is `3600.0000000000005`): a false
    `insufficient-native-pixels`, a false `exact-provider-density-has-no-integer-raster`, or a recommended raster a few pixels
    larger. A pixel count within 4 ulps of a whole number is now that number, the rule crops already use. **Output change** for
    those inputs only: their minimum and recommended rasters drop to the inch result, and some refusals become `ready`
    (docs/PRINT_PLANNING.md).
  - *What-if clipped sites labeled (#679).* `simulateDngRawWhatIf` keeps sites clipped in the photo at the white level, as
    before; a new `clippedSitesKept` counts them when the simulation has less signal (light × ISO factor below 1), and an
    assumption names the count and the bound (white is an upper bound; they would read between black + factor × (white − black)
    and white). Label only; codes unchanged (docs/IMPORT_AND_PNG.md).
  - *What-if noise check that cannot measure (#719).* When the noise check is on and the file's noise cannot be measured (too
    few smooth blocks, or no positive fitted variance as in noise-free data), `simulateDngRawWhatIf` still allows it and now adds
    the assumption "The file's noise could not be measured, so its NoiseProfile was not verified."; the docs no longer present
    `measuredToProfile: null` as only "check off". No result changes.
  - *RAW noise estimate memory (#723).* `estimateDngRawNoise` (run by default in the DNG what-if) measures one colour plane at a
    time, takes each plane's median before its block arrays exist, and reuses one scratch buffer in the MAD. A 6000 × 4000 RGGB
    mosaic: peak live typed arrays 426 → 164 MB (8.9× → 3.4× the 48 MB of RAW codes), time unchanged; every result number
    identical (new value locks recorded on the unchanged code).
  - *Release and focus inputs with a missing sub-object (`capture-20` in #698).* `resolveReleaseSequence`,
    `resolveFocusTargetObservation`, `setFocusLock`, `setManualFocusState` and `assessFocusReleaseGate` threw a raw `TypeError`
    or `SyntaxError` when a required sub-object (`drive`, `bracket`, `baseState` and its `exposure` and `automation`, the
    capability records and their axis grids, a focus `state` or its parts, `observation`) was missing; they now fail with
    `InvalidConfigurationError`. `baseState.automation` must hold `ae`, `af` and `awb`, each `"manual"`, `"locked"` or
    `"continuous"`, and `baseState.exposure` only its three settings (a stray field was copied or ignored before). Valid inputs
    resolve unchanged.
  - *Unknown bracket kinds (#720).* `resolveReleaseSequence` treated any `bracket.kind` other than `"none"` and `"exposure"`
    (a typo such as `"Focus"`, `"white-balance"`, or no kind) as a focus bracket and skipped the profile's focus-bracketing
    check, and accepted a non-array or sparse `focusStates` / `offsetsStops` (0 frames, or `requestedFrameCount: 2.5`). Each now
    fails with `InvalidConfigurationError`, as do fields of another bracket kind. Valid brackets resolve unchanged.
  - *Brackets on nominal setting grids (#680).* An exposure bracket whose exact setting (`base × 2^offset`) is not on a
    `discrete-values` grid was always refused, so third-stop ISO brackets never resolved on the generic bodies (400 × 2^(−1/3) =
    317.5 against 320) and some whole-stop shutter brackets failed on a nominal grid (1/62.5 s against 1/60 s). The frame now
    takes the grid value nearest in log₂ within 1/12 stop and reports `exposureBracketRealizedOffsetStops` beside the requested
    offset; farther values are refused as before. A wrong refusal becomes a sequence; sequences that resolved before are
    unchanged (docs/USAGE.md).
- **Captures with kernels take the per-tap sum, fast and exact (#731).** The tabulated RAW path of a capture with kernels
  (`lens.diffraction`, or a small `lens.defocus` disc) on a chart or material scene formed one set of kernel taps per lattice
  group, N² groups for an N × N box pixel aperture, so its time grew with N² where the display view's did not. It now takes the
  display view's per-tap sum of the pre-integrated spectral radiance (#643, #653) on every request, exports and `fast: false`
  included (no flag: the same sum regrouped). `raw.expectedSignal` adds `sum: "per-tap"`. The run-time check against the chain
  stays at 1e-9; per-site integration is unchanged.
  - *Measured effect.* Expected electrons within 1.5e-14 relative of the per-material sums (1.4 µm, f/8, 4 × 4 box, 32 × 24
    sites; `test/simulate-capture-per-tap.test.ts`). Samples: 0 changed in 18 captures (9 requests × both flags, 128 × 128
    regions, 884,736 samples) and in the five capture cases of the #670 benchmark, both flags. No lock moved (every capture, DNG,
    display-view and figure-batch lock holds on arm64 and x64).
  - *Speed.* Much faster for small pixels with a box aperture and diffraction, fast and exact. The spectral
    tiles are bounded by `PREINTEGRATED_CACHE_BYTES`.
- **Region results describe themselves and a join of parts checks them (#728).** The join of
  `serializeSimulatedCaptureDngFromParts` and `simulateCaptureFromParts` refused a part rendered by a fast method only when the
  caller set the optional `part.fast`, which the documented part shape `{ raw: result.raw, region: result.region! }` does not;
  and nothing identified a part's request. With `sensor.pixelAperture: "box"` or camera yaw, sRGB parts (fast by the format
  default) joined into an exact DNG were accepted and the DNG differed from the whole render (969 and 918 of 4,652 bytes,
  48 × 32); parts rendered at ISO 800, of another scene or another pixel pitch joined under an ISO 100 request. A region result's
  `region` now carries `fast` (a fast method ran) and `requestKey`: SHA-256 over the scene digest, the resolved exposure
  settings and noise seed, the native raster and pitch, the resolved spectral step, box and temporal counts, and the remaining
  options in a canonical form (object keys sorted; undefined values, empty objects, `fast`, `output`, `scene`, `signal`,
  `onProgress` and the options the key already holds resolved, `fNumber`, `shutterSeconds`, `iso`, the pixel pitch, the
  spectral step and the temporal count, left out). So the same request in another key order, with a default written out, or a
  still request that asks for more temporal samples joins; exact parts under a `fast: true` join with camera rotation are
  refused (they resolve to another temporal sample count). The join reads `region.fast ?? fast` and refuses a part whose key is
  another request's; a part without the new fields (an earlier version's) joins with the earlier checks. The two examples in
  `docs/QUICK_START.md` render their parts with the join's `fast` (`fast: false`).
  - *Measured effect.* Additive fields only: no sample, RAW code or DNG byte of a capture changes, and every join of parts of
    one request with the join's `fast` joins to the same bytes as before (`test/simulate-capture-dng-parts.test.ts`,
    `-develop-parts`); the two failing rows above, the other-request sets and the exact parts under a fast join with rotation
    are refused, and the same request in another key order or with a default written out joins
    (`test/simulate-capture-parts-self-describing.test.ts`). No lock moved (arm64 and x64).
- **Low-severity fixes (#698).** Inputs that were accepted though invalid, or failed late or with a raw error, now fail with a
  domain error; no output change for valid requests (hash locks unchanged).
  - *Non-finite results (`capture-10`).* `createReinhardGlobalToneMappingTask` (a tiny `whiteLuminance`),
    `createBilateralFilterTask` (`rangeSigma` below about 1e-154), `createExposureFusionTask` (large exponents on huge frames),
    `createUnsharpMaskTask` and the Durand–Dorsey colour pass throw `InvalidScientificResultError` instead of storing Infinity or
    NaN.
  - *Durand–Dorsey node cap (`capture-11`).* At most 4,096 intensity planes, in the plan, the memory estimate and the body
    (src/processing/tone-mapping.ts). An image that would need more (`rangeSigmaLog10: 0.001` over 30 decades) is now refused
    with `InvalidScientificInputError`; 2.27.0 rendered it, with up to `ceil(90 / rangeSigmaLog10) + 2` planes, spaced wider
    than the range sigma when the data needed more. Images that need at most 4,096 nodes give the same output.
  - *DNG records (`capture-14`, `capture-15`).* `developDngStageImage`, `developDngImage`, `calculateDngRawClipping`,
    `estimateDngRawNoise` and the what-if functions check the shape of the `ImportedDngRaw` record (dimensions, code count, scale,
    ActiveArea, white and black levels, linearization table, CFA pattern); `developDngImage` refuses `whiteBalance: null` and
    unknown or other-variant white-balance fields. The `clippedPixelCount` documentation says what it counts (white-balance
    clips before the push and tone curve, not the gamut handling).
  - *Native RAW (`capture-17`).* `calculateNativeRawPlan` refuses a raster smaller than one CFA repeat before any tile is read
    (it failed after the whole capture with a white-level message).
  - *Print plans (`capture-28`).* With aspect tolerance 0, a print whose ratio in its own unit is exact (12 × 8 in of a
    3600 × 2400 capture) is accepted with `relativeAspectError` 0; every other size keeps its reported error.
  - *Focus and release (`capture-29`, `capture-30`).* `setFocusLock` needs a boolean `locked`; the focus functions refuse a state
    with an unknown mode or acquisition state, a non-finite or negative time, or `locked` inconsistent with its acquisition state
    and lock record. `resolveReleaseSequence` refuses timing that collapses to zero-length or overlapping frames at very large
    request times.
  - *Saturation code (`capture-31`).* `calculateEffectiveSaturationCode` checks the INL knots it documents (kind, 1 to 4096
    finite knots, strictly increasing codes) and a safe-integer `adcMaximumCode`.
  - *Missing sub-objects (`capture-32`).* `calculateLensCorrectedCapture`, `calculatePeripheralIlluminationCorrection`,
    `simulateEnvironmentSensorRawFrame` and `createCancelledReleaseSequence` (which now needs a scheduled sequence) throw
    `InvalidConfigurationError` instead of a raw `TypeError`.
  - *Browser-native reference, repository only (`capture-33`).* The first hit no longer depends on primitive ID order; the
    executor refuses a readout ISO gain that differs from the committed capture ISO, as the frame producer does. The dated
    qualification record under `docs/validation/` keeps the source hashes of its own date.

### Optics

- **`lens.diffraction`: the default kernel window follows the flag (#732).** Without `kernelRadiusSamples`, a request that
  resolves to fast (sRGB captures and display views by default) takes the Airy kernel window to the second dark ring at the
  longest spectral node (j₁,₂ = 7.0156, NIST DLMF Table 10.21.1) where that is fewer sites than the third; exact requests
  (`fast: false`, `"dng"`, `"jpeg"`, `"png"`, `simulateIdealReference`) keep the third ring, and an explicit
  `kernelRadiusSamples` always wins. Radii: 15 → 10 at 1.4 µm f/8, 8 → 5 at f/4, 29 → 20 at f/16; 4 → 3 at 6 µm f/8, 7 → 5 at
  f/16. `diagnostics.fast.applied["lens.diffraction"]` is `true` and the `fast.lens.diffraction` assumption's `window` gives both
  radii and the a-priori bound B = max over nodes of (T_fast − T_exact) / (1 − T_exact), T the Airy energy outside each window,
  the largest change at a site as a share of the scene contrast its CFA colour sees (2.79 % at 1.4 µm f/8, 1.31 % at 6 µm f/8;
  the test checks it at every native site of 96 × 96 at the Siemens star's centre, 1.4 µm f/8 and 6 µm f/16). Registry entry
  `lens.diffraction/kernel-window`. Per-site integration is unchanged; only the optics kernel's window. The window reaches the
  GPU kernels, the defocus kernels and the layered scene through `kernelRadiusSamples`. `docs/QUICK_START.md`'s `fast` row is
  corrected (it said the default was `false` and that no option had a fast method).
  - *Measured effect* (the #670 part tier, default flag, against the tree before this change): 8-bit samples that differ, all
    by one level in the views: `frame-768` 1,838 of 99,072, `tele-200` 1,079 of 99,072, `sensor-aps-c` 569 of 25,344,
    `mixed-light` 232 of 25,344, `sensor-phone` 5 of 25,344; the 1.4 µm captures `detail-star-f8` 31,023 and `detail-star-f22`
    37,127 of 73,728 (up to 10 and 9 levels at the star's centre), `detail-noise` 2,634 of 73,728 (ISO 25,600: a shifted expected
    value changes the seeded draws, up to 61 levels). The review's ΔE measurements are on the ticket (largest ΔE 2.5 at 1.4 µm
    and 3.3 at 6 µm at 1:1). `fast: false` and every request with an explicit radius are unchanged.
  - *Locks re-recorded* (arm64 and x64 Node 24.1.0 under Rosetta): `test/display-view.test.ts` cases 1, 3, 4 and 5 (`samples`,
    `internals`, `combined`) and case 2's `internals` and `combined` (its samples hold); `test/display-view-pixel-memo.test.ts`
    case 2 (all three); `test/figure-batch-hash-locks.test.mjs`, default flag: `samples`, `internals` and `sceneLookups` of
    `frame-768`, `frame-1536`, `tele-200`, `wide-24`, `sensor-phone`, `noise-iso-frame`, `dr-recover-push`, `mixed-light`,
    `sensor-aps-c`, `detail-star-f8` and `detail-star-f22`, and `providerEvaluationCount` of `detail-noise`. Tests that compared
    a fast and an exact diffraction request for another method now give an explicit radius, and the parts of the DNG and develop
    joins render with the join's `fast` (#728 refuses fast parts under an exact join).
- **Catalogue-lens PSF: the exact cell integral, and small pixels at large f-numbers (#674, with `optics-27` of #700).** The node
  PSF |FFT(pupil)|² was sampled on a grid of pitch min(λ·N_w/2, p/4), each grid square counted as constant over the site cells
  it overlapped, with an FFT period of at most 1.25 × the window or the PSF's extent: stopped down, the centre tap came out
  2–20 % low and the kernel too wide, and 1–2 µm pixels at f/16–f/32 were refused ("fewer than 9 samples"). Now the grid pitch is
  λ·N_w/2.5 (the intensity, a trigonometric polynomial of degree size/2.5, is resolved), the period holds the PSF and (up to 512
  samples) the window, at least 128 samples, and each site cell takes the exact integral of the band-limited periodic intensity
  (the sinc of a box; Goodman, ch. 2), cells beyond the period integrating only its part. The builder's sines and cosines are
  the engine's portable ones, so the kernels have the same bits on x64 and arm64. Profile version 1.1.0. The Seidel OPD, node
  grid, 3 % window rule, centroid alignment and orientation are unchanged; `optics-27`: the window comment says 3 %, as the code
  and docs do.
  - *Measured effect* (PV 50 1.2 Pro, focus 50 m, the axial node, centre tap against the exact Airy cells, before → after): 6 µm
    f/8 550 nm −5.27 % → +0.02 % (L1 0.090 → 0.0013), 780 nm −4.59 % → +0.07 %; 6 µm f/22 −3.88 % → +0.07 %; 3 µm f/22 550 nm
    −11.8 % → +0.10 %, 780 nm −17.3 % → +0.10 %; 2 µm f/22 780 nm −20.2 % → +0.10 % (L1 0.210 → 0.0010); 6 µm f/4 380 nm
    −0.74 % → −0.17 % (with the lens's axial colour). Without aberrations every node of 1–12 µm × f/4–f/22 × 380–780 nm is within
    0.5 % of the exact Airy cells at the centre tap and within 0.01 in L1, which `test/generic-lens-psf-cells.test.ts` asserts.
    PV 50 1.2 Pro at f/22 on 1.5 µm, at f/16 on 1 µm and PV 200 2 Pro at f/32 on 2 µm now render. Building a profile costs a little more
    CPU. Every stopped-down `lens.catalogue` render changes; wide open the change is small.
  - *Locks re-recorded* (x64 Node 24.1.0 under Rosetta and arm64, the same on both): `test/display-view-detail-shared.test.ts`
    (all 17 cases' internals; the samples of the 12 at 2 and 1 real pixels per display pixel),
    `test/lens-catalogue-optics-pins.test.ts` (PV 100 2.8 Macro Pro close: samples, codes, assumptions; PV 8 3.5 Fisheye Pro fast:
    samples, codes; PV 24 1.8 fast: assumptions), `test/program-line-lens-range.test.ts` (`catalogue50`: samples, codes,
    assumptions), `test/sensor-profile-pins.test.ts` (the phone profile with PV 77 2.8 Phone: raw, assumptions),
    `test/figure-batch-hash-locks.test.mjs` (`catalogue-768` and `catalogue-corrected`, internals, both flags; samples hold).
- **A fast catalogue-lens region takes the whole frame's method (#733).** The run-time check of `lens.catalogue`'s fast method
  (#568) read the region's own top-left 2 × 2 block, so a region that started on fine detail failed the 0.5 % check there and
  rendered with the exact method while the whole frame took the fast one (480 × 320 Siemens star, PV 50 1.8 at f/1.8,
  `fast: true`: the region at 216, 144, 48 × 32 differed from the same pixels of the whole frame in 392 of 4,608 samples, by up
  to 421 16-bit codes). The check now reads two blocks fixed by the whole frame, its top-left 2 × 2 block and the block at its
  centre (eight sites; a region reads them through providers windowed to each block), so a frame and all its regions take one
  method and a region equals the same pixels of the whole render (`test/simulate-capture-lens-catalogue-fast-region.test.ts`).
  Per-site integration of both methods is unchanged; only where the check reads moved. No new grid step.
  - *Measured effect.* Whole frames that take the fast method and fail the centre check now take the exact method. Over the
    catalogue wide open (30 lenses without the phone set, Siemens star, slanted edge, 16-square checkerboard and dead leaves,
    `fast: true`, sRGB-8): at 480 × 320 and 768 × 512 no frame falls back, before or after, and every frame's samples are
    unchanged; at 96 × 64 some Siemens-star and checkerboard frames now fall back (PV 16 2.8, PV 20 2, PV 24 1.8, PV 35 1.8,
    PV 85 1.8, PV 100 2 and PV 200 5.6), against none before, and their samples change to the exact method's; at 192 × 128 none.
  - *Reports.* `raw.expectedSignal` of the catalogue paths says `verificationSites: 8`; `fast.lens.catalogue`'s
    `gridPointsResolved` counts the centre block's grid points too.
  - *Locks.* No samples, codes or display-view lock moves (arm64, and x64 Node 24.1.0 under Rosetta). Re-recorded: the
    `assumptions` digests of `PV 24 1.8 fast` and `PV 100 2.8 Macro Pro close, chart size` in
    `test/lens-catalogue-optics-pins.test.ts` (the report fields above; the same on both architectures).
    `test/lens-catalogue-flare.test.ts`'s fast case uses 7 squares instead of 6, so that its frame centre lies inside a square
    (on the corner of four, the 4-cell grid is over the check's tolerance and the capture now takes the exact method).
- **Optics and camera.** No output change for a request that renders today unless stated.
  - *Diffraction PSF profile bound (#686, `optics-03`).* `createDiffractionLimitedPsfProfile` refuses β = pitch/(λ·N_w) above
    `DIFFRACTION_LIMITED_PSF_PROFILE_LIMITS.maximumBeta` (1e5) with `InvalidConfigurationError` before any cell is integrated;
    f/1e-9, a 1e-6 nm wavelength or a 1e300 µm pitch never returned before. Inputs between 1e5 and about 1.1e5, which took about
    a second (for example f/1e-4 at 6 µm and 550 nm), are now refused too. Kernels at or below the bound are unchanged.
  - *Focus-scatter sampler validation (#687, `optics-04`).* `simulateGenericLensFocusError` refuses a missing `focusDistanceM`
    (`InvalidScientificInputError`; it returned `focusDistanceM: NaN`) and a circle of confusion whose error or depth of focus is
    not finite (`InvalidScientificResultError`; it returned ±Infinity). Every finite result is unchanged.
  - *Brown–Conrady inverse near the envelope edge (#724, with `optics-13` of #700).* With tangential terms the inverse threw for
    valid points beyond the radial-only mapped radius (Newton converged to a second preimage outside the disc). When the first
    start fails it now restarts from boundary points with every iterate kept inside the disc, and a solution in the `1e-12` band
    above the envelope is put on the boundary radius, so inverse → forward no longer throws at the boundary. Measured on seeded
    sets: 2,022 of 474,000 interior points (|k| ≤ 0.3, |p| ≤ 0.05) and 3,001 of 300,000 (|k| ≤ 1, |p| ≤ 0.3) failed and now
    invert, and every interior point that inverted before gives the same bits. On exact-boundary points (400,000, |k| ≤ 0.1,
    |p| ≤ 0.02) 386 inverses and 148,086 inverse → forward round trips failed and now pass; 147,700 inverse results that lay up
    to 1e-12 outside the envelope move onto its boundary (at most 1.0e-12 relative), the only change to a result returned before.
    Known limitation: for some targets within 1e-12 of the envelope that 2.27.0 inverted, the inverse now throws (7 of 40,000
    seeded cases).
  - *Bokeh blades with a tiny curvature (#725, `optics-10`).* A `curvature` below 1e-6 now gives straight blades: its arcs lie
    within 0.375·κ < 4e-7 circumradii of their chords, below the 5e-6 accuracy of the kernel's 1024-gon curves, while the arc's
    centre-based construction lost about log10(1/κ) digits (κ = 1e-12 differed from straight blades by 3.8e-6 in a tap,
    5.55e-17, the value of `0.1 + 0.2 - 0.3`, gave a 73-site window instead of 23, and κ ≤ 1e-17 threw a non-finite error).
    Kernels at κ ≥ 1e-6 (the catalogue's 0.3 and 0.7 among them) keep their bits.
  - *Sparse arrays and missing records in the optics modules (#726, with `optics-05` of #700).* Thirteen entry lists that were
    validated with `map` (which skips holes) are read with `Array.from`, so a hole meets the entry's own check: Zernike
    coefficients and the aperture mask, complex-pupil amplitude and path difference, sampled-PSF nodes and kernel samples, MTF
    samples, polygon image points, front-of-lens and scene-to-sensor transmission samples, focal-shift samples, cat's-eye
    apertures and spectral weights. A missing or null field point, focus, working f-number, field throughput, image point, source
    point, angular velocity (non-rectilinear mapping), scene binding or spectral quadrature, and the vignetting,
    radial-distortion and lateral-colour coefficient records, now fail with `InvalidConfigurationError`; a value that cannot be
    copied fails the same way instead of a `DOMException`. Before, these threw a raw `TypeError`, returned the hole (one resolver
    returned `undefined` as a kernel sample), or passed the parser. `calculatePsfFoundationComponents` copies only the field
    point's x and y into its context. Dense, complete inputs give the same results.
  - *Irradiance convolution gather (#727, `optics-12`).* `convolveIrradianceRows` clips its tap ranges once per row and pixel and
    reads each source column's kernel offset from a table built once per call (an index cache; no signal is tabulated), with the
    same products in the same order: every value is bit-identical (`Object.is`, test/irradiance-convolution-gather.test.ts).
    Faster in paired runs. It is the CPU path of `calculateIrradianceConvolution`, the
    image-kernel accelerator and the display view's CPU reference.
- **Low-severity fixes (#700); no output change for valid requests.**
  - *Field-of-view envelopes (`optics-06`).* `calculateFieldOfView` and `calculateFieldOfViewBounds` return a frozen
    `calculatedResult` envelope for every projection model; a fisheye or equirectangular request returned a writable copy.
    Values, model ids and assumptions are unchanged.
  - *Equirectangular bounds (`optics-24`).* `calculateLensProjectionFieldOfViewBounds` (and `calculateFieldOfViewBounds`)
    refuses equirectangular bounds outside ±180° (|coordinate/f| > π) with `InvalidScientificInputError`; they returned
    angles such as −573° to −516°.
  - *Decentred pupil grids (`optics-14`).* `calculateLensComplexPupilPsf` refuses a pupil grid whose `centerSampleX`/`Y` lies
    more than one sample from the middle of the grid (`InvalidConfigurationError`); such a centre folded the PSF's far side onto
    the near side. Every engine-built grid is centred and keeps its kernel (docs/PSF_FOUNDATION.md, "Grid centre").
  - *Self-intersecting polygons (`optics-15`).* `calculatePolygonPupilFraunhoferPsf` refuses a polygon with two crossing
    non-adjacent edges (`InvalidScientificInputError`); a bow-tie returned a peak-normalized intensity of 1.49.
  - *Tangent apertures (`optics-16`).* `calculateMechanicalVignetting` returns the fully vignetted result (area 0, no polygon,
    null centroid) for an open area within 1e-12 of the pupil's or a single aperture within 1e-12 of external tangency; it threw
    a non-finite result error or reported a centroid outside the pupil. Other results are unchanged.
  - *Unit focus at extreme distances (`optics-25`).* `calculateGeometricFocusBreathing` with unit focus gives v = f instead of
    0 (and a 180° field) once T² overflows (about 1.4e151 m and beyond).
  - *Bokeh ray binning accuracy (`optics-28`).* The `pupil-ray-binning` description (source comment and docs/QUICK_START.md)
    states the measured accuracy: about 2 % L1 kernel error and single taps up to about 10 % of the peak for a 40-site blur. No
    method change.
  - *Equirectangular poles (`optics-08`).* `calculateLensProjectionDirection` refuses an image point at latitude ±π/2, and the
    forward mapping treats a rounding residue at the pole as the pole (`InvalidScientificInputError`); the inverse returned a
    direction the forward mapping refused, and a remap through the pole gave NaN Jacobian entries.
  - *Working f-number bound (`optics-19`).* `calculateSceneRadianceToSensorIrradiance` and the prepared bridge refuse a working
    f-number below 0.5 ("Working f-number must be at least 0.5.", which also replaces the message of the non-finite acceptance
    refusal): in air E = π·L·sin²θ′ ≤ π·L. 0.5 gives E = π·L·τ.
  - *Lens limitations text (`optics-07`).* `resolveGenericLens(...).limitations` says that flare, focus breathing and focus
    scatter render in `simulateCapture` on request (`lens.catalogue.flare`, `.breathing`, `lens.focusScatter`) and ghosts are
    reported numbers; it said none of them rendered.
  - *Irradiance bridge image point (`optics-17`).* `calculateSceneRadianceToSensorIrradiance` refuses an `imagePointMm` that is
    not two finite numbers (NaN, infinite, missing or string coordinates bypassed the field-throughput point check).
  - *Mapped environment query (`optics-18`).* The fisheye and equirectangular branch of `calculateSensorEnvironmentRadianceQuery`
    checks the focal length, `sourcePointNativeSensorMm` and `angularVelocityRadPerSec` with the plain path's messages.
  - *Filters parsed once (`optics-20`).* The prepared irradiance bridge parses its front-of-lens filter profiles once and
    evaluates only the transmission at each query's wavelength; same values, and an invalid filter fails when the bridge is
    prepared.
  - *Aperture rays (`optics-21`).* `sensorApertureRayValues` fills a pre-sized array in a plain loop; identical output.
  - *Polarization angle (`optics-23`).* An incident polarization angle near 1e308 is reduced mod 180° when its doubled radian
    value overflows, giving a finite state instead of NaN; ordinary angles keep their bits.

### Facade

- **Fixed: Auto ISO on sensor profiles with a base ISO below 100 (#672).** `exposure.iso: "auto"` with its default whole-stop
  steps was refused in every exposure mode on six of the eight profiles (base ISO 80 and the phone's 40): the whole stops counted
  from the base ISO (80, 160, 320, 640) left out ISO 100, the exposure reference's ISO. When that list leaves out the reference
  ISO on a third-stop grid, the whole stops are now every third setting counted from it, with the base ISO kept: 80, 100, 200,
  400 … up to the profile's Auto ISO maximum. Every other grid keeps its list, so a request that resolved before resolves to the
  same settings and bytes (3,804 requests compared: 2,647 unchanged, 424 that were refused now resolve, none changed). Tests:
  `test/sensor-profile-auto-iso.test.ts`.
- **Fixed: program mode on a sensor profile whose base ISO is above 100 (#673).** `exposure.mode: "program"` was refused on
  `full-frame-24mp-stacked-sports-2020s` (base ISO 125) and on any profile copy with a base ISO above 100: such a profile moves
  the exposure reference to a shorter shutter, and the line's fixed node stops, measured from f/8 at 1/125 s, no longer matched
  it. The fixed nodes are now used only at that anchor; any other takes the computed nodes (f/16 1/2000 s, f/16 1/125 s, f/4
  1/125 s, f/4 1.024 s, stops from the anchor), recorded as `"facade-generic-program-line-base-iso"`. A request that resolved
  before used the default anchor, so its line, settings and bytes are unchanged (3,804 requests compared: none changed; 373 more
  resolve). `calculateProgramLine` takes no profile and is unchanged. Tests: `test/program-line-lens-range.test.ts`.
- **Faster: `sensor.temporalSampleCount` on a still request (#729).** Without camera rotation (including `motion.handheld`), a
  moving subject, a flash or an exposure build-up, every temporal midpoint reads the same scene, yet the count multiplied the
  scene queries of every site (64 × the provider evaluations at N = 64 on a function scene) and entered the per-site query
  limit, so a box aperture with a four-spot filter at N = 100 was refused. Such a request now renders with one midpoint. RAW
  codes and samples are unchanged (compared below); `diagnostics.providerEvaluationCount` falls to that of one sample, the
  `sensor.temporalSampleCount` assumption reports `{ requested, used: 1 }`, and `diagnostics.options` still lists the option.
  Requests with rotation, a moving subject, a flash or a build-up keep their count. Tests:
  `test/simulate-capture-still-temporal.test.ts`.
- **Fixed: `SIMULATE_CAPTURE_FAST_METHODS` is frozen all the way down (#683, its facade part).** Only the array was frozen, so a
  caller could edit an entry's records in place. Data only; captures and display views do not import it. Tests:
  `test/fast-methods-registry.test.ts`.
- **Faster: a `motion.subject` at rest (#688).** A subject record with no velocity and no rotation (`subject: {}` or zeros)
  took the moving-subject path with 16 (exact) or 8 (fast) temporal midpoints for the picture of the still scene. It now
  renders as the still scene, far faster, with RAW codes and samples identical. The record is still validated (an out-of-range value is refused, as
  is the combination with `lens.pupilSampling`). Reported metadata changes for this input: the `sensor.temporalSampleCount`
  assumption (1), the `motion.subject` assumption (`atRest: true`), no `diagnostics.fast.applied["motion.subject"]`,
  `diagnostics.providerEvaluationCount` (that of the still request), and `diagnostics.options` no longer lists
  `motion.subject`. Tests: `test/simulate-capture-subject-motion.test.ts`.
- **Faster: a moving subject on a chart or material scene (#676).** The moving scene's evaluator was treated as caller code (every
  result fully re-validated) and had no material lookup, so the executor called it for every tap and spectral node. It is now
  marked engine-built, and, under one illuminant, registered with a lookup that names the material each query reads (the base
  scene's material where the subject shows, a reserved key for the revealed background), found with the moving scene's own
  arithmetic; the executor still integrates every site and checks the lookup against its own evaluations. Moving-subject captures
  are several times faster, exact and fast; camera rotation alone is unchanged. RAW codes and samples
  identical; `diagnostics.providerEvaluationCount` unchanged. Mixed lighting, caller function scenes, the display view and the
  defocus and diffraction providers keep their own handling. Tests: `test/simulate-capture-subject-motion.test.ts`.
- **Faster: mixed lighting resolves each point once, not once per spectral node (#735).** Under `illumination`, a point's blend
  segment and fraction, each point source's fall-off and the chart or scene material are functions of the point alone, yet were
  recomputed for each of the 21 to 81 spectral nodes. The lit scene now has a spectrum form (the material and the blend resolved
  once, the illuminant shapes and a spectral material's reflectance read at the nodes once per wavelength list), used by the
  expected signal's direct, kernel and lattice paths, the ideal reference and the CPU display view; each node keeps the earlier
  expression in the earlier order, so RAW codes, samples, float64 internals and `sceneLookups` are unchanged (SHA-256 over 14
  requests: gradient, radial, 64 regions and point sources, with diffraction, box aperture and four-spot filter, a fixed-size
  chart, caller material and reflectance functions, the ideal reference and both display-view flags; the figure-batch hash locks
  hold). A radiance-function scene with `chartSize` returns the lit surround outside the chart, without asking the caller's
  function there: the same bytes as 2.27.0, fast and full quality (`test/mixed-illumination-spectrum.test.ts`). Mixed-lighting
  captures are faster on both flags (the `mixed-light` case of the committed benchmark record). Per-site integration is unchanged: each site's signal is still integrated from
  the spectrum at use; the cached values are spectra (illuminant shapes, reflectances), no channel values. Tests:
  `test/mixed-illumination-spectrum.test.ts`.
- **Faster: environment-chain captures compare fewer site records (#722).** The lean executor proves each site's records strictly
  equal to its template's; `siteInput` built the site-independent nested records afresh for every site, so each was compared key
  by key. The dark-current profile's `uncertainty` and `temperatureModel`, the capacity profile's `uncertainty`,
  `operatingState` and `temperatureApplicability`, the completeness profile's `includedAdditionalComponentIds` and each channel's
  `sensor.responseApplication` are now built once per capture and shared by every site's input, frozen (a caller of
  `result.request.siteInput` can no longer change a record another site reads); their values are unchanged. The lean executor's
  rule is unchanged (a site still matches its template strictly before any check is skipped). Captures with camera motion are
  somewhat faster, on both flags. Samples, RAW codes, the site inputs' JSON
  and the lean executor's site counts are unchanged (pan, rolling shutter, hand shake, `lens.pupilSampling`, a catalogue lens with
  `fast: false`, fixed-pattern noise, the tabulated default). Prototype records for the site-carrying parts were not built.
  Tests: `test/simulate-capture-site-records.test.ts`.
- **Faster: `output.gamutMapping: "perceptual"` skips the boundary search for colours below the knee (#684).**
  `prepareRgbGamutMapping(...).map` ran the doubling and all 60 bisection steps for every in-gamut colour with any chroma, only
  to return most of them unchanged. Before the search it now evaluates the cube test once at chroma / k × (1 + 1e-9); if that
  point is inside, the colour is below the knee and is returned unchanged, as the search returns it. This is exact where the
  in-gamut part of the constant-L*, constant-hue ray is one interval, which fails near the yellow cusp, so the early-out applies
  below L* 85 only (and above chroma 1e-6, which keeps the probe's margin above the search's resolution). Gate: on every 8-bit
  surface triple scaled by 0.5, 0.9, 0.99 and 1 and a 64³ interior lattice (1,822,752 colours per space), for `srgb`,
  `display-p3` and `rec2020` at k = 0.25, 0.5, 0.75, 0.9 and 0.99, no result differs from the search's (`Object.is` on
  `linearRgb`, and `adjusted` and `lightnessClipped`); without the L* limit 3 colours per space differ at k = 0.9 (L* 90.7–93.1).
  A ray scan (L* 80–92 by 0.05, hue by 0.1°; 0–100 by 0.25 and 0.25°) finds rays that are not one interval only above L* 90.5
  (`display-p3`), 93.25 (`srgb`) and 93.75 (`rec2020`). Perceptual PNG exports are faster. Samples and PNG bytes are unchanged, and the hash locks hold. `t ** 3` and `BISECTION_STEPS` are unchanged. The
  exactness below L* 85 rests on these measurements, not on a proof (docs/COLORIMETRY.md, "Perceptual gamut mapping"). Tests:
  `test/gamut-mapping-early-out.test.ts`.
- **Faster: a large defocus disc with `lens.diffraction` no longer recomputes its run tiles per spectral node (#734).** A
  diffraction tile read the 9 run tiles it overlaps once per node, so when a lattice's share of the tile cache held fewer than 9
  (a 3 × 3 or larger box aperture, a 5 nm spectral step, camera rotation with several temporal samples) every read recomputed
  all of that tile's nodes: 9·N run tiles per diffraction tile instead of 9. A diffraction tile is now computed for every node in
  one pass over its run tiles. RAW codes and samples are unchanged by this change (arm64 and x64). Tests:
  `test/large-defocus-lattice-tiles.test.ts` (run tiles computed 180 → 9 at 20 nodes and 9 lattices, 729 → 9 at 81 nodes and 4).

### Display view

- **Full-quality display views take the two exact regroupings (#670).** `fast: false` (the flag batch figure renders use) now
  takes the per-tap chart signal from the pre-integrated spectral radiance (#643, #653) and the regrouped defocus disc (#612,
  #642), which 2.25.0 to 2.27.0 ran only on fast requests. Both are the same sums in another order, so they are no longer fast
  methods: the registry entries `chart.signal/view-per-tap` and `lens.defocus/view-regrouped` are removed, `view.signal`
  reports `{ sum: "per-tap" }` (no `fast: true`) and `view.defocus` no longer reports `fast: "defocus-after-in-focus-signal"`,
  on both flags. Per-site integration is unchanged: the pre-integrated values are spectra, integrated against each site's own
  channel response when the site is read. The default flag's output is unchanged.
  - *Measured effect* (the #670 part tier, `fast: false`, against the tree before this change): 8-bit samples that differ:
    1 of 99,072 (by one level) in `frame-768`, `wide-24` and `noise-iso-frame`, 2 of 99,072 (by one level) in
    `dr-recover-push`; 0 in the other 18 cases. Peak RSS is higher (the spectral lattice tiles). Speed: see
    Benchmarks, above.
  - *Locks re-recorded* (`test/figure-batch-hash-locks.test.mjs`, arm64 and x64 Node 24.1.0 under Rosetta): the `fast: false`
    `internals` digests of `frame-768`, `frame-1536`, `tele-200`, `wide-24`, `sensor-phone`, `dof-near-s1`, `dof-near-s4`,
    `bokeh-s1`, `noise-iso-frame`, `dr-recover-push` and `sensor-aps-c` (they now equal the default flag's), and the
    `fast: false` `sceneLookups` of `dof-near-s1` (602,488 → 198,096) and `dof-near-s4` (823,888 → 203,992). No `samples` lock
    moved (the lock regions are small); the display-view locks of `test/display-view.test.ts`, `-pixel-memo` and
    `-detail-shared` hold.
- **Full-quality diffraction views: the pre-integrated per-tap sum adds four spectral nodes at a time (#670).**
  `preintegratedSite` (expected-signal.ts) accumulated each tap into all nodes one after another; it now keeps four nodes in
  their own accumulators over a row of taps, with the remainder one at a time. Each node's additions are the same and in the
  same order, so every bit is the same: `test/display-view-preintegrated-nodes.test.ts` locks the samples and the float64
  expected values of #710's 1.4 µm view (20 and 81 spectral nodes), recorded before the change on x64 and arm64; the
  figure-batch locks are unchanged by this change on both architectures, and the display-view hash locks pass. Speed: see
  Benchmarks, above.
- **Display view, catalogue lens with the box aperture: the offsets' lens mapping to second order (#685; a new fast
  method).** Each pre-integrated lattice point B(p) = Σ_o w_o·F(p + o)·L(p + o) mapped every query offset through the lens (four
  mappings per point for a 2 × 2 box, 64 % of the box's extra cost). On a fast request with more than one query offset, each
  offset's plane point and field factor now come from a second-order expansion about its nearest site centre (value,
  central-difference gradient and Hessian of the 3 × 3 mapped site centres), each offset still reading its own material, and a
  point whose offsets read one material takes (Σ_o w_o·F_o)·L_m per node (`lens.catalogue/view-offset-expansion`,
  `lens.catalogue`'s flag; `view.lensPsf` reports `offsetMapping: "second-order-expansion"`). Fisheyes, radiance scenes and
  `fast: false` keep one mapping per offset. The code is in the on-demand Quality kit
  (`src/facade/display-view-offset-expansion.ts`). On the GPU route see Known limitations, above.
  - *Measured effect.* Against the full method, every site of every catalogue lens but the fisheyes and phones, wide open and at
    its narrowest f-number, 2 × 2 box, dead leaves at 12 µm: within 1.9e-11 relative (bound tested: 1e-6); within 1e-6 with the
    four-spot filter and under a rolling shutter with rotation; regions equal the whole view
    (`test/display-view-lens-offset-expansion.test.ts`). The #670 part tier's catalogue cases (four-spot filter, default flag):
    samples unchanged.
  - *Speed.* A catalogue-lens view with the 2 × 2 box costs less relative to the point aperture than before; #655's target for
    that ratio is met in the measured runs.
  - *Locks re-recorded* (arm64 and x64 Node 24.1.0 under Rosetta): `test/figure-batch-hash-locks.test.mjs`, default flag: the
    `internals` of `catalogue-768` and `catalogue-corrected` and their `sceneLookups` (6,560 → 11,968 and 15,608 → 20,956: each
    offset now reads its material, where the group lattice ring shared them); samples hold.
    `test/display-view-lens-catalogue-regrouped-1.test.ts` compares the full methods (no offset expansion) as before.
- **Lens mapping per point without a still camera's rotation (#685); output unchanged.**
  `prepareDefocusImageSpaceGeometry`'s `lookOf` takes a still camera's ray without the rotation (which returned a copy of it),
  the display view's Newton inverse of a radial distortion writes its results to a reused array (`undistortedImagePointNewton`
  with `out`), and the vignetting throughput takes that inverse's radius of the point (`atRadius`): one `Math.hypot` per point.
  The capture's bisection, rotation, hand shake, fisheye projections and Brown–Conrady keep their paths. `lookOf` is cheaper
  per call, and the #655 catalogue view somewhat faster. Every field equals the general
  path's bit for bit (`test/defocus-image-space-geometry.test.ts`), and the rendered samples, expected values and noise of the
  #655 cases are the same SHA-256.
- **Display view: rolling shutter with defocus, less in-focus work and a cheaper block lookup (#711); byte-identical.** The row
  blocks of the regrouped lens signal (#651) each computed their in-focus rectangle widened by the disc radius on every side;
  the 2D columns two neighbouring blocks of one band share are read at the same instants, so a block now takes them from its
  left neighbour (an in-focus value depends only on its position and the instants). The block cache no longer reorders itself
  on every change of block: a block hit is a plain read, and blocks leave in the order they were computed, which only decides
  what is computed again with the same bits. On #711's request (`scripts/benchmark-display-view-cases.mjs 711`, 192 × 128 region
  of a 1194 × 796 view) the rolling, out-of-focus render's scene lookups fall 24,545,784 → 21,359,480 and its CPU time falls;
  the in-focus and global-shutter renders are unchanged. Out of focus stays above 3× the in-focus time (target 3×, **not met**):
  what is left is the in-focus work of the rows above and below each band, which are read at the next band's instants and
  cannot be shared without changing the fast method's output (not done). Samples are unchanged by this change in all three
  cases. The global-shutter lens tiles take the same clipping path for every tile (one rectangle copied in). Tests:
  `test/display-view-lens-regroup-blocks.test.ts` (in-focus sites per band row, values whatever the block order),
  `test/display-view-lens-rolling-regions.test.ts` unchanged.
- **Display view: Recover and +1 stop without Standard under its time target (#662); output unchanged.** With the identity tone
  curve and the component clip the chain takes its slopes as the identity and diag(inside) instead of forming the 3 × 3 products
  at every node, and nine-element resets no longer go through `TypedArray.fill`. The #656 part (96 × 96 of a 1500 × 1000 view)
  now meets its time target (docs/DISPLAY_VIEW.md has the figures), and `fast: false` is faster too; samples,
  expected values and noise standard deviations are the same bits, fast and full (`test/display-view-coupled-rendering.test.ts`
  locks the chain over a seeded sweep of four tone and gamut choices and the part's render).
- **New API: `estimateDisplayViewRender(prepared, view)` (#660).** A root function that counts the work a CPU render of a
  prepared view would do, without rendering (passes, real pixels and site reads as `{ minimum, maximum }` ranges equal to the
  render's `diagnostics.sampleCount` and `siteEvaluations` where they are exact, the pilot's detail and uniform pixels, native
  sites, and the method each cost choice takes), with the types `DisplayViewRenderEstimate` and `DisplayViewCountRange`.
  Synchronous; it checks the view as `render` does. As a root function (not a method of `PreparedDisplayView`), a bundle that
  does not import it carries none of it; a bundle that imports it adds 1,655 B gzip to its first load. docs/DISPLAY_VIEW.md,
  "Estimating a render".

### False color

- **`simulateFalseColor(options, measure?)` measures the false color a demosaic produces (#739).** It takes the request
  `simulateCapture` takes and compares, per output pixel in CIELAB a\*b\* (D65 white, `portableCbrt`), the capture's
  noise-free mosaic demosaiced with `output.demosaic` (bilinear, or AHD's candidates and its choice on that mosaic) against a
  full-color sensor reading of the same capture (each site's expected electrons with all three channel responses, through the
  same optics, filter, pixel aperture and exposure), both developed by the display view's noise-free chain. The result
  (`FalseColorResult`, `kind: "false-color"`) reports the mean, RMS, median, 95th and 99th percentiles, maximum and its
  position, `fractionAbove` the thresholds (default [1, 2, 5], reporting levels with no claim about visibility), the mean
  ΔE\*ab and each image's mean chroma; `measure.map` adds the `Float32Array` values and a gray RGBA image (no PNG),
  `measure.images` the two developed images, `measure.region` a rectangle equal bit for bit to the same pixels of the whole
  frame. `SIMULATE_FALSE_COLOR_LIMITS` holds its limits. Expected values only, always full quality on the CPU; it refuses
  `fast: true` at the top level and on an option record (`lens.catalogue`, `lens.diffraction`, `motion.subject`,
  `output.demosaic`, `sensor.pixelAperture`, `sensor.antiAliasing`), the luminance tone curves, highlight reconstruction,
  `desaturate-to-luminance`, `output.lensCorrections`, `output.sharpening`, `output.diffractionCorrection`, `output.region`,
  JPEG, PNG and DNG output, `whiteBalance: "auto"`, `lens.pupilSampling`, a caller `lens.psf`, `lens.defocus.catsEye`,
  `sensor.fixedPatternNoise` and layered chart scenes. Each site's own-channel plane equals the display view's expected signal
  bit for bit (chart and function scenes, the filter and box aperture, diffraction, a catalogue lens), and a material scene and
  its reflectance function give equal values. Measured (64 × 64, mean a\*b\* difference, bilinear / AHD): uniform field 0 / 0;
  Siemens star 42.63 / 29.59; zone plate 31.89 / 25.08; a 0.45 cycles/pixel grating 49.17 / 18.29, 10.30 / 2.91 with the
  four-spot filter and 10.46 / 0.63 with diffraction at f/16. A 768 × 512 zone plate with diffraction at f/8 takes 1.9 s
  (bilinear) and 2.4 s (AHD) of CPU against 0.8–1.0 s for its `fast: false` capture. Existing requests are unchanged: no
  existing module changes except the root export line; no hash lock moves. docs/QUICK_START.md, "False color (2.28)";
  docs/USAGE.md; docs/PROCESSING.md. Tests: `test/simulate-false-color.test.ts`.
  - *Bundle.* The body (`src/facade/false-color.ts`) is its own on-demand chunk holding only that module, measured as its own
    row, "false color" (Sizes, above). The capture worker does not import the function; a bundle that imports it adds 348 B
    to its first load (the stub).

### GPU

- **Catalogue-lens display views on the GPU (#661).** A still, rectilinear `lens.catalogue` view in field zones (its fast
  method), without `flare`, on a chart or `material-layers` scene, now renders on `webgpu-f32` with `gpu: "auto"`; before, every
  catalogue view ran the CPU reference labelled `unsupported-on-backend`. Passes 1 and 2 (the lens lattice in double-float32, the
  pre-integrated points, the sites through each zone's PSF) are the 2.27.0 GPU work of #655, rebased; pass 3, the finishing and
  the recomputation of flagged pixels (through the view's own lens signal) are the Quality host's. `simulateCapture` keeps the
  raw geometry and lens-signal setup of a radial-distortion view for `setup.gpu.lens`, and `DisplayViewGpuRequest.lensView`
  describes it; rotation, hand shake, a moving subject, `fast: false`, a fisheye and `flare` stay on the CPU with the reason. The
  passes use the renderer's composite-kernel probe (no second cache per device). The lens code is its own on-demand chunk, which
  only the Quality host loads, importing no module statically, with its own bundle row, "lens passes" (Sizes, above). CPU
  results are unchanged. Conformance: every value inside its bound on the emulation, SwiftShader and a hardware adapter (Apple
  M5 Pro, Metal; docs/WEBGPU_DEVICES.md). With more than one query offset the passes map every offset through the lens (Known
  limitations, above). The
  acceptance harness gains an `app-lens` case for the public path; it passes on the same hardware adapter (2 of 2).
- **Image-plane prints: the moved-value flag no longer grows with the photo's pixel coordinates (#716).** The image-plane Speed
  module, the image-plane Quality lattice pass and their emulation bound a bilinear value's move under the point's error by the
  neighboring pixels' differences in the cells the error reaches (zero in a flat area) and use a derived bound for that error,
  2⁻⁴⁴·(|X| + half·(extent + 2k)) pixels instead of 4·2⁻⁴⁰·(|X| + 1) (docs/WEBGPU.md, "The image-plane module"). The fixture
  photo at 6000 × 4000 fitted inside the 600 × 400 frame flags 0 of 27,405 display pixels in the 203 × 135 Speed view (2,611
  before); a noisy gray ramp at 17000 × 1400, 0 (768). GPU results change for the pixels that were recomputed on the host before:
  they now carry the GPU's value inside the declared bound (samples within one code). The shader text changes; CPU results and
  hash locks are unchanged.
- **Image-plane prints in the Quality passes build only the pixel records a band reaches (#715).** Each band built and uploaded
  a 16-byte record for every column of the photo over the rows its lattice windows reach, in one piece, and the Quality host did
  not count them in its band size, so a band whose records passed the device's storage binding limit threw
  `insufficient-limits` and `gpu: "auto"` rendered the view on the CPU. The records now cover the columns the band reaches too,
  are written 4 MiB of rows at a time, and the host counts them (`DisplayViewQualityImagePasses.bandBytes`) and splits such a
  band. Measured on the float32 emulation (`syntheticPhoto(6000, 4000)` fitted inside the frame, diffraction, 203 × 135 view): a
  48 × 36 region builds 28.9 MB of records in 45–53 ms (113.3 MB in 242–325 ms before); a 24 × 135 region 52.5 MB in 76–78 ms
  (384 MB in 834–873 ms), and with a 128 MiB binding limit it renders on the device instead of falling back. Values are unchanged
  (banded renders equal one band byte for byte; the Quality image-plane cases' bytes equal those before this change).
- **An aborted GPU display-view render no longer fails a concurrent one (#675).** The device and Quality self-checks of a
  prepared view ran under the signal of the render that started them, so aborting that render made every render waiting for
  the check reject with `ImageKernelExecutionError` reason `aborted`. The checks now run under the session's own signal, each
  render waits under its own, and `dispose()` ends a running check (the waiting render runs as one after `dispose()`,
  `disposed`). Results of renders that complete are unchanged.
- **`gpu: "auto"` falls back on a compile or memory failure (#692).** A GPU display-view render whose kernel the device does
  not compile after the self-check passed, or during which the device runs out of memory, now runs the CPU reference labelled
  `gpu-validation` or `out-of-memory` instead of rejecting. A kernel that did not compile is not compiled again for that device.
  `DisplayViewGpuFallbackReason` gains the two reasons; `gpu: "require"` still throws. Renders that succeed today are
  unchanged.
- **Low-severity GPU findings (#702).**
  - *Two GPU fallback reasons match the request (`gpu-06`).* The display view's CPU-fallback text for a lens request names
    `lens.catalogue` (without a radial distortion) beside lens.projection, lens.distortion, lens.vignetting and camera rotation,
    and the layered-scene reason no longer names a release ("layered chart scenes render on the CPU (#652)").
  - *`setWebGpuEnabled(false)` stops GPU work that already has a device (`gpu-05`).* The realm's switch is read on every
    accelerator operation and every prepared display-view render, not only when the accelerator or view is created (before, one
    operation of six read it per call). While it is off, an accelerator created earlier runs the CPU reference labelled
    `webgpu-disabled` (it keeps its device), and a view prepared earlier renders on the CPU labelled `webgpu-disabled` under
    `"auto"` or throws that reason under `"require"`; switched on again, the device is used. Results labelled `webgpu-f32` while
    the switch was on are unchanged (docs/WEBGPU.md, "The realm's switch").
  - *docs/IMAGE_PLANE.md no longer says a banded photo never meets the binding limit (`gpu-09`).* A band is at least one display
    row, so a strongly reduced, very wide photo whose rows for one display row do not fit one binding is refused by name
    (`insufficient-limits`), and `gpu: "auto"` renders it on the CPU reference with that label. A test with an 18000 × 1200
    photo on the 128 MiB default limit checks both. No code change.
  - *The first render compiles each shader once (`gpu-04`).* `createComputePipeline` keeps one pipeline per device and shader
    text, shared by the accelerator's operations, the display-view renderers and their run-time self-checks, so a self-check
    proves the pipelines the render uses. On the fake device a first Speed render compiles 2 shader modules (was 4) and a first
    Quality render with diffraction and AHD 6 (was 12); a second view of another chart preset on a shared accelerator compiles
    none. A kernel the device refused stays refused for that device (`gpu-validation`, as #692 did for the renderer; the
    accelerator recompiled it before). No output changes. The hardware first-render time saved is not measured.

### Bundles

- **Unused SDR shader text leaves the GPU session chunk (#690).** The six shader literals of `src/gpu/wgsl-kernels.ts` are
  marked pure, so a bundler drops the SDR and luminance preludes from the display view's GPU session, which uses only the
  irradiance convolution shader (session chunk 33,950 → 32,182 B gzip, rolldown 1.2.9). The shader strings are unchanged (same
  SHA-256 for all four).
- **Bundle rows measured with the measured bundler version (#691).** `test/capture-bundle.test.ts` builds with rolldown 1.2.14
  (was 1.2.9). Each limit is its row's measurement on the release tree rounded up to the next 100 B, at or below 2.27.0's
  (Sizes, above). No package change.
- **The on-demand row (#658).** The Quality kit re-exports by name instead of a namespace object; the GPU renderer and both GPU
  hosts read only the names they use from the on-demand GPU chunks; the Speed kernel's eleven helper functions are written once
  and shared with the Quality kernels (every assembled shader keeps its token stream, pinned in
  `test/wgsl-display-view-tokens.test.ts`); the CPU kits and the GPU chunks are read by position, so their export names are not
  shipped; and 33 result and refusal texts are shorter: the limitations of the Airy profile, the AHD demosaic and the lens PSF
  kernels, the hand-shake, focus-breathing, veiling-glare, flash-shutter and sensor-profile assumptions, two flash and one
  sensor-profile error message, and eight GPU Quality refusal and self-check texts. Image bytes and numbers are unchanged; those
  texts are the only result change. With this release's additions to the on-demand code the row is 51,977 B on the release tree:
  the 49,400 B target was not met, and #658 stays open (docs/DISPLAY_VIEW.md, "Bundle size").

### Benchmark tools

- **The batch-figure benchmark and its hash locks (#670); no package, API, output or bundle change.**
  `scripts/benchmark-figure-batch.mjs` runs the #670 set (`scripts/lib/figure-batch-cases.mjs`: 22 cases) through public APIs
  only, with both flags (`fast: false` first), and reports CPU and wall time, peak RSS, the render's work counts and the SHA-256
  of the samples; it is informational, host-dependent and not run by CI. `test/figure-batch-hash-locks.test.mjs` locks a small
  region of each case's request with both flags (samples, internals and work counts, split as #697 splits the display-view
  locks), recorded at 2.27.0 before any 2.28.0 source change on x64 and arm64; CI's macOS hash-lock step runs it. The 2.26.0 and
  2.27.0 records are `docs/benchmarks/2026-11-21-figure-batch-2.26.0-2.27.0.json`; 2.27.0 against 2.28.0 is
  `docs/benchmarks/2026-11-21-figure-batch-2.27.0-2.28.0.json` (Benchmarks, above).
- **Batch figure renders: the worker recipe, its example and shard balancing (#670); no package code, output or bundle
  change.** docs/QUICK_START.md, "Batch figure renders in Node", documents the recipe (row bands as the unit of work, persistent
  workers, one prepared view per request per worker, `gpu: "off"`, the flag stated per figure, reuse of finished bands, shards by
  predicted cost) and `docs/examples/figure-batch-workers.mjs` runs it with `worker_threads` and checks that the bands join to
  the one-piece render. `scripts/benchmark-figure-batch.mjs` records each band's `estimateDisplayViewRender` counts with `whole`
  (outside the timed render) and gains `balance`, which fits the #670 plan's predictor (sites·taps·nodes·midpoints, site reads, a
  constant; then the pilot's detailed pixels) to measured bands and deals shards from it. Measured with `fast: false` on 74 bands
  of six figures (one arm64 machine, load average 37–172): the fit is within ±25 % for 22 % of the bands (19 % with the detail
  term; the plan's test asked for 90 %), and shards dealt by the fitted cost were more even than shards dealt by rows; the
  recipe therefore uses the estimate as an ordering with a dynamic queue.
  - *Investigated and not changed.* The exact small-pixel diffraction requests of #710 now take the per-tap sum (#731, capture)
    and the exact regroupings (#670, display view); the 2.26.0 call site of `MaterialSums` is no longer on either path, and what
    is left of the view is mostly the per-tap spectral sum (`preintegratedSite`), which now adds four nodes at a time (above).
    Keeping the pre-integrated tiles per prepared view is bounded by the tile fill's share of a full-quality frame and would add
    fast-row bytes in `expected-signal.ts`; not built. For the catalogue lens's per-site PSF resolve with `fast: false`, reading
    the bilinear corners in line and skipping the zone moments the exact path does not read gave no gain, and a centroid cache
    keyed by kernel object changed samples (the key was not safe in that form), so nothing byte-identical worth its bytes was
    found.

### Input bounds

Limits on inputs whose size sets the work or memory of one call, checked before allocation; results for requests within them
are unchanged, except Airy cells that change method (below).

- *DNG.* At most 64 opcodes are applied per opcode list (the rest are reported, not applied); FixBadPixelsList rectangles are
  marked in one pass; a WarpRectilinear or FixVignetteRadial coefficient beyond ±10⁶ makes its list malformed, and opcode results
  stay finite. `maximumBytes` now counts semantic masks, which are decoded strip by strip; a file whose masks push the estimate
  over it now fails with `InvalidConfigurationError`. A file with very many strips or tiles imports. A tag that must hold one
  value and holds none, a header with no IFD, and a decoded JPEG XL tile PNG without a leading 13-byte IHDR fail with
  `InvalidConfigurationError`. An exception thrown by the caller's `jpegXlDecoder` rejects the import with `InvalidConfigurationError` (the original as
  `cause`; `InvalidConfigurationError` takes an optional `{ cause }`). `serializeRewrittenDng` requires strip or tile tables that match the image layout and do not
  overlap, and copied tag values that, with the strips or tiles, fit in the file's size. The DNG noise estimate's median selection has an O(n log n) worst case.
- *Release sequences* hold at most 10,000 frames (`maximumLogicalFramesPerSequence` too).
- *Temporal samples.* The rotation and translation quadratures, the extended-object projection and the stabilized capture
  samples take at most 256 temporal samples and 65,536 nodes (samples × points), checked before the points are read.
- *Charts.* A composite's distinct dead-leaves elements together use at most 8,388,608 lookup cells and 8,000,000 disks;
  dead-leaves elements with the same radii, seed and aspect share one generated texture.
- *Optics.* `calculateDetailLimit` refuses finite inputs whose image geometry overflows (it did not return); Airy cells whose
  frequency-domain work would exceed 2.5 × 10⁸ steps use the real-space method (cells move by at most 2 × 10⁻¹³; only explicit kernel
  radii of 10 or more); a diffraction profile whose largest β times (R + 1)² times its wavelength count exceeds 400 × 32 × 33² is refused.
- *Sensor.* Spectral curves are interpolated by binary search (same values); channel lists and evidence lists with holes are
  refused at their first hole.
- *CI.* A test-once proof counts only from a successful run on the tree it names; a re-run of `publish.yml` for a version that
  is already published passes only when the registry's `dist.integrity` matches the verified tarball. The WebGPU and Pages workflows
  install Chromium with the lockfile's `playwright-core` 1.63.0, a new exactly pinned devDependency (Apache-2.0; owner decision
  2026-11-21), instead of `npx --yes playwright@1.63.0`.

## 2.27.0 — published November 19, 2026

A minor release: lower CPU cost of the display view with lens corrections and sharpening (#649), with camera rotation under a
rolling shutter and defocus (#651), of defocused and long-lens Quality frames (#653), with catalogue lenses (#655, CPU) and with
develop options (#656), and layered chart scenes (#652). Measured before and after below and in docs/DISPLAY_VIEW.md, "2.27.0 cost
cases". See the [2.27.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_27_0.md).

- **Changed (fast defaults):** two new fast methods with full methods kept (registry entries `motion.shutter.rolling/view-row-bands`
  and `lens.catalogue/view-uniform-window`), and the fast rule of `output.highlightMode.reconstruct/view-moments` (3 or 6 points per
  axis instead of 6). Each is the default for the display view and sRGB samples; `fast: false` (and the record's own flag) takes
  the full method. Every other change in this release gives the same results within rounding (the 2.27.0 rule: per-site electrons
  within 1e-9 relative, 8-bit samples within one code) and takes no flag.
- **New fields:** `view.defocus.rollingBands: { rows, shiftSites }`, `view.lensPsf.uniformWindows`, and
  `view.rendering.chainPointsPerAxis: "3-or-6"` on fast requests (16 with `fast: false`, as before).
- **Diagnostics:** with lens corrections or sharpening, `diagnostics.sampleCount`, `siteEvaluations` and `sceneLookups` and
  `view.estimation`'s `evaluatedRealPixels` count the passes as they now run, so they are lower than in 2.26.0 for the same view.
- **Capture worker:** the on-demand limit is 52,000 B (owner approval: #649's and #656's code in the on-demand kits measured
  51,999 B, rounded up to the next 100 B; savings tracked in #658). The fast-worker and export limits are unchanged.
- **New (#652): layered chart scenes.** `scene: { kind: "layered-chart", cards, backPlane? }` (opaque fronto-parallel cards at
  several distances in front of an optional back plane with point lights) in `simulateCapture`, `simulateIdealReference`,
  `simulateDisplayView` and `prepareDisplayView`, after `prepareLayeredChartScenes()` (new; it loads the layered code, about
  10 KB gzip, as a lazy chunk, so the capture worker's bundle is unchanged; `test/capture-bundle.test.ts` checks that no layered
  module reaches it). New exports: `resolveLayeredChartPreset` (the staircase preset: macro, tabletop, large; the back plane two
  steps beyond the farthest card), `calculateLayeredChartDepths` (the depth report of a scene as a request writes it), `LAYERED_CHART_PRESET_SCALES`,
  `LAYERED_CHART_PRESET_STEP_RATIO`, `LAYERED_CHART_LIMITS` and the scene types. A layered scene implies
  `lens.defocus: { model: "geometric-disc" }` (recorded once: as a default for several surfaces, as the single-plane path's own
  record for one card); `result.scene.layers` reports each surface's distance, blur diameter, signed blur
  radius and depth of field; a new fast method (registry entry `scene.layers/occlusion-samples`: 4 occlusion rows per site of
  footprint fast, 16 full). One card filling the frame renders its chart's bytes. Refused in 2.27.0: motion, non-rectilinear
  projections, `lens.distortion`, `lens.vignetting`, `lens.catalogue`, `lens.pupilSampling`, `lens.psf`, `chartSize` and
  `illumination`, and point lights of which two lie closer than one site on both axes (one would be lost); no GPU path (CPU,
  labelled `unsupported-on-backend`). docs/LAYERED_SCENES.md, docs/USAGE.md ("Layered chart scenes").
- **Why minor:** new fast methods, assumption fields and fast-default changes, and the layered scene API.

Measured on one Apple M5 Pro (18 cores), macOS, Node 26.13.1: `JOBS=1 REPEATS=3 node scripts/benchmark-display-view-cases.mjs
649 651 653 655 656`, and the same with `DIST=` a 2.26.0 build (`94f56f3`) made in the same session; CPU time of the process for one
render, the fastest of three; load average 6–33 during the runs.

### #649 Lens corrections and sharpening in the display view

- **Faster, same bytes:** the passes of one call share a site store (each native site's expected electrons, keyed by its coordinates,
  32 MiB) and a store of the real pixels' recorded terms (32 MiB), both dropped when the call returns; with sharpening the view-size
  render runs for the first channel map only, and passes whose samples are not used draw no noise. Samples, expected values and noise
  equal 2.26.0's on 17 recorded cases (`test/display-view-detail-shared.test.ts`).
- 96 × 96 part of a 1500 × 1000 view, PV 50 1.2 Pro at f/8: no corrections 0.93 → 0.52 s; corrections 2.22 → 0.73 s; sharpening
  1.80 → 0.98 s; both 4.74 → 1.24 s. The absolute targets (corrections 1.9 s, sharpening 2.1 s, both 3.3 s) are met in every run.
  The ratios to the plain part move by about 20 % with the machine's load at these times; over three runs: corrections 1.42–1.79×
  (target 1.5×), sharpening 1.78–2.03× (target 1.7×, not met; the plain part itself got faster), both 2.40–2.91× (target 2.6×).

### #651 Camera rotation with a rolling shutter and defocus in the display view

- **Faster, same sum:** a plain defocus disc through the lens (projection, distortion, vignetting, rotation) takes the regrouped
  path (the in-focus signal, then the disc by runs): under a global shutter on fast requests, where the lens's cost rule finds it
  cheaper for the render; under a rolling shutter for every render of the request, whatever the region's size, by fixed row blocks
  (each row at its own instants with `fast: false`), so a request takes one method and a region equals the same pixels of the whole
  view bit for bit (`test/display-view-lens-rolling-regions.test.ts`).
- **Changed (fast default, `motion.shutter.rolling/view-row-bands`):** under a rolling shutter rows are grouped into bands of at
  most 63 that read the band's middle row's instants, chosen so the in-focus image moves at most 1/128 site (the plan's 1/32 failed
  its go/no-go at 0.14 code RMS against the full method; 1/128 measures 0.094, bound 0.1). Reported in `view.defocus.rollingBands`.
- 1194 × 796 view, 50 mm f/8, subject 0.63 m, disc radius 11 sites, CPU time: rolling out of focus 48 × 32: 14.45 → 0.88 s (fast;
  target 1.5 s) and 28.86 → 5.17 s (`fast: false`; target 7 s); 24 × 16: 3.96 → 0.40 s; global out of focus 24 × 16: 1.56 → 0.48 s
  (target 0.6 s; 2.2× the still out-of-focus region, target 3×). The issue's 192 × 128 region, rolling out of focus: 218 →
  7.27 s, 4.7× the in-focus region (1.56 s; target 3×, **not met**, owner-accepted: the 1/128 site band shift
  keeps the accuracy; open for 2.28.0).

### #653 Defocused and long-lens Quality renders

- **Faster, same sums:** channel-free in-focus tile sums, uniform windows in the tiles, rows on demand (output tiles in fixed 8-row
  blocks, in-focus tiles row by row; `regroupedDefocusCheaper` without its 192-site widening), and in focus the per-tap chart signal
  read from pre-integrated spectral radiance in fixed 16-site tiles, at most **48 MiB per render**. Per-site electrons within
  1e-15 relative of 2.26.0; samples identical on the cost cases' frames and within one code elsewhere: with AHD a rounding can flip
  the direction choice at a tie (a 64 × 24 region of the 200 mm Quality frame at 1:1: 2 of 4,608 samples one code apart); the hash locks of the three diffraction chart cases of `test/display-view.test.ts`
  and one of `test/display-view-pixel-memo.test.ts` re-recorded on x64 and arm64 (samples unchanged, expected values within
  1.4·10⁻¹⁴ relative).
- Quality options, 768 × 512 view: 50 mm f/2 focused at 0.8 × the subject distance, a 768 × 43 band 32.12 → 8.70 s (target 14 s),
  a 768 × 4 band 4.78 → 1.03 s (target 1.5 s); focused at 1.25 × 31.91 → 8.42 s; 200 mm f/8 in focus 6.45 → 4.46 s (1.45×; target
  1.15×).

### #655 Catalogue-lens display view (CPU)

- **Faster, same sum:** each site takes one kernel pass of its zone's PSF over the lattice's spectral radiance pre-integrated over the
  query offsets with each point's field factor; zone kernels are built without copying the materials' spectra and kept across
  prepared views by content (32 MiB); the view's lattice points invert a radial distortion by Newton steps (within 4 ULP of the
  bisection over 10⁶ radii of each catalogue profile; the capture keeps the bisection).
- **Changed (fast default, `lens.catalogue/view-uniform-window`, `lens.catalogue`'s flag):** on chart and material scenes a site whose
  every tap reads one material takes the field factor to second order (within 2.7·10⁻⁸ relative of the full method on every
  catalogue lens at its widest and narrowest aperture; go/no-go bound 1e-6). Reported in `view.lensPsf.uniformWindows`.
  The 17 hash locks of `test/display-view-detail-shared.test.ts` (catalogue-lens views) were re-recorded on x64 and arm64: samples
  unchanged; the two `fast: false` cases within 2.3·10⁻¹⁵ relative of 2.26.0 (rounding), the fast cases within 6.1·10⁻⁹ (the
  uniform-window method). A small catalogue view with `lens.catalogue: { kind, fast: true }` now reports
  `diagnostics.fast.applied["lens.catalogue"]: true` (the uniform windows run there).
- PV 50 1.2 Pro at f/8 against the 50 mm prime, whole views: 96 × 64 point aperture 31.91 → 11.74 s (7.0× the prime; target 16 s);
  192 × 128 43.77 → 17.47 s (6.1×); 96 × 64 with the 2 × 2 box 95.71 → 23.05 s, 2.0× the point aperture (target 1.3×, **not met**,
  owner-accepted; open for 2.28.0). Catalogue-lens views still render on the CPU with `gpu: "auto"`, labelled `unsupported-on-backend`; the GPU path for them is planned for 2.28.0 and #655 stays open for it.

### #656 Develop options in the display view

- **Changed (fast default, `output.highlightMode.reconstruct/view-moments`):** the fast chain rule takes 3 points per axis where
  every channel's standard deviation is below 0.01 and a kink probe finds no output clip, desaturation start or zero luminance within
  8.5σ, else 6 (owner decision 1). Inside the fast rule's documented bounds against the full rule (chain 1.45·10⁻², 2.41·10⁻⁴ for
  σ ≤ 0.01); the full rule (16 points) is bit-identical to 2.26.0. The GPU coupled kernels take the same order and probe.
- 96 × 96 part of a 1500 × 1000 view, 50 mm f/8: Standard, Recover and +1 stop 2.15 → 0.69 s (target 1.0 s; 2.9× the part without
  develop options, target 2.5×); Recover and +1 stop without Standard 1.28 → 1.22 s (target 0.8 s, **not met**, owner-accepted: the
  accuracy is kept; open for 2.28.0).

## 2.26.0 — published November 16, 2026

A minor release: the issues of milestone 2.26.0 (#639–#643, #645–#648) and the export kit. A flash light, rolling shutter with camera rotation in the display view and with defocus, a hand-shake trajectory, PNG Exif and subject distance in the metadata readers, thin-lens framing without the catalogues, and lower display-view render cost. See the [2.26.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_26_0.md).

- **Root exports:** 15 new, 2,081 → 2,096 (runtime exports 708 → 716): 10 from #641, 4 from #646 and 1 from #639. Nothing is removed or changed in kind.
- **Changed (fast defaults):** the display view's per-tap chart signal (#643) and its per-render defocus choice (#642); see those entries. Requests that were refused now render: camera rotation with a rolling shutter in the display view, and `lens.defocus` out of focus with rotation and a rolling shutter in captures (#640); PNG files in `parsePhotoMetadata` (#647).
- **New fields:** `subjectDistanceMeters` and `subjectDistanceRange` in `ExifCaptureFields` (#648); `format: "png"` in `PhotoMetadata` (#647).
- **Capture worker:** the JPEG and PNG writers are an on-demand export kit, measured as a third row; the on-demand limit is raised to 49,400 B (two owner decisions, 2026-11-16; below).
- **Why minor:** new root exports, new options and fields, and fast-default changes.

### Capture worker: the export kit (owner decision 2026-11-16, "Move export code out")

- The JPEG and PNG writers load on demand: `src/facade/export-kit.ts` (print JPEG encoder, export JPEG coder, PNG encoder, and the JPEG and PNG text-metadata writers, now in `output/text-metadata-writers.ts`) is one chunk that `simulateCapture` loads where it parses `output.format` "jpeg" or "png". Results are unchanged byte for byte; root exports are unchanged (`addJpegTextMetadata` and `addPngTextMetadata` are re-exported from the new module).
- `test/capture-bundle.test.ts` measures the kit as a third row, *export*, with its own limit (10,500 B: 10,403 B measured, rounded up to the next 100 B). The fast-worker limit is unchanged. Measured: fast 331,482 B (limit 338,900 B; 340,300 B before the move), on demand 49,382 B, export 10,403 B. The on-demand limit is raised from 47,400 B to 49,400 B (owner decision 2026-11-16, "Raise to 49,400 B": the measurement rounded up to the next 100 B; the growth is the flash and hand-shake code in the opt-in kit). docs/DISPLAY_VIEW.md, "Bundle size".
- Tests: `test/export-kit-cold-load.test.ts` (a JPEG and a PNG export from a fresh module graph load the kit once and match a warm export byte for byte).

### #639 Flash: an impulse light with power, falloff and ambient mix

- **New:** `illumination.flash` for `simulateCapture`, `simulateIdealReference`, `simulateDisplayView` and `prepareDisplayView`: a point light whose energy does not depend on the shutter time, set by `output: { guideNumberM }` (at ISO 100), `{ candelaSeconds }` or `{ luxSeconds, distanceM }`, with `powerFraction`, `position` (default at the camera on the axis) and `illuminant` (default a Planckian 5500 K stand-in). It lights the plane with H = Q·cos θ/d² lx·s and adds to ambient `sources` and `points` (slow sync). Type `MixedIlluminationFlash`.
- **Guide number:** Q = 10π·G²/(0.65·0.18·100) cd·s (CIPA DC-004-2020 standard exposure of the facade's 18 % grey card), so `exposure.greyCardDeviationStops` is 0 at distance × f-number = G at ISO 100.
- **Every path per site:** captures and exports, the ideal reference, the display view (fast and exact) and a print's GPU light table take the flash as a point of intensity Q/T over the exposure window T.
- **Exposure:** the meter reads ambient plus flash; aperture priority and program find the shutter whose own reading resolves to it (bisection on ln t). Reports are those at the resolved shutter.
- **Flash alone (owner decision 2026-11-16):** with no ambient reading (every zone, or the grey card), every shutter gives the same exposure, so aperture priority and program take 1/125 s within the body's shutter range and resolve the rest at it (assumption `exposure.flashShutter`).
- **Refused:** a flash with camera rotation, `motion.subject` or (#641) `motion.handheld`, and a rolling shutter shorter than its readout skew. `illumination` without two sources or a point may now hold just a flash; its message names the flash.
- Requests without `illumination.flash` keep their bytes, except the facade limitation that listed flash as not offered.
- Tests: `test/capture-flash.test.ts` (hand-computed exposures: guide number = d·N, inverse square, shutter independence, ambient + flash, the automatic modes, display view per site, GPU table). docs/MIXED_ILLUMINATION.md, "Flash"; docs/USAGE.md, "A flash in a capture".

### #640 Rolling shutter with camera rotation: the display view and defocus

- **Display view:** `simulateDisplayView` and `prepareDisplayView` render camera rotation with `motion.shutter: "rolling"`, in focus and with `lens.defocus` out of focus. Each site reads the scene at its own exposure window's temporal midpoints (start + (i + ½)·d/T, as the environment forms them), and every kernel tap of a site at the site's instants; the lattice cache is tagged with the instant. Each site's expected electrons equal the capture environment chain's within 1e-9 relative (`test/display-view-lens.test.ts`).
- **Captures:** `lens.defocus` out of focus with camera rotation and a rolling shutter renders. The image-space disc (#548) keeps one row's image per instant (bands of one row under a rolling shutter; banding changes memory only, never values). The RAW equals the environment PSF quadrature's with the same disc as `lens.psf` (`test/simulate-capture-defocus-optics.test.ts`). The field-variation bounds cover the first and last rows' midpoints.
- **Still refused:** a defocus kernel above 64 sites radius with rotation and a rolling shutter (its whole-frame run lattices are one per instant), and `motion.subject` with a rolling shutter out of focus or in the view.

### #641 Hand shake: a bounded, seeded trajectory and `motion.handheld`

- **New:** `motion.handheld: { seed?, stabilizationStops? }` for `simulateCapture`, `simulateIdealReference` (no effect: no camera effects), `simulateDisplayView` and `prepareDisplayView`. The camera rotation gains a hand-shake trajectory: on pitch and yaw, four sway sinusoids near 0.7, 1.4, 2.8 and 5.6 Hz and one tremor sinusoid at 8–12 Hz, 4.39 °/s RMS in magnitude. θ(0) = 0 and |θ(t)| ≤ 2·Σa on each axis. The RMS displacement grows as v·t at first (within about 10 % up to 100 ms) and levels off near 1°, where a constant 4.39 °/s turns 132° in 30 s. `stabilizationStops` (0–10) scales the trajectory by 2^−stops. It adds to `angularVelocityRadPerSec` (a pan) when both are given.
- **Evidence:** the short-exposure rate and the 100 ms linear range (Xiao et al., Proc. SPIE 7250, 2009, and 6502, 2007); yaw and pitch dominant, the rest negligible at about 20 focal lengths, and stops as a 2^N exposure-time ratio (CIPA DC-X011-2014 §3-3-4, §4-5, §6-3); tremor at 8–12 Hz (McAuley and Marsden, Brain 123, 2000); sub-degree rotations of 1/3 s handheld exposures (Köhler et al., ECCV 2012). The split over the components and the level the displacement settles at are modelling choices, labelled in `src/motion/hand-shake.ts`.
- **Every path per site:** the trajectory is folded into each instant's angular velocity (`ω + θ(t)/t`) on the environment's full and lean paths, the image-space defocus provider and the display view, so they rotate by the same numbers. Deterministic for a seed on every platform (xorshift32 phases, `portableSinTwoPi`).
- **API:** `createHandShakeTrajectory`, `calculateHandShakeAngularDisplacement`, `calculateHandShakeRmsDisplacement`, `HAND_SHAKE_MODEL_VERSION`, `HAND_SHAKE_RMS_ANGULAR_SPEED_RAD_PER_SEC`, `HAND_SHAKE_MAXIMUM_STABILIZATION_STOPS`; types `HandShakeOptions`, `HandShakeComponent`, `HandShakeTrajectory`, `CalculateHandShakeInput`. The capture records a `motion.handheld` assumption (seed, stops, bounds, the RMS displacement over the exposure, the components).
- Requests without `motion.handheld` keep their bytes.
- Tests: `test/hand-shake.test.ts` (determinism, the bound over 30 s, the cited RMS rate, the growth with time, 2^−stops scaling, and a capture's edge spread against the trajectory's image shifts: 6.95 sites measured for 7.44 predicted, and 0.249 for the 2-stop ratio of 0.25). docs/USAGE.md, "Hand shake".

### #647 Photo metadata: the PNG eXIf chunk

- **New:** `parsePhotoMetadata` reads PNG files (`format: "png"`): the IHDR size and the `eXIf` chunk (PNG specification, third edition, §11.3.3.6), with the same Exif fields, rules and thumbnail as a JPEG's. The chunks are walked by their stated lengths, so IDAT and every other chunk's data are skipped and never decompressed; an eXIf before or after IDAT is read.
- **Untrusted input:** the IHDR's and eXIf's CRC-32s are checked (a mismatch skips the chunk). Reported in `assumptions` and skipped: a second eXIf, a leading `Exif\0\0` identifier (stepped over), an eXIf above `maximumItemDataBytes`, a first chunk that is not IHDR, a length above 2^31 − 1 or a type that is not four letters (the walk stops), more than the new `PHOTO_METADATA_LIMITS.maximumPngChunks` (4096) chunks, and bytes that end inside a chunk or before IEND.
- JPEG and HEIF results are unchanged apart from #648's two fields. Tests: `test/photo-metadata.test.ts` (a PNG with Exif in both byte orders and both positions, one without, the engine's own encoder's PNG, and each malformed case). docs/IMPORT_AND_PNG.md, "PNG eXIf".

### #648 Exif capture fields: SubjectDistance and SubjectDistanceRange

- **New fields** in `ExifCaptureFields`, so in `parsePhotoMetadata`'s `exif` and the DNG import's `exif`: `subjectDistanceMeters` (0x9206, RATIONAL, meters) and `subjectDistanceRange` (0xA40C). A numerator of 0 is returned as `"unknown"` (also 0/0) and 0xFFFFFFFF as `"infinity"` (Exif 2.32 §4.6.5), not as numbers; another zero denominator is reported and ignored. The range codes 0–3 are `"unknown"`, `"macro"`, `"close-view"` and `"distant-view"`; other codes are reported and ignored. `ExifTagLookup` gains `rational(id, name)`, the stored numerator and denominator.
- Tests: a stated distance, unknown (0/1 and 0/0), infinity (0xFFFFFFFF/1 and /0), a zero denominator, a wrong type and each range code, in both readers.

### #646 Thin-lens framing without the lens catalogue and the sensor profiles

- **New:** `calculateThinLensSubjectDistanceForFraming` and `calculateThinLensChartFraming` (types `ThinLensSubjectDistanceForFramingInput`, `ThinLensChartFramingInput`): `calculateSubjectDistanceForFraming` and `calculateChartFraming` for a thin lens on a sensor, with the same code and results, from a module (`facade/subject-framing-thin-lens.ts`) that imports neither the catalogue nor the profiles. A `catalogue` or `sensorProfile` field is refused as unknown.
- **Smaller bundles:** the sensor-profile parser no longer imports the generic tier assets (the record and parser are in `equipment/sensor-profile-record.ts`, the tiers' ISO setting lists in `equipment/generic-iso-settings.ts`; the old import paths re-export them unchanged). A bundle of the two framing functions: 25,720 B gzip in 2.25.0, 12,537 B now; of the two thin-lens functions, 5,752 B. The capture worker: fast 338,893 B (−1), on demand 47,378 B (+12, the record's module in the opt-in kit).
- Results are unchanged; `test/framing-bundle.test.ts` fails if a catalogue or profile module enters the thin-lens bundle, or the tier assets the full one.

### #642, #643, #645 Display-view render cost

- **Changed (#643, fast default; new registry entry `chart.signal/view-per-tap`):** on a fast request the CPU display view sums a chart site's kernel taps in order, each integrated from its material's spectrum at every spectral node, instead of first forming per-material sums (2.21.0–2.25.0). The same sum regrouped, still integrated per site at use; a site whose taps read one material is unchanged. Labelled by the new `view.signal` assumption (`{ sum: "per-tap", fast: true }`); `fast: false` keeps the per-material sums. Measured (one CPU thread, same machine; a 768 × 128 band of the 200 mm wall-chart Guide frame, Quality): 2.20.0 8.6 s, 2.21.0–2.24.0 91–95 s, 2.25.0 57.8 s, all with the same samples; the time 2.21.0 added is the per-node work of every tap (each site of that band reads about 130 materials through 400 taps at 20 nodes), and the per-tap sum does it 1.6–1.8 times faster (a 768 × 16 band: 7.8 s → 4.5–4.8 s; the whole frame's twelve bands, side by side under heavy load: 887 → 489 CPU-seconds, byte-identical). Output: samples of the hash-locked views unchanged; expected values within 1.5·10⁻¹⁴ and noise standard deviations within 1.6·10⁻¹³ relative of 2.25.0 (four locks re-recorded on x64 and arm64).
- **Changed (#642, `lens.defocus/view-regrouped`):** the regrouped defocus of #612 is chosen per render from its operation count, including the region's size (the combined kernels' (2R_c + 1)² taps for each site the render reads against the regrouped path's fixed in-focus tiles and runs), so a region of a few pixels keeps the combined kernels: a 4 × 2 region took 8–15 times the combined kernels' time on the regrouped path. Whole views and large regions are unchanged. Two renders that take different paths agree to rounding (within 1e-9 relative and one 8-bit code; identical samples in every measured region).
- **Faster (#645, no output change):** the display view's full reconstruct chain (16³ Gauss–Hermite nodes per pixel, `highlightMode: "reconstruct"`/`"reconstruct-neighbors"` and the desaturation) keeps its results by the exact bits of its inputs (the pixel's channel moments and region ratios), so pixels with the same inputs reuse them: the same values. test/display-view-neighbors-gpu.test.ts took 415 s under coverage locally before and 35 s after (65 s and under 10 s without coverage); coverage shard 1 is back to the 20-minute limit.
- **Shortened:** `view.demosaic`'s AHD explanation (its measured figures now point to docs/DISPLAY_VIEW.md); values unchanged.
- **Capture-worker sizes (measured on the part; the release rows and the owner's decisions are under "Capture worker: the export kit"):** fast worker 338,894 → 339,222 B (limit 338,900 B; #642's cost model and #643's per-tap sum, after shortening `view.demosaic`'s explanation), on demand 47,366 → 47,482 B (limit 47,400 B; #645's kept chain results). test/capture-bundle.test.ts fails until the owner decides.
- Tests: test/display-view-per-tap-signal.test.ts (new), test/display-view-defocus-regrouped.test.ts (per-render choice, timing guard). docs/DISPLAY_VIEW.md, docs/API_STYLE.md, docs/DEVELOPERS.md.

## 2.25.0 — published November 16, 2026

A minor release: the 26 issues of milestone 2.25.0 (#612–#633, #635–#638). Standalone helpers, a photo metadata reader, DNG and JPEG Exif writers, a half-size DNG preview, front-of-lens filters, look constants, catalogue-lens framing, glare, breathing and corrections, and faster defocused display views and exact catalogue PSFs. See the [2.25.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_25_0.md).

- **Root exports:** 72 new, 2,009 → 2,081 (runtime exports 681 → 708): 21 from #617–#619, 25 from #613–#616, 18 from #620–#626, 2 from #631 and 6 from #635–#638. Nothing is removed or changed in kind. DNG import schema 1.2.0 → 1.3.0 (new fields).
- **Renamed before release** (never published under the old names): `pinLookMidGray` → `resolveMidGrayPinnedLook`, `rewriteDng` → `serializeRewrittenDng`, `jpegExifCaptureSettingsFromFields` → `resolveJpegExifCaptureSettings`.
- **Changed (see "Default changes"):** two fast defaults (#612, #629), one corrected report (#631) and one corrected default with sensor profiles (#638); the new half-size preview's default method (#622).
- **Capture-worker size limits** raised by owner decision (2026-11-16): fast worker 337,500 → 338,900 B, on demand 47,000 → 47,400 B (measured 338,815 B and 47,358 B).
- **Not done:** `DNG_GAIN_SWITCH_CATALOG` stays empty (#623); lens ghosts are not rendered (#632).
- **Why minor:** new root exports, new options and import fields, and fast-default changes.

### Default changes (migration)

| What changed | Before (2.24.0) | Now (2.25.0) | Keep the old behavior |
| --- | --- | --- | --- |
| Display view defocus on the CPU (#612, `lens.defocus/view-regrouped`) | the disc regrouped after the in-focus signal only at a combined radius above 64 sites | on fast requests, any plain disc much wider than the diffraction kernel ((2R_c + 1)² > 4·(2R_f + 1)²); the same sum, only rounding differs | `fast: false` |
| `lens.catalogue` with `sensor.pixelAperture: "box"` on fast requests (#629) | the exact method | the field-grid fast method, the box folded into each lattice point | `lens: { catalogue: { kind, fast: false } }` |
| `result.scene.chart` through a catalogue fisheye (#631) | thin-lens coverage | the projected coverage (the image is unchanged) | none (a correction) |
| `developDngImage(raw, { size: "half" })` (#622, new option) | — | binned 2 × 2 on "srgb-8"/"srgb-16" by default; `size` defaults to "full", unchanged | `fast: false` for the exact half size |
| `sensor.fullWell` (linked) with `sensor.profile` (#638) | given at a 6 µm photosite, so a profile's own full well made its photosite smaller and its output brighter (medium format: 19,753 e⁻, +1.35 stops) | given at the profile's own photosite (`fullWell: { electrons: profile.fullWellElectrons }` changes nothing) | `referencePixelPitchMicrometers: 6` |

Requests without these options or combinations keep their 2.24.0 bytes.

### #635–#638 Sensor profiles: ISO lists, phone-lens framing, fixed pattern on downsized views, full well

- **New (#635):** `SENSOR_PROFILE_ISO_MARKINGS` (the third-stop markings ISO 32–102 400) and `resolveSensorProfileIsoSettings(profile)`, a profile's ISO settings from its base ISO to its maximum (the values `exposure.iso` takes with it; the phone profile's are ISO 40–6 400).
- **New (#636):** `calculateSensorProfileFrame({ profile, width, height, pixelPitchMicrometers?, catalogueLens? })`, the frame a capture renders on a profile (the `sensor.profileView` record, now built by the same function in the capture), and `sensorProfile: { profile, width, height, pixelPitchMicrometers? }` in place of `sensor` in `calculateSubjectDistanceForFraming` and `calculateChartFraming`: with `catalogue` the lens is resolved on the whole sensor and the frame is the capture's, so the phone profile's three lenses frame as they render (their coverage and magnification match the capture's `result.scene.chart`). `resolveGenericLens` already accepted the three phone lens ids; a test now pins it. Types `CalculateSensorProfileFrameInput`, `SensorProfileFrame`, `SubjectFramingSensorProfile`.
- **New (#637):** `sensor.fixedPatternNoise` on a profile's downsized view (a site that sums N photosites), which was refused: the site takes the summed pattern, PRNU and DSNU σ/√N, row and column offsets σ·N^(3/4), hot sites with probability 1 − (1 − f)^N and a dark factor that keeps the mean dark charge; at the profile's own pitch the pattern is unchanged, below one photosite it is still refused. Checked against 4 × 4 sums of the native pattern (9,216 sites: standard deviations within 5 %, mean dark factor within 1.5 %).
- **Fixed (#638):** with `sensor.profile`, a linked `sensor.fullWell` was read at a 6 µm reference photosite, so the profile's own full well gave the medium-format profile a 19,753 e⁻ photosite, `sensitivityOffsetStops` 1.35 and a RAW signal 1.79 times higher (the phone profile: 342 e⁻, +4.65 stops). The reference is now the profile's own pitch, so that request is byte-identical to one without `fullWell` (offset 0). The "unusual for the pitch" note now uses the photosite's charge per µm²: 50,300 e⁻ unlinked on a 360 µm view of the 3.76 µm profile was noted as 0.39 e⁻/µm² and is now 3,558 (not unusual); 900,000 e⁻ reads 63,660 e⁻/µm² (it read 6.7). Tiers are unchanged.
- **Sizes:** the fast worker 338,890 B and on demand 47,366 B, within the limits (the summed pattern in the fast worker; four refusal messages shortened to make room).
- Tests: `test/sensor-profiles-2-25.test.ts`, `test/sensor-profile-pins.test.ts` (captures without the new behaviour, digests recorded on `087dc6f3`). docs/SENSOR_PROFILES.md, docs/LENS_CATALOGUE.md, docs/QUICK_START.md.

### #631 Chart fit and coverage through the catalogue fisheyes

- **New:** `calculateSubjectDistanceForFraming` and `calculateChartFraming` take `catalogue` (a lens id, or `{ kind, breathing? }`) instead of a focal length. A fisheye frames the chart through its equisolid projection r_i = 2v·sin(θ/2) and its distortion, as the capture renders it; coverage is the chart's image along the frame's axes. The result's new `lens` block gives the plane the frame sees and the field of view (null outside a circular fisheye's image circle or at 90°). Rectilinear catalogue lenses keep the thin-lens framing. New types `SubjectFramingCatalogueLens` and `SubjectFramingLens`.
- **Fixed:** `result.scene.chart` of a fisheye capture with `chartSize` reported the thin-lens coverage; it now reports the projected one (1 m chart at 1 m on full frame through *PV 15 2.8 Fisheye Pro*: 41.1 % of the width, not 42.3 %). The image is unchanged.
- Tests: `test/lens-catalogue-framing.test.ts` (worked example, every fit for both fisheyes, the rendered chart's width within a pixel of the report). docs/LENS_CATALOGUE.md, "Chart framing through the fisheyes".

### #632 Veiling glare and focus breathing for catalogue lenses

- **New, opt-in:** `lens: { catalogue: { kind, flare: true } }` renders the lens's veiling glare as the catalogue defines it: per site (1 − g)·μ + g·Σ_λ A_c(λ)·Ē(λ), Ē the frame's mean image irradiance, integrated with each site's own channel response (no per-channel table), on the fast and exact capture paths, region renders and the display view. Needs a still camera and a chart or material scene under uniform light. Fast: the mean on every n-th site, n = ⌈√(W·H / 65,536)⌉ (registry `lens.catalogue/flare-veil-mean`); exact: every site, and the per-site signal with each site's exact kernels.
- **New, opt-in:** `breathing: true` renders the lens's focus breathing: the field of view × (1 + Δ) at the focus distance, as the image scale (the renderers read the plane at d·(1 + Δ)); the irradiance is unchanged. `result.scene.framedWidthM` and the chart report follow. Not with `motion.subject`.
- **Not rendered:** ghosts. The catalogue gives a ghost's power but not its position, size, shape or color, so rendering one would mean inventing them; the `lens.catalogue.flare` assumption says so.
- **Unchanged:** every capture without `flare` or `breathing` (`test/lens-catalogue-optics-pins.test.ts`, SHA-256 pins recorded on this release branch before #631/#632). Tests: `test/lens-catalogue-flare.test.ts`, `test/lens-catalogue-framing.test.ts`. docs/LENS_CATALOGUE.md, "Flare and breathing".
- **Sizes** (the app's capture-worker shape, rolldown 1.2.9, zlib level 9, against this branch's base): fast worker 334,399 → 335,754 B, on demand 45,894 → 46,301 B (the reports in the opt-in kit). Limits 337,500 and 47,000 B, not raised.

### #628 display view: lens corrections and sharpening

- **New:** `simulateDisplayView` and `prepareDisplayView` accept `output.lensCorrections` (a catalogue lens's distortion, lateral colour and vignetting corrections) and `output.sharpening`, which they refused (`src/facade/display-view-detail.ts`, in the on-demand opt-in kit). `output.diffractionCorrection` is still refused, and so is the vignetting correction with `highlightMode` `"reconstruct"`/`"reconstruct-neighbors"` or `gamutHandling: "desaturate-to-luminance"`. Both run on the CPU (`gpu: "auto"` falls back, labelled `unsupported-on-backend`). New assumptions `view.lensCorrections` and `view.sharpening`.
- **Lens corrections, fast (the view's default; registry `output.lensCorrections/view-footprint`):** each display pixel reads the developed rectangle its corrected rectangle maps to, with the vignetting gain on each developed pixel's linear colour before the tone curve; with lateral colour, one pass per channel. **Exact (`fast: false`):** each output pixel reads its source point's four developed pixels with the capture's bilinear weights and gain, rendered from their combined moments (bilinear demosaic, per-component tone curves). The renderer takes the reading through a new hook (`DisplayViewSetup.correction`); views without the options are unchanged.
- **Sharpening (one method):** the capture's own unsharp mask on the expected values of the region's real output pixels and the mask's reach (a 1:1 render), area-averaged in linear light; the noise is scaled by the mask's noise gain at display scale. A display-scale mask was measured and left out (no closer to the capture than no mask).
- **Against the box-downsized capture with the same options** (`test/display-view-lens-corrections.test.ts`; slanted edge, 192 × 128 frame; 8-bit codes): PV 24 1.8 wide open with all three corrections, at 8 real pixels per display pixel fast 0.16 RMS and 2.2 at most, exact 0.011 and 0.057; at 2, fast 0.26 and 12.1 (the edge's demosaic overshoot, which the capture interpolates before its tone curve clips it), exact 0.031 and 0.18 (the uncorrected view is 25.8 codes RMS from the corrected capture). Sharpening (σ = 1, amount 1) at 8, 2 and 1: within 0.06 code RMS and 0.4 at most. The noise of a uniform 18 % patch at ISO 3200 (σ = 1, amount 1): 1:1 view 0.0549 against the capture's 0.0488 in linear light (12 % high: the gain treats pixels as independent, the capture's demosaic correlates them), at 4× 0.0170 against 0.0161. docs/DISPLAY_VIEW.md, "Lens corrections and sharpening".
- **Size** (the app's capture-worker shape, rolldown 1.2.9, gzip level 9, this tree): fast worker 334,399 → 337,486 B (limit 337,500 B), on demand 45,894 → 46,952 B (limit 47,000 B), for #628, #629, #630 and #633 together. Merged with #631/#632 the worker measures 338,815 B fast and 47,358 B on demand, so the limits were raised by owner decision (2026-11-16) to 338,900 B and 47,400 B, the measurements rounded up to the next 100 B. The view's correction and sharpening code is in the opt-in kit and takes the renderer's functions as arguments, so the kit (which captures load too) never imports the renderer.

### #629 fast named-lens method with the box pixel aperture

- **Changed:** `lens.catalogue`'s fast method (#568) now takes `sensor.pixelAperture` "box" (it ran the exact method before). The box folds into the scene before the PSF taps: each lattice point carries its box-integrated spectral radiance (its nodes' materials and field factors; spectra cached per point, each site still integrated per tap and node), and each site's one blended kernel serves its N² nodes. The run-time check against the exact chain is unchanged. `fast.lens.catalogue` reports `boxSamplesPerAxis`. `sensor.antiAliasing` still takes the exact method.
- **Accuracy** (against each node's own exact kernel and taps, 4-cell grid, fast request): 768 × 512, PV 24 1.8 wide open, 2 × 2 nodes 8.3e-4 of the peak and 1.8 % of a dark site's own value, 4 × 4 nodes 7.3e-4 and 1.2 %; PV 50 1.8 at f/8 3.3e-4 and 0.54 %; 6 µm regions at most 2.0e-4 and 0.21 %. The test holds 2e-3 and 3 % against the environment quadrature. docs/LENS_CATALOGUE.md, "The box pixel aperture".

### #630 diffraction correction with catalogue lenses

- **Changed:** `output.diffractionCorrection` accepts `lens.catalogue` (it needed `lens.diffraction`): it inverts the diffraction OTF of the lens's own uniform circular pupil D = f/N at the working f-number z/D its PSF uses (z the thin-lens image distance at the focus). The lens's aberrations are not inverted. The assumption adds `pupil: "lens.catalogue"`.
- Test: `test/diffraction-correction-catalogue.test.ts` (PV 50 1.8 at f/16 on 2 µm pixels: the RAW unchanged, N_w equal to z·N/f within 1e-12, the default FIR radius the Airy third dark ring at it, the edge's 10–90 % rise at most 0.85 of the uncorrected one).

### #633 faster exact named-lens PSF

- **Changed (same results):** the exact catalogue PSF path (the environment PSF quadrature) built a full validated query and result envelope for every kernel tap at every spectral node. The lean executor now maps each tap point once per instant for all spectral nodes (`calculateMappedSensorEnvironmentRadianceQuery`'s arithmetic without its envelope), computes each tap's field throughput once for all nodes, and reads lens-mapped taps by key from the engine-built evaluator (#394's key taps, now with lens field mappings; the distortion area factor applied once, as before). Each CFA phase's template site still checks the lean plan and execution against the full planner and executor bit for bit. A fisheye tap beyond the horizon has no key and keeps request taps.
- **Speed** (the issue's case: a 64 × 64 region of a 24 MP frame, PV 50 1.8 at f/8, exact method; back to back on a heavily loaded machine, load average 200–500, so CPU time of the process is the measure): 52.0 s → 6.7 s of CPU (352 s → 44 s wall), 7.8× faster, the same image hash; the fast method takes 0.46 s of CPU there, so the exact method went from 113× to 15× the fast one. The remaining cost is mostly the PSF resolved at every site and spectral node (the exact method's definition) and the template sites' full checks.
- **Unchanged:** every RAW and image, bit for bit (`test/simulate-capture-lens-catalogue-exact-speed.test.ts`: against the full path for rectilinear, fisheye, defocus and rotation cases; `test/native-environment-key-taps.test.ts`, now with lens field mappings on key taps). A timing guard holds the exact path's CPU time within 40 times the fast path's on the same region.

### #612 Defocused display views: faster, same pixels

- **Fixed:** defocused Quality display views became far slower in 2.21.0 because each site looked up its per-material kernel sums with a linear search. The lookup is now indexed; output is bit-identical.
- **Default change:** on the CPU, a plain defocus disc much wider than the diffraction kernel now applies the disc after the in-focus signal (the regrouping already used above 64 sites), at any radius. It is the fast default for display views (`lens.defocus/view-regrouped`); `fast: false`, the GPU, shaped bokeh kernels and the lens path keep the previous method. On the measured Guide cases the output is identical to the previous method.
- **Fixed (WebGPU):** the GPU renderers recompute the pixels they flag on the host; with the regrouped disc they used the GPU's combined kernels there, while the CPU reference regroups, so a recomputed pixel could differ from the reference by the regrouping's rounding (1e-10 in linear light, against the 2e-12 relative bound a recomputed pixel is held to; 3 components of the Siemens star (bar) case at f/2.8 on SwiftShader). They now recompute with the reference's own signal (`DisplayViewGpuSetup.reference`), so recomputed pixels are the reference's values again. CPU output is unchanged.

### #613–#616 Standalone helpers: equivalent ISO, program line, sensor figures, exposure helpers

- **New (25 root exports, 8 of them runtime; nothing removed or changed):**
  - `calculateFormatEquivalentIso` (#613): the ISO on a target format with the same total light and output brightness, S′ = k²·S with the diagonal crop factor of `calculateSensorEquivalence` (shared code). Derivation from image illuminance ∝ 1/N² (Greivenkamp, OPTI-502) and S = 10/H (CIPA DC-004-2020 §3.2); labeled an approximation for noise (equal photon shot noise only for equally efficient sensors).
  - `calculateProgramLine` (#614): the capture's program line for a lens's f-number range and the pair it chooses for an EV100 or luminance at a fixed ISO. The exposure anchor, the lens-range exposure profile and the generic line move from `simulate-capture.ts` into `src/facade/program-exposure.ts`, which both use; the pair comes from `resolveProgramAutoExposureMode` on the same tier capabilities and the capture's 16 × 16 zone mean.
  - `calculateSensorFigures` (#615, async): engineering and EMVA 1288 dynamic range (and per ISO), the per-photosite read noise and the mid-grey charge, noise components and SNR at the standard exposure, for a sensor profile or a tier with optional sensor characteristics. The figures are the capture's own `result.sensor.native`, computed by `simulateCapture` on a 2 × 2 grey card at the standard exposure (a few milliseconds).
  - `calculateSunnySixteenExposure`, `calculateStandardExposure`, `calculateFreezeShutterSpeed`, `SUNNY_SIXTEEN_CONDITIONS`, `NAMED_LIGHT_LEVELS` (#616). Sunny 16 from Kodak publication F-4017's daylight table; light levels from P. Schlyter's illuminance table and Wikipedia, "Lux" (THIRD_PARTY.md); the standard exposure is the capture's (N²/t = 0.065·L·S, now in `src/exposure/standard-exposure.ts`, which the capture imports); the freeze shutter uses `calculateProjectedMotionBlur`.
- **Unchanged:** every capture's bytes. The moved code is the same arithmetic; `test/program-line-lens-range.test.ts` (its SHA-256 pins) and `test/capture-bundle.test.ts` pass. The app's capture-worker shape (rolldown 1.2.9, zlib level 9, this tree): fast worker 333,444 → 333,454 B gzip, on demand 45,110 → 45,117 B (limits 337,500 B and 47,000 B, not raised); the new exports are not in the worker.
- **Agreement tests:** `test/program-line-standalone.test.ts` (eight lens ranges and light levels: the same f-number, shutter and ISO as `simulateCapture`'s program mode), `test/sensor-figures.test.ts` (dynamic range, EMVA figures, read noise and mid-grey components equal to a capture of the same profile and ISO at another scene, size, f-number and shutter), `test/exposure-helpers.test.ts` (the standard exposure against the capture's grey-card metering), `test/format-equivalent-iso.test.ts`.
- **Docs:** docs/USAGE.md (four sections with runnable examples), docs/AGENT_GUIDE.md, llms.txt, the API reference task index.

### #621 JPEG Exif writer

- **New:** `setJpegExifCaptureSettings(jpeg, settings)`, `resolveJpegExifCaptureSettings(fields)`, `JPEG_EXIF_CAPTURE_SETTING_KEYS` and the types `JpegExifCaptureSettings` and `JpegExifDateTaken`. The JPEG's Exif block is replaced by one written from an allowlist: exposure time, f-number, ISO (as SensitivityType 2 with RecommendedExposureIndex, as the engine's exports write it), focal length, 35 mm focal length, exposure bias, white balance, date taken (DateTimeOriginal, SubSecTimeOriginal, OffsetTimeOriginal), Software and Orientation, plus Exif 2.32's mandatory tags for a compressed image. Every earlier Exif segment is removed; other segments and the image data are kept byte for byte. The setting names are those of the shared Exif capture fields, so `parsePhotoMetadata` reads them back.
- A separate step rather than an encoder option, so `simulateCapture`'s and the display view's bundles are unchanged.
- Tests: `test/jpeg-exif-writer.test.ts` (engine JPEGs only; no photo is used).

### #623 dual-gain switch points

- `DNG_GAIN_SWITCH_CATALOG` stays empty. A second review (2026-11-15; THIRD_PARTY.md, "Dual-gain switch points") found one manufacturer statement of a switch point (the Blackmagic Pocket Cinema Camera manual: ISO 1,250 and above use the second native ISO), but the Make and Model tags of those cameras could not be checked on a public file, so it was not added. Panasonic, Sony, Nikon and Canon sources give base sensitivities with overlapping ranges or video-only values, and measurement sites grant no reuse. No value was derived or estimated. docs/IMPORT_AND_PNG.md ("Adding a gain-switch entry") says how an entry is added and that a caller-supplied `highGainFromIso` is needed meanwhile.

### #625, #626 look constants and a pinned mid-gray

- **New (#625):** `STANDARD_LOOK` and `FLAT_LOOK`, frozen `{ toneCurve: "naka-rushton-luminance", toneCurveParameters }` records with the documented parameters (Standard `{ exponent: 1.5, semiSaturation: 0.5009, whiteLuminance: 8 }`, Flat `{ exponent: 1, semiSaturation: 0.8465, whiteLuminance: 32 }`), and the type `NakaRushtonLook`. docs/USAGE.md uses them.
- **New (#626):** `resolveMidGrayPinnedLook(look, { linearMidGray, outputLevel? })` and `PinLookMidGrayOptions`: the look with its semi-saturation solved so that the curve maps `linearMidGray` to `outputLevel` (default: to itself), keeping the contrast and white luminance. With s = σⁿ the curve at m is (1 + s·Lw⁻ⁿ)/(1 + s·m⁻ⁿ), strictly falling in s, so the solution s = (1 − t)/(t·m⁻ⁿ − Lw⁻ⁿ) is unique; at m = 0.18 it gives the published σ values to their four decimals. Levels no σ in (0, 64] reaches are refused.
- Tests: `test/look-curves.test.ts` (the curve at the pinned level to 1 × 10⁻¹²; the median of a noisy 13 % patch through `calculateSdrRendering` at 16 bits equals the linear look's code; a `simulateCapture` uniform 18 % patch's luminance median matches the linear look's within 2 × 10⁻⁴ relative when pinned at its developed level, while the unpinned Standard look differs by more than 1 %).
- The new module is not imported by any existing module, so the capture and display-view bundles are unchanged.

### #627 repository links

- The package's `repository`, `bugs` and `homepage` fields and the docs already point to github.com/Photivra/engine (updated in #610). `npm run check:identity` now fails on any link to the repository's former name in the checked files (now including `llms.txt`), and when those three `package.json` fields are not exactly the Photivra/engine URLs.

### #620 DNG writer

- **New:** `serializeRewrittenDng`, `DNG_REWRITE_SCHEMA_VERSION` (1.0.0), `DNG_REWRITE_LIMITS` and `DNG_REWRITE_ALLOWED_TAGS`: writes a DNG from a DNG file, optionally with an edited AsShotNeutral or AsShotWhiteXY, BaselineExposure, default crop or Orientation. Only the tags on the allowlist are written: the raw image's layout and data tags, the camera and color-profile tags, the Exif capture settings that `ExifCaptureFields` reads (plus ExposureBiasValue and the lens's specification, make and model) and the semantic masks. GPS data, serial numbers, the owner's name, Artist, Copyright, maker notes, DNGPrivateData, XMP, IPTC, ImageUniqueID, RawDataUniqueID, the original raw file and its name, dates, previews and Content Credentials are left out; the result lists the tag ids written and left out (no values).
- The strips or tiles are copied byte for byte (no re-encoding) in the source's byte order. The written file reads back through `parseDngRawImage` with the same codes and development fields, and `developDngImage` gives the same pixels.
- Docs: docs/IMPORT_AND_PNG.md, "Rewriting a DNG without personal data"; docs/USAGE.md.
- Tests: `test/dng-writer.test.ts` (synthetic DNGs in both byte orders, uncompressed and lossless JPEG, with a preview, a semantic mask, an Exif IFD and a GPS IFD carrying marker strings that must not appear in the output; the edits; invalid input and truncated files; the engine's own DNG export developed before and after). No photo is used.

### #622 reduced-size DNG preview

- **New option:** `developDngImage(raw, { size: "half" })` (`DevelopDngImageOptions.size?: "full" | "half"`, default "full") develops a half-size image for on-screen previews. Fast (the default for "srgb-8" and "srgb-16"): each 2 × 2 CFA repeat is binned into one RGB pixel, the mean of its sites of each color (per-site sums, no table), with OpcodeList3 at scale 0.5 and the color, gain map, exposure, tone curve, RGB tables, crop and Orientation on the half grid. Exact (`fast: false`): the full-size exact development (AHD) averaged over each 2 × 2 block in linear light before the tone curve. LinearRaw images are averaged over 2 × 2 blocks. The crop maps outward to [⌊x/2⌋, ⌈(x + w)/2⌉); an odd last stage row or column is dropped. A file imported at half size is refused.
- **Result:** `DevelopedDngImage.size` (new field) and `demosaic` gains `"bin-2x2"`. New registry entry `developDngImage/size.half` in `SIMULATE_CAPTURE_FAST_METHODS`; the fast path adds the assumption `fast.developDngImage.size.half`.
- **Unchanged:** the full-size path (`size` omitted or "full") is byte for byte the same; `test/dng-development-half.test.ts` checks three option sets against digests recorded on the 2.24.0-era code.
- **Accuracy (measured, this tree):** against the exact half size on engine DNGs (192 × 128 stage images, linear-light component differences away from a 2-pixel border): uniform 18 % patch mean 2.0 × 10⁻³ (noise), bias −2.6 × 10⁻⁶; color patches median 2.5 × 10⁻³, 99th percentile 0.13 (patch edges, where binned red and blue sit half a site off center); Siemens star median 5.0 × 10⁻³, 99th percentile 0.72 (its aliased center). An approximation for viewing; save at full size.
- **Speed:** on a synthetic 6000 × 4000 mosaic, on a heavily loaded machine (load average about 400; absolute times far above an idle machine's), the fast half size took 41.6 s and 74.9 s (two runs) against 144.8 s (one run) for the fast full size. The stage image still runs at full size.
- Tests: `test/dng-development-half.test.ts` (new; engine-written and synthetic DNGs, no photo).

### #624 front-of-lens filter in captures and the display view

- **New option:** `lens.filter` in `simulateCapture`, `simulateIdealReference`, `simulateDisplayView` and `prepareDisplayView`: one front-of-lens filter profile (for example `GENERIC_ND_FILTER_PROFILES[10]`) or an array in light-path order, as `parseFrontOfLensFilterProfile` accepts them; each must cover 380–780 nm, and a `spectral-transmission` filter must state vacuum wavelengths. New root type `SimulateCaptureLensFilterReport`; the results' `exposure.filter` and the `lens.filter` assumption report it.
- **Rendering:** the stack's transmission multiplies the lens transmission at every wavelength, so each site integrates its light through the filter on every path (sRGB, DNG, JPEG, PNG, the ideal reference, the display view on the CPU and in the WebGPU kernels, which read the same per-node tables). A spectrally flat stack is one factor resolved at 550 nm; a spectral one is sampled at its filters' sample wavelengths and interpolated linearly.
- **Exposure:** the meter reads through the filter (photopic luminance of L(λ)·T(λ); the grey card through it too), so the automatic modes and Auto ISO compensate. For a flat stack the resolved shutter equals `calculateFilteredExposureTime`'s t / T at the same f-number and ISO, before the resolvers' steps and limits. Manual mode only darkens. With a filter, `standardExposureDeviationStops`, `standardExposureIlluminanceLux` and `greyCardDeviationStops` are those of the light through it.
- **Size:** the filter code is in the on-demand opt-in kit, loaded only by a request with `lens.filter`. The fast worker shape still grows (rolldown 1.2.9, gzip level 9, this tree: 333,473 → 334,091 B against its 337,500 B limit; on demand 45,105 → 45,878 B against 47,000 B), mostly `parseFrontOfLensFilterProfile`, which stays in the first load because its module is already loaded there. No limit was changed.
- Tests: `test/simulate-capture-lens-filter.test.ts`: with grey-card metering at the default illuminance (1/125 s at f/8, ISO 100 without a filter) aperture priority resolves `calculateFilteredExposureTime`'s t / T (to 1e-12, relative) for the 3-, 6- and 10-stop presets and a stack; in six automatic and Auto ISO modes, and on the sRGB-16, DNG, PNG (box aperture), JPEG (diffraction) and defocus paths, the display view and the ideal reference, a 2^-k filter gives the same settings and the same samples, bit for bit, as the unfiltered request at 2^-k times the illuminance; a spectral warming filter changes the color balance and meters its photopic transmission; unusable filters are refused.

### #617–#619 photo metadata and sensor equivalence from a file's statements

- **New (#617):** `parsePhotoMetadata`, `PHOTO_METADATA_SCHEMA_VERSION` (1.0.0), `PHOTO_METADATA_LIMITS` and `PHOTO_METADATA_XMP_NAMESPACES`: a reader of JPEG and HEIC/HEIF headers (no pixels decoded). It returns the Exif capture settings (exposure time, f-number, the ISO fields and the resolved ISO, focal length, FocalLengthIn35mmFilm, DigitalZoomRatio, CompositeImage and its source counts, SubjectArea, the focal-plane resolution, the pixel dimensions), make, model, Software, Orientation, the primary image's size (and HEIF irot/imir), and the extra images and annotations the file declares, by type and size: the Exif thumbnail, Multi-Picture Format entries, HEIF auxiliary images (auxC: depth, disparity, alpha, mattes, HDR gain maps), thumbnails, tmap tone-map items and their gain-map inputs, Google container items, the Adobe gain-map, Google depth-map and embedded-image XMP namespaces and ISO 21496-1 gain-map metadata. Maker notes, GPS data and image data are never read. The input is untrusted: bounded reads and loops (`PHOTO_METADATA_LIMITS`), no recursion, at most 4 MiB copied per item; a malformed or truncated part is named in `assumptions`, and only input that is not a JPEG or HEIF file fails. A prefix of the file is accepted.
- **Shared Exif fields:** the capture fields are resolved by one module for the DNG import and the photo reader (`ExifCaptureFields`; `ImportedDngExif` and `ImportedDngSubjectArea` are now aliases of `ExifCaptureFields` and `ExifSubjectArea`), so the same tags give the same values from a DNG, a JPEG or a HEIF file.
- **DNG import (#618, schema 1.2.0 → 1.3.0):** `software` (Software, 305), `enhancedImages` (each NewSubFileType 16 IFD's layout and EnhanceParams, 51182; not decoded), and in `exif` `focalLengthIn35mmFilmMillimeters`, `digitalZoomRatio`, `focalPlaneResolution` (with its unit and pixels per millimeter) and `pixelDimensions`. EnhanceParams is no longer listed as "present and not applied" in `assumptions` (it is returned); the enhanced-image note now names `enhancedImages`.
- **New (#619):** `calculateImagingAreaFromFocalLength35Mm` (model `imaging-area-from-35mm-focal-length` 1.0.0) and `calculateSensorEquivalenceFromFocalLength35Mm` (model `sensor-equivalence-from-35mm-focal-length` 1.0.0): the imaging area and crop factor from FocalLength, FocalLengthIn35mmFilm and the image's aspect ratio (the inverse of the engine's diagonal 35 mm equivalence), with the basis used and the interval the whole-millimeter tag implies (±0.5 mm by default; "exact" only for a value stated exactly), fed into `calculateSensorEquivalence` with each quantity's interval. The docs note that converted DNGs can carry focal-plane resolution values that disagree with the stored image by 2×, so the 35 mm route is preferred when present.
- **Root exports:** 21 new, 2,009 → 2,030 (runtime exports 681 → 687). Nothing is removed; `ImportedDngExif` gains four fields.
- **Why minor:** new root exports and new fields on the DNG import result.
- **Sources:** Exif 2.32/3.0 (CIPA DC-008), CIPA DC-007-2009 (MPF), ITU-T T.81, Adobe XMP Part 3, ISO/IEC 14496-12, the AVIF specification v1.2.0 and the Android Ultra HDR format v1.1 (all free; THIRD_PARTY.md, "JPEG and HEIF metadata reader"). No runtime dependency is added. The capture-only and display-view bundles are unchanged (the new modules are not imported by them).
- Tests: `test/photo-metadata.test.ts` (synthetic JPEG and HEIF files from `test/helpers/photo-test-writer.ts`: every field, the shared Exif rules against the DNG import, every prefix of a file, named hostile structures and a fixed-seed mutation fuzz of 10,000 files), `test/dng-import-metadata.test.ts` and `test/stated-focal-length-equivalence.test.ts` (analytical: the forward equivalence returns the stated value, and the true area of four formats at seven focal lengths lies inside the interval of its rounded 35 mm value). No photo is used.

## 2.24.0 — published November 12, 2026

A minor release: the #607 research's "go" items for imported DNGs (owner-approved, 2026-11-11); two sample counts that follow the speed/accuracy flag (owner decision 2026-11-12); CI headroom; and the external Content Credentials validation. See the [2.24.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_24_0.md).

- **New:** `calculateDngRawClipping`, `estimateDngRawNoise`, `assessDngRawWhatIf`, `simulateDngRawWhatIf`, `DngRawWhatIfRefusedError`, `DNG_WHAT_IF_MINIMUM_MEASURED_TO_PROFILE`, `DNG_GAIN_SWITCH_CATALOG`, `resolveDngGainSwitch` and `developDngImage`; the import's `noiseProfile`, `exif`, `analogBalance`, `cameraCalibration1/2` with their signatures and `asShotWhiteXy` (DNG import schema 1.2.0).
- **Root exports:** 28 new, 1,981 → 2,009 (runtime exports 672 → 681). Nothing is removed or changed.
- **Changed (see "Default changes"):** exact requests take more samples by default: the box pixel aperture 8 × 8 (4 × 4 before) and the temporal midpoints under camera rotation or subject motion 16 (8 before). Fast requests are unchanged.
- **Why minor:** new root exports, new fields on the import result, and two default changes on exact requests.

### Default changes (migration)

| What changed | Before (2.23.0) | Now (2.24.0) | Keep the old behavior |
| --- | --- | --- | --- |
| `sensor.pixelAperture: "box"` default samples per axis (owner decision 2026-11-12) | 4 on every request | 4 on fast requests (sRGB samples, the display view); 8 on exact ones (DNG, JPEG, PNG, the ideal reference, `fast: false`, or the box record's `fast: false`). The fast default reports `diagnostics.fast.applied["sensor.pixelAperture.box"]: true` | `sensor: { pixelAperture: { kind: "box", samplesPerAxis: 4 } }` |
| `sensor.temporalSampleCount` default with camera rotation or subject motion (owner decision 2026-11-12) | 8 on every request | 8 on fast requests, 16 on exact ones; new fast option `sensor.temporalSampleCount` in `SIMULATE_CAPTURE_FAST_OPTIONS`, reported in `diagnostics.fast.applied` | `sensor: { temporalSampleCount: 8 }` |

An explicit `samplesPerAxis` or `temporalSampleCount` always wins and makes no choice (no `diagnostics.fast.applied` key for the temporal count). Requests without the box aperture or motion keep their 2.23.0 bytes, and fast requests keep them too.

### Sample counts that follow the speed/accuracy flag

- **Box pixel aperture.** The N × N midpoint rule's default N follows the box's flag (its record's `fast`, else the request's). Error against a 16 × 16 reference (ideal reference, 384 × 256 sRGB-16, RMS of the normalized samples; this tree): Siemens star 6.1 × 10⁻³ at 4 against 1.9 × 10⁻³ at 8, dead leaves 2.0 × 10⁻³ against 7.3 × 10⁻⁴, slanted edge 7.9 × 10⁻⁴ against 2.4 × 10⁻⁴. The 2.22.0 measurement (#590) on its scenes: RMS 1.75 × 10⁻² / 4.1 × 10⁻³ / 1.25 × 10⁻² at 4 against 6.1 × 10⁻³ / 1.1 × 10⁻³ / 2.1 × 10⁻³ at 8.
- **Temporal midpoints.** The default count under camera rotation or subject motion follows the request's flag. Error against 64 midpoints (ideal reference, 384 × 256 sRGB-16, yaw 0.05 and pitch 0.02 rad/s at 1/15 s): RMS 3.1 × 10⁻² / 1.0 × 10⁻² / 3.8 × 10⁻³ at 8 against 1.7 × 10⁻² / 6.1 × 10⁻³ / 2.4 × 10⁻³ at 16 (Siemens star, dead leaves, slanted edge; `simulateCapture` with one noise seed at 1,000 lux, so the figures include the seeded noise's response to the changed expected values; 32 midpoints measure 8.7 × 10⁻³ / 3.3 × 10⁻³ / 8.9 × 10⁻⁴). The 2.22.0 measurement: 0.125 / 0.18 at 8 against 0.074 / 0.096 at 16. `motion.subject`'s fast method (#551) still takes fewer midpoints on fast requests when the streak is short.
- **Cost on exact requests** (Apple M5 Pro, Node.js 24.19.0, 384 × 256 DNG of the Siemens star; median of three, one run for motion): box 78 ms at 4 and 197 ms at 8 (the sRGB-8 fast default 74 ms); camera rotation 1.40 s at 8 and 2.03 s at 16 (the sRGB-8 fast default 1.45 s). The 2.22.0 measurement: box 90 ms at 4 and 242 ms at 8; moving 25.9 s at 8 and 51.3 s at 16.
- **Registry and report.** `sensor.pixelAperture.box` is now `fast-and-exact` in `SIMULATE_CAPTURE_FAST_METHODS`; `sensor.temporalSampleCount` is a new entry and a new key of `SIMULATE_CAPTURE_FAST_OPTIONS` (a top-level flag only, like `sensor.spectralStepNanometers`); `motion.subject/temporal-midpoints` names the new exact default. A fast default sets `assurance` to `approximation-with-a-priori-bound`.
- Tests: `test/sample-count-defaults.test.ts` (new); `test/fast-flag-convention.test.ts`, `test/ideal-reference.test.ts` and `test/simulate-capture-subject-motion.test.ts` follow the new defaults. The test suite renders exact box and moving cases with explicit counts, so its run time is unchanged (local full run 3,219 s of file time on 2.23.0, 3,071 s on this tree).

### CI headroom (owner decision 2026-11-12)

- **Coverage shards:** `test/shard-weights.json` is re-recorded from the CI times of #608's last run (43174074697, all ten shards; 410 files). A file listed under its new `alone` key gets a coverage shard of its own (`test/helpers/weighted-shard-sequencer.ts`; the Node test parts are unchanged): `test/display-view-neighbors-gpu.test.ts`, whose region-order test (the whole view's CPU reference with the full rule, about 40 s without coverage) took 863–1,041 s under coverage. The other nine shards carry about 2,116 s of file time each (1,310–2,554 s on the last run).
- **Split by test:** `test/simulate-capture-lens-catalogue.test.ts` (827 s under coverage; on this pull request's first run its shard reached the 20-minute limit) is split into two files with the same eleven tests: the sharpness, coma and lateral-color checks stay, and distortion, vignetting, the fisheyes and the options move to `test/simulate-capture-lens-catalogue-2.test.ts`; the chart helpers move to `test/helpers/lens-catalogue-charts.ts`. The weights take the CI times of this pull request's first run (nine shards, 367 files) where it has them.
- **Per-test deadlines:** `test/binomial-sample.test.ts` 60 s per test (it timed out once at the 5 s default on a Node 22.13.0 test part) and `test/display-view-coupled-gpu-reconstruct.test.ts` 900 s (561 s under coverage; its 300 s deadline ran out once on a Node 22.13.0 test part); both scale with the coverage factor.
- No job time limit was raised and no test was removed.

### Documentation

- **Content Credentials (#165):** docs/CONTENT_CREDENTIALS.md no longer says the engine's DNG is laid out as c2pa-rs writes it. JPEG and PNG match c2pa-rs byte for byte; for DNG, c2pa-rs keeps the original bytes and appends a rewritten IFD 0 and the store, while the engine inserts the entry in place (moving later data by 12 bytes) and appends the store. Both validate, but a store that c2pa-rs signed for a DNG cannot be reused in the engine's DNG: sign the store after binding it with the engine (the multiple-step workflow). Validated with c2patool 0.28.6 on engine-written JPEG, PNG and DNG files: the data hash matches and the claim signature validates, with only the untrusted test-certificate warning; changing one bit gives `assertion.dataHash.mismatch`.

### #607 DNG import, RAW measurements, what-if and development

- **Import (NoiseProfile and Exif).** `parseDngRawImage` and `importDngRawImage` read NoiseProfile (51041; two values or one pair per color plane) and the Exif IFD (34665; else IFD 0 or the raw IFD, as TIFF/EP files store them): ExposureTime, FNumber, FocalLength, PhotographicSensitivity, SensitivityType, StandardOutputSensitivity, RecommendedExposureIndex, ISOSpeed (the resolved `iso` prefers the REI, CIPA DC-004), CompositeImage, SourceImageNumberOfCompositeImage and SubjectArea; also AnalogBalance, CameraCalibration1/2 and their signatures, and AsShotWhiteXY. A malformed tag is named in `assumptions` and returned as `null`, never a failure. Tests on synthetic DNGs built in the repository (`test/helpers/dng-test-writer.ts` gains an Exif IFD and FLOAT/DOUBLE values) and on the engine's own DNGs.
- **RAW measurements.** `calculateDngRawClipping`: per color plane, sites at WhiteLevel (exact) and within a margin below it (default 1 %, a threshold choice), with `confidence` exact, processed (LinearRaw) or lossy. `estimateDngRawNoise`: the Poisson–Gaussian fit from one image (Foi et al. 2008; MAD of the diagonal Haar detail, Donoho & Johnstone 1994), σ at the median signal and at given levels, against the file's NoiseProfile. Measured on engine captures (ISO 100 and 3200, three planes): 0.90–1.005 of the true σ on charts, 1.09–1.38 on dead-leaves texture (documented: it reads high on fine texture). Refuses LinearRaw, lossy data and half-size previews.
- **RAW-to-RAW what-if.** `simulateDngRawWhatIf`: less light and/or a higher ISO, from the file's NoiseProfile, per site at use, seeded (per-site MurmurHash3 stream seeds, portable Box–Muller: the same codes on every engine). Higher ISO only within the photo's conversion-gain mode (owner decision): the caller states the camera's `highGainFromIso` (or `null`), and a request that crosses it is refused. A brighter exposure is returned as `developmentPushStops`, labeled "brightened in editing (same noise, not a longer exposure)". Refusal reasons: `not-a-mosaic`, `lossy-raw-data`, `no-noise-profile`, `half-size-preview`, `linearization-table`, `noise-profile-mismatch` (the green plane's measured σ below 0.85 of the profile's, owner decision; 32 engine RAWs of smooth and textured scenes at ISO 100–12800 measure 0.95 or more, none refused), `iso-unknown`, `iso-below-photo`, `gain-mode-unknown`, `crosses-gain-switch`. When the caller passes no `highGainFromIso`, the camera's entry in the new cited `DNG_GAIN_SWITCH_CATALOG` is used (`resolveDngGainSwitch`; result field `gainSwitch`); the list is empty in 2.24.0 because no reviewed source states a photo-mode switch point clearly (THIRD_PARTY.md, "Dual-gain switch points"; docs/IMPORT_AND_PNG.md says how to add one), so a higher-ISO what-if needs the caller's value; a darker exposure needs none. Validation (the research's statistic, engine captures at seven reflectances): two stops darker 25/28 variances inside the 95 % interval, ISO 100 → 400 26/28, ISO 800 → 6400 18/18; ratios 0.93–1.07; across the dual-gain switch (refused) up to 1.28.
- **Full color development.** The engine had no function that developed an imported DNG to sRGB (`developDngStageImage` stops at the linear stage image; the capture's development works on its own RAW record). `developDngImage` is the glue: stage image, demosaic (bilinear fast, AHD full quality: new registry entry `developDngImage/demosaic`), OpcodeList3, the DNG specification's camera → XYZ mapping (matrices interpolated in inverse CCT between CIE calibration illuminants, CameraCalibration, AnalogBalance, neutral ↔ white by iteration), ProfileGainTableMap, BaselineExposure, a labeled push, the engine's tone curves, RGBTables, gamut handling, sRGB 8/16-bit, default crop and Orientation. On the engine's own DNG it equals the engine's sRGB development away from a 2-pixel border; re-developing at 3200 K equals the file shot at 3200 K within one code.
- **Sizes** (rolldown 1.2.9, zlib level 9, measured November 11, 2026, on the 2.22.0-era tree; the release's worker sizes are in its record): no #607 module reaches the app's capture-worker shape. `parseDngRawImage` alone 13,402 → 14,650 B gzip (+1,248 B, the NoiseProfile and Exif reading); with `developDngStageImage` 16,003 → 17,249 B. The new functions with the import, as an application would load them on demand: 47,525 B gzip in all.
- **Speed:** 24 MP mosaic on an Apple M5 Pro (one run, Node): clipping 0.44 s, noise estimate 1.8 s, what-if 2.6 s (plus 1.8 s for its NoiseProfile check), development 2.8 s (bilinear) and 4.5 s (AHD). No fast method for the measurements or the what-if: full quality only (owner decision 2026-11-11; rationale in docs/API_STYLE.md, "Exact and fast modes").
- **Not built (research no-go items):** JPEG/HEIC noise numbers, motion-blur and missed-focus detection, depth-of-field from a depth map, sensor-swap pixels; a longer (cleaner) exposure.
- Tests: `test/dng-raw-analysis.test.ts` and `test/dng-gain-switch.test.ts` (new; the catalog lookup with a test-only entry); `test/root-export-input-errors.test.ts` classifies the new exports.

## 2.23.0 — published November 12, 2026

A minor release: neighbor highlight reconstruction on the WebGPU display view (#605), with the CPU region order and the full method's relaxation factor it needed, and the #604 research report. See the [2.23.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_23_0.md).

- **GPU:** `output.highlightMode: "reconstruct-neighbors"` (#602) runs in the WebGPU display view's Speed and Quality kernels, fast
  (ring average) and full (harmonic fill), instead of falling back to the CPU (#605). The host finds each clipped region's ratios with
  the reference's own code and uploads them in the band's flag buffer (no binding is added); the kernels rebuild each clipped
  channel inside the coupled chain in float32, within documented first-order bounds (docs/WEBGPU.md, "Neighbor highlight
  reconstruction (#605)"). Registered in the fast-methods registry (`output.highlightMode.reconstruct-neighbors/region-ratios`).
- **Display view (CPU):** a clipped region's members are taken in raster order, so its ratios no longer depend on which pixel
  reached the region first; a region render, the GPU host and the whole view agree bit for bit (#605). A region above the search
  cap (65,536 pixels fast, 262,144 full) is solved per tile of 256 × 256 or 512 × 512 pixels (2.22.0 took the part found from the
  first pixel that reached it, which depended on the render's order).
- **Full method's SOR (captures and the display view):** the relaxation factor is the optimal ω of each region's bounding
  rectangle (`neighborHighlightOmega`) instead of 1.8, at the same 10⁻⁹ tolerance: 3.2–4.9× faster on 68–132 px regions and
  35–76× closer to the converged fill (`test/neighbor-highlight-sor.test.ts`). Full-method results change below the old
  tolerance's error (at most 2 × 10⁻⁷ in a ratio on the measured regions).
- **Size measurement:** `test/capture-bundle.test.ts` bundles the shader literals minified, as the published package ships them
  (`npm run build` strips WGSL comments and indentation; owner decision 2026-11-11), for every row. On 2.22.0's tree that reads
  fast worker 333,241 B and on demand 43,456 B (the source text: 337,413 B and 46,977 B); with #605, 333,322 B (+81) and
  45,110 B (+1,654: the GPU coupled and neighbor chunk +1,288, the CPU Quality kit +314, the GPU Quality chunk +52). No limit changed.
- **Research (#604, not shipped):** [docs/research/ahd-bias-correction.md](https://github.com/Photivra/engine/blob/main/docs/research/ahd-bias-correction.md) measures per-site
  estimators of the display view's AHD low-signal bias, computed at use with no table keyed by channel signal levels. None
  is fast enough for the CPU view (10–20 ms per site); #604 is closed and 2.22.0's labeled approximation stays. The prototype is
  in `scripts/research/ahd-bias/`, outside the package.
- **Root exports:** none added or removed (1,981; runtime exports 672).
- **CI capacity (owner decision 2026-11-12):** the Node test legs run in three parts (two before) and coverage in ten shards
  (eight before) in `ci.yml` and `publish.yml`, and the SwiftShader WebGPU suite in three jobs (two before; the
  real-GPU Quality full case in four bands of the view); #605's emulation tests are split into ten files by case, the Quality cases and the banding
  check into bands of rows that check the same pixels, with a 900 s per-test deadline for the Quality bands. No test was removed and no job
  time limit was raised (docs/RELEASE_2_23_0.md, "Local gates").

## 2.22.0 — published November 12, 2026

A minor release: phone DNG import with JPEG XL and lossy JPEG raw data, the DNG stage image and opcodes (#598, #600) and the channel-response helper (#591); native-photosite sensor figures (#595), read noise per photosite on the tiers (#599), mixed lighting over an image-plane print (#597), sample counts that follow the light and the output (#590) and the catalogue's fast grid (#603); the display view's luminance tone curves, highlight reconstruction and desaturation on the CPU and GPU (#593, #601, #602); the removal of the display view's AHD low-signal correction; Content Credentials writers (#165, engine half); and the full-quality and opt-in code loaded on demand (#594). See the [2.22.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_22_0.md).

- **New:** `importDngRawImage`, `parseLossyJpeg`, `createJxlOxideDngDecoder`, `parseDngOpcodeList`, `applyDngOpcodes`, `developDngStageImage`, `parseDngProfileGainTableMap`, `parseDngRgbTables`, `applyDngProfileGainTableMap`, `applyDngRgbTables` (#598, #600); `calculateCameraChannelResponse` (#591); `result.sensor.native` (#595); `output.gamutHandling: "desaturate-to-luminance"` (#601) and `output.highlightMode: "reconstruct-neighbors"` (#602); the luminance tone curves and `highlightMode: "reconstruct"` in the display view (#593); `bindC2paManifestStore`, `calculateC2paDataHash`, `setC2paManifestStore`, `parseC2paManifestStore` (#165); `prepareQualityPaths()` (#594).
- **Changed (see "Default changes"):** the tiers' read noise is per photosite (#599); the default spectral step under a spiky light on exact requests (#590); the catalogue's fast grid (#603); mixed lighting over a print is rendered (#597); the display view's AHD has no low-signal correction; two `raw.expectedSignal` method names; the GPU Quality self-check runs at the first Quality render; the full-quality and opt-in code loads on demand (#594).
- **Root exports:** 50 new, 1,931 → 1,981 (runtime exports 654 → 672): 29 from #598 and #600 (11 runtime), 3 from #591 (1 runtime), 2 from #595 (types), 15 from #165 (6 runtime), 1 from #594 (runtime). Nothing is removed; the AHD correction-state API is deprecated (no-ops until 3.0.0).
- **Why minor:** new root exports and options; every default change below keeps the old behavior one option away or is a model correction or a removal the owner decided, with its deprecated API kept.

### Default changes (migration)

| What changed | Before (2.21.0) | Now (2.22.0) | Keep the old behavior |
| --- | --- | --- | --- |
| Generic tiers' (and caller presets') read noise above 6 µm, and `sensor.readNoise` on a tier (#599; owner decision 2026-11-11) | once per rendered site, whatever the pitch; `sensor.readNoise` was the site's value | the read noise of one physical photosite (as a datasheet gives it, as for a sensor profile, #554): a site that sums N = pitch²/36 µm² photosites takes it ×√N; `native.readNoiseElectrons` reports it as given; at 6 µm and below unchanged | set `sensor.readNoise` to the 2.21.0 site value divided by √N = pitch / 6 µm |
| Default spectral step under a spiky light (#590) | 20 nm | 5 nm on exact requests (DNG, JPEG, PNG, the ideal reference, `fast: false`) when R(20) = 20²·κ/24 > 0.01: the four #557 representative sources (fluorescent 0.84, LEDs 0.017–0.038); fast requests keep 20 nm with the assumption `sensor.spectralSpikiness` and `diagnostics.fast.applied` reporting it; Planck, CIE A and other smooth lights unchanged | `sensor.spectralStepNanometers: 20` |
| Catalogue field grid on fast requests (#603) | at least 10 cells per field interval | at least 4 (2.20.0's grid) on fast requests (on-screen sRGB captures), except the measured lenses of `CATALOGUE_FAST_GRID_FULL_ON_SCREEN` (the PV 15 2.8 Fisheye Pro), which keep 10; exact requests keep 10 | `fast: false` with `lens.catalogue: { kind, fast: true }` |
| Mixed lighting over an image-plane print (#597) | refused | rendered: every site integrates the lit radiance per node on the CPU; the GPU display view lights each lattice point in the print's Quality passes (Speed requests too) | — (a refusal lifted) |
| Display view with `output.demosaic: "ahd"` (owner decision 2026-11-11) | a low-signal correction from precomputed values on a grid of the three channel signal levels | no correction on any path; `view.demosaic` labels the remaining bias an approximation with measured numbers (largest: about 4 red codes at 1.4 µm, ISO 6400) | no option (the correction-state API is kept as checked no-ops until 3.0.0) |
| `raw.expectedSignal` method names (labels only) | `tabulated-expected-electrons`, `tabulated-expected-electrons-catalogue-psf-field-grid` | `per-site-integrated-electrons`, `per-site-integrated-electrons-catalogue-psf-field-grid` (what the paths have done since 2.21.0); samples and RAW codes unchanged | match the new names |
| GPU Quality self-check (#594; owner decision 2026-11-10) | before a view's first GPU render | before its first render that takes the Quality passes (a Speed-only view lists only the Speed case) | no option (diagnostics timing; results unchanged) |
| Full-quality and opt-in code (#594) | in a bundle's first load | loaded on demand, once, by the first request that uses it (a bundler that splits dynamic imports puts it in its own chunks); a request whose code cannot load fails with `ImageKernelExecutionError` reason `quality-code-unavailable` (the GPU falls back to the CPU) | `await prepareQualityPaths()` at start-up; results are unchanged either way |

### Integration (this release)

- **Parts:** six part branches merged `--no-ff` (docs/RELEASE_2_22_0.md, "Scope"); every part's behavior is kept. The AHD correction's removal and #593's coupled rendering met in the display view's CPU and GPU code: the coupled steps keep their constants after the aux table, and the pixel pass's bindings are the five without the correction's state table, bitmap and threshold.
- **Cross-part fixes (tests and inputs, no result change):** the DNG import helpers reject malformed input with domain errors (no raw `TypeError`); `import`, `apply` and `develop` are documented verb families (docs/API_STYLE.md); a bound DNG's import names the C2PA store tag as present and not applied, now checked; the GPU renderer's `supports()` keeps refusing unknown tone curves and accepts the two luminance curves; hash locks re-recorded only where two parts changed the same output, each checked against the part that changed its bytes. #597's image-plane light shader declared a local named `common`, a WGSL reserved word that Chrome 153 refuses on hardware adapters; renamed (results unchanged), and a test now rejects reserved words in shipped WGSL.
- **The GPU coupled steps on SwiftShader (#593, #601):** the Speed kernel and the Quality pixel pass with the coupled steps did not compile on SwiftShader (the GPU process ended after about 44 s; the same on the part alone). Bisected to the colour-matrix lookups (`m_of`, a `switch`) inside the luminance curve's nested loops; those loops now read the matrix rows from one local array (the same values), and the kernels compile in about 2 s. Every coupled case passes on SwiftShader, the hardware adapter and the float32 emulation.
- **CI capacity (owner decisions):** coverage runs as eight shards in `ci.yml` and `publish.yml` (six in 2.21.0; the coverage gate still merges every shard and enforces the thresholds on the whole suite), and the SwiftShader WebGPU suite as two parallel jobs, `webgpu conformance (SwiftShader, 1/2)` and `(2/2)` (`test/webgpu/display-view-quality.webgpu.ts`, split from `display-view.webgpu.ts`, runs in part 2). The slowest test files are split with the same tests: the Quality cases after the charts into `test/display-view-quality-gpu-cases.test.ts`, the coupled `reconstruct` case into `test/display-view-coupled-gpu-reconstruct.test.ts`, and the extra defocus cases into `test/display-view-defocus-gpu-extra.test.ts`. No job time limit was raised and no test was removed; `test/shard-weights.json` comes from this pull request's CI times.
- **#594 CPU split:** see "#594 On-demand Quality code" below.

### #598, #600, #591 Phone DNG import and the channel-response helper

- **Phone RAW files (#598).** `parseDngRawImage` reads 8-bit lossy JPEG raw data (Compression 34892) with the engine's own sequential-DCT decoder (`parseLossyJpeg`, ITU-T T.81), and the new `importDngRawImage` also reads JPEG XL raw data (52546) through a caller-supplied decoder: `createJxlOxideDngDecoder` adapts the prebuilt jxl-oxide WebAssembly package, whose 16-bit PNG output is read with the platform's `DecompressionStream`. Lossless 8–16-bit tiles round-trip bit-exactly (synthetic fixtures). Results carry `lossySource`, the opcode lists, ForwardMatrix1/2, BaselineExposure, the profile gain table map, RGBTables, decoded semantic masks and an `assumptions` list naming every rendering tag that is present and not applied; no phone tag fails an import. Row/ColumnInterleaveFactor are undone (order inferred from the DNG SDK, reported). New `maximumBytes` memory pre-check (default 1 GiB) and `size: "half"` LinearRaw preview; the 64 MP default stays. Schema 1.1.0. Verification against the owner's phone files is pending.
- **DNG stage image and opcodes (#598, #600).** `developDngStageImage` applies OpcodeList1, linearization, black and white levels and OpcodeList2/3 (LinearRaw); `parseDngOpcodeList` and `applyDngOpcodes` apply MapTable, MapPolynomial, GainMap, the per-row and per-column opcodes, FixVignetteRadial, WarpRectilinear (cubic convolution at full quality, bilinear with `fast`: new registry entry `dngImport.warpRectilinear`; fast by default, full quality when `format` is an export) and FixBadPixelsConstant/List; WarpFisheye, TrimBounds and WarpRectilinear2 are reported.
- **Profile gain table map and RGBTables (#598).** `applyDngProfileGainTableMap` and `applyDngRgbTables` apply ProfileGainTableMap(2) and masked RGBTables (weighted sum or sequential) at their places in a development.
- **Channel response helper (#591).** `calculateCameraChannelResponse({ sensorProfile?, peakQuantumEfficiency?, spectralStepNanometers?, illuminant? })` returns the capture's own channel response (electrons per joule at its spectral nodes) and, with an illuminant, the `channelDispersion` for `calculateLateralColorFringe`; full quality (5 nm) by default; agrees with a capture's reported dispersion to 1e-9. Not part of the capture worker.
- Dev dependency jxl-oxide-wasm 0.12.6 (MIT OR Apache-2.0; chosen licence Apache-2.0) for tests; the licence check accepts SPDX `OR` expressions with an allowed choice. THIRD_PARTY.md has a JPEG XL note.

### #595, #599, #597, #590, #603 Sensor figures, read noise, mixed light over prints, sample counts

- **#595 New: `result.sensor.native`**, the sensor figures of one native photosite (a tier's declared 6 µm reference, a sensor profile's own pitch) beside the as-rendered ones: full well, read noise, engineering dynamic range (and per ISO), `photositesPerSite`, the mid-gray figure on exact requests, the EMVA 1288 Release 4.0 dynamic range (§2.7, Eq. 26–28: μ_e.min = √(σ_d² + σ_q² + 1/4) + 1/2, in stops and dB, with the saturation capacity per µm²), and `normalized8Megapixel`, a convention (not EMVA): DR + ½·log₂(frame photosites / 8 000 000). New root types `SimulateCaptureNativeSensorReport` and `SimulateCaptureMidGreyFigure`. Model figures, exact arithmetic. Professional tier, ISO 100/800/6400: native 14.67/12.72/9.73 stops engineering, 14.36/12.09/9.10 EMVA, at every pitch.
- **#599 Changed:** the tiers' as-rendered read noise scales by √N above 6 µm ("Default changes"). Rendered dynamic range at 46.9 µm, ISO 100/800/6400: 15.70/15.69/15.18 → 15.66/15.20/12.69 stops (now the binned value N·S₀ / √(N·σ_read² + σ_q,N²)); 187.5 µm: 15.70 → 15.70/15.66/14.54. The mid-gray SNR changes only where read noise matters (46.9 µm, ISO 100: 688.6). Tests: `test/sensor-native-report.test.ts` (new; a dark-frame photon-transfer check at 60 µm).
- **#597 Mixed lighting over a print.** The 2.21.0 refusal is lifted. **CPU** (capture, display view, ideal reference, moving subject, exports): the print's reflectance spectrum at each point times the blended irradiance, per spectral node, integrated per site at use; no per-pixel signal is cached under a blend (owner rule), only the pixels' reflectance spectra (by row, the same values). Measured (320 × 240 photo on a 384 × 256 DNG, 2 × 2 box): one light 73 ms; a two-source gradient 760–780 ms, a point source 590–625 ms (about 1,240 and 1,070 ms without the spectra cache). **GPU** (owner decision): the print's Quality passes take a light table (the blend's geometry and stops, the regions, the point sources, and each light's spectrum at the nodes; no channel value) and pass 1 lights each lattice point: the blend in double-float32, weights rounded once, hard edges and region edges flagged, point sources' h/d³ as bounded values, flagged when the computed bound exceeds 39·E; the site-sum bound grows by 40·E. Speed requests take these passes too (a print under a blend has no per-pixel signals). Registered as `illumination/image-plane-gpu` (fast: `gpu: "auto"`, float32; exact: the CPU reference). The self-check adds a lit case. Emulation: every case inside its bounds, samples within one code, ΔE2000 ≤ 1.9e-5, no flags on the gradient, radial-with-hard-edge and regions-plus-point cases; a regions edge exactly on the lattice is flagged (40 points) or resolved on the host (140). Charts under a blend keep the CPU. Tests: `test/image-plane-mixed-lighting.test.ts` (new), `test/display-view-image-gpu.test.ts`, `test/fast-methods-registry.test.ts`. Not measured on a hardware adapter.
- **#603 Catalogue fast grid.** `CATALOGUE_FAST_GRID_SPEED_SUBDIVISIONS` (4) on fast requests, `CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS` (10) on exact ones, resolved from the request's `fast`; registered as `lens.catalogue/field-grid-cells`, reported as `minimumSubdivisions` in `fast.lens.catalogue`. Measurements (frame time, fallbacks and lateral color for both grids) in docs/LENS_CATALOGUE.md: lateral color 96–101 % of the model with either grid. Tests: `test/simulate-capture-lens-catalogue-fast.test.ts`.
- **#590 Sample counts follow the output.** New `src/color/spectral-spikiness.ts`: κ = Σ|Δ²S| / ΣS on a 1 nm grid and R(h) = h²·κ/24 (the composite midpoint rule's error term, DLMF §3.5(i), normalized; the 0.01 threshold is a design choice). Measured κ reproduces #590's table (fluorescent R(20) 0.835; LEDs 0.0384, 0.0306, 0.0167; CIE A, Planck 2700 and 6500 K ≤ 3.0e-4). The default step is resolved after the format and the request's `fast` (the parse order changed: `fast` is now resolved before the sensor options; the light is read early for the measure). Registered as `sensor.spectralStepNanometers`, which joins `SIMULATE_CAPTURE_FAST_OPTIONS` and `SIMULATE_CAPTURE_COST_OPTIONS` (owner decision 2026-11-11): under a spiky light with the default step `diagnostics.fast.applied` reports it (true on fast requests, with `assurance: "approximation-with-a-priori-bound"`; false on exact ones), so a DNG join refuses fast parts; otherwise no key is added. White under the fluorescent source, exact: 5 nm within 0.34 % of 1 nm per channel; 20 nm 70 % off in one. Cost of 5 nm against 20 nm on a 384 × 256 DNG (tabulated path): 44 against 40 ms. **Measured, not changed (owner: decide from the numbers):** `sensor.pixelAperture.samplesPerAxis` (default 4) against 16, noise-free expected values on 96 × 64 frames: RMS error 1.75e-2 / 4.1e-3 / 1.25e-2 of the peak (Siemens star / slanted edge / zone plate) at 4, 6.1e-3 / 1.1e-3 / 2.1e-3 at 8; cost on a 384 × 256 DNG 43 / 53 / 90 / 242 ms at 1 / 2 / 4 / 8. `sensor.temporalSampleCount` (default 8 when moving) against 64: RMS error 0.125 (subject, a long streak) and 0.18 (rotation) at 8, 0.074 and 0.096 at 16; a 384 × 256 DNG with a moving subject 6.8 / 13.2 / 25.9 / 51.3 s at 4 / 8 / 16 / 32. The error follows the streak length, so a fixed count cannot bound it; both defaults are left as they are and the choice is put to the owner. Diffraction radius and bokeh zones stay exact-only. Tests: `test/spectral-step-default.test.ts` (new).

### #593, #601, #602 Display view: luminance tone curves, highlight reconstruction, desaturation

- **New (#593):** `simulateDisplayView` and `prepareDisplayView` render the luminance tone curves (`extended-reinhard-luminance`, `naka-rushton-luminance` with `toneCurveParameters`) and `output.highlightMode: "reconstruct"`, which they refused through 2.21.0. Photivra's own looks for the app: Standard (Naka–Rushton n = 1.5, Lw = 8, σ = 0.5009) and Flat (n = 1, Lw = 32, σ = 0.8465), both keeping 18 % gray at 0.18; request parameters, not engine presets. A tone curve's moments come from conditioning each developed component on luminance; `reconstruct` (and #601's desaturation), where a pixel reaches it, from a 3-D Gauss–Hermite rule over the whole development chain (`src/facade/display-view-rendering.ts`; docs/DISPLAY_VIEW.md, "Coupled rendering"). Reported in the assumption `view.rendering`.
- **New (#601):** `output.gamutHandling: "desaturate-to-luminance"` (opt-in; default `"clip-components"`) and the same value of `SdrRenderingProfile.gamutHandling`: after the tone curve, a pixel whose largest component exceeds 1 moves toward the gray of its own luminance until that component is 1, keeping luminance and hue. sRGB rendering only; captures (CPU), the display view (CPU and GPU). The image-kernel accelerator's WebGPU SDR kernels refuse it (`unsupported-on-backend`; their fallback runs the CPU reference).
- **New (#602):** `output.highlightMode: "reconstruct-neighbors"` (opt-in, an estimate): clipped channels rebuilt from the color ratios of the unclipped pixels around each clipped region (widened by 2 pixels, whose demosaic reads clipped sites): the ring's mean ratios (fast) or their harmonic interpolation inward (full). Captures, the ideal reference and the CPU display view; not with `output.region`; not on the GPU in 2.22.0 (`unsupported-on-backend`). `RawHighlightDiagnostics.mode` gains the value; `SensorColorDevelopment` gains `developWhiteBalancedInto`.
- **GPU (#593, #601):** the Speed kernel and the Quality pixel pass run the luminance tone curves (every exponent), `reconstruct` and the desaturation, with the fast and the full rules, from one on-demand WGSL module (`src/gpu/wgsl-display-view-coupled.ts`) with first-order running bounds (docs/WEBGPU.md, "Coupled rendering steps"); undecided threshold decisions are recomputed on the host. Measured on the float32 emulation and on a hardware adapter (Apple, Metal 3): every component inside its bound, at most one code.
- **Speed versus accuracy:** registry entries `output.toneCurve/view-luminance-moments` (fast: 8-point Gauss–Hermite in luminance; full: composite 4 × 16-point Gauss–Legendre), `output.highlightMode.reconstruct/view-moments` (fast: 6 points per axis; full: 16), `prepareDisplayView.gpu/view-coupled-moments` (the GPU kernels with either rule) and `output.highlightMode.reconstruct-neighbors/region-ratios` (fast: ring mean; full: harmonic fill). Fast on screen, full for exports and `fast: false`. Measured fast-versus-full gaps: tone 6.7·10⁻⁶; chain 1.5·10⁻² linear at channel σ up to 0.076 (2.4·10⁻⁴ at σ ≤ 0.01).
- **On demand:** the coupled steps and the neighbor reconstruction load with the CPU Quality kit (#594), and the GPU coupled steps (`src/gpu/wgsl-display-view-coupled.ts`) on their own, only for requests that ask for them; the default path imports their types and a 0.9 KB WGSL stub only.
- **Unchanged:** requests without these options are byte-identical (the display-view hash locks pass unchanged).
- **Size (owner decision: no trimming; the code moves on demand with #594):** measured on the part alone, the display view's added entry size was 49,573 B minified (budget 46,500 B); after the #594 split it is 38,370 B (see "#594 On-demand Quality code").
- **Tests:** `test/display-view-coupled-rendering.test.ts`, `test/display-view-coupled-gpu.test.ts`, `test/neighbor-highlight-reconstruction.test.ts` (new); coupled cases in `test/display-view-speed-gpu.test.ts`, `test/webgpu/display-view.webgpu.ts` and `test/fast-methods-registry.test.ts`.

### The display view's AHD low-signal correction removed; per-site wording

The owner decided (2026-11-11) to drop the display view's AHD low-signal correction, which was kept as precomputed values on a grid of the three channel signal levels. Computing it per site at use instead was measured at about 240–1300× the view's time (one evaluation 18 ms with 2048 draws, 74 ms with 8192), so the correction is removed on every path rather than replaced. The view's signals stay integrated per site at use.

- **Changed (default change, display view with `output.demosaic: "ahd"`):** no low-signal correction on the CPU (fast and `fast: false`) or in the GPU Quality kernel. `view.demosaic` is now `{ capture: "ahd", view: "ahd-candidates-with-noise-free-choice", lowSignalNoiseChoice: "not-modelled", scientificStatus: "approximation", measuredBias8BitCodes }` (before: `ahd-candidates-with-low-signal-correction` with `correctedPixels`, `correctionDrawsPerState` and `correctionThresholdLinearStd`). Measured shift of the view against 2.21.0, mean over a centred 32 × 32 block at f/8: 1.4 µm at ISO 6400, red +3.8 to +4.6 codes (8-bit; at most 6.7 in a pixel); 6 µm at ISO 6400, within 0.3 code; the app's 6 µm ISO 400 Quality request, within 0.01 code. A view without AHD, or whose pixels' noise stayed under the old 0.01 threshold, is byte-identical.
- **Changed (fast methods):** the registry entry `output.demosaic.ahd/view-low-signal-correction` is removed; AHD has no fast method in the view either, so `diagnostics.fast.applied["output.demosaic.ahd"]` is false and an AHD view on its own reports `assurance: "engine-reference"` (the approximation is labelled in `view.demosaic`). `fast` and `fast: false` give the same AHD view.
- **Deprecated (kept until 3.0.0, documented in docs/DISPLAY_VIEW.md, "AHD at low signal"):** `serializeDisplayViewCorrectionStates()` returns `[]`; `bindDisplayViewCorrectionStates(entries)` checks its entries as before and returns 0; `prepared.correctionKey()` returns null; `prepared.collectCorrectionStates(view)` and `prepared.computeCorrectionStates(gridKeys)` check their arguments as before and return no keys or states; `diagnostics.ahdCorrectedPixelCount` is always 0. The types `DisplayViewCorrectionStateSet` and `DisplayViewCorrectionStateKeys` stay. No root export is removed.
- **Changed (label only):** the capture's per-site expected-signal path (#394) reports `raw.expectedSignal` `method: "per-site-integrated-electrons"` (before: `tabulated-expected-electrons`); its explanation says each site's electrons are integrated from its materials' spectra when the site is read, as since 2.21.0. RAW codes and samples are unchanged.
- **Tests:** the display view's uniform AHD hash lock (the one case where the correction applied) is re-recorded on x64 and arm64; the low-signal AHD comparison against the capture takes a 5-code limit for the 1.4 µm ISO 6400 case (4.25 measured); the state-exchange tests become one deprecation test; the GPU Quality tests drop the state-store test.

- **Changed (label only):** `lens.catalogue`'s fast method is described as what it has done since 2.21.0: each site's expected electrons are integrated from its taps' material spectra when the site is read. The `raw.expectedSignal` assumption's `method` of a capture that took this fast method is now `per-site-integrated-electrons-catalogue-psf-field-grid` (before: `tabulated-expected-electrons-catalogue-psf-field-grid`); its explanation and the fast-methods registry entry `lens.catalogue/field-grid` say the same. Samples, RAW codes and every other assumption field are unchanged. Code that matched the old `method` string must match the new one.

### #165 Content Credentials writers (engine half)

- **New (#165, engine half):** `bindC2paManifestStore`, `calculateC2paDataHash`, `setC2paManifestStore` and `parseC2paManifestStore` embed a caller-built C2PA Manifest Store in a JPEG (APP11 segments right after APP0, as the reference SDK writes them, C2PA 2.4 §A.3.1), PNG (a `caBX` chunk right after IHDR, §A.3.2) or DNG/TIFF (tag 52545 in the main IFD, store at the end of the file, §A.3.6); return the `c2pa.hash.data` exclusions (§18.5.3: every C2PA APP11 segment; §18.5.4: the whole caBX chunk; §18.5.5: the entry's count field and the store); compute the SHA-256 over the bound bytes; write the signed store in place at exactly the placeholder's length (§10.4), so no offset moves; and find an existing store and its binding without verifying signatures. `C2PA_ALGORITHMIC_MEDIA_SOURCE_TYPE` (owner decision: IPTC `algorithmicMedia`) and `C2PA_MANIFEST_STORE_MAXIMUM_BYTES` (32 MiB). No keys, signing, manifest building or network calls in the engine. See [Content Credentials](https://github.com/Photivra/engine/blob/main/docs/CONTENT_CREDENTIALS.md).
- **Root exports:** 15 new (6 runtime: 4 functions, 2 constants; 9 types). Nothing is removed and no existing output changes.
- **Sizes:** the app's capture-worker shape is unchanged by this part (the module is imported by nothing in the capture path; `test/capture-bundle.test.ts` asserts it stays out). An application importing the four functions adds 4,883 B gzip (11,978 B minified; rolldown 1.2.9).
- **Pending:** validation of signed files with the C2PA reference tooling (no validator offline, and the engine cannot sign).

### #594 On-demand Quality code

- **Changed (bundling, #594):** the display view's GPU Quality host and its WGSL (`display-view-quality-gpu.ts`,
  `wgsl-display-view-quality-kernel.ts`, `wgsl-exact-sum.ts`) load on demand, at the first GPU render that takes the Quality
  passes (diffraction, AHD, more query offsets than the Speed kernel holds, a defocused view, an image-plane print). The combined
  renderer moves to `src/gpu/display-view-gpu-renderer.ts`; the Speed path no longer imports the Quality host. Results are
  unchanged: GPU renders through `prepareDisplayView` on the float32 emulation (two Quality, two defocus and one Speed request)
  give the same sample and bound hashes before and after.
- **Changed (diagnostics timing, owner decision 2026-11-10):** the Quality kernels' two self-check cases run before a view's
  first Quality render instead of before its first GPU render. A Speed-only view's `conformance.cases` lists the two built-in
  cases and the Speed case; a view that takes the Quality passes appends the two Quality cases. A failure keeps that render and
  every later one on the CPU, labelled `conformance-failed`. Internal: the renderer contract gains `onDemandConformanceCases`.
- **New:** `prepareQualityPaths()` (root export; owner decision 2026-11-10) loads the on-demand full-quality code ahead of time,
  for example when the user opens Export. Optional, single flight, idempotent, no change to results; a failed load rejects with
  `ImageKernelExecutionError` reason `quality-code-unavailable` and is retried by the next call or request. It loads the GPU
  Quality chunk and the two CPU kits.
- **New fallback reason:** `quality-code-unavailable` (in `DisplayViewGpuFallbackReason` and `ImageKernelFailureReason`). If the
  Quality chunk does not load, that render runs the CPU reference (the same full-quality result, slower), labelled; with
  `gpu: "require"` it fails with that reason. Not sticky: the next render that needs the code loads it again. A failed
  self-check stays sticky.
- **Changed (bundling, CPU, #594):** the CPU full-quality code is one on-demand chunk, the Quality kit (`src/facade/quality-kit.ts`:
  diffraction, the capture's AHD demosaic, `lens.defocus` beyond the geometric disc (bokeh shapes, cat's eye, the large-disc
  lattice) and the image-space provider (lens projection, distortion, vignetting, rotation, a moving subject), the display view's
  coupled rendering steps and the neighbor highlight reconstruction), and the opt-in features another, the opt-in kit
  (`src/facade/opt-in-kit.ts`: `sensor.profile`, `illumination`, `motion.subject`). Each loads once where the request is parsed
  and is then called synchronously; every hash lock passes. The app's geometric-disc focus control stays on the fast path. Not
  moved: the native-photosite report (#595; every capture reports it), the exposure build-up hooks (255 B, in the RAW
  producers) and the display view's inline AHD candidates. `ImageKernelExecutionError` moves to `src/core/execution-error.ts`
  (re-exported unchanged) so the loader adds no GPU code to the first load.
- **Size (app capture-worker shape, rolldown 1.2.9, gzip 9):** after the GPU split, fast worker 363,695 → 344,287 B and GPU
  Quality chunk 20,026 B on demand (all chunks +618 B: two chunks compress separately; owner-accepted). With every part merged
  the fast worker measured 358,680 B; after the CPU split it is **337,413 B** and on demand **46,977 B** (GPU Quality 19,401 B,
  CPU Quality kit 18,249 B, GPU coupled steps 5,159 B, opt-in kit 4,168 B); all chunks 384,390 B. `test/capture-bundle.test.ts`
  checks the owner's two rows, each its measurement rounded up to the next 100 B (owner answer, 2026-11-10): fast worker
  ≤ 337,500 B, on demand ≤ 47,000 B, in place of 2.21.0's 363,700 B all-chunk limit. The bundler now gives the entry ten small
  chunks it shares with the kits, so the display view's added size is measured on the entry and those chunks: 38,370 B minified
  and 14,126 B gzip (budgets 46,500 B and 18,550 B, unchanged; 2.21.0: 46,270 B and 18,327 B). The app adopts the two rows
  at app round 16.
- **Root exports:** 1 new (runtime): `prepareQualityPaths`.

## 2.21.0 — published November 10, 2026

A minor release that combines the 2.21.0 and 2.22.0 parts (owner decision 2026-11-10): the chart-signal design choice on every render path, sensor profiles and phone lenses (#554), the image-plane scene (#581), catalogue-lens boundary ties (#588) and lateral color (#589), exposure build-up (#534) with subject motion (#551) and mixed lighting (#550), the lateral color fringe width (#580), Photivra's own light-source spectra (#557) and the print planner's contain fit (#365). See the [2.21.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_21_0.md).

- **New:** `sensor.profile` and the profile catalogue `SENSOR_PROFILES` / `resolveSensorProfile`, with three phone lenses (#554); the `image-plane` scene and `prepareImagePlaneScenes` (#581); `simulateExposureBuildUp` (#534); `motion.subject` (#551); `illumination` (#550); `calculateChannelEffectiveDispersion` (#589); `calculateLateralColorFringe` (#580, with an optional `channelDispersion`); the representative light sources and `createRepresentativeLightSourceIlluminant` (#557); `fit: { kind: "contain" }` in the print planner (#365).
- **Changed (shipped images and files; see "Default changes"):** chart signals are integrated from the material spectrum per site on every render path (a design choice; samples unchanged but for rounding, Quality paths slower); catalogue PSF kernels carry the PSF's own centroid (#589); catalogue-lens ties resolve as on the lattice (#588); `output.lensCorrections` and DNG lens-correction opcodes use the capture's own channel dispersion (#589); `PrintPlanInput.fit` is a union (#365).
- **Root exports:** 41 new, 1,890 → 1,931 (runtime exports 637 → 654): 6 from #554 (4 runtime), 3 from #581 (1 runtime), 6 from #534 (3 runtime), 1 from #551 (type), 5 from #550 (types), 3 from #589 (1 runtime), 4 from #580 (1 runtime), 11 from #557 (7 runtime), 2 from #365 (types). Nothing is removed.
- **Why minor:** new root exports and options; every default change below keeps the old behavior one option away or is a model correction. #365's union type needs a narrowing where code reads `fit.maximumRelativeAspectError`. Not in this release: #590 (sample counts by format, with the spiky-light 5 nm step) and #591 (the channel-response helper).

### Default changes (migration)

| What changed | Before (2.20.0) | Now (2.21.0) | Keep the old behavior |
| --- | --- | --- | --- |
| Chart signals on every render path (design choice, owner decision 2026-11-09) | per-material channel values (and a white-integral shortcut for neutral materials) looked up per site | each site's signal integrated from its materials' spectra when it is read, on the CPU and GPU, capture, display view and ideal reference | no option (same samples but for rounding: 1 sample in 442,368 by one code in the measured Quality view; Quality paths 1.5–14× slower, the owner accepted; GPU Speed emulation about +14 %) |
| Catalogue PSF kernels (#589) | the cells' quantized centroid | each node kernel's centroid moved onto the PSF's own first moment (coma's tilt plus lateral color): rendered lateral color 96–101 % of the lens model | no option (a model correction; off-axis catalogue captures and views change) |
| Catalogue fast grid (#589) | at least 4 cells per field interval | at least 10 (no run-time fallbacks; 768-wide fast frames 36–40 % slower) | no option |
| Catalogue-lens ties (#588) | each tap's own point on the exact method | each tap read at its lattice point; under rolling-shutter rotation (or a moving subject) the per-tap points are `lens.catalogue`'s fast method (fast on screen, full for DNG, JPEG and PNG) | `lens: { catalogue: { kind, fast: true } }` keeps per-tap points there |
| `output.lensCorrections` lateral color and DNG `lensCorrectionOpcodes` (#589, #587) | channel scales at single wavelengths 610, 540 and 465 nm | each channel's effective dispersion for the capture's own channels and light (reported as `channelDispersion` in both assumptions) | no option; `createGenericLensCorrectionProfile` without `channelDispersion` keeps the single wavelengths |
| `PrintPlanInput.fit` type (#365) | one record kind | the union `PrintFit` (`confirmed-native-aspect` or `contain`) | narrow on `fit.kind`; `confirmed-native-aspect` plans are byte-identical |
| Catalogue lenses with `sensor.profile` (#554) | (new option) | framed on the profile's real sensor (its centered region of the output's aspect) | without `sensor.profile` nothing changes |
| Auto ISO's whole-stop grid (#554) | counted from ISO 100 | counted from the body's lowest ISO | the tiers are unchanged (their lowest is ISO 100) |
| Image-plane print surround (#581) | (new) | its channel signals integrated from its spectrum like a pixel's | — |

### Integration (this release)

- **Merged** with `--no-ff` in this order: `release-2.20.0` (to join the squashed 2.20.0 history; tree unchanged), `e221-chart-signals`, `e221-588`, `e221-589`, `e221-554`, `e221-581`, `e222-534` (with #551 and #550 merged in), `e222-580`, `e222-557`, `e222-365`.
- **Speed versus accuracy (2.20.0's scheme):** #588's rolling-shutter choice resolves through `resolveFast(catalogueFast, fastTop)`, so `diagnostics.fast.requested` is the resolved top-level value with `defaultedFrom`, and PNG counts as an export; #565's and #588's lattice providers are one branch (the two never combine) with one assumption method name, `per-tap-source-points`; the registry gains `lens.catalogue/rolling-shutter-taps` (and #551's `motion.subject/temporal-midpoints`).
- **Design-around on the merged paths:** #581's GPU Speed adapter integrates the material's spectrum in the kernel (`material_signal`) instead of 581's per-material table; the image-plane print's surround is integrated from its spectrum instead of the white integral; #534's display-view lens signal integrates each material's spectrum at #551's times. Mixed light over an image-plane print is refused (its pixel signals are integrated under one illuminant).
- **#589 with #587:** the DNG opcodes take the same capture-channel dispersion as `output.lensCorrections`, so they still reproduce the developed correction exactly (as 2.20.0's test requires).
- **#580:** takes #589's dispersion (owner decision) and is re-measured against the RAW centroid measure.
- **#554 with #567:** the phone lenses' bokeh (the consumer construction; the 24 mm one has a cat's eye) is covered by the bokeh-value test.
- **CI capacity (owner-approved):** this release's suite is about 28 % longer (CI test legs 2,612 → 3,350 s), and three of 2.20.0's four coverage shards reached the 20-minute job limit. Coverage now runs as six time-balanced shards in `ci.yml` and `publish.yml` (the `coverage gate` job still merges them and enforces the thresholds on the whole suite), the five chart cases of `display-view-quality-gpu.test.ts` run from their own file, and `test/shard-weights.json` is re-estimated from this pull request's CI times. No test was removed and no job limit was raised.
- **Size:** one pass for savings, then the capture-worker limit raised by the remaining overage (owner rule for this release): 365,164 → 363,695 B after making #554's profile parser and #550's module static imports (as lazy chunks they split the core modules into shared chunks); limit 356,000 → 363,700 B. The display view's added size stays inside its unchanged budget (46,270 B minified, 18,327 B gzip). See the release record's "Sizes".

### Chart scenes: signals integrated from the material spectrum per site

- **Changed (design choice, owner decision 2026-11-09): every chart-scene render path integrates each site's signal from its material's spectrum when the site is read.** A chart material is kept as its spectral radiance at the spectral nodes (a neutral one: its reflectance times the white radiance), and a site's signal is formed from the spectra of the materials it reads against its own channel's response (and kernel). No per-material channel value, and no white-integral shortcut for neutral materials, remains:
  - **Capture** (the tabulated RAW path, #394, and #564's large-kernel tiles), **CPU display view** (direct and kernel paths, #563/#569 lens zones) and **ideal reference**: per-node kernels C_c(t, λ) = Σ_members w·A_c(λ)·K_λ(t), and per site the sums of C over the taps of each material it reads, then Σ_m Σ_λ L_m(λ)·P_m(λ) (`MaterialSums`, `src/facade/expected-signal.ts`). `neutralDirect`, `spectralDirect`, the per-material combined kernels and `uniformSite` are gone; a site that reads one material only takes the channel's kernel sums in the same order, so it is the same value.
  - **Catalogue fast method (#568):** grid kernels per spectral node (A_c(λ)·K_{g,λ}), no material class folded in; each tap integrates its material's spectrum against the blend. The blend is taken along y once per grid column and native row.
  - **Display view:** the per-material sample memo is removed (the per-real-pixel memo, within one render, stays).
  - **GPU Speed:** the host uploads the channel responses and the material spectra (rounded once); the kernel integrates Σ_λ A_c(λ)·L_m(λ) per site in blocks of 16 nodes, inside the unchanged 64E site budget (up to 256 nodes).
  - **GPU Quality:** the host uploads the per-node kernel values and the spectra; the site passes accumulate one partial per node and sum the partials and the dark electrons in integer arithmetic (`src/gpu/wgsl-exact-sum.ts`, rounded once), so the (T + 3)·E and blocked (cw + ch + G + 3)·E bounds are unchanged (at most 96 nodes; more fall back to the CPU). The factored neutral table and its material-row binding are gone; the uncertain-tap spread is bounded from the spectra's envelope.
  - **`evaluateChartRadiance`, spectral-integral mode:** the GPU returns each query's material and the host integrates its spectrum against the channel weights per query (the same float64 operations; values unchanged).
- **Results.** Output samples are unchanged in every measured request but one: in the Quality display view of a 384 × 384 region of the composite chart, 1 of 442,368 samples moves by one code (an expected value's last bits crossing a code boundary). Float64 internals move by rounding: 11 display-view hash locks re-recorded (x64 with x64 Node 24.1.0 under Rosetta 2, which reproduces every earlier x64 lock; arm64 natively), expected values within 1.9·10⁻¹⁴ relative, except the #444 AHD case, where 30 of 360 expected components at a patch edge move by at most 0.025 8-bit codes (AHD's choice is now taken where the two candidates' means were equal to the last bit). Every GPU case stays inside its bound (emulation).
- **Cost** (Node, one thread, measured before and after interleaved in one run; the app's request shape: 6000 × 4000, 6 µm, 2 × 2 box, f/8, Quality with diffraction, the four-spot filter and AHD; the app's composite chart, all neutral, and the spectral `color-patches` chart; 21 spectral nodes):
  - Capture 24 MP, Speed: 11.2 → 11.5 s (composite), 9.4 → 9.6 s (patches). Quality: 13.6 → 96.3 s, 10.9 → 15.9 s.
  - 48-pixel quick frame, Speed: 21 → 23 ms, 20 → 20 ms. Quality: 65 → 68 ms, 64 → 65 ms.
  - Display view, a 384 × 384 region of a 2028 × 1352 view, Speed: 1.06 → 1.06 s, 0.62 → 0.79 s. Quality: 2.7 → 33.9 s, 1.10 → 2.07 s.
  - Display view, a 48-pixel view of the 24 MP frame, Speed: 0.73 → 0.93 s, 0.43 → 0.54 s. Quality: 5.6 → 76.7 s, 2.4 → 6.4 s.
  - Ideal reference, 24 MP: 4.1 → 5.8 s, 2.9 → 3.1 s.
  - Catalogue fast method (#568), 768-pixel quick frame: 193 → 242 ms (Siemens star), 207 → 242 ms (patches).
  - GPU float32 emulation, a 384 × 384 Speed region: 0.93 → 1.07 s (checkerboard), 6.2 → 6.3 s (patches); Quality site pass of a 2028 × 32 band: 1.0 → 5.2 s (pixel pass unchanged, 14 s).
  - The Quality paths integrate N products per kernel tap (400 taps at f/8) instead of reading one value, as the owner accepted.
- **Size.** The app's capture-worker shape measures 351,992 B gzip (main: 351,775 B; limit 352,000 B, not raised).
- **Tests:** `test/exact-sum.test.ts` (new); hash locks in `test/display-view.test.ts`, `test/display-view-pixel-memo.test.ts`, `test/display-view-speed-material.test.ts`.

### #588 Catalogue lenses: read PSF quadrature taps at lattice points (chart-boundary ties)

- **Fixed:** `simulateCapture` with `lens.catalogue` (the exact method, the environment PSF quadrature) formed each tap's source point from its own site's arithmetic, so a tap exactly on a chart boundary (a Siemens star's diagonals through a symmetric frame's center, its vertical spokes through an odd frame's center column) could resolve to the other material than on the lattice that the fast method (#568), the display view (#569) and #548's image-space provider read. The quadrature's provider is now #548's image-space provider with a one-tap kernel (as #565 does for `lens.diffraction`), so each tap reads the scene at its lattice point; the fast method already read the lattice. A catalogue fisheye's lattice points beyond the horizon (outside the 180° image circle) read zero radiance, as the provider does (new internal `zeroBeyondHorizon` input of the image-space provider). With rotation under `motion.shutter: "rolling"` the reading follows `fast` (below).
- **Which results change:** exact-method catalogue captures, only at such ties. On a 20 × 14 Siemens star at 60 µm, *PV 24 1.8* wide open: 20 of 352 native sites (largest 15× the lattice value); 21 × 14: 8 sites (0.7 %); *PV 8 3.5 Fisheye Pro*: 18 and 8 sites. Elsewhere the expected electrons agree to 2.4e-15. No API, option or default change; `src/gpu` unchanged.
- **Rolling shutter with camera rotation (owner decision, 2.21.0):** the per-tap points are `lens.catalogue`'s fast choice and the lattice reading its full method, folded into the existing `fast` override (no new option name): the record's `fast`, else the top-level `fast`, else fast for `srgb-8`/`srgb-16` and full for `output.format` `"dng"`, `"jpeg"` or `"png"`. The field-grid method never runs with rotation, so there `diagnostics.fast.applied["lens.catalogue"]` is `true` exactly when the per-tap points ran (`assurance: "approximation-with-a-priori-bound"`, assumption `fast.lens.catalogue` with `method: "per-tap-source-points"`, as for `lens.diffraction`); `requested` follows 2.20.0's scheme (the resolved top-level value), so the on-screen default reports `requested: true, defaultedFrom: "format", applied: true`. The integration shares one lattice provider with #565's `lens.diffraction` branch. The lattice reading there costs 1.07–1.09× the per-tap time (docs/LENS_CATALOGUE.md). Which results change: on-screen captures keep 2.19.0's per-tap RAW; DNG, JPEG and PNG captures of this case now read the lattice (they differ only at ties). Joined parts match the whole frame only when every part reads the same way: set `fast` explicitly. Nothing else changes: rotation with a global shutter always reads the lattice, and the field-grid method's resolution is unchanged.
- **Cost:** in a CPU profile of a 96 × 64 exact capture (*PV 50 1.8*, f/8, 20 nm) the lattice reader takes about 2.5 % of the time; interleaved wall-clock runs (load average 6–78 from other work) did not separate it from noise (median ratios 0.95–1.03). The image-space provider now replaces an engine-built base result's radiance in place instead of copying the result per query (saves about 1 % there; also for `lens.defocus` in image space).
- **Bundle:** capture worker +150 B gzip on 2.19.0 (351,775 → 351,925 B; limit 352,000 B, not raised): the lattice branch +117 B and the rolling-shutter fast choice +118 B, less 38 B from sharing the image-space provider's lattice-point mapping and per-node sampling between its band and run-lattice paths and one error site (values bit-identical), and the catalogue's two fast-report updates sharing one function. The display view's added size: 18,153 → 18,154 B gzip (budget 18,550 B); the capture entry chunk 261,002 → 261,167 B.
- **Tests and docs:** `test/simulate-capture-lens-catalogue-ties.test.ts` (new; *PV 24 1.8* and *PV 8 3.5 Fisheye Pro*, 20 × 14 and 21 × 14 stars: the exact method's RAW equals the lattice reading's, the fast method's sum with exact kernels, and the per-tap points differ at ties; fails on 2.19.0; and, with rolling rotation, the default by format, every explicit override, the report, and equal RAW on dead leaves through both lenses). docs/LENS_CATALOGUE.md ("Ties on chart boundaries"), docs/DISPLAY_VIEW.md (the catalogue section's tie note), docs/API_STYLE.md ("Exact and fast modes"), API reference regenerated (`SimulateCaptureLensCatalogueRecord`).

### #589 Catalogue lenses: check rendered lateral color against the lens model on large-blur corners

- **Measured:** the blue-minus-red displacement in RAW, independent of blur and demosaicing: the per-CFA-channel centroid of an isolated lattice-point source in a 6 µm region's expected electrons (summed over the four points of a 2 × 2 cell, so each channel sees every kernel tap), fast and exact. Against the lens model at the channels' effective dispersion (below; 0.833 of the single-wavelength L·R·H·(D(465) − D(610)) for the default sensor), *PV 24 1.8* wide open rendered 101 % / 109 % (x / y) at the corner and 121 % / 83 % mid-field, *PV 24 1.4 Pro* 73 % / 38 % and 19 % / 12 %. The large-blur consumer corner was not short of lateral color; the site cells quantized a narrow PSF's centroid and the kernel window's truncation moved a wide one's.
- **Fixed (owner decision):** each catalogue PSF node kernel's centroid is moved (a linear-interpolation shift between neighboring taps) onto the PSF's own first moment, the pupil-mean wavefront tilt 2·N_w·⟨∇W⟩ (coma's W131·H) plus the lateral color L·R·H·D(λ) (Fourier moment theorem; Goodman, *Introduction to Fourier Optics*, ch. 4). Now 96–101 % of the model for both lenses, corner and mid-field. On-axis kernels are unchanged. A cost-free accuracy gain in time (the profile builds in the same time), so no `fast` choice; an approximation with a blur cost: a move of f sites adds f·(1 − f) sites² of variance, so the 6 µm corner edge rise went from 1.09 to 1.32 px (pro) and from 1.44 to 1.56 px (consumer); the center is unchanged.
- **Channel effective dispersion (owner decision):** new `calculateChannelEffectiveDispersion({ wavelengthsNm, channelResponse, illuminant })` (approximation, model `generic-lens-channel-effective-dispersion` 1.0.0) gives each channel's D̄_c = Σ response·illuminant·D(λ) / Σ response·illuminant. `createGenericLensCorrectionProfile` takes it as the optional `channelDispersion` (scales 1 + L·D̄_c; without it, D at 610, 540 and 465 nm as before). `output.lensCorrections` now uses the capture's own channels and illuminant and reports `channelDispersion` in its assumption: for the default sensor the red scale is 1 + 0.20·L instead of 1 − 0.11·L, the blue 1 + 1.04·L instead of 1 + 0.90·L. `GENERIC_LENS_CORRECTION_CHANNEL_WAVELENGTHS_NM` is unchanged and remains the profile's default. Root exports +3 (1,860 → 1,863): `calculateChannelEffectiveDispersion` (runtime), the types `CalculateChannelEffectiveDispersionInput` and `ChannelDispersion`.
- **Which results change:** every `lens.catalogue` capture and display view off the axis, and every capture with `output.lensCorrections.lateralColor` (its channel scales and fill). The chart measures (docs/LENS_CATALOGUE.md): corner rise above; coma 0.02 → 0.10 px (pro), 0.36 → 0.35 px (consumer); the developed corner edge's blue-minus-red 0.31 → 0.44 px (pro), 0.71 → 0.68 px (consumer). Hash lock `catalogue50` in `test/program-line-lens-range.test.ts`: samples and codes changed (off-axis kernels), exposure and assumptions unchanged.
- **Fast method (owner decision):** the field grid's minimum subdivisions go from 4 to 10 cells per interval (`CATALOGUE_FAST_GRID_MINIMUM_SUBDIVISIONS`, internal), so the run-time verification never falls back. Measured over 3,600 whole frames (every lens, widest and narrowest f-number, 14 charts, 192–6000 pixels wide): with 4 cells and aligned kernels 15 fell back to exact (0.42 %, all *PV 15 2.8 Fisheye Pro* at f/2.8 on 192 pixels), with 10 none (worst 8.0e-4 of the 5e-3 tolerance). Against the exact kernels: at most 2.0e-4 of the peak and 3.4e-3 of a site (the test's 1e-3 and 5e-3 bounds kept); 3.9 % of the codes differ at 375 µm (bound 2 % → 5 %). Cost: 768-wide fast captures 36–40 % slower (2.2–2.5× `lens.prime`, past #568's 2× target); 6000 × 4000 unchanged (25.2 s against 24.7 s). Fast results change accordingly; `fast.lens.catalogue` reports `minimumSubdivisions: 10`.
- **Why the developed edge differs from the model:** the channels' effective wavelengths, the color matrix that undoes their spectral overlap (it amplifies the blue image's offset from the green), the 50 % point being the line spread function's median under an asymmetric PSF, and the demosaic (docs/LENS_CATALOGUE.md, "Lateral color in RAW").
- **Bundle:** capture worker 351,775 → 351,997 B gzip (+222 B; limit 352,000 B, not raised). Added: the alignment, the channel dispersion and the two-step correction set-up. Saved, with bit-identical results: row FFTs in place, the phase-step scan in one loop, the window check without a running sum and mirroring folded into the crop (`src/optics/generic-lens-psf.ts`); one kernel centroid function shared by the PSF builder, the fast grid and the profile interpolation (`kernelCentroid`, now exported internally from `src/optics/lens-psf-profile.ts`); the lens corrections' corner vignetting read from the already resolved lens instead of resolving it again. Display view's added size unchanged.
- **Tests and docs:** `test/simulate-capture-lens-catalogue-lateral-color.test.ts` (new: the RAW measure for both lenses, corner and mid-field, fast and exact, which fails on 2.19.0; every node kernel's centroid on all 30 lenses at 1.5, 6 and 24 µm within 0.005 sites of the first moment; the helper's values and refusals, and the capture reporting the dispersion it corrects with); `test/simulate-capture-lens-catalogue.test.ts` measured values (its lateral check now pro < consumer on the developed edge); `test/simulate-capture-lens-corrections.test.ts` (the profile with the capture's reported dispersion equals its scales). docs/LENS_CATALOGUE.md ("Lateral color in RAW (#589)", "Channel effective dispersion", the measured and fast tables), docs/DIGITAL_OPTICS_FOUNDATION.md (the correction mapping), API reference regenerated.

### #554 Sensor profile catalogue

- **New (#554): `sensor.profile`** for `simulateCapture` and `simulateDisplayView`: a sensor profile record (`SensorProfile`, checked strictly: every field, no unknown field, ranges, ISO markings, the dual-gain fields). Eight representative, unnamed profiles (`SENSOR_PROFILES`, `SENSOR_PROFILE_IDS`, `resolveSensorProfile(id)`) come from manufacturer-published specifications and an open paper, every value labelled published, derived or design; their sources are owner-approved (2026-11-09) and linked in docs/SENSOR_PROFILES.md. The capture never imports the catalogue (owner, 2026-11-09): the caller passes the record, so a capture worker does not bundle it. A profile replaces the body's ISO range, readout regimes (full well, read noise of each conversion gain, dual-gain switch, high-gain charge storage, ADC bit depth and black level), readout time and fixed-pattern noise, and sets the default pitch and peak QE; the #555 characteristics override it one at a time. The record's parser and body builder are a lazy chunk. Recorded in the assumption `sensor.profile`.
- **New (#554): three phone lenses in the generic lens catalogue**, a third set `"phone"`: PV 13 2.2 Phone, PV 24 1.8 Phone and PV 77 2.8 Phone (`pv-13-2.2-phone`, `pv-24-1.8-phone`, `pv-77-2.8-phone`; the owner's 13, 24 and 77 mm equivalents at fixed f/2.2, f/1.8 and f/2.8), with a phone set baseline and adjustments that are design values. They render only with a profile whose `fixedLenses` is `"phone"`, and such a profile takes only them. A fixed-aperture lens now defaults `lens.fNumber` to its one f-number (before, f/8 and a refusal). The catalogue has 33 lenses (`GENERIC_LENS_CATALOGUE`).
- **New (#554): catalogue lenses on a profile's real sensor** (owner, 2026-11-09). With `sensor.profile`, `lens.catalogue` is resolved on the profile's whole sensor (real focal length and field of view) and the capture is its largest centred region of the output's aspect (pitch = min(W/w, H/h); the other axis cropped, never stretched), or the centred crop an explicit pitch gives (a frame beyond the sensor is refused). A site of N photosites sums their charge and their read noise in quadrature (×√N; also explicit `readNoise`); `sensor.fixedPatternNoise` needs the profile's own pitch. Reported in the assumption `sensor.profileView`; the exact and fast catalogue paths and the display view agree. Without a profile nothing changes.
- **Shared:** #555's range checker (`checkFieldRanges` in `src/sensor/sensor-characteristics.ts`) now also checks the profile record (a predicate and a required mode added); #555's messages are unchanged.
- **ISO rating (proposal, owner question):** each profile's base ISO is re-rated from its full well, QE and pixel area, S0 = 100·(η/0.5)·(A/36 µm²)·(60 000 e⁻/FW), rounded to a third-stop marking (`SENSOR_PROFILE_ISO_ANCHOR`): the RAW white at base ISO is the full well and the engine's ISO anchor holds on every profile (the rounding, at most 1/6 stop, is `sensitivityOffsetStops`). The high gain's charge storage is the white charge at the switch ISO. A profile whose range starts above ISO 100 defaults to its base ISO.
- **Changed:** Auto ISO's whole-stop grid counts from the body's lowest ISO (unchanged for the tiers, whose lowest is ISO 100). The tiers' body builder takes a profile's ISO settings and provenance (tier assets byte-identical).
- **Root exports:** 6 new (4 runtime: `SENSOR_PROFILES`, `SENSOR_PROFILE_IDS`, `SENSOR_PROFILE_ISO_ANCHOR`, `resolveSensorProfile`; 2 types: `SensorProfile`, `SensorProfileValueKind`); `GenericLensSet` gains `"phone"`. Requests without `sensor.profile` and without a phone lens are byte-identical.
- **Docs and tests:** new docs/SENSOR_PROFILES.md; THIRD_PARTY.md (source review signed off), docs/LENS_CATALOGUE.md ("Phone lenses"), docs/QUICK_START.md, docs/USAGE.md, docs/GENERIC_TIER_PRESETS.md, README.md; `test/sensor-profiles.test.ts` (per profile: pitch, saturation, read noise, readout, ADC, dynamic range = full well ÷ read noise ⊕ quantization at base and switch ISO; the ISO anchor across profiles; overrides; fixed pattern; display view; no maker names; strict record checks; a modified record; the phone lenses on the phone profile only), `test/generic-lens-catalogue.test.ts` (33 lenses, fixed apertures).
- **Bundle:** see the part report for the capture-worker delta over 2.20.0 part A (limit 352,000 B). The catalogue data are not in it.

### #581 Image-plane scene: a photo as a flat print in front of the camera

- **New: `prepareImagePlaneScenes()` and the `image-plane` scene.** Call `await prepareImagePlaneScenes()` once: it loads the scene's module and lattice data (a lazy chunk of 14,212 B gzip, and 7,857 B more for the GPU code; about +22.6 KB in all on the worker shape). A bundle that never imports it carries none of those bytes. Then the scene is (`{ kind: "image-plane", sceneId, image: { width, height, channels: 3 | 4, encoding: "srgb-8" | "srgb-16" | "linear-srgb", data }, paper?, interpolation?, maximumPixels? }`, types `ImagePlaneScene`, `ImagePlaneImage`). An sRGB (8- or 16-bit) or linear image prints as a flat matte Lambertian print on the scene plane, lit by the request's illuminant. It is taken by `simulateCapture`, `simulateIdealReference`, `simulateDisplayView` and `prepareDisplayView`, with exposure, noise, diffraction, defocus of the plane, distortion and vignetting acting on it. `createPlanarSceneRadianceProvider` refuses it. See docs/IMAGE_PLANE.md.
- **Method (owner decision 2026-11-09): the print reflectance lattice.**
  - **Lattice.** 5 × 5 × 5 nodes at the sRGB code values 0, ¼, ½, ¾ and 1. The nodes are flat on the neutral axis; the other 120 are Photivra's own fits of Burns' LHTSS method (arXiv:1710.05732 v5, pp. 24–26, implemented from the equations; the CC BY-SA code is not used). They are fitted against CIE D65 and the CIE 1931 2° observer at fit time only (`scripts/fit-image-plane-lattice.mjs`) and stored at 10 nm over 380–780 nm in 16 bits.
  - **Per pixel.** Each pixel is the trilinear interpolation of its cell's spectra in linear sRGB, then the paper: ρ = black + (white − black)·ρ. Defaults white 0.90 and black 0.01, labeled assumptions.
  - **Round trip under D65** (the fit's check over a 17³ grid of sRGB codes): ΔE00 at most 6.4·10⁻⁴. Every spectrum stays in [0, 1].
  - **Under other lights** the print is a metamer. The spread is measured on synthetic spectra and recorded in the docs, and the result is labeled an approximation (assumption `scene.imagePlane`).
  - **No `fast` option.** The lattice is piecewise linear in RGB, so the tabulated paths stay exact.
- **Input and placement.** Alpha is composited over the paper. Linear samples outside [0, 1] are clipped and counted (`scene.parameters.clippedSampleCount`, assumption `scene.image.clippedSamples`). The image is limited to 24 MP by default, raised with `maximumPixels`. Reconstruction is bilinear by default (the pixels' spectra, so bilinear in linear sRGB under D65), with `nearest` as the option. `chartSize` sets the print, its height defaulting to the image's aspect; without it the print is fitted inside the frame on the 18 % surround. The scene digest covers the image's SHA-256.
- **GPU (owner decision 2026-11-09: Speed and Quality).** `prepareDisplayView` renders photos on WebGPU in both display-view paths, so a photo falls back to the CPU only for the reasons a chart does.
  - **Speed.** A new image-plane module (`src/gpu/display-view-image-material-module.ts`). The Speed kernel's site lookup became `scene_value(p, c)`; material modules get a table adapter with the same value, so chart bytes are unchanged. The module's bound is ten extra roundings (γ_74 instead of γ_64 for that module).
  - **Banded pixel data (owner decision 2026-11-09).** A photo whose 12-byte-per-pixel signals exceed one storage binding uploads per band only the pixel rows the band reaches, and the renderer caps a band's rows so they fit. Bounds and self-check are unchanged; a 2400 × 1600 photo under a 16 MB limit renders byte-identical to the whole upload.
  - **Host memory (owner decision 2026-11-09).** The host builds the pixel signals 4 MiB of rows at a time, for the whole upload and per band, and keeps none: a 24 MP photo needs about 4 MiB for them instead of 288 MB per scene (576 MB with the two kept scenes). Every byte is unchanged (the same float64 operations, the lattice cell found once per pixel). A banded 24 MP render builds its rows each time.
  - **Signals are integrated from the reconstructed spectrum per site (design choice 2026-11-09).** Every path that forms a sensor signal from a photo (capture, ideal reference, display view on the CPU, GPU Speed and Quality) integrates the pixel's reconstructed spectrum (its cell's node spectra blended at each spectral node, then the paper, times the illuminant) against the reading site's channel response when it is read; no per-channel values of the lattice nodes are formed. `ResolvedImagePlaneScene.channelTables` is replaced by `pixelSignals` (internal). Output bytes of the measured requests are unchanged; bounds are unchanged and every GPU case stays inside them.
    - **Cost** (Node, one thread, 6000 × 4000 photo, 24 MP 6 µm frame, 20 spectral nodes): capture 24 MP 13.6 → 12.6 s, 48-pixel quick frame 0.08 s both; display view of a 384 × 384 region 0.95 → 0.92 s, a 48-pixel view of the 24 MP frame 1.16 → 1.39 s. GPU Speed's host side on the emulation: the whole upload's one-time build 0.75 → 1.8 s, a banded 24 MP render 2.0 → 2.8 s.
    - **Recovered host time (owner decision 2026-11-09).** Each pixel's three channel sums are formed in one pass over its spectrum (the same sums in the same order), and a band's rows shared with the previous band are copied on the device from that band's buffer, which is kept until the next band; only the other rows are built, so a banded render builds each photo row it reaches once (it built 1.6× before). The bytes are unchanged, the host still holds at most one 4 MiB chunk of signals, and the device holds at most two band buffers at once. Before this, the one-time build took 2.2 s and a banded 24 MP render 4.5 s.
  - **Quality.** Diffraction, `lens.defocus`, the anti-aliasing filter's spots and AHD, through the print's own passes 1 and 2 (`src/gpu/display-view-image-quality.ts`), behind a hook of `renderDisplayViewQualityOnGpu`.
    - Pass 1: the radiance per spectral node at each lattice point, from per-band pixel lattice records.
    - Pass 2: the blocked sum against the reference's per-node combined kernels, bounded at (32 + N + cw + ch + G + 4)·E relative.
    - Flagged lattice points are resolved on the host with the reference's radiance when there are site kernels; without kernels their sites' pixels are recomputed.
    - The pixel pass and finishing are unchanged.
  - **Self-check.** The module checks itself (Speed and Quality) on a device's first photo; the renderer's own cases are unchanged.
  - **Measured** against the CPU reference on the emulation and SwiftShader, in 11 Speed and Quality cases plus two print-edge cases: ΔE2000 at most 7.3·10⁻⁴ (Quality) and 4.2·10⁻⁵ (Speed), every component inside its bound, samples within one code. The SwiftShader display-view suite passes all 69 tests.
- **Size.** The app's capture-worker shape measures 351,950 B gzip (2.19.0: 351,775 B; limit 352,000 B, not raised).
  - The scene's module, its lattice data and its GPU code load only through `prepareImagePlaneScenes()`, which that shape does not import. An app that calls it adds about 22.6 KB.
  - The GPU display-view chunk is 54,591 B, 116 B below 2.19.0, because its photo routing and banding are paid for by sharing code: the self-checks' fixtures and verdict, the support checks, the display-pixel recomputation, the lattice formula and the materials' channel signals. The entry is +283 B (the facade's dispatch).
- **Root exports:** 3 new (`prepareImagePlaneScenes`, types `ImagePlaneScene`, `ImagePlaneImage`).
- **Tests:** `test/image-plane.test.ts`, `test/display-view-image-gpu.test.ts` (float32 emulation), image-plane cases in `test/webgpu/display-view.webgpu.ts` (SwiftShader).

### #534 Exposure build-up

- **New (#534): `simulateExposureBuildUp(options, { fractions })`** renders fractions of one exposure as one accumulating process, like a camera's live readout of a long exposure.
  - **Signal:** each fraction fⱼ < 1 is a capture of the request in manual mode at the whole exposure's resolved f-number and ISO and the shutter fⱼ·t. Its expected signal is integrated from the spectrum over [0, fⱼ·t] by the capture itself, so camera rotation, rolling shutter, `motion.subject` (#551) and mixed lighting (#550, which does not change over time) are supported (owner decision 2026-11-09). No per-channel signal is precomputed.
  - **Counts:** going down the fractions, each site's photo and dark counts are split as N(fⱼ) ~ Binomial(N(fⱼ₊₁), λ(fⱼ)/λ(fⱼ₊₁)), with λ that render's expected mean at the site. This is the conditional law of a Poisson process with any rate over time. Each fraction's counts are therefore Poisson with its own mean (a capture's mean and variance at fⱼ·t), never decrease, and covary as the increment model says. Where the temporal quadrature puts an earlier mean above a later one, the count is kept and counted (`nonMonotoneSites` in the assumption `exposure.buildUp`).
  - **Sensor:** fixed-pattern noise is the same in every fraction. Each fraction is clipped at the full well and read out once with its own read-noise stream, dual gain, pre-ADC/ADC saturation and ADC bits (#555; #554 profiles feed the same stage).
  - **Byte-identity:** the fraction at 1 is `simulateCapture(options)` byte for byte, including its plan and assumptions (owner decision 2026-11-06).
  - **Reports:** a fraction's `exposure` and `sensor` reports are the whole exposure's (owner decision 2026-11-09).
  - **Limits:** on screen only, `"srgb-8"` and `"srgb-16"`; other formats are refused (owner decision 2026-11-09).
  - **Fast:** the request's `fast` applies to every fraction. The build-up adds no fast method, so there is nothing to register.
- **Internal:** an exact seeded binomial sampler (`src/sensor/binomial-sample.ts`: inversion below a mean of 10, Hörmann's BTRS above; not a root export). The sensor stage takes an optional build-up stage (`src/capture/exposure-build-up-stage.ts`) in `calculateNativeRawSite`, the native RAW loop, the lean templates and the tabulated path. The stage is found by the native RAW input the facade builds (a callback of the internal `runCapture` sees it) and gets each site's expected means and ordinary draws. Without a stage, every path is unchanged.
- **Merge of #551 and #550 (here; owner decision 2026-11-09):** `motion.subject` works with `illumination`. #551's revealed 18 % background takes the plane's irradiance at each revealed point: the blend and #550's point sources, from the spectrum at use, in the capture and in the display view. The display view still refuses a rolling shutter and a subject rotation, as for any moving subject. Tests: `test/subject-motion-mixed-lighting.test.ts` (gradient blend and point source against a still 18 % scene under the same lighting, the display view, the build-up with both). +13 B gzip in the capture worker.
- **Capture-worker refactor (results bit-identical):** the lean sensor templates use the flat sensor stage (#449) instead of a second copy of the same stage (`leanSensorSite` removed), and one `reproducesSite` check serves both verifications.
- **Root exports:** 6 new (3 runtime): `simulateExposureBuildUp`, `EXPOSURE_BUILD_UP_MAXIMUM_FRACTIONS`, `EXPOSURE_BUILD_UP_STREAM_BASE` and the types `SimulateExposureBuildUpOptions`, `SimulateExposureBuildUpFrame`, `SimulateExposureBuildUpResult`.
- **Bundle:** #534 alone on 2.20.0 shrinks the capture-worker shape by 134 B gzip (355,994 → 355,860 B). This branch, with #551 and #550 (point sources included) merged, measures 359,781 B.
- **Docs and tests:** docs/QUICK_START.md ("Exposure build-up (#534)"), docs/USAGE.md, API reference; `test/exposure-build-up.test.ts`, `test/binomial-sample.test.ts`.

### #551 Subject motion

- **New:** `motion.subject` (type `SimulateCaptureSubjectMotion`): the whole scene, or one declared rectangle of it over a still background, moves on the scene plane during the exposure: `velocityMPerSec` `{ x?, y? }` in m/s (+x right, +y up) and an optional `angularVelocityRadPerSec` about the optical axis (counter-clockwise as seen from the camera; about the region's center for a region). Each scene query reads the subject at its own time, through the same temporal midpoints as camera rotation (`sensor.temporalSampleCount`, default 8 with a moving subject), so a rolling shutter skews a moving subject by its readout skew, and a camera yaw that follows the subject (panning) keeps it sharp and streaks the background. A region's rest rectangle shows a neutral 18 % background once the subject leaves it. It combines with `lens.diffraction`, `lens.defocus` (global shutter) and the lens options; `lens.pupilSampling` is refused. Off by default: requests without it are byte-identical.
- **Display view:** renders sideways motion (global shutter) through the lens signal's temporal midpoints; refuses `motion.subject.angularVelocityRadPerSec` and a rolling shutter with a reason (`simulateCapture` renders both).
- **Fast method** (registered, `motion.subject/temporal-midpoints`; `diagnostics.fast.applied["motion.subject"]`, assumption `fast.motion.subject`): with the default count and a still camera, fast takes one temporal midpoint per site of the subject's streak plus one when that is fewer than 8; exact keeps 8; an explicit `sensor.temporalSampleCount` always wins. `"motion.subject"` joins `SIMULATE_CAPTURE_FAST_OPTIONS` and `SIMULATE_CAPTURE_COST_OPTIONS`.
- **Root exports:** 1 new type (`SimulateCaptureSubjectMotion`).

### #550 Spatially varying illumination (mixed lighting)

- **New:** `simulateCapture` (and `simulateIdealReference`, `simulateDisplayView`, `prepareDisplayView`) option `illumination`: two to eight sources, each an illuminant at an illuminance, blended across the chart by a `linear-gradient`, a `radial` falloff or `regions` (docs/MIXED_ILLUMINATION.md). The irradiance at a point is Σ w_i·E_i(λ) with weights summing to 1 (exact for the declared blend; not a falloff model). It replaces `illuminant` and `illuminanceLux`. Root type exports: `MixedIllumination`, `MixedIlluminationBlend`, `MixedIlluminationPoint`, `MixedIlluminationPointSource`, `MixedIlluminationSource` (5 types, no runtime export).
- **Point sources (owner decision 2026-11-10, a step toward flash):** `illumination.points`, up to eight, each an illuminant, a position in metres in front of the plane and an intensity (`{ candela }` or `{ illuminanceLux, distanceM }`). Irradiance E = I·cos θ/d² (inverse square with Lambert's cosine law, from the CIE ILV definitions of luminous intensity and illuminance), added to the blend; exact for an ideal isotropic point, no occlusion. One source with points needs no blend; a point alone is allowed. Root type export `MixedIlluminationPointSource`.
- **Exposure and white balance:** scene-average metering reads the lit frame; the grey card sits at the frame center and reads the light there (`exposure.meteringCard`); `"scene-illuminant"` white balance uses the source strongest at the frame center (`output.whiteBalanceSource`); an explicit white balance wins. The assumption `scene.illumination` reports the blend.
- **Display view:** the CPU reference reads the radiance under the blend at every query point, as the capture does (no approximation, so no fast method). The GPU renderers refuse it with a reason (`unsupported-on-backend`, no device requested).
- **Capture:** a chart or material scene under a blend keeps the tabulated expected signal (#394), reading the radiance at each lattice point instead of per-material tables, verified per CFA phase against the chain (1e-9); caller reflectance functions take the chain.
- **Off by default:** requests without `illumination` keep their bytes. The module (`src/facade/mixed-illumination.ts`) was a lazy chunk on its branch; the integration made it a static import (size pass).
- **Size (rolldown 1.2.9, gzip level 9):** the app's capture-worker shape 355,994 → 358,671 B in total (+2,677 B: the lazily loaded `mixed-illumination` chunk 2,222 B with the point sources, the facade glue and the chunk split the rest), above its 356,000 B limit; per the owner, the integrator raises the limit by the exact remainder at integration. The capture-only entry chunk 263,817 → 264,706 B (+889 B); the display view's added entry size 18,187 → 16,197 B (the bundler moved shared modules between chunks).

### #580 Lateral color as a fringe width in pixels for a lens and sensor

- **New: `calculateLateralColorFringe({ lensId, activeImagingArea, pixelPitchMicrometers, fieldPosition? })`** (model `generic-lens-lateral-color-fringe` 1.0.0, for the app's Guide page on color fringing): a catalogue lens's blue-minus-red image displacement at a field position (`{ x, y }` in fractions of the half-width and half-height; default the top-right corner), radial and as x and y parts, in µm and in pixels, plus the fringe width |Δr| and the lens's F-to-C displacement. It reads the lens's own lateral-color model Δr(λ) = L·R·H·D(λ) at the lens corrections' channel wavelengths (610 and 465 nm), an approximation. Full frame, corner: PV 24 1.8 7.24 µm (1.21 px at 6 µm), PV 24 1.4 Pro 2.11 µm (0.35 px).
- **Tests** (`test/generic-lens-lateral-color.test.ts`): the formula written out from the Fraunhofer lines, linearity in the field height, direction in every quadrant, sensor scaling, every catalogue lens, refusals, and the chart measurements of the catalogue tests: at the corner region's centre it predicts 0.28 px (pro, measured 0.31 px) and 0.96 px (consumer, measured 0.71 px; the rendered edge also carries the consumer lens's larger blur, the demosaic and the color conversion).
- **Integration (2.21.0, owner decision):** an optional `channelDispersion` (#589's `calculateChannelEffectiveDispersion`) takes the camera's own channels; the result reports `channelDispersion` (and `channelWavelengthsNm: null` when it is given). Re-measured against #589's RAW measure at the corner region's centre (6 µm, default sensor and light): 0.232 px for *PV 24 1.4 Pro* (RAW 0.22 px) and 0.797 px for *PV 24 1.8* (RAW 0.80 px); the single-wavelength default gives 0.278 and 0.957 px.
- **Root exports:** 4 new (1 runtime): `calculateLateralColorFringe` and the types `CalculateLateralColorFringeInput`, `LateralColorFringe`, `LateralColorDisplacement`. A pure function in its own module (`src/optics/generic-lens-lateral-color.ts`); the capture worker does not import it.
- **Docs:** docs/LENS_CATALOGUE.md ("Lateral color as a fringe width"), docs/USAGE.md, API reference regenerated.

### #557 Representative light-source spectra designed by Photivra

- **New:** four representative light sources designed by Photivra (owner decision 2026-11-06: Photivra's own parametric spectra, no CIE data, no named products), each labeled "representative, not a named product": `tri-phosphor-fluorescent-4000k`, `white-led-low-rendering-4000k`, `white-led-high-rendering-4000k` and `warm-white-led-2700k`. Each is S(λ) = b + Σ aₖ·exp(−½((λ − μₖ)/σₖ)²) on 360–830 nm; formulas and design reasons in docs/LIGHT_SOURCES.md. `createRepresentativeLightSourceIlluminant({ sourceId })` returns `{ kind: "spectrum", spectrum, label }` for any `illuminant` option; `createRepresentativeLightSourceSpectrum({ sourceId })` the spectrum alone; `getRepresentativeLightSourceSet()` the frozen set.
- **Checked:** each spectrum's CCT with the engine's own locus search is within 1 K of its stated CCT (4000.8, 3999.6, 4000.0, 2699.9 K) with |Duv| ≤ 0.0001, and McCamy within 10 K. The same-CCT pair (low vs high color rendering, 4000 K) differs by ΔE00 5.05 on PV-S1, 4.67 on PV-P2 and 5.86 on PV-G1 (mean 3.68 over the 24 colored patches); against a Planckian reference at the same CCT the mean patch ΔE00 is 2.87, 4.00, 0.67 and 1.18. This is Photivra's own figure from its own patches, not CIE Ra or TM-30 (their data is not bundled).
- **Unchanged:** `illuminants.ts`, `scene-radiance.ts` and `simulateCapture` are untouched; the existing illuminants resolve byte-identically (hash locks of CIE A and Planckian 2700/6500 K, portable path). Use `sensor.spectralStepNanometers: 5` with these sources: at the default 20 nm the fluorescent's narrow bands leave a strong cast (documented and measured).
- **Root exports:** 11 new (7 runtime): `REPRESENTATIVE_LIGHT_SOURCE_SET_ID`, `REPRESENTATIVE_LIGHT_SOURCE_SET_VERSION`, `REPRESENTATIVE_LIGHT_SOURCE_IDS`, `REPRESENTATIVE_LIGHT_SOURCE_WAVELENGTH_RANGE_NANOMETERS`, `getRepresentativeLightSourceSet`, `createRepresentativeLightSourceSpectrum`, `createRepresentativeLightSourceIlluminant` and the types `RepresentativeLightSource`, `RepresentativeLightSourceBand`, `RepresentativeLightSourceId`, `RepresentativeLightSourceSet`.
- **Bundle:** the capture-worker shape is unchanged at 351,770 B gzip (limit 352,000 B); the sources reach only bundles that import them (+1,553 B gzip).
- **Docs and tests:** docs/LIGHT_SOURCES.md (new), docs/USAGE.md, docs/AGENT_GUIDE.md, llms.txt, THIRD_PARTY.md, API reference; `test/representative-light-sources.test.ts`.

### #365 Print planner: fit an image inside paper of another aspect ratio (contain), with the borders reported

- **New: `fit: { kind: "contain", paperOrientation: "as-given" | "match-image" }`** for `calculatePrintPlan` and `calculatePrintSizeLimit`: `printedImage` is then the paper; the image keeps the native aspect ratio, is scaled to the largest size inside the paper (scale `min(P_w/W, P_h/H)`, the "contain" sizing of CSS Images Level 3 §5.5) and centered, and is planned exactly as a `confirmed-native-aspect` plan of that size. `match-image` turns the paper a quarter turn to the image's orientation. The plan adds `contain: { paperMm, paperRotated, bordersMm: { left, right, top, bottom } }` (null without a native raster) and the size limit adds `maximumPaperMm`. Exact geometry (binary64 rounding reported in `relativeAspectError`); layout only, no crop or resampling. 6000 × 4000 on 8 × 10 in gives a 10 × 6.667 in image with 0.667 in borders on the long edges; 3:2 paper gives zero borders.
- **Unchanged:** `confirmed-native-aspect` plans and size limits are byte-identical to 2.19.0 (no new keys; checked over 720 inputs across every sampling kind, provider constraint, unit, orientation and unavailable source).
- **Type change:** `PrintPlanInput.fit` is now the union `PrintFit`; code that reads `fit.maximumRelativeAspectError` must first narrow on `fit.kind === "confirmed-native-aspect"`.
- **Root exports:** 2 new types, `PrintFit` and `PrintContainLayout`. Pure module (`src/output/print-plan.ts`); not in the capture worker.
- **Docs and tests:** docs/PRINT_PLANNING.md ("Contain fit"), docs/USAGE.md, API reference regenerated; `test/print-plan-contain.test.ts` (the issue's 8 × 10 in and 3:2 cases, as-given paper, portrait and square images, equality with the direct plan, size limit, unknown raster, input errors).

## 2.20.0 — published November 10, 2026

A minor release of ten issues and one speed-versus-accuracy scheme: adjustable sensor characteristics and the mid-gray noise figure (#555, #535), the aperture diameter (#577), the crop that matches a longer lens (#579), which limits detail, the lens or the sensor (#575), the print size limit with blur and noise (#574), the lens profile's vignetting area factor (#584), lens corrections as optional DNG opcodes (#587), each catalogue lens's own bokeh (#567), chart-boundary ties in the diffraction PSF quadrature (#565) and the CI Node drift check (#231). See the [2.20.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_20_0.md).

- **New:** `calculateApertureDiameter` (#577), `calculateCropToMatchFocalLength` (#579), `calculateDetailLimit` (#575), `calculatePrintSizeLimitWithBlurAndNoise` (#574, with a `capture-noise-figure` input for #535's figure), the `sensor` characteristics and `result.sensor` (#555, #535), `output.dng.lensCorrectionOpcodes` (#587), `diagnostics.fast.defaultedFrom`, `SimulateCaptureDngPart.fast`.
- **Changed (shipped images and files; see "Default changes"):** `fast` follows the output format; `prepareDisplayView`'s `gpu` follows `fast`; JPEG is saved at quantization step 1; catalogue lenses with `lens.defocus` render their own bokeh (#567); `createGenericLensCorrectionProfile` profiles are version 1.1.0 (#584); in-focus diffraction quadrature ties resolve as on the lattice (#565).
- **Root exports:** 30 new, 1,860 → 1,890 (runtime exports 631 → 637): 3 from #577 (1 runtime), 3 from #579 (1 runtime), 12 from #575 (2 runtime), 7 from #574 (1 runtime), 3 from #555/#535 (types), and the scheme's registry `SIMULATE_CAPTURE_FAST_METHODS` with its type `SimulateCaptureFastMethod`.
- **Why minor:** new root exports and options. Several defaults change (below); each old behavior stays one option away. Nothing is removed. Part F's `lens.catalogue.catsEye` and part G's `lens.diffraction.rollingShutterLatticeTaps` were never released; the integration folded them into the `fast` scheme.

### Default changes (migration)

| What changed | Before (2.19.0) | Now (2.20.0) | Keep the old behavior |
| --- | --- | --- | --- |
| `fast` when omitted | exact (`false`) for every request | resolved by format: fast for `output.format` "srgb-8" and "srgb-16" and for the display view; exact for "dng", "jpeg", "png" and `simulateIdealReference` (`diagnostics.fast.defaultedFrom: "format"`). An sRGB capture with `lens.catalogue` now uses #568's fast method | `fast: false` |
| `prepareDisplayView` `gpu` when omitted | `"off"` | `"auto"` when the request resolves to fast (the view's default), `"off"` with `fast: false`; an explicit value wins | `gpu: "off"` (or `fast: false`) |
| `output.jpegQuantizationStep` | 2 | 1 (100 % quality; detailed scenes about 25–35 % larger files, flat ones about 2.4×) | `jpegQuantizationStep: 2` |
| Catalogue lens with `lens.defocus` | the plain disc | the lens's own bokeh: blades and its spherical aberration always; its cat's eye (fast wides and normals) on exact requests, so on DNG, JPEG and PNG by default (#567; the owner approved the sample images and blade values) | no option (a corrected model); `fast: true` leaves the cat's eye out |
| The cat's eye on exports | n/a (new) | on for "dng", "jpeg" and "png" (PNG counts as an export) | `fast: true` |
| Rolling-shutter rotation with in-focus `lens.diffraction` | each PSF tap at its own point | lattice points on exact requests (DNG, JPEG, PNG by default), each tap's own point on fast ones (#565) | `lens.diffraction: { kind: "circular-aperture", fast: true }` |
| `createGenericLensCorrectionProfile` | profile 1.0.0, gain without the distortion's area factor | profile and vignetting component 1.1.0 with `distortionAreaFactor` (#584) | build the component without `distortionAreaFactor` |
| `result.sensor.midGrey` | n/a (new) | computed only when the request resolves to exact | `fast: false` |
| Display view AHD correction, uniform-pixel sampling, catalogue PSF zones | engine-reference label | unchanged values, now labeled as the view's fast methods: `diagnostics.fast.applied` names them and `diagnostics.fast.assurance` is `"approximation-with-a-priori-bound"` by default for AHD and catalogue-lens views (owner accepted, 2026-11-09); `fast: false` selects their exact methods (8192 draws at the same 0.01 threshold; full sampling; one PSF zone per site), which are slower | `fast: false` for the exact methods and the `"engine-reference"` label |

### Integration (this release)

- **One speed-versus-accuracy scheme** (owner decisions 2026-11-09): every speed-versus-accuracy choice resolves through `resolveFast` and `fastFormatDefault` (`src/facade/fast-resolution.ts`): an option record's `fast`, else the top-level `fast`, else the format default. `src/facade/fast-methods.ts` registers every choice (`SIMULATE_CAPTURE_FAST_METHODS`) and `test/fast-methods-registry.test.ts` fails when a record accepts `fast` without an entry, an entry lacks its resolver or report, or a format default leaves the rule (docs/API_STYLE.md, "Exact and fast modes"). `diagnostics.fast.requested` is the resolved value, with the new `defaultedFrom`. The display view gains three fast methods with exact alternatives: its catalogue PSF zones (`lens.catalogue`), its AHD low-signal correction (`output.demosaic.ahd`: 8192 instead of 2048 draws per state) and its quarter sampling of uniform pixels (top-level `fast`). `SimulateCaptureDngPart` takes an optional `fast` (whether a fast method rendered the part); `serializeSimulatedCaptureDngFromParts` and `simulateCaptureFromParts` refuse a fast part unless their own request resolves to fast. The app's calculator passes `fast: false`.
- **#535 in #574:** `calculatePrintSizeLimitWithBlurAndNoise` takes `noise: { kind: "capture-noise-figure", midGrey }`, a capture's own figure, through the same `resolvePixelSnr` (a clipped figure is refused).
- **Shared helpers (capture-worker size, results bit-identical, every hash lock passes):** one `approximatelyEqual` (core/shared-helpers.ts) replaces six private copies; `validateActiveCaptureRect` and `validateShutterMechanism` of `exposure-window.ts` replace `readout-timing.ts`'s identical copies; the photo-signal flag lists (`PHOTO_SIGNAL_TRUE_FIELDS`, `PHOTO_SIGNAL_DOWNSTREAM_FALSE_FIELDS`), the scene-to-sensor bridge scope (`SCENE_TO_SENSOR_BRIDGE_SCOPE`) and the stabilization scope flags (`STABILIZATION_UNMODELED_SCOPE`) are one module constant each, spread at the same position so every record keeps its key order. 415 B saved in all (none is a root export).
- **Docs:** the catalogue's optical vignetting fades over four stops of stopping down (log2(N/N0) = 2; the comment and docs said two; no image change). US spelling in #575's prose; #577's uncited "also see" reference removed.
- **CI (#231, owner decisions):** the primary leg (the coverage shards and the required `verify (lts/*)` check, whose name is kept) is pinned to Node 24, the tooling major; Node 26 is tested by the `node` leg; a `test` leg that resolves to the primary leg's release (`lts/-1` today) skips its test work while its required check still runs. The drift check accepts the pin and requires the skip.
- **Licences (#544):** the owner signed off all five pending reviews on 2026-11-09 (`THIRD_PARTY.md`).
- **Bundle:** the app's capture-worker shape is 355,994 B gzip (2.19.0: 351,775 B): the eight parts merged measured 355,892 B (#555/#535 +2,157 B, #587 +1,197 B, #567 +595 B, #565 +197 B), the scheme +517 B, the shared helpers above −415 B. **`test/capture-bundle.test.ts`'s limit is raised from 352,000 to 356,000 B** (the measured total rounded up to the next 100 B; owner-approved 2026-11-09 for 2.20.0 only, for the 2.20.0 features, after one refactor pass for savings; docs/RELEASE_2_20_0.md, "Sizes"). The display view adds 46,008 B minified and 18,118 B gzip (budgets 46,500 B and 18,550 B).

### #231 CI Node matrix drift test and runner-minute baseline

- **CI only; no package, API or bundle change.** `.github/node-ci-roles.mjs` derives the CI Node roles (exact `engines.node` minimum, maintained LTS majors, Current major, primary `lts/*` leg, tooling major) from `.github/node-lts-policy.mjs` (new export `lifecycleAt`) and checks `ci.yml`, `publish.yml`, `NODE_SUPPORT.md` and `package.json` against them. It runs in the existing `change scope` job (under a second; no new job, no install). Drift fails; owner-decision findings print as notices.
- **Tests:** `.github/test-node-ci-roles.mjs` (alias resolution before and after Node 26 entered LTS and at Node 22's end of life, deduplication findings, and nine kinds of drift).
- **Runner-minute baseline:** recorded per leg in docs/DEVELOPERS.md from 25 pull-request runs (2026-10-31 to 2026-11-09): median 90.1 Linux job-minutes per run (101 billed), 121.2 over the last three.
- **Docs:** NODE_SUPPORT.md describes the check.

### #577 Aperture (entrance pupil) diameter in mm

- **New: `calculateApertureDiameter({ focalLengthMm, fNumber })`** (model `aperture-diameter` 1.0.0, for the app's Guide page "F-stops explained" and its aperture animation): the entrance-pupil diameter `D = f/N` in millimetres, returned as `entrancePupilDiameterMm` with the inputs. 50 mm at f/2 gives 25 mm. Exact by the definition of the f-number for an object at infinity (Greivenkamp, OPTI-502 course notes, sec. 12, free). Stated, not modelled: the close-focus working f-number `N·(1 + m/P)` with pupil magnification `P`, and focal-length changes while focusing. `D` is the entrance pupil, not the diaphragm's physical opening. `calculateSensorEquivalence` already reported the same number as `entrancePupilDiameterMm` (tested equal).
- **Root exports:** 3 new (1 runtime): `calculateApertureDiameter` and the types `CalculateApertureDiameterInput`, `ApertureDiameter` (new module `src/optics/aperture-diameter.ts`). Pure function; no capture, RAW or bundle change (the app's capture-worker shape measures 351,775 B gzip, unchanged; the display view's added size is unchanged).
- **Docs and tests:** docs/PHYSICS_FOUNDATION.md ("Aperture (entrance-pupil) diameter"), docs/USAGE.md (a new last section with a runnable example, so no fragment index shifts), docs/AGENT_GUIDE.md, llms.txt, API reference task index; `test/aperture-diameter-and-crop-to-match.test.ts`; strict-input list in `test/root-export-input-errors.test.ts`.

### #579 Crop to match a longer focal length: factor and remaining pixels

- **New: `calculateCropToMatchFocalLength({ focalLengthMm, targetFocalLengthMm, pixelWidth, pixelHeight })`** (model `crop-to-match-focal-length` 1.0.0, for the app's Guide page "Cropping vs a longer focal length"): the linear crop factor `targetFocalLengthMm / focalLengthMm` and the centred crop it leaves (`pixelWidth`, `pixelHeight`, `megapixels`, `sourceMegapixels`, `retainedAreaFraction`), the crop being `calculateCenteredCrop`'s (aspect ratio kept to whole pixels). 24 MP (6000 × 4000) at 50 mm matched to 100 mm: factor 2, 3000 × 2000, 6 MP. Exact for ideal rectilinear lenses focused at infinity, from the same camera position (image height `f·tan θ`, Greivenkamp sec. 12). Stated, not applied: at close focus the thin-lens matching factor is `F·(d − f)/(f·(d − F))` at object distance `d` (2.11 instead of 2 for 50 → 100 mm at 1 m); distortion and focus breathing. A target shorter than the focal length is refused. A new function rather than a change to `calculateCenteredCrop`, whose contract stays as it is.
- **Root exports:** 3 new (1 runtime): `calculateCropToMatchFocalLength` and the types `CalculateCropToMatchFocalLengthInput`, `CropToMatchFocalLength` (new module `src/output/crop-to-match-focal-length.ts`). Pure function; no capture, RAW or bundle change (capture-worker shape unchanged at 351,775 B gzip).
- **Docs and tests:** docs/PHYSICS_FOUNDATION.md ("Crop to match a longer focal length"), docs/USAGE.md, docs/AGENT_GUIDE.md, llms.txt, the API reference task index row for crops; `test/aperture-diameter-and-crop-to-match.test.ts`.

### #575 Which limits detail: the lens or the sensor

- **New: `calculateDetailLimit({ sensor, lens, fNumber, focus?, fieldPosition?, wavelengthNm? })`** (model `detail-limit` 1.0.0, for the app's Learn section): says whether the lens (diffraction at this f-number, aberrations, defocus) or the sensor's pixel pitch limits detail. `lens` is `{ kind: "ideal", focalLengthMm }` or `{ kind: "catalogue", lensId }` (the generic catalogue's Seidel aberrations at `fieldPosition`, 0 center to 1 corner); `sensor` is `{ widthMm, heightMm, pixelWidth, colorFilterArray? }` (`"bayer"` by default, or `"none"`). Returns `limitedBy` (`"lens"` | `"sensor"`), `limitingFactor` (`"diffraction"` | `"aberrations"` | `"defocus"` | `"pixel-pitch"`), `opticsToNyquistRatio`, the optics (working f-number, cut-off 1/(λN_w), MTF50 tangential and sagittal, the diffraction-only MTF50, MTF at Nyquist, RMS wavefront error of the aberrations and of the defocus, the defocus blur circle), the sampling (pitch, Nyquist 1/(2p), the Bayer red and blue sites' 1/(4p), pixel aperture MTF), the system (optics × pixel aperture MTF50, also in line pairs per picture height) and `diffractionLimitedFNumber` (≈ f/8.8 on 6 µm pixels at 550 nm).
  - **Model:** the optics MTF is the exact scalar incoherent OTF (pupil autocorrelation, MIT OCW 2.71 lectures 21–22; Goodman §7.3–7.4) of the stated wavefront at one wavelength, by Gauss–Legendre quadrature (doubling the nodes changes it by under 1e-9; an independent brute-force grid agrees within its 3e-3 edge error). Defocus W020 = dz/(8N_w²) (Wyant & Creath 1992 eq. 18). **Approximations:** the decision rule (the sensor limits when the optics MTF50 reaches the Nyquist frequency; the lens through diffraction when its RMS wavefront error, piston and tilt removed, is within λ/14, the Maréchal criterion, else aberrations or defocus, whichever is larger), the catalogue lenses' wavefronts, the ideal square pixel aperture (fill factor 1). Monochromatic (550 nm by default); demosaicing, the optical low-pass filter, lateral color, noise and motion are excluded. Wavefronts above 64 waves are refused (a geometric blur; `calculateDefocusCircle`), `DETAIL_LIMIT_LIMITS`.
  - Examples: an ideal 50 mm at f/22 on 36 × 24 mm, 6000 pixels wide: `"diffraction"` (MTF50 ≈ 33.4 cycles/mm, Nyquist ≈ 83.3); *PV 600 6.3* wide open at the corner on 9504 pixels: `"aberrations"`; *PV 50 1.2 Pro* at f/5.6 on 3000 pixels: `"pixel-pitch"`; a subject at 2.5 m with focus at 3 m, 50 mm f/2: `"defocus"`.
- **Root exports:** 12 new (2 runtime), 1,860 → 1,872 (runtime 631 → 633): `calculateDetailLimit`, `DETAIL_LIMIT_LIMITS` and the types `CalculateDetailLimitInput`, `DetailLimit`, `DetailLimitBasis`, `DetailLimitCatalogueLens`, `DetailLimitIdealLens`, `DetailLimitOptics`, `DetailLimitSampling`, `DetailLimitSystem`, `DetailLimitedBy`, `DetailLimitingFactor`. New module `src/optics/detail-limit.ts`, a pure function; no capture, RAW, schema or `src/gpu` change. The export block sits at the end of `src/index.ts` so the bundler's module order, and so the app's capture-worker shape, is unchanged: 0 B gzip (the display view's budget too).
- **Docs and tests:** docs/PHYSICS_FOUNDATION.md ("Which limits detail: the lens or the sensor"), docs/USAGE.md (a runnable example, appended at the end so no fragment index shifts), docs/AGENT_GUIDE.md, llms.txt, API reference task index; `test/detail-limit.test.ts` (the three cases of the issue, defocus, the switch at the diffraction-limited f-number, quadrature convergence and a brute-force check, aberrations never above the diffraction limit, refusals).

### #574 Print size limit that counts blur and noise, not just pixels

- **New: `calculatePrintSizeLimitWithBlurAndNoise({ raster, pixelPitchMm, viewingDistance, criterion, blur, noise })`** (model `print-size-limit-blur-noise` 1.0.0, an approximation; for the app's Learn question "Can I print this, and how big?"): the largest print, at a fixed viewing distance and the raster's aspect ratio, at which the capture still looks sharp and clean, the limiting factor (`pixels`, `blur` or `noise`) and each factor's own limit. With s = 2·d·tan(θ/2) the criterion angle on the print: pixels W ≤ N_w·s; blur W ≤ N_w·s/b (b the blur diameter in pixels; parts in root-sum-square, exact for Gaussian spots); noise W ≤ N_w·s·SNR_px/SNR_min (the eye averages the pixels inside s; none when SNR_px ≥ SNR_min). Noise comes from the engine's noise model (`calculateSignalToNoise`, shot plus read noise) or a caller's per-pixel SNR. The criterion (default-free: one arcminute is normal acuity, EyeWiki; the SNR threshold is the caller's) and its sources are in docs/PRINT_PLANNING.md. 6000 × 4000 pixels of 4 µm at 500 mm and 1 arcmin: 872.7 mm wide pixel-limited, 268.5 mm with 13 µm of blur, 427.9 mm at a pixel SNR of 9.8 (100 e⁻, 2 e⁻ read noise) against 20.
- **Root exports:** 7 new (1 runtime): `calculatePrintSizeLimitWithBlurAndNoise` and the types `PrintBlurInput`, `PrintNoiseInput`, `PrintSharpCleanCriterion`, `PrintSizeLimitWithBlurAndNoiseInput`, `PrintImageMm`, `PrintSizeLimitWithBlurAndNoise`. Pure function in its own module (`src/output/print-size-blur-noise.ts`); no capture, RAW or bundle change.
- **Docs and tests:** docs/PRINT_PLANNING.md ("Print size limit with blur and noise", with a runnable example), docs/USAGE.md, docs/AGENT_GUIDE.md, llms.txt, API reference regenerated; `test/print-size-blur-noise.test.ts` (pixel-, blur- and noise-limited captures, agreement with `calculatePrintSizeLimit`, the shot-noise square-root scaling, distance scaling, zero signal and input errors).

### #584 Lens correction profile: include the distortion's area factor in the vignetting correction

- **Changed (versioned): `createGenericLensCorrectionProfile` profiles are version 1.1.0** and their `vignetting` component is version 1.1.0 with the new optional field `distortionAreaFactor` (the lens's own radial distortion profile). A capture through a distorting lens also scales irradiance by its area factor 1/det J (the environment's `inverse-distortion-jacobian`); the component now corrects T = E(ρ_s)/det J(ρ_i), so the profile flattens a flat-field catalogue capture. Without it the sensor corner's gain was off by exactly 1/det J: 23.8 % too bright on PV 16 2.8 (barrel), 6.6 % too dark on PV 300 5.6 (pincushion).
- **New field: `IlluminationLensCorrection.distortionAreaFactor?: RadialDistortionProfile`**, parsed strictly by `parseGenericLensCorrectionProfile` (geometry and lateral-colour components refuse it). With it, `calculatePeripheralIlluminationCorrection` reads `imagePointMm` as the capture's sensor point and `calculateLensCorrectedCapture` evaluates the gain at each output pixel's source point (per channel), where the capture applied it. Components without the field (every caller-built or 1.0.0 profile) give exactly the previous gain at the previous point.
- **Decision recorded:** `output.lensCorrections` keeps its own inlined kernel (`src/output/developed-lens-corrections.ts`, about five times faster than a call per sample); a test pins its gain to the profile's to 1e-9.
- **Tests:** `test/lens-correction-area-factor.test.ts`: flat-field captures through PV 16 2.8 and PV 300 5.6 corrected through the profile APIs come out flat within 0.06 % and 0.16 % (corners against the centre; without the area factor off by several per cent), with and without the geometric corrections; the closed-form 1/det J at the corner; strict parsing; equality with the #570 kernel. `test/generic-lens-catalogue.test.ts` updated for the new corner gain (2^stops · det J).
- **Docs:** docs/DIGITAL_OPTICS_FOUNDATION.md, "Generic camera correction profiles"; API reference regenerated. No root export added; no bundle change (the profile modules are not in the capture worker).

### #587 DNG: embed the lens corrections as DNG opcodes (non-destructive), each switchable

- **New option: `output.dng.lensCorrectionOpcodes: { distortion?, lateralColor?, vignetting? }`** (with `lens.catalogue`, format "dng", whole frame): the catalogue lens's corrections written into the DNG's OpcodeList3 (tag 51022) as optional DNG 1.3 opcodes (flag bit 0 set): FixVignetteRadial (gain fitted to the #584 profile gain det J/E; near-minimax, at most 0.062 % over the whole catalogue; a fit worse than 0.1 % is refused), then WarpRectilinear (one plane, or red, green, blue for lateral colour; exactly `output.lensCorrections`' mapping with the zoom-to-fill folded into kr0). Each switches separately; all off or omitted writes byte-identical DNGs; the RAW codes are never changed. The assumption `output.dng.lensCorrectionOpcodes` records the opcodes, coefficients, magnification and fit error. `serializeSimulatedCaptureDngFromParts` writes the same bytes from parts.
- **New input: `serializeNativeRawDng({ ..., opcodeList3? })`**: caller OpcodeList3 bytes, framing checked; without it the bytes are unchanged.
- **Limits (documented):** some editors apply DNG opcodes automatically with no control; the guaranteed switch is leaving a correction out in Photivra. Spec: Adobe DNG Specification, "Opcode List Processing" (opcode lists from 1.3.0.0).
- **Tests:** `test/dng-lens-correction-opcodes.test.ts` (independent opcode-list parser and the spec's equations: mapping to 1e-9 px and gain within 0.1 % on PV 16 2.8 and PV 300 5.6; byte identity with none; RAW codes and every parsed tag unchanged; all catalogue lenses fit; parts; refusals).
- **Bundle:** capture-worker shape 352,972 B gzip (+1,197 B: entry +412 B, the lazily loaded catalogue chunk +785 B), over the 352,000 B limit, which is not raised; for the integrator and the owner. Display view delta 45,821 B minified / 18,158 B gzip (budgets 46,500 / 18,550).

### #565 Capture: in-focus diffraction PSF quadrature resolves chart-boundary ties differently from the lattice path

- **Fixed:** `simulateCapture` with `lens.diffraction` in focus and `lens.vignetting`, `lens.distortion`, `lens.projection` or camera rotation (the environment PSF quadrature) formed each tap's source point from its own site, while the request without those options (the object-space convolution), the display view and the out-of-focus capture read the scene on the site lattice. A source point exactly on a chart boundary could therefore resolve to the other material: on a 20 × 14 Siemens star at f/11, an identity vignetting profile (every coefficient 0) changed the site next to the centre from 3,560 to 12,663 e⁻. The quadrature now reads each tap's source at its lattice point's own plane point (#548's lattice formula: the image-space provider with a one-tap kernel), so a tie resolves the same way on every path; the identity profile now gives the same expected electrons (within 1e-9 relative, measured ≤ 1e-15) and the same RAW codes as the request without it. With camera rotation under `motion.shutter: "rolling"` (every row has its own instants, so the lattice is read once per instant) it takes the new flag below; the catalogue lens PSF quadrature is unchanged (#588).
- **Which results change:** in-focus `lens.diffraction` captures with one of those lens options, only where a tap's source point lies exactly on a scene boundary (symmetric charts in symmetric frames; for example a Siemens star with radial distortion, vignetting and the four-spot filter changes RAW codes along its diagonals). Elsewhere a value changes by at most rounding (≤ 1e-15 relative; one multiplication and division by the field factor). Site inputs (`request.siteInput`), `request.diffraction.execution` (`"environment-psf-quadrature"`) and the provider evaluation count are unchanged; the `lens.diffraction` assumption adds that each tap reads the scene at its lattice point. No hash lock or golden image changed.
- **Rolling-shutter rotation: lens.diffraction's fast method** (owner decision 2026-11-09, "build both, default to the faster"; the part's `rollingShutterLatticeTaps` flag was folded into the `fast` scheme at integration): with camera rotation under `motion.shutter: "rolling"`, the exact method reads each tap at its lattice point as above, and the fast method keeps each tap's own point. The format default decides (fast for sRGB samples; exact for DNG, JPEG and PNG); `lens.diffraction: { kind, fast }` or the top-level `fast` set it. The fast method reports `diagnostics.fast.applied["lens.diffraction"]: true` and the assumption `fast.lens.diffraction`. No effect without rolling-shutter rotation and in-focus diffraction. Cost about 1.2× (dead leaves 48 × 32 at f/8: 4.0–4.1 s → 4.8–5.0 s; Siemens star 32 × 24 at f/16: 6.8 s → 8.1–8.2 s; interleaved twice). The two readings differ only at boundary ties; with the default the RAW depends on `output.format`, so region renders joined into one frame should set the flag explicitly (docs/QUICK_START.md, "Optics"). No root export added (a new optional field of `SimulateCaptureLensDiffraction`).
- **Cost:** no slowdown measured (scratch benchmark, main against this change interleaved twice, load average 14–25): dead leaves 40 × 28 with vignetting 2.7–4.2 s → 2.6–2.9 s; a 24 × 16 star with distortion, vignetting and four-spot 17–24 s → 16–19 s; rotation 2.2–2.5 s → 2.1–2.5 s.
- **Bundle:** capture worker +197 B gzip in all (351,775 → 351,972 B; limit 352,000 B, not raised): +113 B for the lattice reading, +84 B for the flag after reusing the existing `queryOffsetsSites` in the object-space provider branches (the same values; it saved about 50 B). Display view's addition +4 B gzip (18,153 → 18,157 B).
- **Tests and docs:** `test/simulate-capture-boundary-ties.test.ts` (new; a 20 × 14 star and an odd-width 21 × 14 star: same RAW and expected electrons with and without the identity profile, fails on 2.19.0; the flag's defaults, a DNG, a JPEG and explicit values on a pitch-rotated odd-width star, whose centre column lies on the vertical spokes, and dead leaves unchanged by the flag); docs/DISPLAY_VIEW.md ("Ties on chart boundaries"), docs/QUICK_START.md ("Optics", the `lens.diffraction` row) and the #563 test comment (the generated API reference does not change).

### #567 Lens catalogue: feed each lens's spherical aberration and character into bokeh

- **Changed (shipped images):** `simulateCapture` (and the display view, which reads the same PSF) with `lens.catalogue` and `lens.defocus` out of focus now convolves the lens's own bokeh kernel into its PSF instead of the plain disc of 2.17.0–2.19.0: #553's shaped kernel (`createDefocusBokehSiteKernel`) with the lens's blades, its own resolved W040 as `sphericalAberration`, and, for the fast (f/2 or faster) rectilinear wides and normals (at most 50 mm equivalent), a cat's eye. The defocus is referred to the lens's balanced focus (W020 = −W040), so the kernel is #553's for the signed blur σc − b (b = 8·N·W040/pitch). With a cat's eye each of the PSF's 5 × 5 field nodes gets its own field point's kernel (rectilinear chief-ray tangent, distortion neglected). Kernel rows are flipped to the profile's +Y-up convention. A geometric approximation, labeled as such. Requests without `lens.catalogue` + `lens.defocus`, and catalogue captures in focus or without `lens.defocus`, are byte-identical.
- **New (public field, no new root export):** `resolveGenericLens(...).character.bokeh` (`GenericLensCharacter.bokeh`, a `DefocusBokehOptions`): blades (professional 9 at curvature 0.7, consumer 7 at 0.3, circular at the widest aperture), `sphericalAberration` (the resolved W040 in µm at this f-number) and `catsEye` (one clipping circle of the widest pupil's radius, shifted so that wide open the open pupil at the frame corner is 2^−s_o, s_o the lens's optical vignetting in stops).
- **The cat's eye follows lens.catalogue's `fast` (owner speed rule; the part's `catsEye` flag was folded into the `fast` scheme at integration).** The cat's eye makes the PSF vary over the field, so the fast catalogue method would need a much finer field grid: measured 2.2–3.4× slower on the fast path (for example a whole 750 × 500 frame with *PV 35 1.8* at f/1.8: 0.69 s → 2.33 s), no measurable cost on the exact path. The exact method has it; the fast one leaves it out (assumption `fast.lens.catalogue.catsEye`). The format default decides: on for DNG, JPEG and PNG, off for sRGB samples and the display view. Blades and spherical aberration cost nothing measurable and always apply (fast path 0.31–0.42 s against 2.19.0's 0.35–0.39 s on the same regions).
- **Both catalogue methods:** the bokeh is in the PSF profile both read. The exact method interpolates it per site; the fast method resolves it on its field grid (refined automatically where the cat's eye moves the kernels' centroids) with its usual run-time check against the exact chain. Measured: fast and exact agree within 2 % of the peak on the cat's-eye point.
- **Kept:** `lens.defocus.blades`, `sphericalAberration` and `catsEye` stay refused with `lens.catalogue` (the lens sets all three; the message now says so). The combined 16-site limit is unchanged; #564's run path is not used with a catalogue lens.
- **Assumptions:** `lens.defocus` (catalogue) reports `bokeh: { catsEye, method, sphericalAberrationSites, axisOpenAreaRatio }` and its actual kernel radius; `lens.catalogue.character` reports `bokeh` (no longer under `notRendered`); the catalogue PSF profile's `responseIncludes.pupilClippingShape` is true with a cat's eye. Every catalogue capture's assumptions therefore change (its image, RAW and exposure do not without `lens.defocus`): `test/program-line-lens-range.test.ts` re-pins `catalogue50`'s assumptions hash.
- **Tests:** `test/simulate-capture-lens-catalogue-bokeh.test.ts` (values and cat's-eye rule for all 30 lenses; the flag's defaults and its refusal of a non-boolean; exact against fast; on the point grid the *PV 50 1.8* f/4 heptagon's seven-fold outline in the kernel's orientation, its f/1.8 cat's eye's centroid shift and tilt at the top-left point against #553's kernel, and the *PV 200 5.6* soft-edged behind / bright-rimmed in front). Each check fails for the 2.19.0 disc.
- **Docs:** docs/LENS_CATALOGUE.md ("Bokeh (#567)", with each value's reason), docs/QUICK_START.md, docs/USAGE.md, docs/DISPLAY_VIEW.md; API reference regenerated.
- **Bundle:** the capture-worker shape +595 B gzip (351,775 → 352,370 B; entry chunk +97 B, catalogue chunk +500 B), over the 352,000 B limit by 370 B on this branch alone; the limit is not raised (`test/capture-bundle.test.ts` fails on this branch until the integrator settles the total). The capture-only entry +95 B; the display view's added size +10 B (18,163 B, budget 18,550 B).

### #555 Adjustable sensor characteristics and #535 noise figure

- **New (#555): sensor characteristics under `simulateCapture({ sensor })`**, each off by default (`SimulateCaptureSensorCharacteristics`): `peakQuantumEfficiency` (green EQE at 555 nm, 0.05–0.9; every channel's curve scaled, shape kept), `fullWell` (`{ electrons, link?: "pixel-area" | "none", referencePixelPitchMicrometers? }`; linked to pixel area by default), `readNoise` (`{ lowGainElectrons?, highGainElectrons?, highGainFromIso? }`, the dual-gain switch ISO), `readoutSeconds` (the rolling-shutter skew), `adcBitDepth` (12, 14 or 16; 16-bit RAW and DNG are new) and `fixedPatternNoise` (the body's synthetic pattern; refused by `simulateDisplayView`). Every value set is listed in the new assumption `sensor.characteristics`, with `chargeScale` and `sensitivityOffsetStops` (how far the output per unit exposure moves from the body's ISO rating) and a note when the full well is unusual for the pitch. A request that sets none is byte-identical to 2.19.0.
- **New (#555, #535): `result.sensor`** (`SimulateCaptureSensorReport`, also on `DisplayViewResult`): the characteristics used, the engineering dynamic range log₂(S_sat / √(σ_read² + σ_q²)) at the capture's ISO and per ISO setting (EMVA 1288 Release 4.0 temporal dark noise, limited by the charge capacity and the ADC range), and (on exact requests, `fast: false`, the exports' default; integration decision) `midGrey`, the expected SNR of an 18 % Lambertian gray patch on the green channel at the capture's exposure, split into photon shot, read, dark-current, quantization and (opt-in) fixed-pattern noise, in electrons, as a ratio and in dB. Model figures, not measurements.
- **Root exports:** 3 new types (`SimulateCaptureSensorCharacteristics`, `SimulateCaptureSensorReport`, `SimulateCaptureNoiseComponents`); no runtime export. The result gains the `sensor` field (additive).
- **Docs and tests:** docs/QUICK_START.md ("Sensor characteristics (#555)"); `test/simulate-capture-sensor-characteristics.test.ts` (QE scales the charge, full-well link and unlink, read noise and switch ISO in dark photon-transfer variance, readout skew, 16-bit DNG round trip, fixed pattern, dynamic range against the formula, mid-grey figure against the measured variance of a uniform patch, its change with exposure and ISO, the display view); API reference regenerated.
- **Bundle:** the capture-worker shape grows by 2,157 B gzip (351,775 → 353,932 B, over the 352,000 B limit), all in the new options' code and the report that `simulateCapture` computes on every capture; see the part report.

## 2.19.0 — published November 9, 2026

A minor release of six issues: exposure time with an ND filter and generic ND presets (#578), the program line within the lens's f-number range (#583), very fast `lens.ideal` ranges (#585), developing a capture rendered in parts (#571), lens corrections in the development (#570) and the sampled-PSF orientation fix (#566). See the [2.19.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_19_0.md).

- **New:** `calculateFilteredExposureTime` and the generic ND presets `GENERIC_ND_FILTER_PROFILES` / `GENERIC_ND_FILTER_STOPS` (#578); `simulateCaptureFromParts` (#571); `output.lensCorrections` (#570); the progress stages `"diffraction-correction"` and `"sharpening"` (#571).
- **Changed:** program mode limits the generic program line to a lens range that does not hold f/4–f/16 instead of refusing it (#583); a `lens.ideal` range narrower than about f/1 now resolves in every exposure mode (#585).
- **Breaking fix (#566):** the rotationally symmetric `LensSampledPsfProfile` interpolation no longer mirrors asymmetric kernels in y (caller-supplied profiles in that mode only; no built-in lens uses it).
- **Root exports:** 10 new, 1,850 → 1,860 (runtime exports 626 → 631): 8 from #578 (4 runtime), 1 from #571 (runtime), 1 from #570 (type). `GENERIC_LENS_CORRECTION_CHANNEL_WAVELENGTHS_NM` moves module (same value, still a root export).
- **Why minor:** new root exports and opt-in options; requests that 2.18.0 refused now resolve (#583, #585). #566 changes results only for caller-supplied profiles in the rotationally symmetric mode, a breaking fix the owner decided to ship in a minor release (2026-11-07, confirmed 2026-11-09). Nothing is removed, and no default changes.
- **Integration (this release):** `simulateCaptureFromParts` honors `output.lensCorrections` exactly as the whole-frame capture does (byte-identical; a part may keep or drop the option); the lens corrections run between the `diffraction-correction` and `sharpening` progress stages and report no stage of their own. 285 private copies of the same field checks and helpers in the domain parsers (for example `requireRecord` in 44 modules) now share one export each, and 35 identical private helpers found in two modules each are shared too; messages, error classes and results are unchanged.
- **Bundle:** the app's capture-worker shape (every chunk of `NATIVE_RAW_LIMITS`, `prepareDisplayView`, `serializeSimulatedCaptureDngFromParts`, `simulateCapture`, `simulateIdealReference`) is 351,775 B gzip (2.18.0: 351,859 B; limit 352,000 B, not raised). The six parts merged measured 353,811 B; sharing the duplicated helpers saved 2,036 B.

### #566 LensSampledPsfProfile rotationally symmetric mode mirrors asymmetric PSFs in y

- **Breaking fix (owner decision 2026-11-07; confirmed 2026-11-09: a breaking fix, as this entry states):** the `rotationally-symmetric-radial-field-centroid-aligned` interpolation of `LensSampledPsfProfile` rotated each kernel as if its row index ran towards image −Y, while the environment PSF quadrature (`sensorPsfSourcePoint`) applies the row index as image +Y. At field azimuth θ the kernel was therefore turned to −θ: the y mirror of the intended kernel. It now rotates with the quadrature's convention, so an asymmetric kernel renders with the same orientation as a 2-D grid node declared at that field point.
- **Which results change:** only caller-supplied profiles that use this interpolation mode, at field points off the horizontal axis (`fieldYmm ≠ 0`), with a kernel that is not rotationally symmetric (a radial shift such as lateral color, radial elongation, coma, a decentered blur). Their `resolveLensSampledPsf` kernels (and the internal `resolveLensSampledPsfKernel`), and every capture, display view, RAW and convolution kernel built from them (`simulateCapture`, the native environment paths, `calculateSensorPsfIrradianceQuadrature`, `resolveLensPsfConvolutionKernels`), stop being mirrored in y. Kernels on the horizontal axis and rotationally symmetric kernels are unchanged (at θ = 0 and π the old and new rotations agree; a rotationally symmetric kernel is invariant). No built-in lens uses this mode (the generic lens catalogue uses the 2-D grid mode), so every hash lock holds. No API, schema or `src/gpu` change; the model id is unchanged.
- **Tests** (`test/lens-psf-interpolation.test.ts`): an asymmetric kernel (a radially shifted core plus a blob to the counter-clockwise side) resolved in the rotationally symmetric mode and as an exact 2-D grid node, at (±6, ±6) mm in all four quadrants; the light of a point source, placed through `sensorPsfSourcePoint`, has the declared radial (2.25 samples) and across-radius (0.6 samples) moments in both modes, the kernels differ by L1 < 0.25 (bilinear resampling) and the rotated kernel is far from the grid kernel's y mirror (L1 > 1). The test fails on 2.18.0. The test helpers now build kernels with the row index increasing with image +Y; the existing four-orientation rotation test, which used the old convention in its helpers, is unchanged otherwise.
- **Docs:** docs/PSF_FOUNDATION.md states the row convention of the rotation; docs/LENS_CATALOGUE.md drops the caveat; API reference regenerated (`LensSampledPsfInterpolation`).

### #578 Exposure time with an ND filter

- **New: `calculateFilteredExposureTime({ shutterSeconds, filter, shutterDialSeconds?, wavelengthNanometers?, wavelengthBasis?, incidentPolarization? })`** (model `filtered-exposure-time` 1.0.0, for the app's Guide page on ND filters and the calculator's ND table): the shutter time that keeps the same exposure at the same f-number and ISO after adding front-of-lens filters, `shutterSeconds / T`, with `T` from the existing filter profiles through `composeFrontOfLensFilterTransmission` (one profile or a stack). Returns `filteredShutterSeconds`, `linearTransmissionFactor`, `attenuationStops`, `exposureFactor`, the full `filterTransmission` and, with a dial list, `dial` (nearest value in stops, shorter on a tie, its exposure error in stops, and `clamped` outside the dial). 1/125 s with a 10-stop filter gives 1024/125 ≈ 8.19 s, 8 s on `GENERIC_THIRD_STOP_SHUTTER_SECONDS`; an ND1000 (OD 3.0) gives 8 s. Exact under the linear sensor model (H = E·t, CIPA DC-004-2020 §5.5, EMVA 1288 §2); reciprocity failure is not modelled; nominal filters vary, and the envelope is an approximation whenever a profile is. Filters are resolved at 550 nm by default (neutral filters do not depend on it).
- **New: generic ND presets `GENERIC_ND_FILTER_PROFILES[3 | 6 | 10]` and `GENERIC_ND_FILTER_STOPS`** (owner decision 2026-11-09): frozen, unbranded front-of-lens filter profiles (`generic-nd-3-stop`, `generic-nd-6-stop`, `generic-nd-10-stop`) that transmit exactly 2^-N (1/8, 1/64, 1/1024; "N-stop" means exactly 2^-N), spectrally flat (`neutral-linear-transmission`) over 380–780 nm in air, and marked idealized (`scientificStatus: "approximation"`, uncertainty not quantified, evidence note "Idealized"). 1/125 s with the 10-stop preset gives exactly 8.192 s, 8 s on the third-stop dial.
- **Root exports:** 8 new (4 runtime): `calculateFilteredExposureTime`, `FILTERED_EXPOSURE_DEFAULT_WAVELENGTH_NANOMETERS`, `GENERIC_ND_FILTER_PROFILES`, `GENERIC_ND_FILTER_STOPS` and the types `CalculateFilteredExposureTimeInput`, `FilteredExposureTime`, `FilteredExposureDialSetting`, `GenericNdFilterStops`. Pure function and constant data; no capture, RAW or bundle change.
- **Docs and tests:** docs/PHYSICS_FOUNDATION.md ("Exposure time with an ND filter"), docs/USAGE.md (with a runnable example; later USAGE.md fragment indices in docs/validation/documentation-fragments.json shift by one), docs/AGENT_GUIDE.md, llms.txt, API reference task index; `test/filtered-exposure-time.test.ts` (including exact preset values, flatness, freezing and parser round trip).

### #583 Program mode: the program line follows the lens's f-number range

- **Changed (requests that 2.18.0 refused now resolve):** in `exposure.mode: "program"`, `simulateCapture`, `simulateDisplayView` and `prepareDisplayView` limit the engine's generic program line (f/16 1/2000 s … f/8 1/125 s … f/4 1.024 s) to the lens's f-number range when the range does not hold f/4–f/16, where 2.18.0 refused it ("Program-line aperture lies outside the resolved equipment capability range."). This lifts the 2.18.0 limitation for `lens.ideal` `widestFNumber`/`narrowestFNumber` (#576; deferred to 2.19.0 by the owner on 2026-11-09), and applies equally to the `lens.prime` and `lens.catalogue` ranges that do not hold the line: the 800 and 1200 mm-equivalent primes, *PV 800 5.6 Pro*, *PV 1200 8 Pro*, *PV 200 5.6*, *PV 300 5.6*, *PV 400 5.6*, *PV 500 5.6*, *PV 600 6.3* and *PV 800 9*.
  - **Model (an approximation; a generic line, not a manufacturer's program):** the line's f/4 and f/16 are clamped to the range, giving the same shape: the aperture held at the range's end and the shutter keeping each point's exposure (t/N², camera equation H = 0.65·L·t/N²), still from 1/2000 s to 1.024 s. Where both lines run, the aperture is the old line's clamped in log2 to the range; beyond the line's ends the resolver holds them as before (Auto ISO raises the ISO; a fixed ISO under- or overexposes, reported by `standardExposureDeviationStops`). Example: f/8–f/32 gives f/16 1/2000 s, f/16 1/125 s, f/8 1/125 s, f/8 1.024 s. The `exposure.programLine` assumption records a limited line's profile (id `"facade-generic-program-line-lens-range"`, with its nodes) (`defaultProgramLine` in `src/facade/simulate-capture.ts`).
  - **Unchanged:** requests with no range, and every lens whose range holds f/4–f/16, keep the line, its assumption and their bytes (pinned SHA-256 digests of samples, RAW codes, exposure and assumptions from 3f9d65b for the tier lens, Auto ISO, `lens.ideal` without and with a holding range, `lens.prime: 50` and `pv-50-1.8`). No root export added; no `src/gpu` change. The app's capture-worker shape measured 351,989 B gzip with this part alone (2.18.0: 351,859 B; limit 352,000 B, not raised).
  - **Owner decision (2026-11-09):** keep the line's 1/2000–1.024 s span; the limited line applies to `lens.prime` and `lens.catalogue` ranges as well as `lens.ideal`.
  - **Tests:** `test/program-line-lens-range.test.ts` (byte pins; the limited line equals the old line clamped to the range at the same exposure at 201 points for ten ranges, from 1/2000 s to 1.024 s; program resolves within the range for seven ideal ranges at 5, 2000 and 200,000 lx; the 800 mm prime and *PV 800 9*); `test/ideal-lens.test.ts` updated (the refusal is now an exposure).
  - **Docs:** docs/QUICK_START.md ("Program with a range"), docs/USAGE.md ("The capture facade's program line and the lens's f-number range").

### #585 lens.ideal: a range narrower than about f/1 is refused in every exposure mode

- **Fix (requests that 2.18.0 refused now resolve):** a `lens.ideal` range whose narrowest f-number N0 is below about f/1 (for example f/0.5–f/0.9) was refused in every exposure mode ("referenceExposure.shutterSeconds lies outside the resolved equipment capability range."): #569's exposure anchor at the range's aperture nearest f/8 with the same N²/t needs t = 1/125 s × (N0/8)², shorter than the body's shortest shutter (1/9877 s at f/0.9 against 1/8000 s). The anchor now takes the body's shortest shutter when that t is shorter, a lower N²/t. The anchor is only where the stops are measured from (CIPA DC-004 reference luminance from the camera equation at the anchor, the meter's relative signals and the resolvers all use it), so exposures are the same as with an f/8 anchor: aperture and shutter priority at f/0.7 and 1/4000 s resolve the open ideal lens's settings to 1e-12. The #583 program line's node stops are measured from the anchor. The `exposure.referenceExposure` explanation says "the shortest shutter at f/N0" in that case. Owner decision 2026-11-09: fix in 2.19.0.
  - **Unchanged:** every request that resolved before gives the same bytes (SHA-256 pins of samples, RAW codes, exposure and assumptions for ten requests, including anchors off f/8 at f/9 and f/4 and a fixed f/1 lens). The app's capture-worker shape measures 351,990 B gzip (limit 352,000 B, not raised); the fix's code was paid for by sharing the range clamp between the anchor, the program line and the f-number check, and by a shorter program-line node table.
  - **Tests:** `test/program-line-lens-range.test.ts` (f/0.5–f/0.9 in program with fixed and Auto ISO, aperture priority, shutter priority and manual; the pins).
  - **Docs:** docs/QUICK_START.md ("An optional f-number range"), docs/USAGE.md.

### #571 Develop joined parts: whole-image sharpening and diffraction correction

- **New: `simulateCaptureFromParts(options, parts)`** (#571, for Photivra/apps#253's "Applying … to the whole image" step): develops the whole frame of `options` from region renders of the same request (the `SimulateCaptureDngPart` records `serializeSimulatedCaptureDngFromParts` takes, joined by the same code with the same checks), including `output.diffractionCorrection` and `output.sharpening`, which a region refuses. The joined RAW is the whole render's RAW, so `image.samples`, the JPEG or PNG bytes, `raw` and `plan` equal `simulateCapture(options)` bit for bit. Differences, documented: `diagnostics.providerEvaluationCount` is 0, `timingsMs` are the call's own (`raw` is the join), `diagnostics.fast` and the `raw.*` assumptions stay in the parts' results, and a new `parts` assumption (`{ partCount }`) records the join.
- **Progress:** `SimulateCaptureProgress.stage` gains `"diffraction-correction"` and `"sharpening"`, one event per output row of the whole image (last event `completedTileCount === totalTileCount`), reported by `simulateCapture` too when those options are on; the stages yield to the host about every 8 ms, so `signal` now cancels them. `simulateCaptureFromParts` reports no `raw` stage. Code with an exhaustive `switch` over `stage` sees two new values.
- **Memory:** the detail stages run row by row in place (`correctDiffractionInPlace`: an (R + 1)-row ring; `renderSdrWithUnsharpMaskInPlace`: each row encoded in place by the native SDR kernel, which takes `maximum` 0 for unquantized output, and a (2r + 1)-row ring of the horizontal pass), with the same sums in the same order: one developed image in memory instead of up to six. At 24 MP the whole `simulateCapture` with both stages peaked at 924 MiB (2.18.0: 3,670 MB, resident set sampled every 50 ms). Captures, files, diagnostics and assumptions of every request without `simulateCaptureFromParts` are unchanged (byte comparison of six detail requests against 2.18.0's build: JPEG, 16-bit, thresholded mask, Display P3 PNG, AHD with auto white balance and a push, a 3 × 2 image with σ = 8).
- **Measured at 24 MP** (6000 × 4000 at 6 µm, slanted edge at f/8 with `lens.diffraction`, 8 parts; Apple M5 Pro, Node.js 24.19.0, one thread, shared machine, two runs; `node scripts/benchmark-joined-development.mjs`): join and develop 1.9–2.2 s and 532–551 MiB peak without a detail stage; with sharpening 3.3–3.7 s, with diffraction correction (R = 3) 3.7–3.9 s, with both 5.1–5.4 s (development 1.2 s, correction 2.0–2.1 s, sharpening 1.7–1.8 s), 1,079–1,080 MiB peak each; the whole-frame `simulateCapture` with both took 10.0–10.4 s. The peak includes the parts' RAW and the joined RAW (7 bytes per native site each) and one 64-bit developed image (549 MiB).
- **Root exports:** 1 new (runtime), 1,850 → 1,851: `simulateCaptureFromParts` (new module `src/facade/develop-joined-parts.ts`), named in the `simulate*` family of docs/API_STYLE.md (orchestration returning a `SimulateCaptureResult`), since "develop" is not one of the documented verb families. Messages of the parts join now read "Part k: …" and "The parts …" (were "DNG part k: …" and "The DNG parts …").
- **Decisions (coordinator, 2026-11-09):** the name `simulateCaptureFromParts`; the extra Native performance workflow run that the change to `src/output/native-capture-sdr.ts` triggers is accepted; the two new progress stages count as additive (code with an exhaustive `switch` over `stage` must add them).
- **Bundle (part branch):** the app's capture-worker shape was 351,929 B gzip (2.18.0: 351,852 B; limit 352,000 B, unchanged); with `simulateCaptureFromParts` added to the worker's imports, 351,937 B. The row-by-row stages add about 250 B; reusing the native SDR kernel for the unsharp mask's encoding and sharing the facade's row-progress and wide-gamut encoding code save about 170 B.
- **Tests:** `test/simulate-capture-develop-parts.test.ts` (whole frame against joined parts byte for byte on six requests: JPEG with both stages, 16-bit with a thresholded mask, AHD with auto white balance, a push and the four-spot filter, Display P3 PNG with correction, DNG with both stages, no stage; progress order and rows; refusals and abort; the in-place stages against whole-image passes on odd sizes, R up to 16 on a 12 × 20 image).
- **Docs:** docs/QUICK_START.md ("Developing a capture rendered in parts (#571)", the `onProgress` row, the sharpening section), docs/USAGE.md; API reference regenerated.

### #570 Development option: apply lens corrections to the JPEG

- **New: `output.lensCorrections: { distortion?, lateralColor?, vignetting? }`** (#570, for Photivra/apps#253 story 3.1), with `lens.catalogue`: the lens's generic correction profile (`createGenericLensCorrectionProfile`, #549) applied to the developed linear colour (after demosaic, colour, white balance and `diffractionCorrection`; before the tone curve and `sharpening`), for the JPEG, PNG and `image.samples`. Each correction is off unless `true`; all off (or omitted) develops byte for byte as before. **The RAW and the DNG are never corrected** (tested: identical DNG bytes).
  - **Model** (labelled approximation, the new `output.lensCorrections` assumption): inverse mapping s = q(1 + k1|q|²/R²), q = m·a_c·p, bilinear, one resampling per channel; the image keeps its size and is magnified by 1/m, the smallest that leaves no missing pixel (1 for the barrel wide angles, 1.017 for *PV 300 5.6*). Vignetting is corrected to a flat field with det J/E at the source point, E the lens's relative illumination and 1/det J its distortion's area factor, which the capture applies (flat to 0.03 %; E alone would leave a *PV 16 2.8* corner about 18 % bright). The kernel matches `calculateLensCorrectedCapture` to 1e-12 for distortion and lateral colour.
  - **Regions and parts:** byte-identical to the whole frame (barrel, pincushion with fill, AHD 16-bit PNG). A region develops the frame pixels its corrected pixels read (`developedRect`; `region.nativeRect`, `raw` and `plan` describe that rectangle).
  - **Trade-offs measured through the option** (#552's): distortion correction × 0.706 corner detail (centre × 0.998); vignetting correction raises corner signal × 2.44 and noise × 2.50 (SNR unchanged).
  - **Not offered** by `simulateDisplayView` or `simulateIdealReference` (refused by name); refused without `lens.catalogue`.
  - **Cost:** about 1.3 s per 24 MP frame on one thread (Apple M5 Pro), loaded with the catalogue chunk on demand.
  - **API:** one new root type, `SimulateCaptureLensCorrections`; `SIMULATE_CAPTURE_COST_OPTIONS` gains `"output.lensCorrections"`. `GENERIC_LENS_CORRECTION_CHANNEL_WAVELENGTHS_NM` now lives in `src/output/developed-lens-corrections.ts` (same value, still a root export).
  - **Owner decisions (2026-11-09):** zoom to fill (no missing pixels, no change of output size); the vignetting correction includes the distortion's area factor (the correction profile's own vignetting component, which holds E only, is follow-up #584); the display view refuses `output.lensCorrections` for now; the region rectangles (`developedRect` in the assumption; `region.nativeRect`, `raw` and `plan` for the developed rectangle) are accepted as they are.
  - **Bundle:** on its own the part grew the app's capture-worker shape by 1,735 B gzip (entry +756 B, catalogue chunk +979 B), over the 352,000 B limit; the integration's shared helpers bring the release under it (see the 2.19.0 summary). The limit is not raised.
  - **Docs and tests:** docs/DIGITAL_OPTICS_FOUNDATION.md ("Lens corrections in the development"), docs/QUICK_START.md, docs/USAGE.md; `test/simulate-capture-lens-corrections.test.ts`.

## 2.18.0 — published November 9, 2026

A minor release of four issues: equivalence numbers for teaching (#573), an ideal lens at any physical focal length and f-number (#576), catalogue lenses in the display view (#569) and fast catalogue lens captures (#568). Captures, RAW codes, files and assumptions are the same as 2.17.0 for every request that 2.17.0 renders and that uses none of the new options (every hash lock holds).
- **New:** `calculateSensorEquivalence` and `calculateBlurShareOfFrame` (#573); `lens.ideal: { focalLengthMm, widestFNumber?, narrowestFNumber? }` and `IDEAL_LENS_LIMITS` (#576; the optional f-number range added at the owner's request, 2026-11-09); `simulateDisplayView` and `prepareDisplayView` render `lens.catalogue` (#569); a fast method for `lens.catalogue` behind `fast` or `lens.catalogue: { kind, fast }` (#568).
- **Fixes** (requests that 2.17.0 refused): `subjectDistanceM` may equal twice the focal length, so the Macro's 1:1 close focus renders (#569); a lens whose range excludes f/8 (*PV 800 9*, f/9–f/32) takes the reference exposure at the aperture of its range nearest f/8 with the same N²/t, where every request with it failed (#569).
- **Root exports:** 13 new, 1,837 → 1,850 (runtime exports 623 → 626): 11 from #573 (2 runtime), 1 from #576 (runtime), 1 from #568 (type). #569 adds none.
- **Why minor:** new root exports and new opt-in options; requests that 2.17.0 refused now render (the display view with `lens.catalogue`, a subject at twice the focal length, *PV 800 9*). Nothing is removed or changed incompatibly, and no default changes. No `src/gpu` change.
- **Bundle:** the app's capture-worker shape (every chunk of `NATIVE_RAW_LIMITS`, `prepareDisplayView`, `serializeSimulatedCaptureDngFromParts`, `simulateCapture`, `simulateIdealReference`) is 351,859 B gzip (2.17.0: 347,775 B): #568's lazily loaded fast catalogue code +2,907 B, #569's display-view catalogue PSF +550 B, the entry +397 B (the three parts' option handling), the ideal lens's f-number range +147 B. The integration saves 19 B (one closure for the tabulated paths' tables; unused grid axes removed). `test/capture-bundle.test.ts`'s limit is raised from 348,000 to 352,000 B (owner-approved 2026-11-09 for engine 2.18.0, #568's fast catalogue chunk). The display view adds 45,807 B minified and 18,128 B gzip to a capture bundle (2.17.0: 45,791 B and 18,159 B; budgets 46,500 B and 18,550 B, unchanged).
- **Moved to 2.19.0:** #570, #571 and #566 (the owner's decision of 2026-11-09 to publish these four parts now; #566's breaking orientation fix, decided for 2.18.0 on 2026-11-07, moves with them).

### #573 Equivalence for teaching: equivalent f-number, sensor area ratio and blur as a share of the frame

- **New: `calculateSensorEquivalence({ sensor, focalLengthMm, fNumber, reference? })`** (model `sensor-equivalence` 1.0.0): for a lens on one sensor against 36 × 24 mm (or a `reference`), the crop factor, equivalent focal length, equivalent f-number (k·N, for depth of field, background blur and total light at the same framing and output size), the unchanged exposure f-number, entrance-pupil diameter, sensor area ratio, total-light difference in stops at the same f-number and shutter, and horizontal, vertical and diagonal angles of view. A `basis` record states, for every value, `"exact"` or `"approximation"` and its conditions; the equivalent f-number is a thin-lens approximation, exact only when the focus distance is much greater than the focal length (the exact thin-lens factor k·N·(s − f)/(s − k·f) is stated and tested). 50 mm f/2 on 23.5 × 15.6 mm gives ≈ 76.7 mm and ≈ f/3.07. With the default reference the crop factor and equivalent focal length are bit-identical to `calculateEquivalentFocalLength35Mm`.
- **New: `calculateBlurShareOfFrame({ blurCircleMm, sensor, print? })`** (model `blur-share-of-frame` 1.0.0): a blur-circle diameter as a share of the frame diagonal, width and height, and with a print size, the enlargement (whole frame fitted, long side to long side) and the blur on the print.
- **Root exports:** 11 new (2 runtime): the two functions and the types `CalculateSensorEquivalenceInput`, `SensorEquivalence`, `SensorEquivalenceFieldOfView`, `SensorEquivalenceQuantity`, `EquivalenceExactness`, `EquivalenceValueBasis`, `CalculateBlurShareOfFrameInput`, `BlurShareOfFrame`, `BlurShareOfPrint`. Pure functions; no capture, RAW or bundle change.
- **Docs and tests:** docs/PHYSICS_FOUNDATION.md ("Sensor equivalence: f-number, area and blur share"), docs/USAGE.md, docs/AGENT_GUIDE.md, llms.txt, API reference task index; `test/sensor-equivalence.test.ts` (hand-checked values, the thin-lens check of the approximation, validation).

### #576 Ideal lens at any physical focal length and f-number (capture and display view)

- **New: `lens.ideal: { focalLengthMm }` (#576, for Photivra/apps#246, #250 and #251).** An ideal lens, an aberration-free thin lens named by its physical focal length, on whatever sensor the simulated frame is (no crop-factor scaling, unlike `lens.prime` and `lens.catalogue`), at any `lens.fNumber` from f/0.5 to f/128 and focal lengths of 1–4000 mm. f/0.5 is the physical limit of an aplanatic lens in air (the sine condition, N = 1/(2·sin θ′)); the other bounds are engine bounds. Values beyond them are refused by name (`lens.ideal.focalLengthMm must be 1–4000 mm (IDEAL_LENS_LIMITS).`, `lens.fNumber 0.45 is outside the ideal-50mm range f/0.5–f/128.`).
  - **Model:** it replaces the tier lens's focal length and f-number range, as `lens.prime` does (the tier lens's transmission is kept); its blur is that of `lens.defocus`, `lens.diffraction` and `lens.vignetting`, the same models. No minimum focus distance beyond the thin-lens limits (subject at least twice the focal length away, with #569). Shutter priority and program may choose any aperture in f/0.5–f/128. Recorded in the new `lens.ideal` assumption (`{ lensId: "ideal-50mm", focalLengthMm: 50 }`).
  - **Optional f-number range (owner, 2026-11-09):** `lens.ideal.widestFNumber` and `narrowestFNumber`, within `IDEAL_LENS_LIMITS` and widest ≤ narrowest (each defaults to its bound), narrow the range like a real lens's: `lens.fNumber` must lie in it and shutter priority chooses apertures only in it (1/4000 s, ISO 100 in 2000 lx: wider than f/1.4 over the whole range, f/1.4 with `widestFNumber: 1.4`). Program follows the engine's program line (f/4–f/16) and refuses a range that does not hold it, as for `lens.prime` and `lens.catalogue`. The assumption records the range only when given, so requests without it are unchanged. Refused: `lens.ideal.widestFNumber and narrowestFNumber must be f-numbers in f/0.5–f/128 (IDEAL_LENS_LIMITS), the widest no larger than the narrowest.`
  - **Where:** `simulateCapture`, `simulateDisplayView` and `prepareDisplayView` (it goes through the shared request path). Not combinable with `lens.prime`, `lens.catalogue` or `lens.focalLengthMm`.
  - **Tests** (`test/ideal-lens.test.ts`): 50 mm f/1.8 focused at 2.5 m with an edge at 3 m on full frame (7200 × 4800) and APS-C 23.5 × 15.6 mm (4700 × 3120) at 5 µm: the blur is `calculateDefocusCircle`'s 94.48 µm on both; the display view of the defocused edge equals the view of the disc's closed-form edge-spread function within 2.2e-14, and the capture equals the capture of that closed form byte for byte. Same pixels as the tier lens (`lens.focalLengthMm: 50`, f/4; with defocus and diffraction) and as the 50 mm-equivalent prime on a 36 × 24 mm frame at f/1.8. Bounds, every exposure mode and refusals.
  - **API:** new root export `IDEAL_LENS_LIMITS` (runtime). `SimulateCaptureOptions.lens` gains `ideal`. The f-number range check of `lens.prime` and `lens.catalogue` now shares one code path (same messages).
  - **Compatibility:** requests without `lens.ideal` give the same captures, RAW codes, files and assumptions. No `src/gpu` change.
  - **Docs:** docs/QUICK_START.md ("Ideal lens at any focal length and f-number"), docs/USAGE.md, docs/AGENT_GUIDE.md; API reference regenerated.

### #569 Display view: render catalogue lenses

- **New: the display view renders `lens.catalogue` (#569, for Photivra/apps#251 and #252).** `simulateDisplayView` and `prepareDisplayView` accept the 30 generic catalogue lenses at every f-number of each lens's range and down to its close focus, with `lens.defocus` and `lens.focusScatter`, where 2.17.0 refused `lens.catalogue`. The lens's distortion, vignetting and fisheye projection go through #563's lens signal; its PSF is taken per field zone.
  - **Model (an approximation, the new `view.lensPsf` assumption):** the native raster is cut into square zones of ⌈max(W, H) / 64⌉ sites (94 on 6000 × 4000; one site on frames of at most 64 sites a side), and every site of a zone takes the PSF the capture's own resolver gives at the zone's centre, at each spectral node; every tap reads the scene through the lens with its own field factor, as the capture's environment PSF quadrature does. Catalogue fisheyes see zero radiance beyond 90°, as in the capture. `createDisplayViewLensPsf` in `src/facade/display-view-lens-signal.ts`, loaded on demand; the zones' tables are the expected signal's own (`buildTables`, now exported internally).
  - **Accuracy** (per site, against the capture's own site record and PSF quadrature): ≤ 2e-15 with one-site zones; 2.5e-3 with the box aperture, four-spot filter and defocus (the capture resolves the PSF at each query point); on a whole 6 µm full frame at most 0.66 % per site and 1.2e-4 on average over four hard lenses; all 30 lenses at their widest and narrowest f-number at close focus within 1 %. A slanted edge against the box-downsized capture is within the rectilinear test's 0.6-code RMS and 3-code maximum. Siemens-star boundary ties behave as with `lens.diffraction` (#565).
  - **Cost** on the app's request (24 MP, 2028 × 1352 in 96 × 96 parts, one thread, loaded host): part medians 0.2–0.8 s for most lenses (1.9 s for the Macro at f/22) against 50–80 ms without a lens; 1.9–39× the no-lens view per display pixel (docs/DISPLAY_VIEW.md, "Catalogue lenses"). The CPU renders these requests; `gpu: "auto"` falls back, labelled `unsupported-on-backend`. `scripts/benchmark-display-view.mjs` gains `LENS=catalogue:<id>[:open|:<f-number>]`.
  - **Capture fixes** (only requests that failed before change): `subjectDistanceM` may equal twice the focal length (the Macro's 1:1 close focus was refused); a lens whose range excludes f/8 (*PV 800 9*) takes the reference exposure at the aperture of its range nearest f/8 (its widest for *PV 800 9*) with the same N²/t, where every request with it failed.
  - **Unchanged:** every request without `lens.catalogue` gives the same bytes; no root export is added; no `src/gpu` change. `lensGeometry`'s image-space mapping (#548) now honours `outsideImageCircle: "backward-ray"`, which only catalogue fisheyes set.
  - **Docs and tests:** docs/DISPLAY_VIEW.md ("Catalogue lenses"), docs/LENS_CATALOGUE.md, docs/QUICK_START.md; `test/display-view-lens-catalogue.test.ts`.

### #568 Fast catalogue lens captures for interactive use

- **New: a fast method for `lens.catalogue` (#568, for Photivra/apps#251).** `fast: true` on a `simulateCapture` request, or the record form `lens: { catalogue: { kind: "<lens id>", fast }, fNumber }` (whose `fast` overrides the top-level flag), renders a catalogue lens from tabulated expected electrons instead of the environment PSF quadrature's per-tap scene queries. It is the first option with a fast method under the #395 convention: `lens.catalogue` joins `SIMULATE_CAPTURE_FAST_OPTIONS`, and without the flag the exact method runs unchanged.
  - **Approximation (labeled):** the catalogue PSF is resolved exactly on a field grid (at least 4 cells between neighboring profile field nodes, more where the node kernels' centroids move by over 0.05 site per cell) and each site takes the bilinear blend of its four grid points' kernels instead of its own; distortion, vignetting and the fisheye projection are the exact method's. Reported in `diagnostics.fast` (`applied: { "lens.catalogue": true }`, `assurance: "approximation-with-a-priori-bound"`), the new `fast.lens.catalogue` assumption and `raw.expectedSignal` (method `tabulated-expected-electrons-catalogue-psf-field-grid`). One site per CFA phase runs the exact chain at run time and must agree within 0.5 %, or the exact method runs.
  - **Accuracy against the exact method:** without the blend the sum equals the exact chain's within 1e-9; with it, site by site within 2.3e-4 of the frame's peak and 2.0e-3 of the site's own value (tested bounds 1e-3 and 5e-3); on the #549 charts the edge rise within 0.010 px, coma within 0.0001 px, lateral color within 0.003 px, distortion and vignetting unchanged (tested bounds 0.02 px and 0.005 stops).
  - **Cost** (Apple M5 Pro, Node 24.19.0, one thread; Siemens star, whole full frame, f/8, PV 50 1.8 against `lens.prime` 50): 768 × 512 renders in 0.209 s against 0.145 s (1.44×; the issue's target was 2×) and 185 s with the exact method; 384 × 256 in 0.084 s (exact 47.5 s). `node scripts/benchmark-catalogue-capture.mjs` reproduces it (docs/LENS_CATALOGUE.md, "Fast method").
  - **Where:** a still camera, site-center queries (no anti-aliasing filter or box pixel aperture) and a chart or material scene, in whole frames and regions, with or without `lens.defocus`; elsewhere the exact method runs and `applied` is `false`. The display view renders `lens.catalogue` with #569's per-zone PSF and never takes the fast method (`applied` is `false` there).
  - **API:** one new root type export, `SimulateCaptureLensCatalogueRecord`; `SimulateCaptureOptions.lens.catalogue` also takes the record; `SIMULATE_CAPTURE_FAST_OPTIONS` gains `lens.catalogue`. Internal: `renderTabulatedNativeRaw` takes an optional verification tolerance.
  - **Compatibility:** every request without `fast: true` (or the record's `fast`) renders byte-identically to 2.17.0. A request that already passed `fast: true` with `lens.catalogue` now takes the fast method.

## 2.17.0 — published November 8, 2026

A minor release of four issues: large defocus discs (#564), bokeh character (#553), lens projection, distortion, vignetting and rotation in the display view (#563), and the generic lens catalogue (#549). Captures, RAW codes, files and assumptions are the same as 2.16.0 for every request that 2.16.0 renders and that uses none of the new options (every hash lock holds).
- **New:** `lens.defocus` up to a kernel radius of 512 sites (#564); `lens.defocus.blades`, `sphericalAberration` and `catsEye` and `calculateDefocusBokehKernel` (#553); the display view with `lens.projection`, `lens.distortion`, `lens.vignetting` and global-shutter rotation (#563); `lens.catalogue`, `lens.focusScatter` and the 30-lens `GENERIC_LENS_CATALOGUE`, each lens with a short `summary` (#549).
- **Root exports:** 27 new, 1,810 → 1,837 (runtime exports 614 → 623): 9 from #553 (2 runtime) and 18 from #549 (7 runtime). #564 and #563 add none.
- **Why minor:** new root exports and new opt-in options; requests that 2.16.0 refused (discs above 64 sites, the display view with lens options) now render. Nothing is removed or changed incompatibly, and no default changes.
- **GPU:** #564 changes `src/gpu` (the display view's renderers refuse a disc above 64 sites, so it renders on the CPU, labelled); the hardware gates are in docs/RELEASE_2_17_0.md and docs/WEBGPU_DEVICES.md.
- **Bundle:** the display view adds 45,791 B minified and 18,159 B gzip to a capture bundle (2.16.0: 46,380 B and 18,540 B; budgets 46,500 B and 18,550 B, unchanged).
- **Follow-ups filed:** #565 (in-focus diffraction quadrature and chart-boundary ties), #566 (a PSF mode mirrors asymmetric PSFs; owner decision 2026-11-07: fixed in 2.18.0 as a breaking fix), #567 (catalogue character into bokeh).

- **New: large defocus discs (#564).** `lens.defocus` now renders blur discs up to a kernel radius of 512 sites (1,025 sites across, 6.15 mm at 6 µm) instead of 64, in `simulateCapture` (object-space, image-space and tabulated paths) and in `simulateDisplayView` / `prepareDisplayView`. The owner's case, 50 mm f/1.4 on 6 µm full frame focused at infinity with the subject at 0.83 m (a 2,144 µm blur, 357 sites, radius 179), renders where 2.16.0 refused it.
  - **Method:** above 64 sites each kernel row is split into runs of equal weights, and a run's sum is a difference of two prefix sums of the source row (summed-area tables, Crow 1984; Heckbert 1986). The disc's interior cells share one weight, so it costs about 12·R reads per output instead of (2R + 1)² (2,149 against 101,689 at R = 179). It is the same sum regrouped, not an approximation: within 2.5e-14 of a compensated sum on the Siemens star, slanted edge and dead leaves at R = 65, 179 and 512, where the direct gather was up to 9.9e-12 off. Fixed tiles at absolute positions keep regions, parts and DNG parts bit-identical to the whole frame. The tabulated expected signal applies the disc once per channel to the in-focus signal (defocus commutes with the spectral, offset and diffraction sums); with `lens.diffraction` the providers apply each node's diffraction kernel after the disc.
  - **Cost** (Apple M5 Pro, Node 24.19.0, shared machine): a 1024 × 683 Siemens-star capture at 6 µm took 0.72–0.77 s at R = 65, 1.6–1.7 s at R = 179 and 5.4–5.7 s at R = 512 (peak memory 216–457 MiB), against 5.7–6.8 s at R = 64 (direct). The app's display view (24 MP, 2028 × 1352, Speed) extrapolates to 98 s at R = 179 and 296 s at R = 512 on one thread, against 431 s at R = 64. `node scripts/benchmark-large-defocus.mjs` reproduces these.
  - **Unchanged:** every request with a disc radius of 64 sites or less renders byte-identically to 2.16.0 (the direct convolution, the same assumptions; all hash locks hold).
  - **API:** `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES` is 512 (was 64). `calculateDefocusDiscKernelRadius` (model 1.1.0) reports the new limit and gains `convolution` (`"direct"`, `"runs"`, or null past the limit). The `lens.defocus` and `view.defocus` assumptions gain `convolution: "runs"` above 64 sites only. No root export is added or removed.
  - **Errors:** a blur past the limit fails with a short message, for example `lens.defocus: The blur circle is 7.81 mm (1,303 sites) across; the engine renders at most 1,025 sites (DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES).`
  - **GPU (`src/gpu`):** the display view's Speed and Quality renderers refuse a disc above 64 sites (a new `DisplayViewGpuRequest.largeDefocus` and a render-time check), so `gpu: "auto"` renders it on the CPU, labelled `unsupported-on-backend`. In-focus and ≤ 64-site requests reach the GPU as before; no kernel or WGSL changed.
  - **Bokeh (#553):** the run convolution takes the shaped kernel when bokeh options are given (blade polygons share the disc's uniform interior). A kernel needing more than 16,641 reads per site (spherical aberration's ray binning, above 64 sites) is refused with `lens.defocus: this blur needs … reads per site; above a kernel radius of 64 sites the limit is 16,641. Reduce the spherical aberration or the defocus.` A cat's eye above 64 sites is refused (this path takes one kernel per request). See "Integration" below.
  - **Docs:** docs/QUICK_START.md ("Large defocus discs"), docs/DISPLAY_VIEW.md, docs/USAGE.md, docs/WEBGPU.md; API reference regenerated. Tests: `test/site-kernel-runs.test.ts`, `test/large-defocus.test.ts`, and updated limit tests.
- **New: bokeh character, the defocus kernel shaped by the lens (#553, for #549).** `lens.defocus` takes three optional parts, each off by default: `blades` `{ count, firstBladeEdgeAngleDegrees?, curvature?, circularAtOrBelowFNumber? }` (a regular or rounded-blade polygon, scaled to the f/N circle's area), `sphericalAberration` `{ w040Micrometers, atFNumber }` (primary W040, scaled to the working f-number as (N₀/N)⁴) and `catsEye` `{ apertures: [{ radiusMm, shiftPerTanFieldMm }], fieldZonesAcrossLongSide? }` (mechanical vignetting, `calculateMechanicalVignetting`'s model).
  - **Model** (a geometric approximation, labelled in the `lens.defocus` assumption's new `bokeh` record): the open pupil projected onto the sensor by the ray map (σ·c/2 + b·ρ²)·P, with c the thin-lens blur diameter, σ = +1 behind the focus plane and −1 in front, and b = 8·N·W040/pitch the transverse ray aberration (Wyant & Creath 1992, free). Front and back blurs are the same pupil turned through 180°; with undercorrected spherical aberration the blur behind the focus plane is soft-edged and the one in front bright-rimmed (reversed when overcorrected). Without spherical aberration each weight is the exact polygon area in the site's cell; with it, rays are binned per cell. Bit-identical in every JavaScript engine.
  - **Where:** `simulateCapture` (tabulated, object-space and image-space paths) renders all three; the display view (CPU and GPU) renders `blades` and `sphericalAberration`. Above a kernel radius of 64 sites the shaped kernel takes #564's run path (CPU only); a shaped kernel past 512 sites is refused with #564's short message. The cat's eye is applied per square field zone (a piecewise-constant approximation whose largest step is reported), leaves the tabulated fast path, does not apply the light it removes (declare it with `lens.vignetting`), and is refused with `lens.diffraction` and in the display view.
  - **API:** new root exports `calculateDefocusBokehKernel`, `DEFOCUS_BOKEH_MAXIMUM_BLADES` and the types `CalculateDefocusBokehKernelInput`, `DefocusBokehKernel`, `DefocusBokehOptions`, `DefocusBokehBlades`, `DefocusBokehSphericalAberration`, `DefocusBokehCatsEye`, `DefocusBokehClippingAperture` (9 new, 2 runtime). `SimulateCaptureOptions.lens.defocus` gains the three optional fields.
  - **Compatibility:** requests without the new fields, and in-focus requests with them, give the same captures, RAW codes, files and assumptions (`lens.defocus` keeps the exact disc). No `src/gpu` change.
  - **Tests:** `test/defocus-bokeh-kernel.test.ts` (polygon area and shape against a supersampled closed-form polygon; cat's eye against `calculateMechanicalVignetting`'s exact area at 0–25°; the spherical-aberration encircled energy and rim profile against the analytic ray map; front against back) and `test/simulate-capture-defocus-bokeh.test.ts` (visible on the point grid out of focus; cat's eye by field zone; byte-identity; regions; validation; the GPU display view's float32 emulation). Numbers and cost: docs/QUICK_START.md, "Bokeh character".
- **Display view: lens projection, distortion, vignetting and camera rotation (#563, for Photivra/apps#252; with #548, #549 and #553).** `simulateDisplayView` and `prepareDisplayView` now render `lens.projection`, `lens.distortion`, `lens.vignetting` and camera rotation (`motion.angularVelocityRadPerSec`, global shutter), in focus and with `lens.defocus` out of focus, the combinations `simulateCapture` renders since #548. Until now they refused them in any focus.
  - **Model:** each site's expected electrons are the capture environment chain's sum, μ_c = Σ_o w_o·(1/T)Σ_t Σ_λ A_c(λ) Σ_k K_λ(k)·F(s)·L(D_t(s), λ): the query point's (or, with diffraction or defocus, each lattice source point's) scene ray through the inverse distortion, the projection and the rotation at each temporal midpoint, times its field factor (vignetting × distortion area factor), with the view's own combined kernels and material tables. In focus it is the environment's per-query sum (with `lens.diffraction`, its PSF quadrature); out of focus it is #548's image-space disc, and the view records the capture's `lens.defocus` assumption. The estimators, noise, AHD, development and highlight count are unchanged (`src/facade/display-view-lens-signal.ts`, loaded on demand; docs/DISPLAY_VIEW.md, "Lens projection, distortion, vignetting and rotation").
  - **Accuracy:** every site's expected electrons equal the capture's within 1e-9 relative (the rectilinear view's tolerance) in eight in-focus and two out-of-focus combinations. Exception: with `lens.diffraction` in focus, a lattice source point exactly on a chart boundary (a Siemens star's diagonals through a symmetric frame's centre) is rounded as the lattice rounds it, as the rectilinear view and the out-of-focus capture do; the in-focus capture's PSF quadrature can resolve it to the other material, as it does against its own rectilinear path. Against box-downsized captures (a slanted edge through distortion and vignetting, in and out of focus) within the rectilinear test's 0.6-code RMS and 3-code maximum. On 6000 × 4000 blocks at the frame's corner (4 real pixels per display pixel, a checkerboard, ISO 100), the view's expected value differs from the three-seed capture mean by 0.25–0.29 codes RMS (at most 1.36), no more than the reference's own noise (0.30–0.34), and by at most 0.04 code in each channel's mean, over Speed and Quality with distortion and vignetting, a fisheye, rotation (Speed) and defocus.
  - **Still refused:** rotation with `motion.shutter: "rolling"`, and a mapping or vignetting profile that does not reach the outer site centres plus the kernel radius and the largest query offset (the message names the reach).
  - **GPU:** these requests stay on the CPU reference: `gpu: "auto"` falls back with `unsupported-on-backend` before any device is requested (the limitation names #563), `"require"` fails with it. `src/gpu` is unchanged, so no new hardware evidence is needed.
  - **Cost:** on the app request (2028 × 1352 in 96 × 96 parts, f/8, Apple M5 Pro under a load average of 10–33, so ratios are the measure), µs per display pixel against the rectilinear view: Speed 5.7–6.3 with vignetting (1.2×), 7.2–7.8 with an equisolid fisheye (1.5×), 18.2–19.3 with distortion and vignetting (3.8×, the capture's own inverse-distortion bisection per point), 30.4–32.7 with rotation at eight midpoints (6.5×), against 4.6–5.2; Quality 41.8–44.1 (5.2×), 37.5 (4.5×) and 54.8–56.5 (6.7×) against 8.1–8.4 (every kernel tap carries its own field factor, so the one-material shortcut does not apply). Quality with rotation is refused by the capture's own limit of 100 000 scene queries per site. Prepare times unchanged.
  - **Bundle:** the display view's addition to a capture bundle is 46,341 B minified and 18,527 B gzip, down from 46,380 B and 18,540 B (budget 46,500 B and 18,550 B, unchanged): a simpler Kelvin white-balance branch and one view-region expression in `simulate-display-view.ts` pay for the lens hook. The lens module is a separate chunk (4,380 B, 2,173 B gzip) loaded only for these options; the capture-only entry grows by 642 B (212 B gzip) for the request setup in `runCapture`, and a bundler emits that chunk there too, never loaded.
  - **Internal:** `prepareIlluminationVignettingThroughput` (not exported from the package) evaluates `calculateIlluminationVignetting`'s throughput with the profile validated once; #548's image-space geometry uses it, with the same numbers. `DisplayViewGpuRequest` gains `lens`. `scripts/benchmark-display-view.mjs --app` gains `LENS` variants.
  - **Compatibility:** no new root export; every request that renders today gives the same bytes (hash locks unchanged). Tests: `test/display-view-lens.test.ts`; `test/display-view.test.ts` and `test/simulate-capture-defocus-optics.test.ts` updated for the refusals that are gone.
- **New: the generic lens catalogue, 30 primes with documented optical character (#549, for the apps "Pro and consumer lens sets" epic).** Two sets, Professional (17: *PV 8 3.5 Fisheye Pro* to *PV 1200 8 Pro*) and Consumer (13: *PV 16 2.8* to *PV 800 9*), named `PV <focal length> <maximum aperture>` with ids such as `pv-50-1.2-pro`, `pv-50-1.8`, `pv-100-2.8-macro-pro`. Every lens is Photivra's own generic design, not modelled on any product; every number is a labelled approximation (docs/LENS_CATALOGUE.md).
  - **Lenses:** the owner's table of focal lengths and widest apertures; the generic smallest aperture (f/16 to 16 mm, f/22 to 135 mm, f/32 beyond) and close focus (0.15×, 1:1 for the macro, at least 10 cm); equisolid fisheyes (8 mm circular, 15 mm full frame). Focal lengths scale by the crop factor, as `lens.prime`.
  - **Character:** a set baseline (the owner's table) times per-lens adjustments, each with its reason: Seidel spherical (balanced by defocus), coma, astigmatism and field curvature at the corner, scaled with the pupil (a⁴, a³, a², a², a = N0/N) and a close-focus factor; axial colour (defocus) and lateral colour (radial shift) with the normalised Cauchy dispersion; radial distortion; vignetting E = (1 − bρ²)² with optical vignetting fading over two stops; flare, focus breathing and focus scatter as numbers (Hopkins 1950; Wyant & Creath 1992, free).
  - **`simulateCapture` `lens.catalogue`:** renders the lens's PSF (scalar Fraunhofer diffraction of the aberrated pupil by FFT, integrated over site cells, on a 5 × 5 field grid × 5 wavelengths, centroid-aligned interpolation, window keeping all but ≤ 3 % of each node's energy) through the environment PSF quadrature, its distortion as the lens field mapping, its vignetting as field throughput and the fisheyes' projection. Directions at or beyond 90° see no scene, so the circular fisheye's image ends at its 180° circle (opt-in `zeroBeyondHorizon` in the facade's provider, and `EnvironmentLensFieldMapping.outsideImageCircle: "backward-ray"` for points outside the equisolid image circle). `lens.defocus` convolves the disc into the PSF (combined radius up to 16 sites); `lens.focusScatter: { seed, shotIndex? }` applies the seeded autofocus error, off by default. Recorded in the assumptions `lens.catalogue` and `lens.catalogue.character`; `diagnostics.options` gains `lens.catalogue` (`SIMULATE_CAPTURE_COST_OPTIONS` lists it). Not combinable with `prime`, `focalLengthMm`, `projection`, `distortion`, `vignetting`, `psf`, `diffraction` or `pupilSampling`; the display view refuses it. The catalogue and its PSF builder are loaded on demand (`src/facade/generic-lens-capture.ts`).
  - **Measured on the charts** (`test/simulate-capture-lens-catalogue.test.ts`, *PV 24 1.4 Pro* against *PV 24 1.8* at their widest apertures, full frame): slanted-edge 10–90 % rise 0.91 / 1.09 px against 1.01 / 1.44 px (centre / corner, 6 µm); corner coma (point, wide open minus f/5.6, 3 µm) 0.02 px against 0.36 px; corner lateral colour 0.31 px against 0.71 px; grid-line bow 0.00 px (expected 0.31) against 0.60 px (expected 0.92) at 120 µm; corner vignetting 1.15 against 1.64 stops, 0.74 at f/5.6, each within 0.02 stops of the profile with the distortion's area factor; the 8 mm's black surround and the 15 mm's filled frame. The PSF builder matches the engine's diffraction-limited site kernels without aberrations (to 0.004 per cell), samples every lens's wavefront within Nyquist (wide open, minimum focus, corner, 380 nm) and points coma and the blue image outward in every quadrant (`test/generic-lens-catalogue.test.ts`).
  - **Focus consistency:** `simulateGenericLensFocusError` (seeded, reproducible; σ = 0.1 / 0.3 of the depth of focus 2·N·c for the sets' baselines, tested over 4000 shots).
  - **Correction profiles:** `createGenericLensCorrectionProfile` builds each lens's generic correction profile (distortion map, per-channel lateral-colour scale, vignetting gain) for `resolveLensCorrectionPlan`; `simulateCapture` does not apply it.
  - **Cost:** like `lens.distortion`, one scene query per kernel tap through the lens field mapping: a 48 × 48 region of a full frame at 6 µm takes 1.2–1.3 s (pro, 3 × 3 kernel) to 5.9–9.7 s (consumer, 7 × 7 to 9 × 9) at the default spectral step, against 0.01 s with `lens.prime` (Apple M5 Pro, Node.js 24.19.0).
  - **Found, left as is:** the sampled-PSF mode `rotationally-symmetric-radial-field-centroid-aligned` rotates kernels as if rows ran towards −Y, while the environment PSF quadrature (`sensorPsfSourcePoint`) applies rows as +Y, so an asymmetric kernel under that mode renders mirrored in y. The catalogue uses the 2-D grid mode; changing either would change existing captures. Owner decision 2026-11-07: fixed in 2.18.0, as a breaking fix with an orientation test (#566); 2.17.0 leaves it as is.
  - **API:** 18 new root exports (7 runtime): `GENERIC_LENS_CATALOGUE`, `GENERIC_LENS_IDS`, `GENERIC_LENS_SET_BASELINES`, `resolveGenericLens`, `simulateGenericLensFocusError`, `createGenericLensCorrectionProfile`, `GENERIC_LENS_CORRECTION_CHANNEL_WAVELENGTHS_NM` and the types `GenericLensCatalogueEntry`, `GenericLensSet`, `GenericLensKind`, `GenericLensCharacterValues`, `GenericLensAdjustments`, `GenericLensCharacter`, `ResolvedGenericLens`, `ResolveGenericLensInput`, `SimulateGenericLensFocusErrorInput`, `GenericLensFocusError`, `CreateGenericLensCorrectionProfileInput`. Each `GenericLensCatalogueEntry` and `ResolvedGenericLens` has `summary`, a short plain-English description of the lens's character (at most 40 characters, US spelling, written from its adjustments and reason; tested against them). `SimulateCaptureOptions.lens` gains `catalogue` and `focusScatter`; `EnvironmentLensFieldMapping` gains the optional `outsideImageCircle`. Root exports 1,810 → 1,828 (runtime 614 → 621).
  - **Compatibility:** requests without `lens.catalogue` give the same captures, RAW codes, files and assumptions; a lens field mapping without `outsideImageCircle` still refuses points outside the image circle. The display view's added bundle size is 46,366 B minified and 18,498 B gzip (2.16.0: 46,380 B and 18,540 B; budgets unchanged). No `src/gpu` change.
  - **Not in 2.17.0:** a catalogue lens's bokeh character. #553's bokeh options are refused with `lens.catalogue` (the lens folds a plain disc into its PSF), and feeding each lens's spherical aberration and character into the bokeh kernel is a follow-up (#567). The display view still refuses `lens.catalogue`. The phone profile's three fixed lenses are #554. Docs: docs/LENS_CATALOGUE.md (new), `docs/QUICK_START.md` ("Generic lens catalogue"), `docs/USAGE.md`; API reference regenerated.
- **Integration of #564, #553, #563 and #549 (this release).**
  - **The defocus kernel is the shaped kernel or the disc** (`siteKernel ?? disc`) in the capture and the display view, so a blade-shaped kernel above 64 sites takes #564's run path. The shaped kernel's radius cap is 512 sites, refused with #564's short message (`lens.defocus: The blur circle is … across; the engine renders at most 1,025 sites …`). The run path's refusal is now a plain `lens.defocus:` message stating the 16,641-read limit, and a cat's eye above 64 sites is refused by name. The `lens.defocus` assumption gains `convolution: "runs"` whenever the applied kernel is above 64 sites.
  - **The display view's lens signal with a large disc.** #563's lens signal read only the combined kernels, so with #564 a lens view above 64 sites would have rendered without the blur. It now applies the disc by runs to each channel's in-focus signal through the lens, as the rectilinear view does. With radial distortion, vignetting and a disc of radius 179, every site matches the capture's image-space provider within 1e-9 relative, and `gpu: "auto"` falls back to the labelled CPU reference.
  - **Fixed tiles and lens profiles.** #564's fixed 64-site tiles in the image-space provider mapped lattice points up to a tile beyond the reach #548 checks, which threw with a distortion profile sized to that reach. Points beyond the reach (which feed no queried value) are now set to 0 and never mapped, and so are the lens signal's in-focus tiles. Every queried value is the same sum; only the prefix sums' rounding can change, within the run path's stated accuracy. These requests are new in 2.17.0, so no 2.16.0 bytes are involved.
  - **`resolveGenericLens` profiles reach past the corner (app report).** Its distortion and vignetting profiles stopped at the half-diagonal (21.633 mm on full frame), while the display view and the capture read slightly beyond the outer site centres (21.637 mm), so `simulateDisplayView` and `simulateCapture` refused even PV 50 1.8 with its own profiles. They now reach 1.25 of the half-diagonal (the distortion's range is widened for barrel lenses, whose image points come from farther out). The coefficients are unchanged, so every value inside the frame is too; every lens stays valid there (vignetting E > 0, distortion monotonic; tested for all 30). `createGenericLensCorrectionProfile` keeps its own 1.05.
  - **The catalogue and bokeh.** `lens.catalogue` with `blades`, `sphericalAberration` or `catsEye` is refused by name; before, the options were validated and then dropped. The catalogue's combined defocus limit of 16 sites stays as built.
  - **The app's bundle (app report).** Built against this release, the app's total JavaScript grows from 498.6 KiB (2.15.0) to 521,974 B (2.16.0) and 546,366 B gzip (2.17.0), against its 512,000 B budget. An engine bundle of exactly the app's worker imports grows the same: 311,439 → 323,428 → 347,775 B gzip over all chunks. Tree-shaking works: unused root exports such as `calculateDefocusBokehKernel` are absent. The growth is the new options' code, which `simulateCapture` and `prepareDisplayView` reach at run time. The capture worker chunk's +65 KB is mostly about 60 KB of existing modules (the display-view GPU host, text metadata, pixel limits) that the bundler now places in the worker's entry chunk instead of three chunks of their own, so they are not new bytes. `test/capture-bundle.test.ts` now checks that shape against its measured total (348,000 B gzip), so growth shows in the engine first.
  - **Tests:** `test/defocus-integration-2-17.test.ts`; the bokeh limit tests updated for the 512-site cap and the new messages.

## 2.16.0 — published November 7, 2026

A minor release of five issues: the display view's highlight count (#533), a development exposure push (#556), sharpening and diffraction correction (#552), `lens.defocus` with projection, distortion, vignetting and camera rotation (#548), and docs (#400). Captures, RAW codes, files and assumptions are the same as 2.15.0 for every request that 2.15.0 renders and that uses none of the new options; the display view's result gains one diagnostic.
- **New:** `DisplayViewResult.diagnostics.highlight` (#533); `output.exposureCompensationStops` (#556); `output.sharpening` and `output.diffractionCorrection` (#552); out-of-focus `lens.defocus` with `lens.projection`, `lens.distortion`, `lens.vignetting` or camera rotation under a global shutter, in image space (#548).
- **Docs:** 2.15.0 recorded as published; display-view cost rows re-measured (#400).
- **Root exports:** 5 new, 1,805 → 1,810 (runtime exports 613 → 614): the type `DisplayViewHighlightDiagnostics` (#533); `NATIVE_RAW_DEVELOPMENT_EXPOSURE_RANGE_STOPS` (#556); the types `SimulateCaptureSharpening`, `SimulateCaptureDiffractionCorrection` and `SimulateCaptureDetailDiagnostics` (#552). #548 adds none.
- **Why minor:** new root exports and new opt-in options; requests that 2.15.0 refused (#548) now render. Nothing is removed or changed incompatibly, and no default changes.
- **GPU:** #533 changes `src/gpu` (the display view's Speed and Quality kernels); the hardware gates passed on an Apple M5 Pro (docs/WEBGPU_DEVICES.md, docs/RELEASE_2_16_0.md).

- **New: the display view reports its highlight count (#533, for Photivra/apps#158, #223 and #240).** `simulateDisplayView` and `prepareDisplayView(...).render` return `diagnostics.highlight: { saturatedPixelCount, statistic: "expected-value" }`: the real capture's saturated output pixels (at least one clipped contributing RAW site) in the rendered region. `simulateCapture` counts these on its one noise sample as `diagnostics.highlight.saturatedPixelCount`. Until now an app could only show the count of a small quick capture.
  - **Definition:** the expected value over the noise, Σ_j w_j·(1 − Π_k (1 − p_k)). j runs over the region's real pixels, with w_j the part of each inside the region. p_k is the probability that a site pixel j's demosaic reads is at or above the white level, under the view's own site model (normal, with exact expected electrons and shot, dark, read and ADC noise). It is estimated like the expected value (exact area mean, or stratified), so it is a real number. It equals the capture's count exactly where every site is more than 8.5 σ from white. With AHD it counts the 25–29 sites the view's candidates read, not the capture's full 7 × 7 square: an approximation that can be lower at clipped corners and specks (docs/DISPLAY_VIEW.md, "Highlight count").
  - **Additive over parts:** a display pixel's share is the same in every region, so the counts of regions that tile a view sum to the whole view's.
  - **No change to the view:** samples, expected values, noise, every other diagnostic and the assumptions are unchanged. The hash locks of `test/display-view.test.ts`, `display-view-pixel-memo.test.ts` and `display-view-speed-material.test.ts` leave the new field out and keep their recorded hashes.
  - **GPU (`src/gpu`):** the Speed and Quality kernels mark each site certainly unclipped, certainly clipped (beyond twice the reference's 8.5 σ after their error bounds) or undecided. They return a bit per real pixel that is certainly saturated, and flag a display pixel with an undecided real pixel. The host forms the count with the reference's arithmetic and takes an undecided pixel's count from a one-pixel reference render; that pixel's samples stay the GPU's. The count is therefore the reference's bit for bit and `diagnosticsExact` stays true. The run-time self-checks now also compare the count. The flag output grows from one to three words per display pixel (Speed band: 48 → 56 bytes per display pixel).
  - **Cost:** on the app request (Apple M5 Pro, Node 24.19.0, load average about 6), part medians were 38–41 ms against 2.15.0's 39 ms (Speed) and 74–79 ms against 74–78 ms (Quality). The extrapolated whole view was 0–4 % slower.
  - **Tests:** `test/display-view-highlight.test.ts`: the capture's count reproduced exactly (bilinear and AHD, three exact views); the mean of 8 noise seeds near white; additivity per display pixel and over regions; a prepared view; the GPU float32 emulation (Speed and Quality, decided and undecided pixels) against the reference bit for bit.
  - **API:** one new root export, the type `DisplayViewHighlightDiagnostics`; `DisplayViewResult.diagnostics` gains `highlight`. Nothing is removed or changed.
- **Docs (#400):**
  - 2.15.0 recorded as published (`README.md`, `SECURITY.md`, `docs/DEVELOPERS.md`, its record, this changelog).
  - App-request display-view rows re-measured on 2.15.0 (docs/DISPLAY_VIEW.md, "A device-pixel view rendered in parts"; docs/QUICK_START.md, "Cost").
  - A stale "no GPU display-view renderer exists yet" removed from docs/USAGE.md.
- **New: development exposure push, `output.exposureCompensationStops` (#556).** Underexpose, then brighten the same RAW in development, like a raw editor's exposure slider, so dynamic range, read noise and bit depth become visible in recovered shadows (for the app's "Brighten in development" control).
  - **Model:** a linear gain 2^stops, −2 to +5 stops (whole or fractional), on each site's black-subtracted, white-normalized value (code − black)/(white − black), before demosaic, white balance, the highlight mode, colour, the tone curve and encoding. No photons are added: raised shadows show the RAW's own shot, dark and read noise and its ADC quantization, scaled by the gain. A site pushed to or past white clips at white and counts in `diagnostics.highlight.saturatedPixelCount`; `highlightMode: "reconstruct"` rolls it off. The SDR profile's `renderingExposureEv` is a different, post-clip scale and stays 0.
  - **Where:** the developed samples (`image.samples`, also with format `"dng"`), JPEG, PNG (every encoding), bilinear and AHD, `simulateIdealReference` and `simulateDisplayView` (its per-site readout moments are scaled by G and G²) honour it. The RAW codes, `result.raw` and the DNG stay the unmodified RAW; `output.whiteBalance: "auto"` is measured on the unpushed RAW.
  - **Reported** in the assumption `output.exposureCompensationStops` (`{ stops, gain, appliedTo, dng }`) when the option is given. A non-zero push is carried in `request.development` and replayed by `createNativeRawDevelopmentTask`, which gains the same optional `exposureCompensationStops`. The WebGPU accelerator's `developNativeRaw` rejects a non-zero push with `unsupported-on-backend`.
  - **Tests** (`test/simulate-capture-exposure-push.test.ts`): a +3-stop push of a 3-stop underexposure matches the normal exposure's mean within noise (0.4 % here, with about √8 times its noise) and keeps the underexposed RAW codes; after a +5-stop push of a 5-stop underexposure, a sensor with 20 e⁻ read noise is noisier than one with 1 e⁻; a pushed noise-free gradient shows 12-bit quantization plateaus and none at 14 or 16 bits; pushed highlights clip, and reconstruct rolls them off; JPEG, PNG (sRGB and Display P3), AHD, the DNG format's samples, the ideal reference and the display view are brighter by the gain, while the DNG bytes are unchanged; validation in the facade and the development task.
  - **Compatibility:** one new root export, `NATIVE_RAW_DEVELOPMENT_EXPOSURE_RANGE_STOPS` (`{ minimum: -2, maximum: 5 }`); `NativeRawDevelopmentInput` and the facade's `output` gain an optional field. Without the option (or with 0), captures, RAW codes, files, requests and assumptions are byte-identical. Docs: `docs/QUICK_START.md` ("Development exposure push"), `docs/USAGE.md`, `docs/DISPLAY_VIEW.md`, `docs/WEBGPU.md`; API reference regenerated.
- **New: sharpening and diffraction correction, with honest trade-offs (#552).** Two opt-in development stages of `simulateCapture`, off by default, for the app's per-correction toggles (on for the JPEG, off in the DNG).
  - **`output.diffractionCorrection`** `{ wavelengthNm?, regularization?, maximumGain?, kernelRadiusPixels? }`, which needs `lens.diffraction`: a bounded, regularized deconvolution of the developed linear colour with the diffraction OTF of the ideal circular pupil at the capture's working f-number, H(s) = (2/π)(acos s − s√(1 − s²)), s = f/f_c, f_c = 1/(λ·N_w) (MIT OCW 2.71). The gain min(maximumGain, H(1 + α)/(H² + α)) is Wiener deconvolution with a constant noise-to-signal ratio α, built as a tapered (2R + 1)² filter with unit DC gain; its response is measured and reported. Defaults: 550 nm, α = 0.01, gain bound 4, R = the Airy third dark ring (1–16 pixels). Frequencies beyond the cut-off never reached the sensor and stay lost: the design gain there is 0, and the assumption says `recoversBeyondCutoff: false`.
  - **`output.sharpening`** `{ radiusPixels?, amount?, threshold? }`: an unsharp mask y = x + amount·(x − G_σ∗x) where |x − G_σ∗x| ≥ threshold (as in GIMP and ImageMagick), per channel on the sRGB-encoded values after the tone curve and gamut handling, before quantization. Defaults: σ = 1 pixel, amount 0.5, threshold 0. sRGB output only.
  - **Order** (the `output.developmentOrder` assumption): demosaic → colour and white balance → diffraction correction → rendering exposure and tone curve → gamut and transfer → unsharp mask → quantization. With a development exposure push (#556) the order starts with it, on the RAW.
  - **Reported** in the `output.diffractionCorrection` and `output.sharpening` assumptions (settings, defaults used, cut-off, measured filter response), in `diagnostics.detail` (ringing below black and above white; sharpened, held and clipped samples; the largest halo increase and decrease) and in `diagnostics.options`.
  - **Limits:** neither combines with `output.region`; neither is offered by `simulateDisplayView` or `simulateIdealReference`. Both hold the whole developed image, as AHD does. The DNG is never modified: with both stages a DNG request writes the same DNG bytes.
  - **Trade-off tests** (`test/lens-correction-tradeoffs.test.ts`, `test/development-detail.test.ts`; numbers in docs/DIGITAL_OPTICS_FOUNDATION.md): distortion correction stretches the corners, so a 0.25 cycle/pixel source grating lands at 0.186 cycles per output pixel in the corner (0.250 at the centre) with lower modulation; vignetting correction raises corner noise by the gain (×1.29 over the corner patch) and leaves the SNR unchanged; lateral CA correction registers the edges (to 0.005 px) but red and blue stay 1.8–2.2 px wider than green (longitudinal CA); sharpening overshoots and undershoots a step by 0.367·amount·h at σ = 1.5, as predicted; diffraction correction leaves a grating beyond the cut-off at exactly zero and restores one at 0.55·f_c only from 0.34 to 0.82 of its contrast.
  - **Compatibility:** 3 new root type exports (`SimulateCaptureSharpening`, `SimulateCaptureDiffractionCorrection`, `SimulateCaptureDetailDiagnostics`); `SIMULATE_CAPTURE_COST_OPTIONS` gains `output.diffractionCorrection` and `output.sharpening`; `diagnostics.detail` is new and present only when a stage ran. Requests without the two options give the same captures, RAW codes, files and assumptions. No version bump here.
- **`lens.defocus` out of focus with `lens.projection`, `lens.distortion`, `lens.vignetting` or camera rotation (#548, for Photivra/apps#252, Photivra/apps#230, #549 and #553).** Until now `simulateCapture` refused these combinations, because the defocus disc ran as an object-space convolution on the plane lattice the sites see, and each of these options moves the sites' scene points off that lattice (or, for vignetting, gives each point its own radiance-to-irradiance factor).
  - **Now supported, in image space:** for each spectral node (and, with rotation, each temporal midpoint, in that instant's camera frame) the sensor-plane irradiance before any PSF is formed on the sensor's site lattice through the inverse distortion, the declared projection, the rotation and the field factor (vignetting × distortion area factor), convolved with the disc, and each site query is answered with the result divided by the queried point's field factor (`src/facade/defocus-image-space-provider.ts`). It is the environment PSF quadrature with the disc as a sampled PSF, summed in another order. With `lens.diffraction`, each node's diffraction kernel convolved with the disc is the kernel.
  - **Decisions per combination:** vignetting: supported, no approximation beyond the disc (field throughput applied where the light enters, before the blur, as for any environment PSF; no commutation error). Projection and distortion: supported; the disc has the same diameter at every field point, centred on each chief ray (exact for the rectilinear distortion-free thin lens), and the `lens.defocus` assumption records `fieldVariation` bounds for the request (`distortionMaximumLocalScaleDeviation`, `projectionMaximumDiameterChangeSites`). Camera rotation with a global shutter: supported, per temporal midpoint; `rotationMaximumDiameterChangeSites` bounds the tilt of the plane under pitch and yaw (0 for roll). Still refused, each with a message that says why: rotation with `motion.shutter: "rolling"` (every row has its own instants), and a vignetting or distortion profile that does not reach the frame's corners plus the kernel radius. `lens.pupilSampling` stays refused with projection and distortion (a traced reference needs the 3D ray provider, #358). `simulateDisplayView` and `prepareDisplayView` refuse projection, distortion, vignetting and rotation in any focus, as before, so they share no #548 refusal and do not change.
  - **Accuracy:** RAW codes equal those of the same request with the disc passed as `lens.psf` (the per-tap environment quadrature), for each combination, all together, and with `lens.diffraction`; expected electrons agree to 1e-12 per site. The identity mapping (`lens.projection: "rectilinear"`) gives the object-space path's RAW. Against a fine-grid oracle (the disc sampled 5 times finer, 3 times with the 4 × 4 box), the lattice-sampling error is that of the rectilinear capture: on a 16 × 12 slanted edge with a 5.95-site disc, max / RMS relative difference in expected electrons 0.110 / 0.026 (point) and 0.032 / 0.006 (4 × 4 box) for the rectilinear capture, vignetting, a fisheye and radial distortion alike, and lower with rotation (0.069 / 0.016 and 0.017 / 0.003). The field-variation bounds on the app's full frame (50 mm f/2.8, focus 1 m, a 5.0-site disc): equisolid fisheye 0.43 sites, radial k1 −0.1 a local scale 0.28 off 1 at the corners, typical shake rotation 8e-4 sites.
  - **Performance** (app defaults: Speed preset, 384 × 256 whole frame at 93.75 µm with the 2 × 2 box, Siemens star, 50 mm f/2.8, subject 2 m, focus 1 m, disc 5.0 sites, R 3; Apple M5 Pro, Node.js 24.19.0, medians of 3 on a shared machine): vignetting 1.0 s in focus, 1.6 s out of focus (R 3) and 1.7 s (R 6); rotation 2.1–3.3 s in focus, 7.5–8.8 s (R 3) and 6.5 s (R 6); fisheye 11 s, 15–19 s; radial distortion 18–21 s, 19–20 s; all four together 94–97 s, 101–124 s. Out of focus without these options stays on the object-space path (0.05–0.07 s). Table in docs/QUICK_START.md ("Optics"). Without rotation and lens mapping, and with rotation, the lean executor reads the image-space values by lattice key (`InternalRadianceAccess.keyOfDirection` now takes the request time; internal).
  - **API:** `request.diffraction.execution` gains `"image-space-convolution"`; the `lens.defocus` assumption gains `execution: "image-space-convolution"`, `imageSpaceOptions` and `fieldVariation`. No new root export. Every request that 2.15.0 renders gives the same RAW codes, files and assumptions (in focus, and out of focus without these options).
  - **Tests:** `test/simulate-capture-defocus-optics.test.ts` (each combination against the environment quadrature, 1e-12 per site, diffraction, identity mapping, in focus byte-identical, bounds, refusals, regions with the Quality filters); `test/simulate-capture-defocus-render.test.ts` updated. Docs: `docs/QUICK_START.md` ("Optics", "Modelling choices").

- **Integration of #556 with #552 and #548 (this release).** With `output.sharpening` or `output.diffractionCorrection` the capture develops through `developLinearSrgb` (the native development's own linear operator) instead of `createNativeRawDevelopmentTask`; the exposure push applies on both paths, on the black-subtracted, white-normalized RAW, so pushed sites clip at white before the diffraction correction. `output.developmentOrder` lists `"development exposure push (RAW)"` first when a push is given.
  - **Tests** (`test/development-detail-integration.test.ts`): a +2-stop push with an unsharp mask that changes nothing is byte-identical to the push alone (the two paths); a +2-stop push of a quarter exposure (1/32 s), sharpened and diffraction-corrected, matches the full exposure (1/8 s) column by column within noise, with the same clipped highlight (saturated counts within 5 %) and the unclipped quarter-exposure RAW; image-space `lens.defocus` (vignetting, distortion and diffraction) with each of `output.exposureCompensationStops`, `output.sharpening` and `output.diffractionCorrection`, and all three: the RAW is unchanged, the push doubles linear light per sample at +1 stop, the mask adds halos, the correction raises contrast and reports that defocus is not inverted.

## 2.15.0 — published November 7, 2026

A minor release: `lens.diffraction` at every spectral step (a fix for the app's color chart), and the defocus size limit with a pre-check as root exports (#532, #560). Captures, RAW codes, files and assumptions are the same as 2.14.1 for every request that 2.14.1 renders.
- **Fixed:** `lens.diffraction` with `sensor.spectralStepNanometers` under 6.25 nm, for example the color chart at the recommended 5 nm.
- **New:** `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES` and `calculateDefocusDiscKernelRadius` (#532).
- **Why minor:** 4 new root exports, and two public limits that accept more input (64 → 400 wavelengths). Nothing is removed and no default changes.

- **Fixed: `lens.diffraction` at every spectral step (owner report from the app, 2026-11-06).** The color chart with diffraction failed with "wavelengthsNm must list 1 to 64 wavelengths." The app renders the `color-patches` chart at `sensor.spectralStepNanometers: 5`, as docs/COLOR_PATCHES.md recommends for color work. That step gives the sensor quadrature 80 spectral nodes over 380–780 nm, and `lens.diffraction` builds one Airy kernel per node with `createDiffractionLimitedPsfProfile`, which took at most 64. So every step under 6.25 nm failed with diffraction, on every scene, in `simulateCapture`, `simulateDisplayView`, `prepareDisplayView` and `simulateIdealReference`.
  - **Fix, exact:** `DIFFRACTION_LIMITED_PSF_PROFILE_LIMITS.maximumWavelengths` and `LENS_PSF_CONVOLUTION_KERNELS_MAXIMUM_WAVELENGTHS` are now 400, the node count of the finest allowed step (1 nm). Each node keeps its own kernel at its own wavelength: no kernel is shared, banded or interpolated, and each equals a one-wavelength profile's kernel bit for bit. The refusal messages now state the limit ("… 1 to 400 wavelengths.").
  - **Cost made linear in the node count:** every node's site kernel used to clone and parse the whole profile, O(N²). Now one private clone, parsed once, serves a request's nodes, with the same kernels. At radius 32 that took 80 nodes from 5.1 s to 0.12 s and 400 from 124 s to 1.4 s. The Airy cell-table cache holds 800 tables (was 256), and the capture's profile cache is also limited to the kernel values it could hold before.
  - **Measured** (Apple M5 Pro, Node.js 24.19.0): a 4000 × 2666 color chart capture at 6 µm and f/16 takes 3.9 s without diffraction. With diffraction it takes 4.4 s at 20 nm, 4.3 s at 5 nm (heap 146 MiB against 128 MiB) and 4.5 s at 1 nm (218 MiB). The worst case, `kernelRadiusSamples: 32` at 1 nm on 1200 × 800, takes 35.9 s and 675 MiB. The full table is in docs/PSF_FOUNDATION.md, "Spectral nodes (2.15.0)"; also see docs/QUICK_START.md ("Optics") and docs/COLOR_PATCHES.md.
  - **Tests** (`test/diffraction-spectral-grid.test.ts`): the reproduction through all four entry points; node counts from 1 nm to 100 nm; kernels against one-wavelength profiles; every chart preset and both caller scene kinds at 1 nm and 5 nm on the tabulated and per-site paths; every option that changes how diffraction runs; the display view's GPU Quality kernels (float32 emulation) at 80 nodes; the limits.
  - **Compatibility:** no new export. Two public limits accept more input (64 → 400). Requests that 2.14.1 renders give the same values, because the kernels are bit-identical and only the cache sizes changed.

- **The defocus size limit and a pre-check are root exports (#532, for Photivra/apps#154 and Photivra/apps#157).** `lens.defocus: { model: "geometric-disc" }` refuses a disc whose kernel radius is over 64 sites (129 sites across), for example 50 mm f/1.4 focused at 1 m on a plane at 2 m with 6 µm pixels. A caller can now check a request before rendering it, instead of reading the refusal afterwards.
  - **API:** `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES` (64) and `calculateDefocusDiscKernelRadius({ focalLengthMm, aperture, focusDistanceM, subjectDistanceM, pixelPitchMicrometers })`, which returns a `CalculationResult` (model `defocus-disc-kernel-radius` 1.0.0) with `diameterMicrometers`, `diameterSites`, `kernelRadiusSites` (0 in focus), `maximumKernelRadiusSites`, `maximumDiameterSites` (129), `withinLimit` and `excessKernelRadiusSites`. Pure: no kernel is built and nothing is rendered.
  - **Same rule as the renderer:** it calls the capture's own disc resolution (`resolveDefocusDisc`, from `calculateDefocusCircle` 1.1.0) and the same limit test as `requireDefocusDiscKernelRadius`, which `simulateCapture`, `simulateDisplayView`, `prepareDisplayView` and `simulateIdealReference` run. Pass the f-number the capture uses (in an automatic mode, `exposure.settings.fNumber`). The limit is on the disc alone; with `lens.diffraction` the combined kernel has no further limit. The other refusals of `lens.defocus` (rotation, projection, distortion, vignetting, pupil sampling, a caller PSF) are not checked.
  - **Validation:** unknown fields fail with `InvalidConfigurationError`; a missing, non-finite or non-positive input, or a distance inside the focal length, with `InvalidScientificInputError`.
  - **Tests** (`test/defocus-disc-limit.test.ts`): the limit is 64 and a disc of 129 sites is the largest within it; the closed form and the capture's resolved disc; radius 0 in focus and for a disc inside one site; at two adjacent focus distances (bisected to neighbouring doubles), the inside one renders with radius 64 and the outside one (radius 65, 1 over) is refused by `simulateCapture`, `prepareDisplayView` and `simulateIdealReference`; the same disc as a program-mode capture at its resolved f-number; input validation. `test/root-export-input-errors.test.ts` lists it as a strict calculator.
  - **Compatibility:** 4 new root exports (1,805; runtime exports 611 → 613): `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES`, `calculateDefocusDiscKernelRadius` and the types `CalculateDefocusDiscKernelRadiusInput` and `DefocusDiscKernelRadius`. None removed or changed; captures, RAW codes, files, assumptions and error messages are unchanged. Docs: `docs/QUICK_START.md` ("Optics", `lens.defocus`), `docs/USAGE.md` ("Depth of field and defocus"), `docs/AGENT_GUIDE.md`, `llms.txt`; API reference regenerated.

## 2.14.1 — published November 3, 2026

A patch release of docs and legal files only. **No API, behavior or value change from 2.14.0:** `src/` differs only in `ENGINE_API_VERSION` and one source comment, root exports are unchanged (1,801), and captures, RAW codes, files and assumptions are the same.
- **Copyright holder and trademark owner (#543, #545):** `NOTICE` names Shackelford Creative, LLC as the copyright holder (`Copyright 2026 Shackelford Creative, LLC`) and as the owner of the Photivra trade names, trademarks, logos and branding; `README.md` ("Licensing") says the same and gains a **Trademarks** paragraph for the third-party names it mentions (ColorChecker, RAL and others). `CONTRIBUTING.md` and the licence scan's allowed holder follow.
- **Licence audit fixes (#543):** `THIRD_PARTY.md` says that `NOTICE` carries castleCSF's full MIT text (the repository-only `docs/licenses/castleCSF-MIT.txt` is not packed), lists the reference colors reproduced in `docs/COLOR_PATCHES.md` with their sources, names CSS Color 4's licence as the W3C Software and Document License, and gives the pending licence reviews a dated status (#544). `docs/COLOR_PATCHES.md` attributes its reference-color column per source. The castleCSF adapter's header comment (`src/output/print-contrast-reference.ts`) now points to `NOTICE`; the emitted code is unchanged.
- **Packaged files that change:** `NOTICE`, `README.md`, `THIRD_PARTY.md`, `CHANGELOG.md`, `SECURITY.md`, `CITATION.cff`, the version fields and the generated reference's version, and that one comment in `dist/output/print-contrast-reference.*`.

## 2.14.0 — published November 1, 2026

A minor release for the app's Beta: color test charts from the engine's own spectra (#537, with Photivra names, codes and reasons, #542), grey-card (incident) exposure (#538), third-stop ISO and shutter grids (#541) and a smaller package (#540). Captures, RAW codes, files and assumptions are the same as 2.13.0 for every request that uses none of the new patches, `exposure.metering: "grey-card"`, third-stop ISOs or `exposure.autoIso.isoSteps`.
- **New:** built-in Photivra color patches: the `color-patches` chart preset, the chart reflectance `{ kind: "color-patch", patchId }`, `getColorPatchSet()`, `evaluateColorPatchReflectance()`, each patch with a short code, a name and a reason (#537, #542). `exposure.greyCardDeviationStops` and `exposure.metering: "scene-average" | "grey-card"` (#538). Third-stop ISO settings on the generic tier bodies (presets 2.1.0), `exposure.autoIso.isoSteps`, and `GENERIC_THIRD_STOP_SHUTTER_SECONDS` (#541).
- **Changed:** the published shader text is minified and module-level frozen tables are `/* @__PURE__ */`, so the app's bundle is 6.6 KiB gzip smaller with the same GPU results (#540).
- **Compatibility:** 21 new root exports (1,801; runtime exports 600 → 611), none removed or changed:
  - color patches, 14: 6 runtime exports (`COLOR_PATCH_SET_ID`, `COLOR_PATCH_SET_VERSION`, `COLOR_PATCH_IDS`, `COLOR_PATCH_WAVELENGTH_RANGE_NANOMETERS`, `getColorPatchSet`, `evaluateColorPatchReflectance`) and 8 types (`ColorPatch`, `ColorPatchId`, `ColorPatchGroup`, `ColorPatchSet`, `ColorPatchSpectralTerm`, `EvaluateColorPatchReflectanceInput`, `ColorPatchReflectance`, `ColorPatchesChartScene`);
  - grey card, 2: `SIMULATE_CAPTURE_METERING_MODES` and the type `SimulateCaptureMetering`;
  - third-stop grids, 5: `GENERIC_THIRD_STOP_ISO_SETTINGS`, `GENERIC_THIRD_STOP_SHUTTER_SECONDS`, `GENERIC_WHOLE_STOP_ISO_SETTINGS`, `GENERIC_EQUIPMENT_TIER_PRESET_VERSIONS` and the type `GenericTierPresetVersion`.
  - `ChartReflectance` and `ChartElementScene` gain a member; `CHART_SCENE_PRESETS` and `CHART_SCENE_DEFAULTS` gain `color-patches`; the capture's and the display view's `exposure` gain `greyCardDeviationStops` and `metering`; the Auto ISO report gains `isoSteps` when it is given.
  - `GENERIC_EQUIPMENT_TIER_PRESET_VERSION` is now `"2.1.0"`; `"2.0.0"` still resolves, unchanged. Captures by tier id report preset and profile version 2.1.0, and their request records list a readout regime per third-stop ISO.
  - No default changed: the meter stays `"scene-average"`, Auto ISO stays in whole stops, and a scalar reflectance is a flat grey as before.

### Added

- **Color patches designed by Photivra (docs/COLOR_PATCHES.md).** 30 reflectance spectra in six groups: a six-step flat neutral ramp from white (90.1 %) to black (3.5 %); red, yellow, green, cyan, blue and magenta, each strong and soft; four skin tones; sky blue, leaf green, brick red, sand, teal and lilac; a deep orange and a deep violet near the sRGB gamut edge. Each has a stable id, a stable short code (`PV-N1`…`PV-N6`, `PV-S1`…, `PV-T1`…, `PV-P1`…`PV-P4`, `PV-M1`…, `PV-G1`, `PV-G2`), an original Photivra name in US English ("Studio Gray 4", "Darkroom Red", "Midday Sky") and one sentence on why it is on the chart, all published in a table in docs/COLOR_PATCHES.md.
  - **Distinct from third-party colors (owner request, 2026-11-01):** no published hex equals, and no colored patch is within ΔE00 2.0 (CIEDE2000, D65) of, a CSS named color, a published ColorChecker Classic sRGB or CIELAB value, a RAL Classic approximate sRGB value or one of 10,386 brand colors from Simple Icons; neutrals, flat by definition, only avoid equal hexes (they stay within ΔE00 0.35 of the ColorChecker's neutral ramp). `scripts/check-color-patch-distinctness.mjs` downloads the pinned sources, checks their SHA-256 and discards them; no third-party color data is committed. Thirteen colors of the first design were nudged and their spectra refit: five neutrals by 0.001–0.004 in reflectance and eight colors by ΔE00 0.56–4.04 (the strong red 3.53 and the deep orange 4.04 most); Pantone was not checked (proprietary). The names do not reuse ColorChecker, CSS or RAL names.
  - **Spectra:** R(λ) = min(1, max(0, b + Σ aₖφₖ(λ))) on 360–830 nm, with Gaussian bumps exp(−½((λ − μ)/σ)²) and logistic steps 1/(1 + exp(−(λ − λ₀)/s)). Photivra fitted the parameters once to its own target colors and rounded them; the rounded values are the definition and are published in full. Every spectrum lies in [0.03, 0.901], so the clamp never acts; no fluorescence. No ColorChecker, IT8 or other commercial target's patch data, names, order, layout or measured spectra are used.
  - **API:** `{ kind: "color-patch", patchId }` is accepted wherever a chart takes a reflectance spectrum (`uniform`, `patches`, material scenes and material layers). The `color-patches` preset draws a list of patches (default: all 30, six per row) as `patches` does, with `columns`, `gapFraction` and `backgroundReflectance`; its parameters name the set and its version, and its spectra enter the scene digest. `getColorPatchSet()` returns the frozen set (ids, codes, names, groups, reasons, parameters, reference values); `evaluateColorPatchReflectance()` evaluates one spectrum (approximation, model `photivra-color-patch-spectrum` 1.0.0). Invalid ids, fields and values fail with `InvalidConfigurationError`, wavelengths outside 360–830 nm with `InvalidScientificInputError`.
  - **Reference colorimetry:** each patch's CIELAB under CIE D65 with the CIE 1931 2° observer (CIE tables, 1 nm, 360–830 nm) and its 8-bit sRGB. All 30 are inside sRGB; the gamut-edge patches' smallest linear components are 0.0105 and 0.0133. `scripts/compute-color-patch-reference.mjs` recomputes them from the CIE tables, which it downloads, checks by SHA-256 and deletes (nothing from them is stored), and with `--render` renders the chart under D65: maximum ΔE00 0.19 at 1 nm and 0.24 at 5 nm against the published values.
  - **Display view:** it evaluates the patches of chart presets with the portable exponential, so those values have the same bits in every JavaScript engine; captures use `Math.exp`.
  - **Cost:** a 600 × 500 capture of the chart costs the same as a neutral 30-patch chart (95–101 ms against 93–95 ms, one machine). The patch table adds about 9,800 B minified (about 4,100 B gzip, 3,285 B and 1,420 B of it the codes, names and reasons) to a capture-only bundle; the display view's addition is unchanged.
  - **Tests:** `test/color-patches.test.ts`:
    - the set contract, frozen records and the documented groups; codes numbered per group, names in one style and in US English, one-sentence reasons, no ColorChecker patch names;
    - the formula against the published terms on a 0.25 nm grid, and the unused clamp;
    - the neutral L* against 116·R^(1/3) − 16, the published hex against the published CIELAB, and the published hue order and skin lightness order;
    - 35 invalid reflectances, charts and inputs;
    - `color-patches` renders exactly what `patches` with the same reflectances renders, and a material scene what a uniform chart renders;
    - neutral after white balance under the 6500 K Planckian and illuminant A (ideal reference and a noisy capture);
    - hue order red, yellow, green, cyan, blue, magenta for the strong and the soft patches, lower chroma for the soft ones, skin tones by lightness;
    - CIELAB rendered under the 6500 K Planckian within ΔE00 1.35 of the published D65 values (measured 1.12, mean 0.39);
    - the display view;
    - bit-identical renders of existing charts against digests recorded with 2.13.0.
- **Incident (grey-card) exposure deviation.** `exposure.greyCardDeviationStops` = log₂(L_ref(N, t, S)/(0.18·E/π)), with L_ref = 10·N²/(0.65·t·S) the luminance that the settings expose at the CIPA DC-004-2020 standard output sensitivity reference exposure H = 10/S (§3.2; camera equation §5.5 (4), the same constants as `standardExposureDeviationStops` and `SIMULATE_CAPTURE_DEFAULT_ILLUMINANCE_LUX`), and 0.18·E/π the luminance of an 18 % Lambertian grey card under the request's illuminance E. Positive is darker (under), as for the metered deviation. It reads the light falling on the scene, as a grey card or a hand-held incident meter does, so it does not depend on the scene's reflectances: a white chart, which makes the scene meter read bright, leaves it unchanged. `null` for a `radiance-function` scene (its radiance ignores the illuminance).
  - **Exposure modes unchanged:** aperture priority, shutter priority and program still meter the scene with the body's zone meter; the new field only reports where their exposure sits against the grey card (docs/QUICK_START.md, "Exposure"). On the app's round 4 All-in-one chart (90 % white paper) at the default illuminance they expose 1.78 stops darker than the grey card.
  - **Tests:** `test/exposure-grey-card.test.ts`:
    - exactly 0 at the defaults, in the capture and the display view;
    - one stop per stop of shutter, aperture and ISO and per doubling of the illuminance (to 1e-12 stops), and the closed form at marked settings;
    - the same value for four scenes of different reflectances and for a fixed-size chart with a dark surround, while the metered deviation differs;
    - in aperture priority on a 90 % white field it exceeds the metered deviation by log₂(0.9/0.18);
    - shutter priority and program with Auto ISO follow the closed form of the settings used;
    - null for a radiance scene, 0 for a black scene at the defaults.

- **Grey-card metering (`exposure.metering`).** `"scene-average"` (default) keeps the body's 16 × 16-zone scene meter. `"grey-card"` gives every meter zone the luminance 0.18·E/π of an 18 % Lambertian grey card under the request's illuminance, so aperture priority, shutter priority and program, with a fixed ISO or Auto ISO, choose settings with `greyCardDeviationStops` = 0 whatever the scene's reflectances; only the mode's own steps and limits remain (whole-stop Auto ISO: at most half a stop, equal to the Auto ISO report's `residualStops`; the lens's f/4 or the shutter range when the light is beyond them). The result reports `exposure.metering`; with `"grey-card"` an assumption `exposure.meteringSource` gives the card's luminance. A `radiance-function` scene is refused with grey-card metering. Unknown values fail with `InvalidConfigurationError`. The scene-luminance fields keep describing the scene.
  - **Tests** (`test/exposure-grey-card.test.ts`): the default is scene-average and an explicit `"scene-average"` gives the same bytes, settings and assumptions; unknown values and a radiance scene are refused; each automatic mode lands within 1e-6 stops of 0 at two illuminances, and compensation moves it by exactly the compensation; settings do not depend on the scene's reflectances; with Auto ISO in all four modes the deviation equals the report's `residualStops` (to 1e-9), within half a stop for `iso-grid-quantization`, and an `iso-maximum` limit is reported as such; the display view and the ideal reference resolve the same settings.

    Images, RAW codes, every other exposure field, the assumptions and the scene digests are identical to 2.13.0 for manual, aperture-priority, program Auto ISO and shutter-priority captures and a display view (compared by SHA-256 between the two builds; every hash lock holds).

- **Third-stop exposure grids (owner's round 5, item 8).** The app's dials step in thirds.
  - **ISO:** the generic tier presets 2.1.0 (`GENERIC_EQUIPMENT_TIER_PRESET_VERSION`) take third-stop ISO settings, `GENERIC_THIRD_STOP_ISO_SETTINGS` = 100, 125, 160, 200 … 25 600 (the rounded values of 100·2^(k/3), each within 2 %), up to each body's maximum (Consumer 6400, Prosumer 12 800, Professional 25 600), each with its own readout regime from the same gain model. Preset 2.0.0 is kept exactly (manifest pin unchanged) and still resolves; `GENERIC_EQUIPMENT_TIER_PRESET_VERSIONS` = `["2.0.0", "2.1.0"]`.
  - **Auto ISO keeps whole stops** by default, so its choices are those of 2.13; `exposure.autoIso.isoSteps: "third-stop"` lets it choose every setting (reported as `autoIso.isoSteps` when given). Auto ISO limits must lie on the grid it uses.
  - **Shutter:** `GENERIC_THIRD_STOP_SHUTTER_SECONDS`, the standard third-stop times from 1/8000 s to 30 s (55 values, the rounded values of 2^(k/3) s, each within 7 %). The bodies' shutters stay continuous and take every value as the exact time.
  - **Same output:** whole-stop requests on the tier ids give the same samples, RAW codes, files, settings and assumptions as the 2.0.0 records (`test/third-stop-settings.test.ts`, five requests on each tier), and the 22-result fingerprint is identical in every typed array. The result fields that change are the version identifiers (`provenance.cameraPresetVersion` and `exposure.resolution.capabilityProfiles.{body,lens}ProfileVersion` read 2.1.0) and the request records (`request.environmentRaw`, `request.siteInput(i)`), whose readout profile now lists a regime per third-stop ISO; `test/simulate-capture-integration.test.ts` re-pins those six request digests and none of its sample, code, flag, development or scene digests.
  - **Tests:** `test/third-stop-settings.test.ts`: the series against 100·2^(k/3) and 2^(k/3) s; both catalogs pinned; selections of both versions; ISO 125–320 expose in proportion and are refused on a 2.0.0 record; whole-stop byte identity; Auto ISO whole-stop by default and thirds on request (300 lx: 6400 → 8000); limits on the grid; every shutter time accepted as given.

### Changed

- **Smaller published package (#536).** The app was 2 KiB under its 500 KiB JavaScript budget.
  - **Shader text:** `npm run build` strips comments and indentation from the `/* wgsl */` shader literals (`scripts/minify-wgsl-dist.mjs`, `scripts/lib/wgsl-minify.mjs`), keeping every newline and every line that holds an interpolation, so the WGSL token stream, line numbers and the engine's own shader-text anchors are unchanged; the build fails if any of that changes. Tests and the WebGPU suites run the minified text (`PHOTIVRA_WGSL_MINIFY=0` for the source). docs/WEBGPU.md, "Shipped shader text".
  - **Pure annotations:** 110 module-level `Object.freeze(<literal>)` table constructors are `/* @__PURE__ */`, so bundlers drop unused tables; in-function freezes are untouched.
  - **Measured:** on the app's production build (0.50.0, Vite 8), the GPU session chunk 52,917 → 46,430 B gzip and the app's total JavaScript 500.7 → 494.1 KiB gzip; importing only `SIMULATE_CAPTURE_DEFAULT_ILLUMINANCE_LUX` 1,175 → 457 B gzip.
  - **Same output:** on an Apple M5 Pro, `npm run test:webgpu` passed all 167 tests with the minified and with the source shader text, with identical recorded values (2,911); the CPU suite and every hash lock pass with the minified text. `test/wgsl-minify.test.ts` checks every literal's tokens with an independent tokenizer, the 14 shader-text anchors, and the edge cases.

### Known

- At the default `sensor.spectralStepNanometers` (20 nm) the facade's scene-illuminant white balance is measured on 1 nm nodes while the sensor integrates on 20 nm nodes, which leaves a small neutral cast that depends on the illuminant's spectral detail: white a* 0.17, b* 0.36 under the default 6500 K Planckian, b* −0.17 under illuminant A, and a* −0.74, b* +0.95 under the CIE D65 table as a caller spectrum. With 5 nm nodes it is below 0.03. Unchanged in this release (changing it would change existing captures); docs/COLOR_PATCHES.md recommends 5 nm for color work.

## 2.13.0 — published October 31, 2026

A minor release for the app's Beta camera: Auto ISO with photographer-set limits and an automatic slowest shutter, the illuminance that gives the standard exposure, and root exports for adding text metadata to a file the caller encoded. Captures, RAW codes and files are the same as 2.12.0 for the same request; Quality (AHD) display views change where the scene decides AHD's choice, closer to the capture (#457).
- **New:** `estimateAutoIsoSlowestShutter()` and `exposure.autoIso.slowestPreferredShutterSeconds: "auto"` (#504); `autoIsoLimits` on every Auto ISO resolver and `exposure.autoIso.limits` (#505); `exposure.standardExposureIlluminanceLux`; `addJpegTextMetadata` and `addPngTextMetadata` (#388).
- **Fixed:** the Quality (AHD) display view follows AHD's direction choice (#457).
- **Faster, same output:** diffraction captures (#419); the print JPEG task (#417).
- **Compatibility:** 13 new root exports (1,780), none removed or changed; new optional options and result fields only; no default changed. `ExposureResolutionConstraint` gains two members, `"user-iso-maximum"` and `"user-iso-minimum"`, reported only when the new limits are given.

### Added

- **Auto ISO: an automatic slowest shutter from the lens and the hand's shake, with a faster/slower bias (#504).** New `estimateAutoIsoSlowestShutter()` (approximation, model `camera-shake-blur-budget-slowest-shutter` 1.0.0). It gives the exposure time at which `estimateCameraShakeBlur()`'s stabilized on-axis blur, v·hypot(tan(r·ω_yaw·t), tan(r·ω_pitch·t)) with r = 2^−stops, equals a blur budget (in pixels of a pitch, or a fraction of the image diagonal). Then it applies a whole-stop bias `fasterByStops` (−2 to +2: derived · 2^−bias) and, when `shutterCapability` is given, snaps to the body's shutter grid without ever lengthening the time. One axis uses the closed form t = atan(budget/v)/(r·|ω|); two axes use deterministic bisection. The 1/focal-length reciprocal rule is a rule of thumb and is not used. Makers' manuals for the feature: Sony ISO AUTO Min. SS, Fujifilm ISO Auto setting, Nikon D850 Auto ISO control.
  - **Hand shake, a labelled generic default:** `GENERIC_HANDHELD_ANGULAR_VELOCITY_RAD_PER_SEC` = 4.39 °/s (0.0766 rad/s) on yaw. It is the linear camera-motion rate for an average user holding a 100 g handset with two hands, in F. Xiao, J. Farrell, P. Catrysse, B. Wandell, "Mobile imaging: the big challenge of the small pixel", Proc. SPIE 7250 (2009), §2 (free author copy at web.stanford.edu/~wandell). It comes from the gyroscope measurements of Xiao et al., Proc. SPIE 6502 (2007). It describes a phone, not any camera or photographer, so the estimator takes the profile as an explicit input; the default is only the facade's.
  - **Program + Auto ISO:** `resolveProgramAutoExposureMode` takes an optional `isoControl.slowestPreferredShutter: { slowestPreferredShutterSeconds, afterMaximumIso }` (`ProgramSlowestPreferredShutterPolicy`). The line's shutter is held at or faster than the threshold, with the line's aperture, before the ISO rises. At the Auto ISO maximum (the body's or #505's `autoIsoLimits`), `allow-slower-shutter` lengthens the shutter toward the target but never past the line's own shutter, and `hold-preferred-shutter` keeps it. The result adds `slowestPreferredShutter: { …, applied, afterMaximumIsoFallbackUsed }` only when the option is given. Full Auto does not take it.
  - **`simulateCapture` and the display view:** `exposure.autoIso.slowestPreferredShutterSeconds` accepts `"auto"` in aperture priority and is now optional in program (a number or `"auto"`, with `afterMaximumIso`). `exposure.autoIso.automaticSlowestShutter` sets `fasterByStops` (default 0), `blurBudgetPixels` (default 1), `angularVelocityRadPerSec` (default the generic hand) and `stabilizationStopsEquivalent` (default 0); each default is a `default` assumption, and the derivation is a `model` assumption. The Auto ISO report gains `automaticSlowestShutter` (derived, biased and used times, budget, blur at the used time in pixels) and, in program, `slowestPreferredShutterApplied`.
  - **Unchanged without the options:** every hash lock holds. A numeric slowest shutter in aperture priority and program without the option give the same results and reports as before.
  - **Tests:** `test/auto-iso-slowest-shutter.test.ts`:
    - the closed form, and the shake model's blur at the derived time equals the budget (one and two axes);
    - nine focal lengths give strictly faster thresholds, with 400 mm 8× faster than 50 mm;
    - the thin-lens projection at a focus distance;
    - stabilization lengthens by exactly 2^stops;
    - the bias moves by exact whole stops;
    - the diagonal-fraction budget;
    - the discrete-grid snap and its clamps;
    - no NaN or Infinity across a sweep;
    - 15 invalid inputs fail with domain errors.

    `test/auto-iso-limits.test.ts` adds the program hold: applied and not applied, both after-maximum policies, the fallback stopping at the line's shutter, and invalid holds. `test/simulate-capture-auto-iso.test.ts` adds the facade:
    - aperture priority with `"auto"`;
    - equality with a direct estimator call;
    - focal length and bias;
    - program with a number and with `"auto"`;
    - the display view report;
    - 11 invalid options fail.
  - New root exports (1,780): `estimateAutoIsoSlowestShutter`, `GENERIC_HANDHELD_ANGULAR_VELOCITY_RAD_PER_SEC`, `AUTO_ISO_SLOWEST_SHUTTER_MODEL_VERSION`, `AUTO_ISO_SLOWEST_SHUTTER_MAXIMUM_BIAS_STOPS`, and the types `EstimateAutoIsoSlowestShutterInput`, `AutoIsoSlowestShutterBlurBudget`, `AutoIsoSlowestShutterEstimate`, `ProgramSlowestPreferredShutterPolicy`, `SimulateCaptureAutomaticSlowestShutterOptions` and `SimulateCaptureAutomaticSlowestShutterReport`. Docs: `docs/USAGE.md` ("Automatic slowest shutter (#504)", "Program Auto with Auto ISO: a slowest preferred shutter (#504)"), `docs/QUICK_START.md` ("Auto ISO") and `docs/STABILIZATION.md`.
- **Auto ISO: photographer-set limits, separate from the body's capability (#505).** A new optional policy input `autoIsoLimits: { maximum, minimum? }` (type `AutoIsoLimits`) on every Auto ISO entry point: `resolveManualExposureMode` (`isoControl.autoIsoLimits`), `resolveAperturePriorityAutoIsoExposureMode` (`policy.autoIsoLimits`), `resolveShutterPriorityExposureMode` (`isoControl.policy.autoIsoLimits`), `resolveProgramAutoExposureMode` (`isoControl.autoIsoLimits`) and `resolveFullAutoExposureMode` (`policy.autoIsoLimits`); and `exposure.autoIso.limits` in `simulateCapture`, the display view and the ideal reference, in every mode. Sources, makers' manuals: Nikon D850 Auto ISO control (maximum sensitivity), Fujifilm X-Pro2 ISO Auto setting (default and maximum sensitivity), Panasonic GH5 II (upper and lower Auto ISO limits).
  - **Policy, not capability:** the body's `capabilities.iso.autoIsoMinimum`/`autoIsoMaximum` (else its ISO range) still say what the body allows; the limits narrow that range. Both must be selectable ISOs inside it, `minimum` at most `maximum` (default the body's minimum); otherwise the resolvers fail with `InvalidScientificInputError` (a malformed record with `InvalidConfigurationError`) and `simulateCapture` with `InvalidConfigurationError`. Nothing is clipped. The policies' lowest-selectable-ISO baseline starts at the user's minimum.
  - **Reporting:** `ExposureResolutionConstraint` gains `"user-iso-maximum"` and `"user-iso-minimum"`, reported when the ISO is held at a limit strictly inside the body's range (a limit equal to the body's bound reports the body's `"iso-maximum"`/`"iso-minimum"`). `SimulateCaptureAutoIsoReport` gains the optional `limits: { minimum, maximum }`, the range used; `autoIsoMinimum`/`autoIsoMaximum` stay the body's range. The `exposure.autoIso` assumption records the limits when given.
  - **Unchanged without the input:** no result, sample or hash changes when `autoIsoLimits` / `exposure.autoIso.limits` is absent; every hash lock holds. `exposure.autoIso` is now accepted with `iso: "auto"` in every mode, but `slowestPreferredShutterSeconds` and `afterMaximumIso` stay aperture priority only. A separate flash cap is not included (it belongs with flash-aware exposure).
  - **Tests:** `test/auto-iso-limits.test.ts` (each of the five resolvers stops at the user maximum with `user-iso-maximum` and the exact residual; a maximum equal to the body's reports `iso-maximum` and changes nothing; the user minimum raises the baseline and reports `user-iso-minimum`; aperture priority's `allow-slower-shutter` and `hold-preferred-shutter` give the same settings and residual against a user cap of 800 as against a body capped at 800; limits equal to the body's range give results equal to no limits; out-of-range, off-grid, unordered, non-finite, missing and malformed limits fail in every resolver) and `test/simulate-capture-auto-iso.test.ts` (the facade in manual, aperture priority, shutter priority and program; a capped capture byte-identical to that manual ISO; the display view and ideal reference report the same limits; ten invalid options fail).
  - New root export: the type `AutoIsoLimits` (1,770 root symbols). Docs: `docs/USAGE.md` ("Photographer-set Auto ISO limits (#505)", "Priority modes with Auto ISO") and `docs/QUICK_START.md` ("Auto ISO").
- **The illuminance at which the settings give the standard exposure.** `simulateCapture`'s and the display view's `exposure` gain `standardExposureIlluminanceLux`, next to `standardExposureDeviationStops`: E·L_ref(N, t, S)/L = E·2^Δ, with E the request's `illuminanceLux`, L the metered scene luminance and L_ref = 10·N²/(0.65·t·S) (CIPA DC-004-2020, as for Δ). A chart, reflectance-function or material scene's radiance is reflectance × k(E)·S(λ)/π with k proportional to E, so its metered luminance is proportional to E and the same request at this illuminance meters at Δ = 0. It is `null` for a black scene (L = 0) and for a `radiance-function` scene, whose radiance does not follow the illuminance; it may exceed the 1e7 lux that `illuminanceLux` accepts. No sample, RAW code or other result changes; every hash lock holds.
  - Tests (`test/exposure-standard-illuminance.test.ts`): re-running at the reported illuminance gives |Δ| < 1e-9 stops (≈ 2e-15 measured; the 16 × 16-zone, 5 nm metering quadrature is the same at both illuminances and cancels) for the default request at f/11 (40 612 lux) and a 3200 K Siemens star at 5000 lux (10 557 lux); with the defaults it is the default illuminance to 1e-4 (the quadrature's ≈ 1.2 × 10⁻⁵ stop); aperture priority equals manual at the settings it resolved, shutter priority and program are E·2^Δ, the display view equals the capture; `null` for a black and a radiance scene. `test/simulate-capture-auto-iso.test.ts` expects the new field in the display view's exposure.
- **Display-view bundle size, measured and guarded (#383).** Tests and documentation only; no `src/` change, so no result, sample or RAW code changes and every hash lock holds. Sizes with rolldown 1.2.9 (Vite 8's bundler), minified, gzip level 9, from 2.11.1's `dist`, in docs/DISPLAY_VIEW.md, "Bundle size":
  - **The display view adds 42,228 B minified and 16,888 B gzip** to a `simulateCapture` + `simulateIdealReference` bundle (846,928 B / 229,007 B gzip). #383's target of 40 % less is not met: the addition is mostly the renderer itself (55 % of the rendered size), the result's assumption texts and the portable functions, and no smaller form was found that keeps every result's bytes and the measured render times. `test/capture-bundle.test.ts` keeps the addition within a budget about 2 % above the measured size: 43,100 B minified and 17,250 B gzip on 2.11.1's display view, raised to 46,500 B and 18,550 B for #457's AHD choice (#527), which added 3,307 B minified and 1,294 B gzip (the test's build from `src/` measures 45,546 B / 18,186 B gzip; all of the growth is `facade/display-view.ts`, rendered 55,908 → 64,855 B, with no new import and no `src/gpu` module in the entry).
  - **The GPU display view stays out of a split bundle's first load:** a bundle of `simulateCapture`, `simulateDisplayView` and `prepareDisplayView` has no `src/gpu` module in its entry chunk (892,566 B / 247,193 B gzip); the GPU session, the renderers and their WGSL (15 `src/gpu` modules, 52,446 B gzip) are a chunk `prepareDisplayView` imports only for `gpu: "auto"` or `"require"`. The new test fails if they reach the entry. A build that cannot split inlines them (302,217 B gzip as one `iife` file): Vite's default `iife` worker format is how the GPU code reached the Photivra app's capture worker in 2.11; with `worker: { format: "es" }` its worker measured 258,618 B gzip instead of 317,120 B. docs/USAGE.md notes this under "Rendering a prepared view on the GPU".
- **`addJpegTextMetadata` and `addPngTextMetadata` are root exports (#388).** A caller that encodes a JPEG or PNG itself (for example a full-size file joined from `output.region` parts with `composePrintJpegStrips` or `serializePngImage`) adds the caller's text with the functions `output.metadata` already calls, so the bytes are the same as a whole-frame `simulateCapture` with `output.metadata`. This lets Photivra/apps delete its adapted copy (`src/export/textMetadata.ts`). No file, sample or RAW code changes; every hash lock holds.
  - **Validation:** the bytes must be a `Uint8Array`; the text is checked by `output.metadata`'s rules (messages name `addJpegTextMetadata metadata` or `addPngTextMetadata metadata`). The JPEG writer now also rejects, with `InvalidConfigurationError`, a marker without a length before SOS (SOI, EOI, RSTm, TEM, fill bytes), a segment length below 2, an XMP APP1 segment after a non-APPn segment (before, it would have duplicated the bytes in between), and an XMP packet that is not UTF-8 (before, a raw `TypeError`). The engine's own JPEGs have none of these.
  - **Tests** (`test/output-text-metadata.test.ts`): for three files (8-bit JPEG, 8-bit PNG, 16-bit Display P3 PNG) and four texts (the app's export text, the app encoder test's `{ description: "x" }`, and this file's Latin-1 and non-Latin vectors), the exported functions give the bytes of `simulateCapture` with `output.metadata`, locked by SHA-256 digests that were recorded three ways and agreed: the app's copy run unmodified on the same inputs, `output.metadata` at origin/main `50dfe3e`, and the exports; the same for a JPEG without an XMP packet (against the app's copy) and the ideal-reference PNG; plus sixteen invalid inputs.
  - **Naming:** `add*` is a new verb family in `docs/API_STYLE.md` (a copy of an encoded file with caller data inserted, every other byte kept), with `test/api-style-compatibility.test.ts` updated; the two functions are classified in `test/root-export-input-errors.test.ts` (raw bytes and the text).
  - New root exports: `addJpegTextMetadata` and `addPngTextMetadata` (1,769). Docs: `docs/USAGE.md` ("Text metadata on a file you encoded"), `docs/QUICK_START.md` ("Text metadata (2.4)"); API reference regenerated.

### Changed

- **Tests and CI: three hash locks are x64 locks, with recorded arm64 hashes (#508).** No engine output, package content or x64 hash lock changes. The display view's "keeps its bytes" locks, the pixel-memo locks and the Airy cell construction locks were recorded on x64; on arm64 (Apple silicon and Linux arm64, Node 24.19.0 and 24.22.1) 13 of their 17 digests differ, because V8's `Math` `sin`, `cos`, `asin`, `atan2` and `log` return results one ulp apart on the two architectures for some arguments (first a `Math.cos` in the β = 12.5 Airy cells and `Math.log(14)` in the display view; neither architecture is the more accurate). On x64 the tests assert the locks exactly as before; on arm64 (`process.arch === "arm64"`) each differing lock is asserted against its own recorded arm64 hash (`test/helpers/architecture-hash-locks.ts`), so arm64 is locked too, and the whole suite passes on Apple silicon. The display-view test no longer claims "the same on every JavaScript engine". The `hash locks (macos-latest)` job's step for these three files no longer has `continue-on-error`, so a failure there fails the step instead of showing as passed. Docs: `docs/NUMERICAL_CORRECTNESS.md` ("Test hash locks and platforms", which also corrects the macOS job to eight test files) and `docs/DISPLAY_VIEW.md` ("Same bytes in every engine").

### Fixed

- **Display view, AHD (Quality): the expected value follows AHD's choice where the scene decides it (#457).** The view averaged AHD's two directional candidates at every real pixel. Where structure finer than a few sites decides AHD's homogeneity choice (a Siemens star's centre, a sharp edge), the capture takes one candidate, so at device-pixel widths the view's colour at the star's centre was 5.1 codes RMS and up to 34 codes from the capture (24 MP at 2028 wide; limit 2). The view now runs AHD's own steps on the noise-free mosaic (the expected sites, clipped at white, reflect-101 at the raster edges, as `createAhdDemosaicTask`) and takes the chosen candidate's expected value; a tie, which is every flat neighbourhood, keeps the average, and the noise terms are unchanged. docs/DISPLAY_VIEW.md, "AHD's choice where the scene decides it".
  - **Measured** (seven reference seeds, limits unchanged): set F star centre 5.13 → 0.78 codes RMS (24 MP, 2028 wide) and 3.60 → 1.02 (100 MP, 4000 wide); AHD alone 19.3 → 2.84 against the seven-reference mean, where one reference is 3.08 from it. On the default matrix 50 of 75 Quality cases change and none leaves a limit; star-centre RMS falls (for example 1.64 → 0.82 codes, 24 MP at 800 wide), case 17's false-colour difference +0.41 → +0.01 and case 92's +0.48 → +0.41. No Speed case and no uniform patch changes, so the Quality noise limit (#379) is unchanged.
  - **The view's direction is the task's:** equal to `createAhdDemosaicTask`'s direction map at every pixel of a random and a star mosaic, borders included (`test/display-view-ahd-choice.test.ts`, with the set F star case against seven captures as a regression test).
  - **Bytes:** Quality (AHD) display views change wherever the two candidates differ; Speed views and the views of uniform scenes keep their bytes. Three hash locks were re-recorded on Linux x64, each closer to the capture against 16 reference captures: `test/display-view.test.ts` (AHD dead leaves, Reinhard: 0.37 → 0.16 codes RMS), `test/display-view-pixel-memo.test.ts` (AHD star: 1.51 → 0.61) and `test/display-view-speed-material.test.ts` (AHD patch edge at ISO 3200: 7.56 → 3.88; its `sceneLookups` diagnostic rises 26 400 → 28 252 because the choice reads 5 sites around each pixel). The other locks hold. Captures are unchanged.
  - **Cost:** +12–15 % on the app's Quality request at 2028 × 1352 (whole view extrapolated 23.4–24.4 s → 26.9–28.0 s, Node 24.19.0, Apple M5 Pro), +12–21 % for whole Quality views on the stratified estimator.
  - **Bundle:** the display view's addition to a capture bundle grows by 3,307 B minified and 1,294 B gzip (42,239 → 45,546 B, 16,888 → 18,186 B gzip; rolldown 1.2.9, `test/capture-bundle.test.ts`'s build), all in `facade/display-view.ts`; #383's budget is raised for it.
  - **GPU (Quality):** the kernel still renders the candidates' average; it now flags (`ahdChoice`) and the host recomputes with the CPU reference every display pixel where the choice could move it by more than 2⁻¹⁰ of its noise σ, recomputing runs of flagged pixels as one region. GPU renders keep agreeing with the CPU reference within their bounds, but busy scenes recompute a large share on the CPU (3–75 % of the emulation fixtures' pixels; 21.6 % of a 24 MP checkerboard band at 2028 × 1352). Computing the choice in the pixel pass is the follow-up. docs/WEBGPU.md, "Display view (Quality) on the GPU".

### Faster, same output

- **`simulateCapture` with `lens.diffraction`: the object-space convolution computes only each band's own values (#419).**
  - **What changed:** each 32-row band convolved its whole padded grid, (rows + 2R) × (columns + 2R), and kept the centre (about 3× the rows at R = 32, and more on narrow rasters). It now gathers only the interior (internal `createIrradianceConvolutionInteriorRunner`), with the same validation and messages as before. The scene samples per band are unchanged. Defocus (#492) already did this.
  - **Same bytes:** each interior value is the same products added in the same order (v outer, u inner, every tap), so it is `calculateIrradianceConvolution`'s value bit for bit. Checked with `Object.is` on 2,354,304 provider values against main's provider (R 1–32, material and radiance-function scenes, three offset sets, four windows, three bands), on new unit tests of the interior runner, and on twelve captures whose samples, RAW codes and `providerEvaluationCount` are identical (SHA-256) to main's. Every hash lock holds.
  - **Measured** (Node 24.19.0, one thread, an 18-core Mac shared with other jobs, load 6–43, five rounds alternating fresh processes of the two builds; medians): `diagnostics.timingsMs.diffraction` on a function scene with the Quality options (diffraction, four-spot, AHD) at 96 × 72 went 0.86 → 0.16 s at 1.4 µm f/8 (R 15), 4.9 → 0.54 s at f/16 (R 29) and 6.3 → 0.62 s at 1 µm f/16 (R 32), total 7.2 → 1.8 s; at 192 × 144 and R 32, 17.0 → 2.1 s (total 19.6 → 5.2 s). The tabulated capture's four verification sites (a 2 × 2 window) went 0.41 → 0.004 s at 1.4 µm f/16 (total 0.85 → 0.50 s at 96 × 72 and 1.05 → 0.76 s at 384 × 288). At small R nothing slows down: 6 µm f/8 and the 24 MP whole-frame view are within ±5 % over eight rounds.
  - **Not done:** a row ring sharing the 2R overlap samples between bands. Sampling is about 6 % of the band time at R 29–32 after this change (measured), so the ring would save at most about 4 % of it, for up to 2R rows × columns × nodes × lattices of doubles (about 42 MB per lattice on a 4000-site row).
- **Print JPEG task: each block's samples in one reused `Uint8Array`, without the per-sample check (#417).** `createPrintJpegTask` built every 8 × 8 block's 192 samples as a new `number[]` by `push`, and the encoder then checked each entry with `Number.isInteger` and the 0–255 bounds. Both paths (1:1 and area average) now write the samples into one reused `Uint8Array(192)`, and the internal encoder's `writeRgbBlock` skips the entry scan for a `Uint8Array`, whose entries are integers 0–255 by type; it still checks the length. The strip path (`createPrintJpegStrip`, the app's workers) already coded from a `Uint8Array` and is unchanged. #416 (2.8.1) had already replaced the 1:1 accumulation with a 256-entry table; the DCT and entropy coding are untouched.
  - **Same bytes:** the files' SHA-256 equals main's (50dfe3e) for nine plans: 6000 × 4000 noise and smooth, 3000 × 2000 noise, 1001 × 757 noise, 9 × 7, 256 × 32, 1543 × 1 at 1:1, and 3000 × 2000 → 1500 × 1000 and 1001 × 757 → 270 × 205 area averages. Every JPEG hash lock holds. New test: a reused `Uint8Array` block codes to the same bytes as arrays, and a 191- or 193-sample one is refused.
  - **Measured** (Node 24.19.0, one thread, Apple M5 Pro, with six other agents running on the machine, so absolute times are noisy; builds alternated, 3 rounds × 3 runs, median of 9): 24 MP noise at 1:1, q = 2: 3.06 → 2.90 s (×0.95); 24 MP smooth at 1:1, q = 1: 1.46 → 1.32 s (×0.91); 6 MP → 1.5 MP area average: 0.363 → 0.349 s (×0.96). The saving is below #417's profiled ceiling of about 27 %.

## 2.12.0 — published October 31, 2026

A minor release for the app's Beta camera: Auto ISO through the one-call API, and the deviation from the standard exposure for an exposure meter. With `iso` absent or a number, samples, RAW codes and files are the same as 2.11.1; the exposure result gains `isoControl` and `standardExposureDeviationStops`.
- **New:** `exposure.iso: "auto"` in every exposure mode, with `exposure.autoIso` in aperture priority and an Auto ISO report in the result (#516, #518); `exposure.standardExposureDeviationStops` (#515, #517).
- **Compatibility:** two new root type exports (1,767), none removed; `exposure.iso` widens to `number | "auto"`; new result fields only.

### Added

- **`simulateCapture` and the display view: Auto ISO in every exposure mode (#516).** `exposure.iso: "auto"` hands the ISO to the existing exposure-mode resolvers' Auto ISO branches, within the body's Auto ISO range, in `manual`, `aperture-priority`, `shutter-priority` and `program`; the default stays ISO 100. With `iso` absent or a number nothing changes: every hash lock holds, and the only result change is the new `exposure.isoControl: "manual"`.
  - **Per mode:** manual keeps the aperture and shutter (`resolveManualExposureMode`, automatic ISO); aperture priority uses `resolveAperturePriorityAutoIsoExposureMode` with the new `exposure.autoIso: { slowestPreferredShutterSeconds, afterMaximumIso? }` (the slowest preferred shutter is required, within the body's shutter range; `afterMaximumIso` is `"allow-slower-shutter"`, the default, or `"hold-preferred-shutter"`); shutter priority uses the `minimum-iso-aperture-first` policy; program uses the program line at the lowest ISO and raises the ISO beyond the line's end. Every policy starts at the lowest selectable Auto ISO and snaps to the nearest selectable ISO in stops (the lower on a tie). The automatic slowest shutter (#504) and photographer-set limits (#505) are not part of this change.
  - **Result:** `exposure.settings.iso` is the ISO used; `exposure.isoControl` is `"automatic"`; `exposure.autoIso` (`SimulateCaptureAutoIsoReport`) gives `idealIsoBeforeConstraints`, `autoIsoMinimum`, `autoIsoMaximum`, `clamped`, the resolver's `limitingConstraint` (for example `"iso-maximum"`) and `residualStops`, and in aperture priority the policy, the slowest preferred shutter and `afterMaximumIsoFallbackUsed`. The display view (`simulateDisplayView`, `prepareDisplayView`) and the ideal reference report the same fields; a new `exposure.autoIso` assumption records the policy.
  - **Validation:** a string other than `"auto"`, `exposure.autoIso` outside aperture priority with Auto ISO, a missing, non-finite or out-of-range slowest preferred shutter, an unknown `afterMaximumIso` or key, and a body without Auto ISO fail with `InvalidConfigurationError`.
  - **Tests** (`test/simulate-capture-auto-iso.test.ts`): each mode with `"auto"` (the default scene at f/8, 1/125 s gives ISO 100; three stops darker gives ISO 800, byte-identical to a manual ISO 800 capture in manual and aperture priority; compensation; the minimum and maximum with their limiting constraints; both `afterMaximumIso` policies; shutter priority past the widest aperture; program past the line's end); a capture, its display view (direct and prepared), its ideal reference and its region parts give the same exposure and report, and the parts stitch to the capture's bytes; fourteen invalid options fail with a domain error in the capture and the prepared view.
  - New root exports: the types `SimulateCaptureAutoIsoAfterMaximum` and `SimulateCaptureAutoIsoReport` (1,767). `SimulateCaptureOptions.exposure.iso` widens to `number | "auto"` and gains `autoIso`; the capture, display-view and ideal-reference `exposure` gain `isoControl` and the optional `autoIso`. Docs: `docs/QUICK_START.md` ("Inputs and defaults", "Auto ISO") and `docs/USAGE.md`.
- **The deviation from the standard exposure, in stops (#515, for Photivra/apps#124).** `simulateCapture`'s and the display view's `exposure` gain `standardExposureDeviationStops`: Δ = log₂(N²/t) − log₂(0.65·L·S/10), from the CIPA DC-004-2020 relations the facade already meters with (S = 10/H, §3.2; H = 0.65·L·t/N², §5.5 (4)), with the settings used and `meteredSceneLuminanceCdPerSquareMeter`; no new metering. Positive is darker than the standard exposure (under), negative brighter (over); in an automatic mode it is minus the compensation plus any step or limit the resolver hit. It is `null` when the metered luminance is 0 (a black scene, which manual mode captures), never infinite. No other result, sample or RAW code changes; every hash lock holds.
  - Tests: `test/exposure-deviation.test.ts`: 0 with the defaults (|Δ| ≈ 1.2 × 10⁻⁵ from the metering quadrature), +0.919 at f/11, +1.000 at f/8√2, −1.059 at 1/60 s, −1.000 at ISO 200, −⅔ in aperture priority with +⅔ stop, the 30 s limit at 0.01 lux (+9.16), the display view's value equal to the capture's, and `null` for a black scene.

## 2.11.1 — published October 31, 2026

A patch release that publishes 2.11.0's engine to npm. The owner tagged `v2.11.0` on `6bef763` and published its GitHub release on October 28, 2026, but its npm publish run (40636849817) was cancelled at the verify job's 25-minute limit while the single-job coverage gate was still running, so `@photivra/engine@2.11.0` was never published; npm `latest` is 2.10.0. A published tag runs the publish workflow of its own commit, so 2.11.0 cannot be published again; 2.11.1 carries the fixed workflow.
- **No API, behaviour or value change from 2.11.0:** `src/` differs only in `ENGINE_API_VERSION`; the packed files differ only in the version fields and the release documentation (docs/RELEASE_2_11_1.md, "Same package").
- **Publish workflow (#511):** coverage runs as four time-balanced shards in parallel with `verify`; `coverage gate` merges them and enforces the thresholds on the whole suite; `publish` needs both. A shard skips only on ci.yml's coverage proof of the exact tree and Node.js release.
- **For users of 2.11.0's GitHub release:** the features and compatibility notes are those of 2.11.0 below.

## 2.11.0 — tagged October 28, 2026; not published to npm (see 2.11.1)

A minor release: the GPU preview. `prepareDisplayView(request, { gpu, gpuDevice })` renders the display view on WebGPU (the Speed and Quality kernels, every engine chart and declared `material-layers` scene, and `lens.defocus`) and labels which backend ran; `simulateCapture` and the display view render `lens.defocus` out of focus; one switch turns the engine's GPU use off for a realm. With the default `gpu: "off"` and without `lens.defocus`, samples, RAW codes and files are the same as 2.10.0; display views gain `diagnostics.fast.execution`.
- **New:** `setWebGpuEnabled`/`getWebGpuEnabled` and the accelerator's `webgpu` boolean (#474); `prepareDisplayView(request, { gpu, gpuDevice })`, `dispose()` and `diagnostics.fast.execution` (#481); the GPU display view in Speed (#478) and Quality (#479), with composite charts and `material-layers` scenes (#477, #491) and defocus (#492); `lens.defocus: { model: "geometric-disc" }` in captures and display views (#492, an approximation).
- **GPU accuracy** (float32 emulation and SwiftShader, a software adapter; not hardware): every component inside its a-priori bound on every fixture; ΔE2000 at most 4.7 × 10⁻⁵ in Speed, 4.1 × 10⁻⁴ in Quality and 1.7 × 10⁻⁴ out of focus; samples differ from the CPU's by at most one code; the noise draw is bit-identical to the CPU's. The WebGPU kernels' margins now follow the WGSL accuracy table (#471), and the Speed variance bound names the output quantization term (#496).
- **Not measured:** GPU timing on hardware (TBD, #475). The owner's Apple M5 Pro runs of `npm run accept:gpu:hardware` and `npm run test:webgpu:hardware` are the release gate for the GPU preview.
- **Compatibility:** twenty-three new root exports (1,765), none removed; new optional request fields and options; new members of result and reason unions (`ImageKernelFallbackReason` `webgpu-disabled`, `ImageKernelFailureReason` `conformance-failed`, `lens.defocus` in `SIMULATE_CAPTURE_COST_OPTIONS`); `PreparedDisplayView` gains `dispose()` and `ImageKernelAccelerator` gains `adapter`.

### Added

- **Display view: `lens.defocus` on the GPU (#492, step 2c).** The engine's GPU display-view renderer (`createDisplayViewGpuRenderer`) now renders defocused views for Speed and Quality requests: its `supports()` accepts `DisplayViewGpuRequest.defocus`. No result changes with the default `gpu: "off"`, no CPU byte changes (every display-view hash lock holds), and in focus every GPU result is bit-identical to before (the emulation's samples, expected values, noise and bounds hashed on main and on this change for seven in-focus fixtures). The CPU display view's per-node kernels (the disc, or each node's diffraction kernel convolved with it, up to the caps of radius 64 and 96) are gathered in the Quality site pass:
  - **Speed takes the Quality passes.** Speed has no gather; out of focus the expected signal has no query points (it reads the lattice formula), so the Speed kernel's query arithmetic does not apply. A defocused Speed request runs the Quality lattice and site passes, whose lattice and gather already exist, and the Quality pixel pass with one candidate, its own bilinear demosaic, and the same host finishing. The disc is the same at every node, and the table already folds the nodes, so the gather runs once per site. In-focus Speed stays on the Speed kernel, unchanged.
  - **Factored table.** A neutral material's value is its reflectance times the white's combined kernel, so the defocus pass uploads one neutral row and one row per spectral material (3·(1 + S)·T values) and multiplies by the material's reflectance on the device. #491's composite scene has 4 143 neutral materials; a table per material would need 134 MB at radius 12 and 7 GB at radius 94.
  - **Blocked sum.** Each group's taps are a dense cw × ch rectangle, so a site sums rows, then groups, then the total (`DISPLAY_VIEW_QUALITY_SITES_BLOCKED_WGSL`, no tap records). The site's relative bound is (cw_max + ch_max + G + 3)·E: 1.5 × 10⁻⁶ at radius 1 and 4.6 × 10⁻⁵ at radius 94 (144 400 taps per site), against (T + 3)·E = 1.7 % that the tap-list sum would carry there. The bound therefore does not widen with the tap count: at radius 94 it is below the in-focus 400-tap term (4.8 × 10⁻⁵). Each term's float32 roundings (its row value and its reflectance, 2⁻²⁴ each, and the product) are inside the + 3, and terms below the float32 normal range that a device may flush add their mass.
  - **Lattice resolution.** With a wide disc nearly every site reads some lattice point the material module flags as uncertain, and that point's spread over every material flagged 95–100 % of the composite's pixels for CPU recomputation. In defocused renders the host now reads back the lattice and resolves each flagged point with the reference's own `materialAt` at the reference's lattice point, so no site carries material uncertainty and no fixture pixel is flagged (62–361 points resolved per block on the composite and the star).
  - **Limits.** The site pass is split over dispatches of at most 2³⁰ taps (`DISPLAY_VIEW_QUALITY_SITE_TAPS_PER_DISPATCH`; a choice, untimed on hardware; results are the same for any split, tested). A kernel table above the device's storage binding limit is refused by name with `insufficient-limits`, never clipped. The GPU session now treats `insufficient-limits` thrown by a render like `unsupported-on-backend`: `"auto"` renders that part on the CPU, labelled, and `"require"` fails. The site pass uses no workgroup memory and binds at most seven storage buffers.
  - **New self-check case** `display-view:quality:checkerboard-13x9-defocus-blocked`: the engine's 6.3-site disc, the bilinear route, the blocked sum split over 18 dispatches. It runs with the two existing cases before a device's first display-view render.
  - **Measured agreement** (docs/WEBGPU.md, "Defocus on the GPU"): 30 fixtures on the float32 emulation and on SwiftShader. The 24-case grid covers focus 0.8× and 1.25×, f/2.8, f/8 and f/16, 6 µm and 1.4 µm, and Speed and Quality with diffraction. The other six are the composite under the label layer (Speed and Quality, and Quality at radius 94), a bar Siemens star, the disc at its 64-site cap, and a combined radius of 94. Every component is inside its bound, using at most 2.0 % of the expected-value bound and 2.8 % of the variance bound. ΔE2000 is at most 1.7 × 10⁻⁴ and |Δ|/σ at most 1.4 × 10⁻⁴. One sample of 17 712 differs, by one code. No pixel is flagged, and every case meets the #480 thresholds. **GPU timing: TBD-TIMING (#475)**; SwiftShader per-stage times are recorded, and they are not GPU performance.
  - Tests: `test/display-view-defocus-gpu.test.ts` (emulation: the 30 fixtures; the bound terms; the dispatch split; `supports()`; the route through `prepareDisplayView`; the `insufficient-limits` refusal and the session's fallback; the self-check; every assembled display-view shader declares no name twice), `test/webgpu/display-view.webgpu.ts` (SwiftShader: the 30 fixtures and the self-check), and the shared fixtures in `test/helpers/display-view-defocus-gpu-fixtures.ts`. Internal additions: `DisplayViewGpuSetup.defocusRadius`, the Quality result's `blockedSum`, `siteSumRelativeBound` and `latticePointsResolved`, and `stageMilliseconds.siteDispatches`.
- **Display view: the Quality kernels on the GPU (#479): diffraction kernels, the four-spot anti-aliasing filter, the AHD candidates and the low-signal correction, behind the same `prepareDisplayView(request, { gpu: "auto" | "require" })` renderer.** No result changes with the default `gpu: "off"`, no CPU reference byte changes (the display-view hash locks are unchanged), and none for requests the kernels do not cover (caller scene functions, coarser views, footprints above 6 real pixels per axis: the CPU reference, labelled `unsupported-on-backend`; `lens.defocus` out of focus is rendered since #492 step 2c, above). Every engine chart and declared `material-layers` scene is covered through #491's material modules, shared by both kernels; with diffraction the composite module is given the lattice groups and the reference's lattice formula as its query lattice. The renderer implements `dispose()`. `DisplayViewGpuRequest` gains `defocus` (#492: true when `lens.defocus` resolves a non-zero disc; the renderer gathers it since #492 step 2c, above). The GPU session now registers one renderer, `createDisplayViewGpuRenderer` (id `photivra-display-view`), that runs the Speed kernel for requests it covers and the Quality passes for the rest. `src/gpu/wgsl-display-view-quality-kernel.ts` has three passes per band of display rows: the lattice materials of every lattice group (offsets sharing a fractional shift, as the reference groups them) through the material module; the site moments, gathering each site's expected electrons over every tap of every group from a table of the reference's own combined kernels per material and channel (formed on the host in float64 from the expected signal's tables; 400 taps per site at f/8 on 6 µm), then the readout moments and the white clip; and the display pixels, running the reference's per-real-pixel loop with both AHD candidates' full channel covariance, development, the Stein covariance, the residual, AHD's choice variance and the correction's trilinear interpolation. **The correction states stay on the host (#447):** the kernel records every grid key it needs in a bitmap and flags pixels whose state is missing; the host computes those states with the reference's `computeDisplayViewCorrectionStates`, uploads the sorted table and dispatches the band's pixel pass again; the renderer keeps the states per correction key across renders. The host finishes every pixel with the reference's own float64 functions, so **the noise draw is bit-identical to the CPU's**, as in Speed. Flagged display pixels (an uncertain lattice material whose effect could exceed 2⁻¹⁰ of a site's electrons, a correction-threshold decision within its bound, a missing state, a non-finite value) are recomputed with the reference. New self-check case `display-view:quality:checkerboard-13x9-diffraction-ahd` (diffraction, four spots, AHD and the correction on a 38 × 26 frame).
  - **Bounds** (docs/WEBGPU.md, "Display view (Quality) on the GPU"): the AHD kernels and the colour matrix mix signs, so the kernels carry every quantity as a pair (value, absolute bound) with first-order rules from the WGSL accuracy table (E = 2⁻²³ per + − ×, division 2.5 ULP, sqrt 4.5 ULP, log2 2⁻²¹ or 3 ULP), the clipped-normal moments propagate their inputs with their exact first-order derivatives and add the Speed clip constants, and the host doubles the per-pixel bound and adds the output quantization term's dependence on the mean (dq/dm ≤ 6.04·Δ²/12). Reported as `relative-to-reference` with the relative term 2·2⁻⁴⁰ and the largest per-pixel absolute term.
  - **Measured agreement** (float32 emulation in every CI run, SwiftShader in `test:webgpu`; nine small fixtures with diffraction, the four-spot filter and AHD, 82 215 components each): every component inside its bound using at most 3.0 % of the expected-value bound and 9.2 % of the variance bound (the white-clip fixture; below 1 % elsewhere except Reinhard 1.7 % and AHD without diffraction 2.3 %); ΔE2000 at most 4.1 × 10⁻⁴, at most 7.6 × 10⁻⁴ noise standard deviations, σ within 3 × 10⁻³ relative at the white clip and 8 × 10⁻⁵ elsewhere; at most 7 samples of 82 215 differ, by one code; the corrected-pixel count equals the reference's. The whole 24 MP 6 µm frame at 2028 × 1352 (checkerboard, f/8; emulation, run once): ΔE2000 at most 3.3 × 10⁻⁴, 5.4 × 10⁻⁴ σ, 1 035 of 8.2 million samples differ by one code, 0.43 % / 0.53 % of the bounds used; CI runs a full-width 32-row band of it.
  - **AHD placement, measured; inconclusive without hardware** (docs/WEBGPU.md, the per-stage table): on SwiftShader, Google's Vulkan implementation on the CPU (not GPU performance), every pass is slower than one CPU thread running the reference in the same browser (the expected signal 1.0–1.1 s against 72–274 ms; the AHD pixel pass 2.0–2.4 s against 0.32–0.81 s per 27 405-pixel view), so only hardware can decide. The CPU numbers alone bound the alternative: the stage after the expected signal is 57–85 % of the warm CPU render (81 % on the app's Quality request), so putting only the expected signal on the GPU caps the speed-up at 1.2–1.75×. The AHD stage therefore runs on the GPU; the "signal on the GPU, AHD on the CPU" path is not built (it needs a bound for the reference loop's sensitivity to the GPU's electrons) and is the next step if the hardware run (#475) shows the pixel pass slower than the CPU. The correction states, the finishing and flagged pixels stay on the CPU. **Hardware timing: TBD-TIMING (#475).**
  - **Known Quality limits are inherited:** the GPU reproduces the estimate, including its excess colour noise at small footprints (#379) and the star-centre AHD colour miss (#457).
  - Tests: `test/display-view-quality-gpu.test.ts` (emulation: the nine fixtures, the states kept across renders, flagged pixels, banding and regions, the support check, the kernels' assembly, the combined renderer through `prepareDisplayView({ gpu: "auto" })`, the self-check), `test/display-view-quality-gpu-full.test.ts` (a full-width 32-row band of the 24 MP frame at 2028 × 1352; the whole view with `PHOTIVRA_DISPLAY_VIEW_WHOLE=1`), `test/webgpu/display-view.webgpu.ts` (SwiftShader: the nine fixtures with the CPU's per-stage times in the same realm, banding and regions, the self-check). Internal additions: `displayViewSignalTables` (the expected signal's read-only tables), the AHD grid constants and the Speed host's `queryGeometry`, `gaussLegendre16` and `axisRecord` are exported for the Quality host; `DisplayViewGpuMaterialModule` is unchanged.
- **The #480 preview acceptance harness runs the app's request on the GPU (`--gpu`; `npm run accept:gpu`, `npm run accept:gpu:hardware`).** Tooling only; no result changes. A GPU producer renders the request in headless Chromium (the WebGPU suite's driver, SwiftShader by default, the hardware adapter with `--hardware`) through `prepareDisplayView(request, { gpu: "require", gpuDevice })` on the built engine, records the execution label (backend, adapter, conformance, fallback reason) and fails the case loudly when the GPU did not render it. The GPU is judged against the CPU reference rendered in the same browser page (`--reference browser`, the default with `--gpu`), because Chromium's and Node's `Math.atan2` differ in the last bit (#471) and move lattice points on a Siemens star's sector boundaries; Node's reference is still rendered and its difference reported per case. The app's request is given in `material-layers` form (`--scene material-layers`, the default) with a generic engine-authored stand-in label layer (`standInLabelLayer`; not the app's artwork), and the cases now include the app's composite chart and the same request out of focus (`app-defocus`, reported as an expected fallback until #492 step 2c), next to the five fixtures, in Speed and Quality; `--region` compares one region of every view. Internal: `renderPreparedDisplayViewWithInternals` (`src/facade/simulate-display-view.ts`, not exported from the package) returns a prepared view's render with its expected values and noise σ; the suite's loopback server also serves `dist/` and `scripts/lib/`. Docs: `docs/DISPLAY_VIEW.md` and `docs/WEBGPU.md`, "Preview acceptance" (the owner's command for a Mac). Tests: `test/display-view-acceptance.test.mjs`, `test/display-view-prepared-internals.test.ts`.
- **Display view: `lens.defocus` out of focus is rendered (#492, step 2b, the CPU display view).** No result changes without the option or in focus: every display-view hash lock holds. The display view and the capture (step 2a) apply the same per-node kernels.
  - **How:** the disc enters the expected-signal tables as a site kernel (`buildExpectedSignalInput`'s new `defocus` input, the kernels built as the capture builds them), so every query stays on the site lattice and both estimators run unchanged on the blurred lattice signal. Without diffraction every spectral node takes the disc itself (the view then reads the scene with the lattice formula, as with diffraction); with `lens.diffraction` node λ takes its diffraction kernel convolved with the disc (`convolveSiteKernels`, radius R_diff + R_defocus), a further labelled approximation. The new `view.defocus` assumption records the kernel and its radii. Prepared views build the combined kernels and tables once per request; regions stay byte-identical to the whole view.
  - **Limits:** those of the capture: the disc's cap of 64 sites (a larger disc fails, naming the cap and the radius) and the diffraction cap of 32, so a combined radius of at most 96 sites. Lattice points beyond the 64 columns the lattice rings keep are looked up directly (same values, higher cost).
  - **GPU:** the Speed-only renderer refuses a view whose expected signal carries site kernels at render time (`gpu: "auto"` then renders on the CPU, labelled `unsupported-on-backend`); the engine's combined renderer gathers the kernels since step 2c (above).
  - **Validation** (`test/display-view-defocus.test.mjs`, `scripts/accept-display-view-defocus.mjs`, shared cases in `scripts/lib/display-view-defocus-cases.mjs`): against the disc's closed-form edge-spread function (axis-aligned edge on a cell boundary within 7.3e-15 linear at 1, 3 and 8 real pixels per display pixel; a 5° edge within the crossed-cell bound); against the in-focus view of the scene blurred beforehand by the capture's lattice convolution, 24 cases (focus 0.8× and 1.25×; f/2.8, f/8, f/16; 6 µm and 1.4 µm; Speed and Quality) at three scales, every one inside the #480 thresholds (72 renders): ΔE2000 at most 6.6e-11 on the exact area mean and 1.6e-7 on the stratified estimate, |Δ|/σ at most 1.3e-7. The capture with the option equals the capture of the pre-blurred scene at the same seed (every RAW code identical in 8 cases, Speed and Quality).
  - **Cost:** `scripts/benchmark-display-view.mjs --app` takes `DEFOCUS_RADII` (and opt-in f/2.8 rows 4 and 5); measured costs per radius are in `docs/DISPLAY_VIEW.md`, "Cost".
  - Docs: `docs/DISPLAY_VIEW.md` ("Defocus", limits, cost) and `docs/QUICK_START.md`.
- **`simulateCapture` renders `lens.defocus` out of focus (#492, step 2a).** No result changes without the option or in focus; every existing hash lock and fingerprint is unchanged.
  - **How:** an object-space convolution of the scene radiance on the site lattice with the geometric defocus disc, beside the diffraction convolution. The capture keeps its tabulated fast path, and regions, strips and DNG parts stay byte-identical to the whole frame. The `lens.defocus` assumption records `execution: "object-space-convolution"` and the geometric approximation.
  - **With `lens.diffraction`:** each spectral node's diffraction kernel is convolved with the disc, up to 32 + 64 = 96 sites. This is labelled as a further approximation, because the defocused wave PSF is not the Airy pattern convolved with the disc. Neither path uses the public 32-site limit of `calculateIrradianceConvolution`: the provider gathers only each band's own values (#419). The combined kernels cost at most 90 ms per spectral node (measured).
  - **Refused out of focus** with camera rotation, `lens.projection`, `lens.distortion` and `lens.vignetting`, which move the scene points off the lattice.
  - **Diagnostics:** `lens.defocus` joins `SIMULATE_CAPTURE_COST_OPTIONS` after `lens.diffraction`. `diagnostics.timingsMs.defocus` times the convolution; with diffraction the combined convolution is reported there, not under `diffraction`.
  - **Cap:** `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES` stays at 64, now set from measured cost. On a 1024 × 683 tabulated capture (Node 24, one thread) a Siemens star took 0.37 s in focus, 2.9 s at R 32, 4.7 s at R 41 and 11.6 s at R 64. Dead leaves took 17.7 s at R 64, and Quality 52.9 s. The table is in `docs/QUICK_START.md`, "Optics".
  - **Validation** (`test/simulate-capture-defocus-render.test.ts`):
    - A vertical edge between lattice columns gives the exact circular-segment fraction (1e-12).
    - A slanted-edge capture's averaged profile follows the disc's closed-form edge-spread function, within 0.0093 of the step.
    - Against `lens.pupilSampling` at 4 × 8, 8 × 16 and 16 × 16 rays, the rays converge toward the continuous disc integral (RMS 0.021, 0.0049, 0.0035 for a 6-site disc). The lattice convolution differs from that integral by its point sampling of the edge: 0.112 max with point sampling, 0.035 with the 4 × 4 box.
    - The tabulated and environment paths give the same RAW.
    - Parts equal the whole frame, including `material-layers` scenes.
  - Docs: `docs/QUICK_START.md` (inputs table and Optics) and `docs/USAGE.md` (an example).

- **`lens.defocus: { model: "geometric-disc" }` and the geometric defocus disc on the site lattice (#492, step 1: the kernel and the option; no rendering yet).** No result changes without the option.
  - **The kernel** (internal, `src/optics/defocus-disc-kernel.ts`):
    - It takes the thin-lens blur circle c from `calculateDefocusCircle` and models it as a uniform disc of c/pitch sites.
    - Each site's weight is the exact area of the disc inside the site's cell, divided by the disc's area. The area is a closed-form circle–rectangle area, found by inclusion–exclusion over the cell's corners.
    - The weights are computed for one octant and mirrored, so the 8-fold symmetry holds bit for bit.
    - The weights are renormalized in float64, and the centre weight is set so that the exact sum is 1 to its last bit.
    - A disc inside one site gives the identity, and c = 0 gives no kernel.
    - The radius cap `DEFOCUS_DISC_KERNEL_MAXIMUM_RADIUS_SITES` = 64 is provisional, pending the cost measured in step 2. Past it the call fails and names the cap and the radius asked for.
  - **Portable arcsine:** `portableAsin` (internal, `src/core/portable-math.ts`) uses the Maclaurin series, with the half-angle identity above ½. It is within 2 ulps of `Math.asin` and bit-identical in every engine, so the weights are too.
  - **The option:** `simulateCapture`, `simulateDisplayView` and `simulateIdealReference` accept `lens.defocus`.
    - It resolves the disc at the resolved f-number and site pitch. The new `lens.defocus` assumption records the model, `scientificStatus: "approximation"`, the diameter in µm and in sites, and the kernel radius.
    - In focus, the image is byte-identical to the same request without the option.
    - Out of focus, the capture and the display view refuse the request with "does not yet support lens.defocus out of focus", naming the blur circle, rather than render it sharp. The ideal reference only records the disc.
    - It is refused together with `lens.pupilSampling` or `lens.psf`, because defocus would be counted twice. It can be combined with `lens.diffraction`.
    - With the option, the `lens.pupilSampling` default note points to it.
  - **Tests:** `test/defocus-disc-kernel.test.ts` and `test/simulate-capture-defocus.test.ts`.
    - A sampled straight edge (10 diameters from 0.3 to 128.9 sites, 4 angles, 4 offsets) is checked against the disc's closed-form edge-spread function, the circular-segment area fraction. The tolerance is the summed weight of the kernel cells the edge crosses, plus 1e-12.
    - Measured: 2.2e-13 for an edge on cell boundaries. Elsewhere the error was 28–33 % of that bound, 0.0040 at 128.9 sites.
    - Also tested: normalization, symmetry, the sub-site case, the cap, determinism (digest locks), the option's parse errors and refusals, and in-focus byte identity for the capture, display view and ideal reference.
    - `test/portable-math.test.ts` covers `portableAsin`.
  - Docs: `docs/QUICK_START.md` (inputs table and Optics).

- **Display view on the GPU for composite charts, the 2.3 elements and declared `material-layers` scenes (#491): the composite chart kernel's material lookup joined to the Speed kernel.** No result changes with `gpu: "off"`, and no CPU byte changes anywhere (hash locks unchanged). `prepareDisplayView(request, { gpu: "auto" })` now renders on the GPU, labelled `webgpu-f32`, a request whose scene is a composite chart, a 2.3 element, the sine Siemens star, a fixed-size chart (`chartSize`) or a declared `material-layers` scene (a chart under shape-mask layers: the form for an application's printed label); caller scene functions stay refused (`unsupported-on-backend`).
  - **Scenes:** `simulateCapture`, `simulateDisplayView`, `prepareDisplayView` and `createPlanarSceneRadianceProvider` accept `scene: { kind: "material-layers", sceneId, chart, layers }` directly; it is evaluated as its `callerScene` (`resolveChartMaterialLayers`), so every result, digest and byte equals passing that `callerScene` (tested). `DisplayViewGpuRequest.scene` gains `"material-layers"`; `DisplayViewGpuSetup` gains `layers` and `placement` (internal).
  - **The module** (`src/gpu/display-view-composite-material-module.ts`): the composite kernel's `material()` with its bound arithmetic and double-float32 as the Speed kernel's `material_at`, the scene's packed records at `@group(1)`, uploaded once per renderer and reused across a view's parts (four scenes kept, released by the new `DisplayViewGpuRenderer.dispose` when the prepared view is disposed). It recovers the exact query point from the kernel's float32 point (the site lattice: p / g picks the offset and integer site, then (x + c)·g in double-float32 from float64 constants), so the chirp decisions see the reference's point to about 2⁻⁴⁶; the host admits only lattices the recovery decides unambiguously (model checked at the corners within 2⁻⁴⁸, offsets told apart mod one site). The composite kernel's bounds and SAFETY factor apply unchanged and the Speed kernel's point contract (≤ 2E + 10⁻¹⁴) holds; no Speed bound changes (the argument and the measured 5.6·10⁻¹⁶ distance of the reference's points from the lattice: docs/WEBGPU.md, "The composite material module (#491)"). The 2.0 presets filling the frame keep the preset module.
  - **Device probe:** the composite kernel's probe (now `probeChartCompositeDevice`) gates the module once per renderer; on a device that fails it a render throws `unsupported-on-backend`, which the GPU session now turns into a CPU render with that label (or an error under `"require"`), retrying the probe on the next render; the preset module keeps serving the 2.0 presets there. A renderer's render-time `unsupported-on-backend` (coarse view, probe) falls back the same way.
  - **Measured** (float32 emulation and SwiftShader; 600 × 400 frame of 6 µm sites, 2 × 2 box, 203 × 135 view; one composite element of every kind under a label layer as `material-layers`, frame-filling and as a 0.042 m fixed-size chart at 0.63 m, plus 2.3 elements as plain charts): every component inside the a-priori bounds (at most 4.6 % of the expected-value bound and 29 % of the variance bound used), samples within one code, ΔE2000 at most 4.7e-5, at most 4.3e-4 noise σ, every #480 acceptance threshold met (100 % of pixels within ΔE2000 1); SwiftShader agrees with the emulation to every digit reported, flagged counts included. At the app's size (24 MP 6 µm, 2028 × 1352, the app's composite chart under a label layer as `material-layers`, emulation): ΔE2000 at most 4.2e-5, 87 of 8.2 million samples differ by one code, 1.3 % of display pixels flagged, every threshold met. Flagged display pixels (recomputed on the host, then exact): 4.2 % in the frame-filling composite (zone plate 59 %, label layer 51 %, grey ramp 16 %, bar star 9 %, others ≤ 4 %), 0.1 % in the fixed-size placement, 22.5 % for a 200-cycle zone plate alone, 0.5–2.1 % for dead leaves, the sine star and bar groups; the per-point flagged fraction is #477's (0.69 % over 197 544 points), a display pixel being flagged when any of its ~36–100 points is. Finding: the frame-filling lattice meets the label's integer and third-unit glyph coordinates exactly on some rows (3.8 % of the label's points flag); a cost, not an error. Details and the SwiftShader table in docs/WEBGPU.md.
  - **Timing:** unmeasured on a GPU (#475). Tests: `test/display-view-composite-gpu.test.ts` (emulation: the fixtures, flagged fraction per element, the #480 thresholds, the point recovery against the composite kernel at 197 544 points, records uploaded once, the probe gate, `prepareDisplayView` with `"auto"`/`"require"`, `"off"` byte-identical to the caller-scene form, `supports()`, lattice refusals, the WGSL), `test/display-view-gpu-option.test.ts` (render-time fallback, dispose), `test/webgpu/display-view.webgpu.ts` (SwiftShader), and an opt-in app-size case in `test/display-view-speed-gpu-full.test.ts` (`PHOTIVRA_DISPLAY_VIEW_APP_SCENE=1`). Docs: `docs/WEBGPU.md`, `docs/DISPLAY_VIEW.md`, `docs/QUICK_START.md`. Also removes a leftover merge-conflict marker from this changelog.
- **Display view: the Speed kernel on the GPU (#478), the renderer behind `prepareDisplayView(request, { gpu: "auto" | "require" })` for the chart presets.** No result changes with the default `gpu: "off"`, and none for requests the kernel does not cover (AHD, diffraction, caller scenes, coarser views: the CPU reference, labelled `unsupported-on-backend`); the GPU session registers the renderer when it loads unless a caller registered one. `src/gpu/wgsl-display-view-speed-kernel.ts` renders the display view's exact area mean without diffraction (the 2 × 2 box pixel aperture, bilinear demosaic, chart materials, the identity or positive Reinhard tone curve) one display pixel per invocation: the footprint's real pixels and overlap weights, every native site's expected electrons from the material lookup at the four query points and a float64 table, the readout moments and white clip, white balance, highlight clip, colour matrix, tone curve and clip to [0, 1] with the skewness term, the expected value, the Stein covariance with the closed-form B_c and the residual; the whole region in one dispatch when it fits the band. The host (`src/gpu/display-view-speed-gpu.ts`) computes every constant quotient in float64 (overlaps over the scale, axis sums over the squared scale, 1/Σw²) and finishes each pixel with the reference's own float64 functions: the quantization term, **the seeded noise draw (bit-identical to the CPU: the same stream, seed and portable normals)**, the Cholesky factor, the clipped centre, the sRGB encode and the rounding; a sample equals the CPU's except where the moments' bounded difference crosses a code boundary (at most one code). Clipped-normal moments are evaluated in standardized, cancellation-free forms (algebraically the reference's). The material lookup is a module (`DisplayViewGpuMaterialModule`, the seam of #477); `display-view-chart-material-module.ts` provides it for the eight 2.0 chart presets from the chart kernel's classification with a doubled safety factor, and flagged display pixels are recomputed with the reference. The renderer implements #481's `DisplayViewGpuRenderer` (`createDisplayViewSpeedGpuRenderer`, `displayViewSpeedGpuRendererFactory`, the self-check case `display-view:speed:checkerboard-13x9`) and refuses AHD, diffraction, caller scenes, coarse (stratified) views and footprints above 6 real pixels per axis with `unsupported-on-backend`. `DisplayViewSetup` gains an optional `gpu` field (the expected signal's input and the resolved chart) that the CPU renderer ignores.
  - **Bounds** (docs/WEBGPU.md, "Display view (Speed) on the GPU"): expected value 2·(γ_64 + 2^-40) relative plus a running absolute term for the clip steps (1 400E per clipped standard deviation per clip side), variance 2·(γ_80 + 2^-40) plus 36 000E per clipped variance, with E = 2^-23 (one WGSL rounding in either direction, #471); Reinhard adds 256E and 512E. Measured per pixel against the CPU reference on nine small fixtures and the 24 MP 6 µm frame at 2028 × 1352 (float32 emulation, and SwiftShader for the small ones): every component inside its bound using at most 4.1 % of it; ΔE2000 at most 4.3e-5, at most 3.3e-4 noise standard deviations, σ within 2.9e-4 relative at the white clip and 6e-6 elsewhere.
  - **Timing: TBD-TIMING.** No GPU time is measured (SwiftShader is not a GPU); the owner's hardware run (#475) records it. Measured on this host: the host finishing costs 1.22 µs per display pixel (3.4 s for a whole 2028 × 1352 view, one thread; the quantization term's `portablePow` 0.56 µs, the draws 0.28 µs, the encodes 0.22 µs), a floor of this design that the doc discusses.
  - Tests: `test/display-view-speed-gpu.test.ts` (emulation: bounds, ΔE2000 and σ units, flagged pixels, banding and regions, the draw, the support check, the self-check, `prepareDisplayView({ gpu: "auto" })` with the renderer registered), `test/display-view-speed-gpu-full.test.ts` (2028 × 1352), `test/webgpu/display-view.webgpu.ts` (SwiftShader, 10 tests). The display-view hash locks are unchanged.
- **Preview acceptance harness for the GPU display view, built against the CPU path (#480; the gate of #478 and #479 in the #473 epic).** Measurement tooling only; no result changes.
  - **The script:** `node scripts/accept-display-view-gpu.mjs` renders the app's display-view request (24 MP 6 µm, the 2 × 2 box, a caller material scene with the stand-in label, f/8; the five fixture charts at 2028 × 1352 and 2800 × 1867, Speed and Quality: 20 cases) with a "reference" producer and a "candidate" producer and compares the two noise-free expected images per pixel: ΔE2000 between the sRGB display colours (the engine's own CIEDE2000 and CIELAB with the sRGB space of `resolveRgbColorSpace("srgb")`) and the expected-value difference of each component in units of the reference's noise σ. It reports the fraction within ΔE2000 1, the maximum and mean ΔE2000, the maximum |Δ|/σ, the maximum difference in codes and the identical-pixel fraction, writes a difference image per case (the engine's PNG encoder, |Δ| in codes × 16, "Difference image, not a capture" in its text metadata) and prints pass or fail per threshold (parameters; defaults from #473: 99 % within ΔE2000 1, none above 2.3, no pixel beyond 1 σ). The "no structured difference at 1:1" check is the owner's visual review of the listed images. `--timing` adds the candidate's whole-view time and the reference timed as the benchmark does (prepare, sampled 96 × 96 parts, extrapolated whole view); the CPU pool's wall time is measured in the app, not here. `--record <name>` writes `docs/validation/<name>/` in the format of the October 26 record. The reference is always the CPU display view; `--candidate path/to/producer.mjs` selects another producer module (contract in `scripts/lib/display-view-cpu-producer.mjs`), where a GPU producer plugs in later.
  - **Self-check (the acceptance of #480):** with the CPU display view as the candidate, all 20 cases at both sizes show exact equality: every expected value, noise σ and drawn sample identical, ΔE2000 0 and |Δ|/σ 0 in every pixel, every threshold passed (`docs/validation/display-view-acceptance-self-check-2026-10-27/`; Node 24.21.0, one process per case, 4-vCPU Xeon under load from other work, 22 minutes; whole-view renders 17–23 s in Speed and 32–49 s in Quality; difference images not committed, all black, 52–100 KB each).
  - **Shared code:** the app request shape, chart, stand-in label and parts of `scripts/benchmark-display-view.mjs --app` moved unchanged to `scripts/lib/display-view-app-request.mjs` (the benchmark re-exports them; its rows render the same request). The reduction, thresholds and difference image live in `scripts/lib/display-view-acceptance.mjs`, tested in `test/display-view-acceptance.test.mjs` on synthetic arrays and on colour identities computed from the definitions (no published CIEDE2000 test pairs are asserted, as `THIRD_PARTY.md` records). Docs: `docs/WEBGPU.md` and `docs/DISPLAY_VIEW.md`, "Preview acceptance".

- **Display view: the engine API through which `prepareDisplayView(...).render()` chooses the GPU or the CPU reference, and labels which ran (#481).** No result changes: the option defaults to `"off"`, and no GPU display-view renderer exists yet (#478, #479), so every render is still the CPU reference. This is the plumbing those kernels slot into.
  - **The option:** `prepareDisplayView(request, { gpu, gpuDevice })`. `gpu: "off" | "auto" | "require"` (default `"off"`) in the accelerator's words: `"auto"` is `backend: "webgpu-f32"` with `fallback: "cpu-reference"`, `"require"` is `fallback: "fail"`. `gpuDevice` is a worker's `navigator.gpu` to acquire a device from, or an `ImageKernelAccelerator` whose device the view shares and leaves to its owner; without it the engine acquires one device per prepared view, and the new `prepared.dispose()` releases it. The realm's `setWebGpuEnabled(false)` vetoes both GPU modes (`webgpu-disabled`). Until a renderer exists, `"auto"` runs the CPU reference labelled `unsupported-on-backend` and `"require"` fails with it, and no device is requested. The GPU code loads on demand, so bundles on the default do not contain it.
  - **Device handling:** one device per prepared view, shared by its parts; the request's `signal` aborts the acquisition and a render's `signal` its dispatch; GPU renders of one view run one at a time (concurrent renders wait); a lost device falls back to the CPU for that render and the rest of the view (`device-lost`), or fails with it in `"require"`.
  - **Conformance at run time:** before a device's first display-view render a short self-check runs once: the built-in cases run the existing `webgpu-f32` convolution kernel on two small seeded images against the float64 reference within its a-priori bound, then the renderer's own cases. A failure keeps the view on the CPU (`conformance-failed`) with the adapter and the failing case recorded.
  - **The label:** `diagnostics.fast` of a display view gains `execution` (`DisplayViewExecution`): `ImageKernelExecution`'s fields plus `gpu`, `adapter` (the device's `GPUAdapter.info`) and `conformance`. A CPU render keeps `backend: "cpu-reference"` and `assurance: "engine-reference"`; a GPU render reports `webgpu-f32`, its bound and adapter, `diagnostics.fast.assurance` becomes `approximation-with-a-priori-bound`, and the assumption `view.execution` is added, so an app can show "estimated on the GPU" and the comparison rule holds.
  - **The renderer contract** (internal, `src/facade/display-view-gpu.ts`, for #478): `DisplayViewGpuRenderer { id, supports(request), render(part), conformanceCases? }`, registered by a factory per device through `setDisplayViewGpuRendererFactory`. The only implementation is the test fake.
  - **Accelerator:** `ImageKernelAccelerator` gains `adapter` (its device's `GPUAdapter.info`, null for `cpu-reference`); new type `ImageKernelAdapterDescription`; `ImageKernelFailureReason` gains `conformance-failed`.
  - **Tests** (`test/display-view-gpu-option.test.ts`, with the fake WebGPU device and a fake renderer): the choice, the veto, the handle forms, the self-check and its failure paths, the fallback on loss, disposal, single flight, the abort and the label; `"off"` equals `simulateDisplayView` byte for byte and the display-view hash locks are unchanged. No hardware run yet (the development host has no GPU).
  - New root exports (types): `DisplayViewGpuMode`, `PrepareDisplayViewOptions`, `DisplayViewGpuFallbackReason`, `DisplayViewGpuConformance`, `DisplayViewExecution`, `DisplayViewFastReport`, `ImageKernelAdapterDescription`. Docs: `docs/DISPLAY_VIEW.md` ("Rendering on the GPU"), `docs/WEBGPU.md` ("The three GPU entry points"), `docs/USAGE.md`, `docs/QUICK_START.md`; API reference regenerated.

- **GPU chart radiance for every composite-chart element and for mask layers (#477; prerequisite of the GPU preview, #473).** No result changes: the float64 reference is untouched, and every GPU value is still the reference rounded once to float32.
  - **The kernel:** a second `webgpu-f32` chart-radiance kernel classifies `composite` charts, the 2.3 elements as plain charts (`dead-leaves`, `bar-groups` with numerals, `hyperbolic-wedge`, `zone-plate`, `slanted-squares`, `line-grid`, `fiducial`), the sine-profile Siemens star, and declared `material-layers` scenes; the eight 2.0 presets as plain charts keep their kernel. Every decision carries an a-priori bound (E = 2^-23 per WGSL rounding, 2.5 ULP per division, the point's low float32 part, 4× safety, 10^-14 slack) and flags the point for host recomputation when it is not decided. The zone plate's phase and the stars' sector tests run in double-float32 on hi + lo points; a star is a table of sector boundary directions with each sector's level read from the reference; cos is a Taylor polynomial in bound arithmetic. No WGSL `sin`, `cos` or `atan2` decides a material. A device probe checks round-to-nearest, unreassociated arithmetic once per accelerator and refuses the kernel otherwise (`unsupported-on-backend`). A scene's records are uploaded once per accelerator (keyed by the scene's data and aspect, four kept) and reused by later calls. `evaluateChartRadiance` consults `getWebGpuEnabled()` on every call (off: the reference runs, labelled `webgpu-disabled`).
  - **Declared material scenes:** `ChartMaterialLayerScene` (`kind: "material-layers"`: a chart under up to 16 shape-mask layers of polygons and annuli in the mask's own units, each with a 64 × 16 cell index) and `resolveChartMaterialLayers({ scene, aspect })`, which gives the float64 `materialAt`, the material list and `callerScene` (the same scene as a caller material scene for `simulateCapture`). `ChartRadianceBatchInput.scene` accepts it; the plan gains `layers` and `materials`. An application describes its printed label as a layer; the engine holds no label.
  - **Measured** (float32 emulation and SwiftShader, one element of every kind at an application-like placement, pixel centres of a 2028 × 1352 view): every unflagged value equalled the reference rounded once; flagged fractions 0 for twelve element kinds, 0.02 % for dead leaves and the hyperbolic wedge, 0.46 % for the zone plate and 0.50 % for the grey ramp, 0.013 % inside a label layer; on SwiftShader 0.21 % for the bar star (pixel centres on its diagonal sector boundaries) and 0.39 % for the zone plate, the rest at or below 0.31 % (the 1 % finding threshold is not reached). Details in `docs/WEBGPU.md`, "Composite charts, chart elements and mask layers". Finding (#471, not this kernel): at 8 of 198 recomputed bar-star points, Node's and Chromium's `Math.atan2` differ by one unit in the last place, so the two realms' float64 references disagree at points within that rounding of a sector boundary; the stage test records these as `realmDisagreements`. The per-fixture rollout extends to an all-elements composite (pinned method error measured on float64).
  - **Tests:** `test/chart-composite-gpu.test.ts` (per-element conformance and flagged fractions, the all-elements composite per element, plain 2.3 presets, layers resolution against the full shape test, malformed scenes, record packing and star tables, upload reuse and release, the probe refusal and retry, domain and limit refusals), `test/webgpu/stages.webgpu.ts` and `test/webgpu/rollout.webgpu.ts` (SwiftShader), `test/webgpu-rollout.test.ts` (CI subset). `test/chart-elements.test.ts` now expects the 2.3 presets to run on `webgpu-f32`.
  - New root exports: `resolveChartMaterialLayers`, `CHART_MASK_INDEX_GRAIN`, `CHART_MATERIAL_LAYER_LIMITS` and the types `ChartMaterialLayerScene`, `ChartMaskLayer`, `ChartMaskShape`, `ChartMaskPolygon`, `ChartMaskAnnulus`, `ResolvedChartMaterialLayers`, `ResolvedChartMaskLayer`, `ResolvedChartMaskShape`. Not done in this change: the hardware-device runs of #475 for the new kernel.
- **One boolean to turn the engine's GPU use on or off (#474).** No result changes: the GPU was already opt-in per call, and this adds the simple form of the request and one switch for the whole realm.
  - **The option:** `createImageKernelAccelerator({ webgpu: true })` is `backend: "webgpu-f32"` with `fallback: "cpu-reference"` (add `fallback: "fail"` to fail instead of falling back), and `{ webgpu: false }` is `backend: "cpu-reference"`. `webgpu` and `backend` exclude each other; `backend` is now optional when `webgpu` is given. The explicit form is unchanged.
  - **The switch:** `setWebGpuEnabled(false)` keeps every accelerator in the JavaScript realm on the CPU reference whatever callers ask. A request for `webgpu-f32` then runs the reference with the new `fallbackReason` `webgpu-disabled`, or throws `ImageKernelExecutionError` with that reason in fail mode, and no adapter is requested. `setWebGpuEnabled(true)` is the default; `getWebGpuEnabled()` reads it; anything but a boolean is refused with `InvalidConfigurationError`. A Web Worker has its own switch. An accelerator created while the switch was on keeps its device. Every GPU path added later (the preview and fast-capture work of #474) consults the same switch.
  - **Tests** (`test/image-kernel-accelerator.test.ts`): the boolean form resolves to the explicit form and rejects the mixed and non-boolean forms; with the switch off a working (fake) GPU is never asked for, the label and fail reason are `webgpu-disabled`, and the reference's bytes are returned; an accelerator created while on keeps its device after the switch is turned off.
  - New root exports: `getWebGpuEnabled` and `setWebGpuEnabled`; `ImageKernelAcceleratorOptions` gains `webgpu`; `ImageKernelFallbackReason` gains `webgpu-disabled`. Docs: `docs/WEBGPU.md` (Contract) and `docs/USAGE.md`.

- **WebGPU conformance suite in CI, a hardware record and per-stage timing summaries (#476, items 2–4).** Tooling and documentation only; no engine result changes.
  - **CI:** a new workflow, `.github/workflows/webgpu.yml` (job `webgpu conformance (SwiftShader)`), runs `npm run test:webgpu` with `PHOTIVRA_WEBGPU_REQUIRED=1` in Playwright's Chromium (pinned `playwright@1.63.0`, Chromium build 1243, installed in the job; no npm dependency added) on Google SwiftShader. It runs on pull requests that change `src/gpu/`, `test/webgpu/`, `vitest.webgpu*.config.ts` or the workflow, on every push to `main` and on manual dispatch, so its cost stays bounded (about four minutes a run). It checks the kernels' arithmetic against the float64 reference; it measures no GPU speed.
  - **Hardware record:** `docs/WEBGPU_DEVICES.md`, one row per hardware run (device, adapter, driver, browser, OS, engine commit, suite, result, timings file), seeded with the owner's Apple M5 Pro runs from #277 and #471 (6–24 MP timings of October 26 and 27, 2026, and the conformance run that passed 82 of 89 tests); the October 27 timing report is kept as `docs/validation/webgpu-devices/2026-10-27-m5-pro-bench.json`. `docs/WEBGPU.md` ("Running on hardware", "Timings at 6–24 MP", "Browser support and running the suite") and `docs/DEVELOPERS.md` link it.
  - **Timing summaries:** `npm run bench:webgpu` and `npm run bench:webgpu:hardware` print, after the JSON report, one line per frame and stage with the GPU milliseconds, the CPU milliseconds (with `PHOTIVRA_WEBGPU_TIMING_CPU=1`) and their ratio CPU ÷ GPU (`test/webgpu/timing-summary.ts`, computed from the report; the measurements are unchanged). Tested in `test/webgpu-timing-summary.test.ts` against the values posted on #277. Both WebGPU Vitest configurations now use the verbose reporter, because Vitest 5's default reporter hides a passing test's console output, which is where the suites print the adapter, the measured maxima and these summaries.

### Fixed

- **GPU: the composite chart kernel's device probe names what differs, and a device that fuses multiply-adds runs an fma product path (the owner's Apple M5 Pro run of October 27, 2026).** The first hardware run of the preview acceptance harness (`npm run accept:gpu:hardware`, Apple M5 Pro, Chrome, WebGPU on Metal, engine `main` at 14f9032) refused all 26 cases: every case is a `material-layers` scene, and the composite kernel's double-float32 probe failed ("does not evaluate the composite chart kernel's double-float32 arithmetic as written (reassociated or fused)"); 5 of the 26 were reported as the harness's cleanup error instead (below). The same day's `test:webgpu:hardware` run failed its 27 composite tests with the same refusal and passed the other 138. WGSL lets an implementation fuse a multiply and an add into one rounding and reassociate (W3C WGSL § 15.7.5 "Reassociation and Fusion"), and lets `fma` be unfused (§ 15.7.2, § 17.5.32); which of these Metal does is **not known until the owner's re-run** (a hypothesis, not a finding).
  - **Diagnostics.** The probe now also evaluates an fma TwoProduct and an fma double-word product, compares every component with its exact value (the double-word products with the written-order evaluation for each allowed contraction of their cross-term sum), and returns a `ChartCompositeProbeRecord` (new root types `ChartCompositeProbeRecord`, `ChartCompositeProbeComponent`, `ChartCompositeProbeMismatch`): the device class (`exact`, `contracted`, `reassociated`, `other`), the product path, whether `fma` is fused, and per component (TwoSum `s.l`, TwoProduct `m.l`, double-word add `a.l`, double-word multiply `q`, and the fma path's `mf.l`, `qf`) the count and input indices that differ, with the first eight differences' float32 bits. The refusal's message carries the same in one line. `DisplayViewExecution` gains `compositeProbe` (the record, or null when the render did not run the probe), on GPU renders and on the CPU fallback of `"auto"`; the error of `"require"` carries it as `probe`.
  - **The fma path.** TwoProduct as fma(a, b, −p) and a double-word product that never adds a rounded product (hi = fma(a.h, b.h, t), lo = fma(a.h, b.h, −hi) + t), so a fusion cannot change it; within 9u² of the exact product to first order (measured at most 5.3u²), inside the declared 2^-40. The composite kernel and the display view's composite material module are compiled with Dekker's path when its probe passes (so an unfused device keeps its results and flags bit for bit: no CPU byte changes, every hash lock holds), else with the fma path when it passes, else the device is refused as before. Every other place that might rely on unfused evaluation is shown unaffected or covered (docs/WEBGPU.md); the bound arithmetic stays valid under fusion, since a fused operation rounds once.
  - **Evidence** (emulation; no hardware yet): the fake device gains a fused-contraction mode (every multiplication an addition or subtraction consumes, through `let` bindings and calls, fused into one rounding, with `fma` fused or unfused) and a reassociation mode. Under contraction the old probe's criterion fails as on the M5 Pro, the new one reports `contracted` and picks the fma path, and composite radiance (44 800 queries per scene) and the Speed (8 fixtures; the six frame-filling ones on a 48 × 36 region) and Quality (2 regions) display views of the #491 fixtures render with no more flagged pixels than unfused: ΔE2000 at most 4.7 × 10⁻⁵ (Speed) and 1.9 × 10⁻⁴ (Quality), every component inside its bound, the #480 thresholds met. With an unfused `fma` the device is refused as `contracted`, under reassociation as `reassociated`. On SwiftShader the probe reports `exact` and keeps the Dekker path; SwiftShader's `fma` is not fused (`fmaFused: false`), so there the fma path is compiled (kernel and both display-view shaders) but its values cannot be checked. Tests: `test/chart-composite-contraction.test.ts`, `test/display-view-composite-contraction.test.ts`, `test/webgpu/stages.webgpu.ts` (the probe record and both paths on the device). The emulation's `bdiv` bound now uses the kernel's 5·E term (it had 2.5·E); no emulation test changed.
  - **The re-run found reassociation**, which the fma path does not survive: on the probe-fix commit the M5 Pro's probe reported class `reassociated` (TwoSum `s.l` 15 of 16 inputs, `m.l` 12, `a.l` 15, `q` 13, every differing low part zero; the fma components matched). See the next entry.
- **GPU: a rounding barrier keeps Metal's compiler from rewriting the composite chart arithmetic; composite charts and `material-layers` scenes now render on the GPU on the Apple M5 Pro.** Every operation of the double-float32 error-free transforms and every value of the bound arithmetic is wrapped in `ob(x) = bitcast<f32>(bitcast<u32>(x) ^ zero)`, `zero` a uniform word the host sets to 0 (`params.zero`, `lattice.zero`, the probe's `probe_zero`), which a compiler cannot see through, so it can neither regroup nor fuse across it (W3C WGSL § 15.7.5). XOR with 0 changes no bit: on a device that already evaluates as written (SwiftShader, the emulation) values, flags and bytes are unchanged, and no hash lock changes. **Measured on the M5 Pro** (one run each, engine `9ce630b` with the barrier): the probe reports `exact` on the Dekker path, every component bit-exact; both composite scenes equal the reference at every unflagged query (77 640 each; 75 and 81 flagged); `npm run accept:gpu:hardware` PASS, 26 of 26 on `webgpu-f32` (100.00 % within ΔE2000 1, largest ΔE2000 0.0010, largest |Δ|/σ 0.002, 8-bit codes equal to the reference's in every pixel); `npm run test:webgpu:hardware` 167 of 167. Render times of that run (informational, one run): GPU 2.2–16.3 s per view against the CPU reference's 9.1–27.3 s, except dead leaves in Quality (21.7 s against 23.6 s at 2028 wide, 28.4 s against 25.1 s at 2800 wide). Tests: `test/chart-composite-barrier.test.ts` (every shader variant reads its zero word, no operation of the transforms is unwrapped, the host writes 0). Another device is still judged by its own probe.
- **Tests: the composite emulation fits the coverage shards again.** The arithmetic models of `test/helpers/fake-webgpu-composite.ts` had made the default (round-to-nearest) emulation about 5.5 times slower under V8 coverage (`test/display-view-composite-gpu.test.ts` 95 s → 519 s), and the new contraction tests rendered full views (1 370 s), so two coverage shards hit their 15-minute limit. The nearest model now runs its bound arithmetic and double-word blocks without a call per operation (519 s → 111 s; the same arithmetic, operation for operation), and `test/display-view-composite-contraction.test.ts` drops the unfused renders that `test/display-view-composite-gpu.test.ts` already makes and renders the six frame-filling Speed cases on a fixed 48 × 36 region, where the contracted render must flag no more pixels than the unfused one (measured: equal), keeping the full view for the fixed-size charts (1 426 s → 192 s for both contraction files).
- **`npm run test:webgpu` and the acceptance harness: the browser cleanup no longer fails a case (`ENOTEMPTY` on macOS, the same M5 Pro runs).** `test/webgpu/chromium.ts` removed the Chromium profile right after SIGKILL, while the browser's processes could still write to it. The cleanup (`cleanupBrowser`) now waits for the process to exit (up to 10 s), removes the profile with five retries 200 ms apart, and logs a failure instead of throwing, so a cleanup problem can no longer turn a case's result into an error. Tests: `test/webgpu-chromium-cleanup.test.ts` (a fake child that exits late, a removal that fails, a process that never exits).
- **The acceptance harness prints the composite probe per case**: its class, the product path the composite kernel ran with, and the differing components with their inputs, on a GPU render and on a refusal alike, and records it with each case's execution label.
- **GPU display view (Speed): the variance bound names the output quantization term (#496).** The host evaluates the quantization variance q(m) = s(e)²·Δ²/12 at the GPU's mean, so it moves by up to 6.04·Δ²/12 per unit of mean error; the Speed host now adds Σ(w/A)²·(6.04·Δm + the segment-join jump)·Δ²/12, doubled, to each display pixel's absolute variance term, as the Quality host does (#479). Before, this was covered only incidentally by the γ_80 relative term. No computed value, CPU result or hash lock changes; only `varianceBound.absolute` and the per-pixel variance bounds grow. On the Speed fixtures every component stays inside its bound; the largest fraction of the variance bound used falls from 4.0 % to 3.9 % on the chart presets and from 4.1 % to 4.0 % on the composite fixtures (Reinhard at the white clip: 28.7 % before and after). Docs: `docs/WEBGPU.md`, the Speed derivation table. Test: `test/display-view-speed-gpu-quantization.test.ts`.
- `npm run test:webgpu`: the Chromium driver now polls the DevTools target list for the first page instead of reading it once; Chromium can print its DevTools endpoint before `about:blank` is registered, which failed one CI run of the suite with "Chromium exposed no page target" (#488).
- **WebGPU sensor stage and Siemens star: the `webgpu-f32` kernels no longer depend on correctly rounded division or on the order of float32 sums, and their margins are derived from the WGSL accuracy table (#471).** The first hardware run (Apple M5 Pro, Metal) found unflagged sites that differed from the reference in every regime with a non-unit gain, and one Siemens-star boundary point in the wrong sector. The CPU reference, its hashes and every `cpu-reference` result are unchanged.
  - **Assumptions, restated.** `docs/WEBGPU.md` now states the W3C WGSL "Floating Point Accuracy" table (§15.7.4, with citation) as the only assumption: WGSL fixes no rounding direction, so one `+ − ×` is within one ULP (ε = 2^-23 relative, not 2^-24); `/` is 2.5 ULP; `sqrt` inherits `1/inverseSqrt` (4.5 ULP); `exp`, `log` have their table bounds; and an implementation may reassociate. The doc derives every sensor-stage margin from it in a new section, "Sensor-stage margins (derivation)".
  - **Sensor kernel.** The integer part of signal/gain and of the digital-gain product is now formed in 32-bit integer arithmetic from host-computed 12-bit pieces (mantissa, exponent, exact scale), so no exact floating-point split depends on the evaluation order; the INL offset uses host-computed segment slopes instead of a division; the Box–Muller and PTRS quotients carry the 2.5 ULP bound; every multi-term sum carries the order-independent bound (n − 1)·ε·Σ|terms|; and the margins are written in ε. The flagged share rises modestly: on the SwiftShader conformance corpora (256 × 128 sites) from 95–117 to 109–144 flagged sites per regime (0.3–0.4 % → 0.3–0.4 %), and the inexact digital gain from 804 to 823 (its flags are the exact half-code ties of 1.3 × integer); the fixed-pattern variants from 104–129 to 131–154 and 1443 to 1466. No unflagged site differs.
  - **Siemens star.** The sector is found by a binary search on cross-product signs against the host's float64 boundary directions, in the half-plane chosen by the sign of v; the kernel calls no transcendental function. The failing point itself turned out to be a realm difference, not a GPU error: ECMAScript does not fix the last bit of `Math.atan2`, Node 24 and Chrome 153/155 differ by one ulp there, and the suite's point placed exactly on a sector boundary classifies light in Node and dark in the browser (SwiftShader and Metal alike). The GPU had flagged it and recomputed it with the browser's reference. The conformance suite now compares against the reference of the browser realm and reports realm differences, which must be flagged boundary points; the doc records the dependence.
  - **Evidence.** `test/webgpu-adversarial-arithmetic.test.ts`: the fake device's float32 emulation gains an adversarial arithmetic (random rounding direction for every `+ − ×` and conversion, division off by up to 2.5 ULP, `sqrt`, `log`, `exp` at their table bounds, random summation order and a reassociated INL step); on the six sensor regimes, their fixed-pattern variants (128 × 64 sites, three seeds) and all eight chart presets no unflagged site or point changes, and a dense Siemens-star boundary sweep (every boundary at twelve radii, exact, one float32 ulp off, 10^-9 and 10^-5 off, the u-axis, the ±π cut and signed zeros) equals the reference. The SwiftShader suite (`npm run test:webgpu`) passes (89 tests). **The hardware re-run on the M5 Pro is pending** (#475); the sensor failures do not reproduce on SwiftShader, which divides exactly, so for them the emulation is the evidence until then.
  - Internal layout change only: the sensor kernel's auxiliary table (`SENSOR_AUX`, three words per piece, INL slopes) and one more uniform (the largest INL knot code). A digital gain outside [2^-60, 2^60] is now `unsupported-float32-domain`.

## 2.10.0 — published October 27, 2026

A minor release: one exact-or-fast flag for every slow option (no option has a fast method yet, so every result is still exact), export and import of the display view's AHD correction states so workers can share them, and faster display-view prepares and parts and faster Quality captures. Samples, RAW codes and files are the same as 2.9.0; captures and display views gain the `diagnostics.fast` report.
- **New:** `fast`, `SIMULATE_CAPTURE_FAST_OPTIONS` and `diagnostics.fast` (#395, stage 2). `serializeDisplayViewCorrectionStates`, `bindDisplayViewCorrectionStates` and three `PreparedDisplayView` methods share the AHD correction states between workers (#447); no speed-up is claimed until the app measures it.
- **Faster prepare** (Node, one thread): `prepareDisplayView` after an aperture change takes 54–67 ms instead of 378–430 ms in Quality (#443), and after an ISO, white-balance or shutter change 9–16 ms instead of 37–45 ms at 6 µm f/11 (#446).
- **Faster parts and captures** (Node, one thread, each against the build before it): Quality display-view part medians −8 to −14 % (#441), −3 to −11 % (#445) and −3 to −8 % (#442); Speed parts −4 to −7 % (#442) and up to −9 % whole-view CPU (#444); the AHD demosaic stage −40 % (#448); the app's Quality 96 × 64 detail tile median 128 → 115 ms (#449, first part) and 116 → 95 ms (#449, second part), then 102 → 90 ms with the verification sites' chain re-validating less (#453). Browser wall time is not measured.
- **Compatibility:** eight new root exports (1,742); new optional `fast` fields and an `output.demosaic` record form; `lens.diffraction`'s `aperture` key is deprecated in favour of `kind`. Query points use a portable `hypot3`, unchanged on V8 (#452).

### Added

- **One exact-or-fast flag for every slow option (#395, stage 2): `fast`, `SIMULATE_CAPTURE_FAST_OPTIONS` and `diagnostics.fast`.** No option has a fast method yet, so every result is the same as before.
  - **The flag:** `fast?: boolean` on the `simulateCapture` request (and so on `simulateDisplayView` and `prepareDisplayView`, which take the same request). `false` or omitted is exact, the engine reference; `true` asks each listed option for its fast method, a measured, bounded approximation. An option's record `fast` overrides the top-level flag for that option only.
  - **The options:** `SIMULATE_CAPTURE_FAST_OPTIONS` lists `lens.diffraction`, `sensor.antiAliasing`, `sensor.pixelAperture.box` and `output.demosaic.ahd`. Each takes a record with `fast`: `lens.diffraction` `{ kind: "circular-aperture", kernelRadiusSamples?, fast? }`, `output.demosaic` (new record form) `{ kind: "bilinear" | "ahd", fast? }`, and the existing `sensor.antiAliasing` and `sensor.pixelAperture` records gain `fast?`. An option without a fast method accepts the flag, runs exact and reports `false`.
  - **The report:** captures and display views carry `diagnostics.fast = { requested, applied, assurance }`: whether `fast: true` was given anywhere, each listed option that ran (true where its fast method ran) and `engine-reference` or `approximation-with-a-priori-bound`. The WebGPU image-kernel execution record gains `fast` (`false` for `cpu-reference`, `true` for `webgpu-f32`).
  - **Same output:** every request gives the same samples, RAW and files as before; a new test (`test/fast-flag-convention.test.ts`) checks each listed option with the flag on, off and overridden, and enforces the convention documented in `docs/API_STYLE.md`, "Exact and fast modes".
  - New root exports: `SIMULATE_CAPTURE_FAST_OPTIONS` and the types `SimulateCaptureFastOption`, `SimulateCaptureFastReport` and `SimulateCaptureDemosaicRecord`.

- **Display-view benchmark and validation on a device-pixel request (#454).** Measurement and documentation only; no result changes.
  - **Benchmark:** `node scripts/benchmark-display-view.mjs --app` times a 2028 × 1352 view of a 24 MP, 6 µm frame with the 2 × 2 box, a caller material scene and a stand-in label, prepared once and rendered in 96 × 96 parts centre first, in Speed and Quality at f/8 and f/11. It prints per-part medians and maxima, µs per display pixel, the estimation method, AHD-corrected pixels, the load average, the Node version and the commit; with `DIST_B` it runs a second build interleaved. Measured on 2.9.0 (Node 24.21.0, one thread, 4-vCPU Xeon): Speed about 0.09 s per part, Quality about 0.18 s, prepare 0.2 s and 0.5 s. The 2.6.0 whole-view table is now labelled as the 2.6.0 record.
  - **Validation set F:** `node scripts/validate-display-view.mjs --set F` (outside the default run) checks the view at device-pixel widths on the full-frame (2028 wide) and medium-format (4000 wide) sensors. Speed passes every limit. Quality misses two, now recorded in `docs/DISPLAY_VIEW.md` and `docs/validation/display-view-2026-10-26/`: the predicted noise is 1.13–1.20 of the reference's (the known limit, #379), and at the Siemens star's centre the view's AHD result differs from the capture's by 5.1 codes RMS, at most 34 (full frame).
  - **Test:** parts of a prepared device-pixel view of a caller material scene with the box and the Quality options equal separate `simulateDisplayView` calls, by SHA-256 (`test/display-view-prepared.test.ts`).

- **Display view: export, import, collect and compute of the AHD low-signal correction states, so workers can split and share them (#447).** No result changes.
  - **Why:** each correction state costs 27–30 ms (2048 drawn neighbourhoods through the AHD steps; Node, one thread, measured for #447), and the states are kept per JavaScript realm. Each Web Worker of an app computed the same states again, and each worker's first part waited for all of them: 897 states for one 48 × 48 part at the centre of the app's Quality view at 6 µm ISO 400.
  - **The API:** `serializeDisplayViewCorrectionStates()` returns one `{ key, gridKeys, values }` entry per cached setup (an `Int32Array` of grid keys and a `Float64Array` of three values per state, 28 bytes per state, both transferable). `bindDisplayViewCorrectionStates(entries)` adds the states a setup does not hold yet and returns the count added. It checks every entry first (a non-empty key, grid keys in [0, 97³), 3 × that many finite values) and fails with an `InvalidConfigurationError`, leaving the cache unchanged. The cache's bounds apply as in a render (4 setups, 65 536 states each), so import only keys a prepared view reported. `PreparedDisplayView` gains `correctionKey()` (null without AHD), `collectCorrectionStates(view)` (the grid keys of every state a render of the view reads, from a render pass that records them instead of computing them; it returns no image and leaves the cache untouched) and `computeCorrectionStates(gridKeys, { signal })` (computes the given states as a render does, stores them and returns them; it yields and can be aborted like `render`). Documented in `docs/DISPLAY_VIEW.md`, "AHD at low signal", with a two-worker example in `docs/USAGE.md`.
  - **Same output:** renders are unchanged. The state computation moved, unchanged, from the render into a shared function used by the render and `computeCorrectionStates`. Samples, expected values, noise, every diagnostic (including `sceneLookups` and `ahdCorrectedPixelCount`) and the assumptions are identical (SHA-256) to the previous build on 12 renders: the issue's comparison set (the app's Quality request at ISO 3200 at a frame corner and in the chart area, at 1.4 µm in 16 bits at the centre, at 6 µm ISO 400 on the coarse 192 × 128 view at the centre and the bottom-right corner, and at 6 µm ISO 200 and ISO 400 at the centre in 8 and 16 bits; spectral patches with mirror borders at 2 µm ISO 1600; a radiance-function scene at 1.4 µm ISO 3200; dead leaves with the Reinhard tone curve at 4 µm ISO 6400 in 16 bits). Each of the 12 also has the same hash when its states are collected, computed in two halves in two cleared caches (one half in reversed order), exchanged by export, `structuredClone` and import in reversed order, and then rendered; the collect pass returned exactly the states of the cold render (0 to 914 per render). The existing hash locks pass unchanged. New tests in `test/display-view.test.ts` render a region after importing a neighbour's states in reversed order and after merging two realms' sets, and compare it with a cold render. They also check that the collect pass returns exactly the states a cold render computes, that two realms hold the same bits for common states, and that the import rejects malformed states and leaves the cache unchanged.
  - **Measured** (the app's Quality request, one 48 × 48 part at the view centre, a fresh process per run, against the previous build a58cbe8, three rounds alternating the builds; Node 24.21.0, one thread, 4-vCPU Xeon, load average 0.6–1.0): the per-state cost (cold minus warm render time over the states) is unchanged, 25.10–25.30 → 25.07–25.29 ms at 6 µm ISO 400 (764 states) and 27.4–30.9 → 27.4–29.2 ms at ISO 200 (32 states). The collect pass took 209–217, 126–132 and 76–77 ms in three successive calls, against 129–139, 100–105 and 94–98 ms for a warm render of the same part. `structuredClone` of the exported set (764 states, 21,392 bytes) took 10–11 µs at the median and 15–16 µs at the 90th percentile of 200 clones; serializing it took 0.19–0.21 ms. No speed-up is claimed: any gain in the app depends on its workers splitting and exchanging the states (Photivra/apps#113), which has to be measured in the browser.
  - **Exports:** `serializeDisplayViewCorrectionStates` (the export), `bindDisplayViewCorrectionStates` (the import) and the types `DisplayViewCorrectionStateSet` and `DisplayViewCorrectionStateKeys`; root exports grow from 1,738 to 1,742. The two functions take the `serialize` and `bind` verb families of `docs/API_STYLE.md` (no new verb family).

### Faster, same output

- **Display view, exact path with diffraction (device-pixel views such as the app's Quality parts): each native site's value, material and readout moments are computed once per render (#441).**
  - **What changed:** a real pixel's demosaic reads 27 native sites (AHD) or 7 (bilinear), and each site was read through the expected signal and clipped to its readout moments again for every real pixel that reads it, about 25 times per site on the app's Quality request. A per-render ring of native rows over the part's columns now keeps each site's expected electrons, chart material and moments after its first read; a new internal `markReads` tells the expected signal's window which of its sites a real pixel read from the ring, so `diagnostics.sceneLookups` is the count reading them would give. Also: no jitter stream on the exact path (it never draws one), the site moments read the slot arrays instead of taking boxed arguments, a record's unwritten fields are zeroed one by one instead of filling the whole record, and two-argument maxima replace a four-argument `Math.max`. The ring is used only where the expected signal fills its windows (chart materials with diffraction); coarse (stratified) views, views without diffraction (Speed, where the ring measured 2–4 % slower on the `--app` request) and radiance scenes with diffraction keep the per-read path and allocate no ring. Memory: 7 arrays of about 44 bytes per ring entry; for a 96 × 96 part at 3 native pixels per display pixel about 16 native rows × 300 columns, about 0.2 MB per render, and never more than 2^18 entries (about 11.5 MB; above that the ring is off).
  - **Same bytes:** samples, expected values, noise, every diagnostic (including `sceneLookups` and `siteEvaluations`) and the assumptions are identical (SHA-256) to the previous build on 224 renders: the `--app` request of `scripts/benchmark-display-view.mjs` in Speed and Quality at f/8 and f/11 (centre, corners, edges and the label area), 16-bit output, coarse stratified views (K = 4), mirror borders, ISO 3200 and a 1.4 µm sensor with the AHD correction, dead leaves with the Reinhard tone curve and a radiance-function scene, rendered in sequence, separately and concurrently. The existing hash locks pass unchanged. A new test (`test/display-view-site-ring.test.ts`) checks overlapping and adjacent parts of one prepared view in both orders and concurrently against separate calls and the whole view, with mirror borders and the AHD correction, and that `markReads` gives a filled and a direct window the lookup count and later reads of `site`.
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon, load average 1.0–1.7, `DIST_B=… node scripts/benchmark-display-view.mjs --app`, 30 of 294 parts, 3 repeats per build, two separate runs, builds alternated): Quality part medians 169–194 → 148–164 ms at f/8 and 177–187 → 154–164 ms at f/11 (−8 to −14 %); Speed, where the ring is not used, within ±3 %. Browser wall time is not measured here.
- **Display view prepare and captures: diffraction kernels are kept by value, so an ISO, white-balance or shutter change reuses them (#446).**
  - **What changed:** the per-node site diffraction kernels (`prepareDisplayView`, the capture's tabulated RAW path and the object-space diffraction convolution) were cached by the identity of the PSF record, which the facade builds anew for every request, so every prepare resolved them again. They are now kept by value: the key is the whole `createDiffractionLimitedPsfProfile` input (aperture, focal length, f-number, focus, spectral nodes, pitch, kernel radius, field extent, profile id), the PSF record's other fields and the query's wavelength, pitch and radius. The last four optics settings are kept (least recently used out first; about 2.7 MB with 20 spectral nodes at the 32-site radius); each caller still gets its own copy. An aperture, focal-length, focus, pitch or radius change resolves the kernels again.
  - **Same bytes:** a kept kernel is the same pure function of the same inputs; a new test (`test/site-diffraction-kernel-cache.test.ts`) checks that kept and freshly resolved kernels are equal element by element (`Object.is`) for pitches 1.0–8.4 µm and f/1.4–f/22, that a change of any input misses, that writing to a returned kernel changes nothing later, and that prepares after an ISO, white-balance or shutter change and captures after a prepare render the bytes of a cold run. Samples, RAW codes, diagnostics without timings and assumptions are identical (SHA-256) to the previous build on 55 cases (229 digests, including the whole result without timings): the `--app` request of `scripts/benchmark-display-view.mjs` in Quality through ISO, white-balance, shutter, f-number and focus changes, the 1.4 µm sensor at f/8, f/22 at 6 µm, captures on the tabulated path and on the object-space diffraction path.
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon, load average about 1.2, the app-request shape in Quality, five rounds in one process alternating the two builds; ranges): `prepareDisplayView` after an ISO change 37–45 → 9–16 ms at 6 µm f/11, 76–84 → 10–12 ms at 6 µm f/22 and 241–276 → 15–19 ms at 1.4 µm f/11; after a white-balance change 38–41 → 9–11 ms, 77–88 → 10–12 ms and 241–279 → 16–17 ms; after a shutter change 37–41 → 9–13 ms, 76–121 → 10–12 ms and 234–305 → 15–19 ms. Browser wall time is not measured here.

- **Display view and tabulated capture: the scene lookup count of a filled window is computed once per group shape (#445).**
  - **What changed:** `diagnostics.sceneLookups` (and the capture's tabulated `providerEvaluationCount`) counts, for each filled window (chart materials with diffraction), the lattice points the per-pixel lazy caches would have looked up, a box dilation of the window's computed sites per lattice group. The count is a function of those sites and each group's rectangle and cache sizes only, so a group shaped like an earlier one now takes that group's count (on the app's Quality request all four groups have one shape), in both the bit-mask and the general branch; the OR of the site rows that reach a cache row comes from prefix and suffix ORs of the row masks, computed once per window; and a window whose every site was computed, with no site read outside it (the capture path's windows), counts every point of its caches without dilating. No image value is computed by this count.
  - **Same bytes and the same count:** samples, every diagnostic (`sceneLookups` compared explicitly) and the assumptions are identical (SHA-256) to the previous build on the `--app` request of `scripts/benchmark-display-view.mjs` in Speed and Quality at f/8 and f/11 (centre, corners, edges and the label area), coarse stratified views (K = 4), mirror borders, ISO 3200, a 1.4 µm sensor, dead leaves and a radiance-function scene. A new test (`test/expected-signal-lookup-count.test.ts`) compares the open and closed windows' counts with a copy of the previous algorithm and with a brute-force count of the definition over seeded random window sizes on both sides of the 31-site bit-mask limit, windows at the raster edges, kernel radii, group shapes (four-spot, two-spot, different and random offsets), partial, banded and fully read windows, reads outside the window, repeated reads and `markReads`. The existing hash locks pass unchanged.
  - **Measured** (`DIST_B=… node scripts/benchmark-display-view.mjs --app`): Quality part medians 149–152 → 132–144 ms at f/8 and 155–158 → 138–156 ms at f/11 (−3 to −11 %; Node 24.21.0, one thread, 4-vCPU Xeon, load average 1.3, 30 of 294 parts, 3 repeats per build, builds alternated, against #441); Speed has no filled windows and is unchanged (84–91 → 85–90 ms). Browser wall time is not measured here.
- **Display view render loop: typed and flat per-render tables, so V8 keeps its optimized code (#442).**
  - **What changed:** in `renderDisplayView` the readout tables (`k`, `dark`, `c0`, `readStd`) and the homogeneity white (`labWhite`) are built with `Float64Array.from` instead of `.map`; the per-phase candidate tables are read from flat arrays of typed arrays (`phase * 2 + candidate`, and `* 3 + channel` for the slots and weights) instead of nested arrays; and a site's window offset is read from two per-render `Int32Array`s (`(slot % side) - reach`, `((slot / side) | 0) - reach`, computed once) instead of a modulo and a division per site read. The number of candidates (1 bilinear, 2 AHD) is now checked to be the same for every phase. Keyed loads on the earlier tables met several array shapes, and V8 discarded the whole function's optimized code on them (`wrong map` deoptimizations) several times per view: with `node --trace-deopt --trace-opt`, one run each against #441, 15 → 2 over 36 parts of the app's recorded Quality request (completed TurboFan compiles of the function 14 → 6), 9 → 2 over 24 Quality Siemens-star parts and 16 → 4 over 24 Speed ones. The `exit from OSR'd inner loop` deoptimizations vary from run to run and are not claimed. Memory: two `Int32Array`s of at most 49 entries and four small arrays of references per render.
  - **Same bytes:** the tables hold the same doubles and integers and every operation runs on the same values in the same order. Samples, expected values, noise, every diagnostic (including `sceneLookups` and `siteEvaluations`) and the assumptions are identical (SHA-256) to the previous build on the 224-render set of #441 (the `--app` request of `scripts/benchmark-display-view.mjs` in Speed and Quality at f/8 and f/11 at the centre, corners, edges and label area, prepared parts in sequence and concurrently; 16-bit; coarse stratified views, K = 4; mirror borders; ISO 3200 and a 1.4 µm sensor with the AHD correction; the Reinhard tone curve; a radiance-function scene). The existing hash locks pass unchanged. A new test (`test/display-view-render-tables.test.ts`) checks the offset tables against the modulo and division and that the flat tables hold the nested tables' own arrays.
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon, load average 1.3, 30 of 294 parts, 3 repeats per build, builds alternated, `DIST_B=… node scripts/benchmark-display-view.mjs --app`, against #441): Quality part medians 148–156 → 143 ms at f/8 and 154–155 → 149–151 ms at f/11 (−3 to −8 %); Speed 84–87 → 79–81 ms at f/8 and 83–91 → 80–84 ms at f/11 (−4 to −7 %). Browser wall time is not measured here.

- **Display view without diffraction (the Speed path): one-material samples are replayed there too (#444).**
  - **What changed:** the display view replays the recorded terms of a sample whose demosaic sites all read one chart material (the one-material memo), but the expected signal reported the material only on the diffraction path, so every Speed sample was computed in full. Without diffraction a site now records whether all its query points (four with the 2 × 2 box) read one material, and the signal's direct ring and window cache keep that material beside the site's value, so the memo applies to chart materials (presets and caller material scenes) on the Speed path. Radiance scenes are not tracked. A sample whose sites read two materials cannot be replayed, so from the first site of a second material on it takes the site statistics at once instead of in a second pass, which limits the extra work on parts with no one-material samples (the Siemens-star centre).
  - **Same bytes:** a one-material site sums the same operands in the same order as every other such site of its channel, so a replayed sample adds exactly the terms it would have computed; a site's statistics depend on that site only, so taking them earlier changes no bit. Samples, every diagnostic (including `sceneLookups` and `siteEvaluations`) and the assumptions are identical (SHA-256) to the previous build on 120 regions of 28 requests: the `--app` request of `scripts/benchmark-display-view.mjs` in Speed and Quality at f/8 and f/11 (star centre, label area, step wedge and square patches, line grid, corners, edges and the 24 × 24 region of #440), 16-bit output, ISO 3200, a 1.4 µm sensor, coarse stratified views at K = 4 and 16, mirror borders, four-spot anti-aliasing and AHD without diffraction at ISO 100 and 3200, the dead-leaves and Siemens-star presets, and radiance-, reflectance- and material-function scenes; expected values and noise too on 7 of them, and RAW codes and images of 6 captures. A new test (`test/display-view-speed-material.test.ts`) checks the reported material on ring misses, ring hits and window-cache hits against the query points, that one-material sites of a channel hold one value, and that radiance scenes are not tracked, and locks five Speed renders (caller material scene with mirror borders, a corner part at 16 bits, the stratified estimator, AHD at ISO 3200 and a radiance scene) to hashes recorded before the change. The existing hash locks pass unchanged.
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon, load average 0.8–1.6, `DIST_B=… node scripts/benchmark-display-view.mjs --app`, 30 of 294 parts, four repeats per build, builds alternated, against #445): Speed whole-view CPU, extrapolated from the sampled parts, 31.2–32.1 → 29.1–32.0 s at f/8 and 31.0–31.8 → 28.8–30.1 s at f/11 (up to −9 %); part medians 82–87 → 73–84 ms and 83–89 → 76–89 ms; the fastest parts (one material) 7.9–8.5 → 6.7–6.9 µs per display pixel. **Slower:** the Siemens-star centre part, whose samples read two materials and are never replayed, still pays the tracking: alone in a process (`PARTS=1`, six repeats, including JIT warm-up) 230–342 → 246–341 ms at f/8 and 202–262 → 234–271 ms at f/11; without the guard that takes such a sample's statistics inline it was 260–335 ms at f/8. Quality already tracked the material and is unchanged (part medians 133–147 → 131–135 ms at f/8, 136–142 → 135–141 ms at f/11). Browser wall time is not measured here.

- **Display view prepare: the channel response runs the sensor chain once per channel, and a chart, illuminant or illuminance change keeps it (#443).**
  - **What changed:** the channel response (electrons per unit spectral radiance at each spectral node, used by `prepareDisplayView`, `simulateIdealReference` and the capture's tabulated RAW path) ran the facade's environment chain once per spectral node and channel plus once per channel to find the nodes: 63 runs on a 20 nm request. It now runs it once per channel, with unit radiance at every node, and reads each node's electrons from that node's own rate term times the exposure time. The chain is planned as engine-owned, photo-only data, as the capture path already does. The cached response is keyed without the scene bindings (scene, illumination and material profiles), which are checked but never enter its numbers, so a chart, illuminant or illuminance change reuses it; an aperture, shutter, focus or sensor change still recomputes it. ISO and white-balance changes already reused it.
  - **Same bytes:** the per-node sums are compensated sums of per-node terms, so the earlier one-node runs returned exactly that node's term. Samples, RAW codes, diagnostics (including `sceneLookups`) and assumptions are identical (SHA-256) to the previous build on 84 cases: the `--app` request of `scripts/benchmark-display-view.mjs` in Speed and Quality at f/8 and f/11 in five regions each, a sequence of prepares with aperture, shutter, chart, illuminant, illuminance, ISO and white-balance changes in Speed and Quality, captured regions with diffraction, a 1.4 µm capture, a DNG, two ideal references and a radiance-function scene. A new test (`test/channel-response.test.ts`) compares each node's value with the earlier one-node runs (`Object.is`) over tiers, pitches, filters, box sizes, apertures, shutters, spectral steps, illuminants, scene kinds and exposure modes, and checks that a chart, illuminant, illuminance or scene change keeps the entry with the maps and bytes of a cold run. The existing hash locks pass unchanged.
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon 2.80 GHz, load average 1.3; the app-request shape of `scripts/benchmark-display-view.mjs --app`, five rounds in one process alternating the two builds, each round a new f-number and shutter): `prepareDisplayView` after an aperture change 378–430 ms → 54–67 ms in Quality and 110–142 ms → 15–19 ms in Speed; after a shutter change 379–420 → 55–69 ms and 112–118 → 18–20 ms; after a chart change 379–435 → 34–39 ms and 108–115 → 6–7 ms; after an illuminant change 370–385 → 35–47 ms and 108–120 → 6–7 ms; after an illuminance change 373–405 → 28–37 ms and 112–124 → 7–11 ms. Each worker of an app prepares once per settings change, so this is time before its first part. Browser wall time is not measured here.
- **AHD demosaic: an interior fast path and no per-pixel allocations (#448).**
  - **What changed:** `createAhdDemosaicTask` read every neighbour through the reflect-101 border mapping and created two closures and four small arrays per pixel. Sites whose neighbourhood lies inside the plane (two sites from the edge for the directional greens, one for the colour differences, homogeneity maps and 3 × 3 sums) now read their neighbours by direct index offsets, where the mapping returns its argument anyway; border sites keep the mapping. The homogeneity loop keeps its 16 differences in locals instead of nested arrays, and the colour matrix entries are read once. Every floating-point expression keeps its operands, order and grouping.
  - **Same bytes:** a new test (`test/processing-ahd-exactness.test.ts`) compares `data` and `direction` bit for bit with a reference copy of the previous algorithm on seeded mosaics of every size from 3 × 3 to 7 × 7 and larger odd sizes, all four CFA phases, and windows of one frame at even and odd offsets including every border, and locks SHA-256 hashes recorded before the change. RAW codes, samples and PNG bytes are identical (SHA-256) for Quality captures (diffraction, four-spot anti-aliasing, AHD) of a 1024² region of a 24 MP frame, the four frame corners with margin and mirror borders, odd offsets, 16-bit output, ISO 3200, a 1.4 µm sensor and whole small frames, and for display views with AHD, which do not run this task.
  - **Measured** in Node, one thread, before and after interleaved: the demosaic stage (`diagnostics.timingsMs.demosaic`) of a 1024² Quality region of a 24 MP frame 594–678 ms → 350–361 ms (−40 %, median 601 → 358 ms; five rounds, fresh processes, the two builds alternated, the second capture of each process). Run directly on the demosaic task (nine rounds, one process): a 1028² plane 450–505 → 272–331 ms (median −38 %), a 100 × 68 plane, the 96 × 64 detail tile with its margin, 3.0 → 1.7 ms (median −43 %). Inside a whole 96 × 64 tile capture the demosaic stage's own timing (11–21 ms) varied more than that and showed no measurable change. Display views, the preview and the Speed preset (bilinear demosaic) do not run this task.
- **Captures with diffraction keep the diffraction profile across calls, and the tabulated RAW loop does less work per site (#449, first part).**
  - **What changed:** `simulateCapture` built the diffraction profile (`createDiffractionLimitedPsfProfile`) on every call, so every region part and detail tile of one request built the same one again. The profiles are now kept across calls by the content of their input (aperture, focal length, f-number, focus, the spectral nodes, pitch, kernel radius, field extent and profile ID), the last 8, as the channel responses already are. Each call gets its own copy of the kept record, as mutable as before, so a caller's change to `request.diffraction.profile` never reaches another call. Metering reads the CIE 1931 ȳ values of its 81 nodes from a table built once instead of evaluating the colour-matching functions for each of the 256 zones. In the tabulated RAW loop, a schedule whose opening and closing boundaries are both simultaneous (the global shutter) reads the exposure window once for the region instead of once per site; rolling-shutter schedules still read it per site. The sensor stage of each verified CFA phase reads its readout constants once, keeps the dark Poisson draw's threshold e^(−mean) while the dark mean repeats, does the ADC arithmetic inline when there is no integral non-linearity (with one it calls `adcTransfer` as before) and reuses one output record; it is checked against the full site computation at the verification sites, as before.
  - **Same bytes:** RAW codes, saturation flags, black levels, saturation codes, samples, PNG and DNG bytes, diagnostics without timings and assumptions are identical (SHA-256) to the previous build, on the first and a repeated call in one process, for the app's Quality and Speed requests: the 96 × 64 detail tile, the 192 × 128 detail box, a 1024² region of a 24 MP frame, the frame corners with margin and mirror borders and odd offsets, 16-bit, PNG and DNG output, ISO 3200, a 1.4 µm sensor, whole small frames, a rolling shutter, a radiance-function scene, two captures awaited together, and three display-view parts. The existing hash locks pass unchanged. New tests: `test/capture-set-up-caches.test.ts` (the profile is built once for the parts of a request, any changed input misses and matches a cold run, the cache keeps 8, a caller's change to the returned record does not reach the next call, concurrent captures match sequential ones, the metered luminance keeps its bits, and the exposure window is read once for a global shutter and per site for a rolling one, with the same codes for a still scene) and `test/native-site-readout-flat.test.ts` (every site equals `calculateNativeRawSite` with fixed-pattern noise, digital gain, integral non-linearity, extra read-noise components, saturation and dark means of 0, 8 and 80 e⁻).
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon, load average about 1.3, five rounds alternating the builds, a fresh process per scenario, warm calls): the app's Quality 96 × 64 detail tile median 128 → 115 ms (range 94–170 → 95–145 ms; `timingsMs.raw` median 96 → 92 ms); the 192 × 128 box and a 1024² Quality region within ±3 % (medians 177 → 172 ms and 2520 → 2468 ms). In a CPU profile the profile cache saves 1.5–2 ms and the colour-matching table 3.5–4.5 ms per call. With #446's kernel cache the larger saving the ticket measured on the PSF set-up is already in main.
- **Captures with diffraction keep the expected signal's chart tables across calls (#449, second part).**
  - **What changed:** the tabulated RAW path built the expected signal's tables (the materials, the lattice groups of the query offsets, the per-group, per-channel combined diffraction kernels over every spectral node, and each material's whole-kernel sum) for every `simulateCapture` call, because they were kept per input object and every call builds a new one; every region part and detail tile of one request built the same tables again. For chart materials and caller material scenes the tables are now also kept by their content: every number they are built from (the spectral nodes, the channel responses, the query offsets and weights, the kernel radius and taps, each material's reflectance or radiance and the white radiance), compared bit for bit, the last 4. Each call still gets its own window state (each lattice group's window cache and its position and size, the bands, the site rings and the lookup bookkeeping), and the lattice material rings, which depend on the scene's lookup function, stay per input, so two captures or a capture and a display view awaited together share only the tables, which are never written after they are built. Radiance scenes are not kept by content. Single `simulateDisplayView` calls of one request share the tables the same way; a prepared view already kept them for its renders.
  - **Same bytes:** RAW codes, saturation flags, black levels, saturation codes, samples, PNG and DNG bytes, diagnostics without timings (including `providerEvaluationCount` and `sceneLookups`) and assumptions are identical (SHA-256) to the previous build, on the first and a repeated call in one process, for the app's Quality and Speed requests with a printed label: the 96 × 64 detail tile, the 192 × 128 detail box, a 1024² region of a 24 MP frame, the frame corners with margin and mirror borders and odd offsets, 16-bit, PNG and DNG output, ISO 3200, a 1.4 µm sensor, whole small frames, a rolling shutter, a radiance-function scene, two captures and a display-view part awaited together, and display-view parts of the `--app` request of `scripts/benchmark-display-view.mjs` in Speed and Quality at f/8 and f/11. New tests (`test/expected-signal-table-cache.test.ts`): region parts of one request build the tables once and match a cold run; a changed f-number, pixel pitch, spectral step or material list misses and matches a cold run bit for bit, as does a change of any one number of the tables' input (including the sign of a zero tap); equal inputs read with their windows interleaved give the values and lookup counts of fresh tables; two captures and a display view awaited together give the bytes of sequential runs; the cache keeps 4, least recently used out first.
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon, load average 0.5–1.3, five rounds alternating the builds, a fresh process per build and request, six warm calls after a cold one, against #444): the app's Quality 96 × 64 detail tile 92–174 → 74–135 ms per call, median 116 → 95 ms (`timingsMs.raw` median 94 → 77 ms); the 192 × 128 detail box 136–195 → 125–181 ms, median 160 → 153 ms (`timingsMs.raw` median 124 → 114 ms). The first call per settings still builds the tables (cold calls 301–326 → 306–317 ms and 370–377 → 362–373 ms). The display view's `--app` rows (prepared views, five repeats) are unchanged: part medians 68–73 ms in Speed and 124–135 ms in Quality with both builds. Browser wall time is not measured here.
- **Captures of chart and material scenes: the tabulated RAW path's four verification sites skip re-validating engine-built records, and the diffraction convolution fills its lattice from one material lookup per point (#453).**
  - **What changed:** every tabulated `simulateCapture` call runs one site of each CFA phase through the environment chain to verify the tabulated electrons and to reproduce the readout. That chain re-validated, at each of its 656 queries per site (the app's Quality request), records the engine had built and already validated: the full provider-result parse, the scene-binding profile checks and the optical bridge's profile, focal length, f-number, focus and working f-number checks, plus a result envelope per query and one per site. It now runs through an internal engine-owned execution (`executeEngineOwnedEnvironmentPhotoSignal`): the first query runs every check as before, later queries keep every per-query check (result values, request and result identities, wavelength basis, transmission, filters, field throughput, finite irradiance) and skip only those re-validations; the photo signal is formed by the same code from the same values. With diffraction, the verification's object-space convolution filled each lattice point once per spectral node through `radianceAt`; for chart presets and caller material scenes, where `radianceAt(u, v, λ)` is `materialRadiance(chartMaterialAt(u, v), λ)`, it now looks the material up once per point and takes each node's value from one `materialRadiance` call per material present, and the shifts × nodes convolutions of a band share one validation of their geometry (each still checks its own samples and kernel). Radiance and reflectance function scenes keep the per-point fill. The per-frame (rather than per-part) verification the ticket also discusses is not part of this change.
  - **Same bytes:** RAW codes, saturation flags, black levels, saturation codes, samples, PNG bytes, diagnostics without timings (including `providerEvaluationCount` and `sceneLookups`) and assumptions are identical (SHA-256) to the previous build, on the first and a repeated call in one process, for the app's Quality and Speed requests with a printed label: the 96 × 64 detail tile, the 192 × 128 detail box, a 1024² region of a 24 MP frame, the frame corners with margin and mirror borders and odd offsets, 16-bit, PNG and DNG output, ISO 3200, a 1.4 µm sensor, whole small frames, a rolling shutter, a radiance-function scene, two captures awaited together, and three display-view parts. The existing hash locks pass unchanged. New tests (`test/tabulated-verification-chain.test.ts`): each tabulated call runs the chain at exactly four sites, and their photo signals equal the full executor's bit for bit (Speed, Quality, a spectral material scene with a chart size, spectral patches with a rolling shutter in a region, ISO 3200 at 1.4 µm); a tabulated signal off by 10⁻⁶ relative at one CFA phase is rejected and the capture gives the environment path's bytes; `radianceAt` equals `materialRadiance(chartMaterialAt)` bit for bit over a lattice at six wavelengths for every chart preset (with spectral materials where the preset takes them), with and without a fixed-size surround, and for material scenes; the material fill gives the per-point fill's convolved values bit for bit; the shared-geometry convolutions equal `calculateIrradianceConvolution` and reject bad arrays with its messages.
  - **Measured** (Node 24.21.0, one thread, 4-vCPU Xeon, load average 0.4–1.6, five rounds alternating the builds, a fresh process per build and request, one cold and six warm calls, against #449's table cache): the verification span (the four sites' chain, timed with two trace points in a copy of each build, 25 warm calls per process) 32.8–73.5 → 22.7–55.8 ms, median 43.2 → 27.0 ms, on the app's Quality 96 × 64 detail tile and 35.0–67.8 → 23.5–47.7 ms, median 39.3 → 25.4 ms, on the 192 × 128 detail box. Per call: the tile 84–170 → 75–121 ms, median 102 → 90 ms (`timingsMs.raw` median 79 → 67 ms); the box 127–172 → 110–159 ms, median 158 → 137 ms (`timingsMs.raw` 114 → 99 ms); the Speed tile median 32.6 → 29.0 ms. The 1024² Quality and Speed parts are unchanged (medians 2295 → 2296 ms and 990 → 993 ms): the verification is a fixed cost per call. Browser wall time is not measured here.

### Changed

- **The capture's query points have the same bits in every JavaScript engine (#452).** Its three-argument norms (the environment ray, its unit-direction checks, pupil-sampled aperture rays and the display view's copy of the query point) use a new internal `hypot3`: V8's own three-argument `Math.hypot` sequence written as correctly rounded operations. On V8 (Node, Chromium) every capture, RAW code, file and display view is unchanged; on JavaScriptCore and SpiderMonkey the query points move to V8's bits where their `Math.hypot` differs. This is a portability change, not a speed-up: no end-to-end gain was measured. The display view still takes other native `Math` inputs from the capture (`docs/DISPLAY_VIEW.md`, "Same bytes in every engine").
  - **Tests:** `test/portable-hypot3.test.ts` locks fixed bits that hold in every engine, including the non-finite rules, and on V8 compares `hypot3` with `Math.hypot` on 10^6 seeded triples across magnitude regimes (0 differences).

### Deprecated

- **`lens.diffraction`'s `aperture` key (#395): use `kind`.** `{ aperture: "circular-aperture" }` is still accepted, with the same result, until 3.0.0; giving both `kind` and `aperture` is an error.

## 2.9.0 — published October 26, 2026

A minor release: new functions for writing a whole-frame DNG from region parts and a Print JPEG in strips, and a faster display view and Quality preview. Results are the same as 2.8.1, except display views and binned frames whose diffraction cells have β ≥ 32, which change in the last bits.
- **New:** `serializeSimulatedCaptureDngFromParts` joins region parts' RAW into a DNG with the bytes of one whole-frame run. `createPrintJpegStrip` and `composePrintJpegStrips` write a 1:1 Print JPEG's rows on separate workers and join them into the bytes of `createPrintJpegTask`. In the Photivra app, on four browser workers:
  - a 24 MP DNG takes 23.8 s instead of 79.1 s (Speed) and 46.2 s instead of 158.0 s (Quality);
  - a 24 MP JPEG takes about 20 s instead of 32–35 s (Speed) and about 40 s instead of 53–59 s (Quality).
- **Faster preview:** in the app's Quality preview (Chromium, four workers), the quick frame takes 0.7 s instead of 4.0 s, and the fully sharp preview 65 s instead of 170 s.
- **Faster captures:** a 24 MP chart capture takes 16.4 s instead of 18.5 s, and with AHD 28.5 s instead of 33.6 s (Node, one thread), with the same bytes.
- **Compatibility:** five new root exports (1,734); no option, default or result field changes. `createDisplayViewExpectedSignal`, which is internal, takes an optional span hint.
- **Known limit** (line added after release, #400): the Quality noise limit of 2.6.0 remains (#379), unchanged from 2.8.1; 2.9.0 did not fix it, and no release is scheduled for the fix.

### Added

- **A Print JPEG written in strips: `createPrintJpegStrip` and `composePrintJpegStrips`.** At 1:1, a Print JPEG's rows can be coded on separate workers and joined into the file `createPrintJpegTask` writes for the same plan and pixels, with the same bytes. Only each strip's first block depends on the strip before it, through its DC differences; the join codes that block and copies the rest of the strip's bits.
  - **Same bytes:** tests compare the joined file with the task's file for several splits, crops, quantization steps and a density. The Photivra app's 24 MP JPEG from strips equals the engine's whole-frame JPEG in Speed and Quality.
  - **Measured:** 24 MP, Node, one thread: the whole task 8.1 s; four strips 1.9 s each; the join 1.1 s for a 64 MB file. In the app (Chromium, four workers), writing the JPEG takes about 3 s instead of 9–12 s. A full-size Speed JPEG export takes 19.7–21.0 s instead of 32–35 s, and Quality 39.9–40.2 s instead of 53–59 s.
  - The whole-image JPEG writer and the strips share one block coder, and the existing byte-identity tests pass.
  - New root exports: `createPrintJpegStrip`, `composePrintJpegStrips`, and the types `PrintJpegStripInput`, `PrintJpegStrip` and `JpegStripBits`.

- **A whole-frame DNG from region parts (#391): `serializeSimulatedCaptureDngFromParts(options, parts)`.** A large DNG's RAW can now render in parallel: render region parts of the request (any format), pass each part's `raw` and `region`, and the function joins their native sites and writes the DNG exactly as `simulateCapture` writes it, with the same bytes. Parts must cover the native raster and agree where they overlap; a part from another request is refused. Parts take a fixed white balance and no `output.dng`; auto white balance and the capture time apply to the DNG options and are measured over the joined frame.
  - **Same bytes:** tests compare the joined DNG with the whole-frame DNG for bilinear and AHD, diffraction with the four-spot filter and the 2 × 2 box, auto white balance with a capture time, a reflectance-function scene and the environment path; on the Photivra app's 24 MP request both presets gave the same bytes.
  - **Measured** (24 MP, 24 parts of about 1024 pixels, Node, one thread): parts 58.1 s of CPU against 50.6 s for one whole render (Quality options 119.3 s against 113.6 s), join 2.6 s. On four workers the wall time is roughly a quarter of the whole render's.
  - New root exports: `serializeSimulatedCaptureDngFromParts` and the type `SimulateCaptureDngPart`.

### Faster, same output

- **Captures with AHD demosaic: development about 3× cheaper around the demosaic (#420).**
  - **What changed:** after the AHD demosaic, each output pixel looked up its native site through the full raster-point transform (validation and two new objects per pixel) and scanned a 7 × 7 square of saturation flags. The loop now steps along each output row from two transformed points, as the bilinear path already does, and finds saturated sites from a row-dilated mask: one column of 7 reads instead of 49, and none when no site is saturated. The demosaic itself is unchanged (capture AHD stays exact, #399).
  - **Same bytes:** samples, RAW and the highlight counts are identical (SHA-256) on a 24 MP Siemens star frame and on 2048² regions of Siemens star and dead leaves at seven exposures, from no clipped pixel through 144,548 and 3.6 million to all of them. A new test checks the saturated-pixel count against a 7 × 7 brute-force count from the RAW on frames where none, some or all pixels clip; reducing the reach by one site fails it.
  - **Measured** in Node, one thread, the 2.8.0 record's request (24 MP full frame, 6 µm, 50 mm f/8, 2 × 2 box, ISO 100) with `output.demosaic: "ahd"`, before and after interleaved: development of a 2048² Siemens star region 3.39–3.57 s → 2.32–2.35 s at 1/125 s (three runs); the whole frame 33.6 s → 28.5 s, development 18.0 s → 12.4 s with the demosaic at 10.1–10.3 s (one run).

- **Captures of chart and material scenes: the sensor stage allocates less per site (#418).**
  - **What changed:** the tabulated RAW path's sensor stage reseeds its charge and read-noise streams in place for each site instead of creating two new streams, sums the read-noise components in one loop instead of a mapped array, and returns each site's record without a second copy. The seeds, every draw and every addition are the same, in the same order.
  - **Same bytes:** RAW codes and samples are identical (SHA-256) on a 24 MP Siemens star and a dead-leaves frame; the bit-identity hash locks and the tabulated-path tests pass. A new test checks that a reseeded stream draws what a new one does for 137 seeds, including the fallback-state seed.
  - **Measured** in Node, one thread, the 2.8.0 record's request (24 MP full frame, 6 µm, 50 mm f/8, 2 × 2 box, ISO 100), built `dist`, before and after interleaved on the same host: RAW stage of a 2048 × 2048 centre region 3.21–3.24 s → 2.74–2.78 s (Siemens star) and 3.27–3.36 s → 2.80–2.89 s (dead leaves), three runs each; the whole frame 18.5 s → 16.4 s (RAW 15.5 s → 13.3 s), one run.

- **Display view parts: request tables kept across renders of a prepared view; bands sized to the part.**
  - **Kept tables:** a prepared view's renders share its expected-signal tables (lattice groups, combined kernels, each material's uniform sum) and its lattice material rings, instead of rebuilding them per render. They depend only on the request, and a ring entry only on its lattice point, so concurrent renders may share them.
  - **Band width:** a filled band is built as wide as the part's windows span, not the sensor's full width.
  - **Same values:** a hash of 24 of the Photivra app's Quality and Speed parts (samples, diagnostics and assumptions) is unchanged; concurrent renders of a Quality chart view equal separate calls.
  - **Measured:** a 1 × 1 render of the app's Quality view took 37 ms, of which 21 ms was tables and 10 ms the full-width band. The app's 48 × 48 Quality parts take 94–112 µs per display pixel instead of 115–130 µs (Node, one thread). In the app's Chromium preview (four workers), Quality becomes fully sharp in 65 s instead of 85 s, and in 71 s instead of 97 s after an f-number change; Speed is unchanged.

- **Display view refinement of chart scenes: taller lattice bands and a cheaper `sceneLookups` count.**
  - **Taller bands:** a filled window's band of lattice materials and change counts is built twice as tall (when it uses the lattice ring), so the next display rows' windows reuse its columns instead of rebuilding a full-width band per display row. A lattice point's material, and the number of material changes inside a rectangle, do not depend on the band's origin, so every value is the same.
  - **`sceneLookups` count:** the lookups a window's lazy cache would have made are counted from a bit mask per window row (a union of dilations is the dilation of the union) instead of marking and box-filtering the whole window per lattice group. Same count: checked against the previous method on every window of the measured band; the diagnostics are part of the display-view hash locks.
  - **Measured** in Node, one thread, the Photivra app's 24 MP request with its maker-label chart: one Quality refinement band (2028 × 32 of a 2028 × 1352 view) 6.1 s → 4.1 s, with the same result hash; Speed unchanged within run-to-run variation.

- **Display view of chart and caller material scenes: lattice materials kept across refinement windows; caller scene points no longer frozen.**
  - **Lattice rows kept:** at device-pixel sizes each display pixel's window spans its footprint (about 3 real pixels) plus the demosaic reach and kernel radius, so successive display rows re-read most lattice points. Each lattice group now keeps up to 128 rows of looked-up material indices (Int16 where they fit, about 3 MB for four groups of a 6000-site row) across the filled windows of a render; a material is a function of its lattice point alone, so the values are the same.
  - **Points not frozen:** caller `materialAt` and `evaluate` callbacks receive a new plain point object per call, which the engine does not read afterwards. `Object.freeze` on it took about 40 % of a chart lookup (268 → 160 ns in a micro-benchmark). The point was never documented as frozen; mutating it affects nothing.
  - **Same values:** all display-view hash locks and tests pass.
  - **Measured** in Node, one thread, the Photivra app's 24 MP request with its maker-label chart (with the app's own label-mask speed-ups): Quality 96 × 64 coarse frame at 4 × 4 samples 42.9 s → 30.2 s; one Quality refinement band (2028 × 32 of a 2028 × 1352 view) 10.1 s → 6.3 s.

### Faster, values within rounding

- **Diffraction kernels of large cells in real space from β = 32 (was 192).** The frequency-domain cell integration costs grow as β² (β = cell side × cut-off frequency); whole-frame and binned views of the app's Quality preset sit at β ≈ 60–190, where it took seconds per new f-number.
  - **What changed:** the real-space encircled-energy integration of 2.5 now runs from β = 32. Below x = 300 it evaluates J₀² + J₁² by Miller's backward recurrence, normalized by J₀ + 2ΣJ₂ₖ = 1 (DLMF §3.6(iii), 10.12.4; free); from 300 by the Hankel expansion as before.
  - **Values:** at β = 32–191 (radius 1–8) the real-space cells agree with the frequency-domain cells within 5.5e-13 (cell energies sum to 1) and change by under 1e-17 when the panel counts double; J₀² + J₁² matches Bessel's integral within 1e-11 relative at x = 0.5–12 346. Every native pitch up to 10 µm (β < 19) keeps the frequency-domain cells, so captures at sensor pitch are unchanged; binned and whole-frame views at β ≥ 32 change in the last bits. No capture hash lock changed. `quadrature.method` reports the real-space method for those wavelengths.
  - **Measured** in Node, one thread, the app's 48-pixel Quality quick frame of a 24 MP full-frame sensor on a fresh process: 3.99 s → 0.62 s (the profile's cell integration was 3.4 s). Over the nine f-stops of the 50 mm lens, fresh each: 14.0 s → 4.4 s in all, slowest stop 3.65 s → 0.90 s. Per cell: radius 4, β = 160: 2.4 s → 12 ms; radius 8, β = 191: 19.5 s → 81 ms.

## 2.8.1 — published October 25, 2026

A patch release: the same results as 2.8.0, faster. It fixes a 2.8.0 slowdown before a chart or material capture's first RAW tile and writes JPEGs about 3× faster.
- **Captures:** a 768-pixel Quality capture takes 5.6 s instead of 23.4 s on 2.8.0 (796 s on 2.7.0), and the slowest first tile measured takes 2.2 s instead of 24 s (Node, one thread).
- **JPEG:** a 24 MP JPEG is written in 5.0 s instead of 15.2 s, with byte-identical files.
- **No API change:** root exports are unchanged; results are the bytes of 2.8.0.

### Faster, same output

- **JPEG writing about 3× faster, the same bytes.** A 24 MP baseline JPEG took 15.2 s to write and now takes 5.0 s (Node, one thread); every file is byte-identical.
  - **1:1 Print JPEG:** where the output size equals the crop, each output pixel is one source pixel with weight exactly 1, so its sample is a function of its 8-bit code alone; `createPrintJpegTask` now takes it from a 256-entry table instead of the area-average accumulation.
  - **DCT:** the encoder computes the eight v coefficients of a column in one pass over the block. Each coefficient still adds the same IEEE products in the same order and is scaled in the same order, so the coefficients are identical.
  - **Checked:** identical SHA-256 of the files against 2.8.0 for 6000 × 4000, 1001 × 757, 9 × 7, 256 × 32 and 1543 × 1 images (smooth and noise); all JPEG hash locks pass.

- **Captures of chart and material scenes: a short start again (fixes a 2.8.0 slowdown before the first RAW tile).**
  - **Cause:** the tabulated path's four verification sites ran the full chain through the diffraction convolution windowed to the whole render, so its first band convolved the full width before any tile: 24 s for a Quality preview of the 5.6 mm phone sensor at 768 pixels and f/32, against 0.55 s on 2.7.0.
  - **What changed:**
    - the verification uses a convolution windowed to its own 2 × 2 block, whose values are bit-identical to the whole render's (the window contract of 2.6);
    - the whole-render convolution is built only when the environment path runs;
    - the per-channel spectral responses are planned once per channel and kept across calls with the same sensor, exposure and optics;
    - one wavelength's diffraction kernel is resolved once per PSF record, shared by the convolution and the tabulated signal.
  - **Same values:** a capture with warm caches, after another request, equals the same capture from a fresh start (new test); all hash locks pass.
  - **Measured** in Node, one thread, the app's requests tiled as the app renders them (24 MP full frame, f/8, unless noted), 2.8.0 → this change (2.7.0 for reference):

    | Request | 2.7.0 | 2.8.0 | Now |
    | --- | --- | --- | --- |
    | 48-pixel quick frame, Speed / Quality | 1.3 / 8.3 s | 0.87 / 5.5 s | 0.70 / 4.6 s |
    | 384-pixel capture, Speed / Quality | 43.9 / 193 s | 3.0 / 9.3 s | 1.1 / 2.4 s |
    | 768-pixel capture, Speed / Quality | 185 / 796 s | 11.5 / 23.4 s | 3.3 / 5.6 s |
    | 384-pixel Quality capture, 5.6 mm phone sensor, f/32 | 267 s | 25.4 s | 3.9 s |

    The 768-pixel Quality preview of that phone sensor at f/32 reaches its first RAW tile in 2.2 s (0.89 s on a repeated call) instead of 24 s.

## 2.8.0 — published October 25, 2026

A minor release that makes full-resolution captures of chart and material scenes about 50× faster (48–84× in the regions measured), and makes the display view exact at device-pixel sizes.
- **Faster captures, same bytes:** for chart presets and caller material scenes with a still, rectilinear camera, the RAW stage takes tabulated expected electrons and skips the per-site record pipeline. On every request tested, the samples, RAW codes and files are the bytes of 2.7.0.
- **Exact display view at device-pixel sizes:** a display pixel covering at most 25 real pixels is the exact area mean of the real pixels instead of a stratified estimate. Those views have new values (a deliberate reference change); the 155-case validation is the same as 2.6.0's or better.
- **Visible changes:** chart and material captures report a `raw.expectedSignal` assumption and count far fewer `providerEvaluationCount` evaluations; auto white balance no longer renders the RAW twice. Root exports are unchanged (1,727).
- **Known limit:** the Quality noise limit of 2.6.0 remains (#379), and its fix moves to 2.9.0.

Measured on one thread (24 MP frame, 6 µm, 50 mm f/8, 2 × 2 pixel averaging), with identical samples: a 512 × 512 Siemens star region takes 0.6 s instead of 31.7 s on 2.7.0 (Quality options: 2.8 s instead of 135 s); the whole frame takes 28.2 s as sRGB and 36.5 s as a JPEG.

### Faster, same output

- **Captures of chart and material scenes: tabulated expected electrons, 10–13× faster again; the same bytes on every frame tested (#394, step 2).**
  - **What changes:** a capture of a chart preset or a caller material scene, with a still, rectilinear, distortion-free camera (no rotation, lens projection or distortion, vignetting, pupil sampling or caller PSF), no longer runs each native site through the environment chain. It takes each site's expected photo electrons from the display view's tabulated expected signal: the same sum over the pixel-aperture nodes, anti-aliasing spots, diffraction taps and spectral nodes, formed in another order. The sensor stage is the native one, with each site's own seeds: dark charge, both Poisson draws, read noise and the ADC.
  - **Same result, by verification:** one site of each CFA phase still runs the full chain. Its readout must be reproduced bit for bit, and its tabulated electrons must agree with the chain's within 1e-9 relative; otherwise the capture takes the environment path. Electrons that differ in the last bit could, rarely, draw a different integer at a site; on every frame tested none did.
  - **Measured equality:** 0 differing RAW codes and 0 differing samples:
    - 1,052,676 native sites of a 24 MP frame in Speed, for dead leaves and for a material scene;
    - 272,484 sites with the Quality options;
    - every frame of the 2.0.0 hash locks.

    The verification sites agreed within 2 × 10⁻¹⁵ relative.
  - **Visible changes:**
    - a `raw.expectedSignal` assumption names the method and the verification;
    - `diagnostics.providerEvaluationCount` counts the verification sites' evaluator calls and the table's scene lookups (120 instead of 720 for a 6 × 6 frame);
    - auto white balance keeps the RAW instead of rendering it again, because its codes do not depend on the white-balance intent.

    The 2.0.0 hash lock's byte digests are unchanged; its assumption and diagnostics digests were re-recorded.
  - **Measured** on a 512 × 512 centre region of a 24 MP frame (6 µm, 50 mm f/8, 2 × 2 pixel averaging), one thread, one run each, against main with step 1:

    | Scene | Speed | Quality options |
    | --- | --- | --- |
    | Siemens star preset | 6.5 → 0.6 s | 37.5 → 2.8 s |
    | Siemens star as a caller material scene | 7.1 → 0.7 s | 40.4 → 3.0 s |

    The whole 24 MP frame on one thread now takes 28.2 s as sRGB (RAW 24.2 s, development 3.9 s), 36.5 s as a JPEG (encoding 11.2 s) and 75.7 s as a Quality PNG.
  - **Code:**
    - the expected signal moved to `src/facade/expected-signal.ts`, so capture-only bundles still leave out the display view;
    - the input setup is shared with the display view in `src/facade/expected-signal-setup.ts`, and the display view's hash locks are unchanged;
    - the RAW task is in `src/capture/native-environment-tabulated.ts`.

- **Captures of chart and material scenes: 3.6–8.3× faster RAW stage, no byte changed (#394, step 1).**
  - **Engine-built tiles without a private copy:** the native environment no longer `structuredClone`s the site records that `simulateCapture` builds for each tile. They are fresh engine records, never shown to supplied code or changed afterwards, so they are planned as engine-owned data directly. Shared records keep their identity, which also makes the template comparisons cheaper. Tiles from callers are still copied.
  - **Key taps:** for a chart preset or a caller material scene, the engine-built evaluator's result for a query is a pure function of the material at the queried plane point and the wavelength (with object-space diffraction, of the convolved lattice site and the wavelength). A verified lean template now plans its sites' taps as those keys instead of frozen requests, and takes each radiance from the key: chart materials from a table filled once per material and spectral node, lattice sites from the convolved band. Without a PSF a tap's key is the same at every spectral node, so it is found once per spatial node. The evaluator is not called for such taps; the evaluation count is still added, and the abort check still runs.
  - **Verified per template:** a template takes key taps only when its own site's key radiances equal every radiance of its full execution, tap by tap (`Object.is`). Key taps never apply with pupil rays, a lens field mapping, a caller reflectance or radiance function, or a batched provider. A tap that would need the full irradiance function (a non-finite or negative value, or a field throughput outside the fast path) sends its site through the full path before anything is counted. A caller `materialAt` that throws during key planning sends its site to the full path, which throws the same error.
  - **Tests:** a new test compares lean and full captures (samples, diagnostics counts, assumptions) for chart presets and caller material scenes in Speed and Quality, with a fixed-size chart, rotation, two temporal samples, a rolling shutter, vignetting and a region, and checks that key taps ran; and that lens field mappings and caller function scenes stay on request taps. All hash locks and facade fingerprints are unchanged.
  - **Measured** on a 512 × 512 centre region of a 24 MP frame (6 µm, 50 mm f/8, 2 × 2 pixel averaging), one thread, main before and this change after, one run each; samples identical:

    | Scene | Speed | Quality options (diffraction, four-spot filter, AHD) |
    | --- | --- | --- |
    | Siemens star preset | 31.7 → 6.5 s (4.9×) | 135.2 → 37.5 s (3.6×) |
    | Siemens star as a caller material scene | 58.6 → 7.1 s (8.3×) | 252.9 → 40.4 s (6.3×) |

    The material scene gains more because it now also takes the engine-built evaluator's shorter result parsing that chart presets had since 2.6.
- **Display view: a sample's terms written in place; the clock read less often.** Each real pixel's recorded terms went through a new typed-array view (`subarray`, then `fill`) and `Date.now()` was read per display pixel. The terms are now written straight into the real pixel's memo slot (a scratch buffer only for the first sample of a one-material key), and the clock is read every 16 display pixels and at each row's end; yield timing never changes the output.
  - **Same values:** 57 display views (Speed, a 2 × 2 box aperture and the Quality options; three presets, a caller material scene and a caller function scene; exact and stratified sizes) hash identically before and after: samples, expected values, noise and diagnostics. All hash locks pass.
  - **Measured:** four 32-row bands of the app's 2028 × 1352 view of a 24 MP frame (a caller material scene, Speed, 2 × 2 box aperture), one thread, median of five alternating runs: 4.31 s → 4.00 s (about 7 %). A line profile puts the rest of the time in the per-real-pixel statistics and the scene's material lookups (the caller's `materialAt` with the frozen point it receives), which these changes leave as they are.

### Changed

- **Display view: the exact area mean where a footprint holds at most 25 real pixels (#393).** This is a deliberate reference change.
  - **Before:** each display pixel's expected value was a stratified estimate over K × K jittered real pixels.
  - **Now:** where a display pixel's rectangle holds at most 25 real pixels (and at most `view.samplesPerAxis`²), so views at least 1/5 of the frame's width, every real pixel it touches is evaluated once and weighted by its exact overlap, w_j / A. The expected value is then the definition itself, D_P = Σ_j (w_j/A)·E[L_j], with no sampling error.
  - **Noise:** the linear part keeps the closed-form B_c. The independent residual becomes Σ_j (w_j/A)²·r_j, the same model written exactly.
  - **Shared terms:** a real pixel's recorded terms are shared by the display pixels that touch it, in a ring of native rows.
  - **Unchanged:** coarser views keep the stratified estimator and their bytes. The `view.estimation` assumption names the method, and the internal render result reports it.
  - **Tests:** a new test checks, in Speed and with diffraction, the four-spot filter and AHD, that a half-size and a 2/3-size view of a 48 × 32 frame have exactly the overlap-weighted means of the frame-size view's per-pixel expected values (within 1e-12 relative). Two of the six display-view hash locks and both memo locks were re-recorded (their views take the exact path); the four coarser locks are unchanged.
  - **Measured** on the 2028 × 1352 view's 8-row strips of a 24 MP frame, the app's chart as a material scene, one thread, against 2.7.0:

    | Strip | Speed | Quality options |
    | --- | --- | --- |
    | Rows 660 / 300 / 1000 | 1.04 / 1.01 / 0.97 s → 0.84 / 0.85 / 0.77 s | 2.9 / 3.1 / 2.7 s → 2.3 / 2.8 / 2.3 s |

    Samples fell 3–9× and site evaluations 3–10×. The time fell less, because the 2.7 memos had already made repeated samples cheap: at device-pixel sizes the view now does about one real pixel's work per real pixel.
  - **Why 25:** measured on 8-row strips of a 24 MP view (Siemens star and dead leaves, f/2.8, one thread, one run each), the exact path took the stratified estimator's time within run-to-run spread up to 25 real pixels per display pixel and longer above: 1.1–1.2× at 36, 1.4–1.5× at 64, 1.5–2.4× at 144, because it evaluates every real pixel while the estimator takes a quarter of its samples per axis where the pilot finds no detail.
  - **Validation:** the 155-case validation was re-run on October 25 (`de77074`, [record](https://github.com/Photivra/engine/blob/main/docs/validation/display-view-2026-10-25/README.md)): 145 cases are identical to the 2.6.0 record, and the 10 cases on the exact area mean (the phone at 800 wide) are the same or better (Siemens star: expected-value RMS 1.78 → 1.35 codes, SSIM 0.9931 → 0.9966). The known Quality noise miss of case 138 (#379) remains: 1.165 against the 1.15 limit.

### Known limit

- **Quality noise at small footprints (#379), unchanged from 2.6.0.** With `output.demosaic: "ahd"` the display view's noise has too much colour where a display pixel covers few sensor pixels; validation case 138 is outside its limit (1.165 against 1.15). The exact covariance through AHD's two linear candidates was measured and makes it worse (1.351), because AHD's direction choice reacts to the noise; the remaining fix is a Monte Carlo model of the real AHD output's noise covariance, moved to 2.9.0 by the owner's decision of October 25, 2026. Speed (bilinear) is exact, and the Photivra site offers Speed only.

## 2.7.0 — published October 24, 2026

A minor release that makes the display view much faster at device-pixel sizes and adds two APIs for it.
- **API for regions:** `prepareDisplayView` resolves a request once for many regions.
- **API for charts:** caller material scenes let a piecewise-constant scene, such as a chart with a printed label, take the chart path.
- **Faster, same output:** three speed-ups change no byte of any result: the scene illuminant evaluated once per wavelength, a sample's terms reused per real pixel, and site values kept across display pixels.
- **Compatibility:** every request that 2.6.0 accepted gives byte-identical results (the engine version recorded in results aside). Root exports grow from 1,721 to 1,727; none is removed.
- **Known limit:** the Quality noise limit of 2.6.0 remains, and its fix moves to 2.8.0.

Measured on the app's All-in-one chart with its maker label (24 MP frame, the 2028 × 1352 view's centre strip, one thread, Speed), using the material scene: 1.15 s instead of 15 s on 2.6.0. With the Quality options it takes 3.0 s instead of 180 s.

### Added

- **Prepared display view: many regions of one view from one setup (#387).**
  - **The problem:** each `simulateDisplayView` call repeated the request's setup, so a caller rendering one view in many regions (progressive display on several workers, centre first) paid it once per region. The setup is request validation; the camera, lens, scene, chart and illuminant; the channel responses through the environment chain; the diffraction kernels, readout moments, demosaic tables and colour matrix.
  - **The new API:** `prepareDisplayView(options)` resolves the request once and returns a handle. Its `render(view, { signal })` returns what `simulateDisplayView(options, view)` returns, byte for byte: samples, view, exposure, scene, diagnostics and assumptions. Only `diagnostics.timingsMs` differ, and they cover the render only.
  - **Behaviour:** renders may run concurrently and share only read-only setup. Each render has its own expected-signal caches, lookup count and assumptions, and its own abort signal.
  - **Measured** on the app's 24 MP request, one thread, 8 × 8 regions of the 2028 × 1352 view, four in a row:

    | Request | Separate calls | Prepared |
    | --- | --- | --- |
    | Chart preset, defaults | 0.26–0.41 s each | 0.25 s once, then 6–7 ms per region |
    | Caller scene, defaults | 0.24–0.43 s each | 0.21 s once, then 17–42 ms per region |
    | Chart preset, with diffraction, four-spot filter and AHD | 0.73–0.79 s each | 0.69 s once, then 34–66 ms per region |
    | Caller scene, with the same options | 1.27–1.52 s each | 0.73 s once, then 0.68–0.75 s per region (its own diffraction work) |

  - **Exports:** `prepareDisplayView`, `PreparedDisplayView` and `PreparedDisplayViewRenderOptions`; root exports grow from 1,721 to 1,724. A test renders whole views and regions through a prepared view, concurrently too, for Speed, Quality and a caller scene, and compares them with separate calls. See the quick start, "Display view".

- **Caller material scenes (#386).**
  - **The new scene form:** `{ kind: "material-function", sceneId, materials, materialAt }` is a third caller scene form. It is for piecewise-constant scenes such as a chart with a printed label. `materials` lists reflectances as chart patches take them: neutral numbers or reflectance spectra covering 380–780 nm, at most `CALLER_MATERIAL_SCENE_MAX_MATERIALS` (65,536). `materialAt` receives the plane point without a wavelength (`SceneMaterialPoint`: `xM`, `yM`, `u`, `v`, and `chartU`, `chartV` on a fixed-size chart) and returns a material index. An index outside the list is an `InvalidConfigurationError`.
  - **Captures and ideal references:** the radiance at a point is the material's, in the chart's expression order, so they are byte-identical to the same scene as a reflectance function. Tested in Speed and with diffraction and AHD.
  - **Display view:** it takes the chart presets' material path, with each material tabulated once per spectral node and one lookup per lattice point. A material scene that reproduces a preset gives the preset's bytes, expected values and lookup count. Against the reflectance-function form, the same quantities are summed in another order:
    - expected values agree within 1e-12 relative (tested);
    - on whole views of the app's chart with its maker label (24 MP frame, Speed), 0 of 523,776 samples differ at 512 × 341 and 0 of 2,281,248 at 1068 × 712, with the largest |Δ| in the expected linear values 3.7 × 10⁻¹⁵.
  - **Scene digest:** the materials enter `scene.sourceSha256`. The `materialAt` body does not, as for the other caller functions.
  - **Measured** on the 2028 × 1352 view's centre strip, one thread:

    | App's chart with its maker label | Reflectance function | Material scene | Chart preset (no label) |
    | --- | --- | --- | --- |
    | Defaults | 3.2 s | 1.15 s | 1.1 s |
    | Diffraction, four-spot filter, AHD | 111 s | 3.0 s | 2.6 s |

  - **Exports:** `CallerMaterialScene`, `SceneMaterialPoint` and `CALLER_MATERIAL_SCENE_MAX_MATERIALS`; root exports grow from 1,724 to 1,727. See the quick start, "Piecewise-constant scenes (2.7)".

### Changed

- **Display view without diffraction: site values are kept across neighbouring display pixels (#392).**
  - **What changed:** each display pixel opens a cache window of its footprint plus the demosaic reach. Neighbouring windows overlap, so the same native sites were evaluated about 3.7 times (measured at 2028 wide on a 24 MP frame). Without diffraction the view now keeps site values in a ring of native rows, a power of two at least twice the window's height, as the filled chart path already did with diffraction.
  - **Exactness:** a site's value does not depend on the window, and a ring hit adds to `sceneLookups` the lookups the site's evaluation would have made. So samples, expected values, noise and every diagnostic are unchanged. The hash locks and the same 120 views as above hash identically.
  - **Measured** on the same strip, Speed (one thread):

    | Request | Before (after the memo above) | After |
    | --- | --- | --- |
    | Caller `reflectance-function` scene | 12.5 / 13.4 s | 3.0 / 3.0 s (4.3×) |
    | Chart preset | 1.2 / 1.3 s | 1.0 / 1.0 s |

    With the illuminant table, the memo and this change together, the caller-scene strip takes 3.1–3.6 s instead of 14.0–15.2 s on 2.6.0, and the chart preset 1.0 s instead of 2.1–2.5 s.

- **Display view: a sample's terms are reused for later samples of the same real pixel (#392).**
  - **What changed:** at device-pixel view sizes a display pixel covers a few real pixels, and its 256 samples land on each of them many times. A sample's recorded terms depend only on its real pixel, not on the display pixel or the sample: the site variances, candidate slopes, residuals, expected values, the AHD choice terms and the correction. The view now keeps them per real pixel of the display pixel's footprint and replays them for later samples, as the one-material memo already did.
  - **Exactness:** the replay adds the same values to the same sums in the same order. It is used only where every site of the sample lies in the window's site cache, where reading the sites again cost no work and no scene lookup. So samples, expected values, noise and diagnostics, `sceneLookups` and `siteEvaluations` included, are unchanged:
    - the six hash locks, and two new locks for views barely smaller than the frame, recorded on 2.6.0 before the change;
    - 120 further views hashed identically before and after (6, 3.76 and 1.4 µm; five charts and a caller scene; Speed and Quality; 20–90 % of the frame width; ISO 100 and 3200).
  - **Measured** on the same strip as above (one thread, before and after on the same build otherwise):

    | Request | Before | After |
    | --- | --- | --- |
    | Chart preset, defaults | 2.1 / 2.2 s | 1.2 / 1.3 s (1.8×) |
    | Chart preset, with diffraction, four-spot filter and AHD | 7.7 / 7.6 s | 3.0 / 2.9 s (2.6×) |
    | Caller `reflectance-function` scene, defaults | 14.0 / 14.6 s | 12.5 / 13.4 s (1.1×) |
    | Same, with diffraction, four-spot filter and AHD | 185 s | 174 s (1.06×) |

    Caller scenes gain little because their time goes on evaluating each site the first time; reusing site values across neighbouring display pixels is the next step of #392.

- **Scene illuminant evaluated once per wavelength (#385).**
  - **What changed:** the planar scene provider (chart and caller scenes, in captures and display views) and the batched chart radiance used to evaluate the illuminant's spectrum on every scene lookup. That is Planck's law, CIE A or the daylight locus: two transcendental evaluations per call. They now keep it in a table per distinct wavelength, filled with the same call.
  - **Results are unchanged:** a prepared spectrum is a pure function of the wavelength, so the table returns the same double and the product keeps its order, `value × irradianceScale × shape / π`. Display views, captures, hash locks and fingerprints are byte-identical. The table lives in each provider (one per call), up to 4,096 wavelengths.
  - **Measured** on a 24 MP full frame (6000 × 4000 at 6 µm), f/8, a composite chart with a 2 × 2 box, on the 2028 × 1352 view's 8-row centre strip. One thread, 4-vCPU Linux container, Node 24.21.0, two runs each, same sample hashes before and after:

    | Request | Before | After |
    | --- | --- | --- |
    | Caller `reflectance-function` scene, defaults | 15.0 / 15.2 s | 8.8 / 8.5 s (1.75×) |
    | Same, with diffraction, four-spot filter and AHD | 185 / 174 s | 113 / 116 s (1.56×) |
    | Chart preset, defaults | 2.2 / 2.5 s | 2.2 / 2.0 s |
    | Chart preset, with diffraction, four-spot filter and AHD | 7.9 / 8.9 s | 7.4 / 7.6 s |
    | 128 × 128 capture region, caller scene / chart | 4.9 / 3.2 s | 4.7 / 3.0 s |

### Known limit

- **Display view, Quality (AHD): too much colour in the noise where a display pixel covers few sensor pixels (#379).** This is unchanged from 2.6.0 (see its entry below). By the owner's decision of October 24, 2026 ("Ship speed now, #379 in 2.8.0"), the redesign of the Quality noise model moves to 2.8.0. Speed (bilinear) is exact.

## 2.6.0 — published October 20, 2026

A minor release that adds the display view and the close-up light factor and makes Quality renders faster. `simulateDisplayView` gives the image the real full-resolution capture would give after resizing to a display size, without rendering it at full resolution; region renders with diffraction convolve only the region, identical diffraction kernels are reused and built faster, the engine's own chart scenes skip re-parsing their fixed records, and the framing results report how much light the lens loses up close. Applications that only capture do not bundle the display view. Every capture and ideal-reference request that 2.5.0 accepted gives byte-identical results (the engine version recorded in captures aside), except that region renders with diffraction state the narrower convolution in their `output.region` assumption; their samples, RAW codes and files are unchanged. `calculateChartFraming` and `calculateSubjectDistanceForFraming` results gain two fields. Root exports grow from 1,717 to 1,721 symbols; none is removed. The display view with the Quality options has one known limit, listed below.

### Added

- **Display view: the real full-resolution capture resized for display (#368).** `simulateDisplayView(options, view)` takes a `simulateCapture` request (the real sensor's pixel count and pitch) and a display size, and returns the image that capture would give after area averaging in linear light to `view.width` × `view.height`, without rendering it at full resolution. Optics (diffraction, the anti-aliasing filter, the pixel aperture) act at the real pitch, the colour mosaic and demosaic are the real pixels', the noise is that of the average of the real pixels (demosaic correlation included), and exposure, white balance and tone are the capture's. The expected value is a seeded stratified Monte Carlo average over real pixels with exact real-site expectations; the clips and tone curve act on each pixel's own noise distribution (normal, with a first-order Edgeworth skewness term); the noise is one correlated normal draw with the variance of the area mean; AHD is represented by its two linear candidates plus a control-variate correction where its choice reacts to noise. Validated against real full-resolution region renders resized in linear light (three sensors, five charts, f/2.8–f/16, ISO 100–6400, 96–800 pixels wide, Speed and Quality; `docs/DISPLAY_VIEW.md`). Cost follows the detailed display pixels: with the engine defaults 0.6–2.4× the 2.5 whole-frame view of the same request (0.87–1.3× for a Siemens star at 384 pixels wide on 24, 12 and 100 MP sensors). With the Quality options it is 0.76–1.6× on a 6 µm sensor, 1.0–3.7× at 3.76 µm and 2.2–20× at 1.4 µm, from real-pitch diffraction and the AHD correction (one run each, 4-vCPU Xeon; `docs/DISPLAY_VIEW.md`, "Cost"). New `SimulateDisplayViewOptions`, `DisplayViewResult` and `SIMULATE_DISPLAY_VIEW_DEFAULT_SAMPLES_PER_AXIS`; repository scripts `validate-display-view.mjs` and `benchmark-display-view.mjs`. The result is labelled `kind: "display-view"` and is not a capture. Root exports grow from 1,717 to 1,721 symbols; none is removed. Every existing request, result, hash lock and fingerprint is unchanged, including the whole-frame views.
- **Close-up light factor as data (#364).** `calculateChartFraming` and `calculateSubjectDistanceForFraming` results gain `closeUpTransmission`, the thin-lens factor 1/(1 + m)² (m = v/s at the focus distance) by which the image-plane irradiance falls compared with infinity focus, and `closeUpLossStops`, 2·log₂(1 + m). Both come from the working f-number factor the scene-to-sensor irradiance applies (one internal function), so applications no longer compute it; a test checks them against the RAW signal ratio of `simulateCapture` between 0.35 m and 50 m within 0.5 %. Additive fields; no new exports (see the quick start's "Close-up light (2.6)").

### Changed

- **Region renders limit the diffraction convolution to the region (#354).** With `output.region` and `lens.diffraction`, the object-space convolution now covers only the scene lattice the region's native sites query (the native rectangle plus the anti-aliasing and box-aperture offsets, with the kernel radius of real scene radiance around it) instead of whole-width bands. Every kept value is the same gather with the same kernel, taps and order, so regions stay byte-identical to the same pixels of the whole render and to 2.5.0. A 192 × 128 crop of a 6000 × 4000 frame at 6 µm and f/16 with diffraction, the four-spot filter, AHD and a 2 × 2 box aperture took 39.6 s instead of 228.7 s (the convolution 6.5 s instead of 195.8 s; peak memory 545 MB instead of 1 285 MB); without the box 11.8 s instead of 60.8 s (on a GitHub-hosted 4-vCPU runner: 27.7 s instead of 170.9 s with the box, 8.3 s instead of 44.1 s without). The rest of the time is the per-site work, which follows the region's sites and scene queries. Region results with diffraction say so in the `output.region` assumption; region results without it keep the 2.5.0 text. Tested byte for byte against whole-frame crops (centre, corners, edges, 1-pixel strips and the full frame) at 2–250 µm and f/4–f/16 with the Quality options (see the quick start's "Region rendering").
- **Diffraction kernels are reused and built faster (#355).** `createDiffractionLimitedPsfProfile` (and so `lens.diffraction`) keeps the 256 most recently used Airy cell tables, keyed by β = pitch/(λ·N_w) and the kernel radius, and hands out copies; the frequency-domain quadrature takes cos θ and sin θ from a table computed with the same expressions. The values are unchanged (cell bytes locked against 2.5.0 at β = 0.4–250). A second build of the same profile in the same JavaScript realm (another tile of the frame in the same worker, or a capture that changes only the exposure, ISO, scene or output) takes milliseconds: 1–4 ms instead of 0.3–1.5 s at 375–912.5 µm, f/16, 20 wavelengths. A first build takes 15–30 % less (750 µm: 1.37 s instead of 1.63 s). On a GitHub-hosted 4-vCPU runner, a repeated whole-frame Quality capture (diffraction, four-spot filter, AHD, f/16) at 48 × 32 took 0.76 s instead of 1.66 s for a full-frame sensor and 0.67 s instead of 1.96 s for medium format; at 96 × 64 with the 2 × 2 box, where the per-site work dominates, 6.47 s instead of 6.79 s and 6.54 s instead of 6.99 s. The β ≥ 192 switch to the real-space method stays where it is: its Hankel expansion needs x = π·β/2 ≥ 300, so it cannot go below β = 191 without another Bessel method, whose cells would differ from today's in the last bits.
- **Less validation overhead for the engine's own chart scenes (#363).** In `simulateCapture` with a chart preset, the native environment no longer re-parses the fixed parts of each scene result: it skips the unknown-key scan and the re-parse of the deep-frozen uncertainty, evidence and limitations records when they are the same objects as an earlier result's that passed the full parse. Every scalar check (shape, schema, quantity, unit, status, identifiers, wavelength, basis, radiance) still runs. Caller scenes and caller providers keep the full validation. On a GitHub-hosted 4-vCPU runner a 192 × 128 Quality crop (diffraction, four-spot filter, AHD, 2 × 2 box) of a 6000 × 4000 frame took 19.4 s instead of 29.3 s, and a 96 × 64 whole-frame Quality capture 4.9 s instead of 7.5 s (median of three).
- **Display view Quality is 2–5× faster, byte for byte (#375).** Two exact speed-ups, with every display view unchanged (samples, expected values, noise and diagnostics, `sceneLookups` included): the AHD correction states are kept and shared across display pixels and across calls with the same noise seed, readout and development (packed, at most 65 536 states for each of the 4 most recent input sets, about 50 bytes each), and are 3× cheaper to compute (a table of ln n! with the same partial sums, per-mean Poisson constants, the AHD steps on flat arrays); and the per-site diffraction sums keep their order but are shared: lattice materials are looked up once per display row, a site whose kernel reads one material takes that material's precomputed sum, and site values carry over between neighbouring display pixels. Samples whose sites all read one material replay the recorded terms of the first such sample, and zero-weight terms are skipped. On a 4-vCPU Xeon (Siemens star, f/8, ISO 100, before and after interleaved, one run each), the 12 MP phone at 1.4 µm took 49.7 s instead of 222 s at 96 pixels wide, 106 s instead of 450 s at 384 and 272 s instead of 837 s at 800; 100 MP medium format 18.2 / 49.7 / 126 s instead of 64.9 / 208 / 424 s; 24 MP full frame 5.2 / 30.9 / 84.3 s instead of 15.5 / 65.0 / 162 s; dead leaves at 384 wide 1.8–4.1× faster. Speed is unchanged. The phone at 384 wide stays above the 60 s aimed for: its remaining time is the correction states' draws (40 s), the per-sample statistics (42 s) and the kernel sums (13 s), which cannot be cut further without approximation or parallel workers (`docs/DISPLAY_VIEW.md`, "Cost"). A second view with the same sensor, exposure and development reuses the states (the same phone view again: 73 s). Proof: all 155 validation requests at their seeds hash identically before and after, a new test locks six requests covering each path to hashes recorded before the change, and the capture hash locks and facade fingerprints are unchanged.
- **Display view: the same bytes on every Node.js version (#376).** The display view's own arithmetic no longer uses `Math.pow`, `**`, `Math.exp`, `Math.log`, `Math.cbrt` or `Math.cos`, whose last bits ECMAScript leaves to each engine (Node 22 and Node 24 differ in about 10 % of `x ** (1/2.4)`). It uses new internal portable functions (`src/core/portable-math.ts`: logarithm, exponential, power, cube root, e^x − 1, cos and sin of 2πu), each a fixed sequence of correctly rounded operations within 1 ulp (2 ulps for e^x − 1, cos and sin) of the exact function, by double-double arithmetic and Taylor series after range reduction (Dekker 1971; Muller, *Elementary Functions*, 3rd ed., ch. 11): for the sRGB encoding, the normal density, the Box–Muller and Poisson draws, the AHD correction's CIELAB cube root and grid, the engine's illuminant formulas (Planck's law, CIE A, the daylight locus) with the view's irradiance scale and scene-illuminant white balance, the Planckian locus of a Kelvin white balance, and a step wedge's equal-density levels. The display view's bytes changed once in their last bits and are now the same on Node 22.13, 22 LTS, 24 and 26: the hash locks hold one set instead of one per runtime, and 156 further requests across sensors, options, charts, exposures, illuminants and white balances hashed identically on Node 22.13, 24 and 26. Inputs the view takes from the capture's code (sensor spectral response, colour-matching fit, diffraction kernels, chart geometry) keep `Math`, so in browsers whose `Math` differs (Chromium 141 with diffraction, Chromium 153, JavaScriptCore) its expected values and noise can still differ in the last bits (`docs/DISPLAY_VIEW.md`, "Same bytes in every engine"). The portable functions cost more operations than `Math`; with both values of each Box–Muller pair used and no draws for the 16 sites AHD never reads, Speed is unchanged within run-to-run spread and Quality takes up to about a quarter longer on small pixels (one run each on a 4-vCPU Xeon: phone star at 96 wide 47.5 → 60.2 s, at 384 wide 97.2 → 114.6 s; full frame star at 384 wide 27.0 → 28.2 s). Captures are unchanged: every capture result, hash lock and fingerprint is byte-identical.
- **Faster seeded random streams, same draws (#375).** The engine's xorshift32 stream keeps its state in a `Uint32Array` instead of a closure variable, which halves the cost of a draw (a uint32 above 2^30 was boxed on every step); the draws are unchanged (tested against the previous form for 50 000 values).
- **Bundles that only capture leave out the display view (#381, issue #380).** `simulateDisplayView` moves to its own module, which hands its renderer to the shared request path, and the shared illuminant, white-balance, chart and readout code takes the display view's portable functions as arguments instead of importing them; the portable functions' tables are built by expressions marked pure. A bundler that imports only `simulateCapture` and `simulateIdealReference` now drops the display view and every portable function except the two captures use (rolldown 1.2.9, minified: 779,884 bytes, 208,090 gzip, instead of 820,912 and 224,431; 2.5.0: 774,225 and 205,841), and `calculateChartFraming` alone bundles to 4,708 bytes gzip instead of 5,362 (2.5.0: 4,265). A new test bundles a capture-only consumer with rolldown and checks that the display view is absent. Results are unchanged: the facade fingerprints, every capture and display-view hash lock, and captures, ideal references and display views through each changed path (Planckian, CIE A and daylight illuminants, Kelvin and scene-illuminant white balance, step wedges) hash identically before and after. `rolldown` (MIT, already installed with Vitest) becomes a declared development dependency.

  | Consumer imports (rolldown 1.2.9, minified) | 2.5.0 | before #381 | 2.6.0 |
  | --- | --- | --- | --- |
  | `simulateCapture`, `simulateIdealReference` | 774,225 B / 205,841 B gzip | 820,912 / 224,431 | 779,884 / 208,090 |
  | `calculateChartFraming` | 12,762 / 4,265 | 15,171 / 5,362 | 13,914 / 4,708 |


### Known limit

- **Display view, Quality (AHD): too much colour in the noise where a display pixel covers few sensor pixels (#379).** The noise model treats each output colour as driven only by sensor sites of its own colour, but AHD forms red and blue from green plus interpolated colour differences, so they read green sites as well and share noise with green. Over a large footprint those green weights cancel; over a small one they do not. On the 12 MP 1.4 µm sensor at 800 pixels wide (5 × 5 real pixels per display pixel) the view's R − G noise is about 9 % and its B − G noise 15–18 % larger than the resized capture's. Two validation cases are documented misses of this limit (owner decision, October 20, 2026; limits unchanged): case 138 (uniform 18 % grey, ISO 6400), predicted ÷ reference noise R 1.164, G 1.133, B 1.030 against 0.85–1.15; and case 92 (slanted edge, ISO 100), false colour +0.48 code against the 7-seed reference mean (limit 0.5; +0.49 ± 0.05 over seeds). The expected value is not affected, and Speed (bilinear) is exact. A redesign of the Quality noise model is planned for 2.7.0; see `docs/DISPLAY_VIEW.md`, "Known limit: Quality noise at small footprints".

### Documentation

- **Display-view validation regenerated on the final code, against seven reference noise seeds (#377).** All 155 cases of `scripts/validate-display-view.mjs` were re-run on `main` at `ea6dbe7` and replace the record in `docs/validation/display-view-2026-10-19/` (its lines came from a build a little before the merged display view). Each reference block is now rendered at noise seeds 1–7 and every reference-side metric is the mean over the seven, because one noise realization of the reference varies too much for the limits: on the 100 MP sensor at 800 pixels wide the reference's slanted-edge MTF50 ranged 0.521–0.554 over the seven seeds (standard deviation 2.1 %), so two single realizations differ by about 3 %, the size of the MTF50 limit. The limits are unchanged. Every case passes every limit except one noise ratio, a documented miss of the known limit of the Quality noise model (#379; case 138: 12 MP phone, Quality, uniform 18 % grey, 800 wide, ISO 6400: predicted ÷ reference R 1.164, G 1.133, B 1.030 against 0.85–1.15; limits unchanged); the slanted edge's MTF50 on the 100 MP sensor at 800 wide is −0.9 % (it was −4.4 % against seed 1 alone) and the phone's false colour at 800 wide +0.48 code (limit 0.5). The display views are unchanged.
- **Published sources for the diffraction model (#366).** The quick start's `lens.diffraction` notes and its "Sources" list now cite the scalar Fraunhofer diffraction and Airy pattern model the engine follows: Born & Wolf, *Principles of Optics*, 7th ed., §8.5.2; Goodman, *Introduction to Fourier Optics*, 4th ed., §4.4 and §7.3; Wyant & Creath (1992), §II, eqs. 1–4 (free); MIT OpenCourseWare 2.71, lectures 21–22 (free); the NIST DLMF §10.6(i), 10.17.3, §10.17(iii) and 10.9.2 (free) for the encircled energy and Bessel functions of the real-space path; and Airy (1835) as the original analysis. `docs/PSF_FOUNDATION.md` now cites §7.3 of Goodman's 4th edition for the incoherent transfer function (it said §6.3, the 3rd edition's numbering) and Wyant & Creath for the encircled energy; `docs/PHYSICS_FOUNDATION.md` cites the 2.44·λ·N Airy disk diameter. Documentation only: no code, result, hash lock or fingerprint changes.
- **A source for the one-arcminute print criterion; Goodman section numbers (#378).** The print planner's documentation (`calculatePrintPlan`, `calculatePrintSizeLimit`, `docs/PRINT_PLANNING.md` and the quick start's "Sources") now cites Alomar & Bojikian, "Visual Acuity Testing in Adults" (EyeWiki, American Academy of Ophthalmology, free to read) for the one-arcminute-per-pixel rule of thumb: one arcminute is normal (20/20) acuity under optimal conditions, which some viewers exceed and many do not. It stays labelled an approximate rule of thumb, and the planner still assumes no acuity value. Four comments and docs that cite Goodman's *Introduction to Fourier Optics*, 4th ed., now give that edition's section numbers (checked against the publisher's table of contents): §7.3 for the incoherent transfer function (it said §6.3) and §7.1 for incoherent imaging as a linear system (it said §6.1, which is the thin lens in the 4th edition). Documentation only: no code, result, hash lock or fingerprint changes.

Results are byte-identical to 2.5.0 (the hash locks and the facade fingerprints of 15 default-path results), apart from that assumption text on region renders with diffraction; their samples, RAW and files are unchanged.

## 2.5.0 — published October 18, 2026

A minor release for whole-frame views and chart framing: `simulateCapture` accepts pixel pitches up to 1000 µm, so a whole sensor frame can be rendered at a small output size with the real sensor's prime, minimum focus and framing, and `calculateChartFraming` reports how much of the frame a chart covers at any distance. Both are additive: every request that 2.4.1 accepted gives byte-identical results (the engine version recorded in captures aside). Root exports grow from 1,714 to 1,717 symbols; none is removed.

### Added

- **Whole-frame views at large pixel pitches.** `simulateCapture` `sensor.pixelPitchMicrometers` now accepts 0.5–1000 µm (0.5–100 before). Pitch = sensor width ÷ output width renders the whole frame at a small output size (36 mm at 48 pixels is 750 µm, 44 mm at 48 pixels 917 µm), so `lens.prime` (crop factor, minimum focus), `calculateSubjectDistanceForFraming` and `chartSize` match the real sensor. Above 100 µm the new assumption `sensor.wholeFrameView` records the frame size and states that the noise is that of a binned, downsized view: each pixel's shot noise equals the real photosites in its square summed, while read noise and dark current are applied once per output pixel. Tested at 100–1000 µm: brightness against 6 µm at area ratios up to 27 778 (each CFA channel's RAW mean within half a code, sRGB mean within one, identical saturation), photon transfer at ISO 12 800 within 12 %, diffraction kernels far below a pixel, the four-spot filter, AHD, 2 × 2 and 4 × 4 box apertures, rotation blur and a rolling shutter (each matching the same framing at 1/100 of the pitch), byte-identical region tiles, and a clean `unsupported-float32-domain` from the `webgpu-f32` sensor stage above its 2^24 e⁻ capacity (see the quick start's "Whole-frame views (2.5)").
- **`calculateChartFraming`: chart coverage at any subject distance.** `calculateChartFraming({ sensor, focalLengthMm | equivalentFocalLengthMm, chart, subjectDistanceM, focusDistanceM? })` returns the thin-lens magnification v/d (v at the focus distance, default the subject distance), the framed plane size, the chart's coverage of the frame width and height (above 1 when cropped), its image size in millimetres, the generic prime of that equivalent focal length and the minimum-focus check (`belowMinimumFocus`), with assumptions. It is the framing `simulateCapture` uses: tested equal to `result.scene.chart` with `chartSize` (within 1e-12 relative, including a separate focus distance) and to coverage 1 on the fitted side at `calculateSubjectDistanceForFraming`'s distance. New `CalculateChartFramingInput` and `ChartFraming`. Root exports grow from 1,714 to 1,717 symbols; none is removed.

### Changed

- **Diffraction cells far larger than the Airy pattern are integrated in real space.** `createDiffractionLimitedPsfProfile` (and so `lens.diffraction`) integrates cells with β = pitch/(λ·N_w) ≥ 192 from the Airy encircled energy 1 − J₀² − J₁² (Hankel expansion, DLMF 10.17.3) instead of the frequency-domain quadrature, whose work grows as β²: a 48 × 32 view of a 44 mm frame at f/1.4 with diffraction takes 1.0 s instead of 296 s. Same model; the two methods agree within 2e-12 at β = 192–400. `quadrature.method` gains `"real-space-encircled-energy-gauss-legendre"` and `"frequency-domain-and-real-space"`, with `quadrature.realSpaceWavelengthsNm` listing the real-space wavelengths; profiles below the threshold are unchanged. Every `simulateCapture` pitch up to 100 µm stays below it.

Requests at 0.5–100 µm are byte-identical to 2.4.1 (the hash locks and the facade fingerprints of 15 default-path results).

## 2.4.1 — published October 18, 2026

A republication of 2.4.0. 2.4.0 was tagged and released on GitHub on October 18, 2026 but never reached npm: the Publish npm workflow's verify job hit its 10-minute limit during the coverage gate on both attempts and was cancelled before the publish job ran. 2.4.1 carries the 2.4.0 contents unchanged (caller text metadata in JPEG, PNG and DNG outputs, `output.metadata`, `serializeNativeRawDng` `textMetadata` and `OutputTextMetadata`; see the 2.4.0 entry below) plus the publish-workflow fix. Apart from the engine version that captures record, every request, plan, RAW, image, encoded file and hash lock is byte-identical to 2.4.0, and without `output.metadata` to 2.3.0. Root exports stay at 1,714 symbols; none is added or removed.

### Fixed

- **Publish workflow timeout.** The verify job of `.github/workflows/publish.yml` now has 25 minutes instead of 10 (#346). It took 9m20s for 2.2.1 and 9m33s for 2.3.0; the coverage gate alone takes 8–12 minutes. Repository tooling only: nothing in the published package changes.

## 2.4.0 — tagged; not published to npm (prepared October 18, 2026)

Tagged `v2.4.0` and released on GitHub, but never published to npm because the publish job timed out; use 2.4.1, which carries the same contents.

A minor release for labelling exported files: callers can write their own description, software name, copyright and comment into the JPEG, PNG and DNG files that `simulateCapture` produces (`output.metadata`, also on a PNG `simulateIdealReference`) and into DNGs written directly with `serializeNativeRawDng` (`textMetadata`). It is opt-in: without metadata every request, plan, RAW, image, encoded file and hash lock is byte-identical to 2.3.0 (the engine version recorded in captures aside). Root exports grow from 1,713 to 1,714 symbols (`OutputTextMetadata`); none is removed.

### Added

- **Text metadata in encoded files (`output.metadata`).** `simulateCapture` (and a PNG `simulateIdealReference`) takes an optional `output.metadata: { description?, software?, copyright?, comment? }` and writes the caller's text, unchanged, into the file: JPEG as an XMP `rdf:Description` in the existing APP1 packet (`dc:description`, `xmp:CreatorTool`, `dc:rights`, `exif:UserComment`) plus a COM segment for the comment; PNG as `tEXt` chunks (printable Latin-1) or uncompressed `iTXt` chunks (UTF-8) with the keywords Description, Software, Copyright and Comment before the first IDAT; DNG as an XMP packet in tag 700, with the description appended to ImageDescription after the simulated-RAW statement and a Copyright tag when the text is printable ASCII. The engine adds no text of its own beyond the DNG's existing simulated-RAW statement. Each field is 1–2048 UTF-8 bytes; NUL, lone surrogates, U+FFFE/U+FFFF and control characters other than line feed are rejected with an `InvalidConfigurationError` naming the field. Specifications: ITU-T T.81 §B.2.4.5, Adobe XMP Specification Parts 1–3, W3C PNG Third Edition §11.3.3, TIFF 6.0 (see the quick start's "Text metadata (2.4)").
- **`serializeNativeRawDng` `textMetadata`.** The same fields for direct DNG writing.
- **`OutputTextMetadata`** type. Root exports grow from 1,713 to 1,714 symbols; none is removed.

Defaults are unchanged: without `output.metadata` every request, RAW, image and encoded file is byte-identical to 2.3.0 (new hash locks on the facade's JPEG, PNG, Display P3 PNG, DNG and ideal-reference PNG bytes, recorded on 2.3.0, plus the existing integration locks; like the 2.0.0 lock, the DNG lock writes the Software tag's engine version back to the 2.3.0 name before hashing).

## 2.3.0 — published October 18, 2026

A minor release for building test charts and comparing captures: generic chart elements and a `composite` preset to lay them out, physical chart sizes (`chartSize`) with a framing-distance calculator and a generic prime lens family (`lens.prime`), an opt-in box pixel aperture, byte-identical region rendering for tiles and crops, and ideal reference images without camera effects (`simulateIdealReference`). Everything is opt-in: without the new inputs every request, plan, RAW, image, encoded file, scene digest and hash lock is byte-identical to 2.2.1 (the engine version recorded in captures aside). Root exports grow from 1,680 to 1,713 symbols; none is removed.

### Added

- **Chart elements.** New generic, unbranded chart presets: `dead-leaves` (seeded, scale-invariant r⁻³ radius law after Cao, Guichard and Hornung, drawn front to back until covered), `bar-groups` (three-bar groups at a list of LW/PH frequencies, both orientations, optional engine-drawn seven-segment numerals), `hyperbolic-wedge`, `zone-plate`, `slanted-squares` (an edge field of rotated squares), `line-grid` and `fiducial`, plus `profile: "sine"` on `siemens-star` (the bar profile stays the default and its parameters and digests are unchanged). Continuous patterns are quantized to `CHART_CONTINUOUS_LEVELS` (1024) neutral levels. New analysis helpers `calculateBarGroupTargets` and `calculateSlantedSquareEdges`.
- **`composite` charts.** An ordered list of elements, each a preset in a placement rectangle (frame units) with an optional ellipse mask, over a background preset; later elements cover earlier ones and LW/PH frequencies keep the composite's picture height. Applications build their own layouts from engine parts; branded layouts stay in the application. Caller spectra inside elements enter the scene digest. The `webgpu-f32` chart-radiance stage rejects the new presets, composites and the sine star with `unsupported-on-backend` (documented in docs/WEBGPU.md); `cpu-reference` and `calculateChartRadianceBatch` cover them.
- **Fixed-size chart placement.** `simulateCapture` `chartSize: { widthM, heightM?, surroundReflectance? }` (and the same option on `createPlanarSceneRadianceProvider`) places the chart at its physical size on the plane at the subject distance instead of filling the frame, over a neutral surround (default 18 %). `result.scene.chart` and the assumption `scene.chartSize` report the frame coverage fractions, the thin-lens magnification v/d and the chart's image size; caller scene functions receive chart-local `chartU`, `chartV`. New `ChartSizeOption` and `CHART_SIZE_DEFAULT_SURROUND_REFLECTANCE`.
- **Pixel aperture.** `simulateCapture` `sensor.pixelAperture: "point" | "box" | { kind: "box", samplesPerAxis }` (default `"point"`, the unchanged centre sampling). `"box"` integrates each square photosite (fill factor 1) with an N × N midpoint rule (default 4; the environment's existing spatial quadrature), so whole-frame renders at large effective pitch no longer alias detail finer than a pixel at full contrast. The response |sin(πfp)/(N·sin(πfp/N))| follows the box pixel MTF |sinc(f·p)| within 2.6 % below Nyquist for N = 4; a test measures it on the RAW. It works with `lens.diffraction` on the object-space path (same RAW codes as the per-tap quadrature) and with `sensor.antiAliasing`. Measured cost: 5.2× at 48 × 48 and 7.8× at 128 × 128 for 4 × 4. New `SimulateCapturePixelAperture`, `SIMULATE_CAPTURE_BOX_APERTURE_DEFAULT_SAMPLES` and the cost option `sensor.pixelAperture.box`.
- **Region rendering.** `simulateCapture` `output.region: { x, y, width, height }` renders only that rectangle of the whole `output.width` × `output.height` frame, byte-identical to the same pixels of the whole render: noise seeds, CFA phase and rolling-shutter row timing use absolute native indices of the whole frame, the native rectangle carries the demosaic reach (bilinear 1, AHD 5) and mirror borders apply only at the frame's own edges, and diffraction keeps the whole render's convolution bands. Tests stitch tiles and compare byte for byte across demosaics, border modes, diffraction with anti-aliasing and the box aperture, rotation with a rolling shutter and a fixed-size composite chart. `result.region` reports the rectangle and its native sites; refused with `whiteBalance: "auto"`. New cost option `output.region`. Internally the native RAW task gains a column band next to its row band (no public API change).
- **Ideal reference images.** `simulateIdealReference(options)` renders the same request as `simulateCapture` without camera effects (no lens blur, diffraction, defocus, distortion, vignetting, anti-aliasing filter, mosaic or demosaic, noise, dark signal or motion), with the same scene, framing, chart size, output size, region and pixel sampling, for "compare with the chart" views. Exposure-matched: each channel is the noise-free signal the capture's sensor would record at its resolved exposure, normalized like the RAW development and developed with the capture's white balance, matrices, tone curve and encoding, so uniform patches render at the capture's mean level (tested within one 8-bit code). Labelled `kind: "ideal-reference"`, deterministic, no RAW simulated: 0.44 s for a 768 × 512 composite chart (1.61 s with the box aperture) against 49.3 s for the capture. New `IdealReferenceResult`.
- **Generic prime lenses.** A family of educational primes named by full-frame-equivalent focal length (10–1200 mm, `GENERIC_PRIME_EQUIVALENT_FOCAL_LENGTHS_MM`): focal length = equivalent ÷ diagonal crop factor, widest aperture by class (f/2.8 … f/8), narrowest f/16, f/22 or f/32, marked third-stop f-numbers (`GENERIC_PRIME_THIRD_STOP_F_NUMBERS`), and a thin-lens minimum focus max(0.10 m, f·(1 + 1/0.15)) (`GENERIC_PRIME_MINIMUM_FOCUS`, `calculateGenericPrimeMinimumFocusDistanceM`). Not real products, no brands. `resolveGenericPrimeLens` resolves one for a sensor; `simulateCapture` `lens.prime` uses one and rejects an f-number outside its range or a subject or focus distance below its minimum focus.
- **`calculateSubjectDistanceForFraming`.** The thin-lens distance d = f·(1 + 1/m) that fits a chart (`{ widthM, heightM? }`, as `chartSize`) to the frame (`fit`: contain, width, height or cover), with magnification, coverage, framed size, the prime family's minimum focus and `belowMinimumFocus`. Consistent with the facade's framing: `chartSize` at the returned distance covers the frame exactly. Full-frame A3: 0.127 m at 10 mm, 0.633 m at 50 mm, 2.53 m at 200 mm, 15.2 m at 1200 mm.

## 2.2.1 — published October 18, 2026

A patch release: `simulateCapture` `lens.diffraction` no longer fails for about a third of the combinations of real pixel pitches and f-numbers because of a floating-point rounding error in the kernel-to-site mapping, and the diffraction assumption states when its default window is capped at 32 sites. Captures that 2.2.0 completed are byte-identical (RAW codes, images, kernels and assumption values); only the explanation text of capped windows changes. No root export is added or removed (1,680 symbols).

### Fixed

- **`simulateCapture` `lens.diffraction` failed for about a third of real pixel pitch and f-number combinations.** For pitches such as 3.808864265927978 µm (44 mm / 11 552 px) or 1.6 µm, a capture with `lens.diffraction` threw "Diffraction kernels must sample the site pitch exactly." or "The kernel radius is too small for the PSF support; no tap is dropped.": 182 of the 545 combinations of the app's 109 pitches with f/4, 5.6, 8, 11 and 16 (19, 24, 41, 42 and 56 per f-number). `resolveLensPsfConvolutionKernels` mapped kernel tap n to the site displacement (n·p)/p with the kernel's sample pitch p equal to the site pitch, and that rounded quotient misses n by one unit in the last place for some pitches (3 · 1.6 / 1.6 = 3.0000000000000004). Just below n the tap was split bilinearly, so the kernel was no longer exactly site-sampled; just above n a weight of about 10⁻¹⁶ landed one site outside the window, so the outer ring needed a radius of R + 1. The facade's radius was never too small for the real support. When the two pitches are the same number, the displacement is now the tap offset itself. Captures that 2.2.0 completed are byte-identical (RAW codes, images, kernels and assumption values; 86 of 86 compared at 27 pitches × 5 f-numbers); the other 49 now complete. `resolveLensPsfConvolutionKernels` called directly with equal pitches now reports exact site sampling where it split a tap by such a rounding error. A test sweeps the app's pitches and 200 seeded pitches in 0.5–100 µm at five f-numbers, both through the kernels and through the facade (aborted after the first RAW tile).
- **The diffraction assumption claimed the third dark ring when the window was capped.** The default window is capped at 32 sites; for small pixels at large f-numbers (for example 0.5 µm at f/16, which needs 81) the `lens.diffraction` explanation still said the window reached the third dark ring. It now says the window is capped and how many sites the ring would need; the renormalized tail, already listed per wavelength, is larger there (15 % at 0.5 µm and f/16). The quick start documents the cap. Values, kernels and images are unchanged.

## 2.2.0 — published October 17, 2026

A minor release: opt-in pixel limits for full-resolution images up to 2^27 pixels (about 100 MP sensors) with a measured cost table (#337), and two `simulateCapture` fixes: pixel pitches that failed the aperture fit by a rounding error now work, and image brightness no longer depends on pixel size (#336). Without the new inputs, and at the default 6 µm pitch, every request, plan, RAW, image and encoded file is byte-identical to 2.1.0; at other pitches the brightness fix changes the output by design. Root exports grow from 1,677 to 1,680 symbols; none is removed.

### Added

- **Opt-in limits for full-resolution images up to about 100 MP.** Each full-resolution stage that admitted at most 24 000 000 pixels gains an optional input of the same name as its limit, bounded by a new ceiling of 2^27 = 134 217 728 pixels (16 384 × 8 192), enough for 12 252 × 8 168 (100.07 MP) and 11 552 × 8 664 (100.09 MP) sensors plus their demosaic margin: `maximumPixels` on native RAW (`NATIVE_RAW_LIMITS.ceilingPixels`), native capture SDR, irradiance convolution and temporal exposure sum; `maximumRegionSites` on `simulatePackedSensorRaw`; `maximumQueries` on `calculateChartRadianceBatch`; `maximumPixels` on Print JPEG (new `PRINT_JPEG_LIMITS`) and on `serializePngImage` (default still 100 000 000). Each value must be a safe integer from 1 to the ceiling. A raised native RAW limit is recorded in the plan and raises the native environment whole-event query budget ceiling in proportion (2 000 000 000 per 24 000 000 pixels); a raised Print JPEG limit raises its `maximumEncodedBytes` ceiling the same way (256 000 000 bytes per 24 000 000 pixels) and is recorded in the JPEG's XMP plan. Byte budgets (`maximumOutputBytes` and similar) still apply. New constants `FULL_RESOLUTION_DEFAULT_PIXELS` and `FULL_RESOLUTION_CEILING_PIXELS`.
- **`simulateCapture` `output.maximumPixels`.** Opt-in large captures: the most native sensor sites (output plus demosaic margin) the capture may allocate, up to 2^27. With it `output.width` and `output.height` may reach 16 384 sites including the margin instead of 4094; it is passed to the RAW, development, DNG, PNG and JPEG stages, and lifts the 1 GiB working-memory default of the AHD demosaic (which still admits at most 2^26 sites, checked before any work).
- **Measured cost of large images.** The quick start's new "Large images" section gives the measured time and peak memory per megapixel of each full-resolution stage at 1, 4, 16, 24 and 100 MP in Node (for example 100 MP 8-bit PNG 22.7 s, 1:1 JPEG 69.7 s, RAW development 20.5 s), and `simulateCapture` measured up to 16 MP (about 125 s per MP, 34 bytes per pixel at peak) and extrapolated to 100 MP (about 3.4 h on one core and 3.4 GB). Large sizes are opt-in because they are slow and memory-hungry; browsers may fail to allocate them.

Defaults are unchanged: without the new inputs every request, plan, RAW, image and encoded file is byte-identical to 2.1.0.

### Fixed

- **`simulateCapture` rejected about a quarter of pixel pitches.** For pitches such as 9.287925696594426 µm (36 mm / 3876 px) a capture failed with `INVALID_SCIENTIFIC_INPUT` "Declared geometric sensitive aperture does not fit within the supplied physical imaging area". The facade gives the imaging width as `n · pitch / 1000` mm, and `resolveSensorSamplingAperture` compared it, converted back to micrometres, with the far aperture edge `pitch/2 + (n − 1)·pitch + pitch/2`: the same exact value reached by different rounded operations, which can differ by one unit in the last place. The lattice and aperture fit tests now allow 8 ε (about 1.8 × 10⁻¹⁵) of the imaging extent for rounding; anything larger is still rejected (a 10⁻⁹ µm excess is tested). The lean environment path uses the same allowance. A test sweeps 107 pitches of nine sensor formats at twelve resolutions plus 200 seeded pitches in 0.5–100 µm, at output sizes 32–96 with both border modes and AHD.
- **`simulateCapture` brightness depended on pixel size.** The tier's ISO signal chain and 60 000 e⁻ charge capacity were applied per pixel at every pitch, so the same exposure gave a darker image with smaller pixels (full frame, f/8, 1/125 s, ISO 100, 18 % grey: 8-bit sRGB mean 49.5 at 100 MP, 101.2 at 24 MP, 255 clipped at 1 MP). The facade now scales the conversion gain and saturation signal of every ISO regime with the pixel area relative to 6 µm, following standard output sensitivity S = 10/H (CIPA DC-004-2020 §3.2), which is independent of pixel size, and the photon count μp = A·E·t/(hν) (EMVA 1288 Release 4.0, Eq. 3). Brightness is now 101.2 at every full-frame resolution and per-pixel noise rises as pixels shrink (green standard deviation 0.18 codes at 29.4 µm, 0.93 at 6 µm, 1.83 at 2.9 µm). Read noise and dark current stay per pixel. The charge capacity follows the scaled saturation signal; this keeps the tier's ISO rating and highlight headroom and is labelled as an approximation, not a full-well model (see docs/QUICK_START.md, "ISO and pixel size"). A new assumption `sensor.isoAreaNormalization` records it when the pitch is not 6 µm. At the default 6 µm every output, assumption and hash lock is unchanged.

## 2.1.0 — published October 17, 2026

A minor release: additive, opt-in capture options for diffraction, AHD demosaicing and an optical anti-aliasing filter, per-run cost diagnostics and a measured cost table, and a fix for cancelling captures in Web Workers (#331–#333). Captures that use none of the new options are byte-identical to 2.0.0. Root exports grow from 1,668 to 1,677 symbols; none is removed.

### Added

- **`createDiffractionLimitedPsfProfile`.** A sampled lens PSF profile (`LensSampledPsfProfile`) for an ideal, aberration-free, in-focus lens with a circular pupil: one unit-sum Airy kernel per wavelength on one shared grid. The engine integrates each cell from the circular-pupil OTF, reports the tail energy outside the window per wavelength, and renormalizes. Scalar Fraunhofer approximation; see `docs/PSF_FOUNDATION.md`.
- **`simulateCapture` `lens.diffraction`.** Opt-in diffraction blur at the capture's resolved f-number (`"circular-aperture"`, optional `kernelRadiusSamples`). Stopping down now softens the image: at 128 × 128 the slanted-edge 10–90 % width grows from 1.49 px (no diffraction) to 1.56, 1.69 and 2.73 px at f/4, f/8 and f/16. `result.request.diffraction` holds the profile and how it was applied.
- **`simulateCapture` `sensor.antiAliasing`.** Opt-in optical low-pass (anti-aliasing) filter: a birefringent `"four-spot"` or `"two-spot"` point splitter (default separation one pixel, first MTF zero at Nyquist) or caller `"point-splitting"` components, passed to the engine's existing point-splitting optical-stack kernel. On a 128 × 128 Siemens star at f/8 it halves the false colour (100.8 → 52.2 bilinear, 68.7 → 25.1 AHD) and widens the slanted edge from 1.49 to 2.34 px. It multiplies the scene queries by the number of spots; with `lens.diffraction` the object-space convolution still applies (one convolution per distinct sub-site shift, tested against the per-tap quadrature to 1e-12).
- **`simulateCapture` per-run cost diagnostics.** `diagnostics.options` lists the opt-ins that changed the work of a run (new constant `SIMULATE_CAPTURE_COST_OPTIONS`, type `SimulateCaptureCostOption`), and `diagnostics.timingsMs` gains `diffraction`, `demosaic` and `encode` where those stages ran, so an application can measure each option's cost on the user's device. Additive; timings never enter a digest or output byte.
- **Cost of each `simulateCapture` option** (docs/QUICK_START.md). Measured wall time of every opt-in that affects run time at 48 × 48 and 128 × 128 relative to the default, with method, machine and what each buys: for example anti-aliasing 2.0×, pupil sampling 2 × 8 rays 13×, auto white balance 1.9×, output formats about 1×.
- **`simulateCapture` `output.demosaic: "ahd"`.** Adaptive homogeneity-directed demosaicing (`createAhdDemosaicTask`) in the facade's development, which roughly halves false colour on sharp neutral chart edges.

### Performance

- **Diffraction as an object-space convolution.** For the facade's still, distortion-free planar scene, `lens.diffraction` convolves the scene radiance once per spectral node instead of querying the scene once per PSF tap. It gives the same expected signal as the per-tap environment PSF quadrature (to 1e-12 per site, tested) and takes 0.56 s instead of 13.1 s for a 48 × 48 capture at f/8 (4-vCPU Xeon, Node 24).

### Fixed

- **`simulateCapture` cancellation in Web Workers.** 2.0.0 yielded to the host with `scheduler.yield()` where available. Its continuations run ahead of ordinary queued tasks (WICG Prioritized Task Scheduling, continuation priorities), so a worker's cancel message waited until the whole capture finished. The facade now yields with a `MessageChannel` message, else `setImmediate`, else `setTimeout`; queued tasks, including the caller's abort, run at the next yield, and the 4 ms timer clamp is still avoided (`src/facade/host-yield.ts`). Output is unchanged. Chromium 141 worker, 128 px capture cancelled after 100 ms, three rounds: 2.0.0 ignored the cancel and finished (2.12–2.34 s), now it aborts after one tile and the next 16 px request returns 0.15–0.20 s after the cancel; an uncancelled 128 px capture takes the same time (medians 2.17 s before, 2.16 s after, six alternating rounds).

## 2.0.0 — published October 17, 2026

A major release.

**In short.** 2.0.0 fixes correctness problems found in the first 2.0 review, makes several parts much faster without changing their output, and adds a large set of new features. Some of the fixes change numbers that 1.x produced, change stored identities (hashes and seeds), or reject input that 1.x accepted. Any of those can break existing users, so the version number goes from 1 to 2. Root exports grow from 1,227 to 1,668 symbols, and none is removed.

What it contains:

- the correctness fixes and bit-identical performance work of the first 2.0 review (#270–#288);
- the 2.0 feature streams (#290–#304): sensor gain and fixed-pattern noise, colorimetry, RAW development fixes, optics, rolling shutter and flash, export formats, image processing, the `simulateCapture()` facade (a single simple entry point), and an opt-in WebGPU backend;
- the completion work (#305–#323): the lean native RAW executor and further native RAW speed-ups, the `simulateCapture()` integration, the native RAW DNG writer, the agent guide, free-source citations, strict inputs everywhere, the licence cleanup, and the finished WebGPU backend;
- the licence guard (#324) and the final pre-release review fixes (#325–#328 and this record's update).

See [the 2.0.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_2_0_0.md) for the science evidence and the compatibility table.

### Breaking changes

Each item ends with its *Migration* (what an existing user must do). Several items only add new values to a type union. Those break only code that switches over every value of that type (an exhaustive switch).

**Sensor and noise**

- **Noise model `photivra-native-raw-noise` 0.4.0, with independent per-site seeds (#270, #283, #290).**
  - *Why:* the old seed schedule, `seed + 2i`, gave neighbouring pixels a lag-1 noise correlation of about 0.84, so their noise was not independent.
  - *What changed:* per-site charge and read-noise seeds are now `MurmurHash3_x86_32(captureSeed, absoluteNativeIndex, streamId)` (seed schedule `murmur3-capture-seed-native-index-stream-v2`). `createRandom` scrambles its seed with the MurmurHash3 `fmix32` finalizer.
  - *Effect:* every realized RAW code and every recorded seed changes, including direct `simulateSensorChargeRealization`/`simulateSensorRawCode` calls. Result model versions: charge realization **3.0.0**, stochastic RAW code **4.0.0**, expected readout **2.0.0**.
  - *Migration:* results stay deterministic for a given seed at any tile width, but 1.x realizations cannot be reproduced. Captures, plans and replays that carry noise model 0.1.0–0.3.0 are rejected. Re-capture with 2.0.0, and keep old outputs as historical artifacts.
- **ISO now drives sensor gain; generic tier presets 2.0.0 (#290).**
  - *What changed:* readout regimes `base`/`high` are replaced by one regime per ISO, `iso-<S>`, with 12-bit (consumer) or 14-bit ADCs (analog-to-digital converters). `presetVersion: "1.0.0"` is rejected. The producer rejects a regime whose `exposureIndexGain.exposureIndex` differs from `capture.exposure.iso`.
  - *New required result fields:*
    - `SensorChargeRealization` gains `fixedPatternNoiseProfileId`, `photoResponseGainFactor`, `darkCurrentFactor`, `hotPixel`, `photoSampledMeanElectronCount` and `darkSampledMeanElectronCount`.
    - `SensorRawCodeSample` gains `fixedPatternNoiseProfileId`, `fixedPatternReadoutOffsetElectrons`, `adcIntegralNonLinearityOffsetCodes`, `adcCodeBeforeDigitalGain` and `digitalGain`.
    - `SensorExpectedReadoutSignal` gains `adcIntegralNonLinearityOffsetCodes`, `digitalGain` and `expectedCodeAfterDigitalGain`. `expectedDigitalSaturation` now uses the code after digital gain.
  - *Migration:* save selections and optical states with preset 2.0.0, and pick the `iso-<S>` regime that matches the capture ISO.
- **Capacity assessments are bound to their charge (#273, #280).**
  - *What changed:* an assessment must match the charge it is applied to, by exact equality of `totalExpectedStoredElectronCount`, on both readout paths. The stochastic path reports `digitalSaturationApplied` once the code reaches (`>=`) the digital saturation code.
  - *Migration:* compute the assessment from the same charge you pass.

**RAW development and DNG**

- **RAW development output changes (#295).**
  - *What was wrong and is now fixed:* white balance was applied twice with camera matrices that were not white-normalized. Normalization now uses the effective white rather than digital full scale. Clipped highlights stay neutral, and saturation flags are honoured.
  - *DNG output changes:* WhiteLevel, AsShotNeutral, BlackLevel/CFAPattern phase (now relative to the ActiveArea origin) and DNGVersion (now 1.4).
  - *Effect:* `simulationHash` and file hashes change. `diagnostics.captureSaturation` can be `"consumed-in-raw-development"`.
  - *Migration:* re-develop and re-export; update stored hashes.
- **New required RAW fields (#295).**
  - `NativeRawOutput` requires `effectiveSaturationCodes` (one Uint16 per CFA phase).
  - `SensorRawCaptureSample` requires `effectiveSaturationCode`, `systemConversionGainElectronsPerCode` and `readNoiseRmsElectrons`, each constant per CFA phase.
  - *Migration:* hand-built RAW objects must supply them. `calculateEffectiveSaturationCode` computes the first.
- **`createNativeRawDevelopmentTask` takes ownership of `input.raw` (#295).**
  - Its arrays are detached (zero-copy `ArrayBuffer.transfer`, or copied where that is unsupported) and returned in `output.raw`.
  - RAW integrity errors (spans, flags, white levels) now surface from `run()`, not at creation.
  - The provider is now `{ yieldControl, onProgress? }`. A bare function is deprecated but still accepted in 2.x.
  - *Migration:* copy the RAW first if you still need it, and handle integrity errors from `run()`.

**Optics and geometry**

- **Exact thin-lens depth-of-field limits (#271, #279, #293).**
  - *What changed:* `calculateDepthOfField` (and `simulatePocCamera().depthOfField`) now uses the exact thin-lens formulas: near = s(H − f)/(H + s − 2f) and far = s(H − f)/(H − s), with far infinite (`null`) when s ≥ H. (s = focus distance, H = hyperfocal distance, f = focal length.) Model `thin-lens-depth-of-field` 1.1.0.
  - *Example:* for 50 mm at f/8, c 0.03 mm, s 5 m, the limits move from 3.394595/9.486405 m to 3.389371/9.527439 m.
  - It now rejects `circleOfConfusionMm ≥ focalLengthMm/aperture`.
  - `calculateDefocusCircle` uses a numerically stable closed form (model 1.1.0). Values change in the last bits, and more where cancellation used to occur.
  - *Migration:* update stored expectations. There is no option for the old approximation.
- **Camera rotation sign on all three axes, and shake pitch sign (#276, #284).**
  - *What was wrong:* 1.x produced the mirror image on every axis. Rotation mappings now follow the documented right-hand rule about camera +X/+Y/+Z.
  - *Now:* positive yaw gives `deltaMm.x = +d·tan(yaw·t)`; positive pitch gives `deltaMm.y = −d·tan(pitch·t)`; positive roll rotates content counter-clockwise.
  - *Effect:* everything built on the mappings changes with them: trajectories, temporal quadrature, rolling-shutter paths, aperture rays, environment radiance query and capture.
  - `estimateCameraShakeBlur()` keeps its yaw sign, but its pitch `deltaYmm`/`deltaYPixels` flip sign. It rejects a per-axis rotation ≥ π/2 over the exposure.
  - Rotation and stabilization provenance models go to 2.0.0.
  - *Migration:* to reproduce 1.x mappings, negate all three angular-velocity components. To reproduce 1.x shake values, negate the pitch rate.
- **Complex-pupil PSF zero padding and support bound (#276, #284, #293).** (PSF = point-spread function, how the lens spreads a point of light.)
  - *What changed:* `calculateLensComplexPupilPsf()` pads each axis to M = max(grid, 2S − 1). That is the exact condition for no wrap-around (Goodman sampling Q > 2).
  - *Effect:* pupils whose support exceeds (grid + 1)/2 samples get a larger kernel with different values (a full 5×5 disk becomes 9×9).
  - Support wider than `propagationDistanceMm / apertureFNumber` throws `InvalidScientificInputError`. `sampling.declaredPupilDiameterMm` reports that bound.
  - Model 2.0.0; tier envelopes re-baselined.
  - *Migration:* read kernel geometry from the returned kernel, and fix profiles whose support contradicts their f-number.
- **Crop rounding; crop models 2.0.0 (#276, #282, #293).**
  - *What changed:* `calculateCenteredCrop` floors the shorter axis, and derives the longer one as round(short · L / S), capped at floor(L / cropFactor). A quotient within 4 ulps (units in the last place) of the next whole pixel counts as that pixel.
  - *Effect:* the longer axis can be 1 px smaller than in 1.x (6000×4000 at 1.7× gives 3528×2352).
  - `calculateSubjectFramingCrop` no longer reports a subject that fits as clipped.
  - *Migration:* update stored crop dimensions.
- **35 mm crop factor (#293).**
  - *What changed:* the crop factor is now √(1872/(w² + h²)), and the diagonal avoids `Math.hypot`. Some `cropFactor35Mm`, `diagonalMm` and `equivalentFocalLength35Mm` values change by 1 ulp.
  - *Migration:* none for archives; stored focal equivalents are accepted within 8 ulps.
- **Type widenings (#296, #303).**
  - `LensSampledPsfProfile.interpolation` is the union `LensSampledPsfInterpolation`.
  - Front-of-lens filter `polarizationModeled` fields are `boolean`; filter `schemaVersion` is `"0.1.0" | "0.2.0"`; `compositionModel` gains a Stokes–Mueller value; results add `incidentPolarization`/`transmittedPolarization`.
  - `PreparedGeometricMapping.schemaVersion` is `"0.1.0" | "0.2.0"`; the transform purpose union gains `"projection"`; `DigitalGeometricTransform` gains two variants.
  - `SensorEnvironmentRadianceQuery.projection` can be `null` (only with a non-rectilinear mapping).
  - `ProductionImageFormationBlockerCode` gains `missing-lens-field-mapping`.
  - *Migration:* existing 0.1.0 profiles and documents work unchanged; update exhaustive switches.

**Exposure, motion and flash**

- **Flash, readout and metering unions (#297).**
  - `FlashSyncCapabilityProfile.highSpeedSyncSupported` is `boolean`, with optional `highSpeedSync`. `schemaVersion` is `"0.1.0" | "0.2.0"`. 0.1.0 documents parse unchanged and cannot claim HSS (high-speed sync).
  - `ProductionTemporalCaptureResult.readoutExposureSynchronization` adds `"electronic-rolling-shutter-line-linked"`.
  - `CreateManualFlashIlluminationOverlayInput.resolvedSync` widens to `FlashOverlaySyncRegistration`.
  - `ExposureMeteringPolicy` gains `highlight-priority`.
  - Metering provenance `relative-pre-exposure-metering` is 1.1.0, with no change in value.
  - *Migration:* update exhaustive switches; use a 0.2.0 sync profile for HSS.
- **White-balance source `"color-temperature"` (#291).**
  - `ResolvedWhiteBalanceState.source` and `CaptureWhiteBalanceIntent.source` gain this value.
  - The `adopted-white-xyz-scaling` variant of `CaptureColorWhiteBalance` gains an optional `transform`, which is rejected on other kinds.
  - *Migration:* add a case to exhaustive switches; existing serialized states still parse.

**Serialization, validation and export**

- **Stricter input validation (#276, #282, #293).**
  - Canonical JSON rejects non-plain objects (Map, Set, Date, typed arrays, class instances and similar) and array holes, instead of hashing them as `{}`. Output for plain JSON is byte-identical.
  - Root functions throw `InvalidConfigurationError` for null, primitive, array or missing sub-object input. Every calculator rejects unknown fields (next item).
  - `estimatedResult`/`calibratedResult` require `quality`, and result factories reject empty provenance identities.
  - `calculateSensorResponsivityPhotocurrent` always validates `operatingElectricalConditions` and returns them parsed.
  - `serializeProductionImageFormationPlan` rejects objects whose version or fingerprint does not match.
  - *Migration:* pass plain JSON, remove extra fields, and give factories a quality and a provenance.
- **Every calculator rejects unknown input fields (#276).**
  - *Why:* 1.x ignored an unknown field on 196 root functions, for example `calculateSignalToNoise()` and `calculateProjectedMotionBlur()`. A typo or a wrong unit suffix (`focusDistanceMm` for `focusDistanceM`) then fell back to a default without any error.
  - *What changed:* every root function that takes an input object now throws `InvalidConfigurationError` for an unknown top-level field, most with the message `<name> input has unknown field "<field>".` `test/root-export-input-errors.test.ts` lists every root function. The record parsers follow in the next item.
  - *Effect:* calls with extra fields now fail. `prepareImageFormationContext()` and `createProductionCaptureSnapshot()` still accept the `version` and `fingerprint` of a record they produced, and recompute both.
  - *Migration:* remove extra fields, and fix misspelled or wrong-unit field names. To change an engine result and pass it back, copy only the documented input fields.
- **Every record parser rejects unknown fields, at every level (owner decision, 2026-10-17).**
  - *Why:* the `parse*()` parsers and the functions that take a whole record silently dropped fields they did not know. A misspelled or stale field in a stored profile was lost without any error.
  - *What changed:* every `parse*()` record parser, and the 13 record-taking functions (`assessMtfOnlyPsfRenderability`, `assessRadiometryReadiness`, `assessSceneMaterialResponseFidelity`, `calculateEffectiveSaturationCode`, `createRollingShutterCaptureExposureSchedule`, `createTtlScaledFlashProfile`, `integrateDiscreteSpectralLineMeasure`, `prepareColorMatchingFunctions`, `prepareColorimetricSpectrum`, `resolveAntiAliasingSpatialKernel`, `resolveSceneIlluminationDiscreteLineMeasure`, `serializeProductionImageFormationPlan`, `validateCalculationQuality`), throws `InvalidConfigurationError` for an unknown field at any object level. The message names the path and the field, for example `sceneIlluminationProfile.sources[0].magnitude has unknown field "wattsPerSteradian".` Parsers that already had their own message keep it and add `Unknown field "<field>".` Each accepted schema version, and each `kind` of a record, has its own allowed fields, so a field of another version or kind is rejected too. Records the engine writes still parse: fixed flags such as `sceneRadianceCalculated: false` are accepted with their fixed value only, and a resolved boundary schedule may keep its derived `unitVectorNative` if it matches. `calculateEffectiveSaturationCode` accepts a `SensorRawCodeSample` plus the regime's `integralNonLinearity`, and nothing else. Scientific output is unchanged.
  - *Effect:* stored profiles and records with extra fields no longer parse. Old schema versions (for example filter 0.1.0, flash sync 0.1.0, sensor architecture 0.2.0) still parse when they hold only their own fields. Nested records passed to calculators are checked by the same parsers, so extra nested fields fail there too.
  - *Migration:* remove unknown fields from stored profiles and records; the error names the field.
- **Read-only result envelopes (#276).**
  - *Why:* a caller could change a result that another caller or a cache shared.
  - *What changed:* every `CalculationResult` is frozen. The envelope, `provenance` (with `assumptions`) and `quality` are frozen all the way down; `value` is frozen at its top level. `CalculationResult` marks `value`, `provenance` and `quality` as `readonly`. Nested objects inside `value` and typed arrays stay mutable; domains that own their data (captures, RAW, export metadata, presets) already freeze it deeply.
  - *Effect:* writing to a result throws a `TypeError` in strict-mode code (and fails silently in sloppy-mode scripts). The result factories also freeze the value, assumptions and quality objects you pass them. Every result costs a few `Object.freeze` calls (measured A/B against 28f8b61 on a shared 4-vCPU Xeon host, Node 24.21, medians of 3–5 alternating runs; indicative only):
    - per-point mapping calls (`npm run bench:image-formation`): about 0.3–0.45 µs more per call, 1.2–1.9× slower; the batch mapping APIs 0.91–1.08× (within noise);
    - `simulatePocCamera()` (`scripts/benchmark-composed-baseline.mjs`), which builds many internal results per request: 1.62–1.69× slower (11.9 → 19.6 µs per base request). Freezing only the envelope measured 1.15–1.28×; no freezing measured 0.97–1.20×;
    - native environment RAW (`scripts/benchmark-v1-environment.mjs`): 0.84–1.08×, within noise, because its lean executor builds few envelopes;
    - a generic deep freeze of `value` made a small scalar call about 3× slower and was not adopted. See `docs/API_STYLE.md` "Read-only results".
  - *Migration:* copy a value before changing it (`{ ...result.value }` or `structuredClone(result.value)`). Use the batch mapping APIs in per-point loops.
- **Consistent error classes (#276).**
  - *Why:* the same kind of mistake threw different classes in different modules. For example a non-object input threw `InvalidScientificInputError` in some calculators and `InvalidConfigurationError` in others, and a negative flash guide number threw `InvalidConfigurationError`.
  - *What changed:* one rule (`docs/API_STYLE.md` "Error classes"). A wrong shape is an `InvalidConfigurationError`: a non-object or non-array, a missing sub-object, an unknown field, an unknown kind, mode, policy or version string, or a malformed identifier. A bad number in a calculation is an `InvalidScientificInputError`. Defects inside a versioned record or options object stay configuration errors. About 190 throw sites moved from `InvalidScientificInputError` to `InvalidConfigurationError`. The scalar flash (`calculateFlashGuideNumber`, `calculateFlashPowerForDistance`, `resolveTtlFlashExposure` numbers), shutter-angle and video (`calculateShutterAngleExposureSeconds`, `calculateShutterAngleFromExposureSeconds`, `assessShutterAngleRule`, `resolveVideoFrameSequence` numbers), `calculateHighlightPriorityPlacementSignal` and `calculatePhotonEnergyFromWavelength` wavelength checks moved the other way. Internal seed-derivation errors are `InvalidScientificInputError` instead of a plain `RangeError`. Messages and `code` fields are unchanged. `test/error-class-consistency.test.ts` scans the source for violations.
  - *Effect:* `instanceof` checks and `code` comparisons on these errors can change. `InvalidScientificInputError` still extends `RangeError` and `InvalidConfigurationError` still extends `TypeError`.
  - *Migration:* catch both domain classes, or branch on `error.code`: `INVALID_CONFIGURATION` means fix the shape or field names, `INVALID_SCIENTIFIC_INPUT` means fix the value.
- **Spectral channel binding format v2 (#276, #282, #293).**
  - `SENSOR_SPECTRAL_RESPONSE_CHANNEL_BINDING_FORMAT` is `photivra-spectral-channel-response-canonical-json-v2` (sorted-key JSON of the parsed channel).
  - v1 bindings from 1.5.0 and earlier are rejected with a version error.
  - *Migration:* recompute the quadrature and reduction with 2.0.0.
- **Print JPEG schema 0.2.0 and baseline JPEG encoder v2 (#274, #278, #298).**
  - Print JPEG output gains `encoderId`.
  - IFD0 always carries XResolution/YResolution/ResolutionUnit (72 dpi when `pixelsPerInch` is omitted — the Exif 2.32 value for unknown resolution) and YCbCrPositioning.
  - The Exif IFD adds ExifVersion `"0232"`, FlashpixVersion and ComponentsConfiguration. The paired-export JPEG gets the same tags.
  - `EXPORT_JPEG_ENCODER_ID` is `photivra-baseline-jpeg-444-v2`: correctly rounded DCT cosines and half-away-from-zero quantization. Bytes differ from 1.x only where a coefficient sat within about one ulp of a half-integer, and are now identical across V8 and JavaScriptCore.
  - `maximumProviderReads` now caps exactly ⌈crop height/32⌉ × ⌈crop width/256⌉ crop-aligned strip reads, and fails before the first read when the cap is too small.
  - *Migration:* treat JFIF units = 0, or the absence of `pixelsPerInch` in the XMP plan, as "no physical size"; size the read budget by the new formula.
- **POC API 1.0.0 (#276, #282, #293).** (POC = the proof-of-concept `simulatePocCamera()` contract.)
  - `POC_SIMULATION_API_VERSION` is **1.0.0**. `simulatePocCamera()` values change through depth of field, crop and shake pitch.
  - The repository-only POC transport (not a package export) now returns: 400 for out-of-range aperture/focus and malformed JSON (fixed message); 413 `PAYLOAD_TOO_LARGE`; 422 `SIMULATION_RESULT_OUT_OF_RANGE` for non-finite results; 500 `INTERNAL_ERROR` with a fixed message; and a bodiless 204 preflight.
  - *Migration:* handle 413, 422 and 500 as well as 400.
- **Package contents (#293).**
  - The manifest has no `prepare` or other install scripts. Git installs need `npm ci && npm run build`; contributors run `npm run hooks:install`.
  - No longer shipped: declaration maps; docs other than USAGE, API_REFERENCE, QUICK_START, AGENT_GUIDE (#313), `llms.txt` (#313), `api/` and examples; and the unreachable `browser-native-reference-*` and `schema/{camera,scene}.js` modules.
  - *Migration:* read the other guides in the repository.

**Colorimetry: third-party coefficients removed (owner decision, 2026-10-17)**

- **Own CIE 1931 colour-matching-function fit replaces the Wyman et al. (2013) coefficients.**
  - *Why:* the Wyman, Sloan & Shirley paper is CC BY-ND. The owner decided to remove third-party numbers with any licence question.
  - *What changed:* `estimateCie1931ColorMatchingFunctions` uses coefficients the engine fitted itself to the CIE 1931 2° data (same kind of model: a sum of piecewise Gaussians). The CMF source kind `"wyman-2013-cie-1931-multi-lobe-fit"` is now `"analytic-cie-1931-multi-lobe-fit"`, and `WYMAN_2013_CMF_DOMAIN_NANOMETERS` is now `ANALYTIC_CIE_1931_CMF_DOMAIN_NANOMETERS` (still 360–830 nm). The provenance model is `cie-xyz-spectral-integration-analytic-cmf`, and `COLORIMETRY_MODEL_VERSION` is 2.0.0. The fit is still an approximation, slightly closer to the CIE data (maximum error 0.0122/0.00733/0.0221 for x̄/ȳ/z̄, was 0.0140/0.00800/0.0222; see `docs/COLORIMETRY.md`).
  - *Effect:* colour outputs change slightly. Illuminant A integrates to xy (0.4480, 0.4074), was (0.4463, 0.4087). `simulateCapture()` RAW codes move by up to about 0.5 % (mean +1 to +5 codes), so its pinned output digests changed.
  - *Migration:* replace the old kind and constant names. Re-render anything that must match 2.0.0 colour exactly.
- **Planckian locus computed from Planck's law; the Kim et al. (2002) spline is removed.**
  - *Why:* the cubic-spline coefficients come from Kang et al. (2002), which is also claimed in a (lapsed) patent. The owner decided to remove them.
  - *What changed:* the locus is the chromaticity of Planck's law integrated against the engine's analytic CMFs on 1 nm nodes, 1000–100000 K. The locus kind `"kim-2002-cubic-spline"` is now `"planck-analytic-cmf"`, the default of `resolveColorTemperatureWhiteBalance`. `KIM_2002_PLANCKIAN_LOCUS_RANGE_KELVIN` (1667–25000 K) is now `PLANCKIAN_LOCUS_RANGE_KELVIN` (1000–100000 K). `estimatePlanckianLocusChromaticity` keeps its name and uses the new locus. Resolved white-balance states record `planckianLocusModel: "planck-analytic-cmf"`, and states with `"kim-2002-cubic-spline"` are rejected.
  - *Effect:* locus points move by up to 7.0e-4 in CIE 1960 uv from 2000 to 25000 K (1.4e-3 at 1667 K). The CCT of the daylight-locus point at 6504 K becomes 6516.6 K (was 6500.0 K), and Kelvin white-balance gains change by up to 0.5 %. A CCT/Duv search costs about 0.03 ms (0.02 ms with the spline; see Performance).
  - *Migration:* replace `{ kind: "kim-2002-cubic-spline" }` with `{ kind: "planck-analytic-cmf" }` (or omit it for the default) and the range constant name. Re-resolve stored Kelvin/tint white-balance states. For a locus from tabulated CIE CMFs, use `{ kind: "planck-integration", colorMatchingFunctions, quadratureNodes }`.
- **CIE94: the `cie94-textiles` preset is removed; callers pass their own factors.**
  - *Why:* the textiles weights trace only to secondary web pages, not to a free primary source. The primary, CIE 116-1995, is not free.
  - *What changed:* the formulas `"cie94-graphic-arts"` and `"cie94-textiles"` are replaced by one formula, `"cie94"`. By default it uses the formula's published reference conditions (k_L = k_C = k_H = 1, K₁ = 0.045, K₂ = 0.015, the old graphic-arts values). A new option, `cie94Factors: { lightness, chroma, hue, k1, k2 }` (type `Cie94ParametricFactors`), sets all five factors. It is validated and rejects unknown fields.
  - *Effect:* the old formula names are rejected. Default results equal the old `"cie94-graphic-arts"` results. The result's `formula` and method id are now `"cie94"` and `"color-difference-cie94"`.
  - *Migration:* replace `"cie94-graphic-arts"` with `"cie94"`. For textiles or other conditions, pass the factors explicitly from a source you have checked: `{ formula: "cie94", cie94Factors: { lightness, chroma, hue, k1, k2 } }`.

### Added

- **`simulateCapture()` (#300).** A full capture from a few options.
  - Returns the image, packed RAW, the executed request and plan, provenance, and an `assumptions` list naming every default.
  - Exposure modes: manual, aperture-priority, shutter-priority and program.
  - White balance: by scene illuminant, auto, none, Kelvin/tint, or gains.
  - Output: `srgb-8`, `srgb-16` or `jpeg`.
  - Procedural chart presets (uniform, slanted edge, Siemens star, step wedge, grey ramp, checkerboard, point grid, caller-spectrum patches) with `resolveChartScene` and helpers.
  - `SIMULATE_CAPTURE_FACADE_VERSION` 1.0.0; `docs/QUICK_START.md` (shipped) and `docs/examples/simulate-capture.mjs`.
- **`simulateCapture()` uses the 2.0 features (#306, #307).** All opt-in. Without the new options, the 1.0 facade output is byte-identical at the same illuminance (the default illuminance changed; see *Free-source citations* below), apart from the colour-matching-function change under *Breaking changes*. Every choice is listed in `assumptions`.
  - `output.format: "png"` with `colorEncoding` `srgb`, `display-p3` or `rec2020`. The unclipped linear development is converted through CIE XYZ, clipped once in the target gamut, and signalled with cICP. The `rec2100-pq` and `rec2100-hlg` encodings prepared for 2.0 were removed before release: pQ and HLG (ITU-R BT.2100) are not shipped in 2.0 because their patent holders offer only licence-on-request declarations (owner decision, 2026-10-17; see the patent review in `THIRD_PARTY.md`).
  - Optional `gamutMapping: "perceptual"` (constant CIELAB L* and hue).
  - `output.format: "dng"`.
  - `output.demosaic` (`bilinear`) and `borderHandling` (`margin`, `mirror`).
  - `lens.projection`, `lens.distortion` (radial or Brown–Conrady), `lens.vignetting` and `lens.psf`.
  - `motion.angularVelocityRadPerSec` and `motion.shutter: "rolling"`.
- **Native RAW DNG (#307).** `serializeNativeRawDng()` writes a lossless 16-bit CFA (colour filter array) DNG directly from packed native RAW.
  - Tags: per-phase BlackLevel and CFAPattern from the ActiveArea origin; WhiteLevel from the effective saturation code; ActiveArea, DefaultCrop, Orientation, ColorMatrix1, ForwardMatrix1, AsShotNeutral, BaselineExposure and an optional NoiseProfile.
  - It declares no linear master, and counts the saturation flags DNG cannot carry.
  - `NATIVE_RAW_DNG_SCHEMA_VERSION` 1.0.0.
- **Colorimetry (#291).**
  - Analytic CIE 1931 colour-matching functions (the engine's own fit, labelled approximation) or caller-tabulated CMFs; `integrateSpectrumToXyz`.
  - Planck radiance, illuminant A, CIE daylight with caller-supplied basis spectra, the Planckian locus from Planck's law, McCamy CCT, and nearest-locus CCT/Duv with its inverse. (CCT = correlated colour temperature.)
  - Chromatic adaptation: Bradford, CAT16 and XYZ scaling, with a caller-supplied degree of adaptation. CAT02, the von Kries Hunt–Pointer–Estévez transform and a CIECAM02 degree-of-adaptation helper are not part of 2.0: no free source we could confirm prints the CAT02 or HPE matrix or the CIECAM02 formula for D (owner decisions, 2026-10-17). The `"cat02"` and `"von-kries-hpe"` transforms and `calculateDegreeOfAdaptation` prepared for 2.0 never ship, in `calculateChromaticAdaptationMatrix` or in `calculateCaptureColorTransform`. CAT16 has a free source, IS&T CIC24 2016 Eq. (15).
  - CIELAB/LCh, and ΔE76, CIE94 and CIEDE2000.
  - `estimateCameraColorMatrix`.
  - RGB colour spaces (sRGB, Rec.709, Display P3, Rec.2020) and sRGB, BT.709 and BT.1886 transfers; gamut mapping. PQ and HLG (ITU-R BT.2100) are not shipped in 2.0 because their patent holders offer only licence-on-request declarations (owner decision, 2026-10-17; see the patent review in `THIRD_PARTY.md`). The PQ/HLG functions and constants prepared for 2.0 (`evaluatePqEotf`, `evaluatePqInverseEotf`, `PQ_CONSTANTS`, `evaluateHlgOetf`, `evaluateHlgInverseOetf`, `HLG_CONSTANTS`, `calculateHlgSystemGamma`, `prepareHlgReferenceDisplay`, `HlgReferenceDisplay`) never ship. `resolveRgbColorSpace("rec2020").sources` lists only ITU-R BT.2020-2.
  - `resolveColorTemperatureWhiteBalance` turns Kelvin + tint into channel gains. `calculateCaptureColorTransform` takes an optional adaptation `transform`.
- **Sensor (#290).**
  - `createIsoGainReadoutRegimes()`: ISO-dependent analog and digital gain, with read noise per conversion gain.
  - Regime fields `adc.digitalGain`, `adc.integralNonLinearity` and `exposureIndexGain`.
  - Opt-in fixed-pattern noise (`parseSensorFixedPatternNoiseProfile`, `calculateSensorFixedPatternSite`, `SENSOR_FIXED_PATTERN_NOISE_MODEL`).
  - A `log-linear-temperature-table` dark-current model.
  - Tier `rollingReadoutTiming` and `fixedPatternNoise` assets.
- **RAW development (#295).**
  - `highlightMode` (`clip` or `reconstruct`) with diagnostics.
  - Tone curves `extended-reinhard-luminance` and `naka-rushton-luminance`.
  - `calculateEffectiveSaturationCode`.
  - DNG ForwardMatrix1, BaselineExposure, NoiseProfile and AnalogBalance.
  - Progress reporting on development and native SDR.
  - `createPhotographicExportPair(input, { signal })`.
- **Optics (#296, #303).**
  - Fisheye and equirectangular projections (`calculateLensProjection*`, and an optional `projectionModel` on field of view).
  - Brown–Conrady distortion and its inverse.
  - Longitudinal chromatic aberration and Cauchy dispersion.
  - Natural and mechanical vignetting.
  - Polygon-pupil Fraunhofer PSF.
  - Zernike/Seidel wavefronts and the Maréchal Strehl ratio.
  - Centroid-aligned and rotational PSF interpolation.
  - A linear polarizer (filter schema 0.2.0).
  - Atmospheric haze.
  - Focus breathing.
  - Geometric mappings gain `brown-conrady` and `projection-remap` transforms (mapping schema 0.2.0). Environment capture accepts an optional `lensFieldMapping`, which the production plan composes.
- **Motion, video and flash (#297).**
  - Electronic rolling-shutter exposure schedules, so skew, partial exposure and flicker banding emerge in image formation.
  - Video frame sequences and shutter-angle helpers.
  - Flash guide number, pre-flash TTL (through-the-lens metering) and high-speed sync (sync schema 0.2.0).
  - The `highlight-priority` metering policy.
- **Export formats (#298).**
  - `parseDngRawImage`: a bounded DNG/TIFF-EP reader (uncompressed and lossless JPEG, 8–16 bit), with `DNG_IMPORT_SCHEMA_VERSION` 1.0.0 and `DNG_IMPORT_LIMITS`.
  - `parseLosslessJpeg` (ITU-T T.81 Annex H).
  - `serializePngImage`: 8/16-bit RGB PNG with sRGB, iCCP or cICP for Display P3 and BT.2020 (sRGB, BT.709 or linear transfer); mDCV/cLLI metadata; deterministic in-house zlib. No PQ or HLG code points.
  - `EXPORT_JPEG_ENCODER_ID`.
  - AVIF and HEIC are not provided.
- **Processing (#302).** All opt-in. See `docs/PROCESSING.md`.
  - Bilinear Bayer demosaic profiles, AHD demosaicing and CFA-plane reconstruction. The Malvar–He–Cutler kernels prepared for 2.0 were removed before release (owner decision, 2026-10-17): Microsoft's US 7,502,505 is in force until about January 25, 2027, and its claim 1 closely matches the method. The `malvar-he-cutler-2004` kernel and the `simulateCapture()` option `output.demosaic: "malvar-he-cutler"` never ship. They may return after the patent expires (about 25 Jan 2027). Bilinear (the default) and AHD are unchanged, and the hash-lock tests confirm the default output is unchanged. See the patent review in `THIRD_PARTY.md`.
  - `borderHandling: "mirror"` for RAW development.
  - Noise-optimal HDR bracket merge, and conversion to float32 linear BT.2020 (`createHdrImageEncodingTask`, `transfer: "linear-float32"` only). Its PQ/HLG modes and their integer-code options were removed before release; the SDR outputs are unchanged, as the hash-lock tests confirm.
  - Reinhard and Durand–Dorsey tone mapping, exposure fusion, focus stacking and known-rotation panoramas.
  - Bilateral and non-local-means denoise, unsharp mask, and an explicitly synthetic film grain.
  - A shared `ProcessingTask` contract.
- **Opt-in WebGPU backend (#304).** See `docs/WEBGPU.md`.
  - `createImageKernelAccelerator()` runs isoplanatic PSF convolution, native capture SDR and packed RAW development as `webgpu-f32`.
  - Results are labelled with a float32 error bound stated in advance, and are never claimed to be bit-identical. The CPU float64 reference stays the default.
  - Also `calculateIrradianceConvolution()` and its plan (schema 0.1.0), `ImageKernelExecutionError`, and the repository-only `npm run test:webgpu`.
- **WebGPU image-formation stages and accuracy contract (#277).** See `docs/WEBGPU.md`.
  - **Accuracy contract:** per-stage a-priori bounds, kept separate from method error, and `composeRelativeErrorBounds()` for chaining linear stages.
  - **Sensor stage:** `simulatePackedSensorRaw()` (schema 0.1.0) is the per-site producer's charge, noise and ADC on typed arrays. It is bit-identical to `calculateNativeRawSite`. `accelerator.simulateSensorRaw()` runs it on `webgpu-f32` with the same seeded noise model (`photivra-native-raw-noise` 0.4.0, MurmurHash3 per-site seeds). The new `exact-except-flagged-sites` label means every unflagged site equals the reference exactly. Flagged sites are listed in `flaggedSiteIndices` and covered by a statistical-equivalence test.
  - **Sensor stage, fixed-pattern noise and extra charge:** `PackedSensorRawInput` takes an optional `fixedPatternNoise` (a `SensorFixedPatternNoiseProfile` and its colour-site origin) and up to 8 `additionalChargeComponents` (Poisson or deterministic). The reference stays bit-identical to the per-site engine functions with both (tested), and `webgpu-f32` keeps the `exact-except-flagged-sites` guarantee (0 differing sites on SwiftShader).
  - **Luminance tone curves on the GPU:** `renderNativeCaptureSdr` and `developNativeRaw` on `webgpu-f32` now run `extended-reinhard-luminance` and `naka-rushton-luminance` (exponent ≥ 1) instead of rejecting them. Their code bound is a running bound: a fixed per-sample formula evaluated from the kernel's own values, and the run's largest value is reported. On SwiftShader every code was within 1 of the reference.
  - **Kernels from lens PSFs:** `resolveLensPsfConvolutionKernels()` (schema 0.1.0) resolves a `LensSampledPsfProfile` at each patch centre with `resolveLensSampledPsf` and maps its taps onto site displacements with the per-site quadrature's own inverse support. Equal pitches give exact site sampling; other pitches use bilinear splatting, a labelled approximation that is the adjoint of bilinear interpolation (tested). Several wavelengths give a weighted spectral kernel.
  - **Scene radiance on the GPU:** `calculateChartRadianceBatch()` (schema 0.1.0) answers many radiance or spectral-integral queries on the engine's chart presets, using the planar provider's own `radianceAt`. `accelerator.evaluateChartRadiance()` runs it on `webgpu-f32`: the GPU classifies materials with a-priori bounds, flagged points are recomputed on the host, and every value is the reference rounded once to float32 (relative 2^-24; 0 misclassified points on SwiftShader). `mapEnvironmentDirectionsToChartPoints()` converts environment-direction queries.
  - **Per-fixture rollout:** for every built-in chart preset, the GPU image-formation path's method error against the per-site engine is measured on sampled tiles and pinned in tests (`docs/WEBGPU.md`, "Per-fixture rollout"). With a synthetic, strongly field-varying PSF and 8-site patches it is 1.2–2.5 % of the tile peak, and larger at sub-site detail (16.8 % at a point-grid disk edge with 2 µm PSF samples; 24.9 % at the Siemens-star centre, where both paths alias). These are accuracy numbers, not speed.
  - **Exposure and motion:** `calculateTemporalExposureSum()` (schema 0.1.0) is a weighted sum of shifted frames with per-row weights, for rolling or global readout. Sub-site shifts use bilinear interpolation, a labelled approximation. `accelerator.sumTemporalExposure()` runs it on `webgpu-f32` with a relative bound.
  - **Timings:** the repository-only `npm run bench:webgpu` times the stages at 6–24 MP on the owner's hardware. No hardware timings have been measured yet.
- **Optical-stage reuse (#288).** `NativeEnvironmentRawInput.opticalStage` returns an opaque optical stage. `createNativeEnvironmentSensorStageTask()` then re-runs only dark charge, capacity, noise and ADC after edits that come after the optics. Optical changes are refused.
- **Opt-in parallel native environment RAW (#275).** `calculateNativeRawRowBands()` splits a capture into row bands, `createNativeEnvironmentRawPartitionTask()` runs one band (for example in a Web Worker or Node worker thread, with the caller's own provider), and `composeNativeEnvironmentRawPartitions()` joins the posted partitions. The merged output is byte-identical to `createNativeEnvironmentRawTask()` for the same input (`test/native-environment-partitions.test.ts`). No worker code is bundled. Measured with `scripts/benchmark-native-environment-workers.mjs` on a shared 4-vCPU host, 48×48 sampled PSF: 1.53 s on one thread, 0.66 s with 4 workers (2.3×); cheap default-optics sites gain much less.
- **Batched light sampling (#275).** Optional `NativeEnvironmentRawProvider.evaluateRadianceBatch(queries, signal)` receives every radiance query of a tile (`NativeEnvironmentRadianceQuery`, in per-query callback order) and returns the results in order, synchronously or as a promise. Results are validated like per-query results, so the output is identical for the same results (`test/native-environment-batch.test.ts`). It is meant for GPU, WebAssembly or cross-thread providers; with a JavaScript provider on the CPU it is about as fast as per-query callbacks (48×48: default 0.29 → 0.27 s, 4 pupil rays 2.11 → 2.43 s).
- **Smaller additions.**
  - `PrintJpegInput.pixelsPerInch` (1–65535; #278).
  - The `LensComplexPupilPsf.sampling` field (#284).
  - `SENSOR_SPECTRAL_RESPONSE_CHANNEL_BINDING_FORMAT` (#293).
  - A `"default"` export condition so Node ≥ 22.12 can `require()` the package; the `./package.json` export; JS source maps with inline sources; and declarations that type-check with `lib: ["es2022"]` alone (#293).

### Free-source citations (owner decisions)

The engine now relies on free-to-read sources wherever one was found. See the citation audit in the 2.0.0 release record.

- **Numeric change: `simulateCapture()` exposure anchor.**
  - *What changed:* the anchor no longer uses the reflected-light meter constant K = 12.5 cd·s/m² of a paid standard. It uses CIPA DC-004-2020 (free): standard output sensitivity S = 10/H and the camera equation H = 0.65·L·t/N², with an 18 % grey as the reference. This is equivalent to K = 10/0.65 ≈ 15.38 cd·s/m².
  - *Effect:* `SIMULATE_CAPTURE_DEFAULT_ILLUMINANCE_LUX` changes from π·12.5·64·125/18 ≈ 17 453.29 lux to π·10·64·125/(0.65·100·0.18) = π·80 000/11.7 ≈ 21 480.98 lux, a factor of 10/(0.65·12.5) ≈ 1.231 (about 0.30 EV). The metered reference luminance for f/8, 1/125 s, ISO 100 changes from 1000 cd/m² to 80 000/65 ≈ 1230.77 cd/m², so `exposure.meteredSceneLuminanceCdPerSquareMeter` of the default grey card changes by the same factor. Default captures are brighter: the green RAW level of the 18 % grey card goes from about 10.6 % to about 13.1 % of RAW white. Auto-exposure modes resolve N²/t = 0.65·L·S/10 instead of L·S/12.5. The `illuminanceLux` and `exposure.referenceExposure` assumption texts change.
  - *Unchanged:* with `illuminanceLux` set to the old default, every 1.0 facade output (samples, RAW codes, JPEG, request, scene digest) is byte-identical; a test checks that, and pins the new default digests.
  - *Migration:* pass `illuminanceLux: Math.PI * 12.5 * 64 * 125 / 18` to reproduce earlier captures.
- **Text-only output change: runtime strings.** No number changes.
  - Provenance and assumption strings that named paid standards now name free sources: RGB colour-space `sources` (`srgb`: "W3C CSS Color Module Level 4 srgb"; `display-p3`: "W3C CSS Color Module Level 4 display-p3 (…)", "ITU-T H.273 ColourPrimaries 12"), the matrix-derivation assumption of `resolveRgbColorSpace`, the CIELAB assumptions, the daylight-locus assumption, the CCT Duv-sign assumption (now the engine's own convention), the HDR encoding assumptions (ITU-R BT.2100 PQ; BT.2020 matrices), the facade's PNG colour-encoding texts, and the illuminant A scene description.
  - The `calculateCorrelatedColorTemperature` error for |Duv| > 0.05 is reworded.
  - Limitation and error strings that used internal ticket numbers as model names (#12, #14, #85, #110) now name the model: exposure-window model, sensor pipeline, scene-radiance provider, and the scene-radiance-to-sensor-irradiance optical bridge (stabilization, extended-object projection, flash, temporal metering, RAW frame and production image-formation plan).
  - *Migration:* code that matches these strings exactly must update them. Result model ids are unchanged.
- **Documentation and tests.** The flash guide-number relations are derived in full from the inverse-square law and the camera equation (the guide-number measurement standard is no longer cited). Tristimulus integration cites Wyman, Sloan & Shirley (2013), Eq. 1; Planck's law cites the BIPM kelvin *mise en pratique*. CIE94 cites a free secondary source and is checked by closed-form cases computed in the test. The RGB↔XYZ derivation is written out in `docs/COLORIMETRY.md`, and a new test shows the engine's matrices equal the W3C CSS Color 4 matrices within 1e-12. The Duv sign (positive above the Planckian locus) cites Ohno's free CORM 2011 slides (slide 5); the engine documents it, and a new test checks that a greenish light has a positive Duv. The ISO-brightness test uses the DC-004 mid-grey reference (0.18 of white) instead of a paid saturation-speed ratio.
- **Documentation: CAT16 matrix source (owner decision, 2026-10-17).** The CAT16 cone matrix now cites the free IS&T paper of Li et al. (2016), "A Revision of CIECAM02 and its CAT and UCS", CIC24, Eq. (15), doi:10.2352/ISSN.2169-2629.2017.32.208; its nine coefficients were checked against the engine. That paper does not print the CAT02 matrix, so CAT02 keeps its earlier sources. The patent review in `THIRD_PARTY.md` records that no patent was found claiming either matrix. Comments and docs only.

### Fixed

- Captures, packed RAW and export hashes (`simulationHash`, DNG/JPEG SHA-256) are now identical across the V8 and JavaScriptCore JavaScript engines. The POC hash corpus passes on every engine without overrides (#293).
- ISO now changes RAW and developed brightness. Base-ISO white sits at ADC full scale, instead of code 20512 of 65535 (#290).
- ADC round-half-up is exact (0.49999999999999994 rounds to 0). Poisson draws for means ≥ 1e9 have the correct variance (#290).
- RAW development (#295) fixes:
  - double white balance;
  - AsShotNeutral written as the camera white squared;
  - coloured clipped highlights;
  - ignored saturation flags;
  - WhiteLevel written as the ADC maximum;
  - BlackLevel and CFA phase taken from the absolute origin instead of the ActiveArea;
  - an unclear error when Web Crypto is missing.
- Print and paired-export JPEG Exif carry every tag that Exif 2.32 makes mandatory for compressed images (#278, #298).
- `Math.floor(x + 0.5)` rounding is replaced by exact rounding in SDR rendering, linear encoding and Print JPEG sRGB codes (#295, #298).
- Auto ISO with Shutter or Aperture Priority picks a grid value equal to the ideal within `settingEquals` tolerance. Grid end points within tolerance are no longer reported as clamped (#272, #281).
- Valid exit-pupil declarations are no longer rejected, and packaged docs no longer link to unshipped files (#293).
- The illumination-vignetting solver for interior extremes uses a stable scaled quadratic (#296).
- `resolveLensSampledPsf` no longer rejects an interpolated pupil throughput that floating-point weights lift a few ulps above 1 (#307).
- `simulateCapture()` validates pupil sampling (4–64 angular samples, at most 256 rays) before doing any work (#306).
- Colour, haze, projection and PNG inputs reject unknown fields in nested records too, as the 2.0.0 strict-records rule requires: XYZ and white points (`x`, `y`, `z` only), xy chromaticities (`x`, `y` only), CIELAB/LCh colours, CIEDE2000 `parametricFactors` (now as strict as `cie94Factors`), each Planckian `locus` kind, `wavelengthRangeNanometers`, the `createCieDaylightSpectrum` basis, RGB `primaries`, the haze `extinction` model, lens-projection `direction` and `imagePointMm`, and the PNG `colourEncoding`, `masteringDisplay` and `contentLightLevel`. Before, a typo such as `extinction.rayleighExponet` silently fell back to the default Rayleigh exponent 4. *Migration:* remove extra fields; a luminance `Y` beside an xy chromaticity is no longer accepted.
- `calculateChromaticityFromCorrelatedColorTemperature` (and so `resolveColorTemperatureWhiteBalance`) throws `InvalidScientificInputError` when CCT + Duv lands outside x ≥ 0, y > 0, x + y ≤ 1. 2000 K with Duv +0.02 used to return x + y = 1.0595, a chromaticity the engine itself rejects as input, and a Kelvin white-balance state built on it.
- `serializePngImage` no longer accepts `Object.prototype` names as code points: `primaries: "constructor"`, `transfer: "toString"` or `renderingIntent: "toString"` wrote reserved cICP or sRGB bytes. The lookups are now maps, and unknown `colourEncoding` fields are rejected.
- `createHdrBracketMergeTask` never returns NaN or Infinity. Exposure times below 1 ns are rejected (at 10⁻¹⁷⁰ s, t² underflowed and the weights became 0/0; see `docs/PROCESSING.md` for why 1 ns keeps every quantity finite in float32), and a merge that still gives a non-finite or out-of-float32 value fails with `InvalidScientificInputError`.
- `mapEnvironmentDirectionsToChartPoints` rejects directions that map to a non-finite chart point, such as the grazing (1, 0, −1e-320), which gave −Infinity and NaN, or a non-finite component.
- `highlight-weighted` metering is now documented as a highlight-emphasis mean: about 0.5–0.8 EV darker than uniform metering in scenes with bright accents. Its behaviour is unchanged. The new `highlight-priority` policy is the one that places highlights (#297).
- **A missing, null or non-object sub-object no longer escapes as a raw `TypeError` (pre-release review).** As "Stricter input validation" promises, these root functions now throw `InvalidConfigurationError` naming the part: `estimateCameraShakeBlur`, `calculateProjectedMotionBlur`, both camera-rotation mappings, every `src/output/capture-geometry.ts` transform and field-of-view function, `resolveVideoFrameSequence` (`rollingShutter: null`), `resolveTtlFlashExposure` (`guideNumber: null`, malformed zones), `simulateCapture` (`camera: { body: 1, lens: 1 }`, `output.whiteBalance.channelGains: null`), and, from a sweep of the motion, stabilization and exposure modules, the exposure-mode resolvers, ordinary and high-speed flash sync and overlays, `parseManualFlashProfile`, `meterRelativeExposure`, scene-radiance and temporal metering, `setExposureCompensationOnMeterTarget`, `calculateSensorGeometryMetrics` (`nativeRaster: null`), the capture-rotation trajectory, inverse-mapping and quadrature functions, `calculateStabilizedCaptureTemporalSamples`, extended-object projection and translation parallax. Valid input gives the same result. `test/helpers/sub-object-probe.ts` removes, nulls or replaces each nested object of a valid input in turn and requires a domain error.
- **Nested objects reject unknown fields (pre-release review).** Before, an extra field was dropped silently, for example `angularVelocityRadPerSec: { yaw, pitch, roll: 5 }` in `estimateCameraShakeBlur`, which has no roll term. Now these throw `InvalidConfigurationError` naming the field: `estimateCameraShakeBlur` `angularVelocityRadPerSec`; `calculateProjectedMotionBlur` `positionM` and `velocityMps`; the camera-rotation mappings' `imagePointMm`, `angularVelocityRadPerSec` and `samplingPitchMicrometers`; `resolveVideoFrameSequence` `automation` and `rollingShutter`; the TTL `guideNumber`; `simulateCapture` `output.whiteBalance.channelGains`.
  - A `simulateCapture` camera given as a preset object must have exactly the `GenericEquipmentTierPreset` shape: unknown fields at the top level, in `body`, in `lens` and in `lens.matchedReference` are rejected, and each body and lens profile is re-checked by its own strict parser. A copy of a catalog preset still gives the same capture as its tier id.
  - `output.jpegQuantizationStep` is rejected unless `output.format` is `"jpeg"` (`format: "png", jpegQuantizationStep: 9999` used to succeed silently).
  - *Migration:* remove the extra field; the error names it.
- **`simulateCapture` scene digest covers caller spectra (pre-release review).** `scene.sourceSha256` (also the RAW source and spectral data-artifact checksum) ignored caller spectra, so a 3000 K and a 9000 K `spectrum` illuminant gave the same digest. The hashed scene description now includes each caller spectrum: tabulated data exactly as its (wavelength, value) pairs, a function spectrum sampled at 1 nm over 380–780 nm. This covers a `spectrum` illuminant, a `daylight` illuminant (its computed spectrum and the basis `datasetId`) and chart reflectance spectra (`uniform`, `patches`). Captures without caller spectra keep their digests (the pinned digests in `test/simulate-capture-integration.test.ts` are unchanged); captures with caller spectra get new digests. The images are unchanged.
- **`simulateCapture` JPEG progress completes (pre-release review).** The `jpeg` stage counted 8 × 8 blocks, but the encoder reads 256 × 32 source tiles, so its last event stopped short (2 of 64 at 64 × 64). The total and the encoder's `maximumProviderReads` budget are now ⌈height/32⌉ × ⌈width/256⌉, and the last event has `completedTileCount === totalTileCount`. The image data is unchanged (identical from the quantization tables on); the JPEG file bytes change only because the embedded XMP `PrintExportPlan` records the corrected read budget, for images larger than 32 rows or 256 columns. The pinned 8 × 8 `jpegAuto` digest is unchanged.
- Durand–Dorsey tone mapping (`createDurandDorseyToneMappingTask`) no longer lets one black pixel flatten the image. Pixels with luminance ≤ 0 were floored to log₁₀ = −30, which set the base range: one such pixel in a 4-decade ramp moved the compression factor from 0.180 to 0.022 and roughly quadrupled the run time. They are now left out of the bilateral filter and of the base range, stay 0 in the output, and report `baseLog10 = −Infinity`. An all-zero image returns zeros with compression factor 1. Output changes only for images that contain zero-luminance pixels; images without them are byte-identical (`test/processing-tone-mapping.test.ts`).
- WebGPU accelerator (#277) fixes. GPU output values are unchanged:
  - The `webgpu-f32` error bounds of the convolution and the temporal sum now cover weights below 2^-126. The host can round such a weight to zero and a GPU can flush it, so with samples up to 2^100 the reported bound could be exceeded (for example by 2^-60 against a bound near 2^-125). The bound gains a term 2·S_max × (the at-risk weights), which is 0 when no weight is that small (docs/WEBGPU.md).
  - Convolution readback buffers are released after each band. Before, every band's readback stayed alive until the end, so GPU memory grew with the image instead of the band.
  - A WebGPU device that arrives after acquisition was aborted is now destroyed instead of leaking.

### Performance

Unless marked otherwise, output is bit-identical to the code before the change, checked by committed hash and frozen-oracle tests. Timings come from the source PRs, on small fixtures, on a shared 4-vCPU Linux host under Node 24. They are indicative only.

- **Native environment RAW (#285, #292, #294).**
  - Changes: one finite-number pre-walk; a cached parse of engine-owned PSF profiles; one PSF parse per event instead of per site; no per-site serialization of shared state; site plans that keep only the frozen request and image-plane point.
  - Native acquisition is 2.2–3.0× faster on the 2×2 workloads.
  - With a large sampled PSF, CPU per site falls by about 30 %, and a site plan shrinks from about 25 to 8 MB.
  - The native RAW identity walk is about 3× faster (73 → 46 µs per site).
- **Native SDR** uses a typed-array kernel (about 10–13× faster; 24 MP 8-bit 33.9 → 3.3 s) and an exact LUT-based 8-bit sRGB quantization (#286, #295).
- **RAW development** uses a typed kernel (#295):
  - 10–15× faster at 1 MP; 24 MP in 3.8–4.6 s instead of 33–42 s;
  - creation is O(metadata) (220 → 4 ms at 24 MP);
  - 24 MP peak array memory falls from 389 to 229 MiB.

  The output changes listed under Breaking changes are intentional and separate from this speed-up.
- **JPEG (#286, #298):**
  - an exact-order faster DCT and entropy coder (about 1.6–2.2×; #286);
  - a growing output buffer instead of a zero-filled full budget (a 384-byte JPEG at a 256 MB budget: 256 MB / ~130 ms → 64 KiB / 0.02 ms);
  - Print JPEG strip reads with an sRGB LUT (24 MP 1:1: 375,000 → 3,000 provider reads; 4 MP → 0.25 MP: 1,245 → 339 ms) (#298).
- **Stabilization evaluation** is linear-time (16,000 samples: 3,100 → 222 ms). Native acquisition and development yield to the host about every 8 ms, now also between sites inside a tile, so `cancel()` takes effect after about one site (#287, #292).
- **Optional optical-stage reuse** re-runs the sensor stage 5.0–11.4× faster than a full recompute (#288).
- **Lean per-site executor (#305).** Native environment RAW (and so `simulateCapture()`) runs sites that match a self-verified template through a lean per-site executor.
  - Same maths, same floating-point order, but without redundant per-site re-validation and result envelopes.
  - Every data-dependent check remains, and falls back to the full engine functions. RAW, callbacks and errors are byte-identical.
  - `simulateCapture()` 64×64: 6.0 → 0.87 s CPU; 128×128: 20.6 → 2.2 s. RAW stage 0.95 → 0.12 ms per site.
  - Sampled-PSF and lens-mapped sites are lean-eligible too (#275 follow-up). Their kernels, tap points and mapped queries come from the full chain's own functions; the PSF quadrature's checks still run after each instant's callbacks, and the full quadrature decides when one fails. Output is byte-identical (`test/native-environment-lean.test.ts`). `simulateCapture()` 48×48 (`scripts/benchmark-native-environment.mjs`): 3×3 sampled PSF 11.9 → 1.96 s (6.1×); radial distortion 2.63 → 0.59 s (4.4×).
  - Pupil-ray sites compute their rays with `calculateSensorApertureRays`' own core after one validation per template, and copy each ray for the provider key by key instead of with `structuredClone` (#275). Byte-identical (`test/aperture-ray-fast-path.test.ts`, lean tests). `simulateCapture()` 48×48 with 1×4 pupil rays: 2.19 → 1.26 s (1.7×).
  - All #275 follow-ups together, same benchmark and host, main before vs after: sampled PSF 11.2 → 1.60 s (7.0×), radial distortion 2.66 → 0.46 s (5.7×), 1×4 pupil rays 2.32 → 1.15 s (2.0×), default optics unchanged within noise (0.33 vs 0.34 s); RAW and image SHA-256 identical in every case.
- **CCT/Duv search by Newton root-find (owner approval 2026-10-17).** *Not bit-identical.*
  - Changes: `calculateCorrelatedColorTemperature` solves d(uv distance²)/dT = 0 with the analytic temperature derivative of Planck's law (safeguarded Newton with bisection, bracketed by the cached coarse scan, converged to 1e-10 of T), instead of a golden-section search. Duv and the inverse use the analytic locus normal instead of finite differences.
  - Speed (`scripts/benchmark-planckian-locus.mjs`, medians, same 4-vCPU host): CCT/Duv 366 → 31.3 µs (11.7×); chromaticity from CCT + Duv 22.5 → 16.5 µs; Kelvin white balance 21.3 → 18.6 µs.
  - Results: CCT now agrees with a 50-digit reference root to 3.3e-12 relative. The old search was off by up to 6.0e-3 K below 25000 K and 0.089 K (1.2e-6 relative) above, so CCT changes by those amounts. Duv changes by at most 8.3e-16. The inverse moves xy by at most 9.3e-10 (1.4e-7 at exactly 1000 or 100000 K); at Duv = 0 it is unchanged. No pinned digest changed. Points whose nearest locus point lies just inside a range limit now resolve instead of failing.
- **`simulateCapture` auto white balance (pre-release review).** `whiteBalance: "auto"` retained the optical stage, which took the first RAW pass off the lean per-site executor, and then re-ran the sensor stage. It now runs the lean RAW task twice: once to measure grey-world AWB, once with the measured intent. Image, RAW, JPEG, PNG, DNG, request and diagnostics are byte-identical to before on seven cases (chart, illuminant, tier, PNG/P3, DNG, rolling-shutter motion, pupil rays, mirror border) and the pinned `jpegAuto` digest. Only the `output.whiteBalance.auto` assumption text and the provenance contract list change: they now say the radiance queries are repeated (`diagnostics.providerEvaluationCount` still counts one pass). 96 × 96 Siemens star, same 4-vCPU host, Node 24.21, medians of 5: auto 12.9 → 3.86 s (3.4×); scene-illuminant 2.20 s before and 2.10 s after (unchanged within noise), so auto now takes about 1.8× a scene-illuminant capture instead of 5.9×.
- **`simulateCapture` host yields (pre-release review).** The facade yielded with `setTimeout(…, 0)` about every 8 ms. Browsers clamp nested zero-delay timers to at least 4 ms (WHATWG HTML timer nesting rule), so a capture could sit idle for a large share of its run. It now yields with `scheduler.yield()` where available, else a `MessageChannel` message, else `setImmediate`, else `setTimeout` (`src/facade/host-yield.ts`; no import, browser-surface gate unchanged). Output is unchanged (digests identical). A 128 × 128 capture yields about 250 times. Node 24.21 (MessageChannel path, same 4-vCPU host, origin/main vs this change, two alternating rounds, medians of 5 each): sRGB 2.92/2.89 → 2.36/2.59 s, JPEG 2.72/2.80 → 2.62/2.79 s, PNG/P3 2.76/2.87 → 2.57/2.56 s. Node's timer floor is 1 ms, so the expected saving in Node is about 0.25 s per capture; the spread between rounds is of the same size, so treat the Node gain as small and noisy. The larger browser saving is expected from the 4 ms clamp but was not measured here.
- **PNG encoder.** Bit-reversed fixed-Huffman codes, length and distance codes precomputed once (instead of reversing every symbol bit by bit), a preallocated output buffer, a rolling LZ77 hash, a one-byte check at the current best length before comparing a chain candidate, and one specialised loop per PNG filter (the adaptive heuristic sums costs with a lookup table instead of writing five candidate rows through a closure). Output bytes are unchanged: a SHA-256 over 789 cases (60 images, 8- and 16-bit, every filter and both compression modes, 30 raw zlib streams, 1200×900 images and an iCCP profile) matched before and after, and `test/png-encoder.test.ts` now pins a digest. 4000×3000 RGB, medians of 5 runs, before and after run back to back on the same shared 4-vCPU host, Node 24: 16-bit noise, default settings, 9.8 → 6.1 s; 8-bit gradient 3.3 → 1.0 s; 16-bit noise without filtering 6.8 → 4.3 s; 16-bit noise, stored 4.4 → 2.0 s. On noise the remaining time is mostly the LZ77 match search, which byte identity keeps as it is.
- **PSF convolution kernels (`resolveLensPsfConvolutionKernels`).** Each patch now accumulates straight into one scratch map sized for the largest allowed radius and keeps a copy cropped to its own reach, instead of holding every tap of every patch and wavelength as a heap object until the end. Every cell receives its weights in the same order as before, so the kernels are bit-identical (21 profile cases and all 15 kernel calls in the existing tests, before/after SHA-256; `test/lens-psf-kernels.test.ts` checks a direct per-tap sum bit for bit). Measured with medians of 3 runs, Node 24, on a shared 4-vCPU host, with a 41×41-tap synthetic Gaussian profile. 384 patches × 8 wavelengths: 5.8 s and 2.06 GB peak RSS → 1.3 s and 111 MB. 1504 patches × 16 wavelengths (2 MB of output): out of memory at a 4 GB heap → 8.0 s and 113 MB.
- **Sampled-PSF corner lookup.** `resolveLensSampledPsf` finds its interpolation corners by integer grid position instead of building partial coordinate objects and joined-string keys. It selects the same nodes, with the same weights, in the same order. `simulateCapture()` 64×64 with a 3×3×3-node sampled PSF: 6.46 → 4.88 s (medians of 5, interleaved, same host). Corner lookup falls from 1.46 s to 0.10 s of CPU profile. Image, RAW and request digests are identical, and so are 920 random `resolveLensSampledPsf` queries over a 7-axis profile.
- **WebGPU:** no GPU speed-up is claimed for the WebGPU backend. On the software adapter it was slower than the CPU (#304).

### Tests and tooling

- Coverage rose from 92.4 % to 94.4 % of lines and from 88.7 % to 91.0 % of branches. `npm run coverage` scales timeouts under V8 coverage (#299).
- New independent checks (#299): spot values beside the bit-identity hash locks, an independent camera-equation RAW oracle, a non-linear temporal-quadrature convergence test, and table-driven rejection tests for public parsers.
- An informational, non-blocking macOS CI job runs the hash-lock tests (#299). `npm run test:webgpu` runs conformance on a real GPU (#304). It now also covers the sensor stage, the temporal sum, luminance tone curves, chart radiance and the per-fixture rollout (89 tests in three files) and passes on SwiftShader (#277). `npm run test:webgpu:hardware` and `npm run bench:webgpu:hardware` run them on a hardware adapter on Linux, macOS or Windows and refuse a software adapter; they have not been run on hardware.
- Benchmark scripts that import `dist/` fail when the build is missing or stale (#292).
- `NUMERICAL_CORRECTNESS.md` documents the cross-engine determinism policy and the test hash locks; `API_STYLE.md` documents naming conventions (#293, #299).
- Plain-language rewrite of the source comments and docs: shorter sentences, jargon defined at first use, internal ticket chatter removed. Comments and prose only; the comment-stripped build is identical (#309–#312).
- For AI agents: `llms.txt` and `docs/AGENT_GUIDE.md` ship in the package, and the API reference opens with a task-to-function index that its generator checks against the root exports (#313).
- No CIE table values in tests (owner decision, 2026-10-17). The CMF, illuminant A, daylight and locus tests now check internal consistency, normalization, round trips and values computed from Planck's law and the daylight formula. The CIEDE2000 tests replace the Sharma et al. (2005) published pairs, whose data file carries no licence, with closed-form special cases computed from the formula. `scripts/fit-cie-1931-cmf.mjs` reproduces the CMF fit (it downloads the CIE table at fit time only), and `scripts/benchmark-planckian-locus.mjs` times the locus functions.
- No unclear-licence test inputs (owner rule, 2026-10-17): the MurmurHash3 vectors copied from a Stack Overflow answer are replaced by the test's own reimplementation of SMHasher's verification procedure (SMHasher is MIT-licensed; no code copied; the expected value 0xB0F57EE3 is a published fact); the Bradford test follows ICC.1:2010 Annex E with computed D65/D50 whites instead of a secondary website's matrix; the CIE94 worked values from the colour-science documentation are replaced by closed-form cases; the longitudinal-chromatic-aberration test uses a synthetic glass (n_d = 1.5, V_d = 60) instead of catalogue values.
- `docs/licenses/adobe-dng-patent-license-record.txt` records where the Adobe DNG patent licence was read (URL, date, page SHA-256), its exact required notice and a summary. It is not a copy of the licence: Adobe's Terms of Use do not clearly allow copying its website text.
- Every test and helper file in `test/` now starts with `// SPDX-License-Identifier: Apache-2.0` (117 files that lacked it; all are the project's own work).
- New CI job `licence scan`: ScanCode Toolkit 32.5.0 (hash-pinned in `.github/scancode-requirements.txt`) scans the repository, and `scripts/check-scancode-policy.mjs` fails on a non-Apache-2.0 licence finding or a foreign copyright holder unless the file and finding are on its reviewed allowlist. See `docs/DEVELOPERS.md`. The pull-request template now asks for the source, licence and patent check of new algorithms, constant sets, datasets and file formats.
- `AGENTS.md` is reset to a short standard file with three rules: evidence-based changes, free-to-use sources only, and owner approval for anything that goes to production (#308, #313).

## 1.5.0 — published October 7, 2026

See [the 1.5.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_1_5_0.md) for the candidate review.

- Add optional `NativeRawInput.tileWidth` (1–256 native sites) so bounded native RAW acquisition can use smaller execution chunks while preserving the existing 256-site default, physical sampling, absolute CFA coordinates, deterministic noise seeds, shutter timing, output payload and existing whole-event/resource caps.
- Preserve the exact acquisition tile width through same-RAW validation and development. Reject invalid widths, inconsistent tile counts and stale plans instead of silently rebuilding a default-width plan.
- Keep the separable ideal-emission experiment repository-only under `src/api/`; it is not part of the npm/root API and establishes no production Focus, source-separability, full-native or device-readiness claim. Dense-pupil qualification remains tracked separately in #224.
- Include the test-only Node 24 timeout stabilization from #229; it changes no engine behavior or scientific assertions.
- Include #232's repository-only independent photon/electron qualification tests and complete 2×2 resource pilots. These establish bounded checkpoint evidence, not full-native Focus, depth/refinement or device qualification; no experimental root export or resource-limit change.

## 1.4.0 — published October 4, 2026

See [the 1.4.0 release record](https://github.com/Photivra/engine/blob/main/docs/RELEASE_1_4_0.md) for the candidate review.

- Add standalone evidence-bound ideal circular pupil rays and optional origin-aware bounded photo/RAW evaluation. Reuse shared focus and camera rotation, average normalized pupil irradiances before the existing sensor pipeline, and retain exact-once working-f-number throughput. Reject simultaneous sampled PSF, missing callbacks, invalid geometry and excessive budgets before provider work. Production depth/visibility composition remains unsupported. See `docs/SENSOR_APERTURE_RAYS.md`.

- Add separate metadata-only packed native RAW, physical source-to-RAW and same-RAW reconstruction/SDR tasks with explicit 24 MP admission, bounded tiles, absolute CFA/seed identities, cancellation and single-transfer ownership. Preserve the reference RAW caps and scalar mathematics.
- Add bounded post-SDR Print crop/area downsampling and original baseline JPEG encoding with an original sRGB ICC profile. Explicit source hashes remain caller declarations; platform save/share, printer appearance and physical device acceptance are separate.
- Record complete one-megapixel constructed RAW → SDR → downsampled JPEG execution and independently decoded JPEG/ICC/area-filter controls. See [native RAW and Print contracts](https://github.com/Photivra/engine/blob/main/docs/NATIVE_RAW_AND_PRINT.md).

## 1.3.0 — published October 4, 2026

- Add evidence-bound radial illumination throughput to bounded environment photo/RAW execution, validating every inverse PSF tap before provider callbacks and applying attenuation once in physical sensor coordinates. Production composition requires explicit vignetting fidelity. Preserve unity arithmetic, resource limits and unverified transport flags.

## 1.2.0 — published October 3, 2026

- Add metadata-only external RGB tile execution with explicit 24 MP/resource limits, whole-capture identity, unchanged reference arithmetic, cancellation/disposal and single-transfer output ownership. See `docs/NATIVE_CAPTURE_SDR.md`; review/version/publication and native-producer/device qualification remain separate.
- Add bounded paired linear processing differences and repeat-capture temporal statistics, plus a restricted MIT-licensed castleCSF static neutral Gabor contrast reference. Independently test arithmetic and owned public PSF, photocharge, JPEG, depth/defocus and motion paths. Full #196 source/backend/perception/product acceptance remains blocked; see `docs/PRINT_195_196_REVIEW.md`.
- Add explicit complex-pupil propagation distance and result binding (model 1.1.0), preserving omitted-input nominal focal-plane kernel values. Finite-focus callers can pass the shared resolved image distance without implying qualified exit-pupil geometry.
- Audit #195 planning acceptance across print/viewing scales, retained crops, invalid-input recovery and exact integer alternatives.

## 1.1.0 — published October 3, 2026 (historical preparation notes)

- Add a bounded regional coherent-sinusoid diagnostic and explicit stage/region/source identity. Independently validate Fourier modulation and angular projection using owned analytic references; preserve acquisition, system MTF, noise/artifact/perception qualification as unassessed. Full #196 acceptance remains blocked. See `docs/PRINT_DETAIL_ASSESSMENT.md` and `docs/PRINT_DETAIL_VALIDATION.md`.

- Add native-only Print planning and conditional size queries. Independent viewing distance and explicit pixel/stroke/line-pair conventions derive density; advanced manual PPI creates a distinct plan. Preserve confirmed native crop/orientation and exact-ratio integer output, reconcile declared lab constraints, and return no recommendation for upscale or conflicts. Captured detail and delivery remain unassessed. See `docs/PRINT_PLANNING.md`.
- Align package/root creator identity at 1.1.0 for this additive release. Existing APIs, archived records, fixtures and all independent schema/POC/production-plan versions remain unchanged. See `docs/RELEASE_1_1_0.md`.

## 1.0.1 — published October 2, 2026

- Expand Node support to maintained 22/24 LTS plus 26 Current, with patched-major CI and the existing 22.13 minimum job, reviewed lifecycle windows and updated tooling guidance. Keep Node 24 build/typings baseline.
- Align the npm package and `ENGINE_API_VERSION` at 1.0.1 and enforce equality in source metadata, generated references and isolated packed consumers. Schema/model/POC/plan versions and scientific calculations are unchanged. New capture/plan creator identities and hashes can differ; archived records and acceptance artifacts retain their original versions. See `docs/RELEASE_1_0_1.md`.

## 1.0.0 — published October 2, 2026

- Prepare the stable public distribution after all 32 V1 feature/science items and defect #178 are reviewed and merged. Package/lock/citation become 1.0.0; root contract 0.116.0 and every independent model/schema/POC/plan identity remain unchanged. No scientific arithmetic, seed, fixture hash, exported signature or accepted execution envelope changes.
- Reconcile human/agent/source guidance, actual bounded production integration and closed tier/performance/export/conformance acceptance. Add developer capability navigation, exact root-export reference, packed executable examples, strict documentation/consumer checks and exact owner tag/publish procedure.
- Preserve synthetic/calibration/visibility/PSF/resolution limits and the recorded external-editor/hash/build limitations. Review compatibility/migration and owner handoff in `docs/RELEASE_1_0.md`; this entry does not certify npm publication.
- The preparation evidence is in [the final 1.0.0 preparation audit](https://github.com/Photivra/engine/blob/main/docs/RELEASE_AUDIT.md).

## Historical development — engine API 0.116.0

The following entries record introduction-time work and version identities. Older pending/draft/issue-count statements are historical checkpoints; the 1.0 release contract and current domain guides own present status.

- Complete the proposed final #131 scientific conformance disposition: shared-reference relative metering and exposure control through independently predicted photon/dark counts, committed production RAW/processing and paired output; controlled light/compensation/time/orientation/render variants, exact replay and fail-closed bindings. Reuse merged tier/performance evidence with explicit synthetic limits; no runtime/API/asset/dependency change. See `docs/SCIENTIFIC_CONFORMANCE.md`.

- Complete the proposed final #43/#45 performance disposition on stabilized V1 main with paired whole-consumer equivalence/timing, preparation/memory profiles and dense executed environment-to-RAW evidence. Retain merged private reuse; no further public abstraction or runtime/API change. See `docs/V1_PERFORMANCE_DISPOSITION.md`.

- Complete the proposed #119 generic tier acceptance layer with reproducible versioned physical/correction-cost/corrected reports, finite multidimensional pupil/texture envelopes, same-capture edge/noise comparisons and independently predicted signed stabilization/ordinary flash checks. Reuse existing body and production/output acceptance; no calibration claims, runtime/asset/version changes or new dependency. See `docs/TIER_ACCEPTANCE.md`.

- Complete the proposed #116 generic preset acceptance disposition: all nine exact body/lens pairings through bounded authoritative environment capture, ISO/readout, exact RAW processing and paired output; independent phase-sum checks and controlled sampled scenes for all 27 finite pupil slices. Preserve synthetic limits, separate #119 validation ownership and unchanged 1.0.0 assets/runtime/version contracts. See `docs/TIER_PRESET_ACCEPTANCE.md`.

- Add the bounded executed environment-to-RAW handoff to the authoritative production graph. Plan 0.7.0 validates committed event, scene/provider/optics, geometry, shutter, rotation, renderer and seed bindings before source callbacks, fingerprints execution data/results, and supplies the exact realized RAW to optional shared processing. Consumer manifest 0.2.0 carries the same immutable execution/output results. Existing attached-RAW and physical-sample paths retain explicit unsupported boundaries. Share existing output-envelope validation without changing supported limits, scientific models, seed schedules or package/POC versions. See `docs/PRODUCTION_ENVIRONMENT_CAPTURE.md`.

## Engine API 0.115.0

- Prepare producer-derived #16 interoperability acceptance: committed all-orientation/manual-WB DNG/JPEG pairs, reproducible repository-only generator, independent TIFF/JPEG/two-XML/LibRaw verification and explicit native-site/unsupported-size evidence. Preserve historical fixtures and shared existing algorithms. Adobe/editor/browser evidence and owner review/DCO remain required; no issue closure, new runtime dependency or API/version change. See `docs/EXPORT_ACCEPTANCE.md`.

- Complete the bounded #112 SDR post-capture handoff: expose shared `calculateProcessedSensorRaw()`/parser for RAW preview and paired JPEG, retain explicit color/WB/rendering/correction states and capture diagnostics, support 8/16-bit preview while JPEG remains 8-bit. Production plan 0.6.0 accepts committed output-state/RAW policy, executes four downstream stages and fingerprints their immutable result/evidence. Upstream missing-stage blockers remain; no physical-provider, high-resolution or external-editor acceptance is inferred. See `docs/PROCESSED_OUTPUT.md`. Merged in #200 after owner review/DCO; V1 tracker stands at 26/32.

## Engine API 0.114.0

- Add `calculateEnvironmentSensorPhotoSignal()` and `simulateEnvironmentSensorRawFrame()`: generate and execute bounded environment queries at each actual local shutter midpoint, wavelength and optional complete PSF support tap, then reuse optics, instantaneous EQE, temporal photo/dark, completeness, capacity, seeded noise and ADC. Bind full native frame geometry, optics, scene identity and event exactly. Frozen provider requests, owned parsed results and aggregate evaluation limits fail closed. Resulting RAW feeds existing paired DNG/JPEG export. Invocation is established without claiming physical provider transport/visibility, calibrated accuracy, full-resolution support or production-plan activation. See `docs/ENVIRONMENT_RAW_CAPTURE.md`. Partial #16/#178 integration; V1 remains 25/32.

## Engine API 0.113.0

- Add `calculateSensorEnvironmentRadianceQuery()`: derive an environment request from native sensor optical support with explicit +Y-down/+Y-up conversion, focus-aware ideal projection, existing analytic inverse camera rotation and outgoing-toward-camera direction convention. Explicit opening-boundary clock mapping preserves time semantics. Ray projection is calculated; intersections, visibility, provider transport and production activation remain absent. See `docs/SENSOR_ENVIRONMENT_QUERY.md`. Partial #16/#178 integration.

## Engine API 0.112.0

- Add `calculateSensorPsfIrradianceQuadrature()`: resolve sampled lens PSFs at each pre-AA destination/wavelength and apply their normalized shape to explicitly supplied inverse kernel support. Convert native +Y-down support to image-plane +Y-up PSF axes; retain separate pupil throughput, wavelength-basis evidence, exact instantaneous times and local shift-invariance limitations. Complete support and bounded work fail closed. No full field-dependent forward transport, source projection/provider execution or production activation is inferred. See `docs/SENSOR_PSF_QUADRATURE.md`. Partial #16/#178 integration.

## Engine API 0.111.0

- Add `calculateSceneSensorEqeTemporalExposure()`: compose declared physical scene radiance through paraxial optics and instantaneous response validity/EQE at every local shutter midpoint. Sensor inputs own spatial/spectral plans; explicit package-plane and first-opening-boundary time semantics prevent plane/clock reinterpretation. Shared internal temporal identity/work preflight preserves existing sensor diagnostics and budgets. No provider/projection/PSF execution, convergence bound or production activation is inferred. See `docs/SCENE_SENSOR_TEMPORAL_EXPOSURE.md`. Partial #16/#178 resolution.

## Engine API 0.110.0

- Add a validated compact temporal EQE photo signal and connect it to exact-event dark/accumulated charge and native RAW. Preserve stationary arithmetic and narrow-call types; share compensated integration sums. Producer result schema 0.3.0 and temporal dark/charge model 1.1.0 distinguish the additive path without changing noise/readout identities. Global/rolling tests verify independent SI counts, deterministic codes and exact paired DNG/JPEG lineage. Source transport/PSF, convergence and production activation remain unverified; no umbrella closure. See `docs/TEMPORAL_PHOTO_RAW.md`. Partial #16/#178 resolution.

## Engine API 0.109.0

- Add `calculateSensorEqeTemporalExposure()`: independently validate response/range/EQE at each explicitly supplied local shutter midpoint and integrate physical rates with seconds-valued measures. Share the existing instantaneous path without changing stationary behavior; retain child evidence, deterministic canonical ordering and bounded Cartesian work. No stationarity, source transport, PSF, convergence or RAW activation is inferred. This new nonstationary result deliberately cannot enter the stationary charge/RAW contract. See `docs/SENSOR_EQE_TEMPORAL_EXPOSURE.md`. Partial #16/#178 resolution.

## Engine API 0.108.0

- Add `calculateSceneToSensorIrradianceQuadrature()`: bind wavelength-resolved scene-provider declarations to each exact spatial/wavelength/time node and evaluate the existing paraxial optical bridge at its pre-AA coordinate. Share Cartesian node validation with the existing irradiance reducer, preserving equations and prior diagnostics while rejecting sparse sample arrays explicitly. Pre-stack/package-incident output feeds matching effective EQE; source projection, provider execution, PSF and temporal integration remain unverified/unapplied, and production gates remain unchanged. See `docs/SCENE_SENSOR_QUADRATURE.md`. Partial #16/#178 resolution.

## Engine API 0.107.0

- Add `calculateSensorEqeLocalExposure`, composing existing spatial/spectral quadrature, explicitly supplied irradiance, response application/range checks, EQE rate, local shutter binding and stationary integration. Preserve child evidence and approximation boundaries; demonstrate the resulting photo expectation through RAW and paired files. Scene/optics origin remains declared, production stages remain gated, and time-varying irradiance is unsupported. See `docs/SENSOR_EQE_LOCAL_EXPOSURE.md`. Partial #16/#178 resolution.

## Engine API 0.106.0

- Map all 32 V1 features to primitives, implemented consumers, representative evidence and remaining ticket ownership. Document the missing typed scene/optics/sensor-response-to-exposure RAW handoff and correct adjacent production-boundary descriptions. Documentation only; no stage activation, runtime/version change, approved deferral or feature closure. Partial defect #178 resolution.

- Define the RAW reference compatibility envelope and share full-native producer/reconstruction limits while retaining the larger structural attachment budget. Export parsing rejects unsupported crop sampling, uncovered output/active reconstruction and non-Bayer topology before pixel execution. Supported execution, hashes, bytes and versions remain unchanged; invalid-request diagnostic precedence may change. Partial defect #178 resolution.

- Move reusable sensor-channel color development and conditioned inversion into an internal color-layer adapter. Preserve explicit profile evidence/basis binding, one-time WB order, exact RAW lineage and paired file identities; export retains validation and container policy. Partial defect #178 resolution; no public API or version change.

- Share sorted-key finite-JSON serialization mechanics across planner fingerprints, capture-derived comparisons and export hashing. Preserve domain-specific undefined-property policies/errors, existing identity algorithms and all version surfaces; pinned historical export/file hashes detect byte drift. Partial defect #178 resolution.

- Consolidate equivalent child-first immutable-data freezing across capture, RAW attachment/reconstruction, export metadata and generic equipment presets into one internal helper. Domain validation/copy ownership and planner/focus/release freeze semantics are preserved; no public API, schema, numerical or identity change. Partial defect #178 resolution.

- Correct production-plan diagnostics to report the current plan contract version instead of a stale hard-coded version, and document the existing `distribute*` public verb family. Diagnostic text changes only; blocker codes, validation, scientific behavior and all version surfaces remain unchanged. Partial defect #178 resolution.

- Add generic tier readout-to-file acceptance: explicit ISO regimes preserve expected/realized charge, independent ADC arithmetic predicts codes, and paired export preserves native RAW through orientation/rendering exposure. Synthetic topology/color/charge fixture; no runtime/API/assets change.

- Add matched generic tier body execution acceptance for release cadence/timer/limits, AF availability/hold/loss and release gating, independent metering/AWB arithmetic, and global readout timing. Synthetic policy evidence only; runtime/API/assets unchanged. See `docs/GENERIC_TIER_PRESETS.md`.

- Extend generic tier correction acceptance with independent residual CA/distortion, full Jacobian/stretch, same-capture slanted-step interpolation/gain and support/retained-ray checks. Synthetic sampled regression evidence only; runtime/API/assets unchanged. See `docs/GENERIC_TIER_PRESETS.md`.

- Correct the electronic read-noise boundary: preserve negative read noise through the upper-only pre-ADC threshold, add the black pedestal, then quantize/clamp to the unsigned ADC range. Readout model 2.0.0 and capture RAW noise model 0.2.0 distinguish changed shadow codes from prior replay.
- Add incremental #131 conformance for the merged global sensor RAW producer → reconstruction/color/WB → correction → SDR/paired export path. Independent numeric and lattice expectations cover exposure boundaries, four orientations, same-noise correction, signed shadows and display clipping; no final V1 closure.

## Generic tier presets — engine API 0.105.0

- Add exact-version Consumer, Prosumer and Professional generic body/lens reference assets, cross-tier selection and strict saved-manifest validation. A finite 50 mm, f/4, focus 5 m optical slice resolves explicit profiles rather than a tier quality multiplier. Matched pupil and same-capture correction fixtures expose field/defocus character and gain/noise tradeoffs. See `docs/GENERIC_TIER_PRESETS.md`.
- Synthetic educational approximations only; no calibration, universal ranking, sensor-format default, production/POC activation or complete #116/#119 acceptance claim. Preset assets are version 1.0.0; saved selection schema 0.1.0. Root API 0.105.0 follows the local-shutter 0.104.0 contract in PR #173.

## Local shutter RAW binding — engine API 0.104.0

- Added optional full-native local shutter-window binding to the RAW producer (producer result schema 0.2.0). Exact per-site photo/dark/completeness windows must match the existing engine timing calculation. Omitted timing retains global behavior and unchanged native seed ownership; no rolling motion/radiance integration or production-stage activation is claimed.

- Reuse call-owned geometric preparation across sampling-plan pixels through the existing scalar point evaluator. Preserve external revalidation, per-point radial/finite guards, provenance and independent derivative arrays. Whole correction/plan timing and separate CPU/allocation evidence are recorded in `docs/GEOMETRIC_PREPARATION_REUSE.md`; no public API/schema version change or generic prepared cache.

- Reuse the existing focus-plane projection privately for POC defocus sweeps. Whole-request timings, separate allocation sampling, preparation/retained-memory limits and 64 complete-response equivalence fixtures are recorded in `docs/POC_PROJECTION_REUSE.md`. No root/POC/schema version change or public prepared API; one-off path overhead and Node-only performance evidence are explicit.

- Add optional RAW-derived JPEG correction to paired photographic export, reusing the capture correction executor after explicit color/WB. Preserve DNG codes and native crop; expose the processed crop, clipping diagnostics and separate informational RAW intent. Require full active reconstruction and reject unprovided prefiltering. No production-stage activation or external-editor validation claim.

## Capture-owned native RAW producer — unreleased

- Added `simulateSensorRawFrame()` and strict handoff parser: declared untreated EQE/dark exposure expectations → existing accumulated charge/completeness → physical capacity assessment → seeded charge realization → read noise/ADC → native CFA samples → immutable RAW attachment. A versioned capture-owned site seed schedule, full native coverage and global exposure/state checks are explicit. Child provenance/saturation diagnostics and genuine same-RAW DNG/JPEG tests are retained. See `docs/SENSOR_RAW_PRODUCER.md`.
- Root API advances to 0.102.0; producer schema/noise identity 0.1.0. Package/POC/capture/RAW-frame/production schemas are unchanged. The reference producer does not verify upstream radiometry, accept RGB as RAW input, support rolling/high-resolution/multi-frame capture or activate reserved production stages. New human review and contribution-specific DCO remain required.

## Capture-bound correction and SDR bridge — unreleased

- Added `calculateCaptureCorrectedSdr()` and its strict parser: committed capture/color/WB → native optical geometry/CA → gain → oriented joint-valid output view → existing SDR rendering. Four orientations, off-center crops, separate clocks and preserved source history are inspectable. Gain clipping events are separately reported by the correction executor. See `docs/CAPTURE_CORRECTED_SDR.md`.
- Root API advances to 0.101.0; package, POC, production and capture schemas are unchanged. No sensor producer, production-stage activation, editor acceptance or new dependency is claimed. Human review and new contribution-specific DCO certification remain required.

## Paired DNG/JPEG reference export — unreleased

- Added `createPhotographicExportPair()` and strict input/color-profile parsers: uncompressed 16-bit native Bayer DNG and baseline 8-bit YCbCr444 JPEG developed from the exact attached RAW frame. Explicit reconstruction, approximate camera color interpretation, existing resolved WB, final orientation/crop and existing SDR rendering are traceable; unsupported resampling fails closed. EXIF/XMP, distinct artifact identities and deterministic SHA-256 provenance accompany owned bytes. See `docs/PHOTOGRAPHIC_EXPORT.md`.
- Integrates pending capture-SDR, RAW attachment, metadata and reconstruction slices as one main-based draft. Proposed root API 0.100.0; export schema 0.1.0. No runtime dependency or package/POC/capture schema change. Full native input is limited to 4,096 sites. Editor interoperability, production execution and high-resolution support remain open gates.

## Same-RAW reconstruction handoff — unreleased

- Added #16C `resolveRawFrameReconstruction()`: bounded native-region values derived only from the attached #166 RAW frame via #14 explicit linear-neighborhood reconstruction, complete absolute-phase dispatch, child provenance and exact source contributions. Signed values survive; missing edges fail rather than padding/clamping/rephasing. Independent captured float planes are not used. No sensor color calibration, downstream WB/color/output processing or file writer is claimed. See `docs/RAW_FRAME_RECONSTRUCTION.md`.
- Proposed root API 0.99.0, handoff schema 0.1.0. Stacked draft requires #166; reconcile parallel additive root versions before merge. Existing package/POC/capture/production contracts are unchanged.

## Native RAW-frame attachment — unreleased

- Added #16 prerequisite `createSensorRawFrame()` and strict input parser: complete bounded native periodic-CFA coverage, exact one-site binding, immutable capture attachment, code/black/digital-white/per-site-seed preservation, and rejection of processed/grouped/multi-frame inputs. Producer origin is explicitly caller-declared; no serializer or RAW-to-RGB pairing proof is claimed. See `docs/SENSOR_RAW_FRAME.md`.
- Proposed root API 0.98.0 and RAW-frame schema 0.1.0. Reconcile additive root versions against parallel drafts before merge; existing package/POC/capture/production versions unchanged.

Notable public changes to `@photivra/engine` are documented here.

## Unreleased

### Added

- Added #1 ideal regular-polygon scalar Fraunhofer diffraction. The additive `calculateIdealPolygonDiffractionPsf()` returns continuous 1/µm² unit-energy density plus peak-normalized intensity using an analytical polygon boundary integral, explicit equal-area pupil size, propagation distance and resolved wavelength basis. No finite-support renormalization, throughput loss or real-lens effects are inferred. PSF foundation advances to `0.3.0`; root API advances to `0.94.0`. Existing circular Airy, sampled/complex-pupil schemas, production composition and POC behavior are unchanged.
- Added standalone #114 parametric clean-lens stray-light irradiance, #118 composed digital geometry/sampling and #117 generic camera-applied lens corrections. Exact system/wavelength bindings, separate ghost/veil contributions, full Jacobians, valid-source masks/joint crops, prefilter gates, channel registration, downstream gain/noise/clipping diagnostics, RAW metadata intent and mandatory/reference-bypass states are explicit. No calibrated presets, production/POC stage activation, optical-PSF repair or runtime dependency is added. See `docs/DIGITAL_OPTICS_FOUNDATION.md`. Root API advances to `0.95.0`; new schemas are `0.1.0`. Pending parallel API changes must reconcile versions in merge order.
- Added #15A/#15B/#15C authoritative capture, color and encoding foundations. `SimulatedCapture` schema `0.2.0` commits immutable format-neutral float planes, explicit linear image states, capture geometry/focal equivalence/focus/WB, public metadata, canonical serialization and external references. Legacy `0.1.0` archives normalize to `0.2.0`. Color model `0.1.0` independently derives the ideal colorimetric camera/linear-sRGB D65 basis, applies explicitly bound resolved RGB gains, or uses an explicitly approximate adopted-white XYZ diagonal transform. Signed floats/headroom are retained; arbitrary spectral/commercial sensor RGB and repeated application are rejected. Linear encoding schema `0.1.0` maps floats to uniform uint16 codes with explicit black/reference-white/headroom, negative and clipping policies, rounding ties and per-side clipping counts while preserving the master. #16 serialization remains separate. Root API advances to `0.96.0`; reconcile pending parallel API changes in merge order. Package/POC/production contracts are unchanged.

- Added independent #112A SDR rendering primitives (schema `0.1.0`) for explicitly color-transformed linear-sRGB/D65 input. Rendering exposure, named identity/positive-per-channel-Reinhard tone choices, explicit component gamut clipping/rejection, standard sRGB transfer, and deterministic 8/16-bit quantization remain separately inspectable. Unresolved WB/color, unsupported HDR policies and non-finite arithmetic fail closed; source samples remain unchanged. No capture/WB/correction adapter or production-stage activation is introduced in this standalone slice. Root API advances `0.96.0` to `0.97.0`; reconcile parallel version bumps in merge order. Package/POC contracts unchanged.

- Added #113 real-lens PSF/aberration framework. Unit-energy sampled 2D PSF profiles preserve image-plane orientation and support bounded regular-grid interpolation across focal length, #103 focus state (via focus diopters, including infinity), aperture, field coordinates, wavelength, and signed image-plane defocus. Best-focus image-plane offsets make field curvature and longitudinal chromatic focus explicit without changing distortion/lateral-CA coordinates. A scalar Fraunhofer complex-pupil reference path jointly evaluates diffraction plus explicit pupil amplitude/optical-path-difference phase while keeping pupil throughput as a separate factor for #110. MTF magnitude-only profiles are diagnostic and explicitly cannot authorize unique PSF reconstruction. Lens PSFs remain upstream of sensor OLPF/CFA/reconstruction and exclude #114 stray light.
- Added #3 extended-object time-varying projection. Explicit metric points on one rigidly translating object are projected independently through physical time with camera and object translation preserved as separate inputs. Pure axial motion can therefore leave an on-axis center nearly stationary while off-axis geometry expands/contracts. A uniform magnification diagnostic is emitted only for an explicitly declared and validated fronto-parallel planar patch; arbitrary 3D geometry never gains a one-scale or one-homography claim. A #12 capture-local wrapper samples the same geometry on each native point's authoritative local exposure clock. The result remains geometry only: no visibility/occlusion solution, synthetic blur kernel, radiance integration, deformation/acceleration, or static-defocus shortcut is claimed.
- Added #97 time-domain physical stabilization with generic synthetic sensor-shift, lens-optical, coordinated-body+lens, and off architectures. Explicit rotational disturbance trajectories are corrected with per-axis gain, latency and angular travel limits; declared panning-axis bypass suppresses only the chosen correction axis; coordinated profiles allocate one total correction without double counting. #12 local-exposure sampling evaluates residual stabilization on the authoritative first-opening-boundary time basis. Support/tripod state, CIPA-style stop ratings, camera translation/parallax, spontaneous drift and digital stabilization are deliberately not folded into this physical model. The legacy `stabilizationStopsEquivalent` API remains unchanged.
- Added #106 manual-flash and ordinary-sync foundations. A flash is represented as a spatial #85 illumination source plus an explicit aperiodic pulse waveform registered to #12's first-opening-boundary time basis. Front- and rear-curtain sync resolve only when the complete active frame has a real simultaneous-open interval long enough for the pulse; impossible ordinary sync fails closed. Existing ambient temporal illumination is preserved when the flash overlay is added. Optional #105 release-frame binding exposes sequence-relative pulse time. Schema 0.1.0 intentionally does not model HSS, TTL/preflash metering, recycle/thermal limits, red-eye preflash, modeling lights, AF-assist, or branded protocols, and never substitutes a post-render brightness multiplier.
- Completed #7 ISO/exposure-index and generic high-ISO signal-chain foundations. Detailed capability profiles now represent standard ISO/EI ranges and grids, expanded low/high settings, Auto ISO eligibility/ranges, and evidenced capture-mode restrictions without inferring photons, conversion gain, read noise, or saturation from the ISO number. A binder carries those constraints into #99 while keeping manual and Auto ISO envelopes distinct. Generic signal-chain profiles map exact ISO/capture-mode states to explicit #14 readout regimes; Good/Better/Best remain convenience mappings to profile IDs rather than real-camera rankings or direct ISO-to-noise equations.
- Completed #14 sensor/RAW closure with deterministic seeded photo/dark shot-noise realization, explicit additional-charge sampling policies, separate electronic read-noise components, evidence-backed conversion-gain regimes, black-level offset, pre-ADC saturation, ADC quantization/digital saturation, native CFA/capture-mode-bound RAW samples, and explicit linear neighborhood reconstruction. Physical storage saturation, pre-ADC clipping, and digital saturation remain separate; scalar physical clamping never claims blooming; ISO never implicitly selects a gain regime; grouped/remosaic modes fail closed without explicit combination math; reconstruction revalidates site/channel identity against the declared CFA and does not claim aliasing/moiré without an adequate pre-sampling optical-frequency model.
- Added #104 generic focus-control with explicit MF, single-AF and continuous-AF policies; renderer-neutral finite/infinity target observations using #103 longitudinal-distance semantics; deterministic ideal-instantaneous AF actuation; explicit idle/acquired/target-lost/locked state; hold-last-focus target-loss behavior with explicit reacquisition; focus lock independent from exposure/metering/WB; and a separate focus-priority/release-priority/balanced capture-gating seam without claiming commercial AF tracking performance.
- Completed #12 sensor readout/shutter closure with exact capture-mode timing profiles, depth-dependent camera-translation/parallax temporal quadrature, and provider-neutral temporal scene-radiance sampling/reduction on the authoritative first-opening-boundary exposure clock. Readout timing remains distinct from exposure timing; unsupported non-uniform schedules fail closed; translation requires metric depth and does not authorize one global homography; camera and subject translation remain separate inputs; per-node radiance uncertainty/evidence is preserved without fabricated aggregate uncertainty.
- Completed the #111 capture-state handoff with `createProductionCaptureSnapshotFromReleaseFrame()`: committed #105 release-frame exposure/focus/automation/timing/seed state and the full resolved #108 white-balance state are validated, frozen, fingerprinted, round-trippable, and surfaced in production-plan capture identity. Legacy direct snapshot construction remains supported.
- Added #134 engine-wide scientific assurance composition with explicit calibrated/approximation/unknown status, required-evidence visibility, quantified/not-quantified/unknown/not-applicable uncertainty states, preservation of existing `CalculationQuality` uncertainty components, and a fail-closed rule against fabricated aggregate uncertainty. #111 production plans and optimized/reference consumer manifests now preserve the same assurance object and include material evidence/uncertainty changes in reproducibility identity.
- Added #135 generic front-of-lens filter transmission with neutral linear, base-10 optical-density, and wavelength-resolved spectral models. Multiple filters compose multiplicatively with preserved component identity/evidence, remain explicitly unpolarized/unbranded, and integrate exactly once into #110 and #111 without changing aperture geometry, working f-number, DOF, or diffraction. Production capture snapshots now preserve the selected filter stack as immutable capture identity.
- Added #108 shooting-time white-balance control and Auto WB foundations over an explicit pre-WB camera-linear RGB domain. Generic profile-owned presets, manual gains, independent CCT+tint intent, clipped-sample-safe custom measurement, deterministic gray-world-style AWB priorities, and AWB lock remain separate from physical scene illumination and #15 render/export color transforms. AWB never reads authoritative scene illuminant metadata as an oracle and resolved WB state never changes exposure, focus, or RAW-like capture data.
- Added #105 deterministic logical release sequencing for single, burst, self-timer, exposure-bracket, and explicit-focus-bracket capture. Generic release capabilities constrain supported drive/bracket modes, maximum frame count/cadence, and inter-frame gap. Scheduling prevents incompatible ordinary-still exposure overlap, derives distinct reproducible per-frame seeds, snapshots base capture state, keeps sensor capture modes separate, and provides an explicit cancellation boundary without conflating WB bracketing with physical multi-exposure capture.
- Completed the generic #100 metering integration seam with reusable generic-body metering capability profiles, explicit metering-profile/mode compatibility assessment, spot/focus-point linkage capability metadata, and end-to-end meter → frozen target → exposure compensation → #99 automatic-exposure tests. Meter target/calibration policy remains owned by the metering profile rather than duplicated into equipment metadata; the controlled relative-light path preserves the -1 EV scene / +1 EV Auto ISO invariant.
- Extended sensor-architecture metadata to schema 0.3.0 with optional evidence-backed `cmos | ccd` technology-family identity. CMOS/CCD remains independent from FSI/BSI, stacking, readout, shutter, CFA, noise, QE, dynamic range, and other behavior; no hidden physics is activated by the metadata. Legacy schema 0.2.0 profiles remain accepted with their original schema identity and never acquire an inferred technology family.
- Added explicit renderer-neutral `FocusPlane` states for finite longitudinal focus distance versus optical infinity. `parseFocusPlane()` keeps JSON/untrusted boundaries fail-closed, while `calculateFocusPlaneImageDistance()` delegates finite focus to the existing Gaussian thin-lens calculation and represents infinity exactly with image distance equal to nominal focal length, zero limiting magnification, and no non-finite/fabricated distance. Existing `focusDistanceM` APIs remain unchanged.
- Extended #111 production composition with immutable temporal-capture input, authoritative local exposure-window evaluation, separate sensor-readout timing, optional pure-rotation temporal quadrature, and renderer temporal-sampling capability checks. Spatial camera rotation and rolling-readout effects now preserve active versus modeled-zero semantics. Exposure/readout clocks remain explicitly unsynchronized unless a later linkage model establishes synchronization. The planner may compute mature temporal foundations while still blocking a requested full temporal image-formation path on uncomposed upstream PSF dependencies rather than bypassing the authoritative graph. Added renderer/reference consumer manifests that project the same finalized semantic plan into interactive-optimized or reference execution roles without changing stage/effect identity, temporal sample count, seeds, or physical results.
- Added the first #111 production image-formation composition contract alongside the legacy POC. The new browser-safe plan separates prepared static context from immutable per-capture snapshots, expands required stage dependencies from the authoritative image-formation graph, records active/modeled-zero/omitted/unsupported/blocked stage and effect states, declares renderer capabilities and capability mismatches explicitly, and provides structured blockers instead of silent fidelity degradation. The first composed physical path consumes #85 scene-radiance samples plus #110 optical throughput to produce pre-sensor-stack spectral irradiance. Prepared contexts, capture snapshots, and plans are cloned/frozen and carry deterministic canonical FNV-1a reproducibility fingerprints; the fingerprint is explicitly non-cryptographic. The legacy POC remains unchanged.
- Added #110's primary optical radiometry bridge from validated outgoing scene spectral radiance to pre-sensor-stack sensor-plane spectral irradiance. The bridge uses an explicit paraxial circular-pupil acceptance term, one mutually exclusive optical-transmission path (wavelength-resolved transmission or an effective working-T-stop approximation), optional field throughput applied exactly once, explicit finite-focus working-f-number semantics, and exact wavelength-basis preservation. It stops before PSF redistribution, distortion-area correction, sensor optical stack/microlens/CFA/QE, stray light, polarization, volumetrics, or wavelength-changing behavior. Numeric spectral curves require reusable/Photivra-owned provenance; calibrated optical data cannot promote the current approximation-only #85 scene-radiance result into a calibrated sensor-irradiance claim.
- Added final #99 Bulb/Time exposure-duration control and cross-mode hardening. Fixed-duration, Bulb, and Time controls now resolve to a concrete positive elapsed duration before physical integration; unfinished Bulb/Time controls remain active and cannot enter the #12 exposure-window pipeline. Resolved control duration binds only the authoritative seconds-valued nominal exposure duration while preserving caller-selected shutter mechanism/boundary schedules and explicitly refusing to infer tripod support, stabilization state, long-exposure noise reduction, or temperature behavior. Long durations are not capped at a universal 30 s. Added invariants proving equal fixed/Bulb/Time durations produce identical exposure windows and identical resolved aperture/shutter/ISO values produce identical downstream relative exposure regardless of shooting mode.
- Expanded #99 with Program Auto and Full Auto exposure plus a shared versioned generic program-line policy. Program-line nodes declare optical exposure stops relative to the explicit reference exposure together with aperture/shutter pairs; resolution validates physical consistency, interpolates aperture/shutter in log2 space, applies #109 capability/grid constraints, and reports endpoint/quantization residuals. Program Auto supports manual or Auto ISO; Full Auto exposure always resolves aperture+shutter+ISO but explicitly does not resolve autofocus, white balance, flash, drive, scene recognition, or stabilization policy. Generic program lines are approximation/product policy, not named-camera emulation or physical law.
- Expanded #99 with a larger priority-mode group: Aperture Priority + Auto ISO, Shutter Priority + manual ISO, and Shutter Priority + Auto ISO. Two-auto-axis behavior is now explicit product policy rather than hidden physics. A+Auto ISO uses minimum selectable ISO until a declared slowest-preferred shutter, then raises ISO; the policy explicitly chooses whether to allow slower shutter after ISO maximum. S+Auto ISO uses minimum ISO with aperture-first selection, then Auto ISO fills remaining exposure. Shutter Priority with manual ISO resolves aperture only. All paths reuse the same #100 target, #109 capability envelope, reference exposure anchor, quantization rules, and signed residual diagnostics.
- Added the next #99 resolver slice: Aperture Priority with manual ISO. Aperture and ISO remain caller-owned; shutter is the only automatic axis. The resolver reuses the same typed #100 meter target, explicit relative reference exposure anchor, and #109 capability envelope as Manual/Auto ISO. Continuous shutter ranges resolve the ideal duration directly; discrete grids quantize in log2 duration space with the shorter shutter on an exact tie. Shutter min/max and grid quantization produce explicit signed residual-stop diagnostics. No-signal targets block automatic shutter without fabrication.
- Added the first #99 exposure-mode resolver slice for Manual exposure with either manual ISO or Auto ISO. Aperture and shutter remain caller-owned and are never changed; manual ISO is preserved exactly after capability validation, while Auto ISO resolves only the ISO axis from the typed #100 meter target and #109 capability envelope. Relative target scale is normalized through an explicit reference exposure anchor rather than a hidden ISO-100 assumption. Discrete ISO values use nearest-log2 quantization with a lower-ISO tie break; ISO limits produce explicit residual under/over-target diagnostics. Unsupported/unknown Auto ISO and no-signal targets block Auto ISO without fabricating a setting.
- Added the first generic #109 equipment-capability foundation for exposure control. Versioned Photivra body profiles now declare evidence-backed shutter-duration and ISO ranges/grids plus distinct supported/unsupported/unknown Auto ISO capability; generic lens profiles declare focal-length range, focal-dependent or constant widest available f-number, narrowest available f-number, and aperture setting grid. A deterministic resolver produces the body+lens exposure envelope at one selected focal length without mutating source profiles or claiming named-equipment emulation. Selected camera state and #99 exposure setting resolution remain separate.
- Added a stable #100→#99 exposure-meter target seam. Spatial or temporal meter results can be frozen into a reusable AE-lock-safe target snapshot; exposure compensation is applied downstream as an absolute stop offset without mutating the meter measurement, and changed compensation requires a new target identity. Positive compensation requests more exposure. No-signal targets remain finite/unresolved, and automatic aperture/shutter/ISO selection remains outside this layer.
- Added the #85→#100 scene-radiance metering bridge plus explicit temporal metering. A derivation profile labels renderer/provider scalar pre-exposure reductions as approximation-only with no calibrated spectral weighting; sample-set creation validates provider, illumination, material, optional temporal-profile, scene-state and capture-time identity. Time-varying metering requires explicit capture times on the shared `first-opening-boundary-phase` reference, and weighted temporal averaging combines linear meter signals under caller-declared positive normalized weights rather than silently averaging stop offsets. Flash/TTL metering, exposure compensation, and automatic aperture/shutter/ISO resolution remain separate.
- Added a renderer-neutral relative pre-exposure metering foundation for #100. Generic multi-zone, center-weighted, spot, and highlight-weighted policies operate on area-weighted linear samples in the physically oriented active capture frame; output crop, tone mapping, display gamma, white balance, sharpening, exposure compensation, and automatic setting resolution remain outside the meter. The meter preserves stable measurement/scene-state identity, returns a finite no-signal state instead of infinite correction, and enforces the controlled invariant that a uniform -1 stop scene-signal change produces a +1 stop shift to the declared relative target.
- Added temporal illumination waveforms and explicit source-waveform↔capture-time registration. Aperiodic flash/pulse and periodic flicker profiles use seconds-based piecewise-linear relative multipliers bound to the existing `first-opening-boundary-phase` capture reference; local exposure integration consumes authoritative exposure-window samples with deterministic midpoint quadrature. Sensor readout timing is never used as an exposure-time proxy, base source magnitude/spectrum remain authoritative, and the layer does not choose exposure settings, apply source magnitude/material transport, calculate scene radiance, or estimate convergence error.
- Added shared continuous spectral-coverage composition plus first-class discrete line-spectrum measures. Continuous participants now intersect explicit air/vacuum support and union interpolation breakpoints without applying spectral values; sensor-response and scene-illumination adapters feed that shared plan. Discrete illumination spectra use normalized wavelength-integrated line weights, distribute broadband source magnitude into integrated per-line quantities, and integrate by summation without inventing a line width or multiplying by dλ. Continuous and discrete paths remain separate, and calibrated absolute line-output claims are still not authorized automatically.
- Added the renderer-neutral scene-radiance provider/material-response boundary. Material profiles distinguish unresolved, RGB/PBR approximation, and wavelength-preserving spectral-data inputs; provider profiles declare spectral/material/visibility/direct/indirect fidelity; evaluation requests bind exact scene/profile/target/time/wavelength identity; results use outgoing spectral radiance in W/m²/sr/nm; and binding validation prevents profile/material/request/result drift without recomputing renderer output. Schema 0.1.0 remains approximation-only at the provider/result level and explicitly does not authorize calibrated radiance, optics/sensor-plane irradiance, photons, fluorescence, volumetric transport, or polarization.
- Added renderer-neutral shared spectral wavelength primitives plus a scene illumination profile for stable point/spot/area/directional/environment source identities, explicit source-specific magnitude units, relative/RGB/blackbody/continuous-spectrum representations, reusable-data provenance, and fail-closed approximation/calibration boundaries. The profile describes illumination only and does not calculate outgoing scene radiance, material response, visibility, indirect transport, fluorescence, volumetrics, polarization, or sensor signal.
- Added `scene-radiance-evaluation` as an explicit image-formation ownership stage between scene projection and lens/pupil evaluation. The stage defines the future seam for outgoing spectral radiance without turning `SceneRadiometry`, source metadata, RGB preview values, or sensor-plane irradiance into interchangeable quantities.
- Added a sensor spectral-response foundation linked to exact color-sampling channel IDs. It supports direct effective external QE, direct effective spectral responsivity in A/W, or explicitly separable channel-filter transmittance × detector EQE; requires reusable rights for embedded numeric curves; uses explicit air/vacuum/unspecified wavelength bases with piecewise-linear interpolation and fail-closed out-of-range behavior; preserves single-condition metadata without inventing angle/temperature/polarization dependence; and keeps spectral integration, photons/electrons, RAW values, and reconstruction separate.
- Added response-breakpoint-aware bounded sensor spectral quadrature. Requested range edges, response-curve knots, and optional caller-supplied continuous-spectrum/optics breakpoints form deterministic midpoint segments with explicit dλ and a maximum subinterval width; response scope/provenance are preserved while response application, source-spectrum integration, photon/electron/current calculation, and RAW output remain separate.
- Added pre-response spatio-spectral irradiance reduction over explicit E_lambda(x,y) samples in W/m^2/nm. The reducer validates exact spatial/spectral profile linkage, caps the Cartesian product, composes normalized AA/aperture spatial measures with dλ, and reports wavelength-integrated spatial-average irradiance plus geometric-aperture incident flux without applying sensor response or temporal exposure.
- Added a sensor-response application compatibility gate. It binds response data to exact color/sampling-aperture/optical-stack identities, validates response reference plane and incident-area normalization, requires explicit spatial response uniformity/separability before post-spatial application, checks declared reference conditions, blocks unresolved wavelength basis, and keeps signal conversion disabled pending a later typed EQE or A/W path.
- Added an evidence-backed sensor-response operating-range gate for instantaneous optical-input linearity. It preserves radiant-power vs irradiance calibration domains, wavelength applicability, reference conditions, uncertainty, and a declared maximum relative nonlinearity criterion while keeping exposure/full-well saturation and downstream electronics linearity explicitly separate.
- Added a photon-energy wavelength-basis foundation using exact SI Planck constant and vacuum light speed. Vacuum wavelengths map directly; air wavelengths require an exact-wavelength sourced phase refractive index plus explicit atmosphere compatibility, and refractive-index uncertainty is preserved without falsely claiming uncertainty propagation.
- Added typed EQE/filter×detector-EQE instantaneous electron-rate conversion. The converter validates structural and operating-range authorization, requires explicit spatial linear superposition and per-spectral-bin operating-range applicability, binds response evidence and evaluated bin inputs to the exact pre-response reduction, converts each wavelength-bin power contribution to photon rate with the photon-energy foundation, applies effective QE per wavelength, and returns expected electron rate without temporal integration.
- Tightened the operating-range gate so wavelength-dependent rate conversion now fails closed unless both geometric-aperture linear superposition and per-spectral-bin input applicability are explicitly established. Broadband-only range evidence remains diagnostic but cannot authorize EQE/A-W conversion.
- Added typed A/W spectral-responsivity conversion from per-wavelength geometric-aperture radiant power to detector-terminal photocurrent magnitude. The path requires the same structural/spatial/per-bin operating gates as EQE plus an explicit electrical applicability profile for detector bias and current-readout loading; transimpedance, voltage, temporal charge, saturation, noise, ADC and RAW remain downstream.
- Added local sensor-rate/exposure-window binding. Engine-produced EQE and A/W rate results now preserve source color-site identity; the binding validates the exact site channel, requires an evidenced one-to-one color-site/native-effective-raster relationship, recomputes the local shutter window at the mapped native sample center, and deliberately leaves constant-rate temporal integration unauthorized.
- Added evidence-bound constant-rate temporal integration for exact local exposure windows. EQE rates become fractional expected photon/electron counts; A/W photocurrent becomes charge magnitude in coulombs without carrier inference. Results remain photo-signal-only and explicitly cannot authorize full-well or camera-saturation assessment.
- Added dark-current charge accumulation for the EQE electron-count path. Dark current is explicitly pre-compensation thermal electron generation in e-/s, can use exact-reference temperature or fail-closed piecewise-linear measured temperature tables, and does not infer a universal exponential temperature law or dark-current nonuniformity.
- Added accumulated stored-charge composition and completeness assessment. Photo and dark expected electrons plus explicitly incremental additional stored-electron contributors are rebound to one exact local exposure; only an evidence-backed all-material-contributors completeness declaration authorizes later physical full-well assessment.
- Added physical charge-storage capacity assessment against complete expected stored electrons. Capacity is explicitly distinct from camera saturation/digital clipping, remains bound to sensor site/operating state/temperature applicability, and reports expectation-vs-capacity without clamping, blooming, overflow redistribution, or stochastic saturation claims.
- Added camera signal saturation-capacity assessment in dark-corrected photo-generated electron-equivalent units. The comparison deliberately excludes dark/other stored charge, does not reuse physical full-well capacity, and does not infer which analog/digital stage limits the camera response.
- Added exact canonical response-channel data binding from spectral quadrature through spatio-spectral reduction. EQE and A/W converters now reject numeric calibration-curve drift even when profile IDs and evidence references are unchanged; the binding is an exact data-identity mechanism, not a cryptographic integrity checksum.

### Changed

- Engine API contract advances to `0.97.0`; production image-formation plan contract advances to `0.5.0`; scientific-assurance contract remains `0.1.0`; production capture snapshot advances to `0.3.0`; production plan consumer manifest remains `0.1.0`; image-formation contract remains `0.4.0`; Exposure Mode Resolver remains `0.5.0`; Exposure Duration Control remains `0.1.0`. The composed POC remains `0.20.0`; package version remains `0.6.0` until the next public release.

## 0.6.0 - 2026-09-29

### Added

- Added a standalone native-sensor readout scan timing foundation with separately evidenced seconds-valued capture data-readout duration and rolling spatial-sampling skew, native scan direction, active-capture support, pointwise native phase diagnostics, and independent mechanical/EFCS/electronic shutter-mechanism metadata. The first model is explicitly a uniform-linear single-axis approximation and does not infer physical readout lines from the effective image raster.
- Added a standalone capture exposure-window timing foundation with independent opening/closing boundary schedules, simultaneous or uniform-linear native scans, explicit mechanism-derived boundary actuators, evidence-backed timing/direction declarations, full-active-region positive-duration validation, and local exposure-window diagnostics relative to the first opening-boundary phase. Sensor readout remains a separate contract.
- Added a capture-rotation exposure trajectory foundation that maps native sensor points into the reference image plane and evaluates the existing pure-rotation camera model at each point's local exposure start/end. It preserves exposure-window and rotation provenance, excludes sensor readout timing, and explicitly stops short of claiming a rolling-shutter warp or integrated blur kernel.
- Added an analytic inverse pure-camera-rotation mapping plus an instantaneous capture-scan inverse mapping at an explicitly selected local-exposure phase. The capture mapping uses destination-native timing, reports native/oriented effective-sample displacement, does not clamp reference rays outside the active frame, and intentionally avoids iterative solving, sensor-readout coupling, and finite-exposure blur claims.
- Added an evidence-backed readout/exposure spatial-linkage assessment for declaring normalized native scan-phase relationships between rolling sensor readout and electronic exposure boundaries. It supports same/reversed spatial phase, preserves evidence-backed seconds facts, reports cadence ratios, and explicitly does not infer absolute temporal synchronization from shutter mechanism, scan direction, equal timing spans, or total data-readout duration.
- Added deterministic pure-rotation temporal quadrature over each destination point's local exposure window. The first model uses uniform midpoint nodes, preserves the #65 instantaneous inverse mapping as the geometry source of truth, reports both normalized time-average weights and seconds-valued integration measures, and deliberately does not calculate radiance, a blur kernel, or a geometry-only integration error estimate.
- Added the first capture-mode profile/resolution contract with orthogonal acquisition sequence, per-frame sampling, optional evidence-backed inter-frame sensor offsets, reconstruction stages, processed-image raster, and downstream dependency declarations. Grouped sampling preserves unknown vs charge-domain vs pre-conversion-analog vs post-conversion-digital combination semantics; processed/output resolution never mutates physical sensor identity or permits photosite-count inference.
- Added the first exact color-sampling topology contract. It supports monochrome and arbitrary periodic mosaics on an abstract native sensor sampling-site lattice, preserves sensor-anchored repeat phase, allows arbitrary semantic channel IDs without implying spectral calibration, and represents layered color as structural-only until per-layer spatial sampling is modeled. It intentionally does not bind color-sampling sites to `NativeImageRaster` or physical photodiodes.
- Added an evidence-backed native-effective-raster ↔ color-sampling-site-grid binding plus capture-mode structural-source resolution. The bridge binds one exact native effective raster to regular color-site blocks, requires separately evidenced grouped-mode phase, preserves absolute CFA phase, reports compact source rectangles and exact channel-site counts, keeps pixel-shift offsets from changing CFA assignment, and fails closed for declared-effective or layered relationships that are not explicitly mapped.
- Added a sensor optical-stack foundation that separates ordered physical stack-component metadata from effective anti-aliasing spatial response. Effective AA response may be explicitly absent, present-but-unresolved, or an arbitrary normalized point-splitting kernel in native sensor physical coordinates; microlens and cover/filter-stack presence remain descriptive until later angular/spectral/refraction models exist. Unknown AA response remains distinct from documented absence.
- Added a sensor sampling-aperture foundation that explicitly registers the color-site lattice in native sensor physical space and describes a first geometric photosensitive aperture as an optional uniform axis-aligned rectangle. Site pitch/origin and aperture geometry carry separate evidence, unresolved aperture stays fail-closed, geometric fill fraction is diagnostic only, and AA, microlens redistribution, charge diffusion/crosstalk, spectral response, QE, optical throughput, radiometric collection area, and physical photodiode truth remain outside the model.
- Added deterministic sensor spatial-sampling quadrature that combines the resolved geometric aperture with effective AA point splitting using inverse source mapping. It returns native-physical midpoint nodes, separate normalized-average and square-micrometre area measures, preserves destination CFA channel semantics, retains off-imaging-area pre-AA support without clamping/renormalization, and deliberately does not produce optical-field values, photons/electrons, RAW samples, or reconstruction.
- Added sensor spatial-sample reduction for explicitly identified quadrature-node values. It supports nonnegative relative-linear irradiance proxies and physical sensor-plane irradiance in W/m², preserves node identity independently of input ordering, returns normalized spatial averages plus geometric area integrals/incident flux, and keeps CFA spectral response, temporal integration, QE, noise, ADC, RAW code values, and reconstruction separate.

### Changed

- Engine API contract advances to `0.47.0`. The composed POC remains `0.20.0`; the engine can now reduce explicitly identified nonnegative linear spatial samples in either relative or physical irradiance domains without claiming CFA spectral filtering, temporal exposure, sensor conversion, or RAW output.

### Fixed

- Hardened npm package-surface validation so every relative module re-exported by the built root `dist/index.js` must also be present in the packed tarball; added previously missing public `capture`, `composition`, `equipment`, and new `color` dist directories to the package whitelist.


- Radial-distortion invertibility validation now uses scale-normalized, cancellation-resistant stationary-point solving so near-linear high-order profiles cannot hide an interior fold; unsafe derived normalized radii and malformed/sparse batch points fail closed as scientific input errors.
- Reverse image-plane coordinate mapping now uses a physical-scale floating-point edge tolerance instead of a fixed normalized-UV tolerance.

### Performance

- Inverse radial mapping resolves exact identity and mapped-boundary cases directly and stops deterministic bisection once IEEE-754 bounds can no longer narrow.
- The image-formation benchmark now warms and amplifies measured work, alternates scalar/batch ordering, reports paired median ratios, remains informational-only, and avoids a duplicate CI build.

## 0.5.1 - 2026-09-26

### Fixed

- Inverse radial distortion now tolerates only floating-point-scale overshoot at the validated mapped operating boundary and clamps the solver target to that boundary, preventing exact limiting coordinates from failing because of one-ULP polynomial rounding while keeping materially out-of-envelope destinations fail-closed.

## 0.5.0 - 2026-09-26

### Added

- `calculateInverseRadialDistortionMappings()` and `calculateInverseLateralChromaticAberrationMappings()` for multi-point inverse field sampling with one profile-validation/provenance boundary per batch; scalar APIs remain unchanged.
- `mapOrientedPhysicalUvToImagePlanePoint()` and `mapImagePlanePointToOrientedPhysicalUv()` for explicit round-trip conversion between normalized oriented physical raster regions (+Y down) and the pre-orientation optical image plane (+Y up), preserving all four capture orientations and asymmetric/off-axis bounds.

### Changed

- Engine API contract advances to `0.34.0`. The composed POC remains `0.20.0`; this release adds standalone coordinate and batch lens-field APIs without composing lens-field effects into the POC.

## 0.4.0 - 2026-09-25

### Added

- `getImageFormationContract()` and `IMAGE_FORMATION_CONTRACT_VERSION` defining public scientific ownership domains, coordinate spaces, hard stage dependencies, cross-stage couplings, temporal semantics, renderer warp/alpha/occlusion rules, and reserved sensor/reconstruction ordering.
- Explicit effect placement for focus breathing, distortion, lateral chromatic aberration, illumination/mechanical vignetting, non-circular diffraction, field-dependent PSF effects, time-parameterized camera rotation, rolling readout, CFA/photosite sampling, sensor statistics, and reconstruction.
- `calculateCameraRotationImageMapping()` for field-position-dependent, time-parameterized pure camera rotation using exact axis-angle integration of constant pitch/yaw/roll angular velocity.
- `calculateFocusBreathingProjection()` and `calculateFocusBreathingFieldOfView()` for an explicit caller-declared projection scale at the selected focus state, without mutating physical focal length or inventing a lens-specific breathing curve.
- `calculateRadialDistortionMapping()` plus `calculateInverseRadialDistortionMapping()` for generic optical-axis-centered radial field mapping with explicit normalization radius, declared operating envelope, and fail-closed monotonicity/invertibility validation.
- `calculateLateralChromaticAberrationMapping()` plus its inverse for green-reference channel field mapping: one common base distortion plus red/blue coefficient offsets, deterministic per-channel source sampling, and physical separation diagnostics.
- `calculateIlluminationVignetting()` for generic radial field-dependent linear throughput with full-envelope extrema validation, positive stop-loss reporting, and a strict separation from pupil/PSF vignetting.
- `getPsfFoundationContract()` and `calculatePsfFoundationComponents()` for explicit field/depth/wavelength/pupil context plus separately preserved geometric-defocus and circular-diffraction diagnostics, with future pupil/field contributions reserved but not implemented.

### Changed

- Engine API contract advances to `0.32.0`. The image-formation contract remains `0.2.0`; the new PSF/pupil foundation formalizes already-partial field/PSF ownership without changing composed POC semantics. The composed POC remains `0.20.0`.

### Fixed

- Tightened final output-raster aspect validation so only nearest-integer rounding from one isotropic scale is accepted; fixed-percentage tolerance no longer permits visible anisotropic stretching.
- Calculation-quality validation now fails closed on unknown runtime uncertainty `kind` and `source` values instead of treating unknown discriminants as valid metadata.

### Documentation

- Added the image-formation contract guide and synchronized architecture, physics, motion, API-style, and agent guidance around partial-order/coupled-stage semantics and reserved sensor stages.
- Documented the physical camera-rotation sign/axis conventions, field-dependent mapping, and compatibility boundary with the legacy stabilization-equivalent approximation.
- Documented the declared-scale focus-breathing model, its zero-breathing compatibility case, and the prohibition on inferring real-lens behavior from focal/focus metadata.
- Documented radial distortion normalization, forward/inverse mapping, operating-envelope monotonicity, and the boundary excluding tangential/decentered and named-lens behavior.
- Documented lateral CA as channel-dependent field mapping rather than RGB blur, including the non-spectral/non-CFA calibration boundary.
- Documented illumination vignetting as scene-linear/channel-linear throughput only, including full-envelope validity checks and the boundary excluding mechanical/pupil vignetting and PSF/bokeh changes.
- Added the PSF/pupil foundation guide, preserving defocus and circular diffraction as separate diagnostics and reserving future pupil clipping, non-circular diffraction, field curvature, aberration, and bokeh contributions without claiming a combined PSF.

## 0.3.0 - 2026-09-25

### Added

- `calculateSensorGeometryMetrics()` plus `SensorImagingArea` and `NativeImageRaster`, separating physical imaging geometry from native effective image resolution while deriving diagonal 35 mm crop factor, megapixels, and independent X/Y sampling pitch.
- Explicit provenance assumptions that prevent geometric sample spacing from being treated as photosite active area or photon-collection area.
- `resolveCaptureGeometry()` with invariant native sensor coordinates, active capture rectangles, physical camera orientation, digital output crop, and final output raster separation.
- `calculateActiveCaptureFieldOfView()`, which reuses the canonical field-of-view model and preserves diagonal FOV across 90° orientation changes.
- `calculateImagingAreaMetrics()` as the shared diagonal crop-factor primitive for physical imaging areas.
- `calculateEquivalentFocalLength35Mm()`, keeping physical focal length authoritative while deriving conventional diagonal-based 35 mm equivalence from the active physical capture area.
- `parseSensorArchitectureProfile()` plus evidence-backed independent metadata axes for illumination, stacking/integration, readout capabilities, and color-sampling family.
- `calculateFieldOfViewBounds()` for asymmetric/off-center sensor-plane angular bounds.
- Exact native↔oriented raster point/vector/rectangle transforms for all four physical camera rotations.
- `RasterDimensions` as the generic active/output raster contract while `NativeImageRaster` remains the semantic native-raster alias.
- Off-center active-capture optical-axis offsets/bounds, asymmetric FOV, and dual diagonal-corner angular spans.
- Output-raster aspect-ratio validation that rejects implicit geometric stretching.
- `calculateOutputFieldOfView()` plus explicit physical final-output bounds and output resampling scale.
- `parseRadiometryReadinessProfile()` and `assessRadiometryReadiness()` for explicit scene/optics/photosite/exposure/sensor-response prerequisite gating before any future photon simulation.

### Changed

- Engine API contract advances to `0.25.0`.
- Composed POC simulation API advances to `0.20.0`, preserving legacy requests while completing staged capture orientation/active/output geometry, final-output FOV, capture-mode viewing CoC, orientation-aware subject framing, and explicit output sampling scale.
- The composed POC exposes shared sensor-geometry metrics while retaining backwards-compatible representative pitch fields.
- Capture-geometry mode continues to reject stacking legacy `crop.factor` with staged capture, while subject framing and equivalent-viewing CoC now use explicit staged output/viewing semantics.
- The composed POC continues to expose X/Y sample pitch diagnostics and rejects sensor geometry whose X/Y geometric pitch differs by more than 1% until all pixel-domain calculations are axis-aware.
- Unreleased sensor-architecture schema advances to `0.2.0`: source origin and reuse rights are independent, scalar facts accept multiple evidence records, and each readout capability carries its own evidence.
- `InvalidConfigurationError` now lives in the core dependency layer and remains re-exported from the existing public surface.
- Radiometry readiness distinguishes `not-ready`, `approximate-only`, and `calibrated-ready`; assessment never enables composed photon output by itself.

### Documentation

- Synchronized human and agent guidance with the post-0.2 sensor/capture foundations, evidence/reuse-rights model, radiometry readiness gate, independent API-version surfaces, composed-POC integration boundary, and coordinate/sampling invariants.

## 0.2.0 - 2026-09-21

### Added

- `calculateRelativeRenderedExposure()`, a deterministic relative rendering relation that combines aperture/shutter optical exposure with nominal ISO gain relative to declared reference settings.
- Public input and result types for the relative rendered exposure calculation.

### Documentation

- Added usage guidance and scientific limitations for relative rendered exposure.
- Synchronized package, lockfile, README, and citation version metadata for the release.

## 0.1.0 - 2026-09-20

- Initial public release of the Photivra engine package.
