import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { asksForForm, DemoAssistant } from "../src/agent/demo-assistant";
import type { TripAgent } from "../src/agent/trip-agent";
import { emptyDetails } from "../src/domain/trip";

const inTrip = async <Result>(action: (instance: TripAgent) => Promise<Result>) =>
  runInDurableObject(await getAgentByName(exports.TripAgent, crypto.randomUUID()), action);

describe("asking for the form", () => {
  it.each(["I want to fill in the fields manually", "Let me type it in myself", "Can I fill it in by hand?", "show me a form", "I'd rather do it manually"])("understands %s", (text) => {
    expect(asksForForm(text)).toBe(true);
  });
  it.each(["To Rome from Lisbon", "I don't want to fill in a form", "I'm going by myself", "close the form", "Is the platform open?", "Type 2 travellers in the form", "From Lisbon to Rome; I will fill the rest in manually", "Two people; show me a form", "Can I book the hotel manually?"])("leaves %s alone", (text) => {
    expect(asksForForm(text)).toBe(false);
  });
});

it("answers quickly for a message that is made to be slow", () => {
  const start = performance.now();
  expect(asksForForm(`${"see a form, please, ".repeat(25)}x`)).toBe(false);
  expect(asksForForm(`${"see a form, please, ".repeat(25)}see a form`)).toBe(true);
  expect(performance.now() - start).toBeLessThan(1_000);
});

describe("the form in the chat", () => {
  it.each([
    "I want to fill it in manually",
    "Show me a form. I want to fill in the fields manually.",
  ])("opens without the LLM, also when that can't be used: %s", async (message) => {
    await inTrip(async (instance) => {
      const read = vi.spyOn((instance as unknown as { assistant: { read: () => Promise<never> } }).assistant, "read").mockRejectedValue(new Error("No AI"));
      await instance.sendMessage(message);
      expect(read).not.toHaveBeenCalled();
      expect(instance.state.filling).toBe(true);
      expect(instance.state.messages.at(-1)!.text).toMatch(/^Here is a form/);
    });
  });

  it.each([
    "Show me a form. I want to fill in the fields manually.",
    "I want to fill in the fields manually, and show me a form.",
    "Show me a form. Show me a form. I want to fill in the fields manually.",
  ])("does not treat repeated form requests as trip details: %s", async (message) => {
    const context = { today: "2027-03-01", details: emptyDetails, asked: "origin" as const, options: [], history: [] };
    const reading = await new DemoAssistant().read(message, context);
    expect(reading.changes).toEqual({});
    expect(reading.request).toEqual({ action: "form" });
    await inTrip(async (instance) => {
      const before = { ...instance.state.details };
      await instance.sendMessage(message);
      expect(instance.state.details).toEqual(before);
      expect(instance.state.filling).toBe(true);
    });
  });

  it.each([
    "From Lisbon to Rome. I want to fill in the form.",
    "Can I fill it in by hand? From Lisbon to Rome.",
    "From Lisbon to Rome and I want to fill in the form",
    "Show me a form. I want to fill in the fields manually. From Lisbon to Rome.",
    "From Lisbon to Rome. Show me a form. I want to fill in the fields manually.",
    "Show me a form, and from Lisbon to Rome.",
  ])("keeps trip details when opening the form: %s", async (message) => {
    await inTrip(async (instance) => {
      await instance.sendMessage(message);
      expect(instance.state.details).toMatchObject({ origin: "Lisbon", destination: "Rome" });
      expect(instance.state.filling).toBe(true);
    });
  });

  it("closes once the details are in, and stays while one is refused", async () => {
    await inTrip(async (instance) => {
      await instance.showForm(true);
      await instance.updateDetails({ travellers: 99 }, true);
      expect(instance.state.filling).toBe(true);
      await instance.updateDetails({ travellers: 2 });
      expect(instance.state.filling).toBe(true);
      await instance.updateDetails({ destination: "Rome" }, true);
      expect(instance.state.filling).toBe(false);
    });
  });
});
