import viteTsConfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

// Not UTC, so a test catches code that shows times in UTC rather than local time.
process.env.TZ = "Asia/Beirut";

const EXCLUDE = ["node_modules", ".output", ".tanstack", "dist", ".vercel", ".e2e"];

export default defineConfig({
  plugins: [viteTsConfigPaths({ projects: ["./tsconfig.json"] })],
  test: {
    globals: true,
    projects: [
      {
        // Pure Node tests (Convex functions, lib helpers, build/CI scripts) pay
        // zero jsdom startup cost.
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["src/**/*.test.ts", "convex/**/*.test.ts", "scripts/**/*.test.ts"],
          exclude: [...EXCLUDE, "src/components/**/*.test.ts"],
        },
      },
      {
        // Component and DOM tests keep a fresh jsdom window per file.
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          setupFiles: ["./src/test/setup.ts"],
          css: false,
          include: ["src/**/*.test.tsx", "src/components/**/*.test.ts"],
          exclude: EXCLUDE,
        },
      },
    ],
  },
});
