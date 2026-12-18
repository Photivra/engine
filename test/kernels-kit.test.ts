// SPDX-License-Identifier: Apache-2.0
/**
 * #897: the kernel kit's loader and the backend decision on a path with a kernel (`loadKernels`). The kit loads in Node; without
 * `WebAssembly`, without SIMD (the module does not validate) and with compiling refused it reports the reason, and so does a kit
 * chunk that does not load; `"off"` and `setBackends({ wasm: false })` never import it; `"require"` throws each failure. The catalogue
 * kernel's memory: windows of several sizes fit its fixed memory, two users that interleave each read their own inputs, and a window over the
 * kit's share runs the JavaScript loop.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { setBackends } from "../src/index.js";
import { loadKernels } from "../src/core/backends.js";
import type { CatalogueSiteKernel, KernelKit, RadianceGroup } from "../src/kernels/kernel-kit.js";
import { createSpectralLatticeTiles, type SpectralLatticeTiles } from "../src/facade/spectral-lattice-tiles.js";
import { IRRADIANCE_SAMPLE_REFUSAL, convolveSiteKernelRuns, siteKernelRuns, type SiteKernelRuns, type SiteKernelRunsRowPattern } from "../src/optics/site-kernel-runs.js";
import { createDefocusDiscSiteKernel } from "../src/optics/defocus-disc-kernel.js";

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

  it("has one fixed 32 MiB memory that cannot grow, so no buffer is ever detached (#958)", async () => {
    const { KERNEL_MODULE_BASE64 } = await import("../src/kernels/kernel-module.js");
    const { instance } = await WebAssembly.instantiate(Uint8Array.from(atob(KERNEL_MODULE_BASE64), (c) => c.charCodeAt(0)));
    const memory = instance.exports.memory as WebAssembly.Memory, buffer = memory.buffer;
    expect(buffer.byteLength).toBe(32 * 1048576);
    expect(() => memory.grow(1)).toThrow(RangeError);
    expect(memory.buffer).toBe(buffer);
    expect(buffer.byteLength).toBe(32 * 1048576);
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

  it("gives the JavaScript loop's sums, bit for bit, through windows of several sizes in its fixed memory", async () => {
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
    // A window whose inputs exceed the kit's share (its fixed memory less the runs' part) is refused; its sites take the JavaScript loop.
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

describe("the pre-integrated site kernel (#898)", () => {
  const kit = async (): Promise<KernelKit> => (await (await freshKit()).loadKernelKit()) as KernelKit;
  /** Seeded tap weights and a tile store whose values are a function of the point and node alone. */
  const setup = (seed: number, nodes: number, radius: number, tile: number): { taps: Float64Array; tiles: SpectralLatticeTiles } => {
    let state = seed >>> 0;
    const next = (): number => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const taps = Float64Array.from({ length: (2 * radius + 1) ** 2 * nodes }, () => next() * 1e-2);
    const value = (x: number, y: number, n: number): number => Math.sin(x * 12.9898 + y * 78.233 + n * 3.1) * 43758.5453 % 1 * 300;
    const tiles = createSpectralLatticeTiles({ tile, nodes, capacityBytes: 1 << 24, fill: (_key, x0, y0, w, h, out) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let n = 0; n < nodes; n++) out[(y * w + x) * nodes + n] = value(x0 + x, y0 + y, n);
    } });
    return { taps, tiles };
  };
  /** expected-signal.ts's preintegratedSums, on the same tiles. */
  const reference = (taps: Float64Array, tiles: SpectralLatticeTiles, nodes: number, R: number, T: number, x: number, y: number): Float64Array => {
    const S = new Float64Array(nodes), size = 2 * R + 1, px0 = x - R, px1 = x + R, txA = Math.floor(px0 / T), txB = Math.floor(px1 / T);
    for (let q = y - R; q <= y + R;) {
      const ty = Math.floor(q / T), qEnd = Math.min(y + R, ty * T + T - 1);
      for (let qq = q; qq <= qEnd; qq++) {
        const rowAt = (qq - ty * T) * T, tapRow = (y - qq + R) * size + R + x;
        for (let tx = txA; tx <= txB; tx++) {
          const tile = tiles.rows(0, tx, ty, q - ty * T, qEnd - ty * T + 1), pa = Math.max(px0, tx * T), pb = Math.min(px1, tx * T + T - 1);
          for (let n = 0; n < nodes; n++) for (let p = pa, b = (rowAt + pa - tx * T) * nodes + n, k = (tapRow - pa) * nodes + n; p <= pb; p++, b += nodes, k -= nodes) S[n] = S[n]! + taps[k]! * tile[b]!;
        }
      }
      q = qEnd + 1;
    }
    return S;
  };
  const rowsOf = (tiles: SpectralLatticeTiles) => (tx: number, ty: number, r0: number, r1: number): Float64Array => tiles.rows(0, tx, ty, r0, r1);

  it("gives the JavaScript loop's sums, bit for bit: one, two and four tiles, node counts 1, 5, 7, 9 and 16, negative positions", async () => {
    const k = await kit();
    for (const [nodes, radius, tile] of [[1, 2, 16], [5, 3, 16], [7, 4, 16], [9, 7, 8], [16, 2, 16], [7, 20, 16], [3, 1, 32]] as const) {
      const { taps, tiles } = setup(nodes * 31 + radius, nodes, radius, tile), kernel = k.preintegrated(taps, nodes, radius, tile)!;
      // Sites inside one tile, across a vertical or horizontal edge (two tiles), across a corner (four), and at negative positions.
      for (const [x, y] of [[8, 8], [tile - 1, 5], [5, tile], [tile, tile], [0, 0], [-3, -tile - 1], [3 * tile + 1, 2 * tile - 2], [40, 41], [41, 40]] as const) {
        expect(same(kernel.site(x, y, rowsOf(tiles)), reference(taps, tiles, nodes, radius, tile, x, y)), `nodes ${nodes}, R ${radius}, T ${tile}, (${x}, ${y})`).toBe(true);
      }
    }
  });

  it("copies rows as they are asked for, reuses slots past its count, and re-uploads after another kernel ran", async () => {
    const k = await kit(), nodes = 6, radius = 3, tile = 16, { taps, tiles } = setup(7, nodes, radius, tile), kernel = k.preintegrated(taps, nodes, radius, tile)!;
    // Row by row down one column of tiles (each band asks for more rows of a tile already in a slot), then across 200 tiles
    // (more than the 64 slots), then back to the first tiles, now evicted.
    const sites: [number, number][] = [...Array.from({ length: 40 }, (_, y) => [5, y] as [number, number]), ...Array.from({ length: 200 }, (_, i) => [i * 16 + 8, 100] as [number, number]), [5, 0], [5, 20]];
    for (const [x, y] of sites) expect(same(kernel.site(x, y, rowsOf(tiles)), reference(taps, tiles, nodes, radius, tile, x, y)), `(${x}, ${y})`).toBe(true);
    // A catalogue kernel takes the memory (and grows it) in between: the next site uploads the taps and its tiles again.
    const d = inputs(8, 5, 3, 3, 600, 600), other = k.catalogue(5, 3 * 9 * 5);
    other.window(d.material, d.factor, d.points, d.spectra); other.pair(d.first, d.second); other.site(0, 3 * 600 + 4, 600, 3, 3);
    expect(same(kernel.site(17, 17, rowsOf(tiles)), reference(taps, tiles, nodes, radius, tile, 17, 17))).toBe(true);
    other.site(0, 3 * 600 + 4, 600, 3, 3);
    expect(same(kernel.site(18, 17, rowsOf(tiles)), reference(taps, tiles, nodes, radius, tile, 18, 17))).toBe(true);
  });

  it("is refused for tiles over 32 rows or more memory than the kit's share", async () => {
    const k = await kit();
    expect(k.preintegrated(new Float64Array(25), 1, 2, 64)).toBeUndefined();
    expect(k.preintegrated(new Float64Array(9 * 4096), 4096, 1, 32)).toBeUndefined();
  });
});

