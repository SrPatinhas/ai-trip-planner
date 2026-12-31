import { introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TripAgent } from "../src/agent/trip-agent";
import type { BookResult } from "../src/domain/booking";
import { DemoBooking } from "../src/providers/demo-booking";
import { ProviderError } from "../src/providers/errors";
import { HttpError } from "../src/providers/http";
import { DEPART, RETURN } from "./dates";

/** What happens to a booking when a provider, the workflow or the connection fails halfway. */

const person = {
  title: "ms" as const,
  givenName: "Testa",
  familyName: "Traveller",
  gender: "f" as const,
  bornOn: "1990-01-01",
};
const party = {
  travellers: [person, { ...person, givenName: "Second" }],
  email: "test@example.com",
  phone: "+351210000000",
};
type Kind = "flight" | "stay";
type Agent = Awaited<ReturnType<typeof tripReady>>;

const WAIT = { timeout: 10_000, interval: 50 };
const inside = <Result>(agent: Agent, call: (instance: TripAgent) => Promise<Result>) =>
  runInDurableObject(agent, call);
const stateOf = (agent: Agent) => runInDurableObject(agent, ({ state }: TripAgent) => state);
const itemOf = async (agent: Agent, kind: Kind) =>
  (await stateOf(agent)).booking!.items.find((item) => item.kind === kind)!;
const lastText = async (agent: Agent) => (await stateOf(agent)).messages.at(-1)!.text;
const reaches = (agent: Agent, kind: Kind, status: string) =>
  vi.waitFor(async () => expect((await itemOf(agent, kind)).status).toBe(status), WAIT);
const stops = (agent: Agent) =>
  vi.waitFor(async () => expect((await stateOf(agent)).booking!.running).toBe(false), WAIT);

async function tripReady() {
  const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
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
  await pickFlight(agent);
  await agent.selectStay("demo-stay-1", (await stateOf(agent)).stays.searchId);
  return agent;
}
async function pickFlight(agent: Awaited<ReturnType<typeof getAgentByName<Env, TripAgent>>>) {
  const { flights } = await runInDurableObject(agent, ({ state }: TripAgent) => state);
  await agent.selectFlight("demo-flight-1", flights.searchId);
}
async function approve(agent: Agent, kind: Kind) {
  await reaches(agent, kind, "approval");
  const { approvalId, price } = await itemOf(agent, kind);
  await agent.approveItem(approvalId!, price, party);
}
/** Makes the provider answer the flight's order like this, and count the orders. */
const flightOrders = (...results: (BookResult | Promise<BookResult>)[]) => {
  const orders = vi.fn();
  vi.spyOn(DemoBooking.prototype, "book").mockImplementation(async (token, { key }) => {
    if (JSON.parse(token).id.startsWith("demo-stay")) return { status: "booked", id: key, reference: "STAY" };
    orders();
    return results[Math.min(orders.mock.calls.length, results.length) - 1]!;
  });
  return orders;
};

afterEach(() => vi.restoreAllMocks());

