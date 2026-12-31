import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { itemsToBook } from "../../src/agent/booking-items";
import { initialTripState, noChoice, type TripState } from "../../src/agent/state";
import { BookingPanel } from "../../src/components/booking-panel";
import { OptionCards } from "../../src/components/chat/option-cards";
import { StayOptions } from "../../src/components/stay-options";
import { Stops } from "../../src/components/stops";
import { Summary } from "../../src/components/summary";
import { quickActions } from "../../src/lib/quick-actions";
import { stageOf } from "../../src/lib/stage";

const money = (amount: number) => ({ amount, currency: "EUR" });
const stay = (id: string, amount: number, country = "IT") => ({ id, name: "Casa", address: null, rating: null, room: "Room", price: money(amount), payAtStay: money(5), refundable: false, country });
const leg = (from: string, to: string, day: string) => ({ from, to, departAt: `${day}T07:00:00`, arriveAt: `${day}T10:00:00`, durationMinutes: 180, stops: 0 });
const flight = { id: "f", airline: "Demo Air", price: money(100), outbound: leg("LIS", "FCO", "2027-05-12"), inbound: leg("FCO", "LIS", "2027-05-16"), expiresAt: "2099-01-01T00:00:00Z" };
const found = (options: object[], selectedId: string | null, dates: string[]) => ({ ...noChoice, status: "ready", options, selectedId, searchId: `search ${dates[0]}`, inputs: JSON.stringify(["", ...dates]) });
const trip = {
  ...initialTripState,
  details: { ...initialTripState.details, origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 1, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 },
  stops: [{ id: "b1", destination: "Florence", area: "anywhere", nights: 1 }],
  flights: found([flight], "f", []),
  // Both cities have an offer with this ID.
  stays: found([stay("s", 200)], "s", ["2027-05-12", "2027-05-15"]),
  moreStays: { "stay-b1": found([stay("s", 80)], null, ["2027-05-15", "2027-05-16"]) },
} as unknown as TripState;
const chosen = { ...trip, moreStays: { "stay-b1": { ...trip.moreStays["stay-b1"]!, selectedId: "s" } } };
const nothing = async () => null;

