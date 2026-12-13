// SPDX-License-Identifier: Apache-2.0
/**
 * #825, #826: the whole 192 × 128 frames of the fast bound with the anti-aliasing filter's spots (each offset's exact kernels at every
 * site, both charts; without the box aperture also the veiled values), split from
 * test/simulate-capture-lens-catalogue-anti-aliasing.test.ts so that each test is one lens or one band of rows. A band is compared with
 * its own peak, at most the frame's, so the four bands holding the bound means the frame holds it; each logs its peak and largest
 * difference.
 */
import { afterEach, describe, it } from "vitest";
import { setCatalogueLensSignalTestHook } from "../src/facade/catalogue-lens-signal.js";
import { scaledTimeout } from "./helpers/test-timeout.js";
import { bound, WHOLE } from "./helpers/catalogue-anti-aliasing-bound.js";

afterEach(() => setCatalogueLensSignalTestHook(undefined));

describe("#825, #826: the fast grid with the filter's spots holds the fast bound against each offset's exact kernels, with and without the veil (whole frames)", () => {
  for (const [lensId, fNumber, distance, label] of [["pv-50-1.8", 1.8, 3, "PV 50 1.8 f/1.8"], ["pv-15-2.8-fisheye-pro", 2.8, 3, "PV 15 2.8 Fisheye f/2.8"],
    ["pv-800-9", 9, 20, "PV 800 9 f/9 at 20 m"]] as const)
    it(`whole 192 × 128 frame, ${label}, both charts`, async () => {
      await bound(lensId, fNumber, distance, 192, 1, WHOLE);
    }, scaledTimeout(100_000));

  // The frame's native rows in bands of 32 (y1 exclusive; the last band runs to the frame's last row).
  for (const [y0, y1] of [[0, 32], [32, 64], [64, 96], [96, 1 << 20]] as const)
    it(`with the box pixel aperture (2 × 2 nodes): 192 × 128, native rows ${y0} to ${y1 === 1 << 20 ? "the last" : y1 - 1}, PV 50 1.8 f/1.8, both charts`, async () => {
      await bound("pv-50-1.8", 1.8, 3, 192, 2, [{ x0: 0, y0, x1: 1 << 20, y1 }]);
    }, scaledTimeout(75_000));
});
