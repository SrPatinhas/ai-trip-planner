const DATABASE = "trip-planner";
const STORE = "browser";
const KEY = "id";

/**
 * A random ID that names this browser's agent. Anyone who has it can open the trip.
 *
 * It is kept in IndexedDB, not localStorage, because the browser runs write
 * transactions one at a time across tabs. Two tabs that open together
 * therefore always get the same ID.
 */
export async function getBrowserId(): Promise<string> {
  try {
    return await withStore(async (store) => {
      const saved: unknown = await settled(store.get(KEY));
      if (typeof saved === "string") return saved;
      const id = crypto.randomUUID();
      store.add(id, KEY);
      return id;
    });
  } catch (error) {
    console.warn("This browser does not store data, so the trip lasts until the page closes", error);
    return crypto.randomUUID();
  }
}

/** Deletes everything this app keeps in the browser. */
export async function clearBrowserData(): Promise<void> {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("trip-planner:")) localStorage.removeItem(key);
    }
    await withStore(async (store) => {
      store.clear();
    });
  } catch (error) {
    console.warn("This browser does not store data, so there is nothing to clear", error);
  }
}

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
