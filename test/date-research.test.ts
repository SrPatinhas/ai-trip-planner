import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { inventedPrices } from "../evals/checks";
import { DateResearcher } from "../src/agent/date-researcher";
import { dateOptions } from "../src/agent/date-options";
import type { Reading } from "../src/agent/assistant";
import { DemoAssistant } from "../src/agent/demo-assistant";
import { shownList, type TripState } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import { bestDates, datesToTake, type DateResearch, lowestOption, namedDates, noTask, planResearch, rangeOf, readNights, readWishes, type ResearchOption, tally } from "../src/domain/date-research";
import { DAILY_LIMITS } from "../src/domain/limits";
import { emptyDetails } from "../src/domain/trip";
import { DemoFlights } from "../src/providers/demo-flights";
import { DemoStays } from "../src/providers/demo-stays";
import { UnclearPlaceError } from "../src/providers/errors";
import { HttpError } from "../src/providers/http";
import worker from "../src/server";

const TODAY = "2027-01-01";
const euros = (...amounts: number[]) => tally(amounts.map((amount) => ({ amount, currency: "EUR" })));
const done = (...amounts: number[]) => ({ status: "done" as const, prices: euros(...amounts), problem: null });

describe("the dates to search", () => {
  const departures = (...months: string[]) => planResearch(months.map((month) => ({ month })), 4, TODAY).map(({ dates }) => dates.map(({ departOn }) => departOn));

  it("takes Tuesdays and Fridays, spread over the month", () => {
    const [february] = departures("2027-02", "2027-06");
    expect(february).toEqual(["2027-02-02", "2027-02-05", "2027-02-09", "2027-02-12", "2027-02-16", "2027-02-19", "2027-02-23", "2027-02-26"]);
    // October has nine of them. The first and last stay.
    const [october] = departures("2027-10", "2027-06");
    expect(october).toHaveLength(8);
    expect([october![0], october!.at(-1)]).toEqual(["2027-10-01", "2027-10-29"]);
  });

  it("never searches more than 16 dates", () => {
    const all = (...months: string[]) => departures(...months).map((days) => days.length);
    expect(all("2027-05", "2027-06")).toEqual([8, 8]);
    expect(all("2027-05", "2027-06", "2027-07")).toEqual([5, 5, 5]);
    expect(all("2027-05", "2027-06", "2027-07", "2027-08")).toEqual([4, 4, 4, 4]);
  });

  it("leaves out the days of this month that have passed", () => {
    const [option] = planResearch([{ month: "2027-01" }, { month: "2027-02" }], 2, "2027-01-20");
    expect(option!.dates.map(({ departOn, returnOn }) => [departOn, returnOn])).toEqual([["2027-01-22", "2027-01-24"], ["2027-01-26", "2027-01-28"], ["2027-01-29", "2027-01-31"]]);
    expect(readWishes([{ month: "2027-01" }, { month: "2027-02" }], "2027-01-29")).toEqual({ problem: "There is no day left to leave in January 2027." });
  });

  it("keeps the return date of an exact date", () => {
    const [exact, open] = planResearch([{ departOn: "2027-05-12", returnOn: "2027-05-20" }, { departOn: "2027-06-28", returnOn: null }], 4, TODAY);
    expect([exact!.label, open!.label]).toEqual(["12 – 20 May 2027", "28 Jun – 2 Jul 2027"]);
  });

  it("refuses what it can't compare", () => {
    const problem = (...options: Parameters<typeof readWishes>[0]) => (readWishes(options, TODAY) as { problem?: string }).problem;
    expect(problem({ month: "2027-05" }, { month: "2027-05" })).toMatch(/at least two/);
    expect(problem({ month: "2026-05" }, { month: "2027-06" })).toMatch(/no day left/);
    expect(problem({ departOn: "2026-12-30" }, { month: "2027-06" })).toMatch(/after today/);
    expect(problem({ departOn: "2027-05-12", returnOn: "2027-05-10" }, { month: "2027-06" })).toMatch(/after the departure/);
    expect(problem({ month: "2027-13" }, { departOn: "2027-02-30" }, { month: "soon" })).toMatch(/at least two/);
    expect(problem(...["05", "06", "07", "08", "09"].map((month) => ({ month: `2027-${month}` })))).toMatch(/^I can compare 4/);
  });

  it.each<[string, boolean, number | null]>([
    ["4 nights", false, 4], ["for a week in May", false, 7], ["two weeks", false, 14], ["a 3-night trip", false, 3],
    ["four", true, 4], ["4", true, 4], ["4", false, null], ["May or June", true, null], ["0 nights", false, null], ["99 nights", false, null],
  ])("reads the nights in %s", (text, asked, nights) => expect(readNights(text, asked)).toBe(nights));
});

