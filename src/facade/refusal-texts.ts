// SPDX-License-Identifier: Apache-2.0

/**
 * Refusal texts that more than one chunk of the capture worker throws. This module imports nothing, so a chunk that reads a text
 * here does not join another module's graph: with the rotation's text in facade/scene-radiance.ts, the lens-signal and layered
 * chunks reached the scene code and the bundler split the typical-processing shape's first load into more chunks (2.31.0).
 */

/**
 * #908: the refusal of a camera rotation that turns part of the frame to or past 90° (runCapture, the layered lattice, the display view's
 * lens). #929: each reads the capture's sampled instants (the temporal midpoints, per row under a rolling shutter), which is what it states.
 */
export const ROTATION_PAST_90 = "motion.angularVelocityRadPerSec or motion.handheld turns part of the frame to or past 90° from where the exposure started at one of its sampled instants (sensor.temporalSampleCount): lower the rotation or exposure.shutterSeconds.";

/**
 * The refusal of lens.defocus's field variation when the frame's edge passes a projection lens's field. Thrown by the Quality
 * kit (facade/defocus-image-space-provider.ts); the text is kept here, in the fast chunks, to keep the on-demand chunks in their size.
 */
export const DEFOCUS_PAST_LENS_FIELD = "lens.defocus with lens.projection: the frame's edge passes the lens's field, and the disc's field variation is evaluated on the frame's edges. Use a longer lens.focalLengthMm or a smaller frame.";

/**
 * The end of the layered sum's moving-camera work refusal (`checkWork`, facade/layered-scene-setup.ts), kept in the fast chunks to keep the
 * layered chunk in its size, as DEFOCUS_PAST_LENS_FIELD is.
 */
export const LAYERED_MOTION_WORK_HINT = " (2²⁴, a still camera's largest default frame). Render a region, a smaller frame, or fewer midpoints (sensor.temporalSampleCount).";
