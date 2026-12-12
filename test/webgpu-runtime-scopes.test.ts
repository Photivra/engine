// SPDX-License-Identifier: Apache-2.0
/**
 * #836: a pass's failure reason is its own operation's. Two operations share one runtime on the fake device: A holds a buffer the
 * device could not allocate, and B submits a pass with an invalid binding while A's buffer is still live.
 */
import { describe, expect, it } from "vitest";
import { acquireWebGpuRuntime, BUFFER_USAGE, createComputePipeline, GpuResourceScope, runComputePass, type WebGpuRuntime } from "../src/gpu/webgpu-runtime.js";
import { ImageKernelExecutionError } from "../src/gpu/image-kernel-execution.js";
import { createFakeGpu } from "./helpers/fake-webgpu.js";

const STORAGE_LIMIT = 16 * 1024 * 1024;

async function runtimeOnFakeDevice(failLabel: string): Promise<WebGpuRuntime> {
  const { gpu, controls } = createFakeGpu({ maxStorageBufferBindingSize: STORAGE_LIMIT });
  controls.failAllocation = (label): boolean => label === failLabel;
  const acquired = await acquireWebGpuRuntime(gpu, undefined, undefined);
  if (!("runtime" in acquired)) throw new Error(acquired.message);
  return acquired.runtime;
}

/** The pass's failure reason, or "resolved". */
async function reason(promise: Promise<unknown>): Promise<string> {
  try { await promise; return "resolved"; } catch (error) {
    if (error instanceof ImageKernelExecutionError) return error.reason;
    throw error;
  }
}

/** One pass of `scope` that binds `buffer` (storage) and reads it back. */
async function pass(runtime: WebGpuRuntime, scope: GpuResourceScope, buffer: GPUBuffer, bytes: number): Promise<ArrayBuffer[]> {
  const pipeline = await createComputePipeline(runtime, "photivra-sdr", "// #836 test kernel");
  const group = runtime.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }] });
  return runComputePass(runtime, scope, pipeline, group, [1, 1], [{ buffer, bytes }], undefined);
}

describe("WebGPU runtime: each pass reports its own operation's failure (#836)", () => {
  it("reports B's invalid binding as gpu-validation and A's failed allocation as out-of-memory", async () => {
    const runtime = await runtimeOnFakeDevice("a-input");
    const a = new GpuResourceScope(runtime), b = new GpuResourceScope(runtime);
    try {
      const aInput = a.buffer("a-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      // B's binding exceeds the device's storage-binding limit: a validation error with every one of B's allocations in place.
      const bInput = b.buffer("b-input", STORAGE_LIMIT + 16, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      expect(await reason(pass(runtime, b, bInput, 64))).toBe("gpu-validation");
      expect(await reason(pass(runtime, a, aInput, 64))).toBe("out-of-memory");
    } finally {
      a.release(); b.release();
    }
  });

});
