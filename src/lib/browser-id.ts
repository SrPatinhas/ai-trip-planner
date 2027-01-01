import { clearParty } from "./party";

const DATABASE = "trip-planner";
const STORE = "browser";
/** The conversation that was opened last. Versions with one trip per browser kept only this one. */
const OPEN = "id";
const OWNER = "owner";
const CONVERSATIONS = "conversations";
const PUSH_OWNER = "push-owner";

/** Each one is an agent that a page can connect to. Deleting them all has to stay quick. */
export const MAX_CONVERSATIONS = 20;
export const MAX_NAME_LENGTH = 60;

/** What the list shows, so that it doesn't have to connect to every trip. */
export interface Conversation {
  /** Names the agent. Anyone who has it can open the trip, so it never goes in an address. */
  id: string;
  /** Tells the trip from a later one under the same ID. Missing until the trip was opened. */
  tripId?: string;
  destination: string | null;
  /** For its flag. Lists from before there were flags don't have it. */
  country?: string | null;
  departOn: string | null;
  returnOn: string | null;
  lastMessageId: string | null;
  /** When something last happened, or null for a conversation that nobody has used. */
  usedAt: number | null;
  /** The trip this replacement can be rolled back to, until someone else opens the replacement. */
  rollbackFor?: string;
  /** What the user calls it. Without one, it has the name of the destination. */
  name?: string;
  /** Kept above the others. */
  pinned?: boolean;
  /** How far the trip is. Lists from before these were shown don't have them. */
  hasFlight?: boolean;
  hasStay?: boolean;
  hasExperiences?: boolean;
  isBooked?: boolean;
}

export type TripMarks = Pick<Conversation, "hasFlight" | "hasStay" | "hasExperiences" | "isBooked">;
export type ConversationSummary = Pick<Conversation, "destination" | "country" | "departOn" | "returnOn" | "lastMessageId"> & TripMarks;

/** A change of these counts as use. The others can be looked up, or filled in, long after something happened. */
const USE: readonly (keyof ConversationSummary)[] = ["destination", "departOn", "returnOn", "lastMessageId"];

export interface Browser {
  /** Shared by all conversations, for the daily limits. */
  owner: string;
  /** The pinned ones, then the others, each with the latest first. */
  conversations: Conversation[];
  openId: string;
  /** False when the browser refused to save anything, so that a refresh loses the trip. */
  saved: boolean;
}

const newConversation = (id: string = crypto.randomUUID()): Conversation => ({
  id,
  destination: null,
  country: null,
  departOn: null,
  returnOn: null,
  lastMessageId: null,
  usedAt: null,
});

const latestFirst = (list: Conversation[]) =>
  list.toSorted((a, b) => (b.usedAt ?? Number.MAX_VALUE) - (a.usedAt ?? Number.MAX_VALUE));

const pinnedFirst = (list: Conversation[]) =>
  latestFirst(list).sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false));

/** Adopting a replacement protects it from rollback without counting as use. */
function adoptConversation(list: Conversation[], open: Conversation): Conversation[] {
  if (open.rollbackFor === undefined) return list;
  const adopted = { ...open };
  delete adopted.rollbackFor;
  return list.map((conversation) => conversation === open ? adopted : conversation);
}

/**
 * The conversations of this browser, with at least one in them.
 *
 * They are kept in IndexedDB, not localStorage, because the browser runs write
 * transactions one at a time across tabs. Two tabs that open together
 * therefore always get the same first conversation.
 */
export async function openBrowser({ adoptOpen = false }: { adoptOpen?: boolean } = {}): Promise<Browser> {
  try {
    const browser = await withStore(async (store) => {
      const { list, openId } = await readConversations(store);
      const savedOwner: unknown = await settled(store.get(OWNER));
      const owner = typeof savedOwner === "string" ? savedOwner : crypto.randomUUID();
      const open = list.find(({ id }) => id === openId) ?? list[0] ?? newConversation();
      if (list.length === 0) list.push(open);
      const conversations = adoptOpen ? adoptConversation(list, open) : list;
      store.put(owner, OWNER);
      store.put(conversations, CONVERSATIONS);
      store.put(open.id, OPEN);
      return { owner, conversations: pinnedFirst(conversations), openId: open.id };
    });
    return { ...browser, saved: true };
  } catch (error) {
    console.warn("This browser could not save its conversations", error);
    const conversation = newConversation();
    return { owner: crypto.randomUUID(), conversations: [conversation], openId: conversation.id, saved: false };
  }
}

