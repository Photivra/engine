// SPDX-License-Identifier: Apache-2.0
/**
 * 2.31.0 release review, the capture request (rule 12: a refusal names the caller's option and the way out). One describe per issue.
 */
import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, simulateCapture, simulateDisplayView, type SimulateCaptureOptions } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

const small: SimulateCaptureOptions = { scene: { preset: "uniform" }, output: { width: 8, height: 8 } };
/** The double `steps` units in the last place above `value` (below for a negative count). */
const ulps = (value: number, steps: number): number => {
  const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, value); view.setBigUint64(0, view.getBigUint64(0) + BigInt(steps)); return view.getFloat64(0);
};
/** The text of the refusal `attempt` rejects with, checked to be an InvalidConfigurationError. */
const refusal = async (attempt: Promise<unknown>): Promise<string> => {
  const error = await attempt.then(() => undefined, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(InvalidConfigurationError);
  return (error as Error).message;
};

describe("#915: a caller callback that throws null or undefined rejects with that value", () => {
  it("onProgress throwing null, a radiance scene's evaluate throwing undefined, and the display view", async () => {
    await expect(simulateCapture({ ...small, onProgress: () => { throw null; } })).rejects.toBeNull();
    await expect(simulateCapture({ ...small, scene: { kind: "radiance-function", sceneId: "rr-915", evaluate: () => { throw undefined; } } }))
      .rejects.toBeUndefined();
    await expect(simulateDisplayView({ ...small, scene: { kind: "radiance-function", sceneId: "rr-915", evaluate: () => { throw null; } } }, { width: 8, height: 8 }))
      .rejects.toBeNull();
  }, scaledTimeout(30_000));
});

describe("#917: a fixed ISO is one of the body's settings exactly, or refused naming exposure.iso", () => {
  const manual = (iso: number): SimulateCaptureOptions => ({ ...small, exposure: { mode: "manual", shutterSeconds: 1 / 125, iso } });
  it("ISO 1 and 32 ulp from ISO 100, 125, 200 and 25600 is refused by exposure.iso with the camera's settings; the settings themselves render", async () => {
    for (const [setting, steps] of [[100, 1], [200, -1], [100, 32], [125, 1], [25600, -1], [25600, -32]] as const) {
      const iso = ulps(setting, steps), text = await refusal(simulateCapture(manual(iso)));
      expect(text, String(iso)).toMatch(new RegExp("^exposure\\.iso " + String(iso).replace(".", "\\.") + " is not one of the camera's settings: [0-9, ]*\\b" + setting + "\\b"));
    }
    for (const iso of [100, 125, 200, 25600]) await expect(simulateCapture(manual(iso)), String(iso)).resolves.toBeDefined();
  }, scaledTimeout(30_000));
});
