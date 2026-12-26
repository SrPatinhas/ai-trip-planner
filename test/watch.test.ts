import { exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { getAgentByName } from "agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as webpush from "web-push";
import type { TripAgent } from "../src/agent/trip-agent";
import { DAILY_LIMITS, MAX_WATCHES } from "../src/domain/limits";
import { localDate, nextCheck, type PriceWatch, readDrop } from "../src/domain/watch";
import { SerpApiPrices } from "../src/providers/prices";
import { sendPush, subscriptionSchema } from "../src/providers/push";
import { DEPART, RETURN } from "./dates";

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) => vi.fn(async () => Response.json(body, { status }));

describe("time of the next check", () => {
  const next = (after: string, days?: number) =>
    nextCheck(new Date(after), "08:00", "Europe/Lisbon", days).toISOString();

  it("follows the user's clock through summer time", () => {
    expect(next("2027-01-10T07:00:00Z")).toBe("2027-01-10T08:00:00.000Z");
    expect(next("2027-07-10T06:00:00Z")).toBe("2027-07-10T07:00:00.000Z");
    expect(next("2027-03-27T09:00:00Z")).toBe("2027-03-28T07:00:00.000Z");
    expect(next("2027-10-30T09:00:00Z")).toBe("2027-10-31T08:00:00.000Z");
  });

  it("goes to the next day when the time has passed, or to the next week", () => {
    expect(next("2027-01-10T08:00:00Z")).toBe("2027-01-11T08:00:00.000Z");
    expect(next("2027-01-10T08:00:00Z", 7)).toBe("2027-01-17T08:00:00.000Z");
  });

  it("uses the local date, not the UTC date", () => {
    expect(nextCheck(new Date("2027-01-10T23:30:00Z"), "08:00", "Asia/Tokyo").toISOString()).toBe(
      "2027-01-11T23:00:00.000Z",
    );
  });
});

describe("time of the next check when the clock changes", () => {
  const next = (after: string, time: string) =>
    nextCheck(new Date(after), time, "Europe/Lisbon").toISOString();

  it("finds both moments of an hour that comes twice", () => {
    // On 31 October 2027, 01:30 comes at 00:30 and at 01:30 UTC.
    expect(next("2027-10-31T00:00:00Z", "01:30")).toBe("2027-10-31T00:30:00.000Z");
    expect(next("2027-10-31T00:45:00Z", "01:30")).toBe("2027-10-31T01:30:00.000Z");
    expect(next("2027-10-31T01:45:00Z", "01:30")).toBe("2027-11-01T01:30:00.000Z");
  });

  it("goes on after an hour that is skipped", () => {
    expect(next("2027-03-28T00:00:00Z", "01:30")).toBe("2027-03-28T01:30:00.000Z");
  });

  it("reads the date where the user is", () => {
    expect(localDate(new Date("2027-01-10T23:30:00Z"), "Asia/Tokyo")).toBe("2027-01-11");
    expect(localDate(new Date("2027-01-10T03:00:00Z"), "America/New_York")).toBe("2027-01-09");
  });
});

describe("price drops", () => {
  const watch = (notifiedAt: number | null, dropId = notifiedAt && "first") =>
    ({ target: 100, notifiedAt, dropId }) as PriceWatch;
  const newDrop = expect.stringMatching(/^[0-9a-f-]{36}$/);

  it("reports a drop once, and again only when it falls further or returns", () => {
    expect(readDrop(watch(null), 101)).toEqual({ notify: false, notifiedAt: null, dropId: null });
    expect(readDrop(watch(null), 100)).toEqual({ notify: true, notifiedAt: 100, dropId: newDrop });
    expect(readDrop(watch(100), 100)).toEqual({ notify: false, notifiedAt: 100, dropId: "first" });
    expect(readDrop(watch(100), 90)).toEqual({ notify: true, notifiedAt: 90, dropId: newDrop });
    expect(readDrop(watch(90), 120)).toEqual({ notify: false, notifiedAt: null, dropId: null });
  });
});

