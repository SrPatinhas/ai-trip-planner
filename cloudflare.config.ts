import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/server.ts" with { type: "cf-worker" };

/**
 * The "demo" and "test" modes run without any account: a pattern matcher
 * stands in for the LLM, and the app says that its data is invented. The
 * "eval" mode tests the real LLM against the same invented data.
 */
const withoutAccounts = (mode: string | undefined) => mode === "demo" || mode === "test";
const usesFakes = (mode: string | undefined) => withoutAccounts(mode) || mode === "eval";
/**
 * A declared secret is required to deploy, so the ones for notifications are
 * only declared when `PUSH_NOTIFICATIONS` is "true", in the shell or in `.env`.
 */
const localEnv = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
const pushSetting = process.env.PUSH_NOTIFICATIONS ?? localEnv.PUSH_NOTIFICATIONS;
const sendsPush = (mode: string | undefined) => mode !== "test" && pushSetting === "true";

/** The same for Viator: declared when its key is in `.env`, or when a deployment says that it has one. */
const hasViator = (process.env.EXPERIENCES ?? localEnv.EXPERIENCES) === "true" || Boolean(localEnv.VIATOR_API_KEY);

export default defineConfig((ctx) => ({
  worker: {
    name: "ai-trip-planner",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    // Without the log of each request, because its address has the browser ID that opens the trip.
    observability: { logs: { enabled: true, invocationLogs: false } },
    env: {
      // Workers AI has no local version, so development uses the real one.
      AI: !withoutAccounts(ctx.mode) && bindings.ai({ dev: { remote: true } }),
      DEMO: bindings.text(usesFakes(ctx.mode) ? "true" : "false"),
      // Invented data, but the real LLM.
      EVAL: bindings.text(ctx.mode === "eval" ? "true" : "false"),
      DUFFEL_ACCESS_TOKEN: !usesFakes(ctx.mode) && bindings.secret(),
      LITEAPI_KEY: !usesFakes(ctx.mode) && bindings.secret(),
      SERPAPI_API_KEY: !usesFakes(ctx.mode) && bindings.secret(),
      VIATOR_API_KEY: !usesFakes(ctx.mode) && hasViator && bindings.secret(),
      // These need no account, so demo mode can send real notifications too.
      VAPID_PUBLIC_KEY: sendsPush(ctx.mode) && bindings.secret(),
      VAPID_PRIVATE_KEY: sendsPush(ctx.mode) && bindings.secret(),
      VAPID_SUBJECT: sendsPush(ctx.mode) && bindings.secret(),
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
      // A trip starts these inside itself, which needs no storage of their own. Only the test runner asks for it.
      ...((ctx.mode === "test" || ctx.mode === "eval") && { DateResearcher: exports.durableObject({ storage: "sqlite" }) }),
      BookingWorkflow: exports.workflow({ name: "trip-booking" }),
    },
  },
}));