describe("the prices", () => {
  const date = (departOn: string, flights: number[], stays: number[]) => ({ departOn, returnOn: `${departOn.slice(0, 8)}28`, flights: done(...flights), stays: done(...stays) });
  const option = (id: string, ...dates: ResearchOption["dates"]): ResearchOption => ({ id, label: id, isMonth: true, dates });

  it("gives the lowest, average and highest of everything that was found", () => {
    expect(rangeOf([...euros(100, 200), ...euros(60, 340.02)])).toEqual({
      lowest: { amount: 60, currency: "EUR" }, average: { amount: 175.01, currency: "EUR" }, highest: { amount: 340.02, currency: "EUR" }, count: 4, left: 0,
    });
    expect(rangeOf([])).toBeNull();
  });

  it("never adds up two currencies, and says what was left out", () => {
    const range = rangeOf(tally([{ amount: 10, currency: "USD" }, { amount: 100, currency: "EUR" }, { amount: 200, currency: "EUR" }]));
    expect(range).toMatchObject({ lowest: { amount: 100, currency: "EUR" }, count: 2, left: 1 });
  });

  it("finds the dates with the lowest flight and stay together", () => {
    const may = option("May", date("2027-05-04", [100], [300]), date("2027-05-07", [150], [200, 900]), { ...date("2027-05-11", [1], []), stays: { ...noTask, status: "failed" } });
    expect(bestDates(may)).toMatchObject({ dates: { departOn: "2027-05-07" }, total: { amount: 350 } });
    const june = option("June", date("2027-06-04", [100], [100]));
    expect(lowestOption([may, june])).toBe("June");
    expect(lowestOption([june, option("July", date("2027-07-02", [100], [100]))])).toBeNull();
    // A missing price could be lower than all others.
    expect(lowestOption([june, option("July")])).toBeNull();
  });
});

describe("naming one of them", () => {
  const options = planResearch([{ month: "2027-05" }, { month: "2027-06" }], 4, TODAY);
  it.each<[string, string | null, string | null]>([
    ["May", "1", null], ["Let's take June!", "2", null], ["I'll go with june 2027 please", "2", null], ["in May", "1", null], ["go for May then", "1", null],
    ["18 May", "1", "2027-05-18"], ["let's leave on Tuesday 18 May", null, null], ["the 18th of May", "1", "2027-05-18"], ["June 4th, please", "2", "2027-06-04"],
    ["19 May", null, null], ["Is May warmer?", null, null], ["not May", null, null], ["May or June", null, null], ["", null, null],
  ])("understands %s", (text, option, departOn) => expect(namedDates(text, options)).toEqual(option && { option, departOn }));

  it("needs more than the month when two dates are in it", () => {
    const exact = planResearch([{ departOn: "2027-05-12", returnOn: null }, { departOn: "2027-05-18", returnOn: null }], 4, TODAY);
    expect(namedDates("May", exact)).toBeNull();
    expect(namedDates("12 May", exact)).toEqual({ option: "1", departOn: "2027-05-12" });
    // The departure alone doesn't say which return is meant.
    const returns = planResearch([{ departOn: "2027-05-12", returnOn: "2027-05-16" }, { departOn: "2027-05-12", returnOn: "2027-05-20" }], null, TODAY);
    expect(namedDates("12 May", returns)).toBeNull();
  });
});

