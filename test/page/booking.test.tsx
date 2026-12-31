import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { BookingPanel } from "../../src/components/booking-panel";
import { saveParty } from "../../src/lib/party";

type Booking = NonNullable<TripState["booking"]>;

const price = { amount: 360, currency: "EUR" };
const items = [
  { kind: "flight", title: "LIS to ROM", price, status: "approval", approvalId: "approve-1" },
  { kind: "stay", title: "Example Inn", price, status: "waiting" },
] as Booking["items"];
const trip: TripState = {
  ...initialTripState,
  details: { ...initialTripState.details, travellers: 1 },
  booking: { id: "booking", running: true, items },
};

beforeEach(() => {
  saveParty({
    travellers: [{ title: "ms", givenName: "Test", familyName: "Traveller", gender: "f", bornOn: "1990-01-01" }],
    email: "test@example.com",
    phone: "+351210000000",
  });
});

const show = (props: Partial<Parameters<typeof BookingPanel>[0]> = {}) => {
  const answer = () => vi.fn(async () => null);
  const calls = { onStart: answer(), onApprove: answer(), onDecline: answer(), onCancel: answer(), onNotBooked: answer() };
  render(<BookingPanel trip={trip} saved online {...calls} {...props} />);
  return calls;
};

it("asks for approval of one item at a time, with its exact price", async () => {
  const { onApprove, onDecline } = show();
  expect(screen.getAllByRole("button", { name: /Approve/ })).toHaveLength(1);
  const flight = screen.getByRole("listitem", { name: "LIS to ROM: Needs your approval" });
  await userEvent.click(within(flight).getByRole("button", { name: /Approve.*360/ }));
  await waitFor(() => expect(onApprove).toHaveBeenCalledOnce());
  expect(onApprove.mock.calls[0]?.slice(0, 2)).toEqual(["approve-1", price]);
  expect(onDecline).not.toHaveBeenCalled();
});

it("cannot approve while the connection is down", async () => {
  const { onApprove } = show({ online: false });
  await userEvent.click(screen.getByRole("button", { name: /Approve/ }));
  expect(onApprove).not.toHaveBeenCalled();
});
