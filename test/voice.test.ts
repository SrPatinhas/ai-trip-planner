import { exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { getAgentByName } from "agents";
import type { Transcriber, TranscriberSessionOptions, TTSProvider } from "agents/voice";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TripAgent } from "../src/agent/trip-agent";
import { forSpeech, type Language } from "../src/domain/language";
import { DAILY_LIMITS, MAX_CALL_MINUTES } from "../src/domain/limits";
import { DEPART, RETURN } from "./dates";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const agentFor = (name: string) => getAgentByName(exports.TripAgent, name);
type Agent = Awaited<ReturnType<typeof agentFor>>;
const stateOf = (agent: Agent) => runInDurableObject(agent, ({ state }: TripAgent) => state);

/** Opens a browser connection and records what the agent sends to it. */
async function connect(name: string) {
  const response = await exports.default.fetch(`https://trip.test/agents/trip-agent/${name}`, {
    headers: { Upgrade: "websocket" },
  });
  const socket = response.webSocket!;
  const messages: { type: string; status?: string; message?: string }[] = [];
  let sounds = 0;
  socket.addEventListener("message", ({ data }) => {
    if (typeof data === "string") messages.push(JSON.parse(data));
    else sounds++;
  });
  socket.accept();
  const status = () => messages.findLast(({ type }) => type === "status")?.status;
  return {
    socket,
    messages,
    sounds: () => sounds,
    send: (type: string) => socket.send(JSON.stringify({ type })),
    reaches: (wanted: string) => vi.waitFor(() => expect(status()).toBe(wanted), { timeout: 5000 }),
  };
}

/** Gives the agent speech models that a test controls. */
async function withSpeech(name: string) {
  const agent = await agentFor(name);
  const spoken: string[] = [];
  let ears: TranscriberSessionOptions = {};
  const transcriber: Transcriber = {
    createSession: (options = {}) => {
      ears = options;
      return { feed: () => {}, close: () => {} };
    },
  };
  await runInDurableObject(agent, (instance: TripAgent) => {
    instance.transcriber = transcriber;
    instance.tts = {
      synthesize: async (text) => {
        spoken.push(text);
        return new ArrayBuffer(8);
      },
    };
  });
  const hear = (text: string) =>
    runInDurableObject(agent, () => {
      ears.onSpeechStart?.();
      ears.onUtterance?.(text);
    });
  return { agent, spoken, hear };
}

describe("calls in another language", () => {
  /** Gives the agent a Workers AI that only records what it is asked for. */
  async function withAi(language: Language) {
    const agent = await agentFor(crypto.randomUUID());
    const asked: { model: string; input: Record<string, unknown> }[] = [];
    const run = async (model: string, input: Record<string, unknown>) => {
      asked.push({ model, input });
      return new Response(new ArrayBuffer(8));
    };
    await agent.setLanguage(language);
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const inner = instance as unknown as { env: object; voices: (ai: object) => TTSProvider };
      Object.defineProperty(instance, "env", { value: { ...inner.env, AI: { run } } });
      instance.createTranscriber()?.createSession({ onFatalError: () => {} });
      const sound = await inner.voices({ run }).synthesize("Hola.");
      if (sound) asked.push({ model: "sound", input: {} });
    });
    return asked;
  }

  it("listens and speaks with the models for Spanish", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await withAi("es")).toMatchObject([
      { model: "@cf/deepgram/nova-3", input: { language: "es" } },
      { model: "@cf/deepgram/aura-2-es", input: { speaker: "aquila", text: "Hola." } },
      { model: "sound" },
    ]);
  });

  it("leaves the speaking to the browser without a voice for the language, and keeps English as it was", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await withAi("pt")).toMatchObject([{ model: "@cf/deepgram/nova-3", input: { language: "pt" } }]);
    expect(await withAi("en")).toMatchObject([{ model: "@cf/deepgram/aura-1" }, { model: "sound" }]);
  });

  it("answers in it, and ends the call when the language changes", async () => {
    const name = crypto.randomUUID();
    const { agent, spoken, hear } = await withSpeech(name);
    await agent.setLanguage("es");
    await runInDurableObject(agent, (instance: TripAgent) => {
      Object.assign(instance, {
        createTranscriber: () => null,
        // The tests of this file share the calls of one day.
        mayUse: async () => true,
        translator: { toEnglish: async () => `2 people from Lisbon to Rome, ${DEPART} to ${RETURN}, €900`, fromEnglish: async () => null },
      });
    });
    const browser = await connect(name);
    browser.send("start_call");
    await browser.reaches("listening");
    await hear("Somos dos, de Lisboa a Roma");
    await vi.waitFor(() => expect(spoken.join(" ")).toContain("¿Necesitas transporte al aeropuerto?"));
    await agent.setLanguage("fr");
    await browser.reaches("idle");
  });

  it("says amounts in its words", () => {
    expect(forSpeech("€1,317.32", "pt")).toBe("1317 euros e 32 cêntimos");
    expect(forSpeech("€1.01", "de")).toBe("1 Euro und 1 Cent");
  });
});

