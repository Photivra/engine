// SPDX-License-Identifier: Apache-2.0
//! The engine's WebAssembly kernels (#897). `no_std`, `core` only, no imports: every kernel reads and writes the module's own
//! memory at offsets the JavaScript loader gives (pointers and lengths), and each one is the exact counterpart of a JavaScript
//! loop in the engine, which stays the reference: the same operations on the same operands in the same order, so the same bits.
//! WebAssembly has no fused multiply-add outside relaxed SIMD (not used) and Rust does not reorder floating-point sums, so each
//! SIMD lane is the JavaScript loop's own sequence of IEEE 754 multiplications and additions.
#![no_std]

mod finish;

use core::arch::wasm32::{f64x2_add, f64x2_mul, f64x2_splat, v128, v128_load, v128_store};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

/// The catalogue lens's fast `site` loop (catalogue-lens-signal.ts) for a site inside the cache window: the taps' expected
/// electrons against the two row-blended kernels at once, one per SIMD lane.
///
/// * `pair`: the two row tables interleaved, `pair[2e]` the first table's entry e and `pair[2e + 1]` the second's.
/// * `base`: the site's channel base in the tables, c·taps·nodes.
/// * `material`, `factor`: the window's lattice material indices and field factors; `start` the window index of tap 0
///   (row y − cy, column x + cx), `width` the window's width. Tap (ky, kx) reads index start + ky·width − kx.
/// * `spectra`: every material's and mixed point's spectrum, `nodes` values each, by material index.
/// * `out`: the two sums s0 and s1.
///
/// For each tap with a non-zero factor f: w = Σ_n table(k, n)·L_m(n) from w = 0, then s += f·w; the JavaScript loop's order.
///
/// # Safety
/// Every pointer and length must lie inside the module's memory, as the loader lays them out.
#[no_mangle]
pub unsafe extern "C" fn catalogue_site(
    pair: *const f64,
    base: usize,
    material: *const i32,
    factor: *const f64,
    start: usize,
    width: usize,
    kernel_width: usize,
    kernel_height: usize,
    nodes: usize,
    spectra: *const f64,
    out: *mut f64,
) {
    let mut s: v128 = f64x2_splat(0.0);
    let mut k = 0usize;
    for ky in 0..kernel_height {
        let row = start + ky * width;
        for kx in 0..kernel_width {
            let at = row - kx;
            let f = *factor.add(at);
            if f != 0.0 {
                let spectrum = spectra.add(*material.add(at) as usize * nodes);
                let table = pair.add(2 * (base + k * nodes));
                let mut w: v128 = f64x2_splat(0.0);
                for n in 0..nodes {
                    w = f64x2_add(w, f64x2_mul(v128_load(table.add(2 * n) as *const v128), f64x2_splat(*spectrum.add(n))));
                }
                s = f64x2_add(s, f64x2_mul(f64x2_splat(f), w));
            }
            k += 1;
        }
    }
    v128_store(out as *mut v128, s);
}

