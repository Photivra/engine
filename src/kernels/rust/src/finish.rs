// SPDX-License-Identifier: Apache-2.0
//! #902: the display view's host finishing of a GPU render (`finishDisplayViewPixel`, src/gpu/display-view-speed-gpu.ts) and the
//! functions it calls, ported operation for operation: the portable logarithm, exponential, power and cosine
//! (src/core/portable-math.ts), the seeded uniform stream and its normal draw (src/sensor/stochastic-seed.ts), the clipped-normal
//! centre (src/facade/display-view.ts, display-view-normal.ts), the quantization term and the sRGB encode. Each function is the
//! JavaScript one's sequence of IEEE 754 operations on the same operands, so its bits are the same: WebAssembly has no fused
//! multiply-add outside relaxed SIMD and Rust does not reassociate. `jround` is ECMAScript's Math.round (ties toward +∞), `jmax0`
//! is Math.max(0, v), the square root is the correctly rounded f64x2.sqrt, as Math.sqrt, and the floor is exact.

use core::arch::wasm32::{f64x2_extract_lane, f64x2_splat, f64x2_sqrt};

/// The correctly rounded square root (f64x2.sqrt on one lane), as Math.sqrt.
#[inline(always)]
fn f64_sqrt(v: f64) -> f64 {
    f64x2_extract_lane::<0>(f64x2_sqrt(f64x2_splat(v)))
}
/// ⌊x⌋ for a finite x: exact (truncation toward zero, less one below a negative non-integer); |x| ≥ 2^52 is already an integer.
#[inline(always)]
fn f64_floor(x: f64) -> f64 {
    if !(x > -4503599627370496.0 && x < 4503599627370496.0) { return x; }
    let t = (x as i64) as f64;
    if t > x { t - 1.0 } else { t }
}

const SPLITTER: f64 = 134217729.0;
const LN2_HI: f64 = 0.6931471805599453;
const LN2_LO: f64 = 2.3190468138462996e-17;
const LOG2E_HI: f64 = 1.4426950408889634;
const LOG2E_LO: f64 = 2.0355273740931033e-17;
const SQRT2: f64 = 1.4142135623730951;
const TWO_POW_54: f64 = 18014398509481984.0;
const MIN_NORMAL: f64 = 2.2250738585072014e-308;
const CLIP_REACH_SIGMA: f64 = 8.5;
const NOISE_STREAM_ID: u32 = 33;

/// ECMAScript Math.round for a finite x: the nearest integer, ties toward +∞ (x − ⌊x⌋ is exact for |x| < 2^52).
#[inline(always)]
fn jround(x: f64) -> f64 {
    let f = f64_floor(x);
    if x - f >= 0.5 { f + 1.0 } else { f }
}
/// Math.max(0, v): NaN stays NaN; −0 and any v ≤ 0 give +0.
#[inline(always)]
fn jmax0(v: f64) -> f64 {
    if v != v { v } else if v > 0.0 { v } else { 0.0 }
}
/// 2^k for an integer k in [−1074, 1023], exact (the JavaScript table's values).
#[inline(always)]
fn pow2(k: i32) -> f64 {
    if k >= -1022 { f64::from_bits(((k + 1023) as u64) << 52) } else { f64::from_bits(1u64 << (k + 1074)) }
}
fn scale_by_power_of_two(v: f64, k: i32) -> f64 {
    if k > 1023 { return v * pow2(1023) * pow2(k - 1023); }
    if k < -1074 { return v * pow2(k + 1074) * pow2(-1074); }
    v * pow2(k)
}
#[inline(always)]
fn split_high(a: f64) -> f64 {
    let c = SPLITTER * a;
    c - (c - a)
}
/// The exponent e and the mantissa m in [√½, √2] of a finite x > 0, as log2SeriesDoubleDouble and log2DoubleDouble take them.
#[inline(always)]
fn reduce(mut x: f64) -> (f64, f64) {
    let mut e: i32 = 0;
    if x < MIN_NORMAL { x *= TWO_POW_54; e = -54; }
    let biased = ((x.to_bits() >> 52) & 0x7ff) as i32 - 1023;
    e += biased;
    let mut m = x * pow2(-biased);
    if m > SQRT2 { m *= 0.5; e += 1; }
    (e as f64, m)
}

