import "fake-indexeddb/auto";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { itemsToBook } from "../../src/agent/booking-items";
import { initialTripState, noChoice, type TripState } from "../../src/agent/state";
import { lockOn } from "../../src/components/booking-lock";
import { BookingPanel } from "../../src/components/booking-panel";
import { type DetailEdits, DetailsForm as Form } from "../../src/components/details-form";
import { FlightOptions } from "../../src/components/flight-options";
import { Stops } from "../../src/components/stops";
import { heldItems, lockedFields } from "../../src/domain/booking";
import { describeConversation, forgetTrip, keepTrip, openBrowser, startConversation } from "../../src/lib/browser-id";
import { saveParty } from "../../src/lib/party";

/** The page keeps what was typed. */
function DetailsForm(props: Omit<ComponentProps<typeof Form>, "edits" | "onEdits">) {
  const [edits, setEdits] = useState<DetailEdits>({});
  return <Form {...props} edits={edits} onEdits={setEdits} />;
}

type Items = NonNullable<TripState["booking"]>["items"];
const money = (amount: number) => ({ amount, currency: "EUR" });
const leg = (from: string, to: string, day: string) => ({ from, to, departAt: `${day}T07:00:00`, arriveAt: `${day}T10:00:00`, durationMinutes: 180, stops: 0 });
const flight = (id: string, amount: number) => ({
  id, airline: `Air ${id}`, price: money(amount), expiresAt: "2099-01-01T00:00:00Z",
  outbound: leg("LIS", "FCO", "2027-05-12"), inbound: leg("FCO", "LIS", "2027-05-16"),
});
const stay = { id: "s", name: "Casa", address: null, rating: null, room: "Double room", price: money(200), payAtStay: money(5), refundable: true, feeFrom: "2027-05-10T00:00:00Z", country: "IT" };
const found = (options: object[], selectedId: string) => ({ ...noChoice, status: "ready", options, selectedId, searchId: "one", inputs: JSON.stringify(["", "2027-05-12", "2027-05-16"]) });
const trip = {
  ...initialTripState,
  details: { ...initialTripState.details, origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 1, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 },
  flights: found([flight("A", 100), flight("B", 150)], "A"),
  stays: found([stay], "s"),
} as unknown as TripState;
const flightItem = { key: "flight", kind: "flight", offerId: "A", title: "LIS to FCO and back, Air A", price: money(100), status: "booked", approvalId: "approve-1", reference: "CODE1", terms: "No refunds" };
const stayItem = { ...itemsToBook(trip).find(({ key }) => key === "stay")!, status: "booked", approvalId: "approve-2", reference: "CODE2" };
const withItems = (...items: object[]): TripState => ({ ...trip, booking: { id: "b", running: false, items: items as Items } });
const nothing = async () => null;
const panel = { saved: true, online: true, onStart: nothing, onApprove: nothing, onDecline: nothing, onNotBooked: nothing, onCancel: nothing };
const names = () => screen.getAllByRole("listitem").map((item) => item.getAttribute("aria-label")).filter(Boolean);

beforeEach(() =>
  void saveParty({
    travellers: [{ title: "ms", givenName: "Test", familyName: "Traveller", gender: "f", bornOn: "1990-01-01" }],
    email: "test@example.com",
    phone: "+351210000000",
  }),
);

it("clears the traveller details from a replacement chat that connects before deletion finishes", async () => {
  const { openId } = await openBrowser();
  await describeConversation(openId, {
    destination: "Rome", departOn: null, returnOn: null, lastMessageId: "m1",
  }, true);
  await keepTrip(openId, "old-trip");
  const replacement = (await startConversation(openId))!;
  await keepTrip(replacement, "replacement-trip");

  const onApprove = vi.fn(nothing);
  const { rerender } = render(<BookingPanel trip={initialTripState} {...panel} onApprove={onApprove} />);
  // The new chat's panel is mounted while the old trip is still being deleted.
  await act(() => forgetTrip(openId, "old-trip"));

  const ready: TripState = {
    ...trip,
    booking: {
      id: "b", running: true,
      items: [{ ...flightItem, kind: "flight", status: "approval", reference: null, previousPrice: null, providerId: null, problem: null }],
    },
  };
  rerender(<BookingPanel trip={ready} {...panel} onApprove={onApprove} />);
  expect((screen.getByLabelText("First name") as HTMLInputElement).value).toBe("");
  expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("");
  const approve = screen.getByRole("button", { name: /Approve/ });
  expect(approve.getAttribute("aria-disabled")).toBe("true");
  await userEvent.click(approve);
  expect(onApprove).not.toHaveBeenCalled();
});

