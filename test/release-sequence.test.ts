// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";

import {
  createCancelledReleaseSequence,
  parseGenericBodyExposureCapabilityProfile,
  parseGenericLensExposureCapabilityProfile,
  parseGenericReleaseCapabilityProfile,
  resolveGenericEquipmentExposureCapabilities,
  resolveReleaseSequence,
  resolveGenericEquipmentTierCatalog,
  InvalidConfigurationError,
  type GenericBodyExposureCapabilityProfile,
  type GenericReleaseCapabilityProfile,
  type ReleaseBaseCaptureState,
  type ResolvedGenericEquipmentExposureCapabilities
} from "../src/index.js";

const evidence = (
  ref: string
): readonly [{
  sourceOrigin: "photivra";
  sourceReference: string;
  reuseStatus: "photivra-owned";
}] => [{
  sourceOrigin: "photivra",
  sourceReference: ref,
  reuseStatus: "photivra-owned"
}];

const releaseCapabilities =
(): GenericReleaseCapabilityProfile =>
  parseGenericReleaseCapabilityProfile({
    schemaVersion: "0.1.0",
    profileId: "generic-release",
    profileVersion: "1.0.0",
    scientificStatus: "approximation",
    evidence: evidence("release"),
    supportedDriveModes: {
      value: [
        "single",
        "burst",
        "self-timer"
      ],
      evidence: evidence("drive")
    },
    maximumLogicalFramesPerSequence: {
      value: 20,
      evidence: evidence("frames")
    },
    maximumCadenceFps: {
      value: 10,
      evidence: evidence("cadence")
    },
    minimumInterFrameGapSeconds: {
      value: 0.01,
      evidence: evidence("gap")
    },
    overlappingOrdinaryStillExposures:
      false,
    exposureBracketing: {
      availability: {
        value: "supported",
        evidence: evidence("exposure-bracket")
      },
      supportedAxes: [
        "shutter",
        "iso",
        "aperture"
      ]
    },
    focusBracketing: {
      availability: {
        value: "supported",
        evidence: evidence("focus-bracket")
      }
    }
  });

const exposureCapabilities =
(): ResolvedGenericEquipmentExposureCapabilities => {
  const body =
    parseGenericBodyExposureCapabilityProfile({
      schemaVersion: "0.1.0",
      profileId: "body",
      profileVersion: "1.0.0",
      scientificStatus: "approximation",
      evidence: evidence("body"),
      shutter: {
        durationSecondsRange: {
          value: {
            minimum: 1 / 8000,
            maximum: 30
          },
          evidence: evidence("shutter")
        },
        settingGrid: {
          kind: "continuous-within-range"
        }
      },
      iso: {
        range: {
          value: {
            minimum: 50,
            maximum: 12800
          },
          evidence: evidence("iso")
        },
        settingGrid: {
          kind: "continuous-within-range"
        },
        autoIso: {
          value: "supported",
          evidence: evidence("auto-iso")
        }
      }
    });

  const lens =
    parseGenericLensExposureCapabilityProfile({
      schemaVersion: "0.1.0",
      profileId: "lens",
      profileVersion: "1.0.0",
      scientificStatus: "approximation",
      evidence: evidence("lens"),
      focalLengthMmRange: {
        value: {
          minimum: 50,
          maximum: 50
        },
        evidence: evidence("focal")
      },
      aperture: {
        widestAvailableFNumber: {
          kind: "constant",
          fNumber: {
            value: 1.4,
            evidence: evidence("wide")
          }
        },
        narrowestAvailableFNumber: {
          value: 22,
          evidence: evidence("narrow")
        },
        settingGrid: {
          kind: "continuous-within-range"
        }
      }
    });

  return resolveGenericEquipmentExposureCapabilities({
    bodyProfile: body,
    lensProfile: lens,
    selectedFocalLengthMm: 50
  });
};

