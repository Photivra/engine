// SPDX-License-Identifier: Apache-2.0
/**
 * #897: the kernel module's checks (scripts/lib/kernel-module.mjs): the committed module passes; a module that imports, exports
 * anything else or uses an instruction off the allowlist (relaxed SIMD, reference types, table instructions) is refused; every
 * immediate form the reader knows is skipped correctly; and the generated source embeds the bytes.
 */
import { readFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { KERNEL_EXPORTS, KERNEL_MEMORY_BYTES, KERNEL_SIMD_OPCODES, kernelModuleProblems, kernelModuleSource } from "../scripts/lib/kernel-module.mjs";

const HEADER = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
const leb = (n) => { const out = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n); return out; };
const section = (id, content) => [id, ...leb(content.length), ...content];
const name = (text) => [...leb(text.length), ...Buffer.from(text)];
/** A module with the given sections: imports (names), exports (names, kind 0 index 0) and function bodies (instruction bytes). */
function module({ imports = [], exports = [], bodies = [] } = {}) {
  const parts = [...HEADER];
  if (imports.length) parts.push(...section(2, [...leb(imports.length), ...imports.flatMap((n) => [...name("env"), ...name(n), 0x00, 0x00])]));
  if (exports.length) parts.push(...section(7, [...leb(exports.length), ...exports.flatMap((n) => [...name(n), 0x00, 0x00])]));
  if (bodies.length) {
    const encoded = bodies.map((code) => { const body = [0x01, 0x01, 0x7c, ...code, 0x0b]; return [...leb(body.length), ...body]; });
    parts.push(...section(10, [...leb(bodies.length), ...encoded.flat()]));
  }
  parts.push(...section(0, [...name("custom"), 1, 2, 3]));
  return Uint8Array.from(parts);
}
const committed = () => Buffer.from(/KERNEL_MODULE_BASE64 =\s*"([^"]+)"/u.exec(readFileSync("src/kernels/kernel-module.ts", "utf8"))[1], "base64");

