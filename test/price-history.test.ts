import { describe, expect, it } from "vitest";
import type { FlightOffer } from "../src/domain/flights";
import { flightQuoteKey, priceChange, stayQuoteKey } from "../src/domain/price-history";
import type { StayOffer } from "../src/domain/stays";

const money = (amount: number, currency = "EUR") => ({ amount, currency });
const leg = (from: string, to: string, day: string) => ({ from, to, departAt: `${day}T08:00:00`, arriveAt: `${day}T11:00:00`, durationMinutes: 180, stops: 0 });
const flight: FlightOffer = {
  id: "one", airline: "Air", price: money(100), outbound: leg("LIS", "FCO", "2027-05-12"), inbound: leg("FCO", "LIS", "2027-05-16"), expiresAt: "2099-01-01T00:00:00Z",
  terms: { bags: { cabin: 1, checked: 0 }, refund: { allowed: false, fee: null }, change: { allowed: true, fee: money(50) } },
};
const stay: StayOffer = { id: "one", name: "Casa", address: "Via 1", rating: 8, room: "Double", price: money(200), payAtStay: money(10), refundable: true, feeFrom: "2027-05-10T10:00:00Z", breakfast: false, country: "IT" };
const nights = { checkIn: "2027-05-12", checkOut: "2027-05-16", travellers: 2 };

describe("the same offer in two searches", () => {
  it("is the same with a new ID, price or rating", () => {
    expect(flightQuoteKey({ ...flight, id: "two", price: money(90), expiresAt: "2098-01-01T00:00:00Z" }, 2)).toBe(flightQuoteKey(flight, 2));
    expect(stayQuoteKey({ ...stay, id: "two", price: money(190), rating: 9 }, nights)).toBe(stayQuoteKey(stay, nights));
  });

  it.each<[string, Partial<FlightOffer>, number?]>([
    ["travellers", {}, 3],
    ["currency", { price: money(100, "GBP") }],
    ["time", { outbound: { ...flight.outbound, departAt: "2027-05-12T09:00:00" } }],
    ["stops", { outbound: { ...flight.outbound, stops: 1 } }],
    ["bags", { terms: { ...flight.terms!, bags: { cabin: 1, checked: 1 } } }],
    ["refund", { terms: { ...flight.terms!, refund: { allowed: true, fee: money(0) } } }],
    ["change fee", { terms: { ...flight.terms!, change: { allowed: true, fee: money(60) } } }],
  ])("is another flight with another %s", (_what, changes, travellers = 2) => {
    const other = flightQuoteKey({ ...flight, ...changes }, travellers);
    expect(other).not.toBeNull();
    expect(other).not.toBe(flightQuoteKey(flight, 2));
  });

  it.each<[string, Partial<StayOffer>, object?]>([
    ["nights", {}, { checkOut: "2027-05-17" }],
    ["travellers", {}, { travellers: 3 }],
    ["room", { room: "Twin" }],
    ["fee paid there", { payAtStay: money(12) }],
    ["breakfast", { breakfast: true }],
    ["cancellation date", { feeFrom: "2027-05-09T10:00:00Z" }],
    ["address", { address: "Via 2" }],
  ])("is another stay with other %s", (_what, changes, other = {}) => {
    const key = stayQuoteKey({ ...stay, ...changes }, { ...nights, ...other });
    expect(key).not.toBeNull();
    expect(key).not.toBe(stayQuoteKey(stay, nights));
  });

  it("is never assumed when the provider leaves out what decides the price", () => {
    const { bags, refund, change } = flight.terms!;
    for (const terms of [undefined, { bags: null, refund, change }, { bags, refund: null, change }, { bags, refund, change: { allowed: true, fee: null } }]) {
      expect(flightQuoteKey({ ...flight, terms }, 2)).toBeNull();
    }
    for (const gap of [{ address: null }, { breakfast: undefined }, { feeFrom: null }]) expect(stayQuoteKey({ ...stay, ...gap }, nights)).toBeNull();
  });
});

it("says how much a price went up or down, and nothing without an earlier one", () => {
  const earlier = (amount: number, currency = "EUR") => [{ price: money(amount, currency), at: "2027-01-01T10:00:00Z" }];
  expect(priceChange({ price: money(1180), earlier: earlier(1240) })).toMatchObject({ difference: money(60), isLower: true });
  expect(priceChange({ price: money(100.3), earlier: earlier(100.1) })).toMatchObject({ difference: money(0.2), isLower: false });
  for (const none of [undefined, [], earlier(100), earlier(120, "GBP")]) expect(priceChange({ price: money(100), earlier: none })).toBeNull();
});
