const DATABASE = "trip-planner";
const STORE = "browser";
const KEY = "id";
const TRIP = "trip";
const PUSH_OWNER = "push-owner";

export interface BrowserId {
  id: string;
  /** False when the browser refused to save the ID, so that a refresh loses the trip. */
  saved: boolean;
}

/**
 * A random ID that names this browser's agent. Anyone who has it can open the trip.
 *
 * It is kept in IndexedDB, not localStorage, because the browser runs write
 * transactions one at a time across tabs. Two tabs that open together
 * therefore always get the same ID.
 */
export async function getBrowserId(): Promise<BrowserId> {
  try {
    const id = await withStore(async (store) => {
      const saved: unknown = await settled(store.get(KEY));
      if (typeof saved === "string") return saved;
      const id = crypto.randomUUID();
      store.add(id, KEY);
      return id;
    });
    return { id, saved: true };
  } catch (error) {
    console.warn("This browser could not save its ID", error);
    return { id: crypto.randomUUID(), saved: false };
  }
}

/**
 * Notes which trip the saved ID opens. A new trip can start under the same ID
 * before the tab that cleared the old one has cleaned up. Returns false when
 * the ID is no longer saved, so that a refresh would lose this trip.
 */
export const keepTrip = (id: string, tripId: string): Promise<boolean> =>
  withStore(async (store) => {
    if ((await settled<unknown>(store.get(KEY))) !== id) return false;
    store.put(tripId, TRIP);
    return true;
  });

/**
 * Deletes what this browser keeps about one trip. If another tab has already
 * started a new trip, its ID is left alone. Throws when something is left
 * behind. It is safe to call again.
 */
export async function clearBrowserData(id: string, tripId: string): Promise<void> {
  const failures: unknown[] = [];
  const clearLocalStorage = () => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("trip-planner:")) localStorage.removeItem(key);
      }
    } catch (error) {
      failures.push(error);
    }
  };

  try {
    await withStore(async (store) => {
      const current: unknown = await settled(store.get(KEY));
      if (current !== undefined && current !== id) return;
      const trip: unknown = await settled(store.get(TRIP));
      // The traveller details may be from the old trip, so they go in any case.
      clearLocalStorage();
      if (trip !== undefined && trip !== tripId) return;
      store.delete(KEY);
      store.delete(TRIP);
    });
  } catch (error) {
    failures.push(error);
    clearLocalStorage();
  }
  if (failures.length > 0) throw new AggregateError(failures, "Could not clear this browser");
}

/**
 * Notes that a trip gets this browser's notifications. Returns false, and
 * changes nothing, when this browser has left that trip, so that a request
 * that is still running can't take them from the next one.
 */
export const claimPush = (tripId: string): Promise<boolean> =>
  withStore(async (store) => {
    if ((await settled<unknown>(store.get(TRIP))) !== tripId) return false;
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
