import { introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import type { TripAgent } from "../src/agent/trip-agent";
import type { Party } from "../src/domain/travellers";
import { DEPART, RETURN } from "./dates";

const person = {
  title: "ms" as const,
  givenName: "Testa",
  familyName: "Traveller",
  gender: "f" as const,
  bornOn: "1990-01-01",
};
const party: Party = {
  travellers: [person, { ...person, givenName: "Second" }],
  email: "test@example.com",
  phone: "+351210000000",
};

type Agent = Awaited<ReturnType<typeof newAgent>>;
const newAgent = () => getAgentByName(exports.TripAgent, crypto.randomUUID());
const stateOf = (agent: Agent) =>
  runInDurableObject(agent, (instance: TripAgent) => instance.state);
/** Calls a method inside the agent, so that a refusal can be tested. */
const inside = <Result>(agent: Agent, call: (instance: TripAgent) => Promise<Result>) =>
  runInDurableObject(agent, call);

const itemOf = async (agent: Agent, kind: "flight" | "stay") =>
  (await stateOf(agent)).booking!.items.find((item) => item.kind === kind)!;

const reaches = (agent: Agent, kind: "flight" | "stay", status: string) =>
  vi.waitFor(async () => expect((await itemOf(agent, kind)).status).toBe(status), {
    timeout: 10_000,
    interval: 50,
  });
const stops = (agent: Agent) =>
  vi.waitFor(async () => expect((await stateOf(agent)).booking!.running).toBe(false), {
    timeout: 10_000,
    interval: 50,
  });

async function tripReady(flight = "demo-flight-1", stay = "demo-stay-1"): Promise<Agent> {
  const agent = await newAgent();
  await agent.setTimeZone("Europe/Lisbon", true);
  await agent.updateDetails({
    origin: "Lisbon",
    destination: "Rome",
    departOn: DEPART,
    returnOn: RETURN,
    travellers: 2,
    budget: 900,
    needsTransport: false,
    stayType: "hotel",
    stayArea: "anywhere",
    nightlyBudget: 300,
  });
  await agent.selectFlight(flight, (await stateOf(agent)).flights.searchId);
  await agent.selectStay(stay, (await stateOf(agent)).stays.searchId);
  return agent;
}

async function approve(agent: Agent, kind: "flight" | "stay") {
  await reaches(agent, kind, "approval");
  const { approvalId, price } = await itemOf(agent, kind);
  await agent.approveItem(approvalId!, price, party);
}

async function expireSelectedFlight(agent: Agent) {
  await inside(agent, async (instance) => {
    const { flights } = instance.state;
    const options = flights.options.map((option) =>
      option.id === flights.selectedId ? { ...option, expiresAt: "2020-01-01T00:00:00Z" } : option,
    );
    instance.setState({ ...instance.state, flights: { ...flights, options } });
  });
}

describe("booking a trip", () => {
  it("refuses to start an expired flight without using a booking from the daily limit", async () => {
    const agent = await tripReady();
    await expireSelectedFlight(agent);
    await inside(agent, async (instance) => {
      const usage = exports.UsageLimits.getByName("all-visitors");
      const bookings = () => runInDurableObject(usage, (_usage, { storage }) =>
        storage.sql.exec("SELECT count FROM usage WHERE who = ? AND what = 'bookings'", instance.name).toArray(),
      );
      const before = await bookings();
      expect(await instance.startBooking()).toBe("The flight's price has expired. Search for flights again to get a current one.");
      expect(instance.state.booking).toBeNull();
      expect(await bookings()).toEqual(before);
    });
  });

  it("books each item after its own approval", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    expect((await itemOf(agent, "stay")).status).toBe("waiting");

    await approve(agent, "flight");
    await reaches(agent, "flight", "booked");
    await approve(agent, "stay");
    await reaches(agent, "stay", "booked");
    await stops(agent);
    expect((await stateOf(agent)).messages.at(-1)!.text).toMatch(/Everything is booked/);
  });

  it("does not take a chat message as approval", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    for (const message of ["yes", "I approve", "book it now"]) await agent.sendMessage(message);
    expect((await itemOf(agent, "flight")).status).toBe("approval");
  });

  it("refuses an approval for another price, item or group", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { approvalId, price } = await itemOf(agent, "flight");
    const tries: [string, typeof price, unknown, RegExp][] = [
      [approvalId!, { ...price, amount: price.amount - 1 }, party, /price has changed/],
      ["stay-1", price, party, /nothing to approve/],
      [approvalId!, price, { ...party, travellers: [person] }, /number of travellers/],
      [approvalId!, price, { ...party, phone: "none" }, /missing or not valid/],
    ];
    for (const [id, amount, who, message] of tries) {
      await inside(agent, async (instance) => {
        await expect(instance.approveItem(id, amount, who)).rejects.toThrow(message);
      });
    }
    expect((await itemOf(agent, "flight")).status).toBe("approval");
  });

  it("ignores a second tap", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { approvalId, price } = await itemOf(agent, "flight");
    await inside(agent, async (instance) => {
      const taps = [1, 2].map(() => instance.approveItem(approvalId!, price, party));
      const results = await Promise.allSettled(taps);
      expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
    });
    await reaches(agent, "flight", "booked");
  });

  it("asks again when the price changes after approval", async () => {
    const agent = await tripReady("demo-flight-price-rise");
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const first = await itemOf(agent, "flight");
    await agent.approveItem(first.approvalId!, first.price, party);

    await vi.waitFor(async () => {
      const item = await itemOf(agent, "flight");
      expect(item.status).toBe("approval");
      expect(item.price.amount).toBe(first.price.amount + 15);
      expect(item.previousPrice).toEqual(first.price);
      expect(item.approvalId).not.toBe(first.approvalId);
    }, 10_000);
    const { flights } = await stateOf(agent);
    const chosen = flights.options.find(({ id }) => id === flights.selectedId)!;
    expect(chosen.price.amount).toBe(first.price.amount + 15);
    await approve(agent, "flight");
    await reaches(agent, "flight", "booked");
  });

  it("stops at a failure, then books another option without repeating the flight", async () => {
    const agent = await tripReady("demo-flight-1", "demo-stay-sold-out");
    await agent.startBooking();
    await approve(agent, "flight");
    await approve(agent, "stay");
    await stops(agent);
    expect((await itemOf(agent, "stay")).problem).toMatch(/sold out/);
    const flight = await itemOf(agent, "flight");

    await agent.updateDetails({ travellers: 1 });
    expect((await stateOf(agent)).details.travellers).toBe(2);

    await agent.selectStay("demo-stay-3", (await stateOf(agent)).stays.searchId);
    await expireSelectedFlight(agent);
    await agent.startBooking();
    await approve(agent, "stay");
    await reaches(agent, "stay", "booked");
    expect(await itemOf(agent, "flight")).toEqual(flight);
  });

  it("books nothing when the user says no", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    await agent.declineItem((await itemOf(agent, "flight")).approvalId!);
    await stops(agent);
    const { items } = (await stateOf(agent)).booking!;
    expect(items.map(({ status }) => status)).toEqual(["failed", "failed"]);
  });

  it("cancels a booked item", async () => {
    const agent = await tripReady("demo-flight-1", "demo-stay-sold-out");
    await agent.startBooking();
    await approve(agent, "flight");
    await approve(agent, "stay");
    await stops(agent);
    await agent.cancelItem((await itemOf(agent, "flight")).approvalId!);
    expect((await itemOf(agent, "flight")).status).toBe("cancelled");
  });

  it("does not let an answer to an old run reach the next one", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const old = await itemOf(agent, "flight");
    await agent.declineItem(old.approvalId!);
    await stops(agent);
    await agent.startBooking();
    await reaches(agent, "flight", "approval");

    await inside(agent, async (instance) => {
      await expect(instance.approveItem(old.approvalId!, old.price, party)).rejects.toThrow("nothing to approve");
      await expect(instance.declineItem(old.approvalId!)).rejects.toThrow("nothing to approve");
    });
    expect((await itemOf(agent, "flight")).status).toBe("approval");
  });

  it("ignores a workflow that was replaced", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const before = await stateOf(agent);
    await agent.askApproval("old-run", "flight", "old-run-flight-1", { amount: 1, currency: "EUR" });
    await agent.recordResult("old-run", "flight", { status: "booked", id: "x", reference: "OLD" });
    expect(await stateOf(agent)).toEqual(before);
  });

  it("does not cancel a later booking from an old screen", async () => {
    const agent = await tripReady("demo-flight-1", "demo-stay-sold-out");
    const bookFlight = async () => {
      await agent.startBooking();
      await approve(agent, "flight");
      await approve(agent, "stay");
      await stops(agent);
      return (await itemOf(agent, "flight")).approvalId!;
    };
    const first = await bookFlight();
    await agent.cancelItem(first);
    // Airlines take one order for each search, so another booking starts with new flights.
    expect((await stateOf(agent)).flights).toMatchObject({ status: "idle", selectedId: null });
    await agent.searchAgain("flights");
    await agent.selectFlight("demo-flight-1", (await stateOf(agent)).flights.searchId);
    const second = await bookFlight();
    expect(second).not.toBe(first);
    await agent.cancelItem(first);
    expect((await itemOf(agent, "flight")).status).toBe("booked");
  });

  it("books nothing for a browser that may lose the trip", async () => {
    const agent = await tripReady();
    await inside(agent, async (instance) => {
      for (const temporary of [null, true]) {
        instance.setState({ ...instance.state, temporary });
        await expect(instance.startBooking()).rejects.toThrow(/hasn't saved the trip/);
      }
      expect(instance.state.booking).toBeNull();
      instance.setState({ ...instance.state, temporary: false });
    });
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { approvalId, price } = await itemOf(agent, "flight");
    await inside(agent, async (instance) => {
      await instance.setTimeZone("Europe/Lisbon", false);
      await expect(instance.approveItem(approvalId!, price, party)).rejects.toThrow(/hasn't saved the trip/);
      await instance.declineItem(approvalId!);
    });
    await stops(agent);
    expect((await itemOf(agent, "flight")).status).toBe("failed");
  });

  it("clears a trip with bookings only once the user has seen them", async () => {
    const agent = await tripReady("demo-flight-1", "demo-stay-sold-out");
    await agent.startBooking();
    await approve(agent, "flight");
    await approve(agent, "stay");
    await stops(agent);
    const { approvalId } = await itemOf(agent, "flight");
    await inside(agent, async (instance) => {
      const { tripId } = instance.state;
      await expect(instance.clearData(tripId)).rejects.toThrow("haven't seen");
      expect(instance.state.cleared).toBe(false);
      await instance.clearData(tripId, [approvalId!]);
      expect(instance.state.cleared).toBe(true);
    });
  });

  it("deletes the workflows before it says that the trip is gone, and tries again if it can't", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const runId = (await stateOf(agent)).booking!.id;
    await inside(agent, async (instance) => {
      const said: string[] = [];
      const { BOOKING } = env;
      const broken = { deleteBatch: () => Promise.reject(new Error("unavailable")) };
      Object.assign(instance, {
        env: { ...env, BOOKING: broken },
        broadcast: (message: string) => said.push(message),
        destroy: async () => {},
      });
      // No alarm in this test, so that each attempt runs when it is called.
      const retries: unknown[] = [];
      Object.assign(instance, { schedule: async (...call: unknown[]) => retries.push(call) });
      const usage = exports.UsageLimits.getByName("all-visitors");
      await usage.reserveWatch(instance.name, DEPART);
      await instance.clearData(instance.state.tripId);
      await expect(instance.deleteEverything()).rejects.toThrow("unavailable");
      // Other visitors do not have to wait for Cloudflare to get the watch's place.
      const places = await runInDurableObject(usage, (_usage, { storage }) =>
        storage.sql.exec("SELECT * FROM watches WHERE who = ?", instance.name).toArray(),
      );
      expect(places).toEqual([]);
      expect(said.join()).not.toContain("trip-deleted");
      expect(retries.at(-1)).toEqual([60, "deleteEverything", 2, { idempotent: true }]);

      Object.assign(instance, { env: { ...env, BOOKING } });
      await instance.deleteEverything(2);
      expect(said.join()).toContain("trip-deleted");
    });
    await expect(env.BOOKING.get(runId).then((run) => run.status())).rejects.toThrow(/not_found/);
  });

  it("unlocks a trip whose booking was saved but never reached Cloudflare", async () => {
    const agent = await tripReady();
    await inside(agent, async (instance) => {
      // The agent stops after it saved the booking and before it starts the run.
      const item = { kind: "flight" as const, title: "Flight", offerId: "x", price: { amount: 1, currency: "EUR" } };
      const open = { previousPrice: null, status: "waiting" as const, approvalId: null, providerId: null, reference: null, problem: null };
      const id = crypto.randomUUID();
      const booking = { id, running: true, items: [{ ...item, ...open }] };
      instance.setState({ ...instance.state, booking });
      await instance.onStart();
      await instance.onStart();
      const planned = await instance.listSchedules();
      expect(planned).toMatchObject([{ callback: "repairBooking", payload: id }]);
      await instance.cancelSchedule(planned[0]!.id);

      const real = (instance as unknown as { env: Env }).env;
      const answers = (get: () => unknown) =>
        Object.assign(instance, { env: { ...real, BOOKING: { get: async () => get() } } });
      answers(() => {
        throw new Error("unavailable");
      });
      await instance.repairBooking(id);
      expect(instance.state.booking!.running).toBe(true);
      expect(await instance.listSchedules()).toHaveLength(1);
      answers(() => ({ status: async () => ({ status: "running" }) }));
      await instance.repairBooking(id);
      expect(instance.state.booking!.running).toBe(true);

      Object.assign(instance, { env: real });
      await instance.repairBooking(id);
      expect(instance.state.booking).toMatchObject({ running: false, items: [{ status: "failed" }] });
    });
  });

  it("keeps the flight's price in the total once it is booked", async () => {
    const agent = await tripReady("demo-flight-1", "demo-stay-sold-out");
    await agent.startBooking();
    await approve(agent, "flight");
    await approve(agent, "stay");
    await stops(agent);
    await expireSelectedFlight(agent);
    await agent.selectStay("demo-stay-3", (await stateOf(agent)).stays.searchId);
    expect((await stateOf(agent)).messages.at(-1)!.text).toMatch(/left/);
  });

  it("only counts a booking run that may have started", async () => {
    const agent = await tripReady();
    await inside(agent, async (instance) => {
      const given: unknown[] = [];
      const usage = { take: () => true, giveBack: (...call: unknown[]) => given.push(call) };
      Object.defineProperty(instance, "usage", { value: usage });
      const runWorkflow = instance.runWorkflow.bind(instance);
      const startWith = async (run: typeof runWorkflow) => {
        Object.assign(instance, { runWorkflow: run });
        await instance.startBooking();
        expect(instance.state.booking!.running).toBe(false);
      };

      await startWith(() => Promise.reject(new Error("unavailable")));
      expect(given).toHaveLength(1);
      // The run exists, but its answer got lost.
      await startWith(async (...call) => {
        await runWorkflow(...call);
        throw new Error("timeout");
      });
      expect(given).toHaveLength(1);
    });
  });

  it("lets each approval book only once, and nothing without one", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { approvalId } = await itemOf(agent, "flight");
    const { id } = (await stateOf(agent)).booking!;
    expect(await agent.claimAttempt(id, approvalId!)).toBe("refused");
    await inside(agent, async (instance) => {
      const { booking } = instance.state;
      const items = booking!.items.map((item) => (item.kind === "flight" ? { ...item, status: "booking" as const } : item));
      instance.setState({ ...instance.state, booking: { ...booking!, items } });
      expect(instance.claimAttempt("another-run", approvalId!)).toBe("refused");
      expect(instance.claimAttempt(id, "another-approval")).toBe("refused");
      expect(instance.claimAttempt(id, approvalId!)).toBe("claimed");
      expect(instance.claimAttempt(id, approvalId!)).toBe("repeated");
    });
  });

  it("cannot be approved once the trip is cleared", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { approvalId, price } = await itemOf(agent, "flight");
    await inside(agent, async (instance) => {
      const clearing = instance.clearData(instance.state.tripId);
      await expect(instance.approveItem(approvalId!, price, party)).rejects.toThrow("nothing to approve");
      await clearing;
      expect(instance.state).toMatchObject({ cleared: true, booking: null });
    });
  });

  it("keeps traveller details out of the trip", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await approve(agent, "flight");
    await reaches(agent, "flight", "booked");
    const saved = JSON.stringify(await stateOf(agent));
    for (const secret of ["Testa", "Traveller\"", party.email, party.phone, person.bornOn]) {
      expect(saved).not.toContain(secret);
    }
  });
});

describe("when the approval never comes", () => {
  it("times out and books nothing", async () => {
    await using workflows = await introspectWorkflow(env.BOOKING);
    await workflows.modifyAll(async (modifier) => {
      await modifier.forceEventTimeout({ name: "answer flight-1" });
    });
    const agent = await tripReady();
    await agent.startBooking();
    await stops(agent);
    expect((await itemOf(agent, "flight")).problem).toMatch(/timed out/);
  });
});

