import handler from "@tanstack/react-start/server-entry";
import { routeAgentRequest } from "agents";
import { limitConnections, requireBrowserId } from "./agent/access";

export { TripAgent } from "./agent/trip-agent";
export { UsageLimits } from "./agent/usage-limits";
export { BookingWorkflow } from "./workflows/booking";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const agentResponse = await routeAgentRequest(request, env, {
      onBeforeConnect: async (req, lobby) =>
        requireBrowserId(req, lobby.name) ?? (await limitConnections(req, env)),
      onBeforeRequest: (req, lobby) => requireBrowserId(req, lobby.name),
    });
    return agentResponse ?? handler.fetch(request);
  },
};