describe("the demo's reader", () => {
  const read = (text: string) => new DemoAssistant().read(text, { today: TODAY, details: emptyDetails, asked: null, options: [], history: [] });
  it.each<[string, unknown]>([
    ["Is May or June better for Rome?", [{ month: "2027-05" }, { month: "2027-06" }]],
    ["Should we go on 12 May or 9 June?", [{ departOn: "2027-05-12", returnOn: null }, { departOn: "2027-06-09", returnOn: null }]],
    ["12 to 16 May or June 2028?", [{ departOn: "2027-05-12", returnOn: "2027-05-16" }, { month: "2028-06" }]],
    ["Compare May and June", [{ month: "2027-05" }, { month: "2027-06" }]],
    ["we may go in July, August or September", [{ month: "2027-07" }, { month: "2027-08" }, { month: "2027-09" }]],
  ])("compares in %s", async (text, options) => expect((await read(text)).compare?.options).toEqual(options));

  it("reads the rest of the sentence too", async () => {
    expect(await read("Is May or June better for Rome from Lisbon for 2 people?")).toMatchObject({ changes: { origin: "Lisbon", destination: "Rome", travellers: 2 } });
  });
  it("keeps the destination and the other places", async () => {
    const reading = await read("May or June from Lisbon to Rome and 2 nights in Siena");
    expect(reading).toMatchObject({ changes: { origin: "Lisbon", destination: "Rome" }, stops: [{ action: "set", destination: "Siena", nights: 2 }] });
    expect(reading.compare?.options).toHaveLength(2);
  });
  it.each(["Lisbon to Rome, 12 to 16 May", "Lisbon to Rome in May", "the best hotel from 12 May to 16 May", "Lisbon to Rome on 12 May, returning on 16 May, the cheapest", "leave 12 May and come back 16 May or so", "hotel or apartment in May"])("does not compare in %s", async (text) =>
    expect((await read(text)).compare).toBeUndefined(),
  );
});

const year = new Date().getUTCFullYear() + 1;
const QUESTION = `Is May ${year} or June ${year} better for Rome from Lisbon for 2 people, 4 nights?`;

async function start() {
  const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
  const inside = <Result>(action: (instance: TripAgent) => Result | Promise<Result>) => runInDurableObject(agent, action);
  await agent.setTimeZone("UTC", true);
  const state = () => inside((instance) => instance.state);
  const say = async (text: string, seen?: string) => {
    expect(await agent.sendMessage(text, seen)).toBeNull();
    const now = await state();
    expect(inventedPrices(now)).toEqual([]);
    return now;
  };
  /** The agents that are left inside the trip. */
  const left = () => inside((instance) => instance.dynamicAgents.list(DateResearcher).length);
  return { agent, inside, state, say, left };
}
const last = ({ messages }: TripState) => messages.at(-1)!.text;

