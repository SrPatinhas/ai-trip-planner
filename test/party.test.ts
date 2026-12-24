import { describe, expect, it } from "vitest";
import type { Party } from "../src/domain/travellers";
import { loadParty, saveParty } from "../src/lib/party";

const party: Party = {
  travellers: [{ title: "ms", givenName: "Testa", familyName: "Traveller", gender: "f", bornOn: "1990-01-01" }],
  email: "test@example.com",
  phone: "+351210000000",
};

describe("traveller details in the browser", () => {
  it("survives a browser without storage", () => {
    // This runtime has no localStorage, like a browser that blocks site data.
    expect(loadParty()).toBeNull();
    expect(saveParty(party)).toBe(false);
  });

  it("says when the storage is full", () => {
    const full = {
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    } as unknown as Storage;
    expect(saveParty(party, full)).toBe(false);
  });

  it("reads what it saved", () => {
    const kept = new Map<string, string>();
    const storage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    } as unknown as Storage;
    expect(saveParty(party, storage)).toBe(true);
    expect(loadParty(storage)).toEqual(party);
  });
});