describe("the pre-integrated site kernel's slots (#898)", () => {
  it("never reuses a slot the same site reads: a tile kept since long ago and a new tile in one site", async () => {
    // Tile (0, 0) takes slot 0; 63 sites of one new tile each fill slots 1 to 63; the next site reads tile (0, 0) (in slot 0)
    // and the new tile (1, 0), which must not take slot 0. Found by the #605 GPU emulation test (band 2 of the Quality case).
    const k = (await (await freshKit()).loadKernelKit()) as KernelKit, nodes = 4, radius = 2, tile = 16;
    let state = 9;
    const next = (): number => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const taps = Float64Array.from({ length: 25 * nodes }, () => next());
    const tiles = createSpectralLatticeTiles({ tile, nodes, capacityBytes: 1 << 24, fill: (_key, x0, y0, w, h, out) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let n = 0; n < nodes; n++) out[(y * w + x) * nodes + n] = (x0 + x) * 1000 + (y0 + y) * 10 + n + 1;
    } });
    const rows = (tx: number, ty: number, r0: number, r1: number): Float64Array => tiles.rows(0, tx, ty, r0, r1);
    const kernel = k.preintegrated(taps, nodes, radius, tile)!;
    const sums = (x: number, y: number): number[] => Array.from(kernel.site(x, y, rows));
    // Another kernel, fresh for the site (its slots from 0): the same sums without reuse.
    const reference = (x: number, y: number): number[] => Array.from(k.preintegrated(taps, nodes, radius, tile)!.site(x, y, rows));
    sums(8, 8);
    for (let i = 0; i < 63; i++) sums(8, 40 + 16 * i);
    expect(sums(15, 8)).toEqual(reference(15, 8));
  });
});

