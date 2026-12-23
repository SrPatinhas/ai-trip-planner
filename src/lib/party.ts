import { type Party, partySchema } from "../domain/travellers";

const KEY = "trip-planner:party";

/** Traveller details live only in this browser. They leave it when the user approves an item. */
export function loadParty(storage: Storage = localStorage): Party | null {
  try {
    return partySchema.parse(JSON.parse(storage.getItem(KEY) ?? "null"));
  } catch {
    return null;
  }
}

export function saveParty(party: Party, storage: Storage = localStorage): void {
  storage.setItem(KEY, JSON.stringify(party));
}
