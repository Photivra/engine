// SPDX-License-Identifier: Apache-2.0

/**
 * 2.31.0 (size pass 3): refusal texts that several chunks of the capture worker throw are single constants. Their texts are pinned
 * here, and facade/refusal-texts.ts must stay a module without imports: when the rotation's text lived in facade/scene-radiance.ts,
 * the lens-signal and layered chunks reached the scene code and the typical-processing shape's first load grew past its limit
 * (test/typical-processing-bundle.test.ts holds the limit).
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFOCUS_PAST_LENS_FIELD, ROTATION_PAST_90 } from "../src/facade/refusal-texts.js";
import { DIFFRACTION_KERNEL_PITCH } from "../src/facade/diffraction-provider.js";
import { IRRADIANCE_SAMPLE_REFUSAL } from "../src/optics/site-kernel-runs.js";

describe("shared refusal texts", () => {
  it("are the texts the capture refuses with", () => {
    expect(ROTATION_PAST_90).toBe("motion.angularVelocityRadPerSec or motion.handheld turns part of the frame to or past 90° from where the exposure started at one of its sampled instants (sensor.temporalSampleCount): lower the rotation or exposure.shutterSeconds.");
    expect(DEFOCUS_PAST_LENS_FIELD).toBe("lens.defocus with lens.projection: the frame's edge passes the lens's field, and the disc's field variation is evaluated on the frame's edges. Use a longer lens.focalLengthMm or a smaller frame.");
    expect(DIFFRACTION_KERNEL_PITCH).toBe("Diffraction kernels must sample the site pitch exactly.");
    expect(IRRADIANCE_SAMPLE_REFUSAL).toBe("Irradiance samples must be finite, non-negative and within the declared magnitude.");
  });

  it("facade/refusal-texts.ts imports nothing", () => {
    expect(readFileSync(new URL("../src/facade/refusal-texts.ts", import.meta.url), "utf8")).not.toMatch(/^\s*(import|export\s+[*{][^;]*\bfrom)\b/mu);
  });
});
