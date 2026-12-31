import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { inventedPrices } from "../evals/checks";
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
function badAssistant(answer: string) {
  return new LlmAssistant(
    new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: JSON.stringify({ changes: complete, pick: 1, watch: null, answer }) }],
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

  it("notices an invented price, so the check itself works", async () => {
    const { state } = await playTrip(["hello"]);
    const messages = [...state.messages, { id: "x", role: "assistant" as const, text: "Flights are €49." }];
    expect(inventedPrices({ ...state, details: emptyDetails, messages })).toEqual(["€49"]);
  });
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
    // The trips above count for everyone's total, and must not decide when one browser is stopped.
    await runInDurableObject(exports.UsageLimits.getByName("all-visitors"), (_instance, { storage }) => {
      for (const table of ["usage", "totals"]) storage.sql.exec(`DELETE FROM ${table}`);
    });
    let calls = 0;
    const counting = { read: async () => (calls++, { changes: {}, pick: null, watch: null, answer: null }) };
    const messages = Array.from({ length: DAILY_LIMITS.messages.browser + 1 }, () => "hi");
    await expect(playTrip(messages, counting)).rejects.toThrow(/daily limit for messages/);
    expect(calls).toBe(DAILY_LIMITS.messages.browser);
  });
});
