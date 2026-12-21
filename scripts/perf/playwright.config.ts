import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "design-lock.spec.ts",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3100" },
  snapshotPathTemplate: "{testDir}/baseline/{arg}{ext}",
});
