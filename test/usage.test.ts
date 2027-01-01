import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { WorkersAIFluxSTT } from "agents/voice";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meteredSpeech, meteredTranscriber } from "../src/agent/ai-meter";
import { isAiUsedUp, LlmAssistant } from "../src/agent/assistant";
import type { TripAgent } from "../src/agent/trip-agent";
import { type AiUse, extraFor, neurons, nextReset, noAiUse } from "../src/domain/ai-use";
import { DAILY_LIMITS } from "../src/domain/limits";
import { emptyDetails } from "../src/domain/trip";

const context = { today: "2027-03-01", details: emptyDetails, asked: null, options: [], history: [] };
const answer = JSON.stringify({ changes: emptyDetails, pick: null, watch: null, answer: null });

function llm(text: string, [read, written]: [number?, number?] = []) {
  return new LlmAssistant(
    new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: read, noCache: read, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: written, text: written, reasoning: undefined },
        },
        warnings: [],
      }),
    }),
  );
}

describe("counting what the AI does", () => {
  it("follows the prices of Cloudflare", () => {
    expect(neurons({ ...noAiUse, read: 1e6 })).toEqual({ chat: 26_668, calls: 0 });
    expect(neurons({ ...noAiUse, written: 1e6 }).chat).toBeCloseTo(204_805);
    expect(neurons({ ...noAiUse, listened: 300, spoken: 1000 }).calls).toBeCloseTo(3_500 + 1_363.64);
    // The same five minutes and characters with Nova 3 and Aura 2.
    const other = { listened: 300, spoken: 1000 };
    expect(neurons({ ...noAiUse, ...other, extra: extraFor(other) }).calls).toBeCloseTo(5 * 836.36 + 2_727.27);
  });

  it("starts again at midnight UTC", () => {
    expect(nextReset(new Date("2027-12-31T23:59:00Z")).toISOString()).toBe("2028-01-01T00:00:00.000Z");
  });

  it("takes the tokens of each answer, also of one that can't be read", async () => {
    const used: Partial<AiUse>[] = [];
    await llm(answer, [1500, 80]).read("hi", context, (use) => used.push(use));
    await expect(llm("Sure!", [1400, 3]).read("hi", context, (use) => used.push(use))).rejects.toThrow();
    expect(used).toEqual([{ read: 1500, written: 80 }, { read: 1400, written: 3 }]);
  });

  it("estimates the tokens when an answer comes without them", async () => {
    const used: Partial<AiUse>[] = [];
    await llm(answer).read("hi", context, (use) => used.push(use));
    expect(used[0]!.read).toBeGreaterThan(1000);
    expect(used[0]!.written).toBeGreaterThan(50);
  });

  it("observes a provider refusal without swallowing the voice startup failure", async () => {
    const error = new Error("4006: you have used up your daily free allocation");
    const ai = { run: async () => { throw error; } } as unknown as Ai;
    const onUse = vi.fn();
    const observe = vi.fn();
    const onFatalError = vi.fn();
    const session = meteredTranscriber(new WorkersAIFluxSTT(ai), onUse, observe).createSession({ onFatalError });
    await expect(session.waitUntilReady!()).rejects.toBe(error);
    expect(observe).toHaveBeenCalledExactlyOnceWith(error);
    expect(onFatalError).toHaveBeenCalledExactlyOnceWith(error);
    expect(onUse).not.toHaveBeenCalled();
  });

  it("counts listening time without recounting it when closed again", async () => {
    const used: Partial<AiUse>[] = [];
    const ears = meteredTranscriber({ createSession: () => ({ feed: () => {}, close: () => {} }) }, (use) => used.push(use)).createSession();
    for (let second = 0; second < 12; second++) ears.feed(new ArrayBuffer(32_000));
    ears.close();
    ears.close();
    expect(used).toEqual([{ listened: 10 }, { listened: 2 }]);
  });

  it("counts successful speech and detects quota refusals without changing provider outcomes", async () => {
    const message = "4006: you have used up your daily free allocation";
    const refusal = new Error(message);
    const run = vi.fn()
      .mockResolvedValueOnce(new Response(new ArrayBuffer(8)))
      .mockRejectedValueOnce(refusal)
      .mockResolvedValueOnce(Response.json({ errors: [{ message }] }, { status: 429 }))
      .mockResolvedValueOnce(new Response("Busy", { status: 429 }));
    const use = vi.fn();
    const exhausted = vi.fn();
    const voice = meteredSpeech({ run }, use, (error) => {
      if (isAiUsedUp(error)) exhausted();
    });

    expect(await voice.synthesize("Hello")).toHaveProperty("byteLength", 8);
    await expect(voice.synthesize("Hello")).rejects.toBe(refusal);
    expect(exhausted).toHaveBeenCalledTimes(1);
    await expect(voice.synthesize("Hello")).resolves.toBeNull();
    expect(exhausted).toHaveBeenCalledTimes(2);
    await expect(voice.synthesize("Hello")).resolves.toBeNull();
    expect(exhausted).toHaveBeenCalledTimes(2);
    expect(use).toHaveBeenCalledExactlyOnceWith({ spoken: 5 });
  });
});

