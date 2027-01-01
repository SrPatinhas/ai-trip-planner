import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inventedPrices } from "../evals/checks";
import type { Reading } from "../src/agent/assistant";
import { costsOf, moveDate } from "../src/agent/date-options";
import { chosenStays, openStay, searchInputs, shownListId, stayDates, stayOf, type TripState } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import { itemsToBook } from "../src/agent/booking-items";
import { itemKey, lockedFields } from "../src/domain/booking";
import { FIRST_STAY, plannedNights, stayKey, stayKeys } from "../src/domain/stops";
import type { Party } from "../src/domain/travellers";
import { DemoBooking } from "../src/providers/demo-booking";
import { DemoFlights } from "../src/providers/demo-flights";
import { DemoStays } from "../src/providers/demo-stays";
import { DEPART, RETURN } from "./dates";

const trip = {
  origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 1, budget: 2000,
  needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300,
};
const party: Party = {
  travellers: [{ title: "ms", givenName: "Testa", familyName: "Traveller", gender: "f", bornOn: "1990-01-01" }],
  email: "test@example.com",
  phone: "+351210000000",
};
const day = (days: number) => moveDate(DEPART, days)!;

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
  const flight = async (index = 0) => {
    const { flights } = await state();
    expect(await agent.selectFlight(flights.options[index]!.id, flights.searchId)).toBeNull();
  };
  const stay = async (key: string, id = "demo-stay-1") => agent.selectStay(id, stayOf(await state(), key).searchId);
  const add = (destination: string, nights?: number) => agent.setStop({ action: "set", destination, nights });
  return { agent, state, last, say, flight, stay, add };
}
type Started = Awaited<ReturnType<typeof start>>;

/** Rome for 2 nights, then Florence for 2, with everything chosen. */
async function twoPlaces(first = "demo-stay-1", second = "demo-stay-1") {
  const started = await start();
  await started.add("Florence", 2);
  await started.flight();
  const key = stayKey((await started.state()).stops[0]!);
  await started.stay(FIRST_STAY, first);
  await started.stay(key, second);
  return { ...started, key };
}

const itemOf = (state: TripState, key: string) => state.booking!.items.find((item) => itemKey(item) === key)!;
const reaches = ({ state }: Pick<Started, "state">, key: string, status: string) =>
  vi.waitFor(async () => expect(itemOf(await state(), key).status).toBe(status), { timeout: 10_000, interval: 50 });
const ends = ({ state }: Pick<Started, "state">) =>
  vi.waitFor(async () => expect((await state()).booking!.running).toBe(false), { timeout: 10_000, interval: 50 });
async function approve(started: Pick<Started, "agent" | "state">, key: string) {
  await reaches(started, key, "approval");
  const { approvalId, price } = itemOf(await started.state(), key);
  await started.agent.approveItem(approvalId!, price, party);
}

afterEach(() => vi.restoreAllMocks());

describe("the nights at each place", () => {
  it("are counted back from the return, so that only the first place depends on the flight", () => {
    const stops = [{ id: "a", destination: "Florence", area: "anywhere", nights: 1 }, { id: "b", destination: "Siena", area: "anywhere", nights: 2 }];
    const nights = (arriveOn: string) => stayKeys({ stops }).map((key) => plannedNights(arriveOn, "2027-05-20", stops, key));
    expect(nights("2027-05-12")).toEqual([
      { checkIn: "2027-05-12", checkOut: "2027-05-17" },
      { checkIn: "2027-05-17", checkOut: "2027-05-18" },
      { checkIn: "2027-05-18", checkOut: "2027-05-20" },
    ]);
    expect(nights("2027-05-13").slice(1)).toEqual(nights("2027-05-12").slice(1));
  });
});

