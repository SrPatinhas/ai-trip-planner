import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { inventedPrices } from "../evals/checks";
import type { Reading } from "../src/agent/assistant";
import { selected, shownFlights, shownListId, shownStays, type TripState } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import type { FlightOffer } from "../src/domain/flights";
import { arrange, canView, FLIGHT_FILTERS, FLIGHT_SORTS, worthKeeping } from "../src/domain/list-view";
import { DemoStays } from "../src/providers/demo-stays";
import { DEPART, RETURN } from "./dates";

const flight = (id: string, amount: number, minutes: number | null, stops = 0, checked = 0, allowed = false) =>
  ({
    id,
    price: { amount, currency: "EUR" },
    outbound: { durationMinutes: minutes, stops },
    inbound: { durationMinutes: minutes, stops: 0 },
    terms: { bags: { cabin: 0, checked }, refund: { allowed, fee: null }, change: null },
  }) as unknown as FlightOffer;
const ids = (options: { id: string }[]) => options.map(({ id }) => id).join("");

describe("arranging a list", () => {
  const flights = [flight("a", 100, 600, 2), flight("b", 120, 170, 0, 1), flight("c", 400, 150), flight("d", 110, null, 1, 0, true)];
  const view = (sort: string, ...only: string[]) => ids(arrange("flights", flights, { sort, only }));

  it("sorts by price, by duration and by the fixed rule for both", () => {
    expect(view("cheapest")).toBe("adbc");
    // An unknown duration is never called fast.
    expect(view("fastest")).toBe("cbad");
    expect(view("recommended")).toBe("bdac");
  });

  it("keeps what has everything that was asked for", () => {
    expect(view("cheapest", "direct")).toBe("bc");
    expect(view("cheapest", "direct", "bag")).toBe("b");
    expect(view("cheapest", "bag", "refundable")).toBe("");
  });

  it("keeps enough of a large search for every view to be exact", () => {
    const many = Array.from({ length: 700 }, (_, index) =>
      flight(`${index} `, 100 + ((index * 37) % 701), 100 + ((index * 53) % 709), index % 3, index % 5 === 0 ? 1 : 0, index % 7 === 0),
    );
    const kept = worthKeeping("flights", many);
    expect(kept.length).toBeLessThan(100);
    expect(kept.map(({ price }) => price.amount)).toEqual(kept.map(({ price }) => price.amount).toSorted((a, b) => a - b));
    for (const sort of FLIGHT_SORTS) {
      for (const only of [[], ["direct"], ["bag", "refundable"], [...FLIGHT_FILTERS]]) {
        expect(ids(arrange("flights", kept, { sort, only }))).toBe(ids(arrange("flights", many, { sort, only })));
      }
    }
  });

  it("knows which list has which sort and filter", () => {
    expect(canView("flights", { sort: "fastest", only: ["bag"] })).toBe(true);
    expect(canView("stays", { sort: "fastest" })).toBe(false);
    expect(canView("stays", { sort: "constructor", only: [] })).toBe(false);
  });
});

const trip = {
  origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 2, budget: 900,
  needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300,
};
async function start() {
  const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
  await agent.updateDetails(trip);
  const state = () => runInDurableObject(agent, (instance: TripAgent) => instance.state);
  const say = async (text: string, seen?: string | null) => {
    await agent.sendMessage(text, seen);
    const now = await state();
    expect(inventedPrices(now)).toEqual([]);
    return now;
  };
  return { agent, state, say };
}
const names = (state: TripState) => shownFlights(state).map(({ airline }) => airline);
const last = (state: TripState) => state.messages.at(-1)!.text;

