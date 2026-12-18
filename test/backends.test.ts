// SPDX-License-Identifier: Apache-2.0
/**
 * 2.32.0 (#948): one backend setting for WebGPU and WebAssembly, engine-wide (`setBackends` / `getBackends`, with
 * `setWebGpuEnabled` / `getWebGpuEnabled` as shorthands of its `webgpu` field) and per call (`backends` on `simulateCapture` and
 * in `prepareDisplayView`'s options). No WebAssembly kernel exists before #897, so `"auto"` reports `"no-kernel"` and the bytes
 * are the same with `wasm` on and off.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createImageKernelAccelerator, getBackends, getWebGpuEnabled, ImageKernelExecutionError, InvalidConfigurationError, prepareDisplayView, setBackends,
  setWebGpuEnabled, simulateCapture, simulateDisplayView, type SimulateCaptureOptions } from "../src/index.js";
import { resolveKernels } from "../src/core/backends.js";
import { parseBackendsOption } from "../src/facade/catalogue-lens-option.js";
import { parsePrepareDisplayViewOptions } from "../src/facade/display-view-gpu.js";
import { createFakeGpu } from "./helpers/fake-webgpu.js";

const REQUEST: SimulateCaptureOptions = { scene: { preset: "siemens-star" }, sensor: { pixelPitchMicrometers: 4 }, output: { width: 24, height: 16 } };
const VIEW = { width: 6, height: 4 };
const JS = { backend: "js", reason: "no-kernel" };

/** The error a promise rejects with. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try { await promise; } catch (error) { return error; }
  throw new Error("expected a rejection");
}

afterEach(() => setBackends({ webgpu: true, wasm: true }));

describe("the engine-wide backend setting (#948)", () => {
  it("is on for both by default, and getBackends returns a copy", () => {
    expect(getBackends()).toEqual({ webgpu: true, wasm: true });
    const copy = getBackends();
    copy.wasm = false;
    expect(getBackends().wasm).toBe(true);
  });

  it("changes only the fields given", () => {
    setBackends({ webgpu: false });
    expect(getBackends()).toEqual({ webgpu: false, wasm: true });
    setBackends({ wasm: false });
    expect(getBackends()).toEqual({ webgpu: false, wasm: false });
    setBackends({});
    expect(getBackends()).toEqual({ webgpu: false, wasm: false });
    setBackends({ webgpu: true, wasm: true });
    expect(getBackends()).toEqual({ webgpu: true, wasm: true });
  });

  it("refuses anything but an object of booleans with the two fields, and then changes nothing", () => {
    for (const value of [undefined, null, true, "wasm", [], [true]]) expect(() => setBackends(value as never)).toThrow("setBackends expects an object { webgpu?, wasm? } of booleans.");
    expect(() => setBackends({ wasm: false, gpu: false } as never)).toThrow("setBackends input has unknown field \"gpu\".");
    expect(() => setBackends({ webgpu: false, wasm: "off" } as never)).toThrow("setBackends wasm must be a boolean.");
    expect(() => setBackends({ webgpu: 0 } as never)).toThrow(InvalidConfigurationError);
    expect(getBackends()).toEqual({ webgpu: true, wasm: true });
  });

  it("shares its webgpu field with setWebGpuEnabled and getWebGpuEnabled", () => {
    setWebGpuEnabled(false);
    expect(getBackends()).toEqual({ webgpu: false, wasm: true });
    setBackends({ webgpu: true });
    expect(getWebGpuEnabled()).toBe(true);
    setBackends({ webgpu: false });
    expect(getWebGpuEnabled()).toBe(false);
    expect(() => setWebGpuEnabled("no" as never)).toThrow("setWebGpuEnabled expects a boolean.");
  });

  it("vetoes the accelerator's GPU as setWebGpuEnabled(false) does", async () => {
    setBackends({ webgpu: false });
    const { gpu, controls } = createFakeGpu();
    const labelled = await createImageKernelAccelerator({ backend: "webgpu-f32", fallback: "cpu-reference", gpu });
    expect([labelled.backend, labelled.fallbackReason]).toEqual(["cpu-reference", "webgpu-disabled"]);
    expect(controls.adapterRequests).toBe(0);
    const error = await rejection(createImageKernelAccelerator({ backend: "webgpu-f32", fallback: "fail", gpu }));
    expect((error as ImageKernelExecutionError).reason).toBe("webgpu-disabled");
  });
});

describe("the WebAssembly decision of a call (#948)", () => {
  it("runs JavaScript with the reason, and require throws it", () => {
    expect(resolveKernels()).toEqual({ requested: "auto", ...JS });
    expect(resolveKernels("auto")).toEqual({ requested: "auto", ...JS });
    expect(resolveKernels("off")).toEqual({ requested: "off", backend: "js", reason: "off" });
    expect(() => resolveKernels("require")).toThrow(ImageKernelExecutionError);
    expect(() => resolveKernels("require")).toThrow("backends { wasm: \"require\" }: no-kernel.");
    setBackends({ wasm: false });
    expect(resolveKernels("auto")).toEqual({ requested: "auto", backend: "js", reason: "disabled" });
    expect(resolveKernels("off")).toEqual({ requested: "off", backend: "js", reason: "off" });
    try { resolveKernels("require"); } catch (error) { expect([(error as ImageKernelExecutionError).reason, (error as Error).message]).toEqual(["disabled", "backends { wasm: \"require\" }: disabled."]); }
    expect.assertions(8);
  });

  it("parses a call's backends", () => {
    expect(parseBackendsOption(undefined, "backends")).toEqual({});
    expect(parseBackendsOption({ webgpu: "off", wasm: "require" }, "backends")).toEqual({ webgpu: "off", wasm: "require" });
    expect(parseBackendsOption({ wasm: undefined }, "backends")).toEqual({ wasm: undefined });
    expect(() => parseBackendsOption("off", "backends")).toThrow(InvalidConfigurationError);
    expect(() => parseBackendsOption({ gpu: "off" }, "backends")).toThrow("Unknown backends field: gpu.");
    expect(() => parseBackendsOption({ wasm: true }, "x.backends")).toThrow("x.backends.wasm must be \"off\", \"auto\" or \"require\".");
  });
});

describe("backends on simulateCapture (#948)", () => {
  it("gives the same bytes with wasm on and off, and reports what ran", async () => {
    const auto = await simulateCapture(REQUEST);
    expect(auto.diagnostics.kernels).toEqual({ requested: "auto", ...JS });
    const off = await simulateCapture({ ...REQUEST, backends: { wasm: "off", webgpu: "off" } });
    expect(off.diagnostics.kernels).toEqual({ requested: "off", backend: "js", reason: "off" });
    expect(Array.from(off.image.samples)).toEqual(Array.from(auto.image.samples));
    setBackends({ wasm: false });
    const disabled = await simulateCapture({ ...REQUEST, backends: { webgpu: "auto" } });
    expect(disabled.diagnostics.kernels).toEqual({ requested: "auto", backend: "js", reason: "disabled" });
    expect(Array.from(disabled.image.samples)).toEqual(Array.from(auto.image.samples));
  });

  it("refuses webgpu \"require\", and wasm \"require\" throws the reason", async () => {
    await expect(simulateCapture({ ...REQUEST, backends: { webgpu: "require" } })).rejects.toThrow("backends.webgpu \"require\": captures and exports run on the CPU.");
    const error = await rejection(simulateCapture({ ...REQUEST, output: { ...REQUEST.output, format: "png" }, backends: { wasm: "require" } }));
    expect(error).toBeInstanceOf(ImageKernelExecutionError);
    expect((error as ImageKernelExecutionError).reason).toBe("no-kernel");
    await expect(simulateCapture({ ...REQUEST, backends: { wasm: "on" } as never })).rejects.toThrow("backends.wasm must be \"off\", \"auto\" or \"require\".");
  });
});

describe("backends on display views (#948)", () => {
  it("takes them in prepareDisplayView's options, not in the view's request", async () => {
    await expect(simulateDisplayView({ ...REQUEST, backends: { wasm: "off" } }, VIEW)).rejects.toThrow("A display view takes backends in prepareDisplayView's options.");
    expect((await simulateDisplayView(REQUEST, VIEW)).diagnostics.kernels).toEqual({ requested: "auto", ...JS });
  });

  it("reports the wasm choice of a prepared view, with the same bytes", async () => {
    const auto = await (await prepareDisplayView(REQUEST)).render(VIEW);
    const off = await (await prepareDisplayView(REQUEST, { backends: { wasm: "off" } })).render(VIEW);
    expect(off.diagnostics.kernels).toEqual({ requested: "off", backend: "js", reason: "off" });
    expect(Array.from(off.image.samples)).toEqual(Array.from(auto.image.samples));
    setBackends({ wasm: false });
    expect((await (await prepareDisplayView(REQUEST)).render(VIEW)).diagnostics.kernels).toEqual({ requested: "auto", backend: "js", reason: "disabled" });
    await expect(prepareDisplayView(REQUEST, { backends: { wasm: "require" } })).rejects.toThrow(ImageKernelExecutionError);
  });

  it("treats backends.webgpu as the gpu option, and refuses both together", async () => {
    expect(parsePrepareDisplayViewOptions({ backends: { webgpu: "off" } }, true)).toEqual({ gpu: "off", gpuDevice: undefined, wasm: undefined });
    expect(parsePrepareDisplayViewOptions({ backends: { webgpu: "require", wasm: "off" } })).toEqual({ gpu: "require", gpuDevice: undefined, wasm: "off" });
    expect(parsePrepareDisplayViewOptions({ backends: { wasm: "off" } }, true).gpu).toBe("auto");
    expect(parsePrepareDisplayViewOptions({ gpu: "auto", backends: {} }).gpu).toBe("auto");
    expect(() => parsePrepareDisplayViewOptions({ gpu: "auto", backends: { webgpu: "auto" } })).toThrow("prepareDisplayView options.gpu and backends.webgpu are one option; give one.");
    expect(() => parsePrepareDisplayViewOptions({ backends: { webgpu: "on" } })).toThrow("prepareDisplayView options.backends.webgpu must be \"off\", \"auto\" or \"require\".");
    expect(() => parsePrepareDisplayViewOptions(7)).toThrow("prepareDisplayView options must be an object { gpu, gpuDevice, backends }.");
    const { gpu } = createFakeGpu();
    setBackends({ webgpu: false });
    const viaBackends = await rejection(prepareDisplayView(REQUEST, { backends: { webgpu: "require" }, gpuDevice: gpu }));
    expect((viaBackends as ImageKernelExecutionError).reason).toBe("webgpu-disabled");
    const prepared = await prepareDisplayView(REQUEST, { backends: { webgpu: "auto" }, gpuDevice: gpu });
    expect((await prepared.render(VIEW)).diagnostics.fast.execution).toMatchObject({ backend: "cpu-reference", fallbackReason: "webgpu-disabled" });
  });
});