describe("checking the price", () => {
  it("asks a provider that did not answer again", async () => {
    await using workflows = await introspectWorkflow(env.BOOKING);
    await workflows.modifyAll((modifier) => modifier.disableRetryDelays());
    const quote = vi.spyOn(DemoBooking.prototype, "quote").mockRejectedValueOnce(new HttpError("x", 503, null));
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    expect(quote).toHaveBeenCalledTimes(2);
  });

  it("does not say that an item is gone when the provider never answered", async () => {
    await using workflows = await introspectWorkflow(env.BOOKING);
    await workflows.modifyAll((modifier) => modifier.disableRetryDelays());
    vi.spyOn(DemoBooking.prototype, "quote").mockRejectedValue(new TypeError("connection lost"));
    const agent = await tripReady();
    await agent.startBooking();
    await stops(agent);
    expect((await itemOf(agent, "flight")).problem).toMatch(/didn't answer/);
  });

  it.each([
    [new HttpError("x", 410, null), /no longer available/],
    [new ProviderError("Passports are needed."), /Passports are needed/],
  ])("takes a clear no at once", async (error, problem) => {
    const quote = vi.spyOn(DemoBooking.prototype, "quote").mockRejectedValue(error);
    const agent = await tripReady();
    await agent.startBooking();
    await stops(agent);
    expect(quote).toHaveBeenCalledTimes(1);
    expect((await itemOf(agent, "flight")).problem).toMatch(problem);
  });
});

describe("asking for approval", () => {
  it("shows what exactly is booked, and until when it can be approved", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { facts, approveBy } = await itemOf(agent, "flight");
    expect(facts).toHaveLength(2);
    expect(facts![0]).toMatch(/12 May \d{4}, 07:20 from LIS, to ROM at 09:50, direct/);
    const minutes = (Date.parse(approveBy!) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(28);
    expect(minutes).toBeLessThanOrEqual(30);

    const stay = await itemOf(agent, "stay");
    expect(stay.facts!.join()).toMatch(/12 May .* to .*16 May .*4 nights.*Room/);
    expect(stay.terms).toMatch(/^(?:Refundable|Free to cancel)/);
    expect(stay.payAtStay).toMatchObject({ currency: "EUR" });
  });

  it("takes no approval after the time on the screen", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { approvalId, price, approveBy } = await itemOf(agent, "flight");
    await inside(agent, async (instance) => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(approveBy!) });
      try {
        await expect(instance.approveItem(approvalId!, price, party)).rejects.toThrow("time to approve this is over");
      } finally {
        vi.useRealTimers();
      }
      await instance.declineItem(approvalId!);
    });
    await stops(agent);
    expect((await itemOf(agent, "flight")).status).toBe("failed");
  });

  it("does not ask again when the workflow repeats its request", async () => {
    flightOrders(new Promise(() => {}));
    const agent = await tripReady();
    await agent.startBooking();
    await approve(agent, "flight");
    const before = await stateOf(agent);
    const { approvalId, price } = await itemOf(agent, "flight");
    await agent.askApproval(before.booking!.id, "flight", approvalId!, price);
    expect(await stateOf(agent)).toEqual(before);
  });

  it("does not order again when the answer arrived but its receipt got lost", async () => {
    const orders = flightOrders({ status: "booked", id: "order-1", reference: "R1" });
    const agent = await tripReady();
    await agent.startBooking();
    await reaches(agent, "flight", "approval");
    const { approvalId, price } = await itemOf(agent, "flight");
    await inside(agent, async (instance) => {
      const send = instance.sendWorkflowEvent.bind(instance);
      const losing = async (...call: Parameters<typeof send>) => {
        await send(...call);
        throw new Error("timeout");
      };
      Object.assign(instance, { sendWorkflowEvent: losing });
      await instance.approveItem(approvalId!, price, party);
      expect(instance.state.booking!.items[0]!.status).not.toBe("approval");
      Object.assign(instance, { sendWorkflowEvent: send });
    });
    await approve(agent, "stay");
    await stops(agent);
    expect(await itemOf(agent, "flight")).toMatchObject({ status: "booked", reference: "R1" });
    expect(orders).toHaveBeenCalledTimes(1);
  });

  it("never takes a booked item back, whatever arrives late", async () => {
    const agent = await tripReady();
    await agent.startBooking();
    await approve(agent, "flight");
    await reaches(agent, "flight", "booked");
    const { id } = (await stateOf(agent)).booking!;
    const booked = await itemOf(agent, "flight");
    await agent.checkingItem(id, "flight");
    await agent.askApproval(id, "flight", "late", booked.price);
    await agent.recordResult(id, "flight", { status: "failed", problem: "late" });
    await agent.recordResult(id, "flight", { status: "unknown" });
    expect(await itemOf(agent, "flight")).toEqual(booked);
  });
});

describe("a run that stops at Cloudflare", () => {
  it("unlocks the trip, and does not call the order failed", async () => {
    flightOrders(new Promise(() => {}));
    const agent = await tripReady();
    await agent.startBooking();
    await approve(agent, "flight");
    await vi.waitFor(() => expect(DemoBooking.prototype.book).toHaveBeenCalled(), WAIT);
    const { id } = (await stateOf(agent)).booking!;
    await inside(agent, async (instance) => {
      // Planned when the run started, so it needs no restart.
      expect(await instance.listSchedules()).toContainEqual(
        expect.objectContaining({ callback: "repairBooking", payload: id }),
      );
      await (await env.BOOKING.get(id)).terminate();
      await instance.repairBooking(id);
      expect(instance.state.booking).toMatchObject({ running: false, items: [{ status: "unknown" }, { status: "failed" }] });
    });
  });
});

