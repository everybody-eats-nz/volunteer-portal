import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  publicEnvNames,
  requiredPublicEnv,
  resolveUpdateEnv,
} from "./update-env.mjs";

const projectDir = join(import.meta.dirname, "..");
const easJson = JSON.parse(readFileSync(join(projectDir, "eas.json"), "utf8"));

describe("publicEnvNames", () => {
  it("finds the variables a file reads and skips commented-out code", () => {
    const source = [
      "const a = process.env.EXPO_PUBLIC_ONE ?? process.env.EXPO_PUBLIC_TWO;",
      "//   clientId: process.env.EXPO_PUBLIC_OLD,",
      "const b = process.env.NODE_ENV;",
    ].join("\n");
    expect(publicEnvNames(source)).toEqual([
      "EXPO_PUBLIC_ONE",
      "EXPO_PUBLIC_TWO",
    ]);
  });
});

describe("resolveUpdateEnv", () => {
  it("returns the profile's variables", () => {
    const env = { EXPO_PUBLIC_ONE: "1" };
    const config = { build: { production: { env } } };
    expect(resolveUpdateEnv(config, "production", ["EXPO_PUBLIC_ONE"])).toBe(
      env
    );
  });

  it("refuses when a variable is missing or empty", () => {
    const config = { build: { production: { env: { EXPO_PUBLIC_ONE: "" } } } };
    expect(() =>
      resolveUpdateEnv(config, "production", [
        "EXPO_PUBLIC_ONE",
        "EXPO_PUBLIC_TWO",
      ])
    ).toThrow("missing EXPO_PUBLIC_ONE, EXPO_PUBLIC_TWO");
  });

  it("refuses an unknown profile", () => {
    expect(() => resolveUpdateEnv({ build: {} }, "prod", [])).toThrow(
      'no "prod" build profile'
    );
  });
});

describe("eas.json", () => {
  const required = requiredPublicEnv(projectDir);

  it("is checked against the variables that closed the app when missing", () => {
    expect(required).toEqual(
      expect.arrayContaining([
        "EXPO_PUBLIC_GOOGLE_CLIENT_ID_ANDROID",
        "EXPO_PUBLIC_GOOGLE_CLIENT_ID_IOS",
        "EXPO_PUBLIC_POSTHOG_KEY",
      ])
    );
  });

  it.each(Object.keys(easJson.build))(
    "gives the %s profile every variable the app reads",
    (profile) => {
      expect(() => resolveUpdateEnv(easJson, profile, required)).not.toThrow();
    }
  );
});
