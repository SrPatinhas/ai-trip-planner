import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it } from "vitest";
import type { TripAgent } from "../src/agent/trip-agent";
import { DAILY_LIMITS } from "../src/domain/limits";

const { browser, total } = DAILY_LIMITS.messages;

describe("message limits", () => {
  it("stops one browser, then starts again the next day", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    for (let used = 0; used < browser; used++) expect(await usage.take("messages", "a", "2027-01-01")).toBe(true);
    expect(await usage.take("messages", "a", "2027-01-01")).toBe(false);
    expect(await usage.take("messages", "b", "2027-01-01")).toBe(true);
    expect(await usage.take("messages", "a", "2027-01-02")).toBe(true);
  });

  it("does not call the LLM for new browsers once the total is reached", async () => {
    const usage = exports.UsageLimits.getByName("all-visitors");
    for (let used = 0; used < total; used++) await usage.take("messages", `browser-${used}`);
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      let calls = 0;
      Object.assign(instance, { assistant: { read: async () => calls++ } });
      await instance.sendMessage("to Rome");
      expect(calls).toBe(0);
      expect(instance.state.busy).toBe(false);
      expect(instance.state.messages.at(-1)!.text).toMatch(/daily limit for messages/);
    });
  });
});
