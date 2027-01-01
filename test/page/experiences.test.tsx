import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { itemsToBook } from "../../src/agent/booking-items";
import { initialTripState, noChoice, type TripState } from "../../src/agent/state";
import { Experiences } from "../../src/components/experiences";
import { Stops } from "../../src/components/stops";
import { Summary } from "../../src/components/summary";
import type { ItemStatus } from "../../src/domain/booking";
import { quickActions } from "../../src/lib/quick-actions";

const money = (amount: number) => ({ amount, currency: "EUR" });
const leg = (from: string, to: string, day: string) => ({ from, to, departAt: `${day}T07:00:00`, arriveAt: `${day}T10:00:00`, durationMinutes: 180, stops: 0 });
const flight = { id: "A", airline: "Air A", price: money(100), expiresAt: "2099-01-01T00:00:00Z", outbound: leg("LIS", "FCO", "2027-05-12"), inbound: leg("FCO", "LIS", "2027-05-16") };
const stay = { id: "s", name: "Casa", address: null, rating: null, room: "Double room", price: money(200), payAtStay: null, refundable: true, feeFrom: null, country: "IT" };
const chosen = (option: { id: string }) => ({ ...noChoice, status: "ready", options: [option], selectedId: option.id, searchId: "one", inputs: JSON.stringify(["", "2027-05-12", "2027-05-16"]) });
const visit = { place: "Rome", country: "IT", from: "2027-05-12", to: "2027-05-16" };
const experience = (id: string, changes = {}) => ({
  id, title: `Tour ${id}`, description: "Nice.", photo: null, minutes: { from: 120, to: 120 }, price: money(30), rating: 4.5, reviews: 10,
  freeCancellation: true, categories: ["Outdoors"], url: `https://www.viator.com/tours/${id}?pid=P1&mcid=2`, ...changes,
});
const unbooked = {
  ...initialTripState,
  details: { ...initialTripState.details, origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 },
  flights: chosen(flight),
  stays: chosen(stay),
} as unknown as TripState;
const booked = {
  ...unbooked,
  booking: { id: "b", running: false, items: itemsToBook(unbooked).map((item) => ({ ...item, status: "booked" })) },
  experiences: { ...noChoice, status: "ready", searchId: "two", visit, options: [experience("1"), experience("2", { minutes: null, categories: [], rating: null, reviews: 0, price: money(60) })] },
} as unknown as TripState;
const withAdded = (changes = {}): TripState => ({ ...booked, added: [{ ...experience("1"), visit, ...changes }] }) as unknown as TripState;
const nothing = async () => null;
const actions = { onFind: nothing, onAdd: nothing, onRemove: nothing };
const titles = () => within(screen.getByRole("list", { name: "Experiences" })).getAllByRole("listitem").map((item) => item.getAttribute("aria-label"));

