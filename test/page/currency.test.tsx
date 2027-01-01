import "fake-indexeddb/auto";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { App } from "../../src/components/app";
import { BookingPanel } from "../../src/components/booking-panel";
import { Each } from "../../src/components/section";
import type { Exchange } from "../../src/domain/currency";
import { ExchangeContext, Price } from "../../src/lib/use-money";

vi.mock("../../src/components/trip-app", () => ({
  TripApp: ({ sidebar }: { sidebar: { onSettings: () => void } }) => (
    <>
      <p data-testid="price"><Price of={{ amount: 100, currency: "EUR" }} /></p>
      <button onClick={sidebar.onSettings}>Settings</button>
    </>
  ),
}));

const fetch = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetch));
afterEach(() => {
  vi.unstubAllGlobals();
  fetch.mockReset();
});
const choose = async (currency: string) => {
  await userEvent.click(await screen.findByRole("button", { name: "Settings" }));
  await userEvent.selectOptions(await screen.findByLabelText("Show prices in"), currency);
};
const price = () => screen.getByTestId("price").textContent;

it("loads the rates only for who wants another currency, and remembers the choice", async () => {
  fetch.mockResolvedValue(Response.json({ date: "2027-01-01", rates: { USD: 1.25 } }));
  const { unmount } = render(<App />);
  await waitFor(() => expect(price()).toBe("€100.00"));
  expect(fetch).not.toHaveBeenCalled();
  await choose("USD");
  await waitFor(() => expect(price()).toBe("≈\u00a0US$125.00"));
  expect(screen.getByText(/With the rates of Fri, 1 Jan 2027/)).toBeTruthy();
  expect(localStorage.getItem("trip-planner:currency")).toBe("USD");
  await userEvent.selectOptions(screen.getByLabelText("Show prices in"), "");
  expect(price()).toBe("€100.00");
  unmount();
});

it("keeps the provider's prices and says so when there are no rates", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fetch.mockResolvedValue(new Response("No rates now", { status: 502 }));
  render(<App />);
  await choose("USD");
  expect((await screen.findByRole("alert")).textContent).toMatch(/can't be loaded/);
  expect(price()).toBe("€100.00");
});

const dollars: Exchange = { to: "USD", date: "2027-01-01", rates: { USD: 1.25 } };

it("asks for approval of the provider's own price, with the other one next to it", () => {
  const item = { key: "flight", kind: "flight", title: "Demo Air", status: "approval", approvalId: "a", price: { amount: 220, currency: "EUR" }, payAtStay: null, approveBy: null };
  const trip = { ...initialTripState, details: { ...initialTripState.details, travellers: 1 }, booking: { id: "b", running: true, items: [item] } } as unknown as TripState;
  const nothing = async () => null;
  render(
    <ExchangeContext value={dollars}>
      <BookingPanel trip={trip} saved online onStart={nothing} onApprove={nothing} onDecline={nothing} onCancel={nothing} onNotBooked={nothing} />
    </ExchangeContext>,
  );
  expect(screen.getByRole("button", { name: "Approve €220.00 for Demo Air" }).textContent).toBe("Approve €220.00");
  expect(screen.getByText(/^€220\.00 \(≈\sUS\$275\.00\)$/)).toBeTruthy();
});

it("says about for a share of a converted price", () => {
  render(<ExchangeContext value={dollars}><Each prices={[{ amount: 100, currency: "EUR" }]} travellers={2} /></ExchangeContext>);
  expect(screen.getByText("about US$62.50 each")).toBeTruthy();
});