/**
 * Opens a new conversation, or one that nobody has used yet. Returns its ID, or
 * undefined when the list is full. `replacing` names one that is about to be
 * deleted, so that the new one always fits.
 */
export async function startConversation(replacing?: string): Promise<string | undefined> {
  return (await chooseConversation(replacing)).id;
}

/** Starts a replacement and tells the deletion dialog if it owns the new conversation. */
export const startReplacement = (replacing: string) => chooseConversation(replacing);

async function chooseConversation(replacing?: string) {
  let created = false;
  const id = await change((list) => {
    const unused = list.find(({ id, usedAt }) => usedAt === null && id !== replacing);
    if (unused) return { list: adoptConversation(list, unused), openId: unused.id };
    if (list.length >= MAX_CONVERSATIONS && !replacing) return { list };
    const conversation = newConversation();
    if (replacing) conversation.rollbackFor = replacing;
    created = true;
    return { list: [...list, conversation], openId: conversation.id };
  });
  return { id, created };
}

/**
 * Takes back a replacement when the deletion failed, the list is over its
 * limit, and nobody has adopted or used the replacement. Returns the trip to reopen.
 */
export const undoReplacement = (kept: string, replacement: string): Promise<string | undefined> =>
  change((list) => {
    if (list.length <= MAX_CONVERSATIONS || !list.some(({ id }) => id === kept)) return { list };
    const extra = list.find(({ id, usedAt, rollbackFor }) => id === replacement && usedAt === null && rollbackFor === kept);
    return extra ? { list: list.filter((conversation) => conversation !== extra), openId: kept } : { list };
  });

/** Remembers which conversation to open after a refresh. */
export async function rememberOpen(id: string): Promise<void> {
  await change((list) => {
    const open = list.find((conversation) => conversation.id === id);
    return open ? { list: adoptConversation(list, open), openId: id } : { list };
  });
}

/** Keeps a conversation above the others, or no longer. */
export async function pinConversation(id: string, pinned: boolean): Promise<void> {
  await change((list) => ({ list: list.map((conversation) => (conversation.id === id ? { ...conversation, pinned } : conversation)) }));
}

/** Gives a conversation a name. An empty one brings back the name of the destination. */
export async function renameConversation(id: string, name: string): Promise<void> {
  const next = name.trim().slice(0, MAX_NAME_LENGTH) || undefined;
  await change((list) => ({ list: list.map((conversation) => (conversation.id === id ? { ...conversation, name: next } : conversation)) }));
}

/** Updates what the list shows. A new message or another trip counts as use, but not a flag that was looked up. */
export async function describeConversation(id: string, summary: ConversationSummary, used: boolean): Promise<void> {
  await change((list) => ({
    list: list.map((conversation) => {
      if (conversation.id !== id) return conversation;
      const keys = Object.keys(summary) as (keyof ConversationSummary)[];
      const same = keys.every((key) => conversation[key] === summary[key]);
      const isUse = used && USE.some((key) => conversation[key] !== summary[key]);
      return same ? conversation : { ...conversation, ...summary, usedAt: isUse ? Date.now() : conversation.usedAt };
    }),
  }));
}

/**
 * Notes which trip a saved ID opens. A new trip can start under the same ID
 * before the tab that deleted the old one has cleaned up. Returns false when
 * the ID is no longer saved, so that a refresh would lose this trip.
 */
export const keepTrip = (id: string, tripId: string): Promise<boolean> =>
  withStore(async (store) => {
    const { list } = await readConversations(store);
    if (!list.some((conversation) => conversation.id === id)) return false;
    store.put(
      list.map((conversation) => (conversation.id === id ? { ...conversation, tripId } : conversation)),
      CONVERSATIONS,
    );
    return true;
  });

/**
 * Deletes what this browser keeps about one trip. If another tab has already
 * started a new trip under its ID, that one is left alone. The traveller
 * details stay while there are other trips, because those use them too. Throws
 * when something is left behind. It is safe to call again.
 */
