import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import agents from "agents/vite";
import { defineConfig } from "vitest/config";

/** What the Worker needs to run inside a test. The evals use it too. */
export const worker = {
  plugins: () => [agents(), tanstackStart(), cloudflareTest({ config: true })],
  resolve: { tsconfigPaths: true },
};

export default defineConfig({
  test: {
    projects: [
      {
        plugins: worker.plugins(),
        resolve: worker.resolve,
        // The first test in a file also loads the whole Worker.
        test: { name: "worker", include: ["test/*.test.ts"], testTimeout: 20_000 },
      },
      {
        plugins: [react()],
        resolve: { tsconfigPaths: true },
        test: { name: "page", include: ["test/page/*.test.{ts,tsx}"], environment: "jsdom", setupFiles: ["test/page/setup.ts"] },
      },
    ],
  },
});
