import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type ChatMessage, initialTripState, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { withoutReceived } from "../../src/lib/unsent";

const nothing = async () => null;
const noDates = { onAdd: nothing, onChoose: nothing, onPrice: nothing, onRemove: nothing, onTake: nothing };
const empty: TripState = { ...initialTripState, messages: [] };
const idle = { trip: empty, onChoose: async () => null, onSearch: async () => null, onPlace: async () => null, onPlanner: () => {}, dates: noDates, onView: nothing };

beforeEach(() => {
  // jsdom has no layout, so it can't scroll.
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
});

it("keeps messages that failed inside the part that scrolls, so that the message box stays in reach", async () => {
  let answer = (_sent: boolean) => {};
  const onSend = () => new Promise<boolean>((resolve) => (answer = resolve));
  render(<Chat conversationId="a" {...idle} onSend={onSend} />);
  const box = screen.getByRole("textbox", { name: "Message" });
  await userEvent.type(box, "to Rome{Enter}");
  await userEvent.type(box, "the next one");
  answer(false);
  const card = await screen.findByRole("group", { name: "Message not sent" });
  const scroller = card.closest(".overflow-y-auto");
  expect(scroller).not.toBeNull();
  expect(scroller!.contains(box)).toBe(false);
  expect(Element.prototype.scrollTo).toHaveBeenCalledTimes(1);
});

/** A chat whose messages wait until the test answers them. */
function waitingChat(conversationId: string) {
  const sent: { id: string; text: string; answer: (sent: boolean) => void }[] = [];
  const onSend = (text: string, _list: string | null, id: string) =>
    new Promise<boolean>((answer) => void sent.push({ id, text, answer }));
  const open = () => render(<Chat conversationId={conversationId} {...idle} onSend={onSend} />);
  return { sent, open };
}
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Message" });

it("sends a message again under the same ID after another conversation was open", async () => {
  const { sent, open } = waitingChat("b");
  const { unmount } = open();
  await userEvent.type(box(), "to Rome{Enter}");
  await act(async () => sent[0]!.answer(false));
  unmount();
  open();
  expect(box().value).toBe("to Rome");
  await userEvent.type(box(), "{Enter}");
  expect(sent[1]).toMatchObject({ id: sent[0]!.id, text: "to Rome" });
});

it("shows and keeps a message that fails after the user left and came back", async () => {
  const { sent, open } = waitingChat("c");
  const { unmount } = open();
  await userEvent.type(box(), "to Rome{Enter}");
  unmount();
  open();
  await userEvent.type(box(), "the next");
  await act(async () => sent[0]!.answer(false));
  await userEvent.type(box(), " one");
  expect(screen.getByRole("group", { name: "Message not sent" }).textContent).toContain("to Rome");
  expect(box().value).toBe("the next one");
});

it("does not send with the Enter that ends a word in Safari", async () => {
  const { sent, open } = waitingChat("safari");
  open();
  await userEvent.type(box(), "ローマ");
  fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });
  expect(sent).toEqual([]);
  fireEvent.keyDown(box(), { key: "Enter", keyCode: 13 });
  expect(sent).toHaveLength(1);
});

it("sends with Enter and adds a line with Shift and Enter", async () => {
  const { sent, open } = waitingChat("d");
  open();
  await userEvent.type(box(), "to Rome{Shift>}{Enter}{/Shift}in May");
  expect(sent).toEqual([]);
  await userEvent.type(box(), "{Enter}");
  expect(sent[0]!.text).toBe("to Rome\nin May");
});

const leg = (from: string, to: string) => ({ from, to, departAt: "2027-05-12T08:00", arriveAt: "2027-05-12T11:00", durationMinutes: 180, stops: 0 });
const flight = (id: string, airline: string, amount: number) =>
  ({ id, airline, price: { amount, currency: "EUR" }, outbound: leg("LIS", "FCO"), inbound: leg("FCO", "LIS") });
