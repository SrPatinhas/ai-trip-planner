import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/server.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "ai-trip-planner",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    env: {
      TripAgent: bindings.durableObject({
        worker: "ai-trip-planner",
        exportName: "TripAgent",
      }),
    },
    exports: {
      TripAgent: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
