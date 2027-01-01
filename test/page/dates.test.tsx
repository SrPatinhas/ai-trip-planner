import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { type DateOption, initialTripState, noChoice, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { AddDates, DateOptions } from "../../src/components/date-options";
import { Flag } from "../../src/components/flag";
import { AppShell } from "../../src/components/layout/app-shell";
import { TripOverview } from "../../src/components/trip-overview";

const money = (amount: number) => ({ amount, currency: "EUR" });
const found = (departOn: string, flight: number, stay: number) => ({
  transport: noChoice,
  flights: { ...noChoice, status: "ready", searchId: "f", options: [{ id: "f", price: money(flight), outbound: { arriveAt: `${departOn}T10:00:00` }, expiresAt: "2099-01-01T00:00:00Z" }] },
  stays: { ...noChoice, status: "ready", searchId: "s", options: [{ id: "s", price: money(stay), payAtStay: null }] },
});
const option = { id: "b", letter: "B", departOn: "2027-05-19", returnOn: "2027-05-23", ...found("2027-05-19", 90, 200) } as unknown as DateOption;
const photo = { url: "https://thumb.wikimedia.org/rome.jpg", author: "Jo", license: "CC BY 4.0", page: "https://commons.wikimedia.org/x" };
const trip = {
  ...initialTripState,
  details: { ...initialTripState.details, destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 2 },
  place: { name: "Rome", country: "IT", photo },
  ...found("2027-05-12", 100, 200),
  alternatives: [option],
} as unknown as TripState;

const actions = () => ({ onAdd: vi.fn(async () => null), onChoose: vi.fn(async () => null), onPrice: vi.fn(async () => null), onRemove: vi.fn(async () => null), onTake: vi.fn(async () => null) });
const card = (letter: string) => within(screen.getByRole("listitem", { name: `Option ${letter}` }));

describe("the date options", () => {
  it("compares them, and says which totals are estimates", async () => {
    const calls = actions();
    render(<DateOptions trip={trip} {...calls} />);
    expect(card("A").getByText("Your trip")).toBeTruthy();
    expect(card("A").getByText("Estimated total").nextSibling!.textContent).toBe("€300.00");
    expect(card("A").queryByRole("button")).toBeNull();
    expect(card("B").getByText("Lowest total")).toBeTruthy();
    await userEvent.click(card("B").getByRole("button", { name: "Choose option B" }));
    expect(calls.onChoose).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("shows fees in another currency with the stays, as the total does", () => {
    const abroad = { ...option.stays, options: [{ ...option.stays.options[0]!, payAtStay: { amount: 10, currency: "USD" } }] };
    render(<DateOptions trip={{ ...trip, stays: abroad }} {...actions()} />);
    expect(card("A").getByText("Stay").nextSibling!.textContent).toBe("from €200.00 + US$10.00");
  });

  it("adds dates, and keeps what was typed when that is refused", async () => {
    const calls = { ...actions(), onAdd: vi.fn(async (): Promise<string | null> => "Option A already has those dates.") };
    render(<><DateOptions trip={{ ...trip, alternatives: [] }} {...calls} /><AddDates trip={{ ...trip, alternatives: [] }} onAdd={calls.onAdd} /></>);
    await userEvent.click(screen.getByRole("button", { name: "One week earlier" }));
    expect(calls.onAdd).toHaveBeenLastCalledWith({ action: "shift", days: -7 });
    const field = screen.getByLabelText<HTMLInputElement>("Other departure");
    await userEvent.type(field, "2027-06-01");
    await userEvent.type(screen.getByLabelText("Other return"), "2027-06-05");
    await userEvent.click(screen.getByRole("button", { name: "Add these dates" }));
    expect(calls.onAdd).toHaveBeenLastCalledWith({ action: "add", departOn: "2027-06-01", returnOn: "2027-06-05" });
    expect(field.value).toBe("2027-06-01");
    calls.onAdd.mockResolvedValue(null);
    await userEvent.click(screen.getByRole("button", { name: "Add these dates" }));
    expect(field.value).toBe("");
  });

  it("offers to check prices that are missing", async () => {
    const calls = actions();
    render(<DateOptions trip={{ ...trip, alternatives: [{ ...option, flights: noChoice, stays: noChoice }] }} {...calls} />);
    expect(card("B").getAllByText("Not checked yet")).toHaveLength(2);
    await userEvent.click(card("B").getByRole("button", { name: "Check prices of option B" }));
    expect(calls.onPrice).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("offers no search that can't find anything", () => {
    // The kind of stay is not known yet, so there is nothing to look for.
    render(<DateOptions trip={{ ...trip, alternatives: [{ ...option, stays: noChoice }] }} {...actions()} />);
    expect(card("B").queryByRole("button", { name: /Check prices/ })).toBeNull();
  });

  it("can only be looked at once something is booked", () => {
    const booking = { id: "x", running: false, items: [{ kind: "flight", status: "booked" }] } as never;
    render(<DateOptions trip={{ ...trip, booking }} {...actions()} />);
    expect(card("B").getByText("Estimated total")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});

it("says that a price has expired while the page stays open", () => {
  vi.useFakeTimers({ now: Date.parse("2027-01-01T00:00:00Z") });
  try {
    const soon = { ...option.flights, options: [{ ...option.flights.options[0]!, expiresAt: "2027-01-01T00:10:00Z" }] };
    render(<DateOptions trip={{ ...trip, alternatives: [{ ...option, flights: soon }] }} {...actions()} />);
    expect(card("B").getByText("Lowest total")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(11 * 60_000));
    expect(card("B").queryByText("Lowest total")).toBeNull();
    expect(card("B").getByText("These prices have expired.")).toBeTruthy();
    expect(card("B").getByRole("button", { name: "Check prices of option B" })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("calls a total booked only when both parts are confirmed", () => {
  const chosen = { ...trip, flights: { ...trip.flights, selectedId: "f" }, stays: { ...trip.stays, selectedId: "s" } };
  const booking = (stay: string) => ({ id: "x", running: false, items: [{ kind: "flight", status: "booked" }, { kind: "stay", status: stay }] }) as never;
  const { rerender } = render(<DateOptions trip={{ ...chosen, booking: booking("unknown") }} {...actions()} />);
  expect(card("A").queryByText("Booked")).toBeNull();
  rerender(<DateOptions trip={{ ...chosen, booking: booking("booked") }} {...actions()} />);
  expect(card("A").getByText("Booked")).toBeTruthy();
});

it.each(["unknown", "booking"])("keeps a confirmed flight settled while the stay is %s", (status) => {
  const expired = (flights: TripState["flights"]) => ({
    ...flights,
    options: flights.options.map((flight) => ({ ...flight, expiresAt: "2000-01-01T00:00:00Z" })),
  });
  const booking = { id: "x", running: false, items: [{ kind: "flight", status: "booked" }, { kind: "stay", status }] } as never;
  const flights = { ...expired(trip.flights), selectedId: "f" };
  const stays = { ...trip.stays, selectedId: "s" };
  render(<DateOptions trip={{ ...trip, flights, stays, booking, alternatives: [{ ...option, flights: expired(option.flights) }] }} {...actions()} />);
  expect(card("A").getByText("Your choices")).toBeTruthy();
  expect(card("A").queryByText("These prices have expired.")).toBeNull();
  expect(card("B").getByText("These prices have expired.")).toBeTruthy();
});

it("shows the other icon until a flag has loaded", async () => {
  render(<Flag country="JP" fallback={<span>icon</span>} />);
  expect(screen.getByText("icon")).toBeTruthy();
  expect(await screen.findByRole("img", { name: "Japan" })).toBeTruthy();
  expect(screen.queryByText("icon")).toBeNull();
});

describe("the chat", () => {
  const nothing = async () => null;
  const chat = (state: TripState, onSend = vi.fn(async () => null)) => (
    <Chat conversationId="dates" trip={state} onSend={onSend} onChoose={nothing} onSearch={nothing} onPlace={nothing} onPlanner={() => {}} dates={actions()} onView={nothing} />
  );
  it("shows the dates instead of the flights while they are compared, and says which list a message is about", async () => {
    Element.prototype.scrollTo = vi.fn() as never;
    const onSend = vi.fn(async (_text: string, _list: string | null) => null);
    const { rerender } = render(chat({ ...trip, comparing: true }, onSend as never));
    expect(screen.getByRole("region", { name: "Dates to choose from" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Flights to choose from" })).toBeNull();
    await userEvent.type(screen.getByRole("textbox", { name: "Message" }), "the second one{Enter}");
    expect(onSend.mock.lastCall!.slice(0, 2)).toEqual(["the second one", "b,first"]);
    rerender(chat({ ...trip, comparing: false, flights: noChoice }));
    expect(screen.queryByRole("region", { name: "Dates to choose from" })).toBeNull();
  });
});

describe("the destination", () => {
  it("shows its flag, and the photo with its credit", async () => {
    const { container, rerender } = render(<TripOverview trip={trip} />);
    await waitFor(() => expect(screen.getByRole("img", { name: "Italy" }).getAttribute("src")).toMatch(/^data:image\/svg/));
    expect(container.querySelector("figure img")!.getAttribute("src")).toBe(photo.url);
    expect(screen.getByRole("link").textContent).toBe("Jo, CC BY 4.0, Wikimedia Commons");
    // The lookup for a new destination has not answered yet.
    rerender(<TripOverview trip={{ ...trip, details: { ...trip.details, destination: "Paris" } }} />);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("keeps the flag, the dates and the way to the other dates in the header", async () => {
    const onTab = vi.fn();
    const sidebar = { conversations: [], openId: "a", name: "", onSettings: () => {} };
    render(<AppShell trip={trip} sidebar={sidebar} moved={false} notices={null} onTab={onTab} chat={() => null} planner={<p>Planner</p>} />);
    const header = within(screen.getByRole("banner"));
    expect(header.getByRole("img", { name: "Italy" })).toBeTruthy();
    expect(header.getByText("12 – 16 May 2027")).toBeTruthy();
    await userEvent.click(header.getByRole("button", { name: /Option A of 2/ }));
    expect(onTab).toHaveBeenCalledExactlyOnceWith("overview");
  });
});