struct Tables { log2_hi: [f64; 183], log2_lo: [f64; 183], ln_hi: [f64; 183], ln_lo: [f64; 183], ln2_e_hi: f64, ln2_e_lo: f64 }
static mut TABLES: Tables = Tables { log2_hi: [0.0; 183], log2_lo: [0.0; 183], ln_hi: [0.0; 183], ln_lo: [0.0; 183], ln2_e_hi: 0.0, ln2_e_lo: 0.0 };
static mut READY: bool = false;

fn log2_series_dd(x: f64) -> (f64, f64) {
    let (e, m) = reduce(x);
    let f = m - 1.0;
    let dh = 2.0 + f;
    let dl = f - (dh - 2.0);
    let s_hi = f / dh;
    let p = s_hi * dh;
    let mut c = SPLITTER * s_hi;
    let ah = c - (c - s_hi);
    let al = s_hi - ah;
    c = SPLITTER * dh;
    let bh = c - (c - dh);
    let bl = dh - bh;
    let pe = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
    let s_lo = (((f - p) - pe) - s_hi * dl) / dh;
    let z = s_hi * s_hi;
    let tail = s_hi * z * (0.6666666666666666 + z * (0.4 + z * (0.2857142857142857 + z * (0.2222222222222222 + z * (0.18181818181818182 + z * (0.15384615384615385
        + z * (0.13333333333333333 + z * (0.11764705882352941 + z * (0.10526315789473684 + z * (0.09523809523809523 + z * 0.08695652173913043))))))))));
    dd_tail(e, s_hi, s_lo, tail, 0.0, 0.0, false)
}
/// The common end of both logarithms: ln(m/F) = 2sHi + (2sLo + tail) times log2 e, plus log2 F (when `table`), plus e.
#[inline(always)]
fn dd_tail(e: f64, s_hi: f64, s_lo: f64, tail: f64, th: f64, tl: f64, table: bool) -> (f64, f64) {
    let a1 = 2.0 * s_hi;
    let b1 = 2.0 * s_lo + tail;
    let lh = a1 + b1;
    let ll = b1 - (lh - a1);
    let q = lh * LOG2E_HI;
    let c = SPLITTER * lh;
    let ch = c - (c - lh);
    let cl = lh - ch;
    let (lh_h, lh_l) = (split_high(LOG2E_HI), LOG2E_HI - split_high(LOG2E_HI));
    let qe = ((ch * lh_h - q) + ch * lh_l + cl * lh_h) + cl * lh_l;
    let pl = qe + (lh * LOG2E_LO + ll * LOG2E_HI);
    if !table {
        let t = e + q;
        let tb = t - e;
        let te = (e - (t - tb)) + (q - tb);
        let b2 = te + pl;
        let hi = t + b2;
        return (hi, b2 - (hi - t));
    }
    let t = th + q;
    let tb = t - th;
    let low = ((th - (t - tb)) + (q - tb)) + (pl + tl);
    let u = e + t;
    let ub = u - e;
    let b2 = ((e - (u - ub)) + (t - ub)) + low;
    let hi = u + b2;
    (hi, b2 - (hi - u))
}
unsafe fn ready() -> &'static Tables {
    if !READY {
        let t = &mut *core::ptr::addr_of_mut!(TABLES);
        for k in 90..=182usize {
            let (h, l) = log2_series_dd(k as f64 / 128.0);
            t.log2_hi[k] = h;
            t.log2_lo[k] = l;
        }
        let (ln2_hi_h, ln2_hi_l) = (split_high(LN2_HI), LN2_HI - split_high(LN2_HI));
        for k in 90..=182usize {
            let (h, l) = (t.log2_hi[k], t.log2_lo[k]);
            let p = h * LN2_HI;
            let c = SPLITTER * h;
            let ah = c - (c - h);
            let al = h - ah;
            let pe = ((ah * ln2_hi_h - p) + ah * ln2_hi_l + al * ln2_hi_h) + al * ln2_hi_l;
            let lo = pe + (h * LN2_LO + l * LN2_HI);
            let hi = p + lo;
            t.ln_hi[k] = hi;
            t.ln_lo[k] = lo - (hi - p);
        }
        t.ln2_e_hi = f64::from_bits(LN2_HI.to_bits() & 0xffff_ffff_0000_0000);
        t.ln2_e_lo = (LN2_HI - t.ln2_e_hi) + LN2_LO;
        READY = true;
    }
    &*core::ptr::addr_of!(TABLES)
}
/// s = (m − F)/(m + F) as sHi + sLo, its series tail, and k = round(128·m).
#[inline(always)]
fn table_reduction(m: f64) -> (usize, f64, f64, f64) {
    let k = jround(m * 128.0);
    let ff = k / 128.0;
    let f = m - ff;
    let dh = m + ff;
    let db = dh - m;
    let dl = (m - (dh - db)) + (ff - db);
    let s_hi = f / dh;
    let p = s_hi * dh;
    let mut c = SPLITTER * s_hi;
    let ah = c - (c - s_hi);
    let al = s_hi - ah;
    c = SPLITTER * dh;
    let bh = c - (c - dh);
    let bl = dh - bh;
    let pe = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
    let s_lo = (((f - p) - pe) - s_hi * dl) / dh;
    let z = s_hi * s_hi;
    let tail = s_hi * z * (0.6666666666666666 + z * (0.4 + z * 0.2857142857142857));
    (k as usize, s_hi, s_lo, tail)
}
fn log2_dd(t: &Tables, x: f64) -> (f64, f64) {
    let (e, m) = reduce(x);
    let (k, s_hi, s_lo, tail) = table_reduction(m);
    dd_tail(e, s_hi, s_lo, tail, t.log2_hi[k], t.log2_lo[k], true)
}
fn exp2_dd(th: f64, tl: f64) -> f64 {
    if th != th { return f64::NAN; }
    if th > 1024.0 { return f64::INFINITY; }
    if th < -1080.0 { return 0.0; }
    let n = jround(th);
    let r = (th - n) + tl;
    let wh = r * LN2_HI;
    let c = SPLITTER * r;
    let ah = c - (c - r);
    let al = r - ah;
    let (ln2_hi_h, ln2_hi_l) = (split_high(LN2_HI), LN2_HI - split_high(LN2_HI));
    let wl = (((ah * ln2_hi_h - wh) + ah * ln2_hi_l + al * ln2_hi_h) + al * ln2_hi_l) + r * LN2_LO;
    let q = 0.5 + wh * (0.16666666666666666 + wh * (0.041666666666666664 + wh * (0.008333333333333333 + wh * (0.001388888888888889 + wh * (0.0001984126984126984
        + wh * (2.48015873015873e-05 + wh * (2.7557319223985893e-06 + wh * (2.755731922398589e-07 + wh * (2.505210838544172e-08 + wh * (2.08767569878681e-09
        + wh * (1.6059043836821613e-10 + wh * 1.1470745597729725e-11)))))))))));
    scale_by_power_of_two(1.0 + (wh + (wl + wh * wh * q)), n as i32)
}
fn portable_log(t: &Tables, x: f64) -> f64 {
    if !(x > 0.0) { return if x == 0.0 { f64::NEG_INFINITY } else { f64::NAN }; }
    if x == f64::INFINITY { return f64::INFINITY; }
    let (e, m) = reduce(x);
    let (k, s_hi, s_lo, tail) = table_reduction(m);
    let a = e * t.ln2_e_hi;
    let b = t.ln_hi[k];
    let tt = a + b;
    let tb = tt - a;
    let te = (a - (tt - tb)) + (b - tb);
    let a2 = 2.0 * s_hi;
    let u = tt + a2;
    let ub = u - tt;
    let ue = (tt - (u - ub)) + (a2 - ub);
    u + ((te + ue) + ((e * t.ln2_e_lo + t.ln_lo[k]) + (2.0 * s_lo + tail)))
}
fn portable_exp(x: f64) -> f64 {
    if x != x { return f64::NAN; }
    if x > 710.0 { return f64::INFINITY; }
    if x < -746.0 { return 0.0; }
    let th = x * LOG2E_HI;
    let c = SPLITTER * x;
    let ah = c - (c - x);
    let al = x - ah;
    let (h, l) = (split_high(LOG2E_HI), LOG2E_HI - split_high(LOG2E_HI));
    let te = ((ah * h - th) + ah * l + al * h) + al * l;
    exp2_dd(th, te + x * LOG2E_LO)
}
fn portable_pow(t: &Tables, x: f64, y: f64) -> f64 {
    if !(x >= 0.0) || !(x - x == 0.0) || !(y - y == 0.0) { return f64::NAN; }
    if y == 0.0 || x == 1.0 { return 1.0; }
    if x == 0.0 { return if y > 0.0 { 0.0 } else { f64::INFINITY }; }
    let (lh, ll) = log2_dd(t, x);
    let p = lh * y;
    let mut c = SPLITTER * lh;
    let ah = c - (c - lh);
    let al = lh - ah;
    c = SPLITTER * y;
    let bh = c - (c - y);
    let bl = y - bh;
    let pe = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
    let b = pe + ll * y;
    let th = p + b;
    exp2_dd(th, b - (th - p))
}
fn cos_reduced(r: f64) -> f64 {
    let z = r * r;
    1.0 + z * (-19.739208802178716 + z * (64.9393940226683 + z * (-85.45681720669373 + z * (60.24464137187666 + z * (-26.4262567833744 + z * (7.903536371318469
        + z * (-1.714390711088672 + z * (0.28200596845579123 + z * -0.03638284114254567))))))))
}
fn sin_reduced(r: f64) -> f64 {
    let z = r * r;
    r * (6.283185307179586 + z * (-41.34170224039976 + z * (81.60524927607506 + z * (-76.70585975306139 + z * (42.058693944897655 + z * (-15.09464257682299
        + z * (3.819952584848282 + z * (-0.7181223017785006 + z * (0.10422916220813984 + z * -0.012031585942120627)))))))))
}
fn portable_cos_two_pi(u: f64) -> f64 {
    let t = 4.0 * u;
    let q = jround(t);
    let r = (t - q) / 4.0;
    let quadrant = ((q % 4.0) + 4.0) % 4.0;
    if quadrant == 0.0 { cos_reduced(r) } else if quadrant == 1.0 { -sin_reduced(r) } else if quadrant == 2.0 { -cos_reduced(r) } else { sin_reduced(r) }
}
fn encode_srgb(t: &Tables, s: f64) -> f64 {
    if s == 1.0 { 1.0 } else if s <= 0.0031308 { s * 12.92 } else { 1.055 * portable_pow(t, s, 1.0 / 2.4) - 0.055 }
}
fn phi(z: f64) -> f64 { 0.3989422804014327 * portable_exp(-0.5 * z * z) }
fn big_phi(z: f64) -> f64 {
    let x = if z < 0.0 { -z } else { z };
    let x = if x == 0.0 { 0.0 } else { x };
    let t = 1.0 / (1.0 + 0.2316419 * x);
    let q = phi(x) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    if z >= 0.0 { 1.0 - q } else { q }
}
/// unitClip's mean (its `out[0]`) with skewness 0, for v > 0.
fn unit_clip_mean(m: f64, v: f64) -> f64 {
    let s = f64_sqrt(v);
    let a = -m / s;
    let b = (1.0 - m) / s;
    if a < -CLIP_REACH_SIGMA && b > CLIP_REACH_SIGMA { return m; }
    let pa = if a < -CLIP_REACH_SIGMA { 0.0 } else { big_phi(a) };
    let pb = if b > CLIP_REACH_SIGMA { 1.0 } else { big_phi(b) };
    let da = if a < -CLIP_REACH_SIGMA { 0.0 } else { phi(a) };
    let db = if b > CLIP_REACH_SIGMA { 0.0 } else { phi(b) };
    let inside = pb - pa;
    m * inside + s * (da - db) + (1.0 - pb) + 0.0
}
fn clip_centre(target: f64, v: f64) -> f64 {
    if !(v > 0.0) || !(target > 0.0 && target < 1.0) { return target; }
    let s = f64_sqrt(v);
    if target > 4.0 * s && 1.0 - target > 4.0 * s { return target; }
    let mut lo = target - 10.0 * s;
    let mut hi = target + 10.0 * s;
    for _ in 0..60 {
        let mid = (lo + hi) / 2.0;
        if unit_clip_mean(mid, v) < target { lo = mid; } else { hi = mid; }
    }
    (lo + hi) / 2.0
}
fn quantization_variance(t: &Tables, linear: f64, step: f64) -> f64 {
    let e = encode_srgb(t, if linear < 0.0 { 0.0 } else if linear > 1.0 { 1.0 } else { linear });
    let slope = if e <= 0.04045 { 1.0 / 12.92 } else { 2.4 / 1.055 * portable_pow(t, (e + 0.055) / 1.055, 1.4) };
    slope * slope * step * step / 12.0
}
#[inline(always)]
fn fmix32(mut h: u32) -> u32 {
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^= h >> 16;
    h
}
#[inline(always)]
fn mix_block(hash: u32, block: u32) -> u32 {
    let mut k = block.wrapping_mul(0xcc9e_2d51);
    k = k.rotate_left(15);
    k = k.wrapping_mul(0x1b87_3593);
    let h = (hash ^ k).rotate_left(13);
    h.wrapping_mul(5).wrapping_add(0xe654_6b64)
}
struct Uniform(u32);
impl Uniform {
    fn new(seed: u32) -> Uniform {
        let s = fmix32(seed ^ 0x9e37_79b9);
        Uniform(if s == 0 { 0x6d2b_79f5 } else { s })
    }
    #[inline(always)]
    fn next(&mut self) -> f64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        (x as f64 + 0.5) / 4294967296.0
    }
}
#[inline(always)]
fn normal(t: &Tables, random: &mut Uniform) -> f64 {
    let u1 = random.next();
    let u2 = random.next();
    f64_sqrt(-2.0 * portable_log(t, u1)) * portable_cos_two_pi(u2)
}