describe("SerpApi", () => {
  const query = { from: "LIS", to: "FCO", departOn: DEPART, returnOn: RETURN, checks: 0 };
  const lowest = () => new SerpApiPrices("secret-key").lowest(query);

  it("asks for one traveller in euros and reads the lowest price", async () => {
    const fetch = json({
      best_flights: [{ price: 150 }, {}],
      other_flights: [{ price: 132 }],
      price_insights: { lowest_price: 140, typical_price_range: [120, 200] },
    });
    vi.stubGlobal("fetch", fetch);
    expect(await lowest()).toEqual({ price: { amount: 132, currency: "EUR" }, typical: [120, 200] });
    const url = new URL(String((fetch.mock.calls as unknown[][])[0]![0]));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      departure_id: "LIS",
      arrival_id: "FCO",
      outbound_date: DEPART,
      adults: "1",
      currency: "EUR",
    });
  });

  it.each([
    [401, /refused the key/],
    [429, /used up/],
    [500, /did not answer/],
  ])("explains status %i without showing the key", async (status, message) => {
    vi.stubGlobal("fetch", json({ error: "secret-key" }, status));
    const error = await lowest().catch((caught: Error) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(message);
    expect(`${error} ${(error as Error).cause ?? ""}`).not.toContain("secret-key");
  });

  it("says when there is no price", async () => {
    vi.stubGlobal("fetch", json({ error: "Google Flights hasn't returned any results" }));
    await expect(lowest()).rejects.toThrow(/no price/);
  });
});