const baseState = (): ReleaseBaseCaptureState => ({
  exposure: {
    aperture: 4,
    shutterSeconds: 1 / 125,
    iso: 100
  },
  focus: {
    kind: "finite" as const,
    distanceM: 5
  },
  whiteBalanceStateId: "wb-state-1",
  automation: {
    ae: "locked" as const,
    af: "continuous" as const,
    awb: "locked" as const
  }
});

describe("logical release sequencing", () => {
  it("schedules exactly one logical exposure for a single release", () => {
    const sequence =
      resolveReleaseSequence({
        sequenceId: "single-1",
        releaseRequestTimeSeconds: 10,
        sequenceSeedUint32: 123,
        drive: {
          kind: "single"
        },
        bracket: {
          kind: "none"
        },
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    expect(sequence.frames).toHaveLength(1);
    expect(
      sequence.frames[0]?.exposureStartTimeSeconds
    ).toBe(10);
    expect(
      sequence.frames[0]?.exposureEndTimeSeconds
    ).toBeCloseTo(
      10 + 1 / 125,
      12
    );
    expect(
      sequence.sensorCaptureModeOwnership
    ).toBe(
      "separate-logical-capture-contract"
    );
    expect(
      sequence.whiteBalanceBracketingPhysicalCaptures
    ).toBe(false);
  });

  it("slows a burst rather than scheduling physically overlapping ordinary still exposures", () => {
    const state = baseState();
    state.exposure.shutterSeconds =
      0.2;

    const sequence =
      resolveReleaseSequence({
        sequenceId: "burst-1",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 99,
        drive: {
          kind: "burst",
          frameCount: 3
        },
        bracket: {
          kind: "none"
        },
        requestedCadenceFps: 20,
        baseState: state,
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    expect(sequence.frames).toHaveLength(3);
    expect(
      sequence.frames[1]
        ?.startIntervalFromPreviousSeconds
    ).toBeCloseTo(0.21, 12);
    expect(
      sequence.frames[1]
        ?.timingConstraints
    ).toEqual([
      "exposure-duration",
      "minimum-inter-frame-gap"
    ]);
    expect(
      sequence.frames[1]
        ?.exposureStartTimeSeconds
    ).toBeGreaterThanOrEqual(
      sequence.frames[0]
        ?.exposureEndTimeSeconds ?? 0
    );
  });

  it("derives reproducible but distinct per-frame seeds and scene times", () => {
    const input = {
      sequenceId: "burst-seed",
      releaseRequestTimeSeconds: 2,
      sequenceSeedUint32: 42,
      drive: {
        kind: "burst" as const,
        frameCount: 4
      },
      bracket: {
        kind: "none" as const
      },
      requestedCadenceFps: 5,
      baseState: baseState(),
      releaseCapabilities:
        releaseCapabilities(),
      exposureCapabilities:
        exposureCapabilities()
    };

    const first =
      resolveReleaseSequence(input);
    const second =
      resolveReleaseSequence(input);

    expect(first).toEqual(second);
    expect(
      new Set(
        first.frames.map(
          (frame) =>
            frame.stochasticSeedUint32
        )
      ).size
    ).toBe(4);

    const positions =
      first.frames.map(
        (frame) =>
          3 *
          frame
            .sceneTimeSecondsFromSequenceStart
      );
    expect(
      new Set(positions).size
    ).toBe(4);
  });

  it("applies one self-timer delay before a multi-shot sequence without changing exposure duration", () => {
    const sequence =
      resolveReleaseSequence({
        sequenceId: "timer-1",
        releaseRequestTimeSeconds: 1,
        sequenceSeedUint32: 7,
        drive: {
          kind: "self-timer",
          delaySeconds: 2,
          frameCount: 3
        },
        bracket: {
          kind: "none"
        },
        requestedCadenceFps: 5,
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    expect(
      sequence.frames[0]
        ?.exposureStartTimeSeconds
    ).toBe(3);
    expect(
      sequence.frames[0]
        ?.exposure.shutterSeconds
    ).toBe(1 / 125);
    expect(sequence.frames).toHaveLength(3);
  });

  it("resolves exposure bracketing as physical setting changes rather than post-render brightness changes", () => {
    const sequence =
      resolveReleaseSequence({
        sequenceId: "bracket-exp",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 100,
        drive: {
          kind: "single"
        },
        bracket: {
          kind: "exposure",
          axis: "shutter",
          offsetsStops: [
            -1,
            0,
            1
          ]
        },
        requestedCadenceFps: 5,
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    expect(
      sequence.frames.map(
        (frame) =>
          frame.exposure.shutterSeconds
      )
    ).toEqual([
      1 / 250,
      1 / 125,
      2 / 125
    ]);
    expect(
      sequence.frames.map(
        (frame) =>
          frame
            .exposureBracketOffsetStops
      )
    ).toEqual([
      -1,
      0,
      1
    ]);
  });

  it("uses explicit focus states for focus bracketing without claiming stacked output", () => {
    const sequence =
      resolveReleaseSequence({
        sequenceId: "bracket-focus",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 101,
        drive: {
          kind: "single"
        },
        bracket: {
          kind: "focus",
          focusStates: [
            {
              kind: "finite",
              distanceM: 2
            },
            {
              kind: "finite",
              distanceM: 5
            },
            {
              kind: "infinity"
            }
          ]
        },
        requestedCadenceFps: 4,
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    expect(
      sequence.frames.map(
        (frame) => frame.focus
      )
    ).toEqual([
      {
        kind: "finite",
        distanceM: 2
      },
      {
        kind: "finite",
        distanceM: 5
      },
      {
        kind: "infinity"
      }
    ]);
    expect(
      sequence.sensorCaptureModeOwnership
    ).toBe(
      "separate-logical-capture-contract"
    );
  });

  it("snapshots base state so later UI mutation cannot rewrite scheduled frames", () => {
    const state = baseState();
    const sequence =
      resolveReleaseSequence({
        sequenceId: "snapshot",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 5,
        drive: {
          kind: "single"
        },
        bracket: {
          kind: "none"
        },
        baseState: state,
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    state.exposure.iso = 6400;
    state.focus = {
      kind: "finite",
      distanceM: 20
    };

    expect(
      sequence
        .baseStateSnapshot
        .exposure.iso
    ).toBe(100);
    expect(
      sequence.frames[0]?.focus
    ).toEqual({
      kind: "finite",
      distanceM: 5
    });
    expect(
      Object.isFrozen(sequence)
    ).toBe(true);
  });

  it("returns an explicit cancellation boundary without mutating the scheduled sequence", () => {
    const sequence =
      resolveReleaseSequence({
        sequenceId: "cancel",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 77,
        drive: {
          kind: "burst",
          frameCount: 4
        },
        bracket: {
          kind: "none"
        },
        requestedCadenceFps: 5,
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    const cancelled =
      createCancelledReleaseSequence({
        sequence,
        completedFrameCount: 2,
        // #778: frames end at 0.008, 0.208, 0.408 and 0.608 s; two are complete from 0.208 s until 0.408 s.
        cancelledAtSeconds: 0.3
      });

    expect(cancelled).toMatchObject({
      status: "cancelled",
      completedFrameCount: 2,
      omittedFrameCount: 2,
      sourceSequenceFrameCount: 4,
      sourceSequenceUnmodified: true
    });
    expect(
      cancelled.completedFrames
    ).toEqual(
      sequence.frames.slice(0, 2)
    );
    expect(sequence.status)
      .toBe("scheduled");
  });

  it("fails explicitly on unsupported bracket combinations instead of falling back", () => {
    expect(() =>
      resolveReleaseSequence({
        sequenceId: "bad-combo",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 1,
        drive: {
          kind: "burst",
          frameCount: 3
        },
        bracket: {
          kind: "exposure",
          axis: "iso",
          offsetsStops: [
            -1,
            0,
            1
          ]
        },
        requestedCadenceFps: 5,
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      })
    ).toThrow(
      "does not combine burst drive with bracketing"
    );

    const unsupported =
      parseGenericReleaseCapabilityProfile({
        ...releaseCapabilities(),
        exposureBracketing: {
          availability: {
            value: "unsupported",
            evidence: evidence("no-bracket")
          },
          supportedAxes: []
        }
      });

    expect(() =>
      resolveReleaseSequence({
        sequenceId: "unsupported",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 1,
        drive: {
          kind: "single"
        },
        bracket: {
          kind: "exposure",
          axis: "iso",
          offsetsStops: [0]
        },
        baseState: baseState(),
        releaseCapabilities:
          unsupported,
        exposureCapabilities:
          exposureCapabilities()
      })
    ).toThrow(
      "Exposure bracketing is not supported"
    );
  });
});


describe("release sequence fail-closed boundaries", () => {
  it("rejects malformed release capability profiles", () => {
    expect(() =>
      parseGenericReleaseCapabilityProfile({
        ...releaseCapabilities(),
        schemaVersion: "9.9.9"
      })
    ).toThrow("schemaVersion");

    expect(() =>
      parseGenericReleaseCapabilityProfile({
        ...releaseCapabilities(),
        scientificStatus: "calibrated"
      })
    ).toThrow("scientificStatus");

    expect(() =>
      parseGenericReleaseCapabilityProfile({
        ...releaseCapabilities(),
        overlappingOrdinaryStillExposures: true
      })
    ).toThrow("overlappingOrdinaryStillExposures");

    expect(() =>
      parseGenericReleaseCapabilityProfile({
        ...releaseCapabilities(),
        exposureBracketing: {
          availability: {
            value: "unsupported",
            evidence: evidence("unsupported")
          },
          supportedAxes: ["iso"]
        }
      })
    ).toThrow("must not declare supported axes");
  });

  it("rejects sequence counts and settings outside declared capabilities", () => {
    const limited =
      parseGenericReleaseCapabilityProfile({
        ...releaseCapabilities(),
        maximumLogicalFramesPerSequence: {
          value: 2,
          evidence: evidence("limit-2")
        }
      });

    expect(() =>
      resolveReleaseSequence({
        sequenceId: "too-many",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 1,
        drive: {
          kind: "burst",
          frameCount: 3
        },
        bracket: {
          kind: "none"
        },
        requestedCadenceFps: 5,
        baseState: baseState(),
        releaseCapabilities: limited,
        exposureCapabilities:
          exposureCapabilities()
      })
    ).toThrow("exceeds the release capability profile");

    expect(() =>
      resolveReleaseSequence({
        sequenceId: "bad-bracket-setting",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 2,
        drive: {
          kind: "single"
        },
        bracket: {
          kind: "exposure",
          axis: "iso",
          offsetsStops: [10]
        },
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      })
    ).toThrow("lies outside the resolved equipment capability range");
  });

  it("rejects ambiguous cancellation boundaries", () => {
    const sequence =
      resolveReleaseSequence({
        sequenceId: "cancel-validation",
        releaseRequestTimeSeconds: 0,
        sequenceSeedUint32: 3,
        drive: {
          kind: "burst",
          frameCount: 2
        },
        bracket: {
          kind: "none"
        },
        requestedCadenceFps: 5,
        baseState: baseState(),
        releaseCapabilities:
          releaseCapabilities(),
        exposureCapabilities:
          exposureCapabilities()
      });

    expect(() =>
      createCancelledReleaseSequence({
        sequence,
        completedFrameCount: 1.5,
        cancelledAtSeconds: 0.25
      })
    ).toThrow("safe integer");

    expect(() =>
      createCancelledReleaseSequence({
        sequence,
        completedFrameCount: 3,
        cancelledAtSeconds: 0.25
      })
    ).toThrow("must not exceed");

    expect(() =>
      createCancelledReleaseSequence({
        sequence,
        completedFrameCount: 1,
        cancelledAtSeconds:
          Number.POSITIVE_INFINITY
      })
    ).toThrow("must be finite");
  });
});

/** The fixture's body with nominal (discrete) ISO and shutter grids. */
const discreteCapabilities = (iso: readonly number[], shutter?: readonly number[]): ResolvedGenericEquipmentExposureCapabilities => {
  const tier = resolveGenericEquipmentTierCatalog({ presetVersion: "2.0.0" }).find((p) => p.tier === "professional")!;
  const body = tier.body.exposure as GenericBodyExposureCapabilityProfile;
  return resolveGenericEquipmentExposureCapabilities({
    bodyProfile: parseGenericBodyExposureCapabilityProfile({ ...body,
      iso: { ...body.iso, settingGrid: { kind: "discrete-values", values: { value: iso, evidence: evidence("nominal-iso") } } },
      ...(shutter ? { shutter: { ...body.shutter, settingGrid: { kind: "discrete-values", values: { value: shutter, evidence: evidence("nominal-shutter") } } } } : {}) }),
    lensProfile: tier.lens.exposure, selectedFocalLengthMm: tier.lens.exposure.focalLengthMmRange.value.minimum });
};
const bracketed = (exposureCapabilities: ResolvedGenericEquipmentExposureCapabilities, axis: "iso" | "shutter", offsetsStops: number[],
  exposure: Partial<ReleaseBaseCaptureState["exposure"]>): ReturnType<typeof resolveReleaseSequence> => {
  const tier = resolveGenericEquipmentTierCatalog({ presetVersion: "2.0.0" }).find((p) => p.tier === "professional")!;
  return resolveReleaseSequence({ sequenceId: "bracket", releaseRequestTimeSeconds: 0, sequenceSeedUint32: 1, drive: { kind: "single" },
    bracket: { kind: "exposure", axis, offsetsStops }, requestedCadenceFps: 2, baseState: { ...baseState(), exposure: { ...baseState().exposure, aperture: 8, ...exposure } },
    releaseCapabilities: tier.body.release, exposureCapabilities });
};

describe("brackets on nominal setting grids (#680)", () => {
  const thirds = [100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400];
  it("takes the nearest nominal ISO within 1/12 stop and reports the realized offset", () => {
    const caps = discreteCapabilities(thirds);
    const a = bracketed(caps, "iso", [-1 / 3, 0, 1 / 3], { iso: 400 });
    expect(a.frames.map((f) => f.exposure.iso)).toEqual([320, 400, 500]);
    expect(a.frames.map((f) => f.exposureBracketOffsetStops)).toEqual([-1 / 3, 0, 1 / 3]);
    expect(a.frames[0]!.exposureBracketRealizedOffsetStops).toBe(Math.log2(320 / 400));
    expect(a.frames[1]!.exposureBracketRealizedOffsetStops).toBeUndefined();
    expect(bracketed(caps, "iso", [-2 / 3, 0, 2 / 3], { iso: 400 }).frames.map((f) => f.exposure.iso)).toEqual([250, 400, 640]);
    expect(bracketed(caps, "iso", [0, 1, 3], { iso: 160 }).frames.map((f) => f.exposure.iso)).toEqual([160, 320, 1250]);
    // 400 · 2^0.5 = 565.7 lies 0.18 stop from 500 and from 640: refused as before.
    expect(() => bracketed(caps, "iso", [0, 0.5], { iso: 400 })).toThrow("frames[1].exposure.iso is not present in the resolved equipment setting grid.");
  });
  it("snaps a whole-stop bracket on a nominal shutter grid", () => {
    const caps = discreteCapabilities(thirds, [1 / 250, 1 / 125, 1 / 60, 1 / 8, 1 / 4, 1 / 2]);
    const s = bracketed(caps, "shutter", [-1, 0, 1], { shutterSeconds: 1 / 125, iso: 400 });
    expect(s.frames.map((f) => f.exposure.shutterSeconds)).toEqual([1 / 250, 1 / 125, 1 / 60]);
    expect(s.frames[2]!.exposureBracketRealizedOffsetStops).toBe(Math.log2((1 / 60) / (1 / 125)));
    const exact = bracketed(caps, "shutter", [-1, 0, 1], { shutterSeconds: 1 / 4, iso: 400 });
    expect(exact.frames.map((f) => f.exposure.shutterSeconds)).toEqual([1 / 8, 1 / 4, 1 / 2]);
    expect(exact.frames.every((f) => f.exposureBracketRealizedOffsetStops === undefined)).toBe(true);
  });
});

describe("bracket policy and sub-object validation (#720, capture-20)", () => {
  const input = (patch: Record<string, unknown>): Parameters<typeof resolveReleaseSequence>[0] => ({ sequenceId: "v", releaseRequestTimeSeconds: 0,
    sequenceSeedUint32: 1, drive: { kind: "single" }, bracket: { kind: "none" }, requestedCadenceFps: 2, baseState: baseState(), releaseCapabilities: releaseCapabilities(),
    exposureCapabilities: exposureCapabilities(), ...patch } as never);
  const focusStates = [{ kind: "finite", distanceM: 1 }, { kind: "finite", distanceM: 2 }, { kind: "infinity" }];
  const holey = [...focusStates];
  delete holey[1];
  it("refuses an unknown bracket kind, a missing kind and a list that is not a dense array", () => {
    const noFocus = parseGenericReleaseCapabilityProfile({ ...releaseCapabilities(), focusBracketing: { availability: { value: "unsupported", evidence: evidence("none") } } });
    expect(() => resolveReleaseSequence(input({ releaseCapabilities: noFocus, bracket: { kind: "focus", focusStates } }))).toThrow("Focus bracketing is not supported");
    for (const bracket of [{ kind: "Focus", focusStates }, { kind: "white-balance", focusStates }, { focusStates }]) {
      expect(() => resolveReleaseSequence(input({ releaseCapabilities: noFocus, bracket }))).toThrow(InvalidConfigurationError);
    }
    for (const bracket of [{ kind: "focus", focusStates: { length: NaN } }, { kind: "focus", focusStates: { length: 2.5, 0: focusStates[0], 1: focusStates[1], 2: focusStates[2] } },
      { kind: "focus", focusStates: holey }, { kind: "exposure", axis: "iso", offsetsStops: { length: 2, 0: 0, 1: 1 } },
      { kind: "exposure", axis: "iso", offsetsStops: [0, 1], focusStates }, { kind: "none", axis: "iso" }]) {
      expect(() => resolveReleaseSequence(input({ bracket }))).toThrow(InvalidConfigurationError);
    }
    expect(resolveReleaseSequence(input({ bracket: { kind: "focus", focusStates } })).frames).toHaveLength(3);
  });
  it("refuses a missing or malformed sub-object with a domain error", () => {
    for (const key of ["drive", "bracket", "baseState", "releaseCapabilities", "exposureCapabilities"]) {
      expect(() => resolveReleaseSequence(input({ [key]: undefined }))).toThrow(InvalidConfigurationError);
    }
    const { automation: _a, ...noAutomation } = baseState(), { exposure: _e, ...noExposure } = baseState();
    void _a; void _e;
    for (const state of [noAutomation, noExposure, { ...baseState(), automation: { ae: 7 } }, { ...baseState(), automation: { ae: "locked", af: "locked", awb: "locked", x: 1 } },
      { ...baseState(), exposure: { ...baseState().exposure, extra: 1 } }]) {
      expect(() => resolveReleaseSequence(input({ baseState: state })), JSON.stringify(state)).toThrow(InvalidConfigurationError);
    }
    expect(() => resolveReleaseSequence(input({ baseState: { ...baseState(), automation: { ae: "auto", af: "locked", awb: "locked" } } }))).toThrow(InvalidConfigurationError);
  });
});


describe("release timing at very large request times (capture-30, #698)", () => {
  const burst = (releaseRequestTimeSeconds: number): ReturnType<typeof resolveReleaseSequence> => resolveReleaseSequence({ sequenceId: "late-1", releaseRequestTimeSeconds, sequenceSeedUint32: 7,
    drive: { kind: "burst", frameCount: 3 }, bracket: { kind: "none" }, requestedCadenceFps: 5, baseState: baseState(),
    releaseCapabilities: releaseCapabilities(), exposureCapabilities: exposureCapabilities() });
  it("refuses frames that would collapse to zero-length exposures and keeps increasing times at 1e9 s", () => {
    for (const t of [1e15, 1e16]) expect(() => burst(t), String(t)).toThrow("Resolved release-sequence timing is not representable at this request time.");
    const frames = burst(1e9).frames;
    for (const [k, f] of frames.entries()) {
      expect(f.exposureEndTimeSeconds).toBeGreaterThan(f.exposureStartTimeSeconds);
      if (k > 0) expect(f.exposureStartTimeSeconds).toBeGreaterThanOrEqual(frames[k - 1]!.exposureEndTimeSeconds);
    }
  });
});

describe("createCancelledReleaseSequence checks its sequence (capture-32, #698)", () => {
  it("refuses a cancelled record, a missing sequence and a non-array frame list", () => {
    const sequence = resolveReleaseSequence({ sequenceId: "c-1", releaseRequestTimeSeconds: 0, sequenceSeedUint32: 7, drive: { kind: "burst", frameCount: 3 },
      bracket: { kind: "none" }, requestedCadenceFps: 5, baseState: baseState(), releaseCapabilities: releaseCapabilities(), exposureCapabilities: exposureCapabilities() });
    const cancelled = createCancelledReleaseSequence({ sequence, completedFrameCount: 1, cancelledAtSeconds: 0.1 });
    for (const bad of [cancelled, undefined, null, { status: "scheduled", frames: "abcd", sequenceId: 7 }, { ...sequence, frames: "abcd" }, { ...sequence, sequenceId: 7 }])
      expect(() => createCancelledReleaseSequence({ sequence: bad as never, completedFrameCount: 1, cancelledAtSeconds: 0.1 }), JSON.stringify(bad)?.slice(0, 40)).toThrow(InvalidConfigurationError);
  });
});

describe("createCancelledReleaseSequence checks the cancel time against the completed count (#778)", () => {
  it("accepts a time between the end of the last completed frame and the end of the next, and refuses others", () => {
    // Frames start at 0.5, 0.7 and 0.9 s (release request 0.5 s, 5 fps) and end 1/125 s later.
    const sequence = resolveReleaseSequence({ sequenceId: "c-778", releaseRequestTimeSeconds: 0.5, sequenceSeedUint32: 7, drive: { kind: "burst", frameCount: 3 },
      bracket: { kind: "none" }, requestedCadenceFps: 5, baseState: baseState(), releaseCapabilities: releaseCapabilities(), exposureCapabilities: exposureCapabilities() });
    const ends = sequence.frames.map((f) => f.exposureEndTimeSeconds);
    const cancel = (completedFrameCount: number, cancelledAtSeconds: number): unknown => createCancelledReleaseSequence({ sequence, completedFrameCount, cancelledAtSeconds });
    const message = "cancelledAtSeconds must not be before the release request";
    // Valid: at the request with nothing complete, at a frame's end (that frame complete), just before the next end, after the last frame.
    for (const [count, at] of [[0, 0.5], [0, ends[0]! - 1e-6], [1, ends[0]!], [2, ends[2]! - 1e-6], [3, ends[2]!], [3, 10]] as const)
      expect(() => cancel(count, at), count + " at " + at).not.toThrow();
    // Invalid: before the request, a completed count the time has not reached, a count lower than the frames already ended.
    for (const [count, at] of [[0, 0.4], [1, ends[0]! - 1e-6], [3, ends[2]! - 1e-6], [0, ends[0]!], [1, 0.9], [2, 5]] as const)
      expect(() => cancel(count, at), count + " at " + at).toThrow(message);
  });
});