describe("the experiences", () => {
  it("are only offered once everything is booked", () => {
    const { rerender } = render(<Experiences trip={unbooked} {...actions} />);
    expect(screen.queryByRole("button", { name: /Find things to do/ })).toBeNull();
    expect(quickActions(booked)).toContainEqual({ kind: "planner", label: "Find things to do", tab: "experiences" });
    rerender(<Experiences trip={booked} {...actions} />);
    expect(screen.getByRole("button", { name: "Find things to do in Rome" })).toBeTruthy();
    expect(screen.getByText(/Booking on Viator is real and costs money/)).toBeTruthy();
  });

  it("are looked for on the day that the user picks", async () => {
    const onFind = vi.fn(nothing);
    render(<Experiences trip={booked} {...actions} onFind={onFind} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Day" }), "2027-05-14");
    await userEvent.click(screen.getByRole("button", { name: /Find things to do/ }));
    expect(onFind).toHaveBeenCalledWith("stay", "2027-05-14");
  });

  it("say what is not known, and are filtered on the page", async () => {
    const onAdd = vi.fn(nothing);
    render(<Experiences trip={booked} {...actions} onAdd={onAdd} />);
    expect(titles()).toEqual(["Tour 1", "Tour 2"]);
    expect(screen.getByRole("listitem", { name: "Tour 2" }).textContent).toContain("Duration not stated · No reviews yet");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Price for one adult" }), "50");
    expect(titles()).toEqual(["Tour 1"]);
    await userEvent.click(screen.getByRole("button", { name: "Add Tour 1" }));
    expect(onAdd).toHaveBeenCalledWith("1", "two");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Duration" }), "long");
    expect(screen.getByText(/Nothing fits these filters/)).toBeTruthy();
  });

  it("are never called booked, and link to Viator unchanged", async () => {
    const onRemove = vi.fn(nothing);
    render(<Experiences trip={withAdded()} {...actions} onRemove={onRemove} />);
    const item = within(screen.getByRole("list", { name: "Added experiences" }));
    const link = item.getByRole("link", { name: /Book on Viator: Tour 1/ });
    expect(link.getAttribute("href")).toBe("https://www.viator.com/tours/1?pid=P1&mcid=2");
    expect(link.getAttribute("rel")).toContain("sponsored");
    expect(screen.queryByText(/^Booked/)).toBeNull();
    await userEvent.click(item.getByRole("button", { name: "Remove Tour 1" }));
    expect(onRemove).toHaveBeenCalledWith("1");
  });

  it("keeps the disclosure after cancellation and restores focus after the last removal", async () => {
    const cancelled = { ...withAdded({ rating: null }), booking: null };
    const { rerender } = render(<Experiences trip={cancelled} {...actions} />);
    expect(screen.queryByRole("button", { name: /Find things to do/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Book on Viator/ })).toBeTruthy();
    expect(screen.getByText(/Booking on Viator is real and costs money.*earn a commission/)).toBeTruthy();
    expect(screen.getByText(/10 reviews \(rating unavailable\)/)).toBeTruthy();

    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    const remove = screen.getByRole("button", { name: "Remove Tour 1" });
    expect(document.activeElement).toBe(remove);
    await user.keyboard("{Enter}");
    rerender(<Experiences trip={{ ...cancelled, added: [] }} {...actions} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("region", { name: "Experiences" })));
    expect(screen.getByText(/once your flight and every stay are booked/)).toBeTruthy();
  });

  it("count in an estimated total, only while they fit the trip", () => {
    const { rerender } = render(<Summary trip={booked} />);
    expect(screen.getByText("Total").nextSibling!.textContent).toBe("€300.00");
    rerender(<Summary trip={withAdded()} />);
    expect(screen.getByText("Estimated total").nextSibling!.textContent).toBe("€360.00");
    expect(screen.getByText("€540.00 left from your budget")).toBeTruthy();
    const moved = withAdded({ visit: { ...visit, place: "Paris" } });
    rerender(<><Summary trip={moved} /><Experiences trip={moved} {...actions} /></>);
    expect(screen.getByText("Total").nextSibling!.textContent).toBe("€300.00");
    expect(screen.getByText(/no longer goes there on those days/)).toBeTruthy();
  });

  it.each([["IT", null], [null, "IT"]] as const)(
    "keeps matching experiences when the country changes from %s to %s",
    (before, after) => {
      const searchedVisit = { ...visit, country: before };
      const trip = {
        ...withAdded({ visit: searchedVisit }),
        stays: { ...booked.stays, options: [{ ...stay, country: after }] },
        experiences: { ...booked.experiences, visit: searchedVisit },
      };
      render(<><Summary trip={trip} /><Experiences trip={trip} {...actions} /></>);
      expect(screen.getByText("Estimated total").nextSibling!.textContent).toBe("€360.00");
      expect(screen.queryByText(/no longer goes there on those days/)).toBeNull();
      expect(titles()).toEqual(["Tour 1", "Tour 2"]);
    },
  );

  it("excludes saved experiences and search results when only the stop's country changes", () => {
    const trip = { ...withAdded(), stays: { ...booked.stays, options: [{ ...stay, country: "US" }] } };
    render(<><Summary trip={trip} /><Experiences trip={trip} {...actions} /></>);
    expect(screen.getByText("Total").nextSibling!.textContent).toBe("€300.00");
    expect(screen.getByText(/no longer goes there on those days/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Experiences" })).toBeNull();
  });
});

it.each([["unknown", /may be booked.*Settle it/], ["booking", /is being booked/], ["booked", /is booked.*cancel it/]] as [ItemStatus, RegExp][])("a stop with the status %s says what is true about its booking", (status, text) => {
  const stops = [{ id: "a", destination: "Florence", area: "anywhere", nights: 1 }];
  const items = [{ key: "stay-a", kind: "stay", status, title: "Villa", price: money(1) }];
  render(<Stops trip={{ ...unbooked, stops, booking: { id: "b", running: false, items } } as unknown as TripState} onStop={nothing} />);
  expect(screen.getByText(text)).toBeTruthy();
  if (status !== "booked") expect(screen.queryByText(/This stay is booked/)).toBeNull();
});
