import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { asksForForm } from "../src/agent/demo-assistant";
import type { TripAgent } from "../src/agent/trip-agent";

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

describe("the form in the chat", () => {
  it("opens without the LLM, also when that can't be used", async () => {
    await inTrip(async (instance) => {
      const read = vi.spyOn((instance as unknown as { assistant: { read: () => Promise<never> } }).assistant, "read");
      await instance.sendMessage("I want to fill it in manually");
      expect(read).not.toHaveBeenCalled();
      expect(instance.state.filling).toBe(true);
      expect(instance.state.messages.at(-1)!.text).toMatch(/^Here is a form/);
    });
  });

  it.each([
    "From Lisbon to Rome. I want to fill in the form.",
    "Can I fill it in by hand? From Lisbon to Rome.",
    "From Lisbon to Rome and I want to fill in the form",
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
