/**
 * Publishes an over-the-air update with the same variables as a store build.
 *
 *   node scripts/publish-update.mjs <production|preview> [eas update flags]
 *
 * `eas update` ignores the `env` in eas.json and bundles whatever the local
 * .env files hold. Those are gitignored, so an update published from a fresh
 * worktree on 9 Dec 2026 went out with no Google client IDs, and the app closed
 * on launch for everyone signed out.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { requiredPublicEnv, resolveUpdateEnv } from "./update-env.mjs";

const projectDir = join(import.meta.dirname, "..");
const [profile, ...easFlags] = process.argv.slice(2);

if (!profile || profile.startsWith("-")) {
  console.error("Usage: node scripts/publish-update.mjs <production|preview>");
  process.exit(1);
}

let env;
try {
  const easJson = JSON.parse(
    readFileSync(join(projectDir, "eas.json"), "utf8")
  );
  env = resolveUpdateEnv(easJson, profile, requiredPublicEnv(projectDir));
} catch (error) {
  console.error(`Update not published. ${error.message}`);
  process.exit(1);
}

console.log(
  `Publishing to ${profile} with ${Object.keys(env).join(", ")} from eas.json`
);

const result = spawnSync(
  "eas",
  // Clear Metro's cache: transformed files can hold another run's variables.
  ["update", "--branch", profile, "--clear-cache", ...easFlags],
  {
    cwd: projectDir,
    stdio: "inherit",
    env: {
      ...process.env,
      ...env,
      // Local .env files must not decide what goes to volunteers.
      EXPO_NO_DOTENV: "1",
      // The variables come from eas.json, not from an EAS environment. This is
      // eas-cli's own switch for that check (undocumented, present in 26.0.0
      // and 28.3.1). Without it the CLI asks for an environment first.
      EAS_UPDATE_SKIP_ENVIRONMENT_CHECK: "1",
    },
  }
);

if (result.error?.code === "ENOENT") {
  console.error("eas was not found. Install it with: npm install -g eas-cli");
} else if (result.error) {
  console.error(`Could not run eas: ${result.error.message}`);
}
process.exit(result.status ?? 1);
