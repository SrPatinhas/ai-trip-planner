import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const browserId = "3f0c1b9e-7a52-4c7e-9d0a-1f2e3d4c5b6a";

function open(name: string, headers: Record<string, string> = {}) {
  return exports.default.fetch(`https://trip.test/agents/trip-agent/${name}`, {
    headers: { Upgrade: "websocket", ...headers },
  });
}

/** Resolves with the first message of the given type. */
function waitFor(socket: WebSocket, type: string): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data as string);
      if (message.type === type) resolve(message);
    });
  });
}

describe("connecting to the trip agent", () => {
  it("sends the trip to a browser with a random ID", async () => {
    const response = await open(browserId, { Origin: "https://trip.test" });
    expect(response.status).toBe(101);
    const socket = response.webSocket!;
    const state = waitFor(socket, "cf_agent_state");
    socket.accept();
    expect((await state).state).toMatchObject({ version: 1 });
  });

  it("refuses a guessable name", async () => {
    expect((await open("default")).status).toBe(400);
  });

  it("refuses another website", async () => {
    expect((await open(browserId, { Origin: "https://evil.test" })).status).toBe(403);
    expect((await open(browserId, { Origin: "null" })).status).toBe(403);
  });

  it("does not let the browser write the state directly", async () => {
    const socket = (await open(browserId)).webSocket!;
    const refused = waitFor(socket, "cf_agent_state_error");
    socket.accept();
    socket.send(JSON.stringify({ type: "cf_agent_state", state: { version: 99 } }));
    expect(await refused).toBeTruthy();
  });
});