/// `finishDisplayViewPixel` for `count` display pixels: pixel i reads its nine moments at `moments + i·stride`, its Σ(w/A)² as
/// `column[i]·row/area2`, and its view index `index + i`; writes three rounded codes to `samples + 3i` and three noise standard
/// deviations to `noise + 3i` (the expected values are the moments themselves; the caller copies them).
///
/// # Safety
/// Every pointer must lie inside the module's memory, as the loader lays them out.
#[no_mangle]
pub unsafe extern "C" fn finish_pixels(moments: *const f64, stride: usize, count: usize, column: *const f64, row: f64, area2: f64, seed: u32, index: u32,
    step: f64, maximum: f64, samples: *mut u16, noise: *mut f64) {
    let t = ready();
    for i in 0..count {
        let mo = moments.add(i * stride);
        let pixels = *column.add(i) * row / area2;
        let (mean0, mean1, mean2) = (*mo, *mo.add(1), *mo.add(2));
        let q0 = quantization_variance(t, mean0, step);
        let q1 = quantization_variance(t, mean1, step);
        let q2 = quantization_variance(t, mean2, step);
        let v00 = *mo.add(3) + pixels * q0;
        let v11 = *mo.add(4) + pixels * q1;
        let v22 = *mo.add(5) + pixels * q2;
        let (v01, v02, v12) = (*mo.add(6), *mo.add(7), *mo.add(8));
        let mut random = Uniform::new(fmix32(mix_block(mix_block(mix_block(0, seed), index.wrapping_add(i as u32)), NOISE_STREAM_ID) ^ 12));
        let z0 = normal(t, &mut random);
        let z1 = normal(t, &mut random);
        let z2 = normal(t, &mut random);
        let l00 = f64_sqrt(jmax0(v00));
        let l10 = if l00 > 0.0 { v01 / l00 } else { 0.0 };
        let l20 = if l00 > 0.0 { v02 / l00 } else { 0.0 };
        let l11 = f64_sqrt(jmax0(v11 - l10 * l10));
        let l21 = if l11 > 0.0 { (v12 - l20 * l10) / l11 } else { 0.0 };
        let l22 = f64_sqrt(jmax0(v22 - l20 * l20 - l21 * l21));
        let n0 = clip_centre(mean0, v00) + l00 * z0;
        let n1 = clip_centre(mean1, v11) + l10 * z0 + l11 * z1;
        let n2 = clip_centre(mean2, v22) + l20 * z0 + l21 * z1 + l22 * z2;
        let out = samples.add(3 * i);
        *out = jround(encode_srgb(t, if n0 < 0.0 { 0.0 } else if n0 > 1.0 { 1.0 } else { n0 }) * maximum) as u16;
        *out.add(1) = jround(encode_srgb(t, if n1 < 0.0 { 0.0 } else if n1 > 1.0 { 1.0 } else { n1 }) * maximum) as u16;
        *out.add(2) = jround(encode_srgb(t, if n2 < 0.0 { 0.0 } else if n2 > 1.0 { 1.0 } else { n2 }) * maximum) as u16;
        let sd = noise.add(3 * i);
        *sd = f64_sqrt(jmax0(v00));
        *sd.add(1) = f64_sqrt(jmax0(v11));
        *sd.add(2) = f64_sqrt(jmax0(v22));
    }
}
