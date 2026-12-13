import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Mobile unit tests cover pure modules (e.g. lib/dates) plus the shared UI
// primitives, which render via react-test-renderer with `react-native` mocked
// to lightweight stubs (see test-utils/). No native/Expo runner required.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: [
      "lib/**/*.test.ts",
      "components/**/*.test.tsx",
      "modules/**/*.test.ts",
      "scripts/**/*.test.mjs",
    ],
    exclude: [
      "**/node_modules/**",
      "**/.expo/**",
      "**/android/**",
      "**/ios/**",
    ],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
});