describe("an order that was not confirmed", () => {
  async function unconfirmedFlight() {
    const orders = flightOrders({ status: "unknown", id: "pending-1" }, { status: "booked", id: "o2", reference: "R2" });
    const agent = await tripReady();
    await agent.startBooking();
    await approve(agent, "flight");
    await stops(agent);
    return { agent, orders };
  }

  it("holds everything until the user has checked it", async () => {
    const { agent, orders } = await unconfirmedFlight();
    expect(await itemOf(agent, "flight")).toMatchObject({ status: "unknown", providerId: "pending-1" });
    expect(await lastText(agent)).toMatch(/don't know whether the flight was booked/);
    expect(await agent.startBooking()).toMatch(/First settle the flight/);
    const { flights } = await stateOf(agent);
    expect(await agent.selectFlight("demo-flight-2", flights.searchId)).toMatch(/may be booked/);
    expect(orders).toHaveBeenCalledTimes(1);
  });

  it("can be tried again with new flights once the user found nothing", async () => {
    const { agent, orders } = await unconfirmedFlight();
    const { searchId } = (await stateOf(agent)).flights;
    await agent.confirmNotBooked((await itemOf(agent, "flight")).approvalId!);
    const { flights } = await stateOf(agent);
    expect(flights).toMatchObject({ status: "ready", selectedId: null });
    expect(flights.searchId).not.toBe(searchId);

    await pickFlight(agent);
    await agent.startBooking();
    await approve(agent, "flight");
    await reaches(agent, "flight", "booked");
    expect(orders).toHaveBeenCalledTimes(2);
  });

  it("can't be released twice, or while it is something else", async () => {
    const { agent } = await unconfirmedFlight();
    const { approvalId } = await itemOf(agent, "flight");
    await agent.confirmNotBooked(approvalId!);
    expect(await agent.confirmNotBooked(approvalId!)).toMatch(/went wrong/);
  });
});

describe("a flight that the airline refused", () => {
  it("needs a new search before the next order", async () => {
    flightOrders({ status: "failed", problem: "Refused." });
    const agent = await tripReady();
    await agent.startBooking();
    await approve(agent, "flight");
    await stops(agent);
    expect(await stateOf(agent)).toMatchObject({ flights: { status: "idle" }, stays: { selectedId: "demo-stay-1" } });
  });
});

describe("cancelling", () => {
  it("says what is paid back, and what went wrong", async () => {
    const cancel = vi.spyOn(DemoBooking.prototype, "cancel").mockRejectedValueOnce(new Error("503"));
    const agent = await tripReady();
    await agent.startBooking();
    await approve(agent, "flight");
    await approve(agent, "stay");
    await stops(agent);
    const { approvalId } = await itemOf(agent, "flight");
    expect(await agent.cancelItem(approvalId!)).toMatch(/still booked/);
    expect((await itemOf(agent, "flight")).status).toBe("booked");

    cancel.mockResolvedValueOnce({ amount: 10, currency: "EUR" });
    expect(await agent.cancelItem(approvalId!)).toBeNull();
    expect(await lastText(agent)).toMatch(/€10\.00 of €\d+\.00 is paid back/);
  });
});

describe("clearing a trip while a booking starts", () => {
  it("deletes the run, with the details that it could get", async () => {
    const agent = await tripReady();
    let runId = "";
    await inside(agent, async (instance) => {
      const run = instance.runWorkflow.bind(instance);
      // Keep the deletion waiting, so that only the start itself can clean up.
      const schedule = vi.spyOn(instance, "schedule").mockResolvedValue({} as never);
      Object.assign(instance, {
        runWorkflow: async (...call: Parameters<typeof run>) => {
          runId = instance.state.booking!.id;
          await instance.clearData(instance.state.tripId);
          return run(...call);
        },
      });
      await instance.startBooking();
      expect(instance.state.cleared).toBe(true);
      schedule.mockRestore();
    });
    await expect(env.BOOKING.get(runId).then((found) => found.status())).rejects.toThrow(/not_found/);
  });
});
