// SPDX-License-Identifier: Apache-2.0
/**
 * #897: the kernel kit's loader and the backend decision on a path with a kernel (`loadKernels`). The kit loads in Node; without
 * `WebAssembly`, without SIMD (the module does not validate) and with compiling refused it reports the reason, and so does a kit
 * chunk that does not load; `"off"` and `setBackends({ wasm: false })` never import it; `"require"` throws each failure. The catalogue
 * kernel's memory: windows of growing size grow it, two users that interleave each read their own inputs, and a window over the
 * kit's share runs the JavaScript loop.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { setBackends } from "../src/index.js";
import { loadKernels } from "../src/core/backends.js";
import type { CatalogueSiteKernel, KernelKit } from "../src/kernels/kernel-kit.js";

afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock("../src/kernels/kernel-kit.js"); vi.resetModules(); setBackends({ wasm: true }); });

/** A fresh copy of the kit module (its loading promise is per module instance). */
const freshKit = async (): Promise<typeof import("../src/kernels/kernel-kit.js")> => { vi.resetModules(); return import("../src/kernels/kernel-kit.js"); };

/** The JavaScript loop of catalogue-lens-signal.ts for one site, on the kernel's inputs. */
function reference(first: Float64Array, second: Float64Array, base: number, material: Int32Array, factor: Float64Array, start: number, width: number,
  kw: number, kh: number, nodes: number, spectra: readonly Float64Array[]): [number, number] {
  let s0 = 0, s1 = 0;
  for (let ky = 0, k = 0; ky < kh; ky++) for (let kx = 0; kx < kw; kx++, k++) {
    const at = start + ky * width - kx, f = factor[at]!;
    if (f === 0) continue;
    const L = spectra[material[at]!]!, t = base + k * nodes;
    let w0 = 0, w1 = 0;
    for (let n = 0; n < nodes; n++) { w0 += first[t + n]! * L[n]!; w1 += second[t + n]! * L[n]!; }
    s0 += f * w0; s1 += f * w1;
  }
  return [s0, s1];
}
/** Seeded inputs (a linear congruential generator): tables, a window with zero factors, spectra. */
interface Inputs { tableSize: number; points: number; first: Float64Array; second: Float64Array; material: Int32Array; factor: Float64Array; spectra: Float64Array[] }
function inputs(seed: number, nodes: number, kw: number, kh: number, width: number, height: number): Inputs {
  let state = seed >>> 0;
  const next = (): number => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const tableSize = 3 * kw * kh * nodes, points = width * height, count = 7;
  const first = Float64Array.from({ length: tableSize }, () => next() * 1e-3), second = Float64Array.from({ length: tableSize }, () => next() * 1e-3);
  const material = Int32Array.from({ length: points }, () => Math.floor(next() * count));
  const factor = Float64Array.from({ length: points }, () => (next() < 0.2 ? 0 : next() * 2));
  const spectra = Array.from({ length: count }, () => Float64Array.from({ length: nodes }, () => next() * 300));
  return { tableSize, points, first, second, material, factor, spectra };
}
const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.from(a).every((v, i) => Object.is(v, b[i]));

describe("the kernel kit's loader (#897)", () => {
  it("loads in Node once per realm, and loadKernels reports the kernel", async () => {
    const { loadKernelKit } = await freshKit();
    const a = await loadKernelKit(), b = await loadKernelKit();
    expect(typeof a).toBe("object");
    expect(b).toBe(a);
    const loaded = await loadKernels();
    expect(loaded.kernels).toEqual({ requested: "auto", backend: "wasm-simd128", reason: null });
    expect(typeof loaded.kit!.catalogue).toBe("function");
    expect((await loadKernels("require")).kernels.backend).toBe("wasm-simd128");
  });

  it("reports no-webassembly, no-simd and compile-refused", async () => {
    vi.stubGlobal("WebAssembly", undefined);
    expect(await (await freshKit()).loadKernelKit()).toBe("no-webassembly");
    vi.unstubAllGlobals();
    vi.stubGlobal("WebAssembly", { ...WebAssembly, validate: () => false });
    expect(await (await freshKit()).loadKernelKit()).toBe("no-simd");
    vi.unstubAllGlobals();
    vi.stubGlobal("WebAssembly", { ...WebAssembly, validate: WebAssembly.validate, instantiate: () => Promise.reject(new WebAssembly.CompileError("refused")) });
    expect(await (await freshKit()).loadKernelKit()).toBe("compile-refused");
  });

  it("loadKernels: off and disabled never import the kit; a kit that does not load and each failure under require", async () => {
    const imported = vi.fn();
    vi.doMock("../src/kernels/kernel-kit.js", () => { imported(); throw new Error("chunk failed"); });
    const { loadKernels: load, setBackends: set } = await import("../src/core/backends.js");
    const { ImageKernelExecutionError: KernelError } = await import("../src/core/execution-error.js");
    expect((await load("off")).kernels).toEqual({ requested: "off", backend: "js", reason: "off" });
    set({ wasm: false });
    expect((await load("auto")).kernels).toEqual({ requested: "auto", backend: "js", reason: "disabled" });
    await expect(load("require")).rejects.toThrow("backends { wasm: \"require\" }: disabled.");
    expect(imported).not.toHaveBeenCalled();
    set({ wasm: true });
    expect((await load("auto")).kernels).toEqual({ requested: "auto", backend: "js", reason: "kit-load-failed" });
    const refused = await load("require").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(KernelError);
    expect((refused as InstanceType<typeof KernelError>).reason).toBe("kit-load-failed");
    expect(imported).toHaveBeenCalled();
  });

  it("returns a failure's reason as the kernels diagnostics", async () => {
    vi.doMock("../src/kernels/kernel-kit.js", (): object => ({ loadKernelKit: (): Promise<string> => Promise.resolve("compile-refused") }));
    const { loadKernels: load } = await import("../src/core/backends.js");
    expect(await load()).toEqual({ kernels: { requested: "auto", backend: "js", reason: "compile-refused" } });
  });
});

