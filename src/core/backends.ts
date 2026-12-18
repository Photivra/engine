// SPDX-License-Identifier: Apache-2.0

/**
 * 2.32.0 (#948): the one place a developer chooses the engine's backends, WebGPU and WebAssembly, engine-wide and per call. The
 * JavaScript reference is always there and cannot be turned off.
 *
 * - Engine-wide: `setBackends({ webgpu?, wasm? })` and `getBackends()`, both `true` by default. The setting is per JavaScript realm
 *   (a Web Worker has its own, and a page's setting does not reach its workers), is read at the start of every operation, and never
 *   changes a result already computed. `setWebGpuEnabled` / `getWebGpuEnabled` (#474) are shorthands for its `webgpu` field.
 * - Per call: `backends: { webgpu?, wasm? }` (parsed by `parseBackendsOption`, src/facade/catalogue-lens-option.ts), each `"auto" | "off" | "require"` (default `"auto"`), on `simulateCapture` (and so its
 *   exports) and in `prepareDisplayView`'s options. The engine-wide setting is a veto: off, `"auto"` runs JavaScript with the reason
 *   `"disabled"` and `"require"` throws it.
 *
 * Replaces src/gpu/webgpu-switch.ts (#474), so the WebGPU switch and this setting are one state.
 */
import { InvalidConfigurationError } from "./configuration-error.js";
import { ImageKernelExecutionError } from "./execution-error.js";
import type { KernelKit } from "../kernels/kernel-kit.js";

/** The engine-wide backend setting (#948): whether this realm may use WebGPU and WebAssembly. Both `true` by default. */
export interface Backends {
  /** WebGPU, where a path has a GPU form (fast display views and the image-kernel accelerator). */
  webgpu: boolean;
  /** WebAssembly kernels, where a path has one; their bytes equal the JavaScript loop's. */
  wasm: boolean;
}

/**
 * A per-call backend choice (#948): `"auto"` (the default) uses the backend where the path has one and the engine-wide setting and
 * the runtime allow it, else the JavaScript reference with the reason in the result; `"off"` never uses it for this call; `"require"`
 * uses it or throws `ImageKernelExecutionError` with the reason (for tests, benchmarks and bug reports).
 */
export type BackendMode = "auto" | "off" | "require";

/** The per-call `backends` option (#948): the same two fields as {@link Backends}, each a {@link BackendMode}. */
export interface BackendsOption {
  /**
   * On `prepareDisplayView` the same as its `gpu` option (giving both is refused). On `simulateCapture` and the exports `"auto"` and
   * `"off"` change nothing, and `"require"` is refused: captures and exports run on the CPU.
   */
  webgpu?: BackendMode;
  /** WebAssembly kernels, on every call; `"off"` does not load the kernel kit. */
  wasm?: BackendMode;
}

/**
 * Why a call ran the JavaScript loops instead of WebAssembly (#948): `"disabled"` (`setBackends({ wasm: false })` in this realm),
 * `"off"` (the call's `backends.wasm: "off"`), `"no-kernel"` (the request took no path that has a kernel). #897, the kernel kit did
 * not load here: `"no-webassembly"` (no `WebAssembly` in this runtime), `"no-simd"` (the runtime lacks fixed-width SIMD),
 * `"compile-refused"` (compiling was refused, as by a Content Security Policy without `'wasm-unsafe-eval'`), `"kit-load-failed"`
 * (the kit's code did not load, as on a failed chunk download; the next call tries again).
 */
export type KernelFallbackReason = "disabled" | "off" | "no-kernel" | "no-webassembly" | "no-simd" | "compile-refused" | "kit-load-failed";

/** `diagnostics.kernels` of a capture or a display view (#948): the WebAssembly side of the backend choice. */
export interface KernelsDiagnostics {
  /** The call's `backends.wasm`. */
  requested: BackendMode;
  /** What ran the request's tight loops. */
  backend: "wasm-simd128" | "js";
  /** Null when WebAssembly ran; otherwise why it did not. */
  reason: KernelFallbackReason | null;
}

let state: Backends = { webgpu: true, wasm: true };

/** This realm's backend setting (#948), a copy. */
export function getBackends(): Backends {
  return { ...state };
}

/**
 * Sets this realm's backends (#948): `{ webgpu?: boolean, wasm?: boolean }`; a field left out keeps its value. Anything but an object
 * of booleans with those fields is refused with `InvalidConfigurationError`, and then nothing changes.
 */
export function setBackends(backends: Partial<Backends>): void {
  if (typeof backends !== "object" || backends === null || Array.isArray(backends)) throw new InvalidConfigurationError("setBackends expects an object { webgpu?, wasm? } of booleans.");
  for (const [key, value] of Object.entries(backends)) {
    if (key !== "webgpu" && key !== "wasm") throw new InvalidConfigurationError("setBackends input has unknown field \"" + key + "\".");
    if (typeof value !== "boolean") throw new InvalidConfigurationError("setBackends " + key + " must be a boolean.");
  }
  state = { ...state, ...backends };
}

/** Whether this realm may use WebGPU when a caller asks for it: `getBackends().webgpu` (#474, #948). */
export function getWebGpuEnabled(): boolean {
  return state.webgpu;
}

/** Turns WebGPU on (`true`, the default) or off for this realm: `setBackends({ webgpu: enabled })` (#474, #948). */
export function setWebGpuEnabled(enabled: boolean): void {
  if (typeof enabled !== "boolean") throw new InvalidConfigurationError("setWebGpuEnabled expects a boolean.");
  state = { ...state, webgpu: enabled };
}

/**
 * Internal (#948): the WebAssembly decision of a call, read once at its start, before it knows its path: `"auto"` gives the reason
 * (`"off"`, `"disabled"` or `"no-kernel"`) and `"require"` throws it; with `pending` (#897, a capture that may take a path with a
 * kernel) `"require"` throws only `"off"` and `"disabled"`, and the capture asks {@link loadKernels} on that path.
 */
export function resolveKernels(requested: BackendMode = "auto", pending = false): KernelsDiagnostics {
  const reason = requested === "off" ? "off" : state.wasm ? "no-kernel" : "disabled";
  if (requested === "require" && !(pending && reason === "no-kernel")) refuse(reason);
  return { requested, backend: "js", reason };
}

/** `backends.wasm: "require"` without WebAssembly: the reason as an {@link ImageKernelExecutionError}. */
function refuse(reason: KernelFallbackReason): never {
  throw new ImageKernelExecutionError(reason as "no-kernel", "backends { wasm: \"require\" }: " + reason + ".");
}

/**
 * Internal (#897): on a path with a kernel, the kernel kit when the call and the realm allow it and it loads here, with the
 * result's `diagnostics.kernels`; otherwise the reason, which `"require"` throws. The kit is an on-demand chunk, never imported
 * when WebAssembly is off.
 */
export async function loadKernels(requested: BackendMode = "auto"): Promise<{ kit?: KernelKit; kernels: KernelsDiagnostics }> {
  const kernels = resolveKernels(requested, true);
  if (kernels.reason !== "no-kernel") return { kernels };
  const kit = await import("../kernels/kernel-kit.js").then((m) => m.loadKernelKit(), (): "kit-load-failed" => "kit-load-failed");
  if (typeof kit !== "string") return { kit, kernels: { requested, backend: "wasm-simd128", reason: null } };
  if (requested === "require") refuse(kit);
  return { kernels: { requested, backend: "js", reason: kit } };
}
