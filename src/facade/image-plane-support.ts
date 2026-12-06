// SPDX-License-Identifier: Apache-2.0

/**
 * The opt-in seam of the image-plane scene (2.21, #581). Its module and its lattice data (about 10 KB gzip) are not reachable
 * from `simulateCapture` or the display view by themselves: an application that prints photos calls `prepareImagePlaneScenes()`
 * (image-plane-enable.ts, a module of its own) once, which loads them with a dynamic import, so a bundle that never prints a photo
 * (and never imports that function) carries none of their bytes, not even as a lazy chunk (docs/IMAGE_PLANE.md, "Lazy loading and size").
 */

import type { ResolvedImagePlaneScene } from "./scene-radiance.js";
import type { DisplayViewGpuSetup } from "./display-view.js";
import type { resolveLayeredRequest } from "./layered-scene-setup.js";
import type { LayeredCardPrint } from "./layered-chart-preset.js";
import { ImageKernelExecutionError } from "../core/execution-error.js";

/** Internal: what the facade and the GPU display view take from the image-plane module once it is enabled. */
export interface ImagePlaneSupport {
  IMAGE_PLANE_LATTICE_VERSION: string;
  imagePlanePrint(scene: unknown, chartSize: unknown, framedWidthM: number, frameAspect: number, assume: (id: string, kind: "default", value: unknown, explanation: string) => void):
    { widthM: number; heightM: number; surroundReflectance: number; defaulted: ("heightM" | "surroundReflectance")[] };
  resolveImagePlaneScene(value: unknown, aspect: number, assume?: (id: string, kind: "default" | "model" | "derived", value: unknown, explanation: string) => void): Promise<ResolvedImagePlaneScene>;
  /** The GPU display view's image-plane module (loaded on demand by the GPU renderer). */
  loadGpuModule(): Promise<ImagePlaneGpuSupport>;
}
/** Internal: the GPU side (src/gpu/display-view-image-material-module.ts), typed loosely so that this module imports no GPU code. */
export interface ImagePlaneGpuSupport {
  createDisplayViewImageModules(runtime: unknown, probe: (signal: AbortSignal) => Promise<unknown>): { moduleFor(gpu: DisplayViewGpuSetup, signal: AbortSignal): Promise<unknown>; release(): void };
  runImagePlaneConformance(runtime: unknown, signal: AbortSignal | undefined): Promise<true | string>;
}

let support: ImagePlaneSupport | undefined;

/** Internal: the enabled image-plane module, or undefined. */
export function imagePlaneSupport(): ImagePlaneSupport | undefined {
  return support;
}
/** Internal: records the loaded module (`prepareImagePlaneScenes`, image-plane-enable.ts). */
export function setImagePlaneSupport(value: ImagePlaneSupport): void {
  support = value;
}

/**
 * The opt-in seam of layered chart scenes (2.27.0, #652), as for image-plane scenes: their code (layered-scene-setup.ts) is reachable only
 * through `prepareLayeredChartScenes()` (layered-scene-enable.ts), so a bundle that never imports that function carries none of it.
 */
let layered: { resolveLayeredRequest: typeof resolveLayeredRequest } | undefined;
/** Internal: the enabled layered-scene module, or undefined. */
export const layeredSceneSupport = (): typeof layered => layered;
/** Internal: records the loaded module (`prepareLayeredChartScenes`). */
export function setLayeredSceneSupport(value: NonNullable<typeof layered>): void {
  layered = value;
}

/** 2.30.0 (L0): the layered cards' prints (layered-chart-preset.ts), loaded beside the layered-scene module by `prepareLayeredChartScenes`. */
let cardPrint: LayeredCardPrint | undefined;
/** Internal: the loaded card prints; sampling a card's print before `prepareLayeredChartScenes` loaded them is an engine defect. */
export function layeredCardPrint(): LayeredCardPrint {
  if (!cardPrint) throw new ImageKernelExecutionError("quality-code-unavailable", "a layered card's print was sampled before prepareLayeredChartScenes() loaded it (an engine defect).");
  return cardPrint;
}
/** Internal: records the loaded card prints (`prepareLayeredChartScenes`). */
export function setLayeredCardPrint(value: LayeredCardPrint): void {
  cardPrint = value;
}
