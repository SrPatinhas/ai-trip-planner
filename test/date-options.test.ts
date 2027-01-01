import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { inventedPrices } from "../evals/checks";
import type { Reading } from "../src/agent/assistant";
import { costsOf, dateOptions, describeCosts, lowest, moveDate } from "../src/agent/date-options";
import { type DateOption, noChoice, selected, shownList, type TripState } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import { DemoFlights } from "../src/providers/demo-flights";
import { DEPART, RETURN } from "./dates";

const trip = {
  origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 2, budget: 900,
  needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300,
};
const later = { departOn: moveDate(DEPART, 7)!, returnOn: moveDate(RETURN, 7)! };

async function start(details: Record<string, unknown> = trip) {
  const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
  const state = () => runInDurableObject(agent, (instance: TripAgent) => instance.state);
  await agent.setTimeZone("UTC", true);
  await agent.updateDetails(details);
  const last = async () => (await state()).messages.at(-1)!.text;
  const say = async (text: string) => {
    expect(await agent.sendMessage(text)).toBeNull();
    const now = await state();
    expect(inventedPrices(now)).toEqual([]);
    return now;
  };
  const choose = async () => {
    const { flights } = await state();
    await agent.selectFlight(flights.options[0]!.id, flights.searchId);
    const { stays } = await state();
    await agent.selectStay(stays.options[0]!.id, stays.searchId);
    return state();
  };
  return { agent, state, last, say, choose };
}
const letters = (state: TripState) => dateOptions(state).map(({ letter, departOn }) => `${letter} ${departOn}`);

describe("adding date options", () => {
  it("opens the form and still looks up the alternative dates", async () => {
    const { say } = await start();
    const after = await say("Move the trip a week later and show me a form");
    expect(after.filling).toBe(true);
    expect(after.details).toMatchObject({ departOn: DEPART, returnOn: RETURN });
    expect(after.alternatives).toMatchObject([later]);
  });

  it("keeps the trip and its choices, and looks up the prices of the other dates", async () => {
    const { say, choose } = await start();
    const before = await choose();
    const after = await say("Move the trip one week later");
    expect(after.details).toEqual(before.details);
    expect(after.flights).toEqual(before.flights);
    expect(after.stays).toEqual(before.stays);
    expect(letters(after)).toEqual([`A ${DEPART}`, `B ${later.departOn}`]);
    const [option] = after.alternatives;
    expect(option!.flights.options[0]!.outbound.departAt.slice(0, 10)).toBe(later.departOn);
    expect(option!.stays.status).toBe("ready");
    expect(shownList(after)).toBe("dates");
    expect(after.messages.at(-1)!.text).toMatch(/^I added option B.*Option A is still your trip\.$/);
  });

  it("takes four options at most, and none twice", async () => {
    const { agent, state, last } = await start();
    expect(await agent.addDates({ action: "add", departOn: DEPART, returnOn: RETURN })).toMatch(/^Option A already/);
    for (const days of [7, 14, 21]) expect(await agent.addDates({ action: "shift", days })).toBeNull();
    expect(await agent.addDates({ action: "shift", days: 7 })).toMatch(/^I can compare 4/);
    const { alternatives } = await state();
    expect(alternatives).toHaveLength(3);
    await agent.removeDates(alternatives[0]!.id);
    expect(await last()).toBe("I removed option B.");
    // The free letter is used again.
    await agent.addDates({ action: "shift", days: 28 });
    expect(letters(await state()).map((text) => text[0])).toEqual(["A", "B", "C", "D"]);
  });

  it("refuses dates that make no sense, and changes nothing", async () => {
    const { agent, state } = await start();
    const bad = [
      { action: "add", departOn: "2020-01-01", returnOn: "2020-01-05" },
      { action: "add", departOn: later.returnOn, returnOn: later.departOn },
      { action: "add", departOn: "soon", returnOn: "later" },
      { action: "shift", days: -5000 },
      { action: "shift", days: 0 },
      { action: "shift", days: 1.5 },
    ] as const;
    for (const request of bad) expect(await agent.addDates(request)).toBeTruthy();
    expect((await state()).alternatives).toEqual([]);
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await expect(instance.addDates({ action: "choose", letter: "A" } as never)).rejects.toThrow("Unknown request");
    });
  });

  it("needs the dates of the trip first, and takes the first ones as the trip's own", async () => {
    const { agent, say } = await start({ destination: "Rome" });
    expect(await agent.addDates({ action: "shift", days: 7 })).toMatch(/^Tell me the dates/);
    const reading: Reading = { changes: {}, pick: null, watch: null, answer: null, dates: { action: "add", ...later } };
    await runInDurableObject(agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    const state = await say("what about these dates");
    expect(state.details).toMatchObject(later);
    expect(state.alternatives).toEqual([]);
  });

  it("does not overwrite the trip's dates when the LLM also reports the new ones as a change", async () => {
    const { agent, say } = await start();
    const reading: Reading = { changes: { ...later, travellers: 3 }, pick: null, watch: null, answer: null, dates: { action: "shift", days: 7 } };
    await runInDurableObject(agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    const state = await say("one week later, and we are three");
    expect(state.details).toMatchObject({ departOn: DEPART, returnOn: RETURN, travellers: 3 });
    expect(state.alternatives).toMatchObject([later]);
  });
});

