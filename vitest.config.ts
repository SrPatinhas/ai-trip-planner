import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import agents from "agents/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [agents(), tanstackStart(), cloudflareTest({ config: true })],
  // The first test in a file also loads the whole Worker.
  test: { testTimeout: 20_000 },
});