const details = { origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 2, budget: 900, needsTransport: false };
const choosing = {
  ...empty,
  details: { ...empty.details, ...details },
  flights: { ...empty.flights, status: "ready", searchId: "search-1", options: [flight("f1", "First Air", 300), flight("f2", "Second Air", 400)] },
} as TripState;

describe("the cards in the chat", () => {
  it("show each flight with its number and price, and choose from the list that is on screen", async () => {
    const onChoose = vi.fn(async () => "This list is out of date.");
    render(<Chat conversationId="e" {...idle} trip={choosing} onSend={async () => true} onChoose={onChoose} />);
    const cards = within(screen.getByRole("region", { name: "Flights to choose from" })).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(cards[1]!.textContent).toMatch(/^2Second Air.*400.*for 2 travellers/);
    await userEvent.click(screen.getByRole("button", { name: "Choose option 2, Second Air" }));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("flights", "f2", "search-1");
    expect((await screen.findByRole("alert")).textContent).toBe("This list is out of date.");
  });

  it("go after a choice, and leave the focus in the chat", async () => {
    function Page() {
      const [trip, setTrip] = useState(choosing);
      const onChoose = async (_list: string, selectedId: string) => {
        setTrip({ ...trip, flights: { ...trip.flights, selectedId } });
        return null;
      };
      return <Chat conversationId="f" {...idle} trip={trip} onSend={async () => true} onChoose={onChoose} />;
    }
    render(<Page />);
    await userEvent.click(screen.getByRole("button", { name: "Choose option 1, First Air" }));
    expect(screen.queryByRole("region", { name: "Flights to choose from" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("group", { name: "Messages" })));
  });

  it("cannot be chosen from while the agent works, and open their list in the planner", async () => {
    const onChoose = vi.fn(async () => null);
    const onPlanner = vi.fn();
    render(<Chat conversationId="g" {...idle} trip={{ ...choosing, busy: true }} onSend={async () => true} onChoose={onChoose} onPlanner={onPlanner} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose option 1, First Air" }));
    expect(onChoose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Details of option 1, First Air" }));
    expect(onPlanner).toHaveBeenCalledWith("flights");
  });
});

it("sends a quick answer without touching what is being typed", async () => {
  const trip = { ...choosing, flights: empty.flights, details: { ...choosing.details, needsTransport: null } };
  const onSend = vi.fn(async (_text: string) => true);
  render(<Chat conversationId="h" {...idle} trip={trip} onSend={onSend} />);
  await userEvent.type(box(), "half a thought");
  await userEvent.click(screen.getByRole("button", { name: "No transport" }));
  expect(onSend.mock.calls[0]![0]).toBe("No, I don't need transport to the airport.");
  expect(box().value).toBe("half a thought");
});

it("takes a message back out of the box when the agent has it after all, but not what was typed since", async () => {
  const { sent, open } = waitingChat("received");
  const { rerender } = open();
  const show = (messages: ChatMessage[]) =>
    rerender(<Chat conversationId="received" {...idle} trip={{ ...empty, messages }} onSend={async () => true} />);
  await userEvent.type(box(), "to Rome{Enter}");
  await act(async () => sent[0]!.answer(false));
  expect(box().value).toBe("to Rome");
  const received: ChatMessage[] = [{ id: sent[0]!.id, role: "user", text: "to Rome" }];
  show(received);
  expect(box().value).toBe("");
  await userEvent.type(box(), "in May");
  show([...received]);
  expect(box().value).toBe("in May");
});

it("takes away the card of a failed message that the agent has after all", () => {
  const failed = [{ id: "a", text: "to Rome", listId: null }, { id: "b", text: "in May", listId: null }];
  const returned = { id: "c", text: "for two", listId: null };
  expect(withoutReceived({ draft: "for three", failed, returned }, new Set(["a", "c"]))).toEqual({ draft: "for three", failed: [failed[1]] });
  expect(withoutReceived({ draft: " for two ", failed: [], returned }, new Set(["c"]))).toEqual({
    draft: "",
    failed: [],
  });
  const same = { draft: "", failed };
  expect(withoutReceived(same, new Set())).toBe(same);
});
