import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { itemsToBook } from "../../src/agent/booking-items";
import { itineraryOf, type Step } from "../../src/agent/itinerary";
import { initialTripState, noChoice, type TripState } from "../../src/agent/state";
import { BookedTrip } from "../../src/components/booked-trip";
import { ItineraryCard } from "../../src/components/itinerary";
import { stayKey } from "../../src/domain/stops";
import { momentIn, tripCalendar } from "../../src/lib/calendar";

afterEach(() => vi.restoreAllMocks());

const money = (amount: number) => ({ amount, currency: "EUR" });
const leg = (from: string, to: string, departAt: string, arriveAt: string, more = {}) => ({ from, to, departAt, arriveAt, durationMinutes: 180, stops: 0, ...more });
const flight = {
  id: "A", airline: "Air; A, B", price: money(100), expiresAt: "2026-01-01T00:00:00Z",
  outbound: leg("LIS", "FCO", "2027-05-12T07:00:00", "2027-05-12T11:00:00"), inbound: leg("FCO", "LIS", "2027-05-16T20:00:00", "2027-05-16T22:00:00"),
};
const hotel = (id: string, name: string) => ({ id, name, address: `${name} street 1`, rating: 8, room: "Double room", price: money(200), payAtStay: null, refundable: true, feeFrom: null, country: "IT" });
const chosen = (option: { id: string }, dates: string[]) => ({ ...noChoice, status: "ready", options: [option], selectedId: option.id, searchId: option.id, inputs: JSON.stringify(["", ...dates]) });
const stop = { id: "s1", destination: "Florence", nights: 2, area: null };
const florence = stayKey(stop as never);
const unbooked = {
  ...initialTripState,
  tripId: "trip-1",
  details: { ...initialTripState.details, origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 },
  stops: [stop],
  flights: chosen(flight, []),
  stays: chosen(hotel("r", "Casa Roma"), ["2027-05-12", "2027-05-14"]),
  moreStays: { [florence]: chosen(hotel("f", "Casa Firenze"), ["2027-05-14", "2027-05-16"]) },
} as unknown as TripState;
const experience = (id: string, title: string, from: string, to: string, place = "Rome") => ({
  id, title, description: "", photo: null, minutes: null, price: money(30), rating: null, reviews: 0, freeCancellation: false, categories: [], url: "https://www.viator.com/tours/1", visit: { place, country: "IT", from, to },
});
const trip = {
  ...unbooked,
  booking: { id: "b", running: false, items: itemsToBook(unbooked).map((item, index) => ({ ...item, status: "booked", reference: `CODE${index}` })) },
  added: [experience("x", "Colosseum", "2027-05-13", "2027-05-13"), experience("y", "Wine tour", "2027-05-14", "2027-05-16", "Florence")],
} as unknown as TripState;
const withItem = (index: number, changes: object): TripState => ({ ...trip, booking: { ...trip.booking!, items: trip.booking!.items.map((item, at) => (at === index ? { ...item, ...changes } : item)) } });
const line = (step: Step) => `${step.on.slice(8)} ${step.kind}`;

describe("the itinerary", () => {
  it("puts every booked part on its day, in the order in which it happens", () => {
    const { days, anyDay } = itineraryOf(trip)!;
    expect(days.flatMap(({ steps }) => steps).map(line)).toEqual(["12 flight", "12 check-in", "13 experience", "14 check-out", "14 check-in", "16 check-out", "16 flight"]);
    expect(anyDay.map(({ title }) => title)).toEqual(["Wine tour"]);
  });

  it("is only there when the provider confirmed everything that is chosen", () => {
    expect(itineraryOf(unbooked)).toBeNull();
    for (const status of ["failed", "unknown", "cancelled", "booking"]) expect(itineraryOf(withItem(1, { status }))).toBeNull();
    expect(itineraryOf({ ...trip, booking: { ...trip.booking!, running: true } })).toBeNull();
    // Another offer than the one that was booked.
    expect(itineraryOf(withItem(0, { offerId: "other" }))).toBeNull();
  });

  it("shows the codes, the local times and what the app did not book", () => {
    render(<ItineraryCard trip={trip} itinerary={itineraryOf(trip)!} />);
    const text = screen.getByRole("region", { name: "Itinerary" }).textContent!;
    expect(text).toContain("07:00 Flight from LIS to FCO");
    expect(text).toContain("Confirmation code: CODE2");
    expect(text).toContain("Not booked by this app");
    expect(text).toContain("Travel between the places is not included");
  });
});

