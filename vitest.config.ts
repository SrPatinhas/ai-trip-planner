import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import agents from "agents/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [agents(), tanstackStart(), cloudflareTest({ config: true })],
        resolve: { tsconfigPaths: true },
        // The first test in a file also loads the whole Worker.
        test: { name: "worker", include: ["test/*.test.ts"], testTimeout: 20_000 },
      },
      {
        plugins: [react()],
        resolve: { tsconfigPaths: true },
        test: { name: "page", include: ["test/page/*.test.tsx"], environment: "jsdom", setupFiles: ["test/page/setup.ts"] },
      },
    ],
  },
});
