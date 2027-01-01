import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { OptionCards } from "../../src/components/chat/option-cards";
import { DateOptions } from "../../src/components/date-options";
import { FlightOptions } from "../../src/components/flight-options";
import { Picture } from "../../src/components/picture";
import { StayOptions } from "../../src/components/stay-options";
import { TripOverview } from "../../src/components/trip-overview";

const money = (amount: number) => ({ amount, currency: "EUR" });
const leg = (durationMinutes: number) => ({ from: "LIS", to: "FCO", departAt: "2027-05-12T08:00:00", arriveAt: "2027-05-12T11:00:00", durationMinutes, stops: 0 });
const flight = (id: string, airline: string, amount: number, minutes: number, more = {}) =>
  ({ id, airline, price: money(amount), outbound: leg(minutes), inbound: leg(minutes), expiresAt: "2099-01-01T00:00:00Z", ...more });
const terms = { bags: { cabin: 1, checked: 1 }, refund: { allowed: false, fee: null }, change: { allowed: true, fee: money(50) } };
const stay = { id: "s1", name: "Casa", address: "Via 1, Rome", rating: 8.5, room: "Studio", price: money(200), payAtStay: money(10), refundable: true, feeFrom: "2027-05-10T10:00:00.000Z", photo: "https://static.cupid.travel/1.jpg" };
const list = { ...initialTripState.flights, status: "ready", searchId: "x", inputs: null };
const trip = {
  ...initialTripState,
  details: { ...initialTripState.details, travellers: 2 },
  flights: { ...list, options: [flight("f1", "Slow Air", 101, 300, { terms, logo: "https://assets.duffel.com/a.svg" }), flight("f2", "Fast Air", 200.01, 150)] },
  stays: { ...list, options: [stay, { ...stay, id: "s2", name: "Bare", rating: null, photo: null, refundable: false }] },
} as unknown as TripState;
const nothing = async () => null;
const planner = { waiting: true, onSelect: nothing, onSearch: nothing, onView: nothing };

