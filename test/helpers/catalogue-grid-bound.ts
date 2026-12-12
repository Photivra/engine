// SPDX-License-Identifier: Apache-2.0
/**
 * #855: the catalogue lens's field grid against each site's exact kernels, read at every site of stated parts of a frame (no stride:
 * docs/LENS_CATALOGUE.md, "Accuracy against the exact method"). The bound's form: the largest absolute difference as a share of the
 * peak P (the largest exact value of the sites read), and the largest share of a site's own value over the sites at or above a floor
 * times P. The relative figure over all sites is reported, not bounded.
 */
import { simulateCapture, type SimulateCaptureOptions } from "../../src/index.js";
import { createCatalogueLensSignal, setCatalogueLensSignalTestHook, type CatalogueLensSignalInput } from "../../src/facade/catalogue-lens-signal.js";

/** A rectangle of native sites, [x0, x1) × [y0, y1); a bound past the frame is clamped. */
export interface SitePart { x0: number; y0: number; x1: number; y1: number }
export interface GridDifference {
  /** Largest |grid − exact| / P. */
  ofPeak: number;
  /** Largest |grid − exact| / exact over the sites whose exact value is at least floor × P. */
  relative: number;
  /** Largest |grid − exact| / exact over every site read with a positive value (reported, not bounded). */
  relativeAll: number;
  /** The site of the largest absolute difference. */
  at: [number, number];
  sites: number;
  columns: number;
  rows: number;
}

/** The signal input the capture builds for `options` (its first one). */
export async function catalogueSignalInput(options: SimulateCaptureOptions): Promise<CatalogueLensSignalInput> {
  let captured: CatalogueLensSignalInput | undefined;
  setCatalogueLensSignalTestHook({ onInput: (input) => { captured ??= input; } });
  try { await simulateCapture(options); } finally { setCatalogueLensSignalTestHook(undefined); }
  if (!captured) throw new Error("the capture built no catalogue lens signal");
  return captured;
}

/** Every site of the parts, each once. */
export function partSites(parts: readonly SitePart[], width: number, height: number): Int32Array {
  const seen = new Uint8Array(width * height), out: number[] = [];
  for (const p of parts) for (let y = Math.max(0, p.y0); y < Math.min(height, p.y1); y++) for (let x = Math.max(0, p.x0); x < Math.min(width, p.x1); x++) {
    const k = y * width + x;
    if (!seen[k]) { seen[k] = 1; out.push(k); }
  }
  return Int32Array.from(out);
}

/** The exact kernels' value at each site of `sites` (resolved once, then compared with any number of grids). */
export function exactValues(input: CatalogueLensSignalInput, sites: Int32Array): Float64Array {
  const exact = createCatalogueLensSignal({ ...input, exactKernels: true }), W = input.nativeWidth, out = new Float64Array(sites.length);
  for (let i = 0; i < sites.length; i++) out[i] = exact.site(sites[i]! % W, Math.floor(sites[i]! / W));
  return out;
}

/**
 * The exact values of several inputs of one lens and frame (one per chart) at each site, read site by site in turn, so that a kernel
 * memo (the recorded measurement's) resolves each site's kernels once for all of them.
 */
export function exactValuesTogether(inputs: readonly CatalogueLensSignalInput[], sites: Int32Array): Float64Array[] {
  const signals = inputs.map((input) => createCatalogueLensSignal({ ...input, exactKernels: true })), out = inputs.map(() => new Float64Array(sites.length)), W = inputs[0]!.nativeWidth;
  for (let i = 0; i < sites.length; i++) { const x = sites[i]! % W, y = Math.floor(sites[i]! / W); for (let k = 0; k < signals.length; k++) out[k]![i] = signals[k]!.site(x, y); }
  return out;
}

/** The grid of `input` (with `change` applied) against the exact values, at the given floor of the peak. */
export function gridDifference(input: CatalogueLensSignalInput, sites: Int32Array, exact: Float64Array, floor: number, change: Partial<CatalogueLensSignalInput> = {}): GridDifference {
  const grid = createCatalogueLensSignal({ ...input, ...change, exactKernels: false }), W = input.nativeWidth;
  let peak = 0;
  for (const e of exact) peak = Math.max(peak, e);
  let worst = 0, relative = 0, relativeAll = 0, at: [number, number] = [0, 0];
  for (let i = 0; i < sites.length; i++) {
    const x = sites[i]! % W, y = Math.floor(sites[i]! / W), e = exact[i]!, d = Math.abs(grid.site(x, y) - e);
    if (d > worst) { worst = d; at = [x, y]; }
    if (e > 0) { const r = d / e; relativeAll = Math.max(relativeAll, r); if (e >= floor * peak) relative = Math.max(relative, r); }
  }
  return { ofPeak: worst / peak, relative, relativeAll, at, sites: sites.length, columns: grid.grid.columns, rows: grid.grid.rows };
}

/** One line for a test's log or a commit body. */
export function describeDifference(name: string, d: GridDifference): string {
  return `${name}: grid ${d.columns} × ${d.rows}, ${d.sites} sites, of peak ${d.ofPeak.toExponential(2)} at (${d.at[0]}, ${d.at[1]}), ` +
    `own value ${(d.relative * 100).toFixed(3)} % from the floor, ${(d.relativeAll * 100).toFixed(3)} % over all sites`;
}
