import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inventedPrices } from "../evals/checks";
import { MAX_ACTIVITY } from "../src/agent/activity";
import { DemoAssistant } from "../src/agent/demo-assistant";
import { itemsToBook } from "../src/agent/booking-items";
import { selected, shownListId } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import type { Booking, ItemStatus } from "../src/domain/booking";
import type { FlightOffer } from "../src/domain/flights";
import { emptyDetails } from "../src/domain/trip";
import { DemoFlights } from "../src/providers/demo-flights";
import { DemoStays } from "../src/providers/demo-stays";
import { DEPART, RETURN } from "./dates";

afterEach(() => void vi.restoreAllMocks());

const details = { origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 } as const;

async function start({ choose = true } = {}) {
  const agent = exports.TripAgent.getByName(crypto.randomUUID());
  const state = () => runInDurableObject(agent, (instance: TripAgent) => instance.state);
  await agent.setTimeZone("Europe/Lisbon", true);
  await agent.updateDetails(details);
  const choice = async (flight = "demo-flight-2", stay = "demo-stay-1") => {
    await agent.selectFlight(flight, (await state()).flights.searchId);
    await agent.selectStay(stay, (await state()).stays.searchId);
  };
  if (choose) await choice();
  const say = async (text: string) => {
    expect(await agent.sendMessage(text, shownListId(await state()))).toBeNull();
    const now = await state();
    expect(inventedPrices(now)).toEqual([]);
    return now.messages.at(-1)!.text;
  };
  const setStatus = (flight: ItemStatus, stay: ItemStatus) =>
    runInDurableObject(agent, (instance: TripAgent) => {
      const statuses = { flight, stay };
      const items = itemsToBook({ ...instance.state, booking: null }).map((item) => ({ ...item, status: statuses[item.kind], approvalId: item.kind, providerId: "example" }));
      instance.setState({ ...instance.state, booking: { id: "b", running: false, items } as Booking });
    });
  const events = async () => (await state()).activity.map(({ type }) => type);
  return { agent, state, say, choice, setStatus, events };
}

/** The demo's flights with other prices or terms. */
function changeFlights(change: (flight: FlightOffer) => Partial<FlightOffer>) {
  const search = DemoFlights.prototype.search;
  vi.spyOn(DemoFlights.prototype, "search").mockImplementation(async function (this: DemoFlights, query) {
    return (await search.call(this, query)).map((flight) => ({ ...flight, ...change(flight) }));
  });
}
const raised = (by: number) => ({ price }: FlightOffer) => ({ price: { ...price, amount: price.amount + by } });

