// SPDX-License-Identifier: Apache-2.0
/**
 * #897: the kernel kit, the engine's WebAssembly kernels and their loader, an on-demand chunk (`loadKernelKit`). The module is the
 * Rust crate in src/kernels/rust (`no_std`, `core` only, no imports), built by `npm run build:kernels` into kernel-module.ts as
 * base64: the package holds no `.wasm` file and nothing is fetched. Each kernel is the exact counterpart of a JavaScript loop,
 * which stays the reference and the fallback: the same bytes either way.
 *
 * Loading needs `WebAssembly` (absent in some runtimes: `"no-webassembly"`), SIMD (a runtime without it does not validate the
 * module: `"no-simd"`) and permission to compile (a Content Security Policy without `'wasm-unsafe-eval'` refuses it:
 * `"compile-refused"`). One compile per realm; a failure is kept too, so a refused compile is not retried.
 *
 * Memory. The kit owns one module instance and its memory. A kernel's inputs are copied into the memory above the module's
 * own data (`__heap_base`), which grows as needed. Several users (two captures that interleave at their yields, the spots of
 * one capture) share it: each user keeps its inputs, and the kit copies them again when another user ran in between.
 */
import { KERNEL_MODULE_BASE64 } from "./kernel-module.js";

/** Why the kit did not load. */
export type KernelKitFailure = "no-webassembly" | "no-simd" | "compile-refused";

/** The catalogue lens's fast `site` loop for sites inside the cache window (catalogue-lens-signal.ts). */
export interface CatalogueSiteKernel {
  /**
   * The window's lattice: material indices and field factors of `points` points, and the spectra (`nodes` values each) by
   * material index. False when the window is too large for the kit's memory: its sites then take the JavaScript loop.
   */
  window(material: Int32Array, factor: Float64Array, points: number, spectra: readonly Float64Array[]): boolean;
  /** The two row-blended kernel tables of the next sites (`tableSize` values each). */
  pair(first: Float64Array, second: Float64Array): void;
  /** The sums s0 and s1 of a site: channel base, window index of tap 0, window width, kernel width and height. Read before the next call. */
  site(base: number, start: number, width: number, kernelWidth: number, kernelHeight: number): Float64Array;
}

export interface KernelKit {
  /** A catalogue `site` kernel for `nodes` spectral nodes and row tables of `tableSize` values. */
  catalogue(nodes: number, tableSize: number): CatalogueSiteKernel;
}

/** Largest share of the kit's memory one window may take, in bytes (beyond it the window's sites take the JavaScript loop). */
const KERNEL_WINDOW_BYTES = 1 << 28;
const PAGE = 65536;

interface Exports {
  memory: WebAssembly.Memory;
  __heap_base: WebAssembly.Global;
  catalogue_site(pair: number, base: number, material: number, factor: number, start: number, width: number, kernelWidth: number, kernelHeight: number,
    nodes: number, spectra: number, out: number): void;
}

let loading: Promise<KernelKit | KernelKitFailure> | undefined;

/** The kit, or why it did not load (see the module comment). */
export function loadKernelKit(): Promise<KernelKit | KernelKitFailure> {
  return loading ??= load();
}

/** The module's bytes from base64 (atob: browsers and Node; no Buffer). */
function moduleBytes(): Uint8Array<ArrayBuffer> {
  const text = atob(KERNEL_MODULE_BASE64), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

async function load(): Promise<KernelKit | KernelKitFailure> {
  if (typeof WebAssembly !== "object" || WebAssembly === null) return "no-webassembly";
  const bytes = moduleBytes();
  if (!WebAssembly.validate(bytes)) return "no-simd";
  let instance: WebAssembly.Instance;
  try { instance = (await WebAssembly.instantiate(bytes)).instance; } catch { return "compile-refused"; }
  return createKit(instance.exports as unknown as Exports);
}

/** The kit over one instance (exported for the tests, which make one from a compiled module). */
export function createKit(exports: Exports): KernelKit {
  const heap = (exports.__heap_base.value as number + 15) & ~15;
  let active: object | undefined;
  /** Bytes from the heap's start, growing the memory when it is short; the memory's current buffer. */
  const reserve = (bytes: number): ArrayBuffer => {
    const memory = exports.memory, short = heap + bytes - memory.buffer.byteLength;
    if (short > 0) memory.grow(Math.ceil(short / PAGE));
    return memory.buffer;
  };
  return {
    catalogue(nodes, tableSize): CatalogueSiteKernel {
      let material: Int32Array = new Int32Array(0), factor: Float64Array = new Float64Array(0), points = 0, spectra: readonly Float64Array[] = [], first: Float64Array = new Float64Array(0), second = first;
      // Byte offsets: the interleaved tables, then the spectra, the factors, the materials and the two sums.
      const pairAt = heap, spectraAt = pairAt + 16 * tableSize;
      let factorAt = 0, materialAt = 0, outAt = 0, out = new Float64Array(0);
      const upload = (): void => {
        const count = spectra.length;
        factorAt = spectraAt + 8 * count * nodes; materialAt = factorAt + 8 * points; outAt = (materialAt + 4 * points + 15) & ~15;
        const buffer = reserve(outAt + 16 - heap), interleaved = new Float64Array(buffer, pairAt, 2 * tableSize), flat = new Float64Array(buffer, spectraAt, count * nodes);
        for (let e = 0; e < first.length; e++) { interleaved[2 * e] = first[e]!; interleaved[2 * e + 1] = second[e]!; }
        for (let m = 0; m < count; m++) flat.set(spectra[m]!.subarray(0, nodes), m * nodes);
        new Float64Array(buffer, factorAt, points).set(factor.subarray(0, points));
        new Int32Array(buffer, materialAt, points).set(material.subarray(0, points));
        out = new Float64Array(buffer, outAt, 2);
        active = kernel;
      };
      const kernel: CatalogueSiteKernel = {
        window(m, f, n, s): boolean {
          if (16 * tableSize + 8 * s.length * nodes + 12 * n > KERNEL_WINDOW_BYTES) return false;
          material = m; factor = f; points = n; spectra = s;
          upload();
          return true;
        },
        pair(a, b): void {
          first = a; second = b;
          if (active !== kernel) { upload(); return; }
          const interleaved = new Float64Array(exports.memory.buffer, pairAt, 2 * tableSize);
          for (let e = 0; e < tableSize; e++) { interleaved[2 * e] = a[e]!; interleaved[2 * e + 1] = b[e]!; }
        },
        site(base, start, width, kernelWidth, kernelHeight): Float64Array {
          if (active !== kernel) upload();
          exports.catalogue_site(pairAt, base, materialAt, factorAt, start, width, kernelWidth, kernelHeight, nodes, spectraAt, outAt);
          return out;
        }
      };
      return kernel;
    }
  };
}