/// The diffraction path's pre-integrated per-tap sum of one site (`preintegratedSite`, expected-signal.ts, #898): the spectral sums
/// S[n] = Σ_t K_n(t)·B(x − t)[n] over the (2R + 1)² taps, with B in fixed spectral lattice tiles of `tile` × `tile` points.
///
/// * `taps`: the per-node tap weights K, `size`² taps of `nodes` values, size = 2R + 1; tap (tu, tv) at (tv·size + tu)·nodes.
/// * `slots`: the byte offset of each tile's values in the module's memory, for the tiles the site reads, row-major from tile
///   (⌊(x − R)/tile⌋, ⌊(y − R)/tile⌋), `columns` tiles a row. A tile's values are row-major, point by point, node by node.
/// * `sums`: the `nodes` sums, written.
///
/// The JavaScript loop's order: rows of positions top to bottom, tiles left to right, and for each node the taps of a row's
/// segment from left to right, each S[n] + K·B in turn from S[n] = 0. Two nodes a lane pair, four at a time.
///
/// # Safety
/// Every pointer and offset must lie inside the module's memory, as the loader lays them out; `x − R`, `y − R` and the tiles they
/// reach must be the loader's.
#[no_mangle]
pub unsafe extern "C" fn preintegrated_site(
    taps: *const f64,
    nodes: usize,
    radius: i32,
    x: i32,
    y: i32,
    tile: i32,
    slots: *const u32,
    columns: usize,
    sums: *mut f64,
) {
    for n in 0..nodes {
        *sums.add(n) = 0.0;
    }
    let size = (2 * radius + 1) as usize;
    let (px0, px1) = (x - radius, x + radius);
    let (tx_a, tx_b, ty_a) = (px0.div_euclid(tile), px1.div_euclid(tile), (y - radius).div_euclid(tile));
    let mut q = y - radius;
    while q <= y + radius {
        let ty = q.div_euclid(tile);
        let q_end = core::cmp::min(y + radius, ty * tile + tile - 1);
        for qq in q..=q_end {
            let row_at = ((qq - ty * tile) * tile) as isize;
            let tap_row = ((y - qq + radius) as usize * size) as isize + radius as isize + x as isize;
            for tx in tx_a..=tx_b {
                let values = *slots.add((ty - ty_a) as usize * columns + (tx - tx_a) as usize) as usize as *const f64;
                let pa = core::cmp::max(px0, tx * tile);
                let pb = core::cmp::min(px1, tx * tile + tile - 1);
                let count = (pb - pa + 1) as usize;
                let b0 = (row_at + (pa - tx * tile) as isize) as usize * nodes;
                let k0 = (tap_row - pa as isize) as usize * nodes;
                let mut n = 0usize;
                while n + 4 <= nodes {
                    let mut s0 = v128_load(sums.add(n) as *const v128);
                    let mut s1 = v128_load(sums.add(n + 2) as *const v128);
                    let (mut b, mut k) = (values.add(b0 + n), taps.add(k0 + n));
                    for _ in 0..count {
                        s0 = f64x2_add(s0, f64x2_mul(v128_load(k as *const v128), v128_load(b as *const v128)));
                        s1 = f64x2_add(s1, f64x2_mul(v128_load(k.add(2) as *const v128), v128_load(b.add(2) as *const v128)));
                        b = b.add(nodes);
                        k = k.wrapping_sub(nodes);
                    }
                    v128_store(sums.add(n) as *mut v128, s0);
                    v128_store(sums.add(n + 2) as *mut v128, s1);
                    n += 4;
                }
                while n < nodes {
                    let mut s = *sums.add(n);
                    let (mut b, mut k) = (values.add(b0 + n), taps.add(k0 + n));
                    for _ in 0..count {
                        s += *k * *b;
                        b = b.add(nodes);
                        k = k.wrapping_sub(nodes);
                    }
                    *sums.add(n) = s;
                    n += 1;
                }
            }
        }
        q = q_end + 1;
    }
}

/// A radiance scene's site through the combined kernels (`kernelSite`, expected-signal.ts, #903): Σ_t Σ_n K_c(t, n)·L(t)[n], with
/// L(t) the spectral radiance of tap t's lattice point read from its group's window cache, every group's taps in turn.
///
/// * `taps`: the channel's kernels, the groups' taps in order (row by row within a group), `nodes` values each.
/// * `groups`: per group six values: the byte offset of its cache (row-major, `cpw` points a row, `nodes` values each), `cpw`,
///   the kernel's width and height, and the cache column and row of the site's first tap.
///
/// The JavaScript loop's order: one accumulator from 0, taps in order, nodes in order, each sum + K·L in turn (no SIMD: a vector
/// sum would add in another order and change the bits).
///
/// # Safety
/// Every pointer and offset must lie inside the module's memory, as the loader lays them out.
#[no_mangle]
pub unsafe extern "C" fn radiance_site(taps: *const f64, groups: *const u32, count: usize, nodes: usize) -> f64 {
    let mut sum = 0.0f64;
    let mut k = taps;
    for g in 0..count {
        let e = groups.add(6 * g);
        let cache = *e as usize as *const f64;
        let (cpw, width, height, column, row) = (*e.add(1) as usize, *e.add(2) as usize, *e.add(3) as usize, *e.add(4) as usize, *e.add(5) as usize);
        for dy in 0..height {
            let mut source = cache.add(((row + dy) * cpw + column) * nodes);
            for _ in 0..width {
                for n in 0..nodes {
                    sum += *k.add(n) * *source.add(n);
                }
                k = k.add(nodes);
                source = source.add(nodes);
            }
        }
    }
    sum
}