describe("the activity", () => {
  it("records what happened, with the values before and after", async () => {
    const { agent, state, say, events } = await start();
    expect(await events()).toEqual(["created", "selected", "selected"]);
    const [created, flight] = (await state()).activity;
    expect(created).toMatchObject({ part: "trip", to: "Rome" });
    expect(flight).toMatchObject({ part: "flight", text: "Flight selected", from: null });
    expect(flight!.to).toMatch(/^Sample Airways, €/);
    expect(Date.parse(flight!.at)).toBeGreaterThan(Date.now() - 60_000);

    await say("Move the trip one week later");
    expect((await state()).activity.at(-1)).toMatchObject({ type: "dates-added", text: "Date option B added" });
    await say("option B");
    const last = (await state()).activity.at(-1)!;
    expect(last).toMatchObject({ type: "dates", text: "Travel dates changed" });
    expect(last.from).toMatch(/^option A, /);
    expect(last.to).toMatch(/^option B, /);

    await agent.updateDetails({ destination: "Madrid" });
    expect((await state()).activity.at(-1)).toMatchObject({ type: "destination", from: "Rome", to: "Madrid" });
  });

  it("records nothing for a question, a refused choice or the same choice again", async () => {
    const { agent, state, say, events } = await start();
    const before = await events();
    await say("How much is it in total?");
    const { flights } = await state();
    await agent.selectFlight("demo-flight-2", flights.searchId);
    await agent.selectFlight("demo-flight-1", "old");
    expect(await events()).toEqual(before);
  });

  it("names the choice that another one replaced, also after a new search", async () => {
    const { agent, state, choice } = await start();
    await agent.searchAgain("flights");
    await choice("demo-flight-1");
    const event = (await state()).activity.findLast(({ part }) => part === "flight")!;
    expect(event.from).toMatch(/^Sample Airways/);
    expect(event.to).toMatch(/^Demo Air/);
  });

  it("records experiences that were added and removed, and a cancelled booking", async () => {
    const { agent, state, say, setStatus, events } = await start();
    await setStatus("booked", "booked");
    await say("Find things to do in Rome");
    await say("add number 1");
    const { title } = (await state()).added[0]!;
    expect((await state()).activity.at(-1)).toMatchObject({ type: "experience-added", to: title });
    await say(`remove ${title}`);
    expect((await state()).activity.at(-1)).toMatchObject({ type: "experience-removed", from: title });
    await agent.cancelItem("flight");
    expect(await events()).toContain("cancelled");
  });

  it("keeps the latest only", async () => {
    const { agent, state } = await start();
    await runInDurableObject(agent, (instance: TripAgent) => {
      const [first] = instance.state.activity;
      instance.setState({ ...instance.state, activity: Array.from({ length: MAX_ACTIVITY }, (_, index) => ({ ...first!, id: String(index) })) });
    });
    await agent.updateDetails({ destination: "Madrid" });
    const { activity } = await state();
    expect(activity).toHaveLength(MAX_ACTIVITY);
    expect(activity[0]!.id).toBe("1");
    expect(activity.at(-1)!.type).toBe("destination");
  });
});

describe("the price of an offer that a new search finds again", () => {
  it("is compared with the last other price, and only real ones are kept", async () => {
    const { agent, state } = await start({ choose: false });
    const first = (await state()).flights.options.find(({ id }) => id === "demo-flight-2")!;
    expect(first.earlier).toBeUndefined();
    await agent.searchAgain("flights");
    expect((await state()).flights.options.every(({ earlier }) => !earlier)).toBe(true);

    changeFlights(raised(-10));
    await agent.searchAgain("flights");
    const now = (await state()).flights.options;
    expect(now.find(({ id }) => id === "demo-flight-2")!.earlier).toMatchObject([{ price: first.price }]);
    // This one states no terms, so nobody knows whether it is the same fare.
    expect(now.find(({ id }) => id === "demo-flight-price-rise")!.earlier).toBeUndefined();
    // The change stays visible when nothing changes after it.
    await agent.searchAgain("flights");
    expect((await state()).flights.options.find(({ id }) => id === "demo-flight-2")!.earlier).toHaveLength(1);
  });

  it("is not compared for other travellers, or when two offers look the same", async () => {
    const { agent, state } = await start({ choose: false });
    await agent.updateDetails({ travellers: 3 });
    expect((await state()).flights.options.every(({ earlier }) => !earlier)).toBe(true);
    await agent.updateDetails({ travellers: 2 });
    const search = DemoFlights.prototype.search;
    vi.spyOn(DemoFlights.prototype, "search").mockImplementation(async function (this: DemoFlights, query) {
      const [, one] = await search.call(this, query);
      return [5, 300].map((more) => ({ ...one!, id: `fare-${more}`, price: { ...one!.price, amount: one!.price.amount + more } }));
    });
    await agent.searchAgain("flights");
    expect((await state()).flights.options.every(({ earlier }) => !earlier)).toBe(true);
  });
});