describe("the catalogue kernel's memory (#897)", () => {
  const kit = async (): Promise<KernelKit> => (await (await freshKit()).loadKernelKit()) as KernelKit;
  /** Every site of a window through the kernel against the reference, bit for bit. */
  const check = (kernel: CatalogueSiteKernel, d: Inputs, nodes: number, kw: number, kh: number, width: number, height: number): void => {
    kernel.pair(d.first, d.second);
    for (let y = 0; y + kh <= height; y += 3) for (let x = kw - 1; x < width; x += 5) for (const c of [0, 1, 2]) {
      const base = c * kw * kh * nodes, start = y * width + x, want = reference(d.first, d.second, base, d.material, d.factor, start, width, kw, kh, nodes, d.spectra);
      expect(same(kernel.site(base, start, width, kw, kh), want), `(${x}, ${y}) channel ${c}`).toBe(true);
    }
  };

  it("gives the JavaScript loop's sums, bit for bit, through windows that grow the memory", async () => {
    const k = await kit(), nodes = 9, kw = 7, kh = 5, kernel = k.catalogue(nodes, 3 * kw * kh * nodes);
    for (const [width, height, seed] of [[12, 9, 1], [300, 260, 2], [40, 30, 3]] as const) {
      const d = inputs(seed, nodes, kw, kh, width, height);
      expect(kernel.window(d.material, d.factor, d.points, d.spectra)).toBe(true);
      check(kernel, d, nodes, kw, kh, width, height);
    }
  });

  it("keeps two interleaved users apart, and refuses a window over its share", async () => {
    const k = await kit(), a = k.catalogue(5, 3 * 9 * 5), b = k.catalogue(11, 3 * 9 * 11);
    const da = inputs(4, 5, 3, 3, 20, 20), db = inputs(5, 11, 3, 3, 50, 40);
    a.window(da.material, da.factor, da.points, da.spectra); a.pair(da.first, da.second);
    b.window(db.material, db.factor, db.points, db.spectra);
    // a's pair is set while b holds the memory, then a reads again: a's own inputs come back.
    a.pair(da.first, da.second);
    expect(same(a.site(0, 2 * 20 + 2, 20, 3, 3), reference(da.first, da.second, 0, da.material, da.factor, 2 * 20 + 2, 20, 3, 3, 5, da.spectra))).toBe(true);
    b.pair(db.first, db.second);
    expect(same(b.site(9 * 11, 3 * 50 + 4, 50, 3, 3), reference(db.first, db.second, 9 * 11, db.material, db.factor, 3 * 50 + 4, 50, 3, 3, 11, db.spectra))).toBe(true);
    expect(same(a.site(0, 5 * 20 + 7, 20, 3, 3), reference(da.first, da.second, 0, da.material, da.factor, 5 * 20 + 7, 20, 3, 3, 5, da.spectra))).toBe(true);
    // A window whose inputs exceed the kit's share (256 MiB) is refused; its sites take the JavaScript loop.
    expect(a.window(new Int32Array(0), new Float64Array(0), 2 ** 25, [])).toBe(false);
  });

  it("produces no NaN from valid input, zero factors and zero spectra included", async () => {
    const k = await kit(), d = inputs(6, 4, 3, 3, 10, 10), kernel = k.catalogue(4, 3 * 9 * 4);
    d.factor.fill(0, 0, 50);
    d.spectra[0]!.fill(0);
    kernel.window(d.material, d.factor, d.points, d.spectra);
    kernel.pair(d.first, d.second);
    for (let x = 2; x < 10; x++) expect(Array.from(kernel.site(0, 3 * 10 + x, 10, 3, 3)).every(Number.isFinite)).toBe(true);
  });
});
