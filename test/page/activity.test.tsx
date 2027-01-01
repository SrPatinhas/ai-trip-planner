import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Activity } from "../../src/agent/activity";
import { initialTripState, type TripState } from "../../src/agent/state";
import { ActivityLog } from "../../src/components/activity-log";
import { OptionCards } from "../../src/components/chat/option-cards";
import { FlightOptions } from "../../src/components/flight-options";

const money = (amount: number) => ({ amount, currency: "EUR" });
const leg = { from: "LIS", to: "FCO", departAt: "2027-05-12T08:00:00", arriveAt: "2027-05-12T11:00:00", durationMinutes: 180, stops: 0 };
const flight = (id: string, amount: number, earlier?: object[]) => ({ id, airline: `Air ${id}`, price: money(amount), outbound: leg, inbound: leg, expiresAt: "2099-01-01T00:00:00Z", earlier });
const earlier = [{ price: money(1240), at: "2027-01-02T10:00:00Z" }, { price: money(1200), at: "2027-01-01T10:00:00Z" }];
const trip = {
  ...initialTripState,
  details: { ...initialTripState.details, travellers: 2 },
  flights: { ...initialTripState.flights, status: "ready", searchId: "x", options: [flight("A", 1180, earlier), flight("B", 1300, [{ price: money(1290), at: null }]), flight("C", 1400)] },
} as unknown as TripState;
const nothing = async () => null;

describe("a changed price", () => {
  it("shows the earlier price, the difference and its direction in the list and the comparison", async () => {
    render(<FlightOptions trip={trip} waiting onSelect={nothing} onSearch={nothing} onView={nothing} />);
    const [lower, higher, same] = screen.getAllByRole("radio").map((radio) => radio.closest("label")!.textContent);
    expect(lower).toContain("€60.00 lower");
    expect(lower).toContain("Previously €1,240.00");
    expect(higher).toContain("€10.00 higher");
    expect(same).not.toMatch(/Previously|lower|higher/);
    await userEvent.click(screen.getByRole("button", { name: "Compare side by side" }));
    const [first, second] = within(screen.getByRole("row", { name: /^Price/ })).getAllByRole("cell").map(({ textContent }) => textContent);
    expect(first).toContain("€1,200.00 on Fri, 1 Jan 2027");
    expect(second).toContain("€1,290.00 before booking");
  });

  it("shows on the cards in the chat and in a call", () => {
    render(<OptionCards trip={trip} list="flights" onChoose={nothing} onDetails={() => undefined} onView={nothing} next={{ current: null }} />);
    expect(screen.getAllByRole("listitem")[0]!.textContent).toContain("€60.00 lower");
  });
});

describe("the activity", () => {
  const event = (id: number, more = {}): Activity => ({ id: String(id), at: `2027-01-0${id}T10:00:00Z`, type: "selected", part: "flight", text: `Event ${id}`, ...more });

  it("shows nothing before anything happened", () => {
    const { container } = render(<ActivityLog activity={[]} />);
    expect(container.textContent).toBe("");
  });

  it("lists the latest first, with the values and the time, and the rest on request", async () => {
    render(<ActivityLog activity={[1, 2, 3, 4, 5, 6, 7].map((id) => event(id, id === 7 ? { from: "Old", to: "New" } : { to: "Only" }))} />);
    const rows = () => screen.getAllByRole("listitem").map(({ textContent }) => textContent!);
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toMatch(/^Event 7From Old to New7 Jan 2027/);
    expect(rows()[1]).toMatch(/^Event 6Only/);
    await userEvent.click(screen.getByRole("button", { name: "Show all 7" }));
    expect(rows()).toHaveLength(7);
  });
});
