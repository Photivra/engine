// SPDX-License-Identifier: Apache-2.0
/**
 * #950: the camera rotation without per-call objects. `rotateVectorByAxisAngle` and `applyPhysicalCameraRotation` compute on plain
 * numbers, and `preparePhysicalCameraRotation` / `applyPreparedCameraRotation` prepare one instant's rotation for many vectors. Each
 * is checked bit for bit against the 2.31.0 functions, copied below as they were, on fixed seeded inputs, zero rotations and each
 * axis and direction; and the defocus geometry's `lookOf`, which now uses the prepared form, against the same reference.
 */
import { describe, expect, it } from "vitest";
import { applyPhysicalCameraRotation, applyPreparedCameraRotation, preparePhysicalCameraRotation, resolveProjectionDistanceMm, rotateVectorByAxisAngle } from "../src/motion/camera-rotation.js";
import { prepareDefocusImageSpaceGeometry } from "../src/facade/defocus-image-space-provider.js";
import { lensProjectionDirectionValue } from "../src/camera/lens-projection.js";
import { prepareEnvironmentLensFieldMapping } from "../src/optics/sensor-environment-query.js";

type V = { x: number; y: number; z: number };
type D = { pitch: number; yaw: number; roll: number };
type Direction = "camera-to-reference" | "reference-to-camera";

/** 2.31.0's rotateVectorByAxisAngle, verbatim apart from formatting. */
function referenceRotate(vector: V, axis: V, angleRad: number): V {
  if (angleRad === 0) return { ...vector };
  const cosine = Math.cos(angleRad), sine = Math.sin(angleRad), oneMinusCosine = 1 - cosine;
  const dot = axis.x * vector.x + axis.y * vector.y + axis.z * vector.z;
  const cross = { x: axis.y * vector.z - axis.z * vector.y, y: axis.z * vector.x - axis.x * vector.z, z: axis.x * vector.y - axis.y * vector.x };
  return {
    x: vector.x * cosine + cross.x * sine + axis.x * dot * oneMinusCosine,
    y: vector.y * cosine + cross.y * sine + axis.y * dot * oneMinusCosine,
    z: vector.z * cosine + cross.z * sine + axis.z * dot * oneMinusCosine
  };
}
/** 2.31.0's applyPhysicalCameraRotation. */
function referenceApply(vector: V, d: D, direction: Direction): V {
  const magnitude = Math.hypot(d.pitch, d.yaw, d.roll);
  if (magnitude === 0) return { ...vector };
  return referenceRotate(vector, { x: d.pitch / magnitude, y: d.yaw / magnitude, z: d.roll / magnitude }, direction === "camera-to-reference" ? -magnitude : magnitude);
}

