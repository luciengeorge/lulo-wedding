import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { resolve } from "node:path";
import { defineConfig, loadEnv } from "vite";
import viteTsConfigPaths from "vite-tsconfig-paths";

const config = defineConfig(({ mode }) => ({
  // Choose the provider at build time so guests never wait for a second import.
  resolve: {
    alias: loadEnv(mode, process.cwd(), "VITE_POSTHOG_KEY").VITE_POSTHOG_KEY
      ? []
      : [{ find: "@/integrations/posthog/provider", replacement: resolve("src/integrations/posthog/disabled.ts") }],
  },
  // Keep the renderer cacheable across route and invitation updates.
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [{ name: "renderer", test: /node_modules[/\\]react-dom[/\\]/ }],
            },
          },
        },
      },
    },
  },
  plugins: [
    devtools(),
    nitro(),
    viteTsConfigPaths({ projects: ["./tsconfig.json"] }),
    tailwindcss(),
    tanstackStart(),
    viteReact({
      compiler: true,
    }),
    sentryTanstackStart({
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
    }),
  ],
  clearScreen: false,
}));

export default config;
