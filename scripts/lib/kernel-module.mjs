// SPDX-License-Identifier: Apache-2.0
/**
 * #897: checks on the kernel kit's WebAssembly module and the generated source that embeds it (scripts/build-kernels.mjs).
 *
 * The module must import nothing (no `Math`, no host function, no memory: it defines its own), export only its memory, its
 * `__heap_base` and the kernels the kit calls, and use only allowlisted instructions: the MVP set, the saturating truncations and
 * bulk memory copy and fill, and the SIMD instructions listed below. Relaxed SIMD (whose results may differ between runtimes,
 * prefix 0xfd, opcodes 0x100 to 0x113) and every other proposal are refused, so a kernel's bits are the same everywhere.
 * WebAssembly specification 2.0 (https://webassembly.github.io/spec/core/binary/index.html) for the binary format.
 */

import { Buffer } from "node:buffer";
import { TextDecoder } from "node:util";

/** Exports the module may have. */
export const KERNEL_EXPORTS = ["memory", "__heap_base", "catalogue_site", "preintegrated_site", "radiance_site"];

/** SIMD opcodes (after the 0xfd prefix) the kernels may use, with their immediates. */
export const KERNEL_SIMD_OPCODES = new Map([
  [0, "memarg"], [10, "memarg"], [11, "memarg"], // v128.load, v128.load64_splat, v128.store
  [12, "bytes16"], [13, "bytes16"], // v128.const, i8x16.shuffle
  [20, "none"], [33, "lane"], [34, "lane"], // f64x2.splat, f64x2.extract_lane, f64x2.replace_lane
  [240, "none"], [241, "none"], [242, "none"], [243, "none"] // f64x2.add, f64x2.sub, f64x2.mul, f64x2.div
]);

/** A reader over a byte array: unsigned and signed LEB128 and fixed-size reads. */
function reader(bytes, at = 0, end = bytes.length) {
  const r = {
    at,
    end,
    byte() { if (r.at >= r.end) throw new Error("kernel module: unexpected end"); return bytes[r.at++]; },
    u32() { let result = 0, shift = 0, b; do { b = r.byte(); result += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80); return result; },
    s() { let b; do { b = r.byte(); } while (b & 0x80); },
    skip(n) { if (r.at + n > r.end) throw new Error("kernel module: unexpected end"); r.at += n; },
    name() { const n = r.u32(), s = new TextDecoder().decode(bytes.subarray(r.at, r.at + n)); r.skip(n); return s; }
  };
  return r;
}

/** Reads one function body's instructions, refusing any not on the allowlist. */
function checkBody(r, problems, index) {
  const groups = r.u32();
  for (let g = 0; g < groups; g++) { r.u32(); r.byte(); }
  while (r.at < r.end) {
    const op = r.byte(), at = r.at - 1;
    const refuse = (what) => { problems.push(`function ${index}: ${what} at byte ${at}`); r.at = r.end; };
    if (op <= 0x01 || op === 0x05 || op === 0x0b || op === 0x0f || op === 0x1a || op === 0x1b || (op >= 0x45 && op <= 0xc4)) continue;
    if (op >= 0x02 && op <= 0x04) { const t = r.byte(); if (t !== 0x40 && !(t >= 0x7b && t <= 0x7f)) { r.at--; r.s(); } continue; }
    if (op === 0x0c || op === 0x0d || op === 0x10 || (op >= 0x20 && op <= 0x24)) { r.u32(); continue; }
    if (op === 0x0e) { const n = r.u32(); for (let i = 0; i <= n; i++) r.u32(); continue; }
    if (op === 0x11) { r.u32(); r.u32(); continue; }
    if (op >= 0x28 && op <= 0x3e) { r.u32(); r.u32(); continue; }
    if (op === 0x3f || op === 0x40) { r.byte(); continue; }
    if (op === 0x41 || op === 0x42) { r.s(); continue; }
    if (op === 0x43) { r.skip(4); continue; }
    if (op === 0x44) { r.skip(8); continue; }
    if (op === 0xfc) {
      const sub = r.u32();
      if (sub <= 7) continue;
      if (sub === 10) { r.byte(); r.byte(); continue; }
      if (sub === 11) { r.byte(); continue; }
      refuse(`instruction 0xfc ${sub}`); continue;
    }
    if (op === 0xfd) {
      const sub = r.u32(), immediate = KERNEL_SIMD_OPCODES.get(sub);
      if (immediate === undefined) { refuse(`SIMD instruction ${sub}${sub >= 0x100 && sub <= 0x113 ? " (relaxed SIMD)" : ""}`); continue; }
      if (immediate === "memarg") { r.u32(); r.u32(); } else if (immediate === "bytes16") r.skip(16); else if (immediate === "lane") r.byte();
      continue;
    }
    refuse(`instruction 0x${op.toString(16)}`);
  }
}

/** The problems of a kernel module (empty when it passes): imports, exports and instructions. */
export function kernelModuleProblems(bytes) {
  const problems = [];
  if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) return ["kernel module: not a WebAssembly module"];
  const r = reader(bytes, 8);
  let functionIndex = 0;
  while (r.at < bytes.length) {
    const id = r.byte(), size = r.u32(), end = r.at + size;
    if (id === 2 && reader(bytes, r.at, end).u32() > 0) problems.push("kernel module: it imports (it must import nothing)");
    if (id === 7) {
      const s = reader(bytes, r.at, end), n = s.u32();
      for (let i = 0; i < n; i++) { const name = s.name(); s.byte(); s.u32(); if (!KERNEL_EXPORTS.includes(name)) problems.push(`kernel module: unexpected export "${name}"`); }
    }
    if (id === 10) {
      const s = reader(bytes, r.at, end), n = s.u32();
      for (let i = 0; i < n; i++) { const length = s.u32(), body = reader(bytes, s.at, s.at + length); checkBody(body, problems, functionIndex++); s.skip(length); }
    }
    r.at = end;
  }
  return problems;
}

/** The generated TypeScript source that embeds the module. */
export function kernelModuleSource(bytes, sha256) {
  return `// SPDX-License-Identifier: Apache-2.0
// Generated by scripts/build-kernels.mjs from src/kernels/rust (#897); do not edit. ${bytes.length} bytes, SHA-256 ${sha256}.
/** The kernel kit's WebAssembly module (src/kernels/rust), base64. */
export const KERNEL_MODULE_BASE64 =
  "${Buffer.from(bytes).toString("base64")}";
`;
}
