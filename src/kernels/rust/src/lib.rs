// SPDX-License-Identifier: Apache-2.0
//! The engine's WebAssembly kernels (#897). `no_std`, `core` only, no imports: every kernel reads and writes the module's own
//! memory at offsets the JavaScript loader gives (pointers and lengths), and each one is the exact counterpart of a JavaScript
//! loop in the engine, which stays the reference: the same operations on the same operands in the same order, so the same bits.
//! WebAssembly has no fused multiply-add outside relaxed SIMD (not used) and Rust does not reorder floating-point sums, so each
//! SIMD lane is the JavaScript loop's own sequence of IEEE 754 multiplications and additions.
#![no_std]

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