describe("a trip with several places", () => {
  it("looks for a stay in each one, in order, and each has its own list", async () => {
    const search = vi.spyOn(DemoStays.prototype, "search");
    const started = await start();
    const { state, last, say } = started;
    await say("Add Florence for 1 night");
    expect(await last()).toContain("I added Florence for 1 night");
    expect(await last()).toContain("Flights go to Rome and back from there. Travel between the places is not included.");
    await started.flight();
    expect(await last()).toMatch(/^Demo \w+ is in your trip\. I found 3 hotel options in Rome, for 3 nights/);
    const rome = await state();
    expect(openStay(rome)).toBe(FIRST_STAY);

    const florence = await say("the third one");
    expect(florence.messages.at(-1)!.text).toMatch(/I found 3 hotel options in Florence, for 1 night/);
    expect(openStay(florence)).toBe(stayKey(florence.stops[0]!));
    expect(shownListId(florence)).not.toBe(shownListId(rome));
    expect(search.mock.calls.map(([{ destination, checkIn, checkOut, country, near }]) => ({ destination, checkIn, checkOut, country, near }))).toEqual([
      { destination: "Rome", checkIn: DEPART, checkOut: day(3), country: "IT", near: undefined },
      { destination: "Florence", checkIn: day(3), checkOut: RETURN, country: undefined, near: "IT" },
    ]);

    // The demo gives both cities the same IDs, so the list decides whose stay it is.
    const done = await say("the cheapest");
    expect(chosenStays(done).map(({ offer, place }) => [offer.id, place])).toEqual([["demo-stay-1", "Rome"], ["demo-stay-3", "Florence"]]);
    const [first, second] = chosenStays(done).map(({ offer }) => offer);
    const total = done.flights.options[0]!.price.amount + first!.price.amount + first!.payAtStay!.amount + second!.price.amount;
    expect(costsOf(done).totals).toEqual([{ amount: total, currency: "EUR" }]);
    expect(done.messages.at(-1)!.text).toContain("To book it, tap Book this trip");
  });

  it("understands several places in one message, new nights and a removal", async () => {
    const { state, say, last } = await start({});
    await say(`1 person from Lisbon to Rome, 12 to 16 May ${DEPART.slice(0, 4)}, then 1 night in Florence and 1 night in Siena, €2000`);
    const places = async () => (await state()).stops.map(({ destination, nights }) => `${destination} ${nights}`);
    expect((await state()).details).toMatchObject({ origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 1, budget: 2000 });
    expect(await places()).toEqual(["Florence 1", "Siena 1"]);
    await say("2 nights in Siena");
    expect(await places()).toEqual(["Florence 1", "Siena 2"]);
    await say("3 nights in Rome");
    expect(await last()).toContain("Rome gets the nights that the other places leave, which are 1 now.");
    await say("Remove Florence");
    expect(await places()).toEqual(["Siena 2"]);
  });

  it("refuses what doesn't fit, and changes nothing", async () => {
    const { agent, state, add } = await start();
    const refused: [string, number | undefined, RegExp][] = [
      ["Florence", 4, /has 4 nights.*Florence would take 4.*none for Rome/],
      ["Florence", 0, /1 to 60 nights/],
      ["Florence", 1.5, /1 to 60 nights/],
      ["Lisbon", 1, /starts there/],
      ["Rome", 1, /like that already/],
      ["x", 1, /didn't recognise/],
    ];
    for (const [place, nights, text] of refused) expect(await add(place, nights)).toMatch(text);
    expect(await agent.setStop({ action: "remove", destination: "Paris" })).toMatch(/isn't one of the other places/);
    expect((await state()).stops).toEqual([]);
    for (const place of ["Florence", "Siena", "Pisa"]) expect(await add(place, 1)).toBeNull();
    expect(await add("Bologna", 1)).toMatch(/3 places after the first/);
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await expect(instance.setStop({ action: "book" } as never)).rejects.toThrow("Unknown request");
      await expect(instance.searchAgain("stays", "stay-unknown")).rejects.toThrow("Unknown stay");
    });
  });

  it("keeps the route apart from the other places", async () => {
    const { agent, state, add } = await start();
    await add("Florence", 2);
    for (const field of ["destination", "origin"]) {
      const { problems, refused } = await agent.updateDetails({ [field]: "Florence, Italy" });
      expect(problems.join()).toMatch(/Florence is already one of the other places/);
      expect(refused).toEqual([field]);
    }
    expect((await state()).details).toMatchObject({ origin: "Lisbon", destination: "Rome" });
    expect(await add("Florence", 1)).toBeNull();
    // The start stays Lisbon, so Lisbon can't become the destination either.
    expect(await add("Paris", 1)).toBeNull();
    await agent.updateDetails({ origin: "Paris", destination: "Lisbon" });
    expect((await state()).details.origin).not.toBe((await state()).details.destination);
  });

  it("keeps the route when rejecting one endpoint would leave both the same", async () => {
    const { agent, state, add } = await start();
    expect(await add("Paris", 1)).toBeNull();
    const { problems, refused } = await agent.updateDetails({ origin: "Paris", destination: "lisbon" });
    expect(problems.join()).toMatch(/Paris is already one of the other places/);
    expect(problems.join()).toMatch(/start and the destination can't be the same/);
    expect(refused).toEqual(["origin", "destination"]);
    expect((await state()).details).toMatchObject({ origin: "Lisbon", destination: "Rome" });
  });

  it("keeps a valid new origin when the destination was empty and the proposed one is a stop", async () => {
    const { agent, state, add } = await start();
    expect(await add("Paris", 1)).toBeNull();
    await agent.updateDetails({ origin: "Rome" });
    expect((await state()).details).toMatchObject({ origin: "Rome", destination: null });

    const { problems, refused } = await agent.updateDetails({ origin: "Porto", destination: "Paris" });
    expect(problems.join()).toMatch(/Paris is already one of the other places/);
    expect(refused).toEqual(["destination"]);
    expect((await state()).details).toMatchObject({ origin: "Porto", destination: null });
  });

  it("searches again for the first place without a stay, and leaves a later list alone", async () => {
    const { agent, state, add, flight } = await start();
    await add("Florence", 2);
    await flight();
    const key = stayKey((await state()).stops[0]!);
    await runInDurableObject(agent, (instance: TripAgent) => {
      const { stays, moreStays } = instance.state;
      const failed = { ...stays, status: "failed" as const, options: [], problem: "No answer" };
      instance.setState({ ...instance.state, stays: failed, moreStays: { ...moreStays, [key]: { ...stays, searchId: "later" } } });
    });
    await agent.searchAgain("stays");
    const after = await state();
    expect(after.stays.status).toBe("ready");
    expect(stayOf(after, key).searchId).toBe("later");
  });

  it("adds the country to a stop, and looks there again", async () => {
    const { state, add, flight, stay } = await start();
    await add("Florence", 2);
    await flight();
    await stay(FIRST_STAY);
    const before = await state();
    const key = stayKey(before.stops[0]!);
    expect(await add("Florence, Italy")).toBeNull();
    const after = await state();
    expect(after.stops).toMatchObject([{ id: before.stops[0]!.id, destination: "Florence, Italy", nights: 2 }]);
    expect(stayOf(after, key).searchId).not.toBe(stayOf(before, key).searchId);
  });

  it("says so before it searches when new dates leave no night for the first place", async () => {
    const { agent, state, last, add } = await start();
    await add("Florence", 3);
    const search = vi.spyOn(DemoFlights.prototype, "search");
    await agent.updateDetails({ returnOn: day(3) });
    expect(await last()).toMatch(/has 3 nights.*none for Rome/);
    expect(search).not.toHaveBeenCalled();
    expect(await agent.addDates({ action: "add", departOn: day(7), returnOn: day(9) })).toMatch(/none for Rome/);
    expect((await state()).alternatives).toEqual([]);
  });

  it("refreshes stays after adding a stop while opening the form", async () => {
    const { state, say, flight } = await start();
    await flight();
    const before = await state();
    const after = await say("Add Florence for 2 nights and show me a form");
    expect(after.filling).toBe(true);
    expect(after.details).toEqual(before.details);
    expect(after.stops).toMatchObject([{ destination: "Florence", nights: 2 }]);
    expect(after.stays.status).toBe("ready");
    expect(after.stays.searchId).not.toBe(before.stays.searchId);
  });

  it("keeps a stay whose nights stay the same, and searches again for one whose nights change", async () => {
    const { state, add, key } = await twoPlaces();
    const before = await state();
    await add("Siena", 1);
    const after = await state();
    // Siena comes last, so Florence moves a day forward and Rome gives up a night.
    expect(after.stays.searchId).not.toBe(before.stays.searchId);
    expect(stayDates(after, key)).toEqual({ checkIn: day(1), checkOut: day(3) });
    expect(after.moreStays[key]!.searchId).not.toBe(before.moreStays[key]!.searchId);
    expect(after.flights).toEqual(before.flights);
  });

  it("refines a bare stop in place and refreshes only its stay", async () => {
    const { state, add, key } = await twoPlaces();
    const search = vi.spyOn(DemoStays.prototype, "search");
    const before = await state();
    expect(await add("Florence, Italy")).toBeNull();
    const after = await state();
    expect(after.stops).toEqual([{ ...before.stops[0], destination: "Florence, Italy" }]);
    expect(after.moreStays[key]!.searchId).not.toBe(before.moreStays[key]!.searchId);
    expect(after.moreStays[key]!.selectedId).toBeNull();
    expect(after.stays).toEqual(before.stays);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]?.[0].destination).toBe("Florence, Italy");
  });

  it("asks which stop to change or remove when a bare name matches two countries", async () => {
    const { agent, state, add } = await start();
    await add("Florence, Italy", 1);
    await add("Florence, United States", 1);
    const before = (await state()).stops;
    expect(await add("Florence", 2)).toMatch(/Which stop.*Florence, Italy.*Florence, United States/);
    expect(await agent.setStop({ action: "remove", destination: "Florence" })).toMatch(/Which stop/);
    expect((await state()).stops).toEqual(before);
  });

  it("removes an exact qualified stop even when an older bare stop comes first", async () => {
    const { agent, state, add } = await start();
    await add("Florence", 1);
    const [bare] = (await state()).stops;
    await runInDurableObject(agent, (instance: TripAgent) => {
      instance.setState({
        ...instance.state,
        stops: [bare!, { ...bare!, id: "second", destination: "Florence, United States" }],
      });
    });
    expect(await agent.setStop({ action: "remove", destination: "Florence, United States" })).toBeNull();
    expect((await state()).stops).toEqual([bare]);
  });

  it("leaves the stops alone when a flight lands a day later", async () => {
    const real = DemoFlights.prototype.search;
    vi.spyOn(DemoFlights.prototype, "search").mockImplementation(async (query) =>
      (await real.call(new DemoFlights(), query)).map((flight, index) =>
        index === 1 ? { ...flight, outbound: { ...flight.outbound, arriveAt: `${day(1)}T06:00:00` } } : flight,
      ),
    );
    const { agent, state, key } = await twoPlaces();
    const before = await state();
    const late = before.flights.options.find(({ outbound }) => outbound.arriveAt.startsWith(day(1)))!;
    await agent.selectFlight(late.id, before.flights.searchId);
    const after = await state();
    expect(after.moreStays[key]).toEqual(before.moreStays[key]);
    expect(after.stays.selectedId).toBeNull();
    expect(stayDates(after)).toEqual({ checkIn: day(1), checkOut: day(2) });
  });

  it("takes a filter, and a choice from an old list is refused", async () => {
    const { agent, state, stay, add, flight } = await start();
    await add("Florence", 2);
    await flight();
    const rome = await state();
    await stay(FIRST_STAY);
    const seen = shownListId(rome);
    expect(await agent.sendMessage("the second one", seen)).toBeNull();
    const after = await state();
    expect(after.messages.at(-1)!.text).toMatch(/options have changed/);
    expect(openStay(after)).toBe(stayKey(after.stops[0]!));
    expect(await agent.selectStay("demo-stay-1", "old")).toMatch(/options have changed/);
  });

  it("survives a restart, also when the trip is from before there were stops", async () => {
    const { agent, state, key } = await twoPlaces();
    const before = await state();
    await evictDurableObject(agent);
    await agent.setTimeZone("UTC", true);
    expect(await state()).toEqual(before);

    const old = await start();
    await old.flight();
    await old.stay(FIRST_STAY);
    await old.agent.addDates({ action: "shift", days: 7 });
    const saved = await old.state();
    // What a search was for is still written the same way, so no result is thrown away.
    expect(saved.stays.inputs).toBe(JSON.stringify(["Rome", DEPART, RETURN, 1, "hotel", "anywhere", 300]));
    await runInDurableObject(old.agent, (instance: TripAgent) => {
      const { stops: _, moreStays: __, ...rest } = instance.state;
      const alternatives = rest.alternatives.map(({ moreStays: ___, ...option }) => option);
      instance.setState({ ...rest, alternatives } as TripState);
    });
    await evictDurableObject(old.agent);
    // The first call wakes it up.
    await old.agent.setTimeZone("UTC", true);
    expect(await old.state()).toEqual(saved);
    expect(before.moreStays[key]!.inputs).toBe(searchInputs("stays", before, key));
  });
});

