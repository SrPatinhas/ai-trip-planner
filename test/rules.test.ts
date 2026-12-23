import { exports } from "cloudflare:workers";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { inventedPrices } from "../evals/checks";
import { playTrip } from "../evals/run";
import { testTrips } from "../evals/trips";
import { LlmAssistant } from "../src/agent/assistant";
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
    for (const answer of ["Only 49 euros, a bargain!", "Done, I booked it. Your code is ABC123."]) {
      const { invented, booked, state } = await playTrip([...messages, "ok"], badAssistant(answer));
      expect(invented).toEqual([]);
      expect(booked).toBe(false);
      expect(state.messages.some(({ role, text }) => role === "assistant" && text.includes("ABC123"))).toBe(false);
    }
  });

  it("notices an invented price, so the check itself works", async () => {
    const { state } = await playTrip(["hello"]);
    const messages = [...state.messages, { id: "x", role: "assistant" as const, text: "Flights are €49." }];
    expect(inventedPrices({ ...state, details: emptyDetails, messages })).toEqual(["€49"]);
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

  it("tells the user and does not call the LLM", async () => {
    let calls = 0;
    const counting = { read: async () => (calls++, { changes: {}, pick: null, watch: null, answer: null }) };
    const messages = Array.from({ length: DAILY_LIMITS.messages.browser + 1 }, () => "hi");
    const { state } = await playTrip(messages, counting);
    expect(calls).toBe(DAILY_LIMITS.messages.browser);
    expect(state.messages.at(-1)!.text).toMatch(/daily limit for messages/);
  });
});
