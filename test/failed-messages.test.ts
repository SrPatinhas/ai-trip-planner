import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { JSONParseError, NoObjectGeneratedError } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { explainFailure, isAiUsedUp, type Reading, type ReadingContext } from "../src/agent/assistant";
import { errorOf, MAX_MESSAGE_LENGTH } from "../src/agent/state";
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

  it("retries only the retained text when privacy cleanup made it too long", async () => {
    const { agent, state, answer } = await start();
    const id = crypto.randomUUID();
    const ending = "; my name is A";
    const text = "x".repeat(MAX_MESSAGE_LENGTH - ending.length) + ending;
    await answer(USED_UP);
    await agent.sendMessage(text, null, id);
    const retained = (await state()).messages.find((message) => message.id === id)!.text;
    expect(retained.length).toBeGreaterThan(MAX_MESSAGE_LENGTH);

    await answer({});
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await expect(instance.sendMessage(retained + "!", null, id)).rejects.toThrow("Invalid message");
      await expect(instance.sendMessage(retained, null, crypto.randomUUID())).rejects.toThrow("Invalid message");
    });
    await expect(agent.sendMessage(retained, null, id)).resolves.toBeNull();
    expect(errorOf((await state()).messages, id)).toBeNull();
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

  it("gives back the message of the day when the next one starts right away", async () => {
    const { agent, refunds } = await start();
    const refund = await refunds();
    // The second one has to wait for the first, so the answer takes a moment.
    await runInDurableObject(agent, (instance: TripAgent) => {
      const read = async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        throw USED_UP;
      };
      Object.assign(instance, { assistant: { read } });
      return Promise.all([instance.sendMessage("to Rome"), instance.sendMessage("to Paris")]);
    });
    expect(refund).toHaveBeenCalledTimes(2);
  });

  it("gives back the browser and global quota when the trip is cleared before the AI fails", async () => {
    const { agent } = await start();
    const owner = crypto.randomUUID();
    const day = new Date().toISOString().slice(0, 10);
    const usage = exports.UsageLimits.getByName("all-visitors");
    const counts = () => runInDurableObject(usage, (_instance, { storage }) =>
      storage.sql.exec<{ browser: number; total: number }>(
        `SELECT
          coalesce((SELECT count FROM usage WHERE day = ? AND what = 'messages' AND who = ?), 0) AS browser,
          coalesce((SELECT count FROM totals WHERE day = ? AND what = 'messages'), 0) AS total`,
        day, owner, day,
      ).one(),
    );
    await agent.setTimeZone("UTC", true, owner);
    const before = await counts();

    await runInDurableObject(agent, async (instance: TripAgent) => {
      const started = Promise.withResolvers<void>();
      const read = Promise.withResolvers<Reading>();
      Object.assign(instance, { assistant: { read: () => {
        started.resolve();
        return read.promise;
      } } });
      const pending = instance.sendMessage("to Rome");
      await started.promise;
      await instance.clearData(instance.state.tripId);
      const cleared = instance.state;
      expect(cleared.cleared).toBe(true);
      read.reject(USED_UP);
      await pending;
      expect(instance.state).toEqual(cleared);
    });

    expect(await counts()).toEqual(before);
  });

  it("is said in a call too", async () => {
    const { agent, answer } = await start();
    await answer(USED_UP);
    expect(await runInDurableObject(agent, (instance: TripAgent) => instance.onTurn("to Rome"))).toMatch(/used up/);
  });
});