describe("choosing a date option", () => {
  it("swaps the dates with everything that was found and chosen, and back", async () => {
    const { say, choose } = await start();
    const first = await choose();
    await say("Move the trip one week later");
    const second = await say("choose option B");
    expect(second.details).toMatchObject(later);
    expect(second.option.letter).toBe("B");
    expect(selected(second.flights)).toBeNull();
    expect(second.comparing).toBe(false);
    const back = await say("Go back to option A");
    expect(back.details).toEqual(first.details);
    expect(back.flights).toEqual(first.flights);
    expect(back.stays).toEqual(first.stays);
    expect(letters(back)).toHaveLength(2);
  });

  it('takes "the second one" for the dates while they are on screen, and only then', async () => {
    const { agent, state, say } = await start();
    await say("Move the trip one week later");
    // The page showed other options when the user wrote this.
    await agent.sendMessage("the second one", "older");
    expect((await state()).messages.at(-1)!.text).toMatch(/^The options have changed/);
    await say("Move the trip two weeks later");
    expect((await say("the first flight")).messages.at(-1)!.text).toMatch(/^I'm comparing dates now/);
    await say("Move the trip 3 weeks later");
    expect((await say("the second one")).option.letter).toBe("B");
    expect(selected((await say("the second one")).flights)?.airline).toBe("Sample Airways");
  });

  it("says when there is no such option", async () => {
    const { agent, state, say } = await start();
    const before = await state();
    const after = await say("choose option C");
    expect(after.messages.at(-1)!.text).toMatch(/^There is no option C/);
    expect(after.details).toEqual(before.details);
    expect(await agent.chooseDates("unknown")).toBe("That date option is no longer there.");
    expect(await agent.chooseDates(before.option.id)).toMatch(/already your trip/);
  });
});

describe("changing the trip around its date options", () => {
  it("keeps the dates and drops prices that no longer fit", async () => {
    const { agent, state } = await start();
    await agent.addDates({ action: "shift", days: 7 });
    await agent.updateDetails({ travellers: 3 });
    const [option] = (await state()).alternatives;
    expect(option).toMatchObject({ ...later, flights: noChoice, stays: noChoice });
    await agent.priceDates(option!.id);
    expect((await state()).alternatives[0]!.flights.status).toBe("ready");
  });

  it("keeps prices that a change doesn't touch", async () => {
    const { agent, state } = await start();
    await agent.addDates({ action: "shift", days: 7 });
    const [before] = (await state()).alternatives;
    await agent.updateDetails({ budget: 1500 });
    expect((await state()).alternatives[0]).toEqual(before);
    await agent.updateDetails({ stayType: "hostel" });
    expect((await state()).alternatives[0]).toMatchObject({ flights: before!.flights, stays: noChoice });
  });

  it("does not give the trip the dates of another option", async () => {
    const { agent, state } = await start();
    await agent.addDates({ action: "shift", days: 7 });
    const { problems } = await agent.updateDetails(later);
    expect(problems).toEqual(["Option B already has those dates. Choose it to use them."]);
    expect(letters(await state())).toEqual([`A ${DEPART}`, `B ${later.departOn}`]);
  });

  it("only looks at the other options once something is booked", async () => {
    const { agent, state, choose } = await start();
    await agent.addDates({ action: "shift", days: 7 });
    await choose();
    const [option] = (await state()).alternatives;
    await runInDurableObject(agent, (instance: TripAgent) => {
      const item = { kind: "flight", status: "booked", title: "Flight", price: { amount: 1, currency: "EUR" }, offerId: "x" };
      instance.setState({ ...instance.state, booking: { id: "b", running: false, items: [item as never] } });
    });
    const booked = await state();
    const tries = [
      () => agent.chooseDates(option!.id),
      () => agent.removeDates(option!.id),
      () => agent.priceDates(option!.id),
      () => agent.addDates({ action: "shift", days: 14 }),
    ];
    for (const attempt of tries) expect(await attempt()).toMatch(/^The flight is already booked/);
    const after = await state();
    expect({ ...after, messages: [] }).toEqual({ ...booked, messages: [] });
  });

  it("opens a trip from before there were date options", async () => {
    const { agent, state, choose } = await start();
    const before = await choose();
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const { option, alternatives, comparing, place, ...old } = instance.state;
      instance.setState(old as TripState);
      await instance.onStart();
    });
    const { messages, busy, place, ...after } = await state();
    expect({ ...before, ...after }).toEqual(before);
    expect(after.alternatives).toEqual([]);
  });
});