describe("date options with several places", () => {
  it("add up every stay, and keep each choice when they are swapped", async () => {
    const { agent, state, key } = await twoPlaces();
    const before = await state();
    await agent.addDates({ action: "shift", days: 7 });
    const [option] = (await state()).alternatives;
    expect(option!.moreStays![key]).toMatchObject({ status: "ready" });
    const { flight, stays, totals } = costsOf(option!);
    expect(stays).toHaveLength(2);
    expect(totals![0]!.amount).toBe([flight!, ...stays!].reduce((sum, { price }) => sum + price.amount, 0));
    await agent.chooseDates(option!.id);
    const swapped = await state();
    expect(swapped.moreStays[key]).toEqual(option!.moreStays![key]);
    await agent.chooseDates(swapped.alternatives[0]!.id);
    expect((await state()).moreStays).toEqual(before.moreStays);
    expect((await state()).stays).toEqual(before.stays);
  });
});

describe("booking several stays", () => {
  it("asks for each one, and books each one exactly once", async () => {
    const book = vi.spyOn(DemoBooking.prototype, "book");
    const started = await twoPlaces();
    const { agent, state, key } = started;
    await agent.startBooking();
    const { items } = (await state()).booking!;
    expect(items.map(itemKey)).toEqual(["flight", FIRST_STAY, key]);
    expect(items.map(({ title }) => title).slice(1)).toEqual(["Demo Grand Hotel, Rome", "Demo Grand Hotel, Florence"]);
    expect(items[2]!.facts![0]).toMatch(/2 nights$/);

    await approve(started, "flight");
    await approve(started, FIRST_STAY);
    // The same hotel and offer ID in another city still needs an approval of its own.
    await reaches(started, key, "approval");
    expect(book).toHaveBeenCalledTimes(2);
    const used = itemOf(await state(), FIRST_STAY).approvalId!;
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await expect(instance.approveItem(used, itemOf(instance.state, key).price, party)).rejects.toThrow(/nothing to approve/);
    });
    await approve(started, key);
    await ends(started);
    const booked = (await state()).booking!.items;
    expect(booked.map(({ status }) => status)).toEqual(["booked", "booked", "booked"]);
    expect(book).toHaveBeenCalledTimes(3);
    expect(new Set(book.mock.calls.map(([, order]) => order.key)).size).toBe(3);
    // Workflow events and providers take letters, digits and dashes only.
    for (const { approvalId } of booked) expect(approvalId).toMatch(/^[\w-]{1,100}$/);
    expect(new Set(booked.map(({ providerId }) => providerId)).size).toBe(3);
    expect((await state()).messages.some(({ text }) => text.startsWith("The stay in Florence is booked."))).toBe(true);
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await instance.startBooking();
      expect(String(instance.lastFailure)).toMatch(/Everything is booked/);
    });
    expect(book).toHaveBeenCalledTimes(3);
  });

  it("books only what is missing after one stay failed", async () => {
    const book = vi.spyOn(DemoBooking.prototype, "book");
    const started = await twoPlaces("demo-stay-1", "demo-stay-sold-out");
    const { agent, state, stay, key } = started;
    await agent.startBooking();
    for (const item of ["flight", FIRST_STAY, key]) await approve(started, item);
    await ends(started);
    expect((await state()).booking!.items.map(({ status }) => status)).toEqual(["booked", "booked", "failed"]);

    // The booked stay in Rome must not get in the way of another one in Florence.
    const rome = (await state()).stays;
    await agent.updateDetails({ nightlyBudget: 200 });
    expect((await state()).details.nightlyBudget).toBe(200);
    expect((await state()).stays).toEqual(rome);
    expect(await stay(key, "demo-stay-3")).toBeNull();
    await agent.startBooking();
    await approve(started, key);
    await ends(started);
    expect((await state()).booking!.items.map(({ status }) => status)).toEqual(["booked", "booked", "booked"]);
    expect(book).toHaveBeenCalledTimes(4);
  });

  it("changes the price of one stay only, also when both offers have the same ID", async () => {
    const started = await twoPlaces();
    const { agent, state, key } = started;
    await agent.startBooking();
    await approve(started, "flight");
    await reaches(started, FIRST_STAY, "approval");
    const before = await state();
    await runInDurableObject(agent, (instance: TripAgent) => {
      const items = instance.state.booking!.items.map((item) => (itemKey(item) === key ? { ...item, status: "checking" as const } : item));
      instance.setState({ ...instance.state, booking: { ...instance.state.booking!, items } });
      instance.askApproval(instance.state.booking!.id, key, "new-price", { amount: 999, currency: "EUR" });
    });
    const after = await state();
    expect(after.stays).toEqual(before.stays);
    expect(chosenStays(after)[1]!.offer.price.amount).toBe(999);
    expect(itemOf(after, FIRST_STAY).price).toEqual(itemOf(before, FIRST_STAY).price);
  });

  it("locks what is booked, and only that", async () => {
    const started = await twoPlaces("demo-stay-1", "demo-stay-sold-out");
    const { agent, state, add, stay, key } = started;
    const reviewed = itemsToBook(await state());
    await agent.startBooking();
    // What the page showed for review is what the booking asks approval for.
    expect((await state()).booking!.items.map(({ title, price, facts, terms }) => ({ title, price, facts, terms }))).toEqual(
      reviewed.map(({ title, price, facts, terms }) => ({ title, price, facts, terms })),
    );
    expect(await add("Siena", 1)).toMatch(/Finish or stop the booking/);
    for (const item of ["flight", FIRST_STAY, key]) await approve(started, item);
    await ends(started);
    const before = await state();

    expect(await add("Florence", 1)).toMatch(/stay in Rome is already booked/);
    expect(await agent.setStop({ action: "remove", destination: "Florence" })).toMatch(/stay in Rome is already booked/);
    expect(await stay(FIRST_STAY, "demo-stay-3")).toMatch(/stay in Rome is already booked/);
    expect((await agent.updateDetails({ returnOn: day(5) })).problems.join()).toMatch(/already booked/);
    expect(await agent.addDates({ action: "shift", days: 7 })).toMatch(/already booked/);
    const after = await state();
    expect([after.stops, after.stays, after.details]).toEqual([before.stops, before.stays, before.details]);
    // The page locks these fields, and the planner refuses each of them by itself.
    expect(lockedFields(before).sort()).toEqual(["departOn", "destination", "origin", "returnOn", "stayArea", "travellers"]);
    for (const change of [{ origin: "Porto" }, { destination: "Paris" }, { departOn: day(1) }, { returnOn: day(5) }, { travellers: 2 }, { stayArea: "Trastevere" }]) {
      expect((await agent.updateDetails(change)).refused).toEqual(Object.keys(change));
    }
    // The place without a booking can still get another area.
    expect(await agent.setStop({ action: "set", destination: "Florence", area: "Santa Croce" })).toBeNull();
    expect((await state()).stops[0]).toMatchObject({ area: "Santa Croce", nights: 2 });
  });
});

describe("requests from the LLM", () => {
  const read = async (started: Started, stops: Reading["stops"], message: string) => {
    const reading: Reading = { changes: {}, pick: null, watch: null, answer: null, stops };
    await runInDurableObject(started.agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    return started.say(message);
  };

  it("are checked like everything else", async () => {
    const started = await start();
    const after = await read(started, [
      { action: "set", destination: "Rome", nights: 2 },
      { action: "set", destination: "Hotel for €20" },
      { action: "set", destination: "Florence", nights: null },
    ], "Rome and then Florence");
    // Without a number, the new place gets half of the nights.
    expect(after.stops).toMatchObject([{ destination: "Florence", nights: 2, area: "anywhere" }]);
    expect(after.messages.at(-1)!.text).not.toContain("€20");
    const same = await read(started, [{ action: "set", destination: "florence", nights: 2 }], "yes, Florence");
    expect(same.stops).toEqual(after.stops);
  });
});