/// The convolution of a source rectangle with a disc as runs (`convolveSiteKernelRuns`, site-kernel-runs.ts, #903): out(x, y) =
/// Σ over the weight groups, in order, of the group weight times its runs' row prefix differences (runs in order), then the single
/// taps in order, for 0 ≤ x < `width`, 0 ≤ y < `height`.
///
/// * `source`: (width + 2R) × (height + 2R) samples, row-major; `prefix` (width + 2R + 1) × (height + 2R) values, written.
/// * `ints`: the run starts of each group (`groups` + 1), the runs' v, u0 and u1 (`runs` each), the taps' v and u (`taps` each).
/// * `floats`: the group weights (`groups`), then the tap weights (`taps`).
/// * `pattern`: per output row its first column and step (step 0: the row is skipped and stays 0).
/// * `group`: `width` values, scratch; `out`: width × height values, written.
///
/// Returns 1, having written nothing to `out`, when a sample is not within [0, `maximum`] (the JavaScript loop then refuses it);
/// otherwise 0. The JavaScript loop's operations in its order, so the same bits.
///
/// # Safety
/// Every pointer must lie inside the module's memory, as the loader lays them out, and every run and tap within the radius.
#[no_mangle]
pub unsafe extern "C" fn runs_convolve(
    source: *const f64,
    width: usize,
    height: usize,
    radius: isize,
    groups: usize,
    runs: usize,
    taps: usize,
    ints: *const i32,
    floats: *const f64,
    pattern: *const i32,
    prefix: *mut f64,
    group: *mut f64,
    out: *mut f64,
    maximum: f64,
) -> u32 {
    let r = radius as usize;
    let (sw, sh) = (width + 2 * r, height + 2 * r);
    let pw = sw + 1;
    for row in 0..sh {
        let (s, p) = (source.add(row * sw), prefix.add(row * pw));
        let mut sum = 0.0f64;
        *p = 0.0;
        for c in 0..sw {
            let value = *s.add(c);
            if !(value >= 0.0 && value <= maximum) {
                return 1;
            }
            sum += value;
            *p.add(c + 1) = sum;
        }
    }
    for i in 0..width * height {
        *out.add(i) = 0.0;
    }
    let starts = ints;
    let (run_v, run_u0, run_u1) = (starts.add(groups + 1), starts.add(groups + 1 + runs), starts.add(groups + 1 + 2 * runs));
    let (tap_v, tap_u) = (starts.add(groups + 1 + 3 * runs), starts.add(groups + 1 + 3 * runs + taps));
    let tap_w = floats.add(groups);
    for y in 0..height {
        let step = *pattern.add(2 * y + 1) as usize;
        if step == 0 {
            continue;
        }
        let start = *pattern.add(2 * y) as usize;
        let o = out.add(y * width);
        for g in 0..groups {
            for x in 0..width {
                *group.add(x) = 0.0;
            }
            for k in *starts.add(g) as usize..*starts.add(g + 1) as usize {
                let p = (y as isize + radius - *run_v.add(k) as isize) * pw as isize;
                let hi = prefix.offset(p + radius - *run_u0.add(k) as isize + 1);
                let lo = prefix.offset(p + radius - *run_u1.add(k) as isize);
                let mut x = start;
                while x < width {
                    *group.add(x) += *hi.add(x) - *lo.add(x);
                    x += step;
                }
            }
            let w = *floats.add(g);
            let mut x = start;
            while x < width {
                *o.add(x) += w * *group.add(x);
                x += step;
            }
        }
        for k in 0..taps {
            let s = source.offset((y as isize + radius - *tap_v.add(k) as isize) * sw as isize + radius - *tap_u.add(k) as isize);
            let w = *tap_w.add(k);
            let mut x = start;
            while x < width {
                *o.add(x) += w * *s.add(x);
                x += step;
            }
        }
    }
    0
}