describe("the flights", () => {
  it("show what the airline states, and say what it doesn't", () => {
    const { container } = render(<FlightOptions trip={trip} {...planner} />);
    const [first, second] = screen.getAllByRole("radio").map((radio) => radio.closest("label")!.textContent);
    expect(first).toContain("1 cabin bag and 1 checked bag each · Before departure: changes for €50.00, no refunds");
    expect(first).toContain("€50.50 each");
    expect(second).toContain("Bags not stated · Before departure: changes not stated, refunds not stated");
    expect(second).toContain("about €100.01 each");
    const logo = container.querySelector("img")!;
    expect(logo.getAttribute("referrerpolicy")).toBe("no-referrer");
    fireEvent.error(logo);
    expect(container.querySelector("img")).toBeNull();
  });

  it("show the day of arrival in the comparison too", async () => {
    const [first] = trip.flights.options;
    const overnight = { ...first!, outbound: { ...first!.outbound, departAt: "2027-05-12T23:00:00", arriveAt: "2027-05-13T03:00:00" } };
    render(<FlightOptions trip={{ ...trip, flights: { ...trip.flights, options: [overnight, overnight] } }} {...planner} />);
    await userEvent.click(screen.getByRole("button", { name: "Compare side by side" }));
    expect(screen.getByRole("row", { name: /^Out/ }).textContent).toContain("03:00 (Thu, 13 May 2027)");
  });

  it("are sorted and filtered by the trip, not by each screen", async () => {
    const onView = vi.fn(nothing);
    const sorted = { ...trip, views: { ...trip.views, flights: { sort: "fastest", only: ["direct"] } } };
    render(<FlightOptions trip={sorted} {...planner} onView={onView} />);
    expect(screen.getAllByRole("radio")[0]!.closest("label")!.textContent).toContain("Fast Air");
    expect(screen.getByRole("button", { name: "Direct" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Checked bag" }));
    expect(onView).toHaveBeenLastCalledWith("flights", { sort: "fastest", only: ["direct", "bag"] });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sort by" }), "Recommended");
    expect(onView).toHaveBeenLastCalledWith("flights", { sort: "recommended", only: ["direct"] });
  });

  it("can be compared side by side under the same numbers", async () => {
    render(<FlightOptions trip={trip} {...planner} />);
    await userEvent.click(screen.getByRole("button", { name: "Compare side by side" }));
    const table = within(screen.getByRole("region", { name: "Flights, compared" }));
    expect(table.getAllByRole("columnheader").map(({ textContent }) => textContent)).toEqual(["1. Slow Air", "2. Fast Air"]);
    expect(table.getByRole("row", { name: /^Bags/ }).textContent).toBe("Bags1 cabin bag and 1 checked bag eachBags not stated");
  });

  it("say when the filters leave out the trip's own flight, or all of them", async () => {
    const view = (only: string[], selectedId: string | null) =>
      ({ ...trip, flights: { ...trip.flights, selectedId }, views: { ...trip.views, flights: { sort: "cheapest", only } } }) as TripState;
    const { rerender } = render(<FlightOptions trip={view(["bag"], "f2")} {...planner} />);
    expect(screen.getByText(/^Your trip has Fast Air/)).toBeTruthy();
    rerender(<FlightOptions trip={view(["refundable"], null)} {...planner} />);
    expect(screen.getByText(/^No flights fit these filters/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose this option" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("does not choose a marked flight that a filter took away", async () => {
    const onSelect = vi.fn(nothing);
    const { rerender } = render(<FlightOptions trip={trip} {...planner} onSelect={onSelect} />);
    await userEvent.click(screen.getAllByRole("radio")[1]!);
    rerender(<FlightOptions trip={{ ...trip, views: { ...trip.views, flights: { sort: "cheapest", only: ["bag"] } } }} {...planner} onSelect={onSelect} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose this option" }));
    expect(onSelect).not.toHaveBeenCalled();
  });
});

it("tries a photo again before it says that there is none", () => {
  vi.useFakeTimers();
  try {
    render(<Picture src="https://static.cupid.travel/1.jpg" alt="Casa" fallback={<p>No photo</p>} />);
    for (const wait of [1_000, 3_000]) {
      fireEvent.error(screen.getByRole("img"));
      expect(screen.getByText("No photo")).toBeTruthy();
      act(() => void vi.advanceTimersByTime(wait));
      expect(screen.queryByText("No photo")).toBeNull();
    }
    fireEvent.error(screen.getByRole("img"));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("No photo")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  [20, "USD", "€100.00 + US$10.00 each"],
  [100, "JPY", "€100.00 + JP¥50 each"],
  [101, "JPY", "about €100.00 + JP¥51 each"],
])("shares fees of %i %s without converting them", (amount, currency, expected) => {
  const abroad = { ...stay, payAtStay: { amount, currency } };
  render(<StayOptions trip={{ ...trip, stays: { ...trip.stays, options: [abroad] } } as TripState} {...planner} />);
  expect(within(screen.getByRole("radio").closest("label")!).getByText(expected, { exact: true })).toBeTruthy();
});

it("counts the nights at the stay and not the one on the plane", () => {
  const [first] = trip.flights.options;
  const landed = { ...first!, outbound: { ...first!.outbound, arriveAt: "2027-05-13T03:00:00" } };
  const details = { ...trip.details, destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16" };
  const overnight = { ...trip, details, flights: { ...trip.flights, options: [landed], selectedId: "f1" } };
  const { unmount } = render(<TripOverview trip={overnight} />);
  expect(screen.getByText("3 nights")).toBeTruthy();
  unmount();
  render(<DateOptions trip={{ ...overnight, alternatives: [{ id: "b", letter: "B", departOn: "2027-05-19", returnOn: "2027-05-23", flights: trip.flights, transport: trip.transport, stays: trip.stays }] } as TripState} onAdd={nothing} onChoose={nothing} onPrice={nothing} onRemove={nothing} onTake={nothing} />);
  expect(within(screen.getByRole("listitem", { name: "Option A" })).getByText("3 nights")).toBeTruthy();
});

describe("the stays", () => {
  it("show their photo, terms and the cost together with the flight", () => {
    render(<StayOptions trip={{ ...trip, flights: { ...trip.flights, selectedId: "f1" } }} {...planner} />);
    const [first, second] = screen.getAllByRole("radio").map((radio) => radio.closest("label")!);
    expect(within(first!).getByRole("img", { name: "Photo of Casa" })).toBeTruthy();
    expect(first!.textContent).toContain("Free to cancel until Mon, 10 May 2027, 10:00 GMT");
    expect(first!.textContent).toContain("€311.00 with your flight");
    expect(second!.textContent).toContain("No photo");
    expect(second!.textContent).toContain("Not refundable");
  });

  it("have the same controls below the chat", () => {
    render(<OptionCards trip={trip} list="stays" onChoose={nothing} onDetails={() => {}} onView={nothing} next={{ current: null }} />);
    expect(screen.getByRole("group", { name: "Sort and filter the stays" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Breakfast" })).toBeTruthy();
  });
});
