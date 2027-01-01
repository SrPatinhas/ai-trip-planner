import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimPush,
  describeConversation,
  forgetEverything,
  forgetTrip,
  keepTrip,
  MAX_CONVERSATIONS,
  openBrowser,
  pinConversation,
  rememberOpen,
  startConversation,
  startReplacement,
  undoReplacement,
} from "../../src/lib/browser-id";

const PARTY = "trip-planner:party";
const summary = (destination: string, lastMessageId = "m1") => ({
  destination,
  departOn: null,
  returnOn: null,
  lastMessageId,
});
/** Starts a conversation and uses it, so that the next one is new too. */
const use = async (destination: string) => {
  await startConversation();
  const { openId } = await openBrowser();
  await describeConversation(openId, summary(destination), true);
  await keepTrip(openId, `trip-${destination}`);
  return openId;
};
/** Writes what an older version saved. */
const saveOld = (values: Record<string, string>) =>
  new Promise<void>((resolve) => {
    const opening = indexedDB.open("trip-planner");
    opening.onupgradeneeded = () => {
      const store = opening.result.createObjectStore("browser");
      for (const [key, value] of Object.entries(values)) store.put(value, key);
    };
    opening.onsuccess = () => {
      opening.result.close();
      resolve();
    };
  });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("the conversations of a browser", () => {
  it("starts with one, and two tabs get the same", async () => {
    const [one, two] = await Promise.all([openBrowser(), openBrowser()]);
    expect(one).toEqual(two);
    expect(one.conversations).toHaveLength(1);
    expect(one.owner).not.toBe(one.openId);
  });

  it("keeps the trip of a version with one trip per browser", async () => {
    await saveOld({ id: "old-id", trip: "old-trip" });
    const { conversations, openId } = await openBrowser();
    expect(openId).toBe("old-id");
    expect(conversations.map(({ id }) => id)).toEqual(["old-id"]);
    await startConversation();
    expect((await openBrowser()).conversations.map(({ id }) => id)).toEqual(["old-id"]);
    await describeConversation("old-id", summary("Rome"), true);
    await startConversation();
    const next = await openBrowser();
    expect(next.conversations).toHaveLength(2);
    expect(next.openId).not.toBe("old-id");
  });

  it("opens the unused conversation again instead of piling up empty ones", async () => {
    const rome = await use("Rome");
    await startConversation();
    const { openId } = await openBrowser();
    await rememberOpen(rome);
    expect(await startConversation()).toBe(openId);
    const after = await openBrowser();
    expect(after.openId).toBe(openId);
    expect(after.conversations).toHaveLength(2);
  });

  it("makes room for a new one in place of one that is deleted, also at the limit", async () => {
    let last = "";
    for (let count = 0; count < MAX_CONVERSATIONS; count++) last = await use("Rome");
    expect(await startConversation()).toBeUndefined();
    const started = await startConversation(last);
    expect(started).toBeTruthy();
    expect(started).not.toBe(last);
  });

  it.each(["new chat", "page load"])("keeps an unused replacement adopted by another tab via %s", async (entry) => {
    let kept = "";
    for (let n = 0; n < MAX_CONVERSATIONS; n++) kept = await use(`Place ${n}`);
    const { id: replacement } = await startReplacement(kept);
    const adopted = entry === "new chat" ? await startConversation() : (await openBrowser({ adoptOpen: true })).openId;
    expect(adopted).toBe(replacement);
    expect(await undoReplacement(kept, replacement!)).toBeUndefined();
    const after = await openBrowser();
    expect(after.openId).toBe(replacement);
    expect(after.conversations).toContainEqual(expect.objectContaining({ id: replacement, usedAt: null }));
  });

  it("stops at the limit", async () => {
    for (let n = 0; n < MAX_CONVERSATIONS; n++) await use(`Place ${n}`);
    await startConversation();
    expect(await startConversation()).toBeUndefined();
    expect((await openBrowser()).conversations).toHaveLength(MAX_CONVERSATIONS);
  });

  it("does not count a flag that was looked up later as use", async () => {
    const rome = await use("Rome");
    await new Promise((resolve) => setTimeout(resolve, 2));
    const paris = await use("Paris");
    await describeConversation(rome, { ...summary("Rome"), country: "IT" }, true);
    const { conversations } = await openBrowser();
    expect(conversations.map(({ id }) => id)).toEqual([paris, rome]);
    expect(conversations[1]!.country).toBe("IT");
  });

  it("puts the latest used first, and opening one is not use", async () => {
    const rome = await use("Rome");
    await new Promise((resolve) => setTimeout(resolve, 2));
    const paris = await use("Paris");
    await rememberOpen(rome);
    await describeConversation(rome, summary("Rome"), true);
    expect((await openBrowser()).conversations.map(({ id }) => id)).toEqual([paris, rome]);
    await new Promise((resolve) => setTimeout(resolve, 2));
    await describeConversation(rome, summary("Rome", "m2"), true);
    expect((await openBrowser()).conversations.map(({ id }) => id)).toEqual([rome, paris]);
  });

  it("keeps pinned ones on top, also after the others are used", async () => {
    let now = 1;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now++);
    const rome = await use("Rome");
    await use("Paris");
    await pinConversation(rome, true);
    const oslo = await use("Oslo");
    const list = async () => (await openBrowser()).conversations.map(({ destination }) => destination);
    expect(await list()).toEqual(["Rome", "Oslo", "Paris"]);
    await pinConversation(rome, false);
    expect((await list())[2]).toBe("Rome");
    expect((await openBrowser()).openId).toBe(oslo);
    clock.mockRestore();
  });

  it("does not count as use what an older list did not have", async () => {
    let now = 1;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now++);
    const rome = await use("Rome");
    await use("Paris");
    await describeConversation(rome, { ...summary("Rome"), hasFlight: true, isBooked: false }, true);
    const { conversations } = await openBrowser();
    expect(conversations.map(({ destination }) => destination)).toEqual(["Paris", "Rome"]);
    expect(conversations[1]!.hasFlight).toBe(true);
    clock.mockRestore();
  });

  it("does not bring a deleted conversation back when it is opened or described late", async () => {
    const rome = await use("Rome");
    const paris = await use("Paris");
    await forgetTrip(rome, "trip-Rome");
    await rememberOpen(rome);
    await describeConversation(rome, summary("Rome", "m2"), true);
    expect((await openBrowser()).conversations.map(({ id }) => id)).toEqual([paris]);
    expect(await keepTrip(rome, "trip-Rome")).toBe(false);
    expect(await claimPush("trip-Rome")).toBe(false);
    expect(await claimPush("trip-Paris")).toBe(true);
  });
});

