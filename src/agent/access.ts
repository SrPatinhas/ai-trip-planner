const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const TRIP_PATH = /^\/agents\/trip-agent\/[^/]+$/;
/** The agents library lets this header name an agent inside the one in the address. */
const SUB_AGENT_HEADER = "x-cf-agents-subagent-url";

/** Whether a request is for one trip, and for nothing below it. */
export function isTripConnection(request: Request): boolean {
  return TRIP_PATH.test(new URL(request.url).pathname) && !request.headers.has(SUB_AGENT_HEADER);
}

/**
 * What the page may load and run. A script needs to be a file of ours or carry
 * the nonce, a random code that is new for each answer. Development adds scripts
 * of its own without one, so there every script may run.
 */
export function contentPolicy(nonce: string, origin: string, development = false): string {
  return [
    "default-src 'self'",
    // A call builds the script that reads the microphone by itself, as a blob.
    !development && `script-src 'self' 'nonce-${nonce}' blob:`,
    development && "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
    // Menus and popups are placed with style attributes.
    "style-src 'self' 'unsafe-inline'",
    // Photos of hotels and activities come from many addresses, so any secure one is fine.
    "img-src 'self' data: blob: https:",
    // Some browsers don't count a WebSocket to the same address as 'self'.
    `connect-src 'self' ${origin.replace(/^http/, "ws")}`,
    "media-src 'self' blob:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].filter(Boolean).join("; ");
}

/** Adds the headers that limit what the page loads, keep other sites from framing it, and keep its address private. */
export function secured(response: Response, policy = "default-src 'none'; frame-ancestors 'none'"): Response {
  const copy = new Response(response.body, response);
  copy.headers.set("Content-Security-Policy", policy);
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
