import { describe, it, expect } from "vitest";
import { generateKeyPairSync, verify } from "node:crypto";
import { generateAppleClientSecret, getAppleWebConfig } from "./apple-auth";

const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
});
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const config = {
  clientId: "nz.example.web",
  teamId: "TEAM123456",
  keyId: "KEY1234567",
  privateKey: pem,
};

describe("getAppleWebConfig", () => {
  it("is null unless every value is set", () => {
    expect(getAppleWebConfig({})).toBeNull();
    expect(
      getAppleWebConfig({
        APPLE_WEB_SERVICE_ID: "a",
        APPLE_TEAM_ID: "b",
        APPLE_KEY_ID: "c",
      })
    ).toBeNull();
  });

  it("restores newlines in a one-line PEM", () => {
    const result = getAppleWebConfig({
      APPLE_WEB_SERVICE_ID: "a",
      APPLE_TEAM_ID: "b",
      APPLE_KEY_ID: "c",
      APPLE_PRIVATE_KEY: pem.trim().replace(/\n/g, "\\n"),
    });
    expect(result?.privateKey).toBe(pem.trim());
  });
});

describe("generateAppleClientSecret", () => {
  const now = new Date("2026-12-07T00:00:00Z");
  const jwt = generateAppleClientSecret(config, now);
  const [h, p, s] = jwt.split(".");

  it("has the claims Apple requires", () => {
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: "KEY1234567",
    });
    const payload = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(payload).toMatchObject({
      iss: "TEAM123456",
      sub: "nz.example.web",
      aud: "https://appleid.apple.com",
    });
    // Apple's maximum is 6 months
    expect(payload.exp - payload.iat).toBeLessThan(15777000);
  });

  it("is signed in raw ES256 form that verifies against the public key", () => {
    const signature = Buffer.from(s, "base64url");
    expect(signature.length).toBe(64);
    expect(
      verify(
        "sha256",
        Buffer.from(`${h}.${p}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        signature
      )
    ).toBe(true);
  });
});
