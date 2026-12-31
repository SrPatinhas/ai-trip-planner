import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import type { TripAgent } from "../src/agent/trip-agent";
import { UsageLimits } from "../src/agent/usage-limits";
import { DAILY_LIMITS } from "../src/domain/limits";
import { DEPART, RETURN } from "./dates";

const usage = () => exports.UsageLimits.getByName("all-visitors");
const agentFor = (name: string = crypto.randomUUID()) => getAgentByName(exports.TripAgent, name);
const counted = (who: string) =>
  runInDurableObject(usage(), (_instance, { storage }) =>
    storage.sql.exec("SELECT what, count FROM usage WHERE who = ? AND what = 'messages'", who).toArray(),
  );
const watches = (owner: string) =>
  runInDurableObject(usage(), (_instance, { storage }) =>
    storage.sql.exec("SELECT who FROM watches WHERE owner = ?", owner).toArray(),
  );
const trip = {
  origin: "Lisbon",
  destination: "Rome",
  departOn: DEPART,
  returnOn: RETURN,
  travellers: 2,
  budget: 900,
  needsTransport: false,
};

describe("several conversations in one browser", () => {
  it("share the daily limits, also for what was used before the browser said who it is", async () => {
    const owner = crypto.randomUUID();
    const names = [crypto.randomUUID(), crypto.randomUUID()];
    const [first, second] = await Promise.all(names.map((name) => agentFor(name)));
    await first!.sendMessage("to Rome");
    expect(await counted(names[0]!)).toEqual([{ what: "messages", count: 1 }]);
    await first!.setTimeZone("UTC", true, owner);
    await second!.setTimeZone("UTC", true, owner);
    await second!.sendMessage("to Paris");
    expect(await counted(names[0]!)).toEqual([]);
    expect(await counted(owner)).toEqual([{ what: "messages", count: 2 }]);

    for (let used = 2; used < DAILY_LIMITS.messages.browser; used++) await usage().take("messages", owner);
    expect(await second!.sendMessage("to Porto")).toMatch(/daily limit for messages/);
  });

  it("keep their owner after a restart, and never move to another", async () => {
    const owner = crypto.randomUUID();
    const name = crypto.randomUUID();
    const agent = await agentFor(name);
    await agent.setTimeZone("UTC", true, owner);
    await evictDurableObject(agent);
    const again = await agentFor(name);
    await again.setTimeZone("UTC", true, crypto.randomUUID());
    await again.sendMessage("to Rome");
    expect(await counted(owner)).toEqual([{ what: "messages", count: 1 }]);
    await runInDurableObject(again, (instance: TripAgent) => {
      expect(JSON.stringify(instance.state)).not.toContain(owner);
    });
  });

  it("have one price watch between them", async () => {
    const owner = crypto.randomUUID();
    const request = { target: 100, every: "day", time: "08:00" } as const;
    const [first, second] = await Promise.all([agentFor(), agentFor()]);
    for (const agent of [first, second]) {
      await agent.setTimeZone("UTC", true, owner);
      await agent.updateDetails(trip);
    }
    expect(await first.startWatch(request)).toBeNull();
    expect(await second.startWatch(request)).toMatch(/already watching a price in another trip/);
    expect(await watches(owner)).toHaveLength(1);
    // Replacing its own watch still works.
    expect(await first.startWatch({ ...request, target: 90 })).toBeNull();
    await first.stopWatch();
    expect(await second.startWatch(request)).toBeNull();
    await second.stopWatch();
  });

  it("can watch prices when the browser could not be linked, and end with one watch once it is", async () => {
    const owner = crypto.randomUUID();
    const request = { target: 100, every: "day", time: "08:00" } as const;
    const names = [crypto.randomUUID(), crypto.randomUUID()];
    const [late, linked] = await Promise.all(names.map((name) => agentFor(name)));
    await late!.updateDetails(trip);
    await linked!.updateDetails(trip);
    await linked!.setTimeZone("UTC", true, owner);
    const adopt = vi.spyOn(UsageLimits.prototype, "adopt").mockImplementationOnce(() => {
      throw new Error("no connection");
    });
    await runInDurableObject(late!, async (instance: TripAgent) => {
      await expect(instance.setTimeZone("Europe/Lisbon", true, owner)).rejects.toThrow("no connection");
      expect(instance.state).toMatchObject({ timeZone: "Europe/Lisbon", temporary: false });
    });
    adopt.mockRestore();
    expect(await late!.startWatch(request)).toBeNull();
    expect(await linked!.startWatch(request)).toBeNull();

    await late!.setTimeZone("Europe/Lisbon", true, owner);
    expect(await watches(owner)).toEqual([{ who: names[1] }]);
    expect(await watches(names[0]!)).toEqual([]);
    await runInDurableObject(late!, (instance: TripAgent) => {
      expect(instance.state.watch).toBeNull();
      expect(instance.state.messages.at(-1)!.text).toMatch(/stopped watching the price here/);
    });
    expect(await late!.startWatch(request)).toMatch(/already watching a price in another trip/);
    await linked!.stopWatch();
  });

  it("shares a failed adoption and refunds usage charged before and during the move", async () => {
    const owner = crypto.randomUUID();
    const name = crypto.randomUUID();
    const agent = await agentFor(name);
    const adopt = vi.spyOn(UsageLimits.prototype, "adopt").mockImplementationOnce(() => {
      throw new Error("no connection");
    });
    const day = new Date().toISOString().slice(0, 10);
    try {
      await runInDurableObject(agent, async (instance: TripAgent) => {
        const { mayUse, refund } = instance as unknown as {
          mayUse(what: "messages"): Promise<boolean>;
          refund(what: "messages", day: string): Promise<void>;
        };
        expect(await mayUse.call(instance, "messages")).toBe(true);
        const move = instance.setTimeZone("UTC", true, owner);
        const overlapping = instance.setTimeZone("UTC", true, owner);
        const charged = mayUse.call(instance, "messages");
        const returned = refund.call(instance, "messages", day);
        await expect(Promise.allSettled([move, overlapping])).resolves.toMatchObject([
          { status: "rejected" }, { status: "rejected" },
        ]);
        expect(await charged).toBe(true);
        await returned;
        expect(await counted(name)).toEqual([{ what: "messages", count: 1 }]);
        expect(await counted(owner)).toEqual([]);
        await instance.setTimeZone("UTC", true, owner);
        await refund.call(instance, "messages", day);
        expect(await counted(owner)).toEqual([{ what: "messages", count: 0 }]);
      });
    } finally {
      adopt.mockRestore();
    }
  });

  it("give a unit back to the browser when the move to it stopped halfway", async () => {
    const owner = crypto.randomUUID();
    const request = { target: 100, every: "day", time: "08:00" } as const;
    const name = crypto.randomUUID();
    const [late, linked] = await Promise.all([agentFor(name), agentFor()]);
    for (const agent of [late, linked]) await agent.updateDetails(trip);
    await late.setTimeZone("UTC", true);
    await late.startWatch(request);
    await linked.setTimeZone("UTC", true, owner);
    await linked.startWatch(request);
    await late.sendMessage("to Rome");
    const release = vi.spyOn(UsageLimits.prototype, "releaseWatch").mockImplementationOnce(() => {
      throw new Error("no connection");
    });
    await runInDurableObject(late, async (instance: TripAgent) => {
      await expect(instance.setTimeZone("UTC", true, owner)).rejects.toThrow("no connection");
      release.mockRestore();
      // The counts have moved, so this is where the next one belongs and where it is given back.
      expect(Reflect.get(instance, "owner")).toBe(owner);
    });
    expect(await counted(owner)).toEqual([{ what: "messages", count: 1 }]);
    await evictDurableObject(late);
    const reopened = await agentFor(name);
    await reopened.getPushKey();
    await runInDurableObject(reopened, async (instance: TripAgent) => {
      expect(Reflect.get(instance, "owner")).toBe(owner);
      expect(instance.state.watch).not.toBeNull();
      await instance.setTimeZone("UTC", true, owner);
      expect(instance.state.watch).toBeNull();
    });
    expect(await watches(owner)).toHaveLength(1);
    await linked.stopWatch();
  });

  it("keep the count of a trip that names itself as its owner", async () => {
    const name = crypto.randomUUID();
    const agent = await agentFor(name);
    await agent.sendMessage("to Rome");
    await agent.setTimeZone("UTC", true, name);
    await usage().adopt(name, name);
    expect(await counted(name)).toEqual([{ what: "messages", count: 1 }]);
  });

  it("keep the place of a watch that still runs when another trip asks to delete everything", async () => {
    const owner = crypto.randomUUID();
    const name = crypto.randomUUID();
    const [watching, other] = await Promise.all([agentFor(), agentFor(name)]);
    await watching.setTimeZone("UTC", true, owner);
    await watching.updateDetails(trip);
    await watching.startWatch({ target: 100, every: "day", time: "08:00" });
    await other.setTimeZone("UTC", true, owner);
    const tripId = await runInDurableObject(other, (instance: TripAgent) => instance.state.tripId);
    await other.clearData(tripId, [], true);
    await vi.waitFor(async () => {
      const next = await runInDurableObject(await agentFor(name), (instance: TripAgent) => instance.state.tripId);
      expect(next).not.toBe(tripId);
    });
    expect(await watches(owner)).toHaveLength(1);
    await watching.stopWatch();
    expect(await watches(owner)).toHaveLength(0);
  });

  it("keep the daily count when one is deleted, and lose it when all are", async () => {
    const owner = crypto.randomUUID();
    const name = crypto.randomUUID();
    const [first, second] = await Promise.all([agentFor(name), agentFor()]);
    const tripIds: string[] = [];
    for (const agent of [first, second]) {
      await agent.setTimeZone("UTC", true, owner);
      await agent.sendMessage("to Rome");
      tripIds.push(await runInDurableObject(agent, (instance: TripAgent) => instance.state.tripId));
    }
    await first.clearData(tripIds[0]!);
    // The deletion has finished once a new, empty trip answers under the name.
    await vi.waitFor(async () => {
      const next = await runInDurableObject(await agentFor(name), (instance: TripAgent) => instance.state.tripId);
      expect(next).not.toBe(tripIds[0]);
    });
    expect(await counted(owner)).toEqual([{ what: "messages", count: 2 }]);
    await second.clearData(tripIds[1]!, [], true);
    await vi.waitFor(async () => expect(await counted(owner)).toEqual([]));
  });
});
