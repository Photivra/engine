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
 * Memory. The kit owns one module instance and its memory, of a fixed size (32 MiB, scripts/lib/kernel-module.mjs): growing it
 * would detach its buffer, and one detached ArrayBuffer slows every typed array access in the realm (#903). A kernel's inputs are
 * copied into the memory above the module's own data (`__heap_base`); a window that does not fit takes the JavaScript loop. Several users (two captures that interleave at their yields, the spots of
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

/** The diffraction path's pre-integrated per-tap sum of a site (`preintegratedSite`, expected-signal.ts, #898). */
export interface PreintegratedSiteKernel {
  /**
   * The `nodes` spectral sums S[n] of the site at (x, y), read before the next call. `rows(tx, ty, r0, r1)` returns tile (tx, ty)'s
   * values with rows [r0, r1) filled (the spectral lattice tile store's `rows`; a returned array's filled rows never change).
   */
  site(x: number, y: number, rows: (tx: number, ty: number, r0: number, r1: number) => Float64Array): Float64Array;
}

/**
 * A radiance scene's site through the combined kernels (`kernelSite`, expected-signal.ts, #903), for sites inside a window: the
 * kit keeps a copy of each group's window cache, taking each point the first time a site of the window reads it.
 */
export interface RadianceSiteKernel {
  /** A new window, read from the groups' caches. False when a cache is empty or they do not fit the kit's share (JavaScript then). */
  window(): boolean;
  /** Σ_t Σ_n K_c(t, n)·L(t)[n] of the site (x, y) of channel c, in the JavaScript loop's order. */
  site(c: number, x: number, y: number): number;
}

/**
 * A lattice group of expected-signal.ts as the radiance kernel reads it: its kernel's taps (cw × ch, from offset (minIx, minIy)
 * less the radius) and its window cache, cpw × cph points from lattice point (cx0, cy0).
 */
export interface RadianceGroup { cw: number; ch: number; minIx: number; minIy: number; cx0: number; cy0: number; cpw: number; cph: number }

/** The runs of a disc as `convolveSiteKernelRuns` reads them (site-kernel-runs.ts). */
export interface KernelRuns {
  radius: number; groupWeights: Float64Array; runStart: Int32Array; runV: Int32Array; runU0: Int32Array; runU1: Int32Array;
  tapV: Int32Array; tapU: Int32Array; tapW: Float64Array;
}

export interface KernelKit {
  /** A catalogue `site` kernel for `nodes` spectral nodes and row tables of `tableSize` values. */
  catalogue(nodes: number, tableSize: number): CatalogueSiteKernel;
  /**
   * A pre-integrated site kernel over the per-node tap weights `taps` ((2·radius + 1)² taps of `nodes` values) and tiles of
   * `tile` × `tile` points; undefined when its tiles and taps do not fit the kit's share of memory or a tile has more than 32 rows
   * (the site then takes the JavaScript loop).
   */
  preintegrated(taps: Float64Array, nodes: number, radius: number, tile: number): PreintegratedSiteKernel | undefined;
  /**
   * A radiance site kernel over the groups, kernels of radius `radius`: `taps(g)` gives group g's kernels per channel (tap-major,
   * `nodes` values a tap), and `point(g, index)` group g's cache with point `index` filled, called for each point the kit does
   * not hold yet. Undefined when the kernels do not fit the kit's share of memory.
   */
  radiance(groups: readonly RadianceGroup[], nodes: number, radius: number, taps: (g: number) => readonly Float64Array[], point: (g: number, index: number) => Float64Array): RadianceSiteKernel | undefined;
  /**
   * `convolveSiteKernelRuns` (#903): the source rectangle convolved with the runs, outputs of each row from `rows(y)` (null: none),
   * a new array. Undefined when a sample is not within [0, `maximum`] or the rectangle does not fit the runs' share of memory (the
   * JavaScript loop then refuses the sample or convolves it).
   */
  runs(source: Float64Array, width: number, height: number, runs: KernelRuns, rows: (y: number) => { start: number; step: number } | null, maximum: number): Float64Array | undefined;
  /**
   * #902: `finishDisplayViewPixel` (display-view-speed-gpu.ts) for `count` consecutive display pixels of a GPU render: pixel i's
   * nine moments at `moments[first + i·stride]`, its Σ(w/A)² as `column[i]·row/area2`, its view index `index + i`. Writes the codes to
   * `samples`, the moments' means to `expected` and the noise standard deviations to `noise`, at `out + 3i`. False, having written
   * nothing, when the pixels do not fit the kit's share of memory or the seed or an index is not a uint32 (the JavaScript loop then
   * finishes them).
   */
  finish(moments: ArrayLike<number>, first: number, stride: number, count: number, column: ArrayLike<number>, row: number, area2: number, seed: number, index: number,
    step: number, maximum: number, samples: Uint8Array | Uint16Array, expected: Float64Array, noise: Float64Array, out: number): boolean;
}


/**
 * The module's exports as the kit uses them. The memory and `__heap_base` are typed by the members the kit reads, not by the
 * namespace's Memory and Global types: `createKit` is exported, so this type reaches the published declarations, which must
 * type-check with lib es2022 alone, where that namespace does not exist (#960, `npm run release:consumer-check`).
 */
interface Exports {
  memory: { readonly buffer: ArrayBuffer };
  __heap_base: { readonly value: unknown };
  catalogue_site(pair: number, base: number, material: number, factor: number, start: number, width: number, kernelWidth: number, kernelHeight: number,
    nodes: number, spectra: number, out: number): void;
  preintegrated_site(taps: number, nodes: number, radius: number, x: number, y: number, tile: number, slots: number, columns: number, sums: number): void;
  radiance_site(taps: number, groups: number, count: number, nodes: number): number;
  runs_convolve(source: number, width: number, height: number, radius: number, groups: number, runs: number, taps: number, ints: number, floats: number,
    pattern: number, prefix: number, group: number, out: number, maximum: number): number;
  finish_pixels(moments: number, stride: number, count: number, column: number, row: number, area2: number, seed: number, index: number, step: number,
    maximum: number, samples: number, noise: number): void;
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

/** Bytes of the kit's memory the runs kernel keeps for itself, at its top. */
const RUNS_BYTES = 4 << 20;

/** The kit over one instance (exported for the tests, which make one from a compiled module). */
export function createKit(exports: Exports): KernelKit {
  const heap = (exports.__heap_base.value as number + 15) & ~15;
  let active: object | undefined;
  // The kit's share of the memory, in bytes from the heap's start (beyond it a window's sites take the JavaScript loop).
  // The runs kernel keeps its inputs in the top RUNS_BYTES (`runsAt`), apart from the site kernels', so a lattice's in-focus sites and
  // its disc, which run in turn, do not copy each other's inputs out; `runsOf` is the runs it holds.
  const memoryBuffer = exports.memory.buffer, runsAt = memoryBuffer.byteLength - RUNS_BYTES, KERNEL_WINDOW_BYTES = runsAt - heap;
  const f64 = new Float64Array(memoryBuffer), i32 = new Int32Array(memoryBuffer);
  let runsOf: KernelRuns | undefined;

  return {
    catalogue(nodes, tableSize): CatalogueSiteKernel {
      let material: Int32Array = new Int32Array(0), factor: Float64Array = new Float64Array(0), points = 0, spectra: readonly Float64Array[] = [], first: Float64Array = new Float64Array(0), second = first;
      // Byte offsets: the interleaved tables, then the spectra, the factors, the materials and the two sums.
      const pairAt = heap, spectraAt = pairAt + 16 * tableSize;
      let factorAt = 0, materialAt = 0, outAt = 0, out = new Float64Array(0);
      const upload = (): void => {
        const count = spectra.length;
        factorAt = spectraAt + 8 * count * nodes; materialAt = factorAt + 8 * points; outAt = (materialAt + 4 * points + 15) & ~15;
        const buffer = memoryBuffer, interleaved = new Float64Array(buffer, pairAt, 2 * tableSize), flat = new Float64Array(buffer, spectraAt, count * nodes);
        for (let e = 0; e < first.length; e++) { interleaved[2 * e] = first[e]!; interleaved[2 * e + 1] = second[e]!; }
        for (let m = 0; m < count; m++) flat.set(spectra[m]!.subarray(0, nodes), m * nodes);
        new Float64Array(buffer, factorAt, points).set(factor.subarray(0, points));
        new Int32Array(buffer, materialAt, points).set(material.subarray(0, points));
        out = new Float64Array(buffer, outAt, 2);
        active = kernel;
      };
      const kernel: CatalogueSiteKernel = {
        window(m, f, n, s): boolean {
          if (((spectraAt + 8 * s.length * nodes + 12 * n + 15) & ~15) + 16 - heap > KERNEL_WINDOW_BYTES) return false;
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
    },
    preintegrated(taps, nodes, radius, tile): PreintegratedSiteKernel | undefined {
      // The tiles one site reads, and four times as many slots (at least 64): a site's tiles are never evicted while it reads them.
      const span = Math.ceil(2 * radius / tile) + 1, reads = span * span, slots = Math.max(64, 4 * reads), tileValues = tile * tile * nodes;
      // Byte offsets: the taps, the sums, the site's slot table, then the slots.
      const tapsAt = heap, sumsAt = (tapsAt + 8 * taps.length + 15) & ~15, tableAt = (sumsAt + 8 * nodes + 15) & ~15, slotsAt = (tableAt + 4 * reads + 15) & ~15;
      const bytes = slotsAt + 8 * slots * tileValues - heap;
      if (tile > 32 || bytes > KERNEL_WINDOW_BYTES) return undefined;
      // The tile each slot holds and its rows copied so far (bit r: row r), by slot; the slot of each tile; the next slot to reuse.
      // A slot's last site (`stamp`): the next slot to reuse skips the current site's, so a tile the site reads stays (#898: a tile
      // kept since long ago, met again with a new one, took the round's next slot and lost its values to it).
      const slotTile: (Float64Array | undefined)[] = [], slotRows = new Uint32Array(slots), slotSite = new Float64Array(slots), slotOf = new Map<Float64Array, number>();
      let stamp = 0, next = 0, buffer: ArrayBuffer | undefined, sums = new Float64Array(0), table = new Uint32Array(0);
      const upload = (): void => {
        buffer = memoryBuffer;
        new Float64Array(buffer, tapsAt, taps.length).set(taps);
        sums = new Float64Array(buffer, sumsAt, nodes); table = new Uint32Array(buffer, tableAt, reads);
        slotOf.clear(); slotTile.length = 0; slotRows.fill(0); slotSite.fill(0);
        active = kernel;
      };
      /** The byte offset of a slot holding rows [r0, r1) of `values`, copying the rows it lacks. */
      const slotFor = (values: Float64Array, r0: number, r1: number): number => {
        let slot = slotOf.get(values);
        if (slot === undefined) {
          while (slotSite[next] === stamp) next = (next + 1) % slots;
          slot = next; next = (next + 1) % slots;
          const old = slotTile[slot];
          if (old) slotOf.delete(old);
          slotTile[slot] = values; slotRows[slot] = 0; slotOf.set(values, slot);
        }
        const want = (r1 === 32 ? 0xffffffff : (1 << r1) - 1) & ~((1 << r0) - 1), missing = (want & ~slotRows[slot]!) >>> 0;
        if (missing !== 0) {
          // Rows lowest to highest missing: all inside [r0, r1), so filled; a row copied again holds the same values.
          const first = 31 - Math.clz32(missing & -missing), last = 31 - Math.clz32(missing), stride = tile * nodes;
          new Float64Array(buffer!, slotsAt + 8 * slot * tileValues + 8 * first * stride, (last + 1 - first) * stride).set(values.subarray(first * stride, (last + 1) * stride));
          slotRows[slot] = slotRows[slot]! | missing;
        }
        slotSite[slot] = stamp;
        return slotsAt + 8 * slot * tileValues;
      };
      const kernel: PreintegratedSiteKernel = {
        site(x, y, rows): Float64Array {
          if (active !== kernel) upload();
          stamp++;
          const px0 = x - radius, txA = Math.floor(px0 / tile), txB = Math.floor((x + radius) / tile), tyA = Math.floor((y - radius) / tile), columns = txB - txA + 1;
          for (let q = y - radius; q <= y + radius;) {
            const ty = Math.floor(q / tile), qEnd = Math.min(y + radius, ty * tile + tile - 1), r0 = q - ty * tile, r1 = qEnd - ty * tile + 1;
            for (let tx = txA; tx <= txB; tx++) table[(ty - tyA) * columns + tx - txA] = slotFor(rows(tx, ty, r0, r1), r0, r1);
            q = qEnd + 1;
          }
          exports.preintegrated_site(tapsAt, nodes, radius, x, y, tile, tableAt, columns, sumsAt);
          return sums;
        }
      };
      return kernel;
    },
    radiance(groups, nodes, radius, taps, point): RadianceSiteKernel | undefined {
      // Byte offsets: the three channels' taps (each the groups' in turn), the group table (six values a group), then each group's
      // cache copy (`window`).
      const count = groups.length, tapValues = groups.reduce((n, group) => n + group.cw * group.ch * nodes, 0);
      const tapsAt = heap, tableAt = tapsAt + 24 * tapValues, cachesAt = (tableAt + 24 * count + 15) & ~15;
      if (cachesAt - heap > KERNEL_WINDOW_BYTES) return undefined;
      const bases: number[] = [];
      let points = 0, present = new Uint8Array(0), buffer: ArrayBuffer | undefined, values = new Float64Array(0), table = new Uint32Array(0), stale = true;
      const upload = (): void => {
        buffer = memoryBuffer;
        values = new Float64Array(buffer); table = new Uint32Array(buffer, tableAt, 6 * count);
        let at = tapsAt / 8;
        for (let c = 0; c < 3; c++) for (let g = 0; g < count; g++) { const k = taps(g)[c]!; values.set(k, at); at += k.length; }
        groups.forEach((group, g) => table.set([cachesAt + 8 * bases[g]! * nodes, group.cpw, group.cw, group.ch], 6 * g));
        present.fill(0, 0, points);
        active = kernel; stale = false;
      };
      const kernel: RadianceSiteKernel = {
        window(): boolean {
          points = 0;
          groups.forEach((group, g) => { bases[g] = points; points += group.cpw * group.cph; });
          if (groups.some((group) => group.cpw === 0) || cachesAt + 8 * points * nodes - heap > KERNEL_WINDOW_BYTES) return false;
          if (present.length < points) present = new Uint8Array(points);
          stale = true;
          return true;
        },
        site(c, x, y): number {
          if (stale || active !== kernel) upload();
          groups.forEach((group, g) => {
            const i0 = x + group.minIx - radius - group.cx0, j0 = y + group.minIy - radius - group.cy0, base = bases[g]!;
            table[6 * g + 4] = i0; table[6 * g + 5] = j0;
            for (let dy = 0; dy < group.ch; dy++) for (let dx = 0, index = (j0 + dy) * group.cpw + i0; dx < group.cw; dx++, index++) {
              if (present[base + index] === 1) continue;
              values.set(point(g, index).subarray(index * nodes, (index + 1) * nodes), cachesAt / 8 + (base + index) * nodes);
              present[base + index] = 1;
            }
          });
          return exports.radiance_site(tapsAt + 8 * c * tapValues, tableAt, count, nodes);
        }
      };
      return kernel;
    },
    runs(source, width, height, runs, rows, maximum): Float64Array | undefined {
      const R = runs.radius, sw = width + 2 * R, sh = height + 2 * R, groups = runs.groupWeights.length, count = runs.runV.length, taps = runs.tapW.length;
      // Byte offsets from runsAt: the weights, the run and tap offsets (kept while the same runs run in turn), then the call's row
      // pattern, source, prefix sums, group sums and outputs.
      const floatsAt = runsAt, intsAt = floatsAt + 8 * (groups + taps), patternAt = (intsAt + 4 * (groups + 1 + 3 * count + 2 * taps) + 7) & ~7;
      const sourceAt = patternAt + 8 * height, prefixAt = sourceAt + 8 * sw * sh, groupAt = prefixAt + 8 * (sw + 1) * sh, outAt = groupAt + 8 * width;
      if (outAt + 8 * width * height > memoryBuffer.byteLength) return undefined;
      if (runsOf !== runs) {
        f64.set(runs.groupWeights, floatsAt / 8); f64.set(runs.tapW, floatsAt / 8 + groups);
        let at = intsAt / 4;
        for (const part of [runs.runStart, runs.runV, runs.runU0, runs.runU1, runs.tapV, runs.tapU]) { i32.set(part, at); at += part.length; }
        runsOf = runs;
      }
      for (let y = 0, p = patternAt / 4; y < height; y++) { const row = rows(y); i32[p + 2 * y] = row ? row.start : 0; i32[p + 2 * y + 1] = row ? row.step : 0; }
      f64.set(source, sourceAt / 8);
      if (exports.runs_convolve(sourceAt, width, height, R, groups, count, taps, intsAt, floatsAt, patternAt, prefixAt, groupAt, outAt, maximum) !== 0) return undefined;
      return f64.slice(outAt / 8, outAt / 8 + width * height);
    },
    finish(moments, first, stride, count, column, row, area2, seed, index, step, maximum, samples, expected, noise, out): boolean {
      // Byte offsets from the heap: the moments (nine a pixel), the column sums, the noise deviations, then the codes. It overwrites
      // what a site kernel keeps there, so the next site kernel uploads again.
      const momentsAt = heap, columnAt = momentsAt + 72 * count, noiseAt = columnAt + 8 * count, samplesAt = noiseAt + 24 * count;
      if (samplesAt + 6 * count - heap > KERNEL_WINDOW_BYTES || !(seed >= 0 && seed <= 0xffffffff && Number.isInteger(seed)) ||
        !(index >= 0 && index + count - 1 <= 0xffffffff && Number.isInteger(index))) return false;
      active = undefined;
      for (let i = 0, m = momentsAt / 8; i < count; i++) for (let k = 0, o = first + i * stride; k < 9; k++) f64[m++] = moments[o + k]!;
      for (let i = 0; i < count; i++) f64[columnAt / 8 + i] = column[i]!;
      exports.finish_pixels(momentsAt, 9, count, columnAt, row, area2, seed, index, step, maximum, samplesAt, noiseAt);
      const codes = new Uint16Array(memoryBuffer, samplesAt, 3 * count);
      samples.set(codes, out); noise.set(f64.subarray(noiseAt / 8, noiseAt / 8 + 3 * count), out);
      for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) expected[out + 3 * i + c] = moments[first + i * stride + c]!;
      return true;
    }
  };
}
