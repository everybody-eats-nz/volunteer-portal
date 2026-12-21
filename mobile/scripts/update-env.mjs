import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Folders whose code ends up in the app bundle. */
const SOURCE_DIRS = [
  "app",
  "components",
  "constants",
  "hooks",
  "lib",
  "modules",
];

/**
 * The EXPO_PUBLIC_* names a source file reads, ignoring commented-out lines.
 * Looks only for `process.env.NAME`, because that is the only form Expo
 * replaces with a value in the bundle.
 */
export function publicEnvNames(source) {
  return source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .flatMap((line) =>
      [...line.matchAll(/process\.env\.(EXPO_PUBLIC_\w+)/g)].map((m) => m[1])
    );
}

/** Every EXPO_PUBLIC_* name the app reads, sorted. */
export function requiredPublicEnv(projectDir) {
  const names = SOURCE_DIRS.flatMap((dir) =>
    readdirSync(join(projectDir, dir), { recursive: true })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .flatMap((file) =>
        publicEnvNames(readFileSync(join(projectDir, dir, file), "utf8"))
      )
  );
  return [...new Set(names)].sort();
}

/**
 * The variables an update must be bundled with: those of the eas.json build
 * profile it is going to, so an update always matches the store build it
 * replaces. Throws when the profile lacks one the app reads.
 */
export function resolveUpdateEnv(easJson, profile, required) {
  const env = easJson.build?.[profile]?.env;
  if (!env) {
    throw new Error(`eas.json has no "${profile}" build profile with an env.`);
  }
  const missing = required.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(
      `The "${profile}" profile in eas.json is missing ${missing.join(", ")}.`
    );
  }
  return env;
}
