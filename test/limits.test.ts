import { evictDurableObject, runInDurableObject } from "cloudflare:test";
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

  it("forgets a browser but not what it used of the total", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    await usage.take("messages", "a", "2027-01-01");
    await usage.forget("a");
    const rows = await runInDurableObject(usage, (_instance, { storage }) => ({
      browsers: storage.sql.exec("SELECT who FROM usage").toArray(),
      totals: storage.sql.exec("SELECT count FROM totals").toArray(),
    }));
    expect(rows).toEqual({ browsers: [], totals: [{ count: 1 }] });
  });

  it("keeps the totals away from a browser that calls itself everyone", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    for (let used = 0; used < total; used++) await usage.take("messages", `browser-${used}`, "2027-01-01");
    await usage.forget("everyone");
    expect(await usage.take("messages", "new", "2027-01-01")).toBe(false);
  });

  it("takes over the totals that an older version stored", async () => {
    const name = crypto.randomUUID();
    const usage = exports.UsageLimits.getByName(name);
    await runInDurableObject(usage, (_instance, { storage }) =>
      storage.sql.exec("INSERT INTO usage VALUES ('2027-01-01', 'messages', 'everyone', ?)", total),
    );
    await evictDurableObject(usage);
    expect(await exports.UsageLimits.getByName(name).take("messages", "new", "2027-01-01")).toBe(false);
  });

  it("adds what the older version counted during a rollback", async () => {
    const name = crypto.randomUUID();
    const usage = exports.UsageLimits.getByName(name);
    await usage.take("messages", "a", "2027-01-01");
    await runInDurableObject(usage, (_instance, { storage }) =>
      storage.sql.exec("INSERT INTO usage VALUES ('2027-01-01', 'messages', 'everyone', ?)", total - 1),
    );
    await evictDurableObject(usage);
    expect(await exports.UsageLimits.getByName(name).take("messages", "new", "2027-01-01")).toBe(false);
  });

  it("does not call the LLM for new browsers once the total is reached", async () => {
    const usage = exports.UsageLimits.getByName("all-visitors");
    for (let used = 0; used < total; used++) await usage.take("messages", `browser-${used}`);
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      let calls = 0;
      Object.assign(instance, { assistant: { read: async () => calls++ } });
      const before = instance.state;
      expect(await instance.sendMessage("to Rome")).toMatch(/daily limit for messages/);
      expect(calls).toBe(0);
      expect(instance.state).toEqual(before);
    });
  });
});
