import { type Party, partySchema } from "../domain/travellers";

const KEY = "trip-planner:party";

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