/** A seeded uniform generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const bits = (v: V): number[] => [v.x, v.y, v.z];
const DIRECTIONS: Direction[] = ["camera-to-reference", "reference-to-camera"];

describe("camera rotation without per-call objects (#950)", () => {
  const next = random(950);
  const vectors: V[] = Array.from({ length: 200 }, () => ({ x: next() * 2 - 1, y: next() * 2 - 1, z: next() * 2 - 0.5 }));
  const displacements: D[] = [
    ...Array.from({ length: 60 }, () => ({ pitch: (next() - 0.5) * 0.2, yaw: (next() - 0.5) * 0.2, roll: (next() - 0.5) * 0.6 })),
    { pitch: 0.03, yaw: 0, roll: 0 }, { pitch: 0, yaw: -0.05, roll: 0 }, { pitch: 0, yaw: 0, roll: 1.2 }, { pitch: 1e-300, yaw: 0, roll: 0 }
  ];

  it("gives 2.31.0's bits for every vector, displacement and direction", () => {
    const out = new Float64Array(3);
    for (const d of displacements) for (const direction of DIRECTIONS) {
      const prepared = preparePhysicalCameraRotation(d, direction);
      for (const v of vectors) {
        const expected = bits(referenceApply(v, d, direction));
        expect(bits(applyPhysicalCameraRotation(v, d, direction))).toEqual(expected);
        applyPreparedCameraRotation(prepared, v.x, v.y, v.z, out);
        expect(Array.from(out)).toEqual(expected);
      }
    }
  });

  it("rotates by an axis and angle as 2.31.0 did, and copies the vector at angle zero", () => {
    for (const v of vectors.slice(0, 40)) for (const angle of [0.7, -0.01, 3]) {
      const axis = { x: 0.6, y: -0.8, z: 0 };
      expect(bits(rotateVectorByAxisAngle(v, axis, angle))).toEqual(bits(referenceRotate(v, axis, angle)));
    }
    const v = { x: 1, y: 2, z: 3 }, same = rotateVectorByAxisAngle(v, { x: 0, y: 0, z: 1 }, 0);
    expect(same).toEqual(v);
    expect(same).not.toBe(v);
  });

  it("treats a zero displacement as the identity, keeping the vector's own fields", () => {
    const zero = { pitch: 0, yaw: 0, roll: -0 };
    for (const direction of DIRECTIONS) {
      const prepared = preparePhysicalCameraRotation(zero, direction);
      expect(prepared.length).toBe(0);
      const out = new Float64Array(3);
      applyPreparedCameraRotation(prepared, -0, 2, 3, out);
      expect(Object.is(out[0], -0)).toBe(true);
      expect(Array.from(out.subarray(1))).toEqual([2, 3]);
      const tagged = { x: 1, y: 2, z: 3, tag: "kept" };
      expect(applyPhysicalCameraRotation(tagged, zero, direction)).toEqual(tagged);
    }
  });

  it("keeps the defocus geometry's look directions bit for bit, under rotation and a hand-shake trajectory", () => {
    const base = { focalLengthMm: 50, focusDistanceM: 2, angularVelocityRadPerSec: { pitch: 0.02, yaw: -0.3, roll: 0.05 } };
    const shake = [1, 0.002, 7, 0.25, 2, 0.001, 3, 0.5];
    const lookOf = (shaken: boolean, x: number, y: number, t: number): number[] => {
      const geometry = prepareDefocusImageSpaceGeometry({ ...base, ...(shaken ? { handShake: shake } : {}) } as Parameters<typeof prepareDefocusImageSpaceGeometry>[0]);
      const look = geometry.lookOf(x, y, t);
      return [look.x, look.y, look.z, look.factor];
    };
    for (const shaken of [false, true]) {
      const geometry = prepareDefocusImageSpaceGeometry({ ...base, ...(shaken ? { handShake: shake } : {}) } as Parameters<typeof prepareDefocusImageSpaceGeometry>[0]);
      expect(geometry.timeDependent).toBe(true);
      for (let i = 0; i < 300; i++) {
        const x = (next() - 0.5) * 36, y = (next() - 0.5) * 24, t = [0, 1 / 250, 1 / 125, 0.004 + i * 1e-5][i % 4]!;
        const look = geometry.lookOf(x, y, t);
        // 2.31.0's arithmetic: the captured ray (x/pd, y/pd, 1) rotated camera to reference, projected at pd, normalised.
        const pd = resolveProjectionDistanceMm(50, 2).projectionDistanceMm, w = shaken && t > 0 ? null : base.angularVelocityRadPerSec;
        if (w) {
          const r = referenceApply({ x: x / pd, y: -y / pd, z: 1 }, { pitch: w.pitch * t, yaw: w.yaw * t, roll: w.roll * t }, "camera-to-reference");
          const lx = pd * (r.x / r.z), ly = pd * (r.y / r.z), lz = pd, length = Math.hypot(lx, ly, lz);
          expect([look.x, look.y, look.z]).toEqual([lx / length, ly / length, lz / length]);
        }
        // A fresh geometry (an empty set of prepared instants) gives the same bits as one that has kept them.
        expect([look.x, look.y, look.z, look.factor]).toEqual(lookOf(shaken, x, y, t));
      }
    }
  });

  it("rotates a fisheye's projection directions as 2.31.0 did, and looks straight back outside the image circle", () => {
    // Equisolid angle at 8 mm: the image circle's radius is 2f = 16 mm, inside a 36 × 24 mm frame's corners.
    const lensMapping = prepareEnvironmentLensFieldMapping({ projectionModel: "fisheye-equisolid-angle", radiometricAreaCorrection: "inverse-distortion-jacobian", outsideImageCircle: "backward-ray",
      distortion: { kind: "radial", profile: { normalizationRadiusMm: 21.6, maximumNormalizedRadius: 1.02, coefficients: { k1: 0, k2: 0, k3: 0 } } } });
    const omega = { pitch: 0.1, yaw: 0.2, roll: -0.3 }, t = 1 / 60;
    const geometry = prepareDefocusImageSpaceGeometry({ focalLengthMm: 8, focusDistanceM: 1, angularVelocityRadPerSec: omega, lensMapping });
    const pd = resolveProjectionDistanceMm(8, 1).projectionDistanceMm;
    const inside = geometry.lookOf(5, -3, t), d = lensProjectionDirectionValue("fisheye-equisolid-angle", pd, 5, 3);
    const r = referenceApply(d, { pitch: omega.pitch * t, yaw: omega.yaw * t, roll: omega.roll * t }, "camera-to-reference"), length = Math.hypot(r.x, r.y, r.z);
    expect([inside.x, inside.y, inside.z]).toEqual([r.x / length, r.y / length, r.z / length]);
    const outside = geometry.lookOf(17, 11, t);
    expect([outside.x, outside.y, outside.z]).toEqual([0, 0, -1]);
  });

  it("starts its set of prepared instants again past its size, with the same bits", () => {
    const geometry = prepareDefocusImageSpaceGeometry({ focalLengthMm: 35, focusDistanceM: 3, angularVelocityRadPerSec: { pitch: 0, yaw: 0.4, roll: 0 } } as Parameters<typeof prepareDefocusImageSpaceGeometry>[0]);
    const first = geometry.lookOf(3, -2, 1e-3);
    for (let i = 0; i < 4200; i++) geometry.lookOf(1, 1, i * 1e-6);
    expect(geometry.lookOf(3, -2, 1e-3)).toEqual(first);
  });
});
