// SPDX-License-Identifier: Apache-2.0
/**
 * #951: the coupled rendering's quadrature over the chain (`chain`, its `sum`) forms each node's channels from partial sums of
 * the outer nodes and stores the developed slopes only when the probe reads them. The same operations in the same order: the
 * moments, slopes and node counts of seeded pixels under every coupled choice equal the digests recorded on 2.31.0's function
 * (the release branch before the change), bit for bit. RECORD_CHAIN_DIGESTS=1 prints them instead.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createDisplayViewCoupledRendering, type DisplayViewRenderingChoice } from "../src/facade/display-view-rendering.js";

const MATRIX = [[1.9, -0.75, -0.15], [-0.25, 1.55, -0.3], [0.02, -0.5, 1.48]];
const GAINS = [2.1, 1, 1.6];
const CHOICES: Record<string, DisplayViewRenderingChoice> = {
  "recover-identity-fast": { toneCurve: "identity", highlightMode: "reconstruct", gamutHandling: "clip-components", fast: true },
  "recover-identity-full": { toneCurve: "identity", highlightMode: "reconstruct", gamutHandling: "clip-components", fast: false },
  "recover-reinhard-desaturate-fast": { toneCurve: "positive-reinhard-per-channel", highlightMode: "reconstruct", gamutHandling: "desaturate-to-luminance", fast: true },
  "luminance-clip-fast": { toneCurve: "extended-reinhard-luminance", toneCurveParameters: { whiteLuminance: 4 }, highlightMode: "clip", gamutHandling: "clip-components", fast: true },
  "naka-rushton-recover-full": { toneCurve: "naka-rushton-luminance", toneCurveParameters: { exponent: 1.2, semiSaturation: 0.4, whiteLuminance: 6 },
    highlightMode: "reconstruct", gamutHandling: "desaturate-to-luminance", fast: false }
};
/** Recorded on the release branch at b7098fe (before #951), RECORD_CHAIN_DIGESTS=1. */
const DIGESTS: Record<string, string> = {
  "recover-identity-fast": "51aa8917d88d6c071a7f0bec56240805cf2a178a62e04715c5bb55103a96a7f3",
  "recover-identity-full": "2f0432b139eba5173aa92483f9f778ceed6f34aa47299714aa1d5b764922eeef",
  "recover-reinhard-desaturate-fast": "10ab052bed88259f8c9eeb61a4dfbf94a6c55aa0f82163fc6ccfe3f0a67904c3",
  "luminance-clip-fast": "d843f4db943bf108c90e1074319e66cf37fb8e81ad26084165779d3acdf98646",
  "naka-rushton-recover-full": "c8dd1f33fb9b6961ed9e783347e1a892e600362b41bf84eca9d164bfddb8ba44"
};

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

describe("the chain quadrature keeps its bits (#951)", () => {
  const recorded: Record<string, string> = {};
  for (const [name, choice] of Object.entries(CHOICES)) {
    it(name, () => {
      const coupled = createDisplayViewCoupledRendering(choice, GAINS, 1, MATRIX)!;
      const next = random(951), hash = createHash("sha256");
      const cm = new Float64Array(3), C = new Float64Array(9), hm = new Float64Array(3), hv = new Float64Array(3), A = new Float64Array(9);
      for (let p = 0; p < 160; p++) {
        // Channel means from dark to past the clip, and covariances from none (one node) to full rank, rank one and two.
        for (let k = 0; k < 3; k++) cm[k] = next() * 1.3;
        const s = [next() * 0.08, p % 3 === 0 ? 0 : next() * 0.06, p % 4 === 0 ? 0 : next() * 0.05], r = next() * 0.8 - 0.4;
        C.fill(0);
        if (p % 7 !== 0) {
          C[0] = s[0]! * s[0]!; C[4] = s[1]! * s[1]!; C[8] = s[2]! * s[2]!;
          C[1] = C[3] = r * s[0]! * s[1]!; C[5] = C[7] = r * s[1]! * s[2]! / 2;
        }
        const nodes = coupled.chain(cm, C, hm, hv, A);
        for (const a of [hm, hv, A, Float64Array.of(nodes)]) hash.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
      }
      const digest = hash.digest("hex");
      if (process.env.RECORD_CHAIN_DIGESTS === "1") { recorded[name] = digest; return; }
      expect(digest).toBe(DIGESTS[name]);
    });
  }
  it.runIf(process.env.RECORD_CHAIN_DIGESTS === "1")("prints the digests", () => process.stdout.write(JSON.stringify(recorded, null, 2) + "\n"));
});
