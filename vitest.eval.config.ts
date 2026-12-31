import { defineConfig } from "vitest/config";
import { worker } from "./vitest.config";

/** Runs the test trips against the real LLM. It needs `npx cf login` and uses Workers AI. */
export default defineConfig({
  plugins: worker.plugins(),
  resolve: worker.resolve,
  test: {
    include: ["evals/**/*.eval.ts"],
    testTimeout: 120_000,
    // One trip at a time, to stay under the rate limits of Workers AI.
    fileParallelism: false,
  },
});