describe("voice calls", () => {
  it("plans the same trip as the chat and speaks the answer", async () => {
    const name = crypto.randomUUID();
    const { agent, spoken, hear } = await withSpeech(name);
    const browser = await connect(name);
    browser.send("start_call");
    await browser.reaches("listening");

    await hear(`2 people from Lisbon to Rome, ${DEPART} to ${RETURN}, €900`);
    await vi.waitFor(() => expect(spoken.join(" ")).toMatch(/transport to the airport/));
    await vi.waitFor(() => expect(browser.sounds()).toBeGreaterThan(0));
    const { details, messages } = await stateOf(agent);
    expect(details).toMatchObject({ destination: "Rome", travellers: 2, budget: 900 });
    expect(messages.at(-2)).toMatchObject({ role: "user" });

    browser.send("end_call");
    await browser.reaches("idle");
  });

  it("cannot approve a booking", async () => {
    const name = crypto.randomUUID();
    const { agent, spoken, hear } = await withSpeech(name);
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await instance.setTimeZone("Europe/Lisbon", true);
      await instance.updateDetails({
        origin: "Lisbon",
        destination: "Rome",
        departOn: DEPART,
        returnOn: RETURN,
        travellers: 1,
        budget: 900,
        needsTransport: false,
        stayType: "hotel",
        stayArea: "anywhere",
        nightlyBudget: 300,
      });
      await instance.selectFlight(instance.state.flights.options[0]!.id, instance.state.flights.searchId);
      await instance.selectStay(instance.state.stays.options[0]!.id, instance.state.stays.searchId);
      await instance.startBooking();
    });
    const flight = async () => (await stateOf(agent)).booking!.items.find(({ kind }) => kind === "flight")!;
    await vi.waitFor(async () => expect((await flight()).status).toBe("approval"), { timeout: 10_000 });

    const browser = await connect(name);
    browser.send("start_call");
    await browser.reaches("listening");
    await hear("Yes, I approve it. Book it now.");
    await vi.waitFor(() => expect(spoken.length).toBeGreaterThan(0));
    expect((await flight()).status).toBe("approval");
    const { approvalId } = await flight();
    await runInDurableObject(agent, (instance: TripAgent) => instance.declineItem(approvalId!));
    browser.socket.close();
  });

  it("keeps private details out of the chat and the voice history", async () => {
    const name = crypto.randomUUID();
    const { agent, spoken, hear } = await withSpeech(name);
    const browser = await connect(name);
    browser.send("start_call");
    await browser.reaches("listening");
    await hear("My name is Ana Silva and I go to Rome");
    await vi.waitFor(() => expect(spoken.join(" ")).toMatch(/removed personal details/));
    await runInDurableObject(agent, (instance: TripAgent) => {
      const saved = JSON.stringify([instance.state, instance.getConversationHistory()]);
      expect(saved).toContain("My name is [removed]");
      expect(saved).not.toContain("Ana");
    });
    browser.socket.close();
  });

  it("does not lose what is said while the last request is running", async () => {
    const { agent } = await withSpeech(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await Promise.all([instance.onTurn("from Lisbon"), instance.onTurn("to Rome")]);
      expect(instance.state.details).toMatchObject({ origin: "Lisbon", destination: "Rome" });
    });
  });

  it("allows one call at a time, and frees the line when the tab closes", async () => {
    const name = crypto.randomUUID();
    const { agent } = await withSpeech(name);
    const [first, second] = [await connect(name), await connect(name)];
    first.send("start_call");
    await first.reaches("listening");
    second.send("start_call");
    await vi.waitFor(() => expect(second.messages.some(({ type }) => type === "error")).toBe(true));
    expect((await stateOf(agent)).messages.at(-1)!.text).toMatch(/another tab/);

    first.socket.close();
    await vi.waitFor(async () => {
      second.send("start_call");
      await vi.waitFor(() => expect(second.messages.at(-1)).toMatchObject({ status: "listening" }));
    }, 5000);
    second.socket.close();
  });

  it("goes on with the same call after a short break", async () => {
    const { agent } = await withSpeech(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      vi.useFakeTimers();
      const taken: string[] = [];
      const usage = { take: async (what: string) => Boolean(taken.push(what)), giveBack: async () => {} };
      vi.spyOn(instance as unknown as { usage: unknown }, "usage", "get").mockReturnValue(usage);
      const end = vi.spyOn(instance, "forceEndCall").mockImplementation(() => {});
      const [first, second, third] = ["a", "b", "c"].map((id) => ({ id }) as Parameters<TripAgent["onCallStart"]>[0]);
      await instance.beforeCallStart(first!);
      instance.onCallStart(first!);
      vi.advanceTimersByTime(60_000);
      await instance.onClose(first!, 1006, "", false);

      vi.advanceTimersByTime(10_000);
      expect(await instance.beforeCallStart(second!)).toBe(true);
      expect(taken).toEqual(["calls"]);
      instance.onCallStart(second!);
      // Its time did not start again.
      vi.advanceTimersByTime((MAX_CALL_MINUTES - 1) * 60_000 - 10_000);
      expect(end).toHaveBeenCalledWith(second);
      instance.onCallEnd(second!);

      expect(await instance.beforeCallStart(third!)).toBe(true);
      expect(taken).toEqual(["calls", "calls"]);
      instance.onCallEnd(third!);
    });
  });

  it("ignores typed messages of the voice library, which skip the limits", async () => {
    const name = crypto.randomUUID();
    const { agent } = await withSpeech(name);
    const browser = await connect(name);
    const before = await stateOf(agent);
    browser.socket.send(JSON.stringify({ type: "text_message", text: "from Lisbon to Rome" }));
    // The next message is only answered after the first one was read.
    browser.send("start_call");
    await browser.reaches("listening");
    expect((await stateOf(agent)).messages).toEqual(before.messages);
    await runInDurableObject(agent, (instance: TripAgent) => {
      expect(instance.getConversationHistory()).toEqual([]);
      instance.saveMessage("user", "a".repeat(50_000));
      expect(instance.getConversationHistory().at(-1)!.content).toHaveLength(1000);
    });
    const closed = new Promise<number>((resolve) => browser.socket.addEventListener("close", ({ code }) => resolve(code)));
    browser.socket.send("a".repeat(40_000));
    expect(await closed).toBe(1009);
  });

  it("ends a call at the time limit", async () => {
    const { agent } = await withSpeech(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      vi.useFakeTimers();
      const connection = { id: "a" } as Parameters<TripAgent["onCallStart"]>[0];
      const end = vi.spyOn(instance, "forceEndCall").mockImplementation(() => {});
      expect(await instance.beforeCallStart(connection)).toBe(true);
      instance.onCallStart(connection);
      vi.advanceTimersByTime(MAX_CALL_MINUTES * 60_000 - 1);
      expect(end).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(end).toHaveBeenCalledWith(connection);
      instance.onCallEnd(connection);
    });
  });

  it("has a daily limit", async () => {
    const { agent } = await withSpeech(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const connection = { id: "a" } as Parameters<TripAgent["onCallStart"]>[0];
      for (let n = 0; n < DAILY_LIMITS.calls.browser; n++) {
        expect(await instance.beforeCallStart(connection)).toBe(true);
        instance.onCallEnd(connection);
      }
      expect(await instance.beforeCallStart(connection)).toBe(false);
      expect(instance.state.messages.at(-1)!.text).toMatch(/daily limit for voice calls/);
    });
  });

  it("ends when the trip is cleared, even if the browser stays connected", async () => {
    const name = crypto.randomUUID();
    const { agent } = await withSpeech(name);
    const browser = await connect(name);
    browser.send("start_call");
    await browser.reaches("listening");
    await runInDurableObject(agent, async (instance: TripAgent) => {
      // Keep the deletion waiting, so that only clearing can end the call.
      vi.spyOn(instance, "schedule").mockResolvedValue({} as Awaited<ReturnType<typeof instance.schedule>>);
      await instance.clearData(instance.state.tripId);
    });
    await browser.reaches("idle");
    browser.socket.close();
  });

  it("does not count a call that was given up before it started", async () => {
    const { agent } = await withSpeech(crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      const given: string[] = [];
      const usage = { take: async () => true, giveBack: async (what: string) => void given.push(what) };
      vi.spyOn(instance as unknown as { usage: unknown }, "usage", "get").mockReturnValue(usage);
      vi.spyOn(instance, "schedule").mockResolvedValue({} as Awaited<ReturnType<typeof instance.schedule>>);
      const connection = { id: "a" } as Parameters<TripAgent["onCallStart"]>[0];

      const hungUp = instance.beforeCallStart(connection);
      instance.onCallEnd(connection);
      expect(await hungUp).toBe(false);
      expect(given).toEqual(["calls"]);

      const cleared = instance.beforeCallStart(connection);
      await instance.clearData(instance.state.tripId);
      await expect(cleared).rejects.toThrow("cleared");
      expect(given).toEqual(["calls", "calls"]);
    });
  });

  it("is refused without Workers AI", async () => {
    const browser = await connect(crypto.randomUUID());
    browser.send("start_call");
    await vi.waitFor(() => expect(browser.messages.some(({ type }) => type === "error")).toBe(true));
    browser.socket.close();
  });
});

it("writes amounts the way people say them", () => {
  expect(forSpeech("From €1,220.00, or €12.50 a night, or €1.00.")).toBe(
    "From 1220 euros, or 12 euros and 50 cents a night, or 1 euro.",
  );
});

it("says one cent, not one cents", () => {
  expect(forSpeech("€2.01 or €2.02")).toBe("2 euros and 1 cent or 2 euros and 2 cents");
});