describe("notifications", () => {
  it("accepts only the push services of browsers", () => {
    const accepts = (endpoint: string) =>
      subscriptionSchema.safeParse({ endpoint, keys: { p256dh: "a", auth: "b" } }).success;
    expect(accepts("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(accepts("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(accepts("http://fcm.googleapis.com/x")).toBe(false);
    expect(accepts("https://fcm.googleapis.com.example.com/x")).toBe(false);
    expect(accepts("https://localhost/x")).toBe(false);
  });

  it("encrypts the message, and reports a browser that is gone", async () => {
    const vapid = webpush.generateVAPIDKeys();
    const env = {
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
      VAPID_SUBJECT: "mailto:test@example.com",
    };
    // Any P-256 public key works as the browser's key.
    const keys = { p256dh: webpush.generateVAPIDKeys().publicKey, auth: "AAAAAAAAAAAAAAAAAAAAAA" };
    const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys };
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    expect(await sendPush(subscription, { title: "Hi", body: "LIS to FCO" }, env)).toBe("sent");
    const init = fetch.mock.calls[0]![1];
    expect(new Headers(init.headers).get("Authorization")).toMatch(/^vapid t=/);
    expect(new TextDecoder().decode(init.body as Uint8Array<ArrayBuffer>)).not.toContain("FCO");

    vi.stubGlobal("fetch", async () => new Response(null, { status: 410 }));
    expect(await sendPush(subscription, { title: "Hi", body: "x" }, env)).toBe("gone");
  });
});

describe("price watch in a trip", () => {
  const plan = async (test: (agent: TripAgent) => Promise<void>) => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await instance.setTimeZone("Europe/Lisbon", true);
      await instance.updateDetails({
        origin: "Lisbon",
        destination: "Rome",
        departOn: DEPART,
        returnOn: RETURN,
        travellers: 2,
        budget: 900,
        needsTransport: false,
      });
      await test(instance);
      if (!instance.state.cleared) await instance.stopWatch();
    });
  };

  it("starts from the chat, checks on schedule and reports one drop", async () => {
    await plan(async (agent) => {
      await agent.sendMessage("Check every day at 7:30 and tell me if flights drop below €120");
      expect(agent.state.messages.at(-1)!.text).toMatch(/^I'll check flights/);
      expect(agent.state.watch).toMatchObject({
        target: 120,
        every: "day",
        time: "07:30",
        timeZone: "Europe/Lisbon",
        departOn: DEPART,
      });
      expect(await agent.listSchedules()).toHaveLength(1);

      const drops = () => agent.state.messages.filter(({ text }) => text.startsWith("Price drop")).length;
      await agent.checkPrice();
      expect(drops()).toBe(0);
      await agent.checkPrice();
      expect(drops()).toBe(1);
      expect(agent.state.watch!.history.map(({ price }) => price.amount)).toEqual([140, 120]);
      expect(await agent.listSchedules()).toHaveLength(1);
    });
  });

  it("stops the schedule with the watch", async () => {
    await plan(async (agent) => {
      await agent.startWatch({ target: 100, every: "week", time: "08:00" });
      expect(agent.state.watch).not.toBeNull();
      await agent.stopWatch();
      expect(agent.state.watch).toBeNull();
      expect(await agent.listSchedules()).toHaveLength(0);
    });
  });

  it("is refused in a browser that forgets the trip", async () => {
    await plan(async (agent) => {
      await agent.setTimeZone("Europe/Lisbon", false);
      await agent.startWatch({ target: 100, every: "day", time: "08:00" });
      expect(agent.state.watch).toBeNull();
      expect(agent.state.messages.at(-1)!.text).toMatch(/isn't saving data/);
    });
  });

  it("starts only after the browser says that it saves the trip", async () => {
    await plan(async (agent) => {
      const request = { target: 100, every: "day", time: "08:00" } as const;
      agent.setState({ ...agent.state, temporary: null });
      await agent.setTimeZone("Europe/Lisbon");
      await agent.startWatch(request);
      await agent.sendMessage("Check every day at 7:30 and tell me if flights drop below €120");
      expect(agent.state.watch).toBeNull();
      expect(agent.state.messages.at(-1)!.text).toMatch(/don't know whether this browser saves/);

      await agent.setTimeZone("Europe/Lisbon", true);
      await agent.startWatch(request);
      expect(agent.state.watch).not.toBeNull();
      await agent.setTimeZone("Europe/Lisbon", false);
      expect(agent.state.watch).toBeNull();
      expect(await agent.listSchedules()).toHaveLength(0);
    });
  });

  it("is not kept when its first check can't be planned", async () => {
    await plan(async (agent) => {
      vi.spyOn(agent, "schedule").mockRejectedValueOnce(new Error("storage failed"));
      const release = vi.spyOn(agent as unknown as { endWatch: () => Promise<void> }, "endWatch");
      await agent.startWatch({ target: 100, every: "day", time: "08:00" });
      expect(agent.state.watch).toBeNull();
      expect(release).toHaveBeenLastCalledWith(expect.objectContaining({ target: 100 }));
      expect(agent.state.messages.at(-1)!.text).toMatch(/couldn't set up the price checks/);
    });
  });

  it("gets its next check back after a restart lost it, unless it has ended", async () => {
    await plan(async (agent) => {
      const callbacks = async () => (await agent.listSchedules()).map(({ callback }) => callback).sort();
      await agent.startWatch({ target: 100, every: "day", time: "08:00" });
      const watch = agent.state.watch!;
      await agent.onStart();
      expect(await callbacks()).toEqual(["checkPrice"]);

      for (const scheduleId of [watch.scheduleId, null]) {
        await agent.cancelSchedule(agent.state.watch!.scheduleId!);
        agent.setState({ ...agent.state, watch: { ...watch, scheduleId } });
        await agent.onStart();
        await agent.onStart();
        const [repair, ...others] = await agent.listSchedules();
        expect(others).toEqual([]);
        expect(repair).toMatchObject({ callback: "repairWatch", payload: watch.id });
        await agent.cancelSchedule(repair!.id);
        await agent.repairWatch(watch.id);
        expect(await callbacks()).toEqual(["checkPrice"]);
        expect(agent.state.watch!.scheduleId).not.toBe(watch.scheduleId);
      }

      await agent.cancelSchedule(agent.state.watch!.scheduleId!);
      agent.setState({ ...agent.state, watch: { ...watch, scheduleId: null, nextCheckAt: null } });
      await agent.onStart();
      expect(await callbacks()).toEqual([]);
    });
  });

  it("frees a place that a restart left without a watch", async () => {
    await plan(async (agent) => {
      const usage = exports.UsageLimits.getByName("all-visitors");
      const places = () =>
        runInDurableObject(usage, (_usage, ctx) =>
          ctx.storage.sql.exec<{ watch: string }>("SELECT watch FROM watches WHERE who = ?", agent.name).toArray(),
        );
      const { storage } = (agent as unknown as { ctx: DurableObjectState }).ctx;
      // The agent stops after the place is taken and before the trip has the watch.
      await storage.put("reserving-watch", "lost");
      await usage.reserveWatch(agent.name, DEPART, undefined, "lost");
      await agent.onStart();
      await agent.onStart();
      const planned = await agent.listSchedules();
      expect(planned).toMatchObject([{ callback: "repairReservation", payload: "lost" }]);
      await agent.cancelSchedule(planned[0]!.id);
      await agent.repairReservation("lost");
      expect(await places()).toEqual([]);

      await agent.startWatch({ target: 100, every: "day", time: "08:00" });
      expect(await storage.get("reserving-watch")).toBeUndefined();
      await agent.repairReservation("lost");
      expect(await places()).toEqual([{ watch: agent.state.watch!.id }]);
    });
  });

  it("does not let an old check touch the watch that replaced it", async () => {
    await plan(async (agent) => {
      const request = { target: 100, every: "day", time: "08:00" } as const;
      await agent.startWatch(request);
      const old = agent.state.watch!;
      // The old check plans its next one while the user replaces the watch.
      const schedule = agent.schedule.bind(agent) as (...call: unknown[]) => Promise<{ id: string }>;
      let resume = () => {};
      const held = new Promise<void>((resolve) => (resume = resolve));
      const spy = vi.spyOn(agent, "schedule").mockImplementationOnce((async (...call: unknown[]) => {
        await held;
        return schedule(...call);
      }) as unknown as typeof agent.schedule);
      const checking = agent.checkPrice(old.id);
      await vi.waitFor(() => expect(spy).toHaveBeenCalled());
      await agent.startWatch({ ...request, target: 90 });
      resume();
      await checking;

      expect(agent.state.watch).toMatchObject({ target: 90, history: [] });
      const planned = await agent.listSchedules();
      expect(planned.map(({ id }) => id)).toEqual([agent.state.watch!.scheduleId]);
      await agent.checkPrice(old.id);
      expect(agent.state.watch!.history).toEqual([]);
    });
  });

  it("reports a drop once when two checks run together, and keeps both prices", async () => {
    await plan(async (agent) => {
      await agent.startWatch({ target: 500, every: "day", time: "08:00" });
      await Promise.all([agent.checkPrice(), agent.checkPriceNow()]);
      expect(agent.state.watch!.history).toHaveLength(2);
      expect(agent.state.messages.filter(({ text }) => text.startsWith("Price drop"))).toHaveLength(1);
    });
  });

  describe("with notifications on", () => {
    const vapid = webpush.generateVAPIDKeys();
    const keys = { p256dh: webpush.generateVAPIDKeys().publicKey, auth: "AAAAAAAAAAAAAAAAAAAAAA" };
    const address = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys });
    const retries = async (agent: TripAgent) =>
      (await agent.listSchedules()).filter(({ callback }) => callback === "sendNotice");
    const withPush = (test: (agent: TripAgent) => Promise<void>) =>
      plan(async (agent) => {
        const { env } = agent as unknown as { env: Env };
        const settings = {
          VAPID_PUBLIC_KEY: vapid.publicKey,
          VAPID_PRIVATE_KEY: vapid.privateKey,
          VAPID_SUBJECT: "mailto:test@example.com",
        };
        Object.assign(agent, { env: { ...env, ...settings } });
        await agent.savePushSubscription(address("a"));
        await agent.startWatch({ target: 500, every: "day", time: "08:00" });
        // These tests are not about the daily limits, which all of them share.
        vi.spyOn(agent as unknown as { mayUse: () => Promise<boolean> }, "mayUse").mockResolvedValue(true);
        await test(agent);
      });

    it("tries again when the push service fails, as long as the price is news", async () => {
      await withPush(async (agent) => {
        vi.stubGlobal("fetch", json({}, 503));
        await agent.checkPriceNow();
        const [retry] = await retries(agent);
        const drop = retry!.payload as Parameters<TripAgent["sendNotice"]>[0];
        expect(drop).toMatchObject({ attempt: 2, price: 140 });

        const fetch = json({}, 201);
        vi.stubGlobal("fetch", fetch);
        await agent.sendNotice({ ...drop, price: 150 });
        expect(fetch).not.toHaveBeenCalled();
        await agent.sendNotice(drop);
        expect(fetch).toHaveBeenCalledTimes(1);
      });
    });

    it("does not repeat a drop that a later check or a later drop replaced", async () => {
      await withPush(async (agent) => {
        vi.stubGlobal("fetch", json({}, 503));
        await agent.checkPriceNow();
        const [retry] = await retries(agent);
        const drop = retry!.payload as Parameters<TripAgent["sendNotice"]>[0];
        const watch = agent.state.watch!;
        const quiet = json({}, 201);
        vi.stubGlobal("fetch", quiet);

        const higher = { at: "2027-01-01T08:00:00Z", price: { amount: 150, currency: "EUR" } };
        agent.setState({ ...agent.state, watch: { ...watch, history: [...watch.history, higher] } });
        await agent.sendNotice(drop);
        agent.setState({ ...agent.state, watch: { ...watch, dropId: crypto.randomUUID() } });
        await agent.sendNotice(drop);
        expect(quiet).not.toHaveBeenCalled();

        agent.setState({ ...agent.state, watch });
        await agent.sendNotice(drop);
        expect(quiet).toHaveBeenCalledTimes(1);
      });
    });

    it("forgets an address that is gone, but not the one that replaced it", async () => {
      await withPush(async (agent) => {
        const used: string[] = [];
        vi.stubGlobal("fetch", async (url: string) => {
          used.push(url);
          // The browser turns notifications on again while the message is on its way.
          if (url.endsWith("/a")) await agent.savePushSubscription(address("b"));
          return new Response(null, { status: url.endsWith("/a") ? 410 : 201 });
        });
        await agent.checkPriceNow();
        const [again] = await retries(agent);
        await agent.sendNotice(again!.payload as Parameters<TripAgent["sendNotice"]>[0]);
        expect(used.map((url) => url.at(-1))).toEqual(["a", "b"]);

        vi.stubGlobal("fetch", json({}, 410));
        await agent.checkPriceNow();
        const quiet = json({}, 201);
        vi.stubGlobal("fetch", quiet);
        await agent.checkPriceNow();
        expect(quiet).not.toHaveBeenCalled();
      });
    });
  });

  it("gives its place back when the trip is cleared, or keeps the trip's deletion open", async () => {
    let name = "";
    const places = () =>
      runInDurableObject(exports.UsageLimits.getByName("all-visitors"), (_instance, { storage }) =>
        storage.sql.exec("SELECT * FROM watches WHERE who = ?", name).toArray(),
      );
    await plan(async (agent) => {
      name = agent.name;
      await agent.startWatch({ target: 100, every: "day", time: "08:00" });
      expect(await places()).toHaveLength(1);

      const failing = { forget: () => Promise.reject(new Error("limits failed")) };
      const spy = vi.spyOn(agent as unknown as { usage: unknown }, "usage", "get").mockReturnValue(failing);
      await expect(agent.deleteEverything()).rejects.toThrow("limits failed");
      spy.mockRestore();
      expect(agent.state.watch).not.toBeNull();

      await agent.clearData(agent.state.tripId);
    });
    await vi.waitFor(async () => expect(await places()).toHaveLength(0));
  });

  it("needs a trip first", async () => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await instance.startWatch({ target: 100, every: "day", time: "08:00" });
      expect(instance.state.watch).toBeNull();
      expect(instance.state.messages.at(-1)!.text).toMatch(/Tell me the trip first/);
    });
  });

  it("keeps the place of a watch when the one before it ends late", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    for (let n = 0; n < MAX_WATCHES; n++) await usage.reserveWatch(`b${n}`, "2027-05-01", "2027-01-01", "new");
    await usage.releaseWatch("b0", "old");
    expect(await usage.reserveWatch("other", "2027-05-01", "2027-01-01")).toBe(false);
    await usage.releaseWatch("b0", "new");
    expect(await usage.reserveWatch("other", "2027-05-01", "2027-01-01")).toBe(true);
  });

  it("keeps a daily check for every watch, however often people check by hand", async () => {
    const { prices, manualPrices } = DAILY_LIMITS;
    expect(prices.total - manualPrices.total).toBeGreaterThanOrEqual(MAX_WATCHES);
    expect(manualPrices.browser).toBeLessThan(prices.browser);

    await plan(async (agent) => {
      const taken: string[] = [];
      let left = 1;
      const usage = {
        take: async (what: string) => (taken.push(what), what === "prices" || left-- > 0),
        reserveWatch: async () => true,
        releaseWatch: async () => {},
      };
      vi.spyOn(agent as unknown as { usage: unknown }, "usage", "get").mockReturnValue(usage);
      await agent.startWatch({ target: 100, every: "day", time: "08:00" });
      await agent.checkPriceNow();
      await agent.checkPriceNow();
      expect(agent.state.watch!.problem).toMatch(/daily limit for checks with "Check now"/);
      await agent.checkPrice();
      expect(taken).toEqual(["manualPrices", "prices", "manualPrices", "prices"]);
      expect(agent.state.watch).toMatchObject({ problem: null, history: [{}, {}] });
    });
  });

  it("limits how many watches run at once", async () => {
    const usage = exports.UsageLimits.getByName(crypto.randomUUID());
    for (let n = 0; n < MAX_WATCHES; n++) {
      expect(await usage.reserveWatch(`b${n}`, "2027-05-01", "2027-01-01")).toBe(true);
    }
    expect(await usage.reserveWatch("new", "2027-05-01", "2027-01-01")).toBe(false);
    expect(await usage.reserveWatch("b0", "2027-06-01", "2027-01-01")).toBe(true);
    // The other places are free again after their trips start.
    expect(await usage.reserveWatch("new", "2027-06-01", "2027-05-02")).toBe(true);
  });
});
