import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { JSONParseError, NoObjectGeneratedError } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { explainFailure, isAiUsedUp, type Reading, type ReadingContext } from "../src/agent/assistant";
import { errorOf } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";

const USED_UP = new Error("4006: you have used up your daily free allocation of 10,000 neurons, please upgrade");
const QUOTED = `{ ${USED_UP.message}`;

describe("why there is no answer", () => {
  it.each<[string, unknown, boolean]>([
    ["the error of Workers AI", USED_UP, true],
    ["a retry of the AI SDK around it", Object.assign(new Error("Failed after 2 attempts"), { lastError: USED_UP }), true],
    ["a cause", new Error("No output", { cause: USED_UP }), true],
    ["the error as the AI SDK's provider passes it on", new Error("AiError: AiError: you have used up your daily free allocation of 10,000 neurons, please upgrade"), true],
    ["an unreadable answer that quotes it", new NoObjectGeneratedError({ message: "No object generated", text: QUOTED, cause: new JSONParseError({ text: QUOTED, cause: new Error("bad") }), response: {} as never, usage: {} as never, finishReason: "stop" }), false],
    ["another error", new Error("3040: no capacity, try again"), false],
    ["a longer number", new Error("request 140061 failed"), false],
    ["no error", null, false],
  ])("is known from %s", (_name, error, expected) => expect(isAiUsedUp(error)).toBe(expected));

  it("ends with an error that is its own cause", () => {
    const error = new Error("loop");
    error.cause = error;
    expect(isAiUsedUp(error)).toBe(false);
  });

  it("never has anything from the error in it", () => {
    expect(explainFailure(new Error("secret"))).not.toContain("secret");
    expect(explainFailure(USED_UP)).toMatch(/used up.*midnight UTC/);
  });
});

describe("a message that fails", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  const NOTHING_READ: Reading = { changes: {}, pick: null, watch: null, answer: null };
  async function start() {
    const agent = exports.TripAgent.getByName(crypto.randomUUID());
    const state = () => runInDurableObject(agent, (instance: TripAgent) => instance.state);
    const contexts: ReadingContext[] = [];
    const answer = (next: Error | Partial<Reading>) =>
      runInDurableObject(agent, (instance: TripAgent) => {
        const read = async (_message: string, context: ReadingContext) => {
          contexts.push(context);
          if (next instanceof Error) throw next;
          return { ...NOTHING_READ, ...next };
        };
        Object.assign(instance, { assistant: { read } });
      });
    const refunds = () =>
      runInDurableObject(agent, (instance: TripAgent) => vi.spyOn(instance as unknown as { refund: (what: string, day: string) => Promise<void> }, "refund"));
    return { agent, state, answer, contexts, refunds };
  }

  it("keeps the message with its error, and is answered once it is sent again", async () => {
    const { agent, state, answer, contexts } = await start();
    const id = crypto.randomUUID();
    await answer(USED_UP);
    expect(await agent.sendMessage("to Rome", "list", id)).toBeNull();
    const failed = await state();
    expect(failed.busy).toBe(false);
    expect(errorOf(failed.messages, id)).toMatchObject({ role: "assistant", text: expect.stringMatching(/used up/), error: { messageId: id, seen: "list" } });

    await answer({ changes: { destination: "Rome" } });
    await agent.sendMessage("to Rome", "list", id);
    const { messages, details } = await state();
    expect(details.destination).toBe("Rome");
    expect(messages.filter((message) => message.id === id)).toHaveLength(1);
    expect(messages.some(({ error }) => error)).toBe(false);
    // The LLM sees neither the failed try nor its error.
    expect(contexts[1]!.history).toEqual(contexts[0]!.history);

    await agent.sendMessage("to Rome", "list", id);
    expect(contexts).toHaveLength(2);
  });

  it("moves to the end when it is sent again later, and stays out of what the LLM reads until then", async () => {
    const { agent, state, answer, contexts } = await start();
    const id = crypto.randomUUID();
    await answer(new Error("3040: no capacity"));
    await agent.sendMessage("to Rome", null, id);
    await answer({});
    await agent.sendMessage("for two people", null);
    expect(contexts[1]!.history.map(({ text }) => text)).not.toContain("to Rome");
    await agent.sendMessage("to Rome", null, id);
    expect((await state()).messages.findLast(({ role }) => role === "user")!.id).toBe(id);
  });

  it("gives back the message of the day only when the AI was used up", async () => {
    const { agent, answer, refunds } = await start();
    const refund = await refunds();
    await answer(new Error("3040: no capacity"));
    await agent.sendMessage("to Rome");
    expect(refund).not.toHaveBeenCalled();
    await answer(USED_UP);
    await agent.sendMessage("to Rome");
    expect(refund).toHaveBeenCalledExactlyOnceWith("messages", expect.any(String));
  });

  it("refunds an exhausted reply even when the next message is queued", async () => {
    const { agent, refunds } = await start();
    const refund = await refunds();
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const first = Promise.withResolvers<Reading>();
      const reading = Promise.withResolvers<void>();
      const read = vi.fn(async () => NOTHING_READ).mockImplementationOnce(() => {
        reading.resolve();
        return first.promise;
      });
      Object.assign(instance, { assistant: { read } });
      const requested = Promise.withResolvers<void>();
      const firstAllowed = Promise.withResolvers<boolean>();
      const secondAllowed = Promise.withResolvers<boolean>();
      const budget = instance as unknown as { mayUse: (what: string) => Promise<boolean> };
      vi.spyOn(budget, "mayUse").mockImplementationOnce(() => firstAllowed.promise).mockImplementationOnce(() => {
        requested.resolve();
        return secondAllowed.promise;
      });
      const exhausted = instance.sendMessage("to Rome");
      const queued = instance.sendMessage("for two travellers");
      await requested.promise;
      firstAllowed.resolve(true);
      await reading.promise;
      secondAllowed.resolve(true);
      await secondAllowed.promise;
      first.reject(USED_UP);
      await Promise.all([exhausted, queued]);
      expect(read).toHaveBeenCalledTimes(2);
      expect(refund).toHaveBeenCalledExactlyOnceWith("messages", expect.any(String));
    });
  });

  it("is said in a call too", async () => {
    const { agent, answer } = await start();
    await answer(USED_UP);
    expect(await runInDurableObject(agent, (instance: TripAgent) => instance.onTurn("to Rome"))).toMatch(/used up/);
  });
});
