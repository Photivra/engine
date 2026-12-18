// SPDX-License-Identifier: Apache-2.0

/**
 * #897: builds the kernel kit's WebAssembly module from src/kernels/rust with the pinned toolchain (rust-toolchain.toml) and
 * writes src/kernels/kernel-module.ts, the module as base64.
 *
 *   npm run build:kernels           # build and write
 *   node scripts/build-kernels.mjs --check   # build twice: both builds give the same bytes, they equal the committed module,
 *                                            # and the module passes the import, export and instruction checks
 *
 * Needs `rustup` (docs/DEVELOPERS.md, "The WebAssembly kernels"); rustup installs the pinned toolchain and target on first use.
 * Paths are remapped and symbols stripped, so the bytes do not depend on the checkout's location.
 */

import console from "node:console";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, resolve } from "node:path";
import { KERNEL_MEMORY_BYTES, kernelModuleProblems, kernelModuleSource } from "./lib/kernel-module.mjs";

const crate = resolve("src/kernels/rust"), output = resolve("src/kernels/kernel-module.ts");

/** One release build in a fresh target directory; the module's bytes. */
function build() {
  const target = mkdtempSync(join(tmpdir(), "photivra-kernels-"));
  try {
    const flags = ["-C", "target-feature=+simd128", "-C", "link-arg=--export=__heap_base", "-C", `link-arg=--initial-memory=${KERNEL_MEMORY_BYTES}`,
      "-C", `link-arg=--max-memory=${KERNEL_MEMORY_BYTES}`, `--remap-path-prefix=${crate}=kernels`, `--remap-path-prefix=${homedir()}=~`];
    execFileSync("cargo", ["build", "--release", "--quiet", "--locked", "--target", "wasm32-unknown-unknown", "--target-dir", target], {
      cwd: crate, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") } });
    return readFileSync(join(target, "wasm32-unknown-unknown", "release", "photivra_kernels.wasm"));
  } finally { rmSync(target, { recursive: true, force: true }); }
}

const bytes = build(), problems = kernelModuleProblems(bytes), sha256 = createHash("sha256").update(bytes).digest("hex"), source = kernelModuleSource(bytes, sha256);
if (problems.length > 0) { console.error(problems.join("\n")); process.exit(1); }
if (process.argv.includes("--check")) {
  const again = build();
  if (!again.equals(bytes)) { console.error("build-kernels: two builds gave different bytes."); process.exit(1); }
  if (readFileSync(output, "utf8") !== source) { console.error("build-kernels: src/kernels/kernel-module.ts is not what src/kernels/rust builds; run npm run build:kernels."); process.exit(1); }
  console.log(`Kernel module checked: ${bytes.length} bytes, SHA-256 ${sha256}, two builds equal, no imports, allowlisted instructions.`);
} else {
  writeFileSync(output, source);
  console.log(`Kernel module written: ${bytes.length} bytes, SHA-256 ${sha256}.`);
}
