import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialTripState, noChoice, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { workingOn } from "../../src/lib/working";

const nothing = async () => null;
const searching = { ...noChoice, status: "searching" as const };
const busy: TripState = { ...initialTripState, messages: [{ id: "1", role: "user", text: "to Rome" }], busy: true };
const option = { id: "b", letter: "B", departOn: null, returnOn: null, flights: noChoice, transport: noChoice, stays: noChoice };
const booking = (status: string) => ({ id: "b", running: true, items: [{ kind: "flight", status }] }) as unknown as TripState["booking"];

describe("what the planner is doing", () => {
  it.each<[string, Partial<TripState>, string | null]>([
    ["nothing", { busy: false }, null],
    ["reading a message", {}, "Thinking…"],
    ["flights", { flights: searching }, "Searching flights…"],
    ["stays", { stays: searching }, "Searching places to stay…"],
    ["a stay at another place", { moreStays: { "stay-1": searching } }, "Searching places to stay…"],
    ["transport", { transport: searching }, "Looking up airport transport…"],
    ["things to do", { experiences: { ...searching, visit: null } }, "Looking for things to do…"],
    ["other dates", { alternatives: [{ ...option, flights: searching }] }, "Searching flights for option B…"],
    ["a price before booking", { busy: false, booking: booking("checking") }, "Checking the price of the flight…"],
    ["a booking", { busy: false, booking: booking("booking") }, "Booking the flight (test)…"],
    ["an approval, which waits for the user", { busy: false, booking: booking("approval") }, null],
  ])("says it for %s", (_name, changes, said) => expect(workingOn({ ...busy, ...changes })).toBe(said));
});

describe("the status in the chat", () => {
  beforeEach(() => void (Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo));
  const chat = (trip: TripState) => (
    <Chat conversationId="w" trip={trip} onSend={async () => true} onChoose={nothing} onSearch={nothing} onPlace={nothing} onPlanner={() => {}} onView={nothing} dates={{ onAdd: nothing, onChoose: nothing, onPrice: nothing, onRemove: nothing, onTake: nothing }} />
  );

  it("is no message, is announced, and goes when the answer is there", () => {
    const { rerender } = render(chat(busy));
    const status = screen.getByText("Thinking…");
    expect(status.closest("li")).toBeNull();
    const region = status.closest("[aria-live]")!;
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    rerender(chat({ ...busy, flights: searching }));
    expect(region.textContent).toBe("Searching flights…");
    rerender(chat({ ...busy, busy: false, messages: [...busy.messages, { id: "2", role: "assistant", text: "I found flights." }] }));
    expect(region.isConnected).toBe(true);
    expect(region.textContent).toBe("");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