describe("deleting", () => {
  it("keeps the saved open chat until that chat is deleted", async () => {
    await use("Rome");
    await use("Paris");
    await use("Oslo");
    const { conversations: [latest, open, other] } = await openBrowser();
    await rememberOpen(open!.id);

    await forgetTrip(other!.id, other!.tripId!);
    expect((await openBrowser()).openId).toBe(open!.id);

    await forgetTrip(open!.id, open!.tripId!);
    expect((await openBrowser()).openId).toBe(latest!.id);
  });

  it("keeps the traveller details and the limits' owner until the last trip goes", async () => {
    const rome = await use("Rome");
    const paris = await use("Paris");
    const { owner } = await openBrowser();
    localStorage.setItem(PARTY, "{}");
    await forgetTrip(rome, "trip-Rome");
    expect(localStorage.getItem(PARTY)).toBe("{}");
    await forgetTrip(paris, "trip-Paris");
    expect(localStorage.getItem(PARTY)).toBeNull();
    expect((await openBrowser()).owner).toBe(owner);
  });

  it("leaves a new trip alone that started under the same ID", async () => {
    const rome = await use("Rome");
    await keepTrip(rome, "newer-trip");
    await forgetTrip(rome, "trip-Rome");
    expect((await openBrowser()).conversations.map(({ id }) => id)).toEqual([rome]);
  });

  it("deletes everything, and only what belongs to the app", async () => {
    const rome = await use("Rome");
    const { owner } = await openBrowser();
    localStorage.setItem("trip-planner:name", "Test");
    localStorage.setItem("other", "stays");
    await forgetTrip(rome, "trip-Rome");
    // Another tab does this as soon as the list is empty.
    await openBrowser();
    expect(await forgetEverything()).toBe(true);
    expect(Object.keys(localStorage)).toEqual(["other"]);
    const next = await openBrowser();
    expect(next.owner).not.toBe(owner);
    expect(next.conversations.map(({ id }) => id)).not.toContain(rome);
  });
});

it("deletes nothing while there is a trip that another tab started", async () => {
  const rome = await use("Rome");
  localStorage.setItem("trip-planner:name", "Test");
  expect(await forgetEverything()).toBe(false);
  expect((await openBrowser()).conversations.map(({ id }) => id)).toContain(rome);
  expect(localStorage.getItem("trip-planner:name")).toBe("Test");
});

it("still works for this visit when the browser saves nothing", async () => {
  globalThis.indexedDB = { open: () => { throw new Error("blocked"); } } as unknown as IDBFactory;
  const { saved, conversations, openId } = await openBrowser();
  expect(saved).toBe(false);
  expect(conversations[0]!.id).toBe(openId);
});