describe("the radiance site kernel (#903)", () => {
  const kit = async (): Promise<KernelKit> => (await (await freshKit()).loadKernelKit()) as KernelKit;
  /** Seeded groups (kernels per channel, tap-major) with window caches of cpw × cph points from (cx0, cy0). */
  interface Groups { groups: RadianceGroup[]; taps: Float64Array[][]; caches: Float64Array[]; asked: number[]; point: (g: number, index: number) => Float64Array }
  const setup = (seed: number, nodes: number, sizes: readonly (readonly [number, number])[], cpw: number, cph: number): Groups => {
    let state = seed >>> 0;
    const next = (): number => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const groups: RadianceGroup[] = sizes.map(([w, h], g) => ({ cw: w, ch: h, minIx: g - 1, minIy: -g, cx0: -5, cy0: 3, cpw, cph }));
    const taps = sizes.map(([w, h]) => [0, 1, 2].map(() => Float64Array.from({ length: w * h * nodes }, () => next() * 1e-3)));
    const caches = sizes.map(() => Float64Array.from({ length: cpw * cph * nodes }, () => next() * 300));
    const asked: number[] = [];
    return { groups, taps, caches, asked, point: (g: number, index: number): Float64Array => { asked.push(g * 1e6 + index); return caches[g]!; } };
  };
  /** kernelSite's loop (expected-signal.ts) over the same caches. */
  const reference = (d: Groups, nodes: number, radius: number, c: number, x: number, y: number): number => {
    let sum = 0;
    d.groups.forEach((group, g) => {
      const k = d.taps[g]![c]!, i0 = x + group.minIx - radius - group.cx0, j0 = y + group.minIy - radius - group.cy0;
      for (let dy = 0, e = 0; dy < group.ch; dy++) for (let dx = 0; dx < group.cw; dx++, e += nodes) {
        const at = ((j0 + dy) * group.cpw + i0 + dx) * nodes;
        for (let n = 0; n < nodes; n++) sum += k[e + n]! * d.caches[g]![at + n]!;
      }
    });
    return sum;
  };

  it("gives the loop's sum, bit for bit, for each channel, group shape and node count, across windows", async () => {
    const k = await kit();
    const cases: [number, number, (readonly [number, number])[]][] = [[20, 3, [[8, 8], [8, 8], [8, 8], [8, 8]]], [1, 1, [[3, 3]]], [7, 2, [[5, 3], [4, 6]]], [16, 4, [[1, 1], [9, 9]]]];
    for (const [nodes, radius, sizes] of cases) {
      const d = setup(nodes * 7 + sizes.length, nodes, sizes, 40, 40), kernel = k.radiance(d.groups, nodes, radius, (g) => d.taps[g]!, d.point)!;
      for (const pass of [0, 1]) {
        // A second window over the same caches: the kit's copies are cleared and each point is asked for again, once.
        expect(kernel.window()).toBe(true);
        d.asked.length = 0;
        for (const [x, y] of [[10, 14], [12, 15], [20, 20], [10 + pass, 14]] as const) {
          for (const c of [0, 1, 2]) expect(Object.is(kernel.site(c, x, y), reference(d, nodes, radius, c, x, y)), `nodes ${nodes}, (${x}, ${y}), channel ${c}`).toBe(true);
        }
        expect(new Set(d.asked).size).toBe(d.asked.length);
      }
    }
  });

  it("copies the window again after another kernel used the memory, and is refused past the kit's share or with an empty cache", async () => {
    const k = await kit(), nodes = 5, d = setup(3, nodes, [[3, 3]], 12, 12), kernel = k.radiance(d.groups, nodes, 1, (g) => d.taps[g]!, d.point)!;
    kernel.window();
    expect(kernel.site(1, 8, 3)).toBe(reference(d, nodes, 1, 1, 8, 3));
    const e = inputs(8, 5, 3, 3, 600, 600), other = k.catalogue(5, 3 * 9 * 5);
    other.window(e.material, e.factor, e.points, e.spectra); other.pair(e.first, e.second); other.site(0, 3 * 600 + 4, 600, 3, 3);
    // The next site takes the memory back: its nine points are asked for again.
    d.asked.length = 0;
    expect(kernel.site(2, 8, 3)).toBe(reference(d, nodes, 1, 2, 8, 3));
    expect(d.asked).toHaveLength(9);
    d.groups[0]!.cpw = 1 << 15; d.groups[0]!.cph = 1 << 15;
    expect(kernel.window()).toBe(false);
    d.groups[0]!.cpw = 0;
    expect(kernel.window()).toBe(false);
    // Kernels of 3 × 2^24 values (384 MiB): refused before they are read.
    expect(k.radiance([{ cw: 1 << 12, ch: 1 << 12, minIx: 0, minIy: 0, cx0: 0, cy0: 0, cpw: 0, cph: 0 }], 1, 0, () => [], d.point)).toBeUndefined();
  });
});