it("empties traveller fields that are already on screen when the last trip is deleted", async () => {
  const { openId } = await openBrowser();
  await keepTrip(openId, "last-trip");
  const waiting = { ...flightItem, status: "approval", reference: null };
  render(<BookingPanel trip={{ ...withItems(waiting), booking: { id: "b", running: true, items: [waiting] as unknown as Items } }} {...panel} />);
  const field = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
  expect([field("First name"), field("Email")]).toEqual(["Test", "test@example.com"]);
  await act(() => forgetTrip(openId, "last-trip"));
  expect([field("First name"), field("Email")]).toEqual(["", ""]);
});

describe("the review before a booking", () => {
  it("shows each item with its dates, terms and price, and never calls it booked", () => {
    render(<BookingPanel trip={trip} {...panel} />);
    expect(names()).toEqual(["LIS to FCO and back, Air A: Selected", "Casa: Selected"]);
    const region = screen.getByRole("region", { name: "Booking" }).textContent!;
    for (const text of ["Double room", "4 nights", "Free to cancel until Mon, 10 May 2027, 00:00 GMT", "€300.00", "plus €5.00 paid at the stay"]) expect(region).toContain(text);
    expect(region).not.toContain("Booked");
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
  });

  it("shows what is left after one item failed, and a new choice in its place", () => {
    const failed = { ...itemsToBook(trip).find(({ key }) => key === "stay"), status: "failed", problem: "It was sold out." };
    const { rerender } = render(<BookingPanel trip={withItems(flightItem, failed)} {...panel} />);
    expect(names()).toEqual(["LIS to FCO and back, Air A: Booked (test)", "Casa: Not booked"]);
    expect(screen.getByText("1 of 2 booked")).toBeTruthy();
    expect(screen.getByText("Left to book").nextSibling!.textContent).toContain("€200.00");
    rerender(<BookingPanel trip={{ ...withItems(flightItem, failed), stays: found([{ ...stay, id: "t", name: "Villa" }], "t") as unknown as TripState["stays"] }} {...panel} />);
    expect(names()).toEqual(["LIS to FCO and back, Air A: Booked (test)", "Villa: Selected"]);
  });

  it("shows a fresh review when a search reuses an offer ID and price for other dates", () => {
    const last = itemsToBook(trip).find(({ key }) => key === "stay")!;
    const state = withItems(flightItem, { ...last, status: "failed" });
    const { rerender } = render(<BookingPanel trip={state} {...panel} />);
    expect(names()).toContain("Casa: Not booked");
    rerender(<BookingPanel trip={{ ...state, stays: { ...state.stays, inputs: JSON.stringify(["", "2027-06-01", "2027-06-06"]) } }} {...panel} />);
    const item = screen.getByRole("listitem", { name: "Casa: Selected" });
    expect(item.textContent).toContain("5 nights");
  });

  it("starts nothing with a flight whose price has expired", async () => {
    const onStart = vi.fn(nothing);
    const old = { ...trip, flights: found([{ ...flight("A", 100), expiresAt: "2020-01-01T00:00:00Z" }], "A") } as unknown as TripState;
    render(<BookingPanel trip={old} {...panel} onStart={onStart} />);
    await userEvent.click(screen.getByRole("button", { name: "Book this trip" }));
    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByText(/price has expired/)).toBeTruthy();
  });
});

