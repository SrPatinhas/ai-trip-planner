import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import type { Reading } from "../src/agent/assistant";
import { chooseAssistant, type TripAgent } from "../src/agent/trip-agent";
import { searchedStayDates } from "../src/agent/state";
import { emptyDetails } from "../src/domain/trip";
import { DemoStays } from "../src/providers/demo-stays";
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

  // The doubled slash leads to the page, which takes long to load here. See below.
  it("reaches a trip only, never an agent inside it", async () => {
    const reset = `https://trip.test/agents/trip-agent/${browserId}/sub/trip-agent/everyone`;
    const headers = { Upgrade: "websocket" };
    expect((await exports.default.fetch(reset, { headers })).status).toBe(404);
    const byHeader = await open(browserId, { "x-cf-agents-subagent-url": reset });
    expect(byHeader.status).toBe(404);
    const doubled = await exports.default.fetch(`https://trip.test//agents/trip-agent/${browserId}/sub/trip-agent/everyone`, { headers });
    expect(doubled.status).not.toBe(101);
    expect((await open(`${browserId}?_pk=1`)).status).toBe(101);
  }, 60_000);

  it("creates nothing for a plain request", async () => {
    const response = await exports.default.fetch(`https://trip.test/agents/trip-agent/${crypto.randomUUID()}`);
    expect(response.status).toBe(426);
  });

  // It loads every component of the page, one file at a time, which takes long on a busy computer.
  it("keeps other sites from framing the page", async () => {
    const response = await exports.default.fetch("https://trip.test/");
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  }, 60_000);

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

  it("explains a rejected place correction while applying other changes", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await instance.updateDetails({
        origin: "Lisbon",
        destination: "Madrid",
        departOn: "2099-05-12",
        returnOn: "2099-05-16",
        travellers: 2,
        budget: 900,
      });
      const read = async (): Promise<Reading> => ({
        changes: { destination: "Rome from €49", travellers: 3 },
        pick: null,
        watch: null,
        answer: null,
      });
      Object.assign(instance, { assistant: { read } });

      await instance.sendMessage("Change the destination to Rome for 3 people.");

      expect(instance.state.details).toMatchObject({ destination: "Madrid", travellers: 3 });
      const reply = instance.state.messages.at(-1)?.text;
      expect(reply).toContain("I didn't recognise where you're going.");
      expect(reply).toContain("Do you need transport to the airport?");
      expect(reply).not.toContain("€49");
    });
  });

  it("refuses empty and oversized messages", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await expect(instance.sendMessage("   ")).rejects.toThrow("Invalid message");
      await expect(instance.sendMessage("a".repeat(1001))).rejects.toThrow("Invalid message");
    });
  });

  it("takes a message that is sent again only once", async () => {
    const agent = await agentFor(crypto.randomUUID());
    const id = crypto.randomUUID();
    await agent.sendMessage("from Lisbon to Rome", null, id);
    const { messages } = await stateOf(agent);
    expect(await agent.sendMessage("from Lisbon to Rome", null, id)).toBeNull();
    expect((await stateOf(agent)).messages).toEqual(messages);
    // Also while the first one is still on its way.
    const next = crypto.randomUUID();
    await runInDurableObject(agent, (instance: TripAgent) =>
      Promise.all([instance.sendMessage("2 people", null, next), instance.sendMessage("2 people", null, next)]),
    );
    expect((await stateOf(agent)).messages.filter(({ text }) => text === "2 people")).toHaveLength(1);
  });

  it("tells the form which fields it refused", async () => {
    const agent = await agentFor(crypto.randomUUID());
    const saved = await agent.updateDetails({ origin: " Porto ", destination: "x".repeat(5000), travellers: 99 });
    expect(saved.refused).toEqual(["destination", "travellers"]);
    expect(saved.problems.join(" ")).toMatch(/where you're going.*1 to 9 travellers/);
    expect((await stateOf(agent)).details.origin).toBe("Porto");
  });

  it("decides what has passed by the date where the user is", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-01T23:30:00Z") });
      try {
        // It is already 2 March in Tokyo.
        await instance.setTimeZone("Asia/Tokyo", true);
        expect((await instance.updateDetails({ departOn: "2027-03-02" })).refused).toEqual(["departOn"]);
        await instance.setTimeZone("America/New_York", true);
        expect((await instance.updateDetails({ departOn: "2027-03-02" })).refused).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("deletes the trip on request", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await agent.updateDetails({ origin: "Porto" });
    await agent.clearData((await stateOf(agent)).tripId);
    expect((await stateOf(agent)).details.origin).toBeNull();
    expect(await runDurableObjectAlarm(agent)).toBe(true);
  });

  it("confirms the deletion only once nothing is stored, and can repeat one that failed", async () => {
    const name = crypto.randomUUID();
    const agent = await agentFor(name);
    await agent.updateDetails({ origin: "Porto" });
    const socket = (await open(name)).webSocket!;
    let confirmed = false;
    const confirmation = waitFor(socket, "trip-deleted").then(() => (confirmed = true));
    socket.accept();

    await runInDurableObject(agent, async (instance: TripAgent, { storage }) => {
      const failing = vi.spyOn(storage, "deleteAll").mockRejectedValue(new Error("storage failed"));
      await expect(instance.deleteEverything()).rejects.toThrow("storage failed");
      failing.mockRestore();
    });
    await agent.updateDetails({ origin: "Braga" });
    expect(confirmed).toBe(false);

    await agent.clearData((await stateOf(agent)).tripId);
    await confirmation;
    // The next agent under this name starts empty.
    await vi.waitFor(async () => {
      const { cleared, details } = await stateOf(await agentFor(name));
      expect({ cleared, origin: details.origin }).toEqual({ cleared: false, origin: null });
    });
  });

  it("does not delete the next trip when a repeated request arrives late", async () => {
    const name = crypto.randomUUID();
    const agent = await agentFor(name);
    const { tripId } = await stateOf(agent);
    await agent.clearData(tripId);
    const next = await vi.waitFor(async () => {
      const replacement = await agentFor(name);
      expect((await stateOf(replacement)).cleared).toBe(false);
      return replacement;
    });
    await next.updateDetails({ origin: "Porto" });

    await next.clearData(tripId);
    expect(await stateOf(next)).toMatchObject({ cleared: false, details: { origin: "Porto" } });
  });

  it("does not answer like the demo when the AI binding is missing", async () => {
    const assistant = chooseAssistant({ DEMO: "false" } as Env);
    const context = { today: "2027-03-01", details: emptyDetails, asked: null, options: [], history: [] };
    await expect(assistant.read("to Rome", context)).rejects.toThrow("The AI binding is missing");
  });

  it("does not let a late reply or another tab change a cleared trip", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      let answer: ((reading: Reading) => void) | undefined;
      const read = () => new Promise<Reading>((resolve) => (answer = resolve));
      Object.assign(instance, { assistant: { read } });
      const pending = instance.sendMessage("to Rome");
      await vi.waitFor(() => expect(answer).toBeDefined());
      await instance.clearData(instance.state.tripId);
      const cleared = instance.state;
      expect(cleared).toMatchObject({ cleared: true, busy: false, details: { destination: null } });

      answer!({ changes: { destination: "Rome" }, pick: null, watch: null, answer: null });
      await pending;
      await expect(instance.updateDetails({ origin: "Porto" })).rejects.toThrow("This trip was cleared");
      await expect(instance.sendMessage("to Paris")).rejects.toThrow("This trip was cleared");
      await instance.clearData(instance.state.tripId);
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
  const selectFlight = async (agent: Awaited<ReturnType<typeof agentFor>>, id: string) =>
    agent.selectFlight(id, (await stateOf(agent)).flights.searchId);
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
    await selectFlight(agent, "demo-flight-1");
    await agent.updateDetails({ travellers: 3 });
    const { flights } = await stateOf(agent);
    expect(flights.selectedId).toBeNull();
    expect(flights.options[0]!.price.amount % 3).toBe(0);
  });

  it("keeps the flight when only the stay changes", async () => {
    const agent = await flightsFound();
    await selectFlight(agent, "demo-flight-1");
    await agent.updateDetails({ stayType: "hostel", stayArea: "Trastevere", nightlyBudget: 1 });
    const { flights, stays } = await stateOf(agent);
    expect(flights.selectedId).toBe("demo-flight-1");
    expect(stays.problem).toMatch(/Nothing fits €1.00 per night/);
  });

  it("does not accept a flight that was not offered", async () => {
    const agent = await flightsFound();
    await selectFlight(agent, "made-up");
    expect((await stateOf(agent)).flights.selectedId).toBeNull();
  });

  it("searches again instead of selecting an expired flight", async () => {
    const agent = await flightsFound();
    const expire = () =>
      runInDurableObject(agent, (instance: TripAgent) => {
        const { flights } = instance.state;
        const options = flights.options.map((option) => ({ ...option, expiresAt: "2020-01-01T00:00:00Z" }));
        instance.setState({ ...instance.state, flights: { ...flights, options } });
      });
    for (const choose of [() => selectFlight(agent, "demo-flight-1"), () => agent.sendMessage("the first one")]) {
      await expire();
      await choose();
      const { flights } = await stateOf(agent);
      expect(flights.selectedId).toBeNull();
      expect(Date.parse(flights.options[0]!.expiresAt)).toBeGreaterThan(Date.now());
      expect(await lastReply(agent)).toMatch(/offer has expired.*I found 3 flights/);
    }
  });

  it("does not apply a choice from an older list", async () => {
    const agent = await flightsFound();
    const { searchId } = (await stateOf(agent)).flights;
    await agent.updateDetails({ travellers: 3 });

    await agent.selectFlight("demo-flight-1", searchId);
    expect((await stateOf(agent)).flights.selectedId).toBeNull();
    await agent.sendMessage("the first one", searchId);
    expect((await stateOf(agent)).flights.selectedId).toBeNull();
    expect(await lastReply(agent)).toMatch(/options have changed/);

    await agent.sendMessage("the first one", (await stateOf(agent)).flights.searchId);
    expect((await stateOf(agent)).flights.selectedId).toBe("demo-flight-1");
  });

  it("does not choose a flight when the user names a stay", async () => {
    const agent = await flightsFound();
    await agent.sendMessage("the second hotel");
    expect((await stateOf(agent)).flights.selectedId).toBeNull();
    expect(await lastReply(agent)).toMatch(/asking about the flight now/);
  });

  it("keeps the stay when only the departure city changes", async () => {
    const agent = await flightsFound();
    await selectFlight(agent, "demo-flight-1");
    await agent.updateDetails({ stayType: "hotel", stayArea: "anywhere", nightlyBudget: 200 });
    await agent.sendMessage("the cheapest");
    const { selectedId } = (await stateOf(agent)).stays;
    expect(selectedId).not.toBeNull();
    await agent.updateDetails({ origin: "Porto" });
    const { flights, stays } = await stateOf(agent);
    expect(flights.selectedId).toBeNull();
    expect(stays.selectedId).toBe(selectedId);
  });

  /** Makes the listed flights land on another day. */
  const land = (agent: Awaited<ReturnType<typeof agentFor>>, id: string, date: string) =>
    runInDurableObject(agent, (instance: TripAgent) => {
      const { flights } = instance.state;
      const options = flights.options.map((option) =>
        option.id === id ? { ...option, outbound: { ...option.outbound, arriveAt: `${date}T06:10:00` } } : option,
      );
      instance.setState({ ...instance.state, flights: { ...flights, options } });
    });
  const nextDay = new Date(Date.parse(DEPART) + 86_400_000).toISOString().slice(0, 10);

  it("looks for a stay from the day the flight lands", async () => {
    const search = vi.spyOn(DemoStays.prototype, "search");
    try {
      const agent = await flightsFound();
      await land(agent, "demo-flight-2", nextDay);
      await agent.updateDetails({ stayType: "hotel", stayArea: "anywhere", nightlyBudget: 200 });
      await selectFlight(agent, "demo-flight-2");
      expect(search.mock.lastCall![0]).toMatchObject({ checkIn: nextDay, checkOut: RETURN });
      expect(await lastReply(agent)).toMatch(/for 3 nights/);

      // The list keeps its dates when the flight is gone.
      const { flights, ...rest } = await stateOf(agent);
      const alone = { ...rest, flights: { ...flights, selectedId: null } };
      expect(searchedStayDates(alone)).toEqual({ checkIn: nextDay, checkOut: RETURN });

      // A flight that lands on the first day needs the first night too.
      await agent.sendMessage("the cheapest");
      await selectFlight(agent, "demo-flight-1");
      expect(search.mock.lastCall![0]).toMatchObject({ checkIn: DEPART });
      expect((await stateOf(agent)).stays.selectedId).toBeNull();
    } finally {
      search.mockRestore();
    }
  });

  it("does not look for a stay when the flight leaves no night", async () => {
    const agent = await flightsFound();
    await land(agent, "demo-flight-1", RETURN);
    await agent.updateDetails({ stayType: "hotel", stayArea: "anywhere", nightlyBudget: 200 });
    await selectFlight(agent, "demo-flight-1");
    expect(await lastReply(agent)).toMatch(/no night is left/);
    expect((await stateOf(agent)).stays.status).toBe("idle");
  });

  it("says when a choice was not applied", async () => {
    const agent = await flightsFound();
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const read = async (): Promise<Reading> => ({ changes: { travellers: 3 }, pick: 1, watch: null, answer: null });
      Object.assign(instance, { assistant: { read } });
      await instance.sendMessage("the first one, but for 3 people");
      expect(instance.state.flights.selectedId).toBeNull();
      expect(instance.state.messages.at(-1)!.text).toMatch(/didn't select option 1.*I found 3 flights/);
    });
    expect(await agent.selectFlight("demo-flight-1", "an-older-search")).toMatch(/options have changed/);
  });

  it("goes on with the trip when a message also asks for a price watch", async () => {
    const agent = await agentFor(crypto.randomUUID());
    await agent.setTimeZone("Europe/Lisbon", true);
    await agent.sendMessage(message);
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const watch = { target: 100, every: "day" as const, time: "08:00" };
      const changes = { needsTransport: false, budget: -1 };
      const read = async (): Promise<Reading> => ({ changes, pick: null, watch, answer: null });
      Object.assign(instance, { assistant: { read } });
      await instance.sendMessage("no transport, and watch the price");
      const [trip, reply] = instance.state.messages.slice(-2).map(({ text }) => text);
      expect(trip).toMatch(/budget has to be.*I found 3 flights/);
      expect(reply).toMatch(/I'll check flights/);
      await instance.stopWatch();
      // The form shows a refusal next to its button, and nothing when it worked.
      expect(await instance.startWatch({ ...watch, target: 0 })).toMatch(/price above zero/);
      expect(await instance.startWatch(watch)).toBeNull();
      await instance.stopWatch();
    });
  });

  it("replaces the airport links when another flight leaves from another airport", async () => {
    const agent = await flightsFound();
    await runInDurableObject(agent, (instance: TripAgent) => {
      const { flights } = instance.state;
      const options = flights.options.map((option, index) =>
        index === 1 ? { ...option, outbound: { ...option.outbound, from: "OPO" } } : option,
      );
      instance.setState({ ...instance.state, flights: { ...flights, options } });
    });
    await agent.updateDetails({ needsTransport: true, transportFrom: "Rossio" });
    await selectFlight(agent, "demo-flight-1");
    const before = (await stateOf(agent)).transport.options[0]!.title;
    await selectFlight(agent, "demo-flight-2");
    const after = (await stateOf(agent)).transport.options[0]!.title;
    expect(before).not.toMatch(/OPO/);
    expect(after).toMatch(/OPO/);
  });

  it("drops saved results that no longer match the trip", async () => {
    const agent = await flightsFound();
    const name = await runInDurableObject(agent, (instance: TripAgent) => instance.name);
    await selectFlight(agent, "demo-flight-1");
    await agent.updateDetails({ stayType: "hotel", stayArea: "anywhere", nightlyBudget: 200 });
    // An older version changes the destination and leaves the stays alone.
    await runInDurableObject(agent, (instance: TripAgent) => {
      const { details } = instance.state;
      instance.setState({ ...instance.state, details: { ...details, destination: "Paris" } });
    });
    await evictDurableObject(agent);
    // Connecting starts the agent again.
    const { flights, stays } = await stateOf(await agentFor(name));
    expect(flights).toMatchObject({ status: "idle", options: [] });
    expect(stays).toMatchObject({ status: "idle", options: [] });
  });

  it("sends nothing more to Duffel once the trip is cleared", async () => {
    const agent = await flightsFound();
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const calls: string[] = [];
      let answer: (() => void) | undefined;
      const lookups = new Promise<void>((resolve) => (answer = resolve));
      vi.stubGlobal("fetch", async (url: URL) => {
        calls.push(url.pathname);
        await lookups;
        return Response.json({ data: [{ iata_code: "LIS", name: "Lisbon" }] });
      });
      Object.assign(instance, { env: { ...env, DEMO: "false", DUFFEL_ACCESS_TOKEN: "duffel_test_example" } });
      const searching = instance.searchAgain("flights");
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      await instance.clearData(instance.state.tripId);
      answer!();
      await searching;
      vi.unstubAllGlobals();
      expect(calls).toEqual(["/places/suggestions", "/places/suggestions"]);
    });
  });

  it("does not search for flights over the daily limit", async () => {
    const agent = await flightsFound();
    const usage = exports.UsageLimits.getByName("all-visitors");
    const { name } = await runInDurableObject(agent, (instance: TripAgent) => ({ name: instance.name }));
    while (await usage.take("flights", name));
    await agent.searchAgain("flights");
    expect((await stateOf(agent)).flights).toMatchObject({ status: "failed", options: [] });
    expect(await lastReply(agent)).toMatch(/daily limit for flight searches/);
  });
});