describe("the disc-by-runs kernel (#903)", () => {
  const kit = async (): Promise<KernelKit> => (await (await freshKit()).loadKernelKit()) as KernelKit;
  /** A disc's runs: the geometric defocus disc of `diameter` sites, as the views build it. */
  const discRuns = (diameter: number): SiteKernelRuns => { const disc = createDefocusDiscSiteKernel(diameter)!; return siteKernelRuns(disc.weights, disc.radius); };
  /** A seeded source rectangle for a width × height output with the runs' radius. */
  const source = (seed: number, width: number, height: number, radius: number): Float64Array => {
    let state = seed >>> 0;
    return Float64Array.from({ length: (width + 2 * radius) * (height + 2 * radius) }, () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32 * 1e4);
  };
  const cfa: SiteKernelRunsRowPattern = (y) => (y % 4 === 3 ? null : { start: y % 2, step: 2 });

  it("gives the JavaScript loop's outputs, bit for bit: every column or a CFA pattern, several discs, two runs in turn", async () => {
    const k = await kit(), small = discRuns(9), large = discRuns(31);
    for (const [runs, width, height, pattern, seed] of [[small, 16, 8, undefined, 1], [large, 33, 5, cfa, 2], [small, 7, 12, cfa, 3], [large, 24, 9, undefined, 4]] as const) {
      const s = source(seed, width, height, runs.radius);
      const want = convolveSiteKernelRuns(s, width, height, runs, pattern), got = convolveSiteKernelRuns(s, width, height, runs, pattern, k);
      expect(same(got, want), `radius ${runs.radius}, ${width} × ${height}`).toBe(true);
      expect(got).not.toBe(want);
    }
  });

  it("keeps its inputs apart from a site kernel's, and leaves to the JavaScript loop a refused sample or a rectangle over its share", async () => {
    const k = await kit(), runs = discRuns(9), s = source(5, 20, 6, runs.radius), want = convolveSiteKernelRuns(s, 20, 6, runs, cfa);
    expect(same(k.runs(s, 20, 6, runs, cfa, 2 ** 100)!, want)).toBe(true);
    // A catalogue window fills the site kernels' memory between two convolutions of the same runs.
    const d = inputs(9, 5, 3, 3, 400, 400), other = k.catalogue(5, 3 * 9 * 5);
    other.window(d.material, d.factor, d.points, d.spectra); other.pair(d.first, d.second); other.site(0, 3 * 400 + 4, 400, 3, 3);
    expect(same(k.runs(s, 20, 6, runs, cfa, 2 ** 100)!, want)).toBe(true);
    const bad = s.slice(); bad[7] = Number.NaN;
    expect(k.runs(bad, 20, 6, runs, cfa, 2 ** 100)).toBeUndefined();
    expect(() => convolveSiteKernelRuns(bad, 20, 6, runs, cfa, k)).toThrow(IRRADIANCE_SAMPLE_REFUSAL);
    // 1,000 × 1,000 outputs need about 24 MB, over the runs' 4 MiB: the JavaScript loop convolves them.
    expect(k.runs(new Float64Array(0), 1000, 1000, runs, cfa, 2 ** 100)).toBeUndefined();
  });
});