describe("the places to stay at", () => {
  it("show their nights, and can be added, changed and removed", async () => {
    const onStop = vi.fn(nothing);
    render(<Stops trip={trip} onStop={onStop} />);
    expect(screen.getByText("1. Rome").parentElement!.textContent).toContain("3 nights");
    const florence = within(screen.getByRole("listitem", { name: "Florence" }));
    expect(florence.getByText(/1 night/)).toBeTruthy();
    expect(screen.getByText(/Travel between the places is not included/)).toBeTruthy();

    await userEvent.click(florence.getByRole("button", { name: "Change Florence" }));
    await userEvent.clear(florence.getByLabelText("Nights"));
    await userEvent.type(florence.getByLabelText("Nights"), "2");
    await userEvent.click(florence.getByRole("button", { name: "Save Florence" }));
    expect(onStop).toHaveBeenLastCalledWith({ action: "set", destination: "Florence", nights: 2, area: "anywhere" });
    expect(florence.queryByLabelText("Nights")).toBeNull();
    await userEvent.click(florence.getByRole("button", { name: "Remove Florence" }));
    expect(onStop).toHaveBeenLastCalledWith({ action: "remove", destination: "Florence" });

    await userEvent.type(screen.getByLabelText("Then stay in"), "Siena");
    const add = screen.getByRole("button", { name: "Add this place" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    await userEvent.type(screen.getByLabelText("Nights there"), "1");
    await userEvent.click(add);
    expect(onStop).toHaveBeenLastCalledWith({ action: "set", destination: "Siena", nights: 1 });
    expect((screen.getByLabelText("Then stay in") as HTMLInputElement).value).toBe("");
  });

  it("say when their nights don't fit", () => {
    render(<Stops trip={{ ...trip, stops: [{ ...trip.stops[0]!, nights: 4 }] }} onStop={nothing} />);
    expect(screen.getByText("No nights left")).toBeTruthy();
    expect(screen.getByText(/leaves none for Rome/)).toBeTruthy();
  });
});

describe("the stays of several places", () => {
  it("have a list each, with the country and the cost of the whole trip so far", () => {
    const actions = { waiting: true, onSelect: nothing, onSearch: nothing, onView: nothing };
    render(<><StayOptions trip={trip} {...actions} /><StayOptions trip={trip} stay="stay-b1" {...actions} /></>);
    const [rome, florence] = ["Rome", "Florence"].map((city) => screen.getByRole("region", { name: `Places to stay in ${city}, Italy` }));
    expect(rome!.textContent).toContain("for 3 nights");
    expect(florence!.textContent).toContain("for 1 night");
    expect(florence!.textContent).toContain("€390.00 with your flight and 1 other stay");
    // The same ID is marked in Rome only.
    expect(within(rome!).getByRole<HTMLInputElement>("radio").checked).toBe(true);
    expect(within(florence!).getByRole<HTMLInputElement>("radio").checked).toBe(false);
  });

  it("name a country only when all of them are in it", () => {
    const near = { ...trip, moreStays: { "stay-b1": { ...trip.moreStays["stay-b1"]!, options: [stay("a", 80, "AT"), stay("b", 90, "SK")] } } } as unknown as TripState;
    render(<StayOptions trip={near} stay="stay-b1" waiting onSelect={nothing} onSearch={nothing} onView={nothing} />);
    expect(screen.getByRole("region", { name: "Places to stay in Florence" })).toBeTruthy();
  });

  it("are chosen one after the other in the chat", async () => {
    const onChoose = vi.fn(nothing);
    render(<OptionCards trip={trip} list="stays" onChoose={onChoose} onDetails={() => {}} onView={nothing} next={{ current: null }} />);
    expect(screen.getByRole("region", { name: "Places to stay in Florence, Italy to choose from" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Choose option 1, Casa" }));
    expect(onChoose).toHaveBeenCalledWith("stays", "s", "search 2027-05-15");
    expect(stageOf(trip)).toEqual({ tab: "stays", action: "Choose a place to stay" });
    expect(stageOf(chosen)).toEqual({ tab: "overview", action: "Go to booking" });
    const failed = { ...trip, moreStays: { "stay-b1": { ...noChoice, status: "failed" as const } } };
    expect(quickActions(failed).map(({ label }) => label)).toEqual(["Search stays again"]);
  });

  it("all count in the summary, each with its place", () => {
    render(<Summary trip={chosen} />);
    expect(screen.getAllByRole("row").map(({ textContent }) => textContent)).toEqual([
      "LIS to FCO and back, Demo Air€100.00",
      "Casa, Rome€200.00", "Taxes and fees paid at Casa, Rome€5.00",
      "Casa, Florence€80.00", "Taxes and fees paid at Casa, Florence€5.00",
      "Total€390.00",
    ]);
  });

  it("can't be booked before every place has one, and each shows its own status", () => {
    const panel = { saved: true, online: true, onStart: nothing, onApprove: nothing, onDecline: nothing, onCancel: nothing, onNotBooked: nothing };
    const { rerender } = render(<BookingPanel trip={trip} {...panel} />);
    expect(screen.queryByRole("button", { name: "Book this trip" })).toBeNull();
    const booking = {
      id: "b",
      running: false,
      items: itemsToBook(chosen).map((item) => ({ ...item, status: item.key === "stay-b1" ? "failed" as const : "booked" as const, approvalId: item.key! })),
    };
    rerender(<BookingPanel trip={{ ...chosen, booking }} {...panel} />);
    expect(screen.getByRole("listitem", { name: "Casa, Rome: Booked (test)" })).toBeTruthy();
    expect(screen.getByRole("listitem", { name: "Casa, Florence: Not booked" })).toBeTruthy();
    // One stay is still missing, so the rest can be booked.
    expect(screen.getByRole("button", { name: "Book this trip" })).toBeTruthy();
  });
});