describe("the report of the day", () => {
  const day = "2027-01-01";

  it("adds up what everyone used, for one day", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    expect((await usage.report("a", day)).ai).toEqual({ ...noAiUse, usedUp: false });
    await usage.spend({ read: 1000, written: 50 }, day);
    await usage.spend({ read: 500, written: 10 }, day);
    await usage.spend({ listened: 10, spoken: 20 }, day);
    expect((await usage.report("a", day)).ai).toEqual({ read: 1500, written: 60, listened: 10, spoken: 20, extra: 0, usedUp: false });
    expect((await usage.report("a", "2027-01-02")).ai).toEqual({ ...noAiUse, usedUp: false });
  });

  it("knows that Cloudflare refused, until something works again", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    await usage.aiUsedUp(day);
    await usage.spend({ listened: 3 }, day);
    expect((await usage.report("a", day)).ai).toMatchObject({ usedUp: true });
    await usage.spend({ read: 10, written: 1 }, day);
    expect((await usage.report("a", day)).ai).toMatchObject({ usedUp: false });
  });

  it("says what is left for this browser, and no more than is left for everyone", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    await usage.take("messages", "a", day);
    expect((await usage.report("a", day)).left).toMatchObject({ messages: DAILY_LIMITS.messages.browser - 1, flights: DAILY_LIMITS.flights.browser });
    expect((await usage.report("b", day)).left.messages).toBe(DAILY_LIMITS.messages.browser);
    for (let used = 0; used < DAILY_LIMITS.prices.total - 1; used++) await usage.take("prices", `browser-${used}`, day);
    expect((await usage.report("b", day)).left.prices).toBe(1);
  });
});

describe("a trip", () => {
  beforeEach(() =>
    runInDurableObject(exports.UsageLimits.getByName("all-visitors"), (_instance, { storage }) => {
      for (const table of ["usage", "totals", "ai"]) storage.sql.exec(`DELETE FROM ${table}`);
    }),
  );

  /** An agent with this LLM. Tests run in demo mode, where the page shows no Neurons. */
  const withLlm = async (assistant: LlmAssistant | { read: () => Promise<never> }) => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await runInDurableObject(agent, (instance: TripAgent) => {
      Object.assign(instance, { assistant });
      instance.setState({ ...instance.state, demo: false });
    });
    return agent;
  };

  it("has the new numbers as soon as the answer is there", async () => {
    const agent = await withLlm(llm(answer, [1500, 80]));
    await agent.sendMessage("hello there, planner");
    expect(await agent.readUsage()).toMatchObject({
      ai: { read: 1500, written: 80, usedUp: false },
      left: { messages: DAILY_LIMITS.messages.browser - 1 },
    });
  });

  it("says that the free AI is used up, and doesn't count that message", async () => {
    const agent = await withLlm({ read: () => Promise.reject(new Error("4006: you have used up your daily free allocation of 10,000 neurons")) });
    await agent.sendMessage("hello there, planner");
    expect(await agent.readUsage()).toMatchObject({ ai: { usedUp: true }, left: { messages: DAILY_LIMITS.messages.browser } });
  });

  it("has no AI to count in the demo", async () => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    expect((await agent.readUsage())!.ai).toBeNull();
  });
});