describe("requests about the trip as it is", () => {
  it("find a cheaper flight, and keep the stay", async () => {
    const { state, say } = await start();
    const before = await state();
    expect(await say("Find a cheaper flight.")).toMatch(/^One option costs less than yours \(Sample Airways, €[\d.]+\)\. I found 3 flights/);
    const after = await state();
    expect(after.flights.selectedId).toBeNull();
    expect(after.stays).toEqual(before.stays);
    expect(after.details).toEqual(before.details);
  });

  it("keep the flight when nothing is cheaper or the search fails, without an event", async () => {
    const { state, say, choice, events } = await start({ choose: false });
    await choice("demo-flight-1");
    const before = await state();
    expect(await say("Find a cheaper flight")).toContain("I found no cheaper flight than yours. Yours stays: Demo Air");
    vi.spyOn(DemoFlights.prototype, "search").mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await say("another flight please")).toContain("Yours stays: Demo Air");
    expect((await state()).flights).toEqual(before.flights);
    expect(await events()).toEqual(before.activity.map(({ type }) => type));
  });

  it("change the hotel but keep the flight", async () => {
    const { state, say } = await start();
    const before = await state();
    const flights = vi.spyOn(DemoFlights.prototype, "search");
    const stays = vi.spyOn(DemoStays.prototype, "search");
    expect(await say("Change the hotel but keep the flight.")).toMatch(/Your other choices stay\./);
    const after = await state();
    expect(flights).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledOnce();
    expect(after.flights).toEqual(before.flights);
    expect(after.stays).toMatchObject({ status: "ready", selectedId: null });
  });

  it("never touch what is booked", async () => {
    const { state, say, setStatus } = await start();
    await setStatus("booked", "failed");
    const before = await state();
    expect(await say("Find a cheaper flight")).toContain("The flight is already booked. Cancel it before");
    expect((await state()).flights).toEqual(before.flights);
    await say("Change the hotel");
    expect((await state()).flights).toEqual(before.flights);
    expect((await state()).stays.selectedId).toBeNull();
  });

  it("describe an option without choosing it, in a call too", async () => {
    const { agent, state, say } = await start({ choose: false });
    expect(await say("What about the second option?")).toMatch(/^Option 2: Sample Airways, €.*say "take option 2"\.$/);
    expect(selected((await state()).flights)).toBeNull();
    const spoken = await runInDurableObject(agent, (instance: TripAgent) => instance.onTurn("What about the third one?"));
    expect(spoken).toMatch(/^Option 3: Price Rise Jet, \d+ euros/);
    await say("the second one");
    expect(selected((await state()).flights)?.airline).toBe("Sample Airways");
  });

  it("add an experience by its number or name, and add up the trip", async () => {
    const { state, say, setStatus } = await start();
    expect(await say("Find things to do")).toBe("I look for things to do once your flight and every stay are booked.");
    await setStatus("booked", "booked");
    expect(await say("What can we do in Rome?")).toMatch(/^I found \d+ things to do in Rome, from €/);
    const [first, second] = (await state()).experiences.options;
    await say("the second one");
    await say(`add ${first!.title}`);
    expect((await state()).added.map(({ id }) => id)).toEqual([second!.id, first!.id]);
    expect(await say("What is the total cost?")).toMatch(/^Your trip comes to about €/);
  });
});

it("the demo tells requests from wishes", async () => {
  const context = { today: "2027-03-01", details: { ...emptyDetails, destination: "Rome" }, asked: null, options: ["Casa, €100"], chosen: ["Flight"], history: [] };
  const read = async (text: string, more = {}) => (await new DemoAssistant().read(text, { ...context, ...more })).request ?? null;
  expect(await read("find a cheaper hotel in Florence please")).toEqual({ action: "cheaper", part: "stay", name: "Florence" });
  expect(await read("a cheaper hotel in the centre")).toEqual({ action: "cheaper", part: "stay" });
  expect(await read("keep the flight but find another hotel")).toEqual({ action: "change", part: "stay" });
  expect(await read("Change the hotel to an apartment")).toBeNull();
  expect(await read("From Lisbon to Tours")).toBeNull();
  expect(await read("a cheaper hotel", { chosen: [], options: [] })).toBeNull();
});
