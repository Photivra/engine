# core/backends.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## BackendMode

A per-call backend choice (#948): `"auto"` (the default) uses the backend where the path has one and the engine-wide setting and
the runtime allow it, else the JavaScript reference with the reason in the result; `"off"` never uses it for this call; `"require"`
uses it or throws `ImageKernelExecutionError` with the reason (for tests, benchmarks and bug reports).

```ts
export type BackendMode = "auto" | "off" | "require";
```

## Backends

The engine-wide backend setting (#948): whether this realm may use WebGPU and WebAssembly. Both `true` by default.

```ts
export interface Backends {
  /** WebGPU, where a path has a GPU form (fast display views and the image-kernel accelerator). */
  webgpu: boolean;
  /** WebAssembly kernels, where a path has one; their bytes equal the JavaScript loop's. */
  wasm: boolean;
}
```

## BackendsOption

The per-call `backends` option (#948): the same two fields as {@link Backends}, each a {@link BackendMode}.

```ts
export interface BackendsOption {
  /**
   * On `prepareDisplayView` the same as its `gpu` option (giving both is refused). On `simulateCapture` and the exports `"auto"` and
   * `"off"` change nothing, and `"require"` is refused: captures and exports run on the CPU.
   */
  webgpu?: BackendMode;
  /** WebAssembly kernels, on every call; `"off"` does not load the kernel kit. */
  wasm?: BackendMode;
}
```

## getBackends

This realm's backend setting (#948), a copy.

```ts
export function getBackends(): Backends;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## getWebGpuEnabled

Whether this realm may use WebGPU when a caller asks for it: `getBackends().webgpu` (#474, #948).

```ts
export function getWebGpuEnabled(): boolean;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## KernelFallbackReason

Why a call ran the JavaScript loops instead of WebAssembly (#948): `"disabled"` (`setBackends({ wasm: false })` in this realm),
`"off"` (the call's `backends.wasm: "off"`), `"no-kernel"` (the request took no path that has a kernel). #897, the kernel kit did
not load here: `"no-webassembly"` (no `WebAssembly` in this runtime), `"no-simd"` (the runtime lacks fixed-width SIMD),
`"compile-refused"` (compiling was refused, as by a Content Security Policy without `'wasm-unsafe-eval'`), `"kit-load-failed"`
(the kit's code did not load, as on a failed chunk download; the next call tries again).

```ts
export type KernelFallbackReason = "disabled" | "off" | "no-kernel" | "no-webassembly" | "no-simd" | "compile-refused" | "kit-load-failed";
```

## KernelsDiagnostics

`diagnostics.kernels` of a capture or a display view (#948): the WebAssembly side of the backend choice.

```ts
export interface KernelsDiagnostics {
  /** The call's `backends.wasm`. */
  requested: BackendMode;
  /** What ran the request's tight loops. */
  backend: "wasm-simd128" | "js";
  /** Null when WebAssembly ran; otherwise why it did not. */
  reason: KernelFallbackReason | null;
}
```

## setBackends

Sets this realm's backends (#948): `{ webgpu?: boolean, wasm?: boolean }`; a field left out keeps its value. Anything but an object
of booleans with those fields is refused with `InvalidConfigurationError`, and then nothing changes.

```ts
export function setBackends(backends: Partial<Backends>): void;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## setWebGpuEnabled

Turns WebGPU on (`true`, the default) or off for this realm: `setBackends({ webgpu: enabled })` (#474, #948).

```ts
export function setWebGpuEnabled(enabled: boolean): void;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.
