const KEY = "trip-planner:browser-id";

/** A random ID that names this browser's agent. Anyone who has it can open the trip. */
export function getBrowserId(storage: Storage = localStorage): string {
  const saved = storage.getItem(KEY);
  if (saved) return saved;
  const id = crypto.randomUUID();
  storage.setItem(KEY, id);
  return id;
}

/** Deletes everything this app keeps in the browser. */
export function clearBrowserData(storage: Storage = localStorage): void {
  for (const key of Object.keys(storage)) {
    if (key.startsWith("trip-planner:")) storage.removeItem(key);
  }
}
