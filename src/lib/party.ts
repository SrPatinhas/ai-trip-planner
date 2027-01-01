import { type Party, partySchema } from "../domain/travellers";

const KEY = "trip-planner:party";
const CLEARED = "trip-planner:party-cleared";

/** Traveller details live only in this browser. They leave it when the user approves an item. */
export function loadParty(storage?: Storage): Party | null {
  try {
    // A browser that blocks site data throws as soon as localStorage is read.
    return partySchema.parse(JSON.parse((storage ?? localStorage).getItem(KEY) ?? "null"));
  } catch {
    return null;
  }
}

/** Returns false when the browser did not keep the details, so that a refresh loses them. */
export function saveParty(party: Party, storage?: Storage): boolean {
  try {
    (storage ?? localStorage).setItem(KEY, JSON.stringify(party));
    return true;
  } catch {
    return false;
  }
}

/** Clears the details and tells panels already open in this tab. */
export function clearParty(): void {
  try {
    localStorage.removeItem(KEY);
  } finally {
    window.dispatchEvent(new Event(CLEARED));
  }
}

/** Watches for removal in this tab or another one. */
export function onPartyCleared(callback: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (event.key === KEY || event.key === null) && event.newValue === null) callback();
  };
  window.addEventListener(CLEARED, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CLEARED, callback);
    window.removeEventListener("storage", onStorage);
  };
}
