// SPDX-License-Identifier: Apache-2.0
/**
 * #798: the lens signal's lattice ring for scenes read as spectral radiance (a moving subject). Such a ring entry holds one value per
 * spectral node, so a coarse view's window (one display pixel of dozens of real pixels, 16 midpoints, 4 lattice groups, 21 nodes) did
 * not fit the ring sized for chart scenes, and every lattice point was read again for each kernel tap. The ring now holds those
 * windows. Checked by the view's scene lookups (each lattice point of a window read about once per midpoint, group and node) and by
 * regions of the same view equal to its whole render.
 */
import { describe, expect, it } from "vitest";
import { estimateDisplayViewRender, prepareDisplayView, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout as testTimeout } from "./helpers/test-timeout.js";

/** #767's moving subject through a 50 mm f/8 prime with lens.diffraction, the four-spot filter and a 2 × 2 box, on a slanted edge. */
const request = (width: number, height: number, fast: boolean): SimulateCaptureOptions => ({ scene: { preset: "slanted-edge" }, subjectDistanceM: 2,
  lens: { prime: 50, fNumber: 8, diffraction: "circular-aperture" },
  sensor: { pixelPitchMicrometers: 6, antiAliasing: { kind: "four-spot" }, pixelAperture: { kind: "box", samplesPerAxis: 2 } },
  exposure: { mode: "manual", iso: 100, shutterSeconds: 1 / 60 }, motion: { subject: { velocityMPerSec: { x: 0.5 } } },
  output: { width, height }, ...(fast ? {} : { fast: false }) } as SimulateCaptureOptions);

describe("the lens signal's radiance ring (#798)", () => {
  it("holds a coarse view's window of a moving subject: each lattice point read about once per midpoint, group and node", async () => {
    // A 768 × 512 frame seen 12 × 8 wide: 64 real pixels a side per display pixel, as a 96-pixel-wide view of a 6000 × 4000 frame.
    // The 2 × 2 display pixels on the edge read the same 128 × 128 sites as the 1:1 view's region below, so with the ring both read
    // about the same lattice points. Measured before #798: the coarse view made 22 (fast) and 35 (`fast: false`) times the 1:1
    // region's lookups, and the 1:1 region with `fast: false` 9.2 times its present count; after it, 1.02 and 1.04 times.
    for (const fast of [true, false]) {
      const prepared = await prepareDisplayView(request(768, 512, fast));
      try {
        const coarseView = { width: 12, height: 8, region: { x: 5, y: 3, width: 2, height: 2 } }, fineView = { width: 768, height: 512, region: { x: 320, y: 192, width: 128, height: 128 } };
        const coarse = await prepared.render(coarseView), fine = await prepared.render(fineView);
        expect(coarse.diagnostics.sceneLookups, `fast ${fast}`).toBeLessThan(1.1 * fine.diagnostics.sceneLookups);
        // Each lattice point of the 1:1 region read about once per midpoint, lattice group (4: the 2 × 2 box, on which the filter's
        // half-site shifts fall) and spectral node.
        const s = estimateDisplayViewRender(prepared, fineView).signal;
        expect(fine.diagnostics.sceneLookups, `fast ${fast}`).toBeLessThan(1.25 * 128 * 128 * s.temporalMidpoints * 4 * s.spectralNodes);
      } finally { prepared.dispose(); }
    }
  }, testTimeout(120_000));
});
