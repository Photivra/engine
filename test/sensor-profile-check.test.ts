// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { InvalidConfigurationError, SENSOR_PROFILE_ISO_MARKINGS, SENSOR_PROFILES, calculateSensorProfileFrame, parseSensorProfile, resolveSensorProfile,
  resolveSensorProfileIsoSettings, simulateCapture, type SensorProfile, type SimulateCaptureResult } from "../src/index.js";
import { scaledTimeout } from "./helpers/test-timeout.js";

// 2.32.0: the sensor profile record check, exported (#938); its ranges are the capture's (#939); it checks a read-once copy (#940).
const capture = (profile: unknown, fixedPatternNoise = false): Promise<SimulateCaptureResult> => simulateCapture({ scene: { preset: "uniform" }, fast: true, output: { width: 8, height: 8 },
  sensor: { spectralStepNanometers: 100, profile: profile as SensorProfile, ...(fixedPatternNoise ? { fixedPatternNoise: true } : {}) } });
const refused = (fn: () => unknown, message: string): void => {
  expect(fn).toThrow(InvalidConfigurationError);
  expect(fn).toThrow(message);
};
const assumption = (r: { assumptions: readonly { id: string; value: unknown }[] }, id: string): Record<string, unknown> =>
  r.assumptions.find((a) => a.id === id)?.value as Record<string, unknown>;
const isDeepFrozen = (value: unknown): boolean => typeof value !== "object" || value === null || Object.isFrozen(value) && Object.values(value).every(isDeepFrozen);

/** A seeded record with every field drawn within the check's ranges (Park–Miller generator, seed fixed). */
function seededRecords(count: number, seed: number): Record<string, unknown>[] {
  let state = seed;
  const random = (): number => (state = state * 48271 % 2147483647) / 2147483647;
  const logUniform = (low: number, high: number): number => Math.exp(Math.log(low) + random() * (Math.log(high) - Math.log(low)));
  const base = SENSOR_PROFILES[0]!, iso = SENSOR_PROFILE_ISO_MARKINGS;
  return Array.from({ length: count }, (_, i) => {
    const baseIndex = Math.floor(random() * 20), maximumIndex = baseIndex + Math.floor(random() * (iso.length - baseIndex));
    const switchIndex = baseIndex + 1 + Math.floor(random() * (iso.length - baseIndex - 1));
    const fullWell = logUniform(100, 1e10), analogGain = logUniform(1, 1024), dual = random() < 0.5, readNoise = random() * 100;
    // With a switch: its storage limit between the charge the switch ISO needs and the full well (the switch may be above maximumIso).
    const need = fullWell / Math.min(iso[switchIndex]! / iso[baseIndex]!, analogGain);
    return { ...base, id: "seeded-" + i, sensorWidthMm: logUniform(1, 100), sensorHeightMm: logUniform(1, 100), pixelsWide: Math.ceil(logUniform(1, 1e5)),
      pixelsHigh: Math.ceil(logUniform(1, 1e5)), pixelPitchMicrometers: logUniform(0.5, 100), peakQuantumEfficiency: 0.05 + random() * 0.85, fullWellElectrons: fullWell,
      adcBitDepth: [12, 14, 16][Math.floor(random() * 3)], baseIso: iso[baseIndex], maximumIso: iso[maximumIndex], maximumAnalogGain: analogGain, readoutSeconds: logUniform(1e-6, 1),
      readNoise: dual ? { lowGainElectrons: readNoise, highGainElectrons: random() * 100, highGainFromIso: iso[switchIndex] } :
        { lowGainElectrons: readNoise, highGainElectrons: readNoise, highGainFromIso: null },
      highGainFullWellElectrons: dual ? Math.max(1, need + random() * (fullWell - need)) : null,
      fixedPattern: { prnu: random() * 0.5, dsnu: random() * 5, hotPixelFraction: random(), hotPixelMultiplier: logUniform(1, 1e4), rowElectrons: random() * 100,
        columnElectrons: random() * 100 }, fixedLenses: null };
  });
}

