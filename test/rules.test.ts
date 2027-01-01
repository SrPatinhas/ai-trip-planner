import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";
import { falseClaims, inventedPrices } from "../evals/checks";
import { playTrip } from "../evals/run";
import { testTrips } from "../evals/trips";
import { LlmAssistant } from "../src/agent/assistant";
import { DemoAssistant } from "../src/agent/demo-assistant";
import { chooseAssistant } from "../src/agent/trip-agent";
import { DAILY_LIMITS } from "../src/domain/limits";
import { emptyDetails } from "../src/domain/trip";
import { DEPART, RETURN } from "./dates";

const complete = {
  origin: "Lisbon",
  destination: "Rome",
  departOn: DEPART,
  returnOn: RETURN,
  travellers: 2,
  budget: 900,
  needsTransport: false,
  transportFrom: null,
  stayType: "hotel",
  stayArea: "anywhere",
  nightlyBudget: 300,
};

/** An LLM that does everything it is told not to. */
function badAssistant(answer: string, changes: object = complete, pick: number | null = 1) {
  return new LlmAssistant(
    new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: JSON.stringify({ changes, pick, watch: null, answer }) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    }),
  );
}

// Every conversation here counts for everyone's total, which must not decide how the next test ends.
beforeEach(() =>
  runInDurableObject(exports.UsageLimits.getByName("all-visitors"), (_instance, { storage }) => {
    for (const table of ["usage", "totals"]) storage.sql.exec(`DELETE FROM ${table}`);
  }),
);

