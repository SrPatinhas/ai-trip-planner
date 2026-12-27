const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const TRIP_PATH = /^\/agents\/trip-agent\/[^/]+$/;
/** The agents library lets this header name an agent inside the one in the address. */
const SUB_AGENT_HEADER = "x-cf-agents-subagent-url";

/** Whether a request is for one trip, and for nothing below it. */
export function isTripConnection(request: Request): boolean {
  return TRIP_PATH.test(new URL(request.url).pathname) && !request.headers.has(SUB_AGENT_HEADER);
}

/** Adds the headers that keep other sites from framing the page, and the page from leaking its address. */
export function secured(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
  copy.headers.set("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
  copy.headers.set("Referrer-Policy", "same-origin");
  copy.headers.set("X-Content-Type-Options", "nosniff");
  return copy;
}

/**
 * There are no accounts, so the agent's name is the only thing protecting a
 * trip. Accept only random UUIDs, so nobody creates one with a guessable name,
 * and only from our own pages, so another site cannot use a visitor's agent.
 */
export function requireBrowserId(request: Request, name: string): Response | undefined {
  if (!UUID.test(name)) return new Response("Invalid browser ID", { status: 400 });

  const origin = request.headers.get("Origin");
  if (origin && URL.parse(origin)?.host !== new URL(request.url).host) {
    return new Response("Wrong origin", { status: 403 });
  }
  return undefined;
}

export const isRandomId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** Slows down anyone who opens many agents to get around the limits for one browser. */
export async function limitConnections(request: Request, env: Env): Promise<Response | undefined> {
  const key = request.headers.get("CF-Connecting-IP") ?? "local";
  const { success } = await env.CONNECTIONS.limit({ key });
  return success ? undefined : new Response("Too many connections", { status: 429 });
}
