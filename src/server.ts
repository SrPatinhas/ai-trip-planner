import handler from "@tanstack/react-start/server-entry";
import { routeAgentRequest } from "agents";
import { ratesResponse } from "./providers/rates";
import { contentPolicy, isTripConnection, limitConnections, requireBrowserId, secured } from "./agent/access";

declare module "@tanstack/react-start" {
  interface Register {
    server: { requestContext: { nonce: string } };
  }
}

export { TripAgent } from "./agent/trip-agent";
export { DateResearcher } from "./agent/date-researcher";
export { UsageLimits } from "./agent/usage-limits";
export { BookingWorkflow } from "./workflows/booking";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === "/api/rates") return secured(await ratesResponse(request, env));
    // The library also routes to agents inside an agent, past the checks below. Only a trip itself is reachable.
    if (!isTripConnection(request)) {
      const nonce = crypto.randomUUID();
      const page = await handler.fetch(request, { context: { nonce } });
      return secured(page, contentPolicy(nonce, new URL(request.url).origin, import.meta.env.DEV));
    }
    const agentResponse = await routeAgentRequest(request, env, {
      onBeforeConnect: async (req, lobby) =>
        requireBrowserId(req, lobby.name) ?? (await limitConnections(req, env)),
      // The page only uses WebSockets. A plain request would create a stored trip for anyone who asks.
      onBeforeRequest: () => new Response("Use a WebSocket", { status: 426 }),
    });
    return agentResponse ?? new Response("Not found", { status: 404 });
  },
};
