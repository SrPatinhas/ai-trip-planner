import { describe, expect, it } from "vitest";
import {
  emptyDetails,
  mergeDetails,
  missingForFlights,
  missingForStay,
  outdatedBy,
  type TripDetails,
} from "../src/domain/trip";

const today = "2027-03-01";
const trip: TripDetails = {
  ...emptyDetails,
  origin: "Lisbon",
  destination: "Rome",
  departOn: "2027-05-12",
  returnOn: "2027-05-16",
  travellers: 2,
  budget: 900,
};

describe("mergeDetails", () => {
  it("adds valid details and keeps the rest", () => {
    const { details, problems } = mergeDetails(trip, { travellers: 3, origin: null }, today);
    expect(details).toEqual({ ...trip, travellers: 3 });
    expect(problems).toEqual([]);
  });

  it.each([
    ["a past departure", { departOn: "2027-02-01" }, "departOn", null],
    ["a return before the departure", { returnOn: "2027-05-10" }, "returnOn", null],
    ["a date that does not exist", { departOn: "2027-02-30" }, "departOn", "2027-05-12"],
    ["too many travellers", { travellers: 40 }, "travellers", 2],
    ["half a traveller", { travellers: 1.5 }, "travellers", 2],
    ["a negative budget", { budget: -5 }, "budget", 900],
    ["the same place twice", { destination: "lisbon" }, "destination", null],
    ["the wrong type", { origin: { city: "Porto" } }, "origin", "Lisbon"],
  ] as const)("refuses %s", (_name, changes, field, expected) => {
    const { details, problems } = mergeDetails(trip, changes, today);
    expect(details[field]).toBe(expected);
    expect(problems).toHaveLength(1);
  });

  it("clears the return date when the trip moves past it", () => {
    const { details } = mergeDetails(trip, { departOn: "2027-06-01" }, today);
    expect(details).toMatchObject({ departOn: "2027-06-01", returnOn: null });
  });
});

describe("missing details", () => {
  it("asks for the basics and transport before flights", () => {
    expect(missingForFlights(emptyDetails)).toBe("destination");
    expect(missingForFlights({ ...trip, budget: null })).toBe("budget");
    expect(missingForFlights(trip)).toBe("needsTransport");
    expect(missingForFlights({ ...trip, needsTransport: false })).toBeNull();
    expect(missingForFlights({ ...trip, needsTransport: true })).toBe("transportFrom");
  });

  it("asks for the kind of stay, then the area and price", () => {
    expect(missingForStay(trip)).toBe("stayType");
    expect(missingForStay({ ...trip, stayType: "hostel", stayArea: "anywhere" })).toBe("nightlyBudget");
  });
});

describe("outdatedBy", () => {
  it.each([
    [{ travellers: 3 }, { flights: true, transport: true, stays: true }],
    [{ stayType: "hotel" as const }, { flights: false, transport: false, stays: true }],
    [{ needsTransport: true }, { flights: false, transport: true, stays: false }],
    [{ budget: 1000 }, { flights: false, transport: false, stays: false }],
  ])("repeats only the searches affected by %o", (change, expected) => {
    expect(outdatedBy(trip, { ...trip, ...change })).toEqual(expected);
  });
});