describe("a booked item", () => {
  it("is cancelled only after the dialog has said what that means", async () => {
    const onCancel = vi.fn(nothing);
    render(<BookingPanel trip={withItems(flightItem, stayItem)} {...panel} onCancel={onCancel} />);
    const item = within(screen.getByRole("listitem", { name: /Air A/ }));
    await userEvent.click(item.getByRole("button", { name: "Cancel this booking" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Cancel the flight?" });
    for (const text of ["CODE1", "No refunds", "may keep part of the price", "The stay stays as booked", "land on the same day"]) expect(dialog.textContent).toContain(text);
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Keep it" })));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onCancel).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(item.getByRole("button", { name: "Cancel this booking" }));

    await userEvent.click(item.getByRole("button", { name: "Cancel this booking" }));
    await userEvent.click(await screen.findByRole("button", { name: "Yes, cancel it" }));
    expect(onCancel).toHaveBeenCalledExactlyOnceWith("approve-1");
  });

  it("keeps the focus when its button goes with the booking", async () => {
    const shown = (state: TripState) => <BookingPanel trip={state} {...panel} onCancel={cancel} />;
    let settle = (_: null) => {};
    const cancel = () => new Promise<null>((resolve) => (settle = resolve));
    const { rerender } = render(shown(withItems(flightItem, stayItem)));
    await userEvent.click(within(screen.getByRole("listitem", { name: /Casa/ })).getByRole("button", { name: "Cancel this booking" }));
    await userEvent.click(await screen.findByRole("button", { name: "Yes, cancel it" }));
    // The new state arrives before the answer.
    rerender(shown(withItems(flightItem, { ...stayItem, status: "cancelled" })));
    settle(null);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("listitem", { name: "Casa: Cancelled" })));
  });

  it("keeps the flight list focused when cancelling resets it before the reply", async () => {
    let settle = (_: null) => {};
    const onCancel = () => new Promise<null>((resolve) => (settle = resolve));
    const state = withItems(flightItem, { ...stayItem, status: "unknown" });
    const list = (of: TripState) => <FlightOptions trip={of} waiting onSelect={nothing} onSearch={nothing} onView={nothing} lock={lockOn(of, "flight", true, onCancel)} />;
    const { rerender } = render(list(state));
    await userEvent.click(screen.getByRole("button", { name: "Search again" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("The stay stays unconfirmed and unchanged");
    expect(dialog.textContent).not.toContain("stay stays as booked");
    await userEvent.click(within(dialog).getByRole("button", { name: "Yes, cancel it" }));
    const reset = { ...withItems({ ...flightItem, status: "cancelled" }), busy: true, flights: noChoice };
    rerender(list(reset));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    settle(null);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const search = () => within(screen.getByRole("region", { name: "Flights" })).getByRole("button", { name: "Search" });
    await waitFor(() => expect(document.activeElement).toBe(search()));
    rerender(list({ ...reset, busy: false }));
    expect(document.activeElement).toBe(search());
  });

  it("can be compared with others, but is not replaced by a tap", async () => {
    const onSelect = vi.fn(nothing);
    const onSearch = vi.fn(nothing);
    const onCancel = vi.fn(nothing);
    const state = withItems(flightItem);
    const list = (of: TripState) => <FlightOptions trip={of} waiting onSelect={onSelect} onSearch={onSearch} onView={nothing} lock={lockOn(of, "flight", true, onCancel)} />;
    const { rerender } = render(list(state));
    expect(screen.getByText(/Your flight is booked. You can still compare/)).toBeTruthy();
    for (const [mark, button] of [[1, "Choose this option"], [1, "Search again"]] as const) {
      await userEvent.click(screen.getAllByRole("radio")[mark]!);
      await userEvent.click(screen.getByRole("button", { name: button }));
      await screen.findByRole("alertdialog", { name: "Your flight is booked" });
      await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    }
    for (const call of [onSelect, onSearch, onCancel]) expect(call).not.toHaveBeenCalled();
    // The planner itself says why when cancelling is no way out.
    rerender(list(withItems({ ...flightItem, status: "unknown" })));
    await userEvent.click(screen.getByRole("button", { name: "Choose this option" }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("B");
    expect(screen.getByText(/may be booked. Settle it/)).toBeTruthy();
  });

  it("locks all stay wishes when the only stay is unconfirmed and directs the user to Booking", () => {
    const state = withItems({ ...stayItem, status: "unknown" });
    render(<DetailsForm details={state.details} disabled={false} locked={lockedFields(state)} held={heldItems(state.booking)} onSave={async () => null} />);
    expect(screen.getByText(/Settle the unconfirmed result under Booking/)).toBeTruthy();
    expect(screen.getByLabelText("Place to stay").hasAttribute("disabled")).toBe(true);
    expect((screen.getByLabelText("Area") as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText("Most per night (€)") as HTMLInputElement).readOnly).toBe(true);
  });

  it("locks its place and the details that it was booked with", async () => {
    const stops = [{ id: "b1", destination: "Florence", area: "anywhere", nights: 1 }];
    const state = { ...withItems({ ...stayItem, key: "stay-b1", place: "Florence" }), stops };
    const onSave = vi.fn(async () => ({ problems: [], refused: [] }));
    render(<><Stops trip={state} onStop={nothing} /><DetailsForm details={state.details} disabled={false} locked={lockedFields(state)} held={heldItems(state.booking)} onSave={onSave} /></>);
    expect(screen.getByText(/This stay is booked/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove Florence" })).toBeNull();
    await userEvent.type(screen.getByLabelText("To"), "Paris");
    await userEvent.clear(screen.getByLabelText("Total budget (€)"));
    await userEvent.type(screen.getByLabelText("Total budget (€)"), "1200");
    await userEvent.click(screen.getByRole("button", { name: "Save details" }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ budget: 1200 });
  });
});
