// SPDX-License-Identifier: Apache-2.0

/**
 * `prepareLayeredChartScenes()` (2.27.0, #652), in a module of its own: the dynamic imports below are the only references to the
 * layered-scene code, so a bundler includes it (as lazy chunks) only in bundles that import this function. 2.30.0 (L0): the preset
 * and the cards' prints (layered-chart-preset.ts) are a second chunk, loaded beside the first. 2.31.0 (#844): each loader keeps only
 * the exports read here (`resolveLayeredRequest`; `layeredCardOverlay` and five texts: `layeredLayersText`, the `scene.layers` text, `layeredExpectedSignalText`,
 * `layeredDefocusText`, `layeredFastCatsEyeText` and `layeredShapedKernelText`), so a bundler leaves the rest of each module (the preset's
 * own functions among them) out of the chunks this function loads; a bundle that imports those root exports carries them itself.
 */

import { layeredSceneSupport, setLayeredCardPrint, setLayeredSceneSupport } from "./image-plane-support.js";
import { kitLoader } from "./on-demand-kits.js";

/**
 * 2.27.0 (#652): enables `{ kind: "layered-chart" }` scenes (docs/LAYERED_SCENES.md) in this JavaScript realm by loading their
 * code (lazy chunks). Call it once, in the worker that captures, before the first request with such a scene;
 * later calls resolve at once. A request with a layered scene before it fails with a message saying so.
 */
export async function prepareLayeredChartScenes(): Promise<void> {
  // #730 facade-18: a failed load is ImageKernelExecutionError "quality-code-unavailable", as for the kits.
  if (layeredSceneSupport()) return;
  const [setup, print] = await Promise.all([
    kitLoader("layered scene", () => import("./layered-scene-setup.js").then(({ resolveLayeredRequest }) => ({ resolveLayeredRequest }))).load(),
    kitLoader("layered scene", () => import("./layered-chart-preset.js").then(({ layeredCardOverlay, layeredLayersText, layeredExpectedSignalText, layeredDefocusText, layeredFastCatsEyeText,
      layeredShapedKernelText }) => [layeredCardOverlay, layeredLayersText, layeredExpectedSignalText, layeredDefocusText, layeredFastCatsEyeText, layeredShapedKernelText] as const)).load()]);
  setLayeredCardPrint(print);
  setLayeredSceneSupport(setup);
}