describe("what an option costs", () => {
  const money = (amount: number) => ({ amount, currency: "EUR" });
  const option = (id: string, flight: number, stay: number, expiresAt = "2099-01-01T00:00:00Z"): DateOption =>
    ({
      id, letter: id, departOn: DEPART, returnOn: RETURN, transport: noChoice,
      flights: { ...noChoice, status: "ready", options: [{ id: "f", price: money(flight), expiresAt }, { id: "dear", price: money(999), expiresAt }] },
      stays: { ...noChoice, status: "ready", options: [{ id: "s", price: money(stay), payAtStay: money(10) }] },
    }) as unknown as DateOption;

  it("adds up the cheapest until the user has chosen both", () => {
    const cheap = option("A", 100, 200);
    expect(costsOf(cheap)).toMatchObject({ totals: [money(310)], chosen: false });
    const chosen = { flights: { ...cheap.flights, selectedId: "dear" }, stays: { ...cheap.stays, selectedId: "s" } };
    expect(costsOf(chosen)).toMatchObject({ totals: [money(1209)], chosen: true });
    expect(costsOf({ ...cheap, stays: noChoice }).totals).toBeNull();
  });

  it("does not call a chosen flight the cheapest", () => {
    const cheap = option("A", 100, 200);
    expect(describeCosts(cheap)).toBe("The cheapest flight and stay come to €310.00.");
    expect(describeCosts({ ...cheap, flights: { ...cheap.flights, selectedId: "dear" } })).toBe("With your choice so far, it comes to about €1,209.00.");
  });

  it("counts the nights from the day the estimated flight lands", async () => {
    const { agent, state } = await start();
    const real = DemoFlights.prototype.search;
    const spy = vi.spyOn(DemoFlights.prototype, "search").mockImplementation(async (query) =>
      (await real.call(new DemoFlights(), query)).map((flight) => ({
        ...flight, outbound: { ...flight.outbound, arriveAt: `${moveDate(query.departOn, 1)}T06:00:00` },
      })),
    );
    await agent.addDates({ action: "shift", days: 7 });
    spy.mockRestore();
    const [added] = (await state()).alternatives;
    expect(added!.stays.status).toBe("ready");
    expect(JSON.parse(added!.stays.inputs!)[1]).toBe(moveDate(later.departOn, 1));
    // Choosing it keeps those stays, because nothing about them has changed.
    await agent.chooseDates(added!.id);
    expect((await state()).stays).toEqual(added!.stays);
  });

  it("names the lowest total only when that is certain", () => {
    expect(lowest([option("A", 100, 200), option("B", 90, 200)])).toBe("B");
    expect(lowest([option("A", 100, 200), option("B", 100, 200)])).toBeNull();
    expect(lowest([option("A", 100, 200)])).toBeNull();
    expect(lowest([option("A", 100, 200), option("B", 90, 200), { ...option("C", 1, 1), flights: noChoice }])).toBeNull();
    expect(lowest([option("A", 100, 200), option("B", 90, 200), option("C", 1, 1, "2020-01-01T00:00:00Z")])).toBeNull();
    expect(lowest([option("A", 100, 200), option("B", 90, 200, "2020-01-01T00:00:00Z")])).toBeNull();
  });

  it("looks up expired prices again", async () => {
    const { agent, state } = await start();
    await agent.addDates({ action: "shift", days: 7 });
    const search = vi.spyOn(DemoFlights.prototype, "search");
    const [before] = (await state()).alternatives;
    await agent.priceDates(before!.id);
    expect(search).not.toHaveBeenCalled();
    await runInDurableObject(agent, (instance: TripAgent) => {
      const alternatives = instance.state.alternatives.map((one) => ({
        ...one, flights: { ...one.flights, options: one.flights.options.map((flight) => ({ ...flight, expiresAt: "2020-01-01T00:00:00Z" })) },
      }));
      instance.setState({ ...instance.state, alternatives });
    });
    await agent.priceDates(before!.id);
    expect(search).toHaveBeenCalledOnce();
    expect(costsOf((await state()).alternatives[0]!).expired).toBe(false);
    search.mockRestore();
  });
});