describe("the kernel module's checks (#897)", () => {
  it("pass the committed module, which exports the kernels the kit calls", () => {
    const bytes = committed();
    expect(kernelModuleProblems(bytes)).toEqual([]);
    const { Module } = globalThis.WebAssembly, module = new Module(bytes);
    expect(Module.imports(module)).toEqual([]);
    expect(Module.exports(module).map((e) => e.name).sort()).toEqual([...KERNEL_EXPORTS].sort());
  });

  it("refuse what is not a module, imports and unexpected exports", () => {
    expect(kernelModuleProblems(Uint8Array.of(1, 2, 3))).toEqual(["kernel module: not a WebAssembly module"]);
    expect(kernelModuleProblems(Uint8Array.of(0, 0x61, 0x73, 0x6e, 1, 0, 0, 0))).toEqual(["kernel module: not a WebAssembly module"]);
    expect(kernelModuleProblems(module({ imports: ["Math_exp"] }))).toEqual(["kernel module: it imports (it must import nothing)"]);
    expect(kernelModuleProblems(module({ exports: ["memory", "table"] }))).toEqual(["kernel module: unexpected export \"table\""]);
    expect(kernelModuleProblems(Uint8Array.from([...HEADER, ...section(2, [0])]))).toEqual([]);
  });

  it("skip every immediate form and accept the allowlisted instructions", () => {
    const simd = [...KERNEL_SIMD_OPCODES].flatMap(([op, immediate]) => [0xfd, ...leb(op), ...(immediate === "memarg" ? [4, 0] : immediate === "bytes16" ? new Array(16).fill(0) : immediate === "lane" ? [1] : [])]);
    const code = [
      0x00, 0x01, 0x02, 0x40, 0x0b, 0x03, 0x7f, 0x0b, 0x04, 0x7c, 0x05, 0x0b, 0x02, 0x80, 0x01, 0x0b, // blocks: empty, valtype, typeidx (s33)
      0x0c, 0x00, 0x0d, 0x81, 0x01, 0x0e, 0x02, 0x00, 0x01, 0x00, 0x0f, 0x10, 0x05, 0x11, 0x01, 0x00, 0x1a, 0x1b, // branches, calls
      0x20, 0x00, 0x21, 0x01, 0x22, 0x02, 0x23, 0x00, 0x24, 0x00, 0x28, 0x02, 0x08, 0x3e, 0x00, 0x00, 0x3f, 0x00, // locals, memory
      0x41, 0x7f, 0x42, 0x80, 0x7f, 0x43, 0, 0, 0, 0, 0x44, 0, 0, 0, 0, 0, 0, 0, 0, 0x45, 0xa0, 0xc4, // constants, numeric
      0xfc, 0x00, 0xfc, 0x07, 0xfc, 0x0a, 0x00, 0x00, 0xfc, 0x0b, 0x00, ...simd
    ];
    expect(kernelModuleProblems(module({ exports: ["memory"], bodies: [code, [0x01]] }))).toEqual([]);
  });

  it("refuse instructions off the allowlist, relaxed SIMD named", () => {
    const refused = (code) => kernelModuleProblems(module({ bodies: [[0x01], code] }));
    expect(refused([0xfd, ...leb(0x100)])).toEqual(["function 1: SIMD instruction 256 (relaxed SIMD) at byte 21"]);
    expect(refused([0xfd, ...leb(0x113)])[0]).toContain("(relaxed SIMD)");
    expect(refused([0xfd, ...leb(0x114)])[0]).toContain("SIMD instruction 276 at");
    expect(refused([0xfd, ...leb(30)])[0]).toContain("SIMD instruction 30 at");
    expect(refused([0xfc, 0x0c, 0x00, 0x00])[0]).toContain("instruction 0xfc 12 at");
    expect(refused([0xd0, 0x70])[0]).toContain("instruction 0xd0 at");
    expect(refused([0x1c, 0x01, 0x7c])[0]).toContain("instruction 0x1c at");
    expect(refused([0x41, 0x01, 0x40, 0x00])).toEqual(["function 1: memory.grow (the memory is fixed) at byte 23"]);
  });

  it("accept one fixed memory of the kit's size and refuse any other (#903: a grown memory detaches its buffer)", () => {
    const pages = KERNEL_MEMORY_BYTES / 65536, memory = (content) => kernelModuleProblems(Uint8Array.from([...HEADER, ...section(5, content)]));
    const refusal = [`kernel module: its memory must be one fixed memory of ${pages} pages`];
    expect(memory([1, 0x01, ...leb(pages), ...leb(pages)])).toEqual([]);
    expect(memory([1, 0x00, ...leb(pages)])).toEqual(refusal);
    expect(memory([1, 0x01, ...leb(pages), ...leb(pages + 1)])).toEqual(refusal);
    expect(memory([1, 0x01, ...leb(pages - 1), ...leb(pages - 1)])).toEqual(refusal);
    expect(memory([2, 0x01, ...leb(pages), ...leb(pages), 0x01, ...leb(pages), ...leb(pages)])).toEqual(refusal);
    expect(new globalThis.WebAssembly.Module(committed())).toBeInstanceOf(globalThis.WebAssembly.Module);
    expect(kernelModuleProblems(committed())).toEqual([]);
  });

  it("report a truncated body instead of reading past it", () => {
    const bytes = module({ bodies: [[0x44, 0, 0]] }), cut = bytes.slice(0, bytes.length - 12);
    expect(() => kernelModuleProblems(cut)).toThrow("kernel module: unexpected end");
    const short = [...HEADER, ...section(10, [1, 4, 0x01, 0x01, 0x7c, 0x41])];
    expect(() => kernelModuleProblems(Uint8Array.from(short))).toThrow("kernel module: unexpected end");
  });

  it("write the module as base64 with its size and digest", () => {
    const source = kernelModuleSource(Uint8Array.of(0, 97, 115, 109), "abc");
    expect(source).toContain("4 bytes, SHA-256 abc.");
    expect(source).toContain("export const KERNEL_MODULE_BASE64 =\n  \"AGFzbQ==\";");
    expect(readFileSync("src/kernels/kernel-module.ts", "utf8")).toBe(kernelModuleSource(committed(), /SHA-256 ([0-9a-f]{64})/u.exec(readFileSync("src/kernels/kernel-module.ts", "utf8"))[1]));
  });
});