describe("parseSensorProfile (#938)", () => {
  it("is exported, accepts every catalogue profile and returns a frozen plain-data copy equal to it", () => {
    for (const profile of SENSOR_PROFILES) {
      const checked = parseSensorProfile(profile);
      expect(checked).toEqual(profile);
      expect(checked).not.toBe(profile);
      expect(isDeepFrozen(checked)).toBe(true);
      expect(JSON.parse(JSON.stringify(checked))).toEqual(checked);
    }
    const own = structuredClone(resolveSensorProfile("aps-c-26mp-bsi-2020s")) as SensorProfile;
    parseSensorProfile(own);
    expect(Object.isFrozen(own)).toBe(false);
  });

  it("names the field under the path given (default sensor.profile)", () => {
    const phone = resolveSensorProfile("phone-50mp-stacked");
    refused(() => parseSensorProfile({ ...phone, fullWellElectrons: 50 }), "sensor.profile.fullWellElectrons must be a number from 100 to 10000000000.");
    refused(() => parseSensorProfile({ ...phone, fullWellElectrons: 50 }, "own"), "own.fullWellElectrons must be a number from 100 to 10000000000.");
    refused(() => parseSensorProfile({ ...phone, maker: "x" }, "own"), 'own has unknown field "maker".');
    refused(() => parseSensorProfile({ ...phone, fixedPattern: { ...phone.fixedPattern, extra: 1 } }, "own"), 'own.fixedPattern has unknown field "extra".');
    refused(() => parseSensorProfile("phone", "own"), "own must be an object.");
    refused(() => parseSensorProfile([phone], "own"), "own must be an object.");
  });

  // #939: before 2.32.0 the check allowed PRNU to 1, DSNU to 100 and any high-gain storage limit up to the full well; the capture refused them.
  it("refuses what the capture refuses: PRNU above 0.5, DSNU above 5, a high-gain storage limit below the switch ISO's charge (#939)", async () => {
    const full = resolveSensorProfile("full-frame-24mp-bsi-2020s"), n = full.readNoise;
    const need = full.fullWellElectrons / Math.min(n.highGainFromIso! / full.baseIso, full.maximumAnalogGain);
    const cases: [Record<string, unknown>, string][] = [
      [{ ...full, fixedPattern: { ...full.fixedPattern, prnu: 0.51 } }, "sensor.profile.fixedPattern.prnu must be a number from 0 to 0.5."],
      [{ ...full, fixedPattern: { ...full.fixedPattern, dsnu: 5.1 } }, "sensor.profile.fixedPattern.dsnu must be a number from 0 to 5."],
      [{ ...full, highGainFullWellElectrons: need * 0.999 }, "sensor.profile: a dual-gain switch above baseIso needs highGainFullWellElectrons from the charge at the switch ISO to the full well"]
    ];
    for (const [record, message] of cases) {
      refused(() => parseSensorProfile(record), message);
      await expect(capture(record)).rejects.toThrow(message);
      refused(() => resolveSensorProfileIsoSettings(record as never), message.replace("sensor.profile", "profile"));
      refused(() => calculateSensorProfileFrame({ profile: record as never, width: 16, height: 16 }), message.replace("sensor.profile", "profile"));
    }
    // At each limit the record is accepted, by the check and by the capture.
    const atLimits = [{ ...full, fixedPattern: { ...full.fixedPattern, prnu: 0.5, dsnu: 5 } }, { ...full, highGainFullWellElectrons: need }];
    for (const record of atLimits) {
      expect(() => parseSensorProfile(record)).not.toThrow();
      await expect(capture(record, true)).resolves.toBeDefined();
    }
    // A switch above maximumIso is never used, so its storage limit is not held to it.
    const unused = { ...full, maximumIso: 1600, readNoise: { ...n, highGainFromIso: 3200 }, highGainFullWellElectrons: 1 };
    expect(() => parseSensorProfile(unused)).not.toThrow();
    await expect(capture(unused)).resolves.toBeDefined();
  }, scaledTimeout(60_000));

  // #939's reproduction: before 2.32.0, 16 of 600 such captures succeeded. Every record the check accepts must render.
  it("accepts only records the capture accepts: 160 seeded in-range records, with and without fixed-pattern noise (#939)", async () => {
    const records = seededRecords(160, 20261214);
    let accepted = 0;
    for (const record of records) {
      try { parseSensorProfile(record); } catch { continue; }
      accepted++;
      for (const fixedPatternNoise of [false, true]) await expect(capture(record, fixedPatternNoise), String(record.id)).resolves.toBeDefined();
    }
    // The generator draws within the check's ranges and rules, so the check accepts every record.
    expect(accepted).toBe(records.length);
  }, scaledTimeout(120_000));

  // #940: the check reads each field once and checks a copy; the capture uses the copy.
  it("reads each field of the caller's record once, and the capture uses what it checked (#940)", async () => {
    const base = resolveSensorProfile("full-frame-24mp-fsi-2010s");
    let reads = 0;
    const record: Record<string, unknown> = { ...base };
    Object.defineProperty(record, "readoutSeconds", { enumerable: true, get: () => (reads++ === 0 ? 0.01 : 50) });
    const result = await capture(record);
    expect(reads).toBe(1);
    expect(assumption(result, "sensor.profile").readoutSeconds).toBe(0.01);
    reads = 0;
    expect(parseSensorProfile(record).readoutSeconds).toBe(0.01);
    expect(reads).toBe(1);
    let nestedReads = 0;
    const fixedPattern: Record<string, unknown> = { ...base.fixedPattern };
    Object.defineProperty(fixedPattern, "prnu", { enumerable: true, get: () => (nestedReads++ === 0 ? 0.01 : 0.9) });
    expect(parseSensorProfile({ ...base, fixedPattern }).fixedPattern.prnu).toBe(0.01);
    expect(nestedReads).toBe(1);
  }, scaledTimeout(60_000));

  it("treats an inherited or non-enumerable field as missing (#940)", async () => {
    const base = resolveSensorProfile("full-frame-24mp-fsi-2010s");
    refused(() => parseSensorProfile(Object.create({ ...base })), "sensor.profile.");
    await expect(capture(Object.create({ ...base }))).rejects.toThrow("is required.");
    const { readoutSeconds, ...rest } = base;
    const inherited = Object.assign(Object.create({ readoutSeconds }), rest);
    refused(() => parseSensorProfile(inherited), "sensor.profile.readoutSeconds is required.");
    await expect(capture(inherited)).rejects.toThrow("sensor.profile.readoutSeconds is required.");
    const hidden: Record<string, unknown> = { ...rest };
    Object.defineProperty(hidden, "readoutSeconds", { value: readoutSeconds, enumerable: false });
    refused(() => parseSensorProfile(hidden), "sensor.profile.readoutSeconds is required.");
    const nested = { ...base, readNoise: Object.create(base.readNoise) };
    refused(() => parseSensorProfile(nested), "sensor.profile.readNoise.lowGainElectrons is required.");
  }, scaledTimeout(60_000));

  it("copies a provenance key named __proto__ as a key, without changing the copy's prototype", () => {
    const base = resolveSensorProfile("full-frame-24mp-fsi-2010s");
    const record = JSON.parse(JSON.stringify(base).replace('"provenance":{', '"provenance":{"__proto__":"design",')) as Record<string, unknown>;
    const checked = parseSensorProfile(record);
    expect(Object.hasOwn(checked.provenance, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(checked.provenance)).toBe(Object.prototype);
  });
});

// #941: a profile whose ISO range ends below ISO 100 rendered only with a manual ISO.
describe("a sensor profile whose ISO range ends below ISO 100 (#941)", () => {
  const low = { ...resolveSensorProfile("full-frame-24mp-fsi-2010s"), baseIso: 32, maximumIso: 64 };
  const run = (exposure: Record<string, unknown>): Promise<SimulateCaptureResult> => simulateCapture({ scene: { preset: "uniform" }, fast: true, output: { width: 8, height: 8 },
    sensor: { spectralStepNanometers: 100, profile: low }, exposure: exposure as never });
  it("defaults to its highest ISO, and Auto ISO and the automatic modes render", async () => {
    const plain = await run({});
    expect(plain.assumptions.find((a) => a.id === "exposure.iso")).toMatchObject({ value: 64, explanation: "The sensor profile's highest ISO, below ISO 100." });
    for (const exposure of [{ mode: "program" }, { mode: "program", iso: "auto" }, { mode: "shutter-priority", shutterSeconds: 0.01 }, { iso: "auto" }])
      await expect(run(exposure), JSON.stringify(exposure)).resolves.toBeDefined();
    await expect(run({ iso: 100 })).rejects.toThrow("exposure.iso 100 is outside the body's ISO range, ISO 32 to 64.");
  }, scaledTimeout(60_000));
});