describe("sorting and filtering a trip's lists", () => {
  it("means the same option by a number in the chat as on the screen", async () => {
    const { agent, say } = await start();
    await agent.setView("flights", { sort: "cheapest", only: ["bag"] });
    const chosen = await say("the first one");
    expect(selected(chosen.flights)?.airline).toBe("Sample Airways");
  });

  it("refuses a number from a list that was in another order", async () => {
    const { agent, state, say } = await start();
    const seen = shownListId(await state());
    await agent.setView("flights", { sort: "fastest", only: [] });
    const after = await say("the second one", seen);
    expect(selected(after.flights)).toBeNull();
    expect(last(after)).toMatch(/^The options have changed/);
  });

  it("does it from the chat, and says what is shown", async () => {
    const { say } = await start();
    const filtered = await say("only refundable flights");
    expect(names(filtered)).toEqual(["Sample Airways"]);
    expect(last(filtered)).toMatch(/^I found 1 flight from Lisbon to Rome that can be refunded, from €/);
    expect(filtered.flights.selectedId).toBeNull();
    const none = await say("only direct ones");
    expect(last(none)).toBe('I found flights, but none that can be refunded and are direct. Say "show all" to see the others.');
    expect(names(await say("show all"))).toHaveLength(3);
  });

  it("keeps a wish for a list that is not open yet", async () => {
    const { agent, state, say } = await start();
    const early = await say("sort the hotels by rating");
    expect(early.views.stays.sort).toBe("rating");
    expect(last(early)).toMatch(/^I'll show the best rated stays first\./);
    const { flights } = await state();
    await agent.selectFlight(flights.options[0]!.id, flights.searchId);
    expect(shownStays(await state()).map(({ rating }) => rating)).toEqual([9, 8, 7]);
  });

  it("refuses a view that the list doesn't have", async () => {
    const { agent, state } = await start();
    await runInDurableObject(agent, async (instance: TripAgent) => {
      for (const view of [{ sort: "rating", only: [] }, { sort: "cheapest", only: ["pool"] }, null]) {
        await expect(instance.setView("flights", view as never)).rejects.toThrow("Unknown view");
      }
    });
    expect((await state()).views.flights).toEqual({ sort: "cheapest", only: [] });
  });

  it("ignores what the LLM asks of the wrong list, and changes nothing", async () => {
    const { agent, say } = await start();
    const reading: Reading = { changes: {}, pick: null, watch: null, answer: null, view: { sort: "fastest", only: ["breakfast"] } };
    await runInDurableObject(agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    const after = await say("fast flights with breakfast");
    expect(last(after)).toMatch(/^I can't sort or filter one list by all of that\./);
    expect(after.views.flights.sort).toBe("cheapest");
  });

  it("opens a trip from before lists could be sorted", async () => {
    const { agent, state } = await start();
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const { views, ...old } = instance.state;
      const options = old.flights.options.map(({ terms, logo, ...rest }) => rest);
      instance.setState({ ...old, flights: { ...old.flights, options } } as TripState);
      await instance.onStart();
    });
    expect(names(await state())).toHaveLength(3);
  });
});

describe("a request that names its list", () => {
  it("changes that one, also while the other is open", async () => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await agent.setTimeZone("UTC", true);
    await agent.updateDetails({
      origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 2, budget: 900,
      needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300,
    });
    const state = () => runInDurableObject(agent, (instance: TripAgent) => instance.state);
    const { flights } = await state();
    await agent.selectFlight(flights.options[0]!.id, flights.searchId);
    await agent.setView("flights", { sort: "fastest", only: ["direct"] });
    await agent.setView("stays", { sort: "rating", only: ["refundable"] });
    await agent.sendMessage("Show all flights");
    expect((await state()).views).toEqual({ flights: { sort: "fastest", only: [] }, stays: { sort: "rating", only: ["refundable"] } });
    await agent.setView("flights", { sort: "fastest", only: ["direct"] });
    await agent.sendMessage("Flights: show all");
    expect((await state()).views).toEqual({ flights: { sort: "fastest", only: [] }, stays: { sort: "rating", only: ["refundable"] } });
    await agent.sendMessage("Show the cheapest hotels after my flight");
    expect((await state()).views).toEqual({ flights: { sort: "fastest", only: [] }, stays: { sort: "cheapest", only: ["refundable"] } });
  });

  it("is not taken for the start of the airport transfer", async () => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await agent.setTimeZone("UTC", true);
    await agent.updateDetails({ origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 2, budget: 900, needsTransport: true });
    await agent.sendMessage("Show the fastest first");
    const { details, views } = await runInDurableObject(agent, (instance: TripAgent) => instance.state);
    expect(details.transportFrom).toBeNull();
    expect(views.flights.sort).toBe("fastest");
    await agent.sendMessage("From Rossio, show the cheapest first");
    const after = await runInDurableObject(agent, (instance: TripAgent) => instance.state);
    expect(after.details).toMatchObject({ origin: "Lisbon", transportFrom: "Rossio" });
    expect(after.views.flights.sort).toBe("cheapest");
  });
});

describe("the country of a stay search", () => {
  it("is asked for when the lookup of the destination has not finished or failed", async () => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await agent.setTimeZone("UTC", true);
    const search = vi.spyOn(DemoStays.prototype, "search");
    await agent.updateDetails({
      origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 2, budget: 900,
      needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300,
    });
    await runInDurableObject(agent, async (instance: TripAgent) => {
      instance.setState({ ...instance.state, place: null });
      const { flights } = instance.state;
      await instance.selectFlight(flights.options[0]!.id, flights.searchId);
    });
    expect(search.mock.lastCall![0]).toMatchObject({ destination: "Rome", country: "IT" });
    search.mockRestore();
  });
});
