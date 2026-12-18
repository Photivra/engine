// SPDX-License-Identifier: Apache-2.0

/**
 * The image-kernel backends' error class and its reasons (2.22.0: kept outside src/gpu/ so that the CPU's on-demand code loader,
 * src/facade/on-demand-kits.ts, can report `quality-code-unavailable` without bringing GPU code into a bundle's first load;
 * re-exported unchanged from src/gpu/image-kernel-execution.ts and the package root).
 */

/** Why a requested `webgpu-f32` backend ran the CPU reference instead. `webgpu-disabled`: `setWebGpuEnabled(false)` in this realm. */
export type ImageKernelFallbackReason = "webgpu-unavailable" | "webgpu-disabled" | "adapter-unavailable" | "device-request-failed" |
  "insufficient-limits" | "unsupported-platform-endianness";

/**
 * Failure classes reported by {@link ImageKernelExecutionError}. `conformance-failed` (#481): a device failed the display view's
 * run-time self-check with `gpu: "require"`. `quality-code-unavailable` (2.22.0, #594): on-demand full-quality code could not be
 * loaded (for example a failed chunk download); `prepareQualityPaths()` rejects with it, a display-view render with `gpu: "require"`
 * fails with it (with `gpu: "auto"` it runs the CPU reference), and a CPU request whose full-quality or opt-in code does not load
 * fails with it (nothing is remembered: the next request tries again). 2.32.0 (#948): `disabled` and `no-kernel`, a call's
 * `backends.wasm: "require"` when WebAssembly is switched off in the realm or the request takes no path with a kernel; #897: and
 * when the kernel kit does not load here (`no-webassembly`, `no-simd`, `compile-refused`, `kit-load-failed`).
 */
export type ImageKernelFailureReason = ImageKernelFallbackReason | "device-lost" | "out-of-memory" | "gpu-validation" |
  "aborted" | "disposed" | "busy" | "unsupported-on-backend" | "unsupported-float32-domain" | "indeterminate-float32-classification" | "conformance-failed" |
  "quality-code-unavailable" | "disabled" | "no-kernel" | "no-webassembly" | "no-simd" | "compile-refused" | "kit-load-failed";

/** Domain error for getting and running a backend. Input validation still throws the engine's existing errors. */
export class ImageKernelExecutionError extends Error {
  readonly code = "IMAGE_KERNEL_EXECUTION";
  readonly reason: ImageKernelFailureReason;

  constructor(reason: ImageKernelFailureReason, message: string) {
    super(message);
    this.name = "ImageKernelExecutionError";
    this.reason = reason;
  }
}

