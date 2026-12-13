// SPDX-License-Identifier: Apache-2.0
/**
 * 2.31.0 release review, the capture request (rule 12: a refusal names the caller's option and the way out). One describe per issue.
 */
import { describe, expect, it } from "vitest";
import { simulateCapture, simulateDisplayView, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const small: SimulateCaptureOptions = { scene: { preset: "uniform" }, output: { width: 8, height: 8 } };

describe("#915: a caller callback that throws null or undefined rejects with that value", () => {
  it("onProgress throwing null, a radiance scene's evaluate throwing undefined, and the display view", async () => {
    await expect(simulateCapture({ ...small, onProgress: () => { throw null; } })).rejects.toBeNull();
    await expect(simulateCapture({ ...small, scene: { kind: "radiance-function", sceneId: "rr-915", evaluate: () => { throw undefined; } } }))
      .rejects.toBeUndefined();
    await expect(simulateDisplayView({ ...small, scene: { kind: "radiance-function", sceneId: "rr-915", evaluate: () => { throw null; } } }, { width: 8, height: 8 }))
      .rejects.toBeNull();
  }, scaledTimeout(30_000));
});
