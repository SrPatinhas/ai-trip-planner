import { describe, expect, it } from "vitest";
import {
  emptyDetails,
  isStreetAddress,
  mergeDetails,
  missingForFlights,
  missingForStay,
  outdatedBy,
  type TripDetails,
  withoutInventedPrices,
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

  it("does not save personal details in a place", () => {
    for (const place of ["ana@example.com", "Rome, +351 912 345 678", "Rome, born 03/05/85"]) {
      const { details, problems } = mergeDetails(trip, { destination: place, travellers: 3 }, today);
      expect(details).toEqual({ ...trip, travellers: 3 });
      expect(problems).toEqual(["I didn't save a place that had personal details in it."]);
    }
  });

  it("reports a place that is not text and still saves the rest", () => {
    const destination = Object.create(null) as string;
    const { details, problems } = mergeDetails(trip, { destination, travellers: 3 }, today);
    expect(details).toEqual({ ...trip, travellers: 3 });
    expect(problems).toEqual(["I didn't recognise where you're going."]);
  });

  it("asks again for a saved departure that is no longer ahead", () => {
    for (const now of ["2027-05-12", "2027-05-13"]) {
      const { details, problems } = mergeDetails(trip, { travellers: 3 }, now);
      expect(details).toMatchObject({ departOn: null, travellers: 3 });
      expect(problems).toEqual(["The departure date has to be after today."]);
    }
    expect(mergeDetails(trip, {}, "2027-05-11").details).toEqual(trip);
    expect(mergeDetails(trip, {}, "2027-05-13", true)).toEqual({ details: trip, problems: [] });
  });

  it("clears the return date when the trip moves past it", () => {
    const { details } = mergeDetails(trip, { departOn: "2027-06-01" }, today);
    expect(details).toMatchObject({ departOn: "2027-06-01", returnOn: null });
  });
});

describe("isStreetAddress", () => {
  it.each(["Rua Augusta 12", "221B Baker Street", "12 Main Street, Dublin", "Hauptstraße 5", "Chiado, 1200-109"])(
    "refuses %s",
    (place) => expect(isStreetAddress(place)).toBe(true),
  );
  it.each(["Rossio", "Oxford Street", "Lisboa Oriente station", "Terminal 2", "King's Cross"])("allows %s", (place) =>
    expect(isStreetAddress(place)).toBe(false),
  );

  it("saves the rest of the message without the address", () => {
    const { details, problems } = mergeDetails(emptyDetails, { transportFrom: "Rua Augusta 12", travellers: 2 }, today);
    expect(details).toMatchObject({ transportFrom: null, travellers: 2 });
    expect(problems.join()).toMatch(/area or station/);
  });
});

describe("withoutInventedPrices", () => {
  it("drops a place that could state a price, unless the user wrote it", () => {
    const changes = { origin: "Three Rivers", destination: "Rome from €49", budget: 900 };
    expect(withoutInventedPrices(changes, "from three rivers to Rome, €900")).toEqual({
      changes: { origin: "Three Rivers", budget: 900 },
      problems: ["I didn't recognise where you're going."],
    });
    expect(withoutInventedPrices({ destination: "Lisbon" }, "Lisboa")).toEqual({
      changes: { destination: "Lisbon" },
      problems: [],
    });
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
    [{ origin: "Porto" }, { flights: true, transport: true, stays: false }],
    [{ departOn: "2027-05-11" }, { flights: true, transport: true, stays: true }],
    [{ budget: 1000 }, { flights: false, transport: false, stays: false }],
  ])("repeats only the searches affected by %o", (change, expected) => {
    expect(outdatedBy(trip, { ...trip, ...change })).toEqual(expected);
  });
});
