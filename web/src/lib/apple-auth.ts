import { createPrivateKey, sign } from "node:crypto";

/**
 * Sign in with Apple for the web.
 *
 * Unlike Google, Apple's "client secret" is not a static string: it is an
 * ES256 JWT signed with a private key from the Apple Developer account, and
 * Apple rejects any that live longer than 6 months. We mint it in code from
 * the key so there is nothing to rotate by hand.
 *
 * These variables are separate from APPLE_MOBILE_BUNDLE_ID on purpose: the
 * native app's identity token has the bundle ID as its audience, while the web
 * flow uses a Services ID.
 */

const APPLE_AUDIENCE = "https://appleid.apple.com";

// Apple's hard limit is 6 months (15777000s). Stay well inside it.
const SECRET_LIFETIME_SECONDS = 60 * 60 * 24 * 150;

// A cached secret is replaced once it is this old, so a process that runs for
// months never presents an expired one.
const SECRET_REFRESH_SECONDS = 60 * 60 * 24 * 30;

export interface AppleWebConfig {
  /** Services ID (not the app bundle ID) */
  clientId: string;
  teamId: string;
  keyId: string;
  /** PKCS8 PEM contents of the AuthKey_XXXX.p8 file */
  privateKey: string;
}

/**
 * Reads the web Sign in with Apple config from the environment. Returns null
 * unless every value is present, so the provider (and its button) only
 * appears where it can actually work.
 */
export function getAppleWebConfig(
  env: Record<string, string | undefined> = process.env
): AppleWebConfig | null {
  const clientId = env.APPLE_WEB_SERVICE_ID?.trim();
  const teamId = env.APPLE_TEAM_ID?.trim();
  const keyId = env.APPLE_KEY_ID?.trim();
  // Env files and hosting dashboards usually store the PEM on one line with
  // literal "\n" sequences.
  const privateKey = env.APPLE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();

  if (!clientId || !teamId || !keyId || !privateKey) return null;
  return { clientId, teamId, keyId, privateKey };
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** Builds the signed client secret JWT Apple's token endpoint expects. */
export function generateAppleClientSecret(
  config: AppleWebConfig,
  now: Date = new Date()
): string {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const header = { alg: "ES256", kid: config.keyId };
  const payload = {
    iss: config.teamId,
    iat: issuedAt,
    exp: issuedAt + SECRET_LIFETIME_SECONDS,
    aud: APPLE_AUDIENCE,
    sub: config.clientId,
  };

  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(
    JSON.stringify(payload)
  )}`;

  // JWS wants the raw r||s signature, not Node's default DER encoding.
  const signature = sign("sha256", Buffer.from(signingInput), {
    key: createPrivateKey(config.privateKey),
    dsaEncoding: "ieee-p1363",
  });

  return `${signingInput}.${base64url(signature)}`;
}

/**
 * Returns a client secret that is always well inside its lifetime, signing a
 * fresh one when the cached one is old. Call it per request (see the getter in
 * auth-options.ts) rather than once at startup.
 */
export function createAppleClientSecretSource(
  config: AppleWebConfig,
  now: () => Date = () => new Date()
): () => string {
  let cached: { secret: string; issuedAt: number } | null = null;
  return () => {
    const current = now();
    const nowSeconds = Math.floor(current.getTime() / 1000);
    if (!cached || nowSeconds - cached.issuedAt >= SECRET_REFRESH_SECONDS) {
      cached = {
        secret: generateAppleClientSecret(config, current),
        issuedAt: nowSeconds,
      };
    }
    return cached.secret;
  };
}
