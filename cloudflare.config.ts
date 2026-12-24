import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/server.ts" with { type: "cf-worker" };

/**
 * The "demo" and "test" modes run without any account: a pattern matcher
 * stands in for the LLM, and the app says that its data is invented. The
 * "eval" mode tests the real LLM against the same invented data.
 */
const withoutAccounts = (mode: string | undefined) => mode === "demo" || mode === "test";
const usesFakes = (mode: string | undefined) => withoutAccounts(mode) || mode === "eval";

export default defineConfig((ctx) => ({
  worker: {
    name: "ai-trip-planner",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    env: {
      AI: !withoutAccounts(ctx.mode) && bindings.ai(),
      DEMO: bindings.text(usesFakes(ctx.mode) ? "true" : "false"),
      // Invented data, but the real LLM.
      EVAL: bindings.text(ctx.mode === "eval" ? "true" : "false"),
      DUFFEL_ACCESS_TOKEN: !usesFakes(ctx.mode) && bindings.secret(),
      LITEAPI_KEY: !usesFakes(ctx.mode) && bindings.secret(),
      SERPAPI_API_KEY: !usesFakes(ctx.mode) && bindings.secret(),
      // These need no account, so demo mode can send real notifications too.
      VAPID_PUBLIC_KEY: ctx.mode !== "test" && bindings.secret(),
      VAPID_PRIVATE_KEY: ctx.mode !== "test" && bindings.secret(),
      VAPID_SUBJECT: ctx.mode !== "test" && bindings.secret(),
      BOOKING: bindings.workflow({
        name: "trip-booking",
        worker: "ai-trip-planner",
        exportName: "BookingWorkflow",
      }),
      CONNECTIONS: bindings.rateLimit({
        // Any number that no other Worker in the account uses.
        namespace: "20261",
        simple: { limit: 30, period: 60 },
      }),
      TripAgent: bindings.durableObject({
        worker: "ai-trip-planner",
        exportName: "TripAgent",
      }),
    },
    exports: {
      TripAgent: exports.durableObject({ storage: "sqlite" }),
      UsageLimits: exports.durableObject({ storage: "sqlite" }),
      BookingWorkflow: exports.workflow({ name: "trip-booking" }),
    },
  },
}));
