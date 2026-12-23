import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import type { Reading } from "../src/agent/assistant";
import type { TripAgent } from "../src/agent/trip-agent";
import { DEPART, RETURN } from "./dates";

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

const agentFor = (name: string) => getAgentByName(exports.TripAgent, name);
const stateOf = (agent: Awaited<ReturnType<typeof agentFor>>) =>
  runInDurableObject(agent, (instance: TripAgent) => instance.state);

describe("connecting to the trip agent", () => {
  it("sends the trip to a browser with a random ID", async () => {
    const response = await open(browserId, { Origin: "https://trip.test" });
    expect(response.status).toBe(101);
    const socket = response.webSocket!;
    const state = waitFor(socket, "cf_agent_state");
    socket.accept();
    expect((await state).state).toMatchObject({ version: 1, demo: true });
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

describe("collecting trip details", () => {
  it("asks only for what is missing and remembers it after a restart", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await agent.sendMessage("from Lisbon to Rome for 2 people");
    expect((await stateOf(agent)).messages.at(-1)?.text).toBe("What day do you want to leave?");

    await evictDurableObject(agent);
    const { details, messages, busy } = await stateOf(agent);
    expect(details).toMatchObject({ origin: "Lisbon", destination: "Rome", travellers: 2 });
    expect(messages).toHaveLength(3);
    expect(busy).toBe(false);
  });

  it("uses the form and the chat for the same trip", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await agent.updateDetails({ origin: "Porto", destination: "Paris", travellers: 99 });
    expect((await stateOf(agent)).messages.at(-1)?.text).toMatch(/1 to 9 travellers.*What day/);
  });

  it("refuses empty and oversized messages", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await expect(instance.sendMessage("   ")).rejects.toThrow("Invalid message");
      await expect(instance.sendMessage("a".repeat(1001))).rejects.toThrow("Invalid message");
    });
  });

  it("deletes the trip on request", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await agent.updateDetails({ origin: "Porto" });
    await agent.clearData();
    expect((await stateOf(agent)).details.origin).toBeNull();
    expect(await runDurableObjectAlarm(agent)).toBe(true);
  });

  it("does not let a late reply or another tab change a cleared trip", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      let answer: ((reading: Reading) => void) | undefined;
      const read = () => new Promise<Reading>((resolve) => (answer = resolve));
      Object.assign(instance, { assistant: { read } });
      const pending = instance.sendMessage("to Rome");
      await vi.waitFor(() => expect(answer).toBeDefined());
      await instance.clearData();
      const cleared = instance.state;
      expect(cleared).toMatchObject({ cleared: true, busy: false, details: { destination: null } });

      answer!({ changes: { destination: "Rome" }, pick: null, watch: null, answer: null });
      await pending;
      await expect(instance.updateDetails({ origin: "Porto" })).rejects.toThrow("This trip was cleared");
      await expect(instance.sendMessage("to Paris")).rejects.toThrow("This trip was cleared");
      await instance.clearData();
      expect(instance.state).toEqual(cleared);
    });
  });

  it("neither stores nor passes on private details", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const seen: string[] = [];
      const read = async (message: string) => {
        seen.push(message);
        return { changes: { destination: "Rome from €49" }, pick: null, watch: null, answer: null };
      };
      Object.assign(instance, { assistant: { read } });
      await instance.sendMessage("My name is Ana Silva and I go to Rome, ana@example.com");
      expect(seen).toEqual(["My name is [removed] and I go to Rome, [removed]"]);
      expect(JSON.stringify(instance.state)).not.toMatch(/Ana|example\.com|€49/);
      expect(instance.state.messages.at(-1)?.text).toMatch(/removed personal details/);
    });
  });
});

describe("planning a trip", () => {
  const message = `Lisbon to Rome, ${DEPART} to ${RETURN}, 2 people, €900`;
  const flightsFound = async () => {
    const agent = await agentFor(crypto.randomUUID());
    await agent.sendMessage(message);
    await agent.sendMessage("no");
    return agent;
  };
  const lastReply = async (agent: Awaited<ReturnType<typeof agentFor>>) =>
    (await stateOf(agent)).messages.at(-1)!.text;

  it("goes from the details to one total, by chat only", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await agent.sendMessage(message);
    expect(await lastReply(agent)).toBe("Do you need transport to the airport?");
    await agent.sendMessage("yes, from Rossio");
    expect((await stateOf(agent)).flights.options[0]!.outbound.departAt).toContain(DEPART);

    await agent.sendMessage("the second one");
    expect((await stateOf(agent)).transport.options[0]!.title).toMatch(/from Rossio/);
    await agent.sendMessage("a hotel");
    await agent.sendMessage("anywhere");
    await agent.sendMessage("€200");
    expect(await lastReply(agent)).toMatch(/^I found 3 hotel options/);
    await agent.sendMessage("the cheapest");

    const { flights, stays } = await stateOf(agent);
    expect(flights.selectedId).toBe(flights.options[1]!.id);
    expect(stays.selectedId).toBe(stays.options[0]!.id);
    // €290 for the flights and €360 for four nights.
    expect(await lastReply(agent)).toMatch(/comes to €650.00, with €250.00 left/);
  });

  it("drops the chosen flight when the trip changes", async () => {
    const agent = await flightsFound();
    await agent.selectFlight("demo-flight-1");
    await agent.updateDetails({ travellers: 3 });
    const { flights } = await stateOf(agent);
    expect(flights.selectedId).toBeNull();
    expect(flights.options[0]!.price.amount % 3).toBe(0);
  });

  it("keeps the flight when only the stay changes", async () => {
    const agent = await flightsFound();
    await agent.selectFlight("demo-flight-1");
    await agent.updateDetails({ stayType: "hostel", stayArea: "Trastevere", nightlyBudget: 1 });
    const { flights, stays } = await stateOf(agent);
    expect(flights.selectedId).toBe("demo-flight-1");
    expect(stays.problem).toMatch(/Nothing fits €1.00 per night/);
  });

  it("does not accept a flight that was not offered", async () => {
    const agent = await flightsFound();
    await agent.selectFlight("made-up");
    expect((await stateOf(agent)).flights.selectedId).toBeNull();
  });
});