export async function forgetTrip(id: string, tripId: string): Promise<void> {
  let last = true;
  try {
    await change((list, openId) => {
      const rest = list.filter((conversation) => {
        const isOther = conversation.tripId !== undefined && conversation.tripId !== tripId;
        return conversation.id !== id || isOther;
      });
      // A chat that nobody has used yet is no trip, also when it is already open.
      last = rest.every(({ usedAt }) => usedAt === null);
      const removedOpen = openId === id && rest.length < list.length;
      return { list: rest, openId: removedOpen ? latestFirst(rest)[0]?.id : undefined };
    });
  } finally {
    // Also when the list can't be read, because the details are the most private part.
    if (last) clearParty();
  }
}

/**
 * Deletes everything that this browser keeps for the app, once its trips are
 * gone. Returns false, and deletes nothing, when there is a trip left, such as
 * one that another tab started in the meantime: without its ID, nobody could
 * delete it from the server. A conversation that was never opened has no trip.
 * Throws when something is left behind.
 */
export async function forgetEverything(): Promise<boolean> {
  try {
    const cleared = await withStore(async (store) => {
      const { list } = await readConversations(store);
      if (list.some(({ tripId }) => tripId !== undefined)) return false;
      store.clear();
      return true;
    });
    if (!cleared) return false;
  } catch (error) {
    // The traveller details are the most private part, so they go anyway.
    forgetPreferences();
    throw error;
  }
  forgetPreferences();
  tellOtherTabs();
  return true;
}

/** Deletes the traveller details and settings. It also works in a browser that can't save trips. */
export function forgetPreferences(): void {
  clearParty();
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith("trip-planner:")) localStorage.removeItem(key);
  }
}

const CHANGED = "trip-planner:conversations";

/** Calls back when the list changes in this tab or in another one. */
export function onConversationsChange(callback: () => void): () => void {
  const channel = new BroadcastChannel(CHANGED);
  channel.onmessage = callback;
  return () => channel.close();
}

function tellOtherTabs(): void {
  // A channel also reaches the other channels of its own page.
  const channel = new BroadcastChannel(CHANGED);
  channel.postMessage(null);
  channel.close();
}

/** Changes the list in one transaction and returns `openId`. Without it, the open conversation stays the same. */
async function change(
  action: (list: Conversation[], savedOpenId: string | undefined) => { list: Conversation[]; openId?: string },
): Promise<string | undefined> {
  const chosen = await withStore(async (store) => {
    const before = await readConversations(store);
    const { list, openId } = action(before.list, before.openId);
    store.put(list, CONVERSATIONS);
    if (openId) store.put(openId, OPEN);
    else if (list.length === 0) store.delete(OPEN);
    return openId;
  });
  tellOtherTabs();
  return chosen;
}

/** The saved list and open ID. A trip from a version without a list becomes its first entry. */
async function readConversations(store: IDBObjectStore): Promise<{ list: Conversation[]; openId: string | undefined }> {
  const saved: unknown = await settled(store.get(CONVERSATIONS));
  const list = Array.isArray(saved) ? (saved as Conversation[]) : [];
  const last: unknown = await settled(store.get(OPEN));
  const openId = typeof last === "string" ? last : undefined;
  if (openId !== undefined && !list.some(({ id }) => id === openId)) list.push(newConversation(openId));
  return { list, openId };
}

/**
 * Notes that a trip gets this browser's notifications. Returns false, and
 * changes nothing, when this browser has left that trip, so that a request
 * that is still running can't take them from the next one.
 */
export const claimPush = (tripId: string): Promise<boolean> =>
  withStore(async (store) => {
    const { list } = await readConversations(store);
    if (!list.some((conversation) => conversation.tripId === tripId)) return false;
    store.put(tripId, PUSH_OWNER);
    return true;
  });
export const releasePush = (): Promise<void> => withStore(async (store) => void store.delete(PUSH_OWNER));
export const getPushOwner = (): Promise<unknown> => withStore((store) => settled(store.get(PUSH_OWNER)));

/** Runs an action in one write transaction and waits until its changes are saved. */
async function withStore<Result>(
  action: (store: IDBObjectStore) => Promise<Result>,
): Promise<Result> {
  const opening = indexedDB.open(DATABASE);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const database = await settled(opening);
  try {
    const transaction = database.transaction(STORE, "readwrite");
    const saved = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const [result] = await Promise.all([action(transaction.objectStore(STORE)), saved]);
    return result;
  } finally {
    database.close();
  }
}

function settled<Result>(request: IDBRequest<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