describe("a comparison", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await runInDurableObject(exports.UsageLimits.getByName("all-visitors"), (_instance, { storage }) => {
      for (const table of ["usage", "totals"]) storage.sql.exec(`DELETE FROM ${table}`);
    });
  });

  it("asks for what is missing, then sends an agent after each month", async () => {
    const { say, left } = await start();
    expect(last(await say(`Is May ${year} or June ${year} better for Rome?`))).toBe("Where are you travelling from?");
    expect(last(await say("Lisbon"))).toMatch(/^How many adults/);
    expect(last(await say("2"))).toBe("How many nights would you like to stay?");
    const after = await say("4");
    expect(after.research).toMatchObject({ status: "ready", nights: 4, trip: { origin: "Lisbon", destination: "Rome", travellers: 2, stayType: "hotel" } });
    expect(after.research!.options.map(({ dates }) => dates.length)).toEqual([8, 8]);
    expect(after.research!.options.every(({ dates }) => dates.every(({ flights, stays }) => flights.status === "done" && stays.status === "done"))).toBe(true);
    expect(last(after)).toMatch(new RegExp(`^I compared May ${year} and June ${year} for 2 travellers from Lisbon to Rome, with hotels anywhere in Rome\\. May ${year}: flights from €.*Which one would you like\\?`));
    expect(shownList(after)).toBe("research");
    // The budget was not needed for it, and no search of the trip was used.
    expect(after.details.budget).toBeNull();
    expect(after.flights.status).toBe("idle");
    expect(await left()).toBe(0);
  });

  it.each([["let's take June", "06"], ["the second one", "06"], ["May", "05"]])("goes on with %s", async (text, month) => {
    const { say } = await start();
    await say(QUESTION);
    const after = await say(text);
    expect(after.details.departOn).toMatch(new RegExp(`^${year}-${month}-`));
    expect(after.research).toBeNull();
    expect(last(after)).toMatch(/^Your trip is now from .*What is your total budget/);
  });

  it("takes any of the searched dates by tap, and only from the comparison on screen", async () => {
    const { agent, say, state } = await start();
    const { research } = await say(QUESTION);
    const { departOn, returnOn } = research!.options[1]!.dates[3]!;
    expect(await agent.takeResearched("another", "2", departOn)).toMatch(/have changed/);
    expect(await agent.takeResearched(research!.id, "2", "2020-01-01")).toMatch(/no price/);
    expect((await state()).details.departOn).toBeNull();
    expect(await agent.takeResearched(research!.id, "2", departOn)).toBeNull();
    expect((await state()).details).toMatchObject({ departOn, returnOn });
  });

  it("keeps the comparison when its first dates have passed before selection", async () => {
    const { agent, say, state, inside } = await start();
    const { research } = await say(QUESTION);
    const { departOn } = research!.options[0]!.dates[0]!;
    await inside((instance) => void Object.assign(instance, { tripToday: () => departOn }));
    expect(await agent.takeResearched(research!.id, "1", departOn)).toMatch(/departure date has to be after today/);
    const after = await state();
    expect(after.details).toMatchObject({ departOn: null, returnOn: null });
    expect(after.research).toEqual(research);
  });

  it("keeps the dates of a trip that had some as another option, and looks up fresh prices", async () => {
    const { agent, say } = await start();
    await agent.updateDetails({ origin: "Lisbon", destination: "Rome", departOn: `${year}-03-02`, returnOn: `${year}-03-09`, travellers: 2, budget: 900, needsTransport: false });
    const compared = await say(`Is May ${year} or June ${year} better?`);
    // The nights are the ones of the trip.
    expect(compared.research).toMatchObject({ status: "ready", nights: 7 });
    expect(compared.details.departOn).toBe(`${year}-03-02`);
    const after = await say("May");
    expect(dateOptions(after).map(({ letter, departOn }) => `${letter} ${departOn}`)).toEqual([`A ${year}-03-02`, `B ${after.details.departOn}`]);
    expect(after.option.letter).toBe("B");
    expect(after.flights).toMatchObject({ status: "ready" });
    expect(after.flights.options[0]!.outbound.departAt).toContain(after.details.departOn);
  });

  it("keeps what else a message says when it chooses a date", async () => {
    const { say, inside } = await start();
    const { research } = await say(QUESTION);
    const { departOn, returnOn } = research!.options[0]!.dates[2]!;
    const reading: Reading = { changes: { departOn, travellers: 3 }, pick: null, watch: null, answer: null };
    await inside((instance) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    expect((await say("leave on that one for 3 people")).details).toMatchObject({ departOn, returnOn, travellers: 3 });
  });

  it("keeps it too when the choice is a number", async () => {
    const { say, inside } = await start();
    await say(QUESTION);
    const reading: Reading = { changes: { travellers: 3 }, pick: 2, watch: null, answer: null };
    await inside((instance) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    // A number from an older list chooses nothing.
    expect((await say("the second one for 3 people", "older")).details.departOn).toBeNull();
    await inside((instance) => void Object.assign(instance, { assistant: new DemoAssistant() }));
    const { research } = await say(QUESTION.replace("2 people", "4 people"));
    await inside((instance) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    const { details } = await say("the second one for 3 people", research!.id);
    expect(details.departOn).toMatch(new RegExp(`^${year}-06-`));
    expect(details.travellers).toBe(3);
  });

  it("doesn't take the nights at another place for the whole trip", async () => {
    const { say } = await start();
    const asked = await say(`May ${year} or June ${year} from Lisbon to Rome for 2 people and 2 nights in Siena?`);
    expect(asked.stops).toMatchObject([{ destination: "Siena", nights: 2 }]);
    expect(last(asked)).toMatch(/How many nights would you like to stay\?$/);
    const followUp = await say("3 nights in Siena");
    expect(followUp.stops).toMatchObject([{ destination: "Siena", nights: 3 }]);
    expect(followUp.research).toMatchObject({ status: "waiting", nights: null });
    expect((await say("6")).research).toMatchObject({ status: "ready", nights: 6, onlyFirst: true });
  });

  it("doesn't say that it understood nothing when it took the nights from a longer answer", async () => {
    const { say } = await start();
    await say(`Is May ${year} or June ${year} better for Rome from Lisbon for 2 people?`);
    const after = await say("We would like to stay for 4 nights");
    expect(after.research).toMatchObject({ status: "ready", nights: 4 });
    expect(last(after)).toMatch(/^I compared /);
  });

  it.each([{ budget: 1200 }, { travellers: 3 }])("keeps the comparison when its dates don't fit in the list, unless its prices changed: %o", async (changes) => {
    const { agent, say, inside } = await start();
    await agent.updateDetails({ origin: "Lisbon", destination: "Rome", departOn: `${year}-03-02`, returnOn: `${year}-03-06`, travellers: 2, budget: 900, needsTransport: false });
    for (const day of ["10", "17", "24"]) await agent.addDates({ action: "add", departOn: `${year}-03-${day}`, returnOn: `${year}-03-${Number(day) + 4}` });
    const { research } = await say(`Should we go on 12 May ${year} or 9 June ${year}?`);
    const reading: Reading = { changes, pick: 1, watch: null, answer: null };
    await inside((instance) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    const after = await say("the first one, and the other change", research!.id);
    expect(last(after)).toContain("Remove one first.");
    expect(after.details).toMatchObject({ departOn: `${year}-03-02`, ...changes });
    if (changes.budget) expect(after.research).toMatchObject({ id: research!.id, status: "ready" });
    else {
      expect(after.research).toBeNull();
      expect(last(after)).toContain("I closed the comparison.");
    }
  });

  it("doesn't search for a number of nights that was rejected", async () => {
    const { say } = await start();
    await say(`Is May ${year} or June ${year} better for Rome from Lisbon for 2 people?`);
    for (const text of ["not 4 nights", "We really don't want to stay for 4 nights", "We don’t want to stay for 4 nights"]) {
      const after = await say(text);
      expect(after.research).toMatchObject({ status: "waiting", nights: null });
      expect(last(after)).toMatch(/How many nights would you like to stay\?$/);
    }
    expect((await say("not 4 nights but 5 nights")).research).toMatchObject({ status: "ready", nights: 5 });
    const used = await runInDurableObject(exports.UsageLimits.getByName("all-visitors"), (_instance, { storage }) =>
      storage.sql.exec("SELECT count FROM totals WHERE what = 'comparisons'").one().count,
    );
    expect(used).toBe(1);
  });

  it.each([false, true])("searches again for stays that had failed (already current: %s)", async (current) => {
    const { agent, say, inside } = await start();
    await agent.updateDetails({ origin: "Lisbon", destination: "Rome", departOn: `${year}-03-02`, returnOn: `${year}-03-06`, travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "centre", nightlyBudget: 150 });
    await agent.addDates({ action: "add", departOn: `${year}-05-12`, returnOn: `${year}-05-16` });
    if (current) await agent.chooseDates((await inside((instance) => instance.state)).alternatives[0]!.id);
    await say(`Should we go on 12 May ${year} or 9 June ${year}?`);
    const searchId = await inside((instance) => {
      const state = instance.state;
      const { flights, stays } = current ? state : state.alternatives[0]!;
      expect(flights.status).toBe("ready");
      const failed = { flights: { ...flights, selectedId: flights.options[0]!.id }, stays: { ...stays, status: "failed" as const, searchId: null, selectedId: null, options: [], problem: "Previous search failed." } };
      instance.setState({ ...state, ...(current ? failed : { alternatives: [{ ...state.alternatives[0]!, ...failed }] }) });
      return flights.searchId;
    });
    const after = await say("the first one");
    expect(after.details.departOn).toBe(`${year}-05-12`);
    expect(after.stays).toMatchObject({ status: "ready", problem: null });
    expect(after.flights.searchId).toBe(searchId);
    expect(last(after)).not.toContain("Previous search failed.");
  });

  it("searches again for a date option whose flight search had failed", async () => {
    const { agent, say, inside } = await start();
    await agent.updateDetails({ origin: "Lisbon", destination: "Rome", departOn: `${year}-03-02`, returnOn: `${year}-03-06`, travellers: 2, budget: 900, needsTransport: false });
    await agent.addDates({ action: "add", departOn: `${year}-05-12`, returnOn: `${year}-05-16` });
    await say(`Should we go on 12 May ${year} or 9 June ${year}?`);
    await inside((instance) => {
      const [option] = instance.state.alternatives;
      instance.setState({ ...instance.state, alternatives: [{ ...option!, flights: { ...option!.flights, status: "failed", options: [], problem: "It didn't answer." } }] });
    });
    expect((await say("the first one")).flights.status).toBe("ready");
  });

  it.each([false, true])("validates a numeric pick before applying other edits (stale list: %s)", async (stale) => {
    const { say, inside } = await start();
    const { research } = await say(QUESTION);
    const { departOn, returnOn } = datesToTake(research!.options[0]!)!;
    const reading: Reading = { changes: { travellers: 3 }, pick: 1, watch: null, answer: null };
    await inside((instance) => void Object.assign(instance, { assistant: { read: async () => reading } }));
    const after = await say("take the first one for 3 people", stale ? "old-list" : research!.id);
    expect(after.details).toMatchObject({ departOn: stale ? null : departOn, returnOn: stale ? null : returnOn, travellers: 3 });
    if (stale) expect(last(after)).toContain("The options have changed");
  });

  it.each([false, true])("uses only the trip's duration for research (provided: %s)", async (provided) => {
    const { say } = await start();
    const extra = provided ? ", and 5 nights total" : "";
    const after = await say(`May ${year} or June ${year} from Lisbon to Rome for 2 people and 2 nights in Siena${extra}`);
    expect(after.stops).toMatchObject([{ destination: "Siena", nights: 2 }]);
    expect(after.research).toMatchObject({ status: provided ? "ready" : "waiting", nights: provided ? 5 : null });
    if (!provided) {
      expect(last(after)).toContain("How many nights would you like to stay?");
      expect((await say("5 nights")).research).toMatchObject({ status: "ready", nights: 5 });
    }
  });

  it.each([
    [false, false], [true, false], [false, true], [true, true],
  ])("refreshes a saved search (already current: %s, previously failed: %s)", async (current, failed) => {
    const { agent, say, inside } = await start();
    await agent.updateDetails({ origin: "Lisbon", destination: "Rome", departOn: `${year}-03-02`, returnOn: `${year}-03-06`, travellers: 2, budget: 900, needsTransport: false });
    await agent.addDates({ action: "add", departOn: `${year}-05-12`, returnOn: `${year}-05-16` });
    if (current) await agent.chooseDates((await inside((instance) => instance.state)).alternatives[0]!.id);
    await say(`Should we go on 12 May ${year} or 9 June ${year}?`);
    await inside((instance) => {
      const state = instance.state;
      const option = current ? state : state.alternatives[0]!;
      const options = option.flights.options.map((flight) => ({ ...flight, expiresAt: "2020-01-01T00:00:00Z" }));
      const flights = failed
        ? { ...option.flights, status: "failed" as const, searchId: null, selectedId: null, options: [], problem: "Previous search failed." }
        : { ...option.flights, options };
      instance.setState({ ...state, ...(current ? { flights } : { alternatives: [{ ...state.alternatives[0]!, flights }] }) });
    });
    const after = await say("the first one");
    expect(after.details.departOn).toBe(`${year}-05-12`);
    expect(Date.parse(after.flights.options[0]!.expiresAt)).toBeGreaterThan(Date.now());
  });

  it("says when a stay also charges a fee in another currency, and calls no total the lowest then", async () => {
    const real = DemoStays.prototype.search;
    vi.spyOn(DemoStays.prototype, "search").mockImplementation(async function (this: DemoStays, query) {
      return (await real.call(this, query)).map((stay) => ({ ...stay, price: { ...stay.price, amount: query.checkIn.includes("-05-") ? 100 : 200 }, payAtStay: { amount: 20, currency: "USD" } }));
    });
    const { say } = await start();
    const after = await say(QUESTION);
    expect(after.research!.options[0]!.dates[0]!.stays.fees).toBe(3);
    expect(lowestOption(after.research!.options)).toBeNull();
    expect(after.research!.options.every((option) => bestDates(option) === null)).toBe(true);
    expect(last(after)).toMatch(/Fees payable at the stay: .*20[.]00/);
    expect(last(after)).toContain("Some stays also charge a fee there in another currency, which is not in these prices.");
  });

  it("goes on without a date that can't be searched, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const real = DemoFlights.prototype.search;
    vi.spyOn(DemoFlights.prototype, "search").mockImplementation(function (this: DemoFlights, query) {
      return query.departOn.endsWith("-14") ? Promise.reject(new Error("down")) : real.call(this, query);
    });
    const { say } = await start();
    const after = await say(`Should we leave on 14 May ${year} or 9 June ${year} from Lisbon to Rome for 1 person, 4 nights?`);
    expect(after.research!.options[0]!.dates[0]).toMatchObject({ flights: { status: "failed", problem: "The flight search didn't answer." }, stays: { status: "done" } });
    expect(after.research!.options[1]!.dates[0]!.flights.status).toBe("done");
    expect(last(after)).toContain("Not every date had both prices: 0 of 1 in 14 – 18 May");
  });

  it("tries twice more when the provider is too busy", async () => {
    vi.spyOn(Math, "random").mockReturnValue(-0.99);
    const real = DemoStays.prototype.search;
    let refused = 0;
    vi.spyOn(DemoStays.prototype, "search").mockImplementation(function (this: DemoStays, query) {
      return refused++ < 2 ? Promise.reject(new HttpError("x", 429, null)) : real.call(this, query);
    });
    const { say } = await start();
    const after = await say(`14 May ${year} or 9 June ${year} from Lisbon to Rome for 1 person, 4 nights?`);
    expect(after.research!.options.every(({ dates }) => dates[0]!.stays.status === "done")).toBe(true);
    expect(refused).toBe(4);
  });

  it("asks which place is meant, and only the next try is free", async () => {
    const real = DemoFlights.prototype.search;
    vi.spyOn(DemoFlights.prototype, "search").mockImplementation(function (this: DemoFlights, query) {
      return !query.destination.includes("Italy") ? Promise.reject(new UnclearPlaceError("Rome", ["Rome, Italy", "Rome, United States"], true)) : real.call(this, query);
    });
    const { agent, say, state } = await start();
    const unclear = await say(QUESTION);
    expect(last(unclear)).toBe("There is more than one Rome. Do you mean “Rome, Italy” or “Rome, United States”?");
    expect(unclear.research).toMatchObject({ status: "waiting", options: [] });
    const used = () =>
      runInDurableObject(exports.UsageLimits.getByName("all-visitors"), (_instance, { storage }) => storage.sql.exec("SELECT count FROM totals WHERE what = 'comparisons'").one().count);
    // Trying one unclear name after the other uses up the limit.
    await agent.updateDetails({ destination: "Springfield" });
    expect(await used()).toBe(1);
    await agent.updateDetails({ destination: "Birmingham" });
    expect(await used()).toBe(2);
    await agent.updateDetails({ destination: "Rome, Italy" });
    expect((await state()).research).toMatchObject({ status: "ready", trip: { destination: "Rome, Italy" } });
    expect(await used()).toBe(2);
  });

  it("stops at its daily limit, and the trip goes on", async () => {
    const { agent, say } = await start();
    for (let used = 0; used < DAILY_LIMITS.comparisons.browser; used++) expect((await say(QUESTION)).research?.status).toBe("ready");
    const after = await say(QUESTION);
    expect(last(after)).toMatch(/daily limit for date comparisons/);
    expect(after.research).toBeNull();
    await agent.updateDetails({ departOn: `${year}-05-12`, returnOn: `${year}-05-16`, budget: 900, needsTransport: false });
    expect((await say("hello")).flights.status).toBe("ready");
  });

  it("closes when asked, and when the trip changes around it", async () => {
    const { agent, say, state } = await start();
    await say(QUESTION);
    expect(last(await say("Close the comparison."))).toMatch(/^I closed the comparison\. What day do you want to leave/);
    await say(QUESTION);
    await agent.updateDetails({ travellers: 3 });
    const after = await state();
    expect(after.research).toBeNull();
    expect(last(after)).toMatch(/so I closed the comparison/);
  });

  it("is marked as stopped after a restart, and can start again", async () => {
    const { inside, say, left, state } = await start();
    const { research } = await say(QUESTION);
    await inside(async (instance) => {
      await instance.dynamicAgents.get(DateResearcher, "left-over");
      instance.setState({ ...instance.state, research: { ...(research as DateResearch), status: "searching" } });
      await instance.onStart();
    });
    expect((await state()).research?.status).toBe("stopped");
    expect(await left()).toBe(0);
    expect((await say("Compare the dates again.")).research).toMatchObject({ status: "ready", nights: 4 });
  });

  it("leaves nothing behind when the trip is deleted during the search", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;
    let release = () => {};
    const wait = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(DemoFlights.prototype, "search").mockImplementation(async () => {
      calls++;
      await wait;
      return [];
    });
    const { agent, state } = await start();
    const sent = Promise.resolve(agent.sendMessage(QUESTION)).catch(() => null);
    await vi.waitFor(() => expect(calls).toBe(8), { timeout: 10_000 });
    await agent.clearData((await state()).tripId);
    release();
    await sent;
    expect(calls).toBe(8);
    await vi.waitFor(async () => {
      const again = await getAgentByName(exports.TripAgent, agent.name!);
      expect(await runInDurableObject(again, (instance: TripAgent) => [instance.state.research, instance.dynamicAgents.list(DateResearcher).length])).toEqual([null, 0]);
    });
  });

  it("can't be reached from outside", async () => {
    const id = crypto.randomUUID();
    for (const path of [`/agents/date-researcher/${id}`, `/agents/trip-agent/${id}/sub/date-researcher/x`]) {
      const response = await worker.fetch(new Request(`https://example.com${path}`, { headers: { Upgrade: "websocket" } }), env as Env);
      expect(response.status, path).not.toBe(101);
    }
    // One of these leads to the page, which loads one file at a time here.
  }, 60_000);
});
