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

  it("reports a failed buffer of a source scope as out-of-memory in a pass of the scope created with it", async () => {
    const runtime = await runtimeOnFakeDevice("a-input");
    const source = new GpuResourceScope(runtime), child = new GpuResourceScope(runtime, source);
    try {
      const input = source.buffer("a-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      expect(await reason(pass(runtime, child, input, 64))).toBe("out-of-memory");
    } finally {
      child.release(); source.release();
    }
  });

  it("reads a cache scope's failed buffer only in the operations created with that cache as a source", async () => {
    const runtime = await runtimeOnFakeDevice("cache-input");
    const cache = new GpuResourceScope(runtime), x = new GpuResourceScope(runtime, cache), y = new GpuResourceScope(runtime);
    try {
      const cached = cache.buffer("cache-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      expect(await reason(pass(runtime, x, cached, 64))).toBe("out-of-memory");
      const yInput = y.buffer("y-input", STORAGE_LIMIT + 16, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      expect(await reason(pass(runtime, y, yInput, 64))).toBe("gpu-validation");
    } finally {
      x.release(); y.release(); cache.release();
    }
  });

  it("reads a source added after construction", async () => {
    const runtime = await runtimeOnFakeDevice("a-input");
    const scope = new GpuResourceScope(runtime), other = new GpuResourceScope(runtime);
    try {
      const input = other.buffer("a-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      scope.sources.push(other);
      expect(await reason(pass(runtime, scope, input, 64))).toBe("out-of-memory");
    } finally {
      scope.release(); other.release();
    }
  });

  it("reads the sources of its sources: a failed buffer two levels up (scope, band, chunk)", async () => {
    const runtime = await runtimeOnFakeDevice("a-input");
    const scope = new GpuResourceScope(runtime), band = new GpuResourceScope(runtime, scope), chunk = new GpuResourceScope(runtime, band);
    try {
      const input = scope.buffer("a-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      expect(await reason(pass(runtime, chunk, input, 64))).toBe("out-of-memory");
    } finally {
      chunk.release(); band.release(); scope.release();
    }
  });

  it("reads nothing of a released source: a later invalid binding is gpu-validation", async () => {
    const runtime = await runtimeOnFakeDevice("a-input");
    const source = new GpuResourceScope(runtime), scope = new GpuResourceScope(runtime, source);
    try {
      source.buffer("a-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      source.release();
      const input = scope.buffer("b-input", STORAGE_LIMIT + 16, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      expect(await reason(pass(runtime, scope, input, 64))).toBe("gpu-validation");
    } finally {
      scope.release(); source.release();
    }
  });

  it("accepts undefined as a source (a material module without a scope): its pass resolves, an invalid binding is gpu-validation", async () => {
    const runtime = await runtimeOnFakeDevice("none");
    const scope = new GpuResourceScope(runtime, undefined);
    try {
      // The fake's photivra-sdr emulation reads bindings 0 to 3; zeroed parameters (binding 0) make it convert no sample.
      const pipeline = await createComputePipeline(runtime, "photivra-sdr", "// #836 test kernel");
      const buffers = [0, 1, 2, 3].map((i) => scope.buffer(`input-${i}`, 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC));
      const group = runtime.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) });
      expect(await reason(runComputePass(runtime, scope, pipeline, group, [1, 1], [{ buffer: buffers[2]!, bytes: 64 }], undefined))).toBe("resolved");
      // A validation error walks the sources: the undefined one holds nothing.
      const over = scope.buffer("over-limit", STORAGE_LIMIT + 16, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      expect(await reason(pass(runtime, scope, over, 64))).toBe("gpu-validation");
    } finally {
      scope.release();
    }
  });

  it("marks a scope failed once one of its own allocations has failed, never for a source's (#887)", async () => {
    const runtime = await runtimeOnFakeDevice("a-input");
    const source = new GpuResourceScope(runtime), scope = new GpuResourceScope(runtime, source);
    try {
      expect(source.failed).toBe(false);
      const input = source.buffer("a-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      scope.buffer("b-input", 64, BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC);
      // The flag is set when the allocation's error scope settles, which a pass awaits before it reports.
      expect(await reason(pass(runtime, scope, input, 64))).toBe("out-of-memory");
      expect(source.failed).toBe(true);
      expect(scope.failed).toBe(false);
    } finally {
      scope.release(); source.release();
    }
  });
});