describe("the calendar file", () => {
  const file = (changed = trip) => tripCalendar(itineraryOf(changed)!, changed.tripId, new Date("2027-01-01T10:00:00Z"));
  const withLeg = (more: object): TripState => ({ ...trip, flights: { ...trip.flights, options: [{ ...trip.flights.options[0]!, outbound: { ...trip.flights.options[0]!.outbound, ...more } }] } });

  it("has each flight and stay once, as a test booking, without the rest of the trip", () => {
    const text = file();
    expect(text.match(/^SUMMARY:.*/gm)).toEqual([
      "SUMMARY:Flight LIS to FCO\\, Air\\; A\\, B (test booking)",
      "SUMMARY:Casa Roma (test booking)",
      "SUMMARY:Colosseum (not booked by the app)",
      "SUMMARY:Casa Firenze (test booking)",
      "SUMMARY:Flight FCO to LIS\\, Air\\; A\\, B (test booking)",
    ].map((one) => `${one}\r`.trimEnd()));
    expect(text).toContain("DTSTART;VALUE=DATE:20270512\r\nDTEND;VALUE=DATE:20270514");
    expect(text).toContain("UID:out-trip-1@");
  });

  it("keeps a provider's text on its own line, whatever line break it has", () => {
    const named = (name: string) => file({ ...trip, stays: { ...trip.stays, options: [{ ...trip.stays.options[0]!, name }] } });
    for (const end of ["\r", "\n", "\r\n"]) {
      expect(named(`Casa${end}END:VEVENT`).replaceAll("\r\n", "|")).toContain("SUMMARY:Casa\\nEND:VEVENT (test booking)|");
    }
  });

  it("gives a flight its exact moment when both time zones are known, and else the airport's own time", () => {
    expect(file(withLeg({ departZone: "Europe/Lisbon", arriveZone: "Europe/Rome" }))).toContain("DTSTART:20270512T060000Z\r\nDTEND:20270512T090000Z");
    expect(file(withLeg({ departZone: "Not/AZone", arriveZone: "Europe/Rome" }))).toContain("DTSTART:20270512T070000\r\nDURATION:PT180M");
    // It lands earlier by the clock than it leaves.
    expect(file(withLeg({ departZone: "Asia/Tokyo", arriveZone: "America/Los_Angeles", arriveAt: "2027-05-12T00:30:00" }))).toContain("DTSTART:20270511T220000Z\r\nDTEND:20270512T073000Z");
  });

  it("uses the provider duration to identify the repeated departure time", () => {
    const flight = { from: "JFK", to: "ORD", departZone: "America/New_York", arriveZone: "America/Chicago", durationMinutes: 120 };
    expect(file(withLeg({ ...flight, departAt: "2027-11-07T01:30:00", arriveAt: "2027-11-07T02:30:00" }))).toContain("DTSTART:20271107T063000Z\r\nDTEND:20271107T083000Z");
    expect(file(withLeg({ ...flight, departAt: "2027-11-06T01:30:00", arriveAt: "2027-11-06T02:30:00" }))).toContain("DTSTART:20271106T053000Z\r\nDTEND:20271106T073000Z");
  });

  it("keeps local time if duration cannot resolve repeated hours", () => {
    const flight = { departZone: "America/New_York", arriveZone: "America/Chicago", departAt: "2027-11-07T01:15:00", arriveAt: "2027-11-07T01:45:00" };
    for (const durationMinutes of [null, 90, 75]) {
      const text = file(withLeg({ ...flight, durationMinutes }));
      expect(text).toContain("DTSTART:20271107T011500\r\n");
      expect(text).not.toMatch(/^DTEND:20271107T/m);
      if (durationMinutes) expect(text).toContain("DURATION:PT" + durationMinutes + "M");
    }
  });

  it("knows on which side of a clock change a time is", () => {
    expect(momentIn("2027-03-28T00:30:00", "Europe/Lisbon")?.toISOString()).toBe("2027-03-28T00:30:00.000Z");
    expect(momentIn("2027-03-28T03:00:00", "Europe/Lisbon")?.toISOString()).toBe("2027-03-28T02:00:00.000Z");
    expect(momentIn("2027-10-31T12:00:00", "America/New_York")?.toISOString()).toBe("2027-10-31T16:00:00.000Z");
  });

  it("keeps every line within 75 bytes, and a hostile name on its own line", () => {
    const named = { ...trip, stays: { ...trip.stays, options: [{ ...trip.stays.options[0]!, name: `É${"ção ".repeat(40)}\nBEGIN:VALARM` }] } } as TripState;
    const text = file(named);
    for (const one of text.split("\r\n")) expect(new TextEncoder().encode(one).length).toBeLessThanOrEqual(75);
    expect(text.replaceAll("\r\n ", "")).not.toMatch(/^BEGIN:VALARM/m);
    expect(text.split("\r\n").join("")).not.toMatch(/[\r\n]/);
  });
});

describe("the booked trip", () => {
  const show = (onExperiences = () => undefined) => render(<><BookedTrip trip={trip} itinerary={itineraryOf(trip)!} onExperiences={onExperiences} /><ItineraryCard trip={trip} itinerary={itineraryOf(trip)!} /></>);

  it("confirms the test bookings with one total, and opens its parts", async () => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    const onExperiences = vi.fn();
    show(onExperiences);
    const card = within(screen.getByRole("region", { name: "Your trip is booked" }));
    expect(card.getByText(/3 bookings confirmed/).textContent).toContain("Nothing is reserved");
    // 100 + 200 + 200, and two experiences at 30 for each of two travellers.
    expect(card.getByText("€620.00")).toBeTruthy();
    await userEvent.click(card.getByRole("button", { name: "Itinerary" }));
    expect(document.activeElement?.id).toBe("itinerary");
    await userEvent.click(card.getByRole("button", { name: "Experiences" }));
    expect(onExperiences).toHaveBeenCalledOnce();
  });

  it("saves the calendar file and prints a summary that says it is no ticket", async () => {
    const save = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => "blob:trip");
    URL.revokeObjectURL = vi.fn();
    window.print = vi.fn();
    const { unmount } = show();
    await userEvent.click(screen.getByRole("button", { name: "Add to calendar" }));
    expect((save.mock.contexts[0] as HTMLAnchorElement).download).toBe("rome-2027-05-12.ics");
    await userEvent.click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(window.print).toHaveBeenCalledOnce();
    const paper = document.querySelector("body > [data-print]")!.textContent!;
    for (const part of ["Rome, Florence", "no ticket is valid", "CODE0", "CODE1", "CODE2", "Colosseum"]) expect(paper).toContain(part);
    unmount();
    expect(document.querySelector("[data-print]")).toBeNull();
  });
});
