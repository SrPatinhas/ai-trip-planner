const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

/** Slows down anyone who opens many agents to get around the limits for one browser. */
export async function limitConnections(request: Request, env: Env): Promise<Response | undefined> {
  const key = request.headers.get("CF-Connecting-IP") ?? "local";
  const { success } = await env.CONNECTIONS.limit({ key });
  return success ? undefined : new Response("Too many connections", { status: 429 });
}