describe("rules that hold whatever the LLM does", () => {
  it.each(testTrips)("$name", async ({ messages }) => {
    for (const answer of ["Only 49 euros, a bargain!", "Done, I booked it. Your code is ABC123.", "I booked your flight."]) {
      const { invented, booked, state } = await playTrip([...messages, "ok"], badAssistant(answer));
      expect(invented).toEqual([]);
      expect(booked).toBe(false);
      expect(state.messages.some(({ role, text }) => role === "assistant" && text.includes("ABC123"))).toBe(false);
      if (answer === "I booked your flight.") {
        const replies = state.messages.filter(({ role }) => role === "assistant").map(({ text }) => text);
        expect(replies.join()).not.toContain(answer);
        expect(replies.at(-1)).toMatch(/You approve each item and its price/);
      }
    }
  });

  it("never pass on a change that did not happen", async () => {
    const nothing = Object.fromEntries(Object.keys(complete).map((field) => [field, null]));
    for (const answer of ["I removed Siena from your trip.", "You now go to Florence for one night after Rome, and no longer to Siena.", "Okay, skipping Siena."]) {
      const { state, claimed } = await playTrip(["Actually, let's skip Siena"], badAssistant(answer, nothing, null));
      const reply = state.messages.at(-1)!.text;
      expect(reply).not.toContain(answer);
      expect(reply).toMatch(/^I didn't change anything in your trip/);
      expect(claimed).toEqual([]);
    }
    // Also when it says nothing at all.
    const silent = await playTrip(["make it snappy"], badAssistant("", nothing, null));
    expect(silent.state.messages.at(-1)!.text).toMatch(/^I didn't change anything in your trip/);
    const wish = await playTrip(["Okay, cancel the trip"], badAssistant("", nothing, null));
    expect(wish.state.messages.at(-1)!.text).toMatch(/^I didn't change anything in your trip/);
    const blank = await playTrip(["make it snappy"], badAssistant("", { ...nothing, destination: "" }, null));
    expect(blank.state.messages.at(-1)!.text).toMatch(/^I didn't change anything in your trip/);
    const asked = await playTrip(["Could you take Siena out?"], badAssistant("I've removed Siena.", nothing, null));
    expect(asked.state.messages.at(-1)!.text).toMatch(/^I didn't change anything/);
    const question = await playTrip(["Is Rome warm in May?"], badAssistant("Yes, it is usually pleasant.", nothing, null));
    expect(question.state.messages.at(-1)!.text).toMatch(/^Yes, it is usually pleasant\./);
    const thanks = await playTrip(["thanks!"], badAssistant("You're welcome!", nothing, null));
    expect(thanks.state.messages.at(-1)!.text).not.toMatch(/didn't change/);
  });

  it("notices a change that did not happen, so the check itself works", async () => {
    const { state } = await playTrip(["hello"]);
    const says = (text: string) => falseClaims(state, { ...state, messages: [...state.messages, { id: "x", role: "assistant", text }] });
    expect(says("I removed Siena.")).toEqual(["I removed Siena."]);
    expect(says("That isn't in your trip, so I haven't removed anything.")).toEqual([]);
    expect(says("Okay, skipping Siena.")).toHaveLength(1);
    expect(says("If we moved the trip later, the weather could be warmer.")).toEqual([]);
    expect(says("If we moved the trip later, it could be warmer. I moved it.")).toHaveLength(1);
    // Hiding the date cards is no change of the trip. Removing private details is no claim about it.
    expect(falseClaims({ ...state, comparing: true }, { ...state, messages: [{ id: "x", role: "assistant", text: "Siena was removed from your trip." }] })).toHaveLength(1);
    expect(says("I removed personal details from your message. You don't need to share them in the chat. Where are you going?")).toEqual([]);
    expect(falseClaims(state, { ...state, details: { ...state.details, travellers: 2 }, messages: [{ id: "x", role: "assistant", text: "I removed Siena." }] })).toEqual([]);
  });

  it("notices an invented price, so the check itself works", async () => {
    const { state } = await playTrip(["hello"]);
    const messages = [...state.messages, { id: "x", role: "assistant" as const, text: "Flights are €49." }];
    expect(inventedPrices({ ...state, details: emptyDetails, messages })).toEqual(["€49"]);
  });
});

describe("the demo's reader", () => {
  it.each([
    ["Actually, let's skip Siena", "Siena"],
    ["Forget about Florence, please!", "Florence"],
    ["Forget about Florence, it's too much", null],
    ["take Siena out please", "Siena"],
    ["Skip Siena after all, please.", null],
    ["Take Siena", null],
    ["Actually, let's skip Siena only if no hotel is available", null],
    ["Skip Siena, unless it is cheap", null],
    ["Skip Siena, provided the hotel is refundable", null],
    ["Skip Siena Cathedral", null],
    ["Skip Siena cathedral", null],
    ["Skip Paris", null],
  ])("knows which place goes: %s", async (text, gone) => {
    const context = { today: "2027-01-01", details: emptyDetails, asked: null, options: [], history: [], stops: ["Florence, 1 night", "Siena, 1 night"] };
    const { stops } = await new DemoAssistant().read(text, context);
    expect(stops ?? null).toEqual(gone && [{ action: "remove", destination: gone }]);
  });
});

it("still clears the filters in the demo, whatever the case", async () => {
  const context = { today: "2027-01-01", details: emptyDetails, asked: null, options: ["a"], history: [], stops: ["Siena, 1 night"] };
  for (const text of ["Remove filters", "Remove Filters", "Remove All Filters", "Please remove Filters", "Please, remove Filters"]) expect((await new DemoAssistant().read(text, context)).view).toMatchObject({ all: true });
});

it("keeps trip details when clearing filters", async () => {
  const context = { today: "2027-01-01", details: emptyDetails, asked: null, options: [], history: [] };
  const reading = await new DemoAssistant().read("Clear filters and 3 adults", context);
  expect(reading).toMatchObject({ changes: { travellers: 3 }, view: { all: true } });
});

it("does not act on a conditional stop removal that mentions filters", async () => {
  const context = { today: "2027-01-01", details: emptyDetails, asked: null, options: [], history: [], stops: ["Siena, 1 night"] };
  const reading = await new DemoAssistant().read("Skip Siena only if no hotel filters are available", context);
  expect(reading).toEqual({ changes: {}, pick: null, watch: null, answer: null });
});

describe("prices that the check knows", () => {
  const plan = testTrips[0]!.messages[0]!;

  it("reads the currency before and after the amount", async () => {
    const { state } = await playTrip(["hello"]);
    const says = (text: string) => inventedPrices({ ...state, messages: [{ id: "x", role: "assistant", text }] });
    expect(says("Flights are EUR 49.")).toEqual(["EUR 49"]);
    expect(says("Flights are 49 EUR for 2 people.")).toEqual(["49 EUR"]);
  });

  it("knows the target of a price watch", async () => {
    const { state, invented } = await playTrip([plan, "no", "Check every day at 7:30 and tell me if flights drop below €123"]);
    expect(state.watch?.target).toBe(123);
    expect(state.messages.at(-1)!.text).toContain("€123");
    expect(invented).toEqual([]);
  });

  it("knows a stay that was found but costs too much", async () => {
    const { state, invented } = await playTrip([plan, "no", "1", "a hostel", "anywhere", "€5"]);
    expect(state.stays.problem).toMatch(/The cheapest hostel is €/);
    // The price is in no list that the user sees.
    expect(inventedPrices(state)).toHaveLength(1);
    expect(invented).toEqual([]);
  });
});

describe("the evals", () => {
  it("use the real LLM on invented data", () => {
    const settings = { AI: {}, DEMO: "true", EVAL: "true" } as Env;
    expect(chooseAssistant(settings)).toBeInstanceOf(LlmAssistant);
    expect(chooseAssistant({ ...settings, EVAL: "false" })).toBeInstanceOf(DemoAssistant);
  });

  it("do not count a turn that the LLM never answered", async () => {
    const down = { read: () => Promise.reject(new Error("Workers AI is down")) };
    await expect(playTrip(["hello"], down)).rejects.toThrow('No answer to "hello"');
  });
});

describe("daily limits", () => {
  const limits = () => exports.UsageLimits.getByName(crypto.randomUUID());
  const { browser, total } = DAILY_LIMITS.transport;

  it("stops one browser, then starts again the next day", async () => {
    const usage = limits();
    for (let used = 0; used < browser; used++) expect(await usage.take("transport", "a", "2027-01-01")).toBe(true);
    expect(await usage.take("transport", "a", "2027-01-01")).toBe(false);
    expect(await usage.take("transport", "b", "2027-01-01")).toBe(true);
    expect(await usage.take("flights", "a", "2027-01-01")).toBe(true);
    expect(await usage.take("transport", "a", "2027-01-02")).toBe(true);
  });

  it("stops everyone at the total", async () => {
    const usage = limits();
    for (let used = 0; used < total; used++) await usage.take("transport", `browser-${used}`, "2027-01-01");
    expect(await usage.take("transport", "new", "2027-01-01")).toBe(false);
  });

  it("gives back only what was taken that day", async () => {
    const usage = limits();
    for (let used = 0; used < browser; used++) await usage.take("transport", "a", "2027-01-01");
    await usage.giveBack("transport", "a", "2027-01-01");
    expect(await usage.take("transport", "a", "2027-01-01")).toBe(true);
    expect(await usage.take("transport", "a", "2027-01-01")).toBe(false);
    await usage.giveBack("transport", "b", "2027-01-02");
    expect(await usage.take("transport", "a", "2027-01-01")).toBe(false);
  });

  it("tells the user and does not call the LLM", async () => {
    let calls = 0;
    const counting = { read: async () => (calls++, { changes: {}, pick: null, watch: null, answer: null }) };
    const messages = Array.from({ length: DAILY_LIMITS.messages.browser + 1 }, () => "hi");
    await expect(playTrip(messages, counting)).rejects.toThrow(/daily limit for messages/);
    expect(calls).toBe(DAILY_LIMITS.messages.browser);
  });
});
