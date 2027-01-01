import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type ChatMessage, initialTripState, type TripState, WELCOME } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { TripForm } from "../../src/components/chat/trip-form";
import type { DateDraft } from "../../src/components/date-options";
import type { StopDrafts } from "../../src/components/stops";
import { DetailsList } from "../../src/components/details-list";
import { withoutReceived } from "../../src/lib/unsent";

const nothing = async () => null;
const noDates = { onAdd: nothing, onChoose: nothing, onPrice: nothing, onRemove: nothing, onTake: nothing };
const empty: TripState = { ...initialTripState, messages: [] };
const idle = { trip: empty, onChoose: async () => null, onSearch: async () => null, onPlace: async () => null, onPlanner: () => {}, dates: noDates, onView: nothing };

beforeEach(() => {
  // jsdom has no layout, so it can't scroll. In new versions of Chrome, this returns a promise.
  Element.prototype.scrollTo = vi.fn(async () => {}) as unknown as typeof Element.prototype.scrollTo;
});

const notSent = () => screen.queryByText("Not connected.")?.closest("li") ?? null;

it("keeps messages that failed inside the part that scrolls, so that the message box stays in reach", async () => {
  let answer = (_problem: string | null) => {};
  const onSend = () => new Promise<string | null>((resolve) => (answer = resolve));
  render(<Chat conversationId="a" {...idle} onSend={onSend} />);
  const box = screen.getByRole("textbox", { name: "Message" });
  await userEvent.type(box, "to Rome{Enter}");
  await userEvent.type(box, "the next one");
  answer("Not connected.");
  await screen.findByText("Not connected.");
  const scroller = notSent()!.closest(".overflow-y-auto");
  expect(scroller).not.toBeNull();
  expect(scroller!.contains(box)).toBe(false);
  expect(Element.prototype.scrollTo).toHaveBeenCalledTimes(1);
});

/** A chat whose messages wait until the test answers them. */
function waitingChat(conversationId: string) {
  const sent: { id: string; text: string; answer: (problem: string | null) => void }[] = [];
  const onSend = (text: string, _list: string | null, id: string) =>
    new Promise<string | null>((answer) => void sent.push({ id, text, answer }));
  const open = () => render(<Chat conversationId={conversationId} {...idle} onSend={onSend} />);
  return { sent, open };
}
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Message" });

it("sends a message again under the same ID after another conversation was open", async () => {
  const { sent, open } = waitingChat("b");
  const { unmount } = open();
  await userEvent.type(box(), "to Rome{Enter}");
  await act(async () => sent[0]!.answer("Not connected."));
  unmount();
  open();
  expect(box().value).toBe("");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(sent[1]).toMatchObject({ id: sent[0]!.id, text: "to Rome" });
});

it("shows and keeps a message that fails after the user left and came back", async () => {
  const { sent, open } = waitingChat("c");
  const { unmount } = open();
  await userEvent.type(box(), "to Rome{Enter}");
  unmount();
  open();
  await userEvent.type(box(), "the next");
  await act(async () => sent[0]!.answer("Not connected."));
  await userEvent.type(box(), " one");
  expect(notSent()!.previousElementSibling!.textContent).toBe("You, without an answer: to Rome");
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
    render(<Chat conversationId="e" {...idle} trip={choosing} onSend={async () => null} onChoose={onChoose} />);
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
      return <Chat conversationId="f" {...idle} trip={trip} onSend={async () => null} onChoose={onChoose} />;
    }
    render(<Page />);
    await userEvent.click(screen.getByRole("button", { name: "Choose option 1, First Air" }));
    expect(screen.queryByRole("region", { name: "Flights to choose from" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("group", { name: "Messages" })));
  });

  it("cannot be chosen from while the agent works, and open their list in the planner", async () => {
    const onChoose = vi.fn(async () => null);
    const onPlanner = vi.fn();
    render(<Chat conversationId="g" {...idle} trip={{ ...choosing, busy: true }} onSend={async () => null} onChoose={onChoose} onPlanner={onPlanner} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose option 1, First Air" }));
    expect(onChoose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Details of option 1, First Air" }));
    expect(onPlanner).toHaveBeenCalledWith("flights");
  });
});

it("sends a quick answer without touching what is being typed", async () => {
  const trip = { ...choosing, flights: empty.flights, details: { ...choosing.details, needsTransport: null } };
  const onSend = vi.fn(async (_text: string) => null);
  render(<Chat conversationId="h" {...idle} trip={trip} onSend={onSend} />);
  await userEvent.type(box(), "half a thought");
  await userEvent.click(screen.getByRole("button", { name: "No transport" }));
  expect(onSend.mock.calls[0]![0]).toBe("No, I don't need transport to the airport.");
  expect(box().value).toBe("half a thought");
});

it("takes away a failed message that the agent has after all, and keeps what was typed since", async () => {
  const { sent, open } = waitingChat("received");
  const { rerender } = open();
  await userEvent.type(box(), "to Rome{Enter}");
  await act(async () => sent[0]!.answer("Not connected."));
  await userEvent.type(box(), "in May");
  const messages: ChatMessage[] = [{ id: sent[0]!.id, role: "user", text: "to Rome" }];
  rerender(<Chat conversationId="received" {...idle} trip={{ ...empty, messages }} onSend={async () => null} />);
  expect(notSent()).toBeNull();
  expect(screen.getAllByText("to Rome")).toHaveLength(1);
  expect(box().value).toBe("in May");
});

it("knows which failed messages the agent has", () => {
  const failed = ["a", "b"].map((id) => ({ id, text: id, listId: null, problem: "No.", after: null }));
  const now = { draft: "for three", failed };
  const a: ChatMessage = { id: "a", role: "user", text: "a" };
  const error = (id: string): ChatMessage => ({ id, role: "assistant", text: "Used up.", error: { messageId: "a", seen: null } });
  expect(withoutReceived(now, [a])).toEqual({ draft: "for three", failed: [failed[1]] });
  expect(withoutReceived(now, [])).toBe(now);
  // Another tab can try again meanwhile, and then the planner's new error counts.
  const again = { draft: "", failed: [{ ...failed[0]!, after: "e1" }] };
  expect(withoutReceived(again, [a, error("e1")])).toBe(again);
  expect(withoutReceived(again, [a, error("e2")]).failed).toEqual([]);
});

describe("a message that got no answer", () => {
  const messages: ChatMessage[] = [
    { id: "m1", role: "user", text: "to Rome" },
    { id: "e1", role: "assistant", text: "The allowance is used up.", error: { messageId: "m1", seen: "search-1" } },
  ];
  const show = (onSend: (text: string, list: string | null, id: string) => Promise<string | null>, changes: Partial<TripState> = {}, conversationId = "error") =>
    render(<Chat conversationId={conversationId} {...idle} trip={{ ...empty, messages, ...changes }} onSend={onSend} />);

  it("looks like an error, with the reason in the middle and not as an answer", () => {
    show(async () => null);
    expect(screen.getByText("You, without an answer:").parentElement!.className).toContain("bg-destructive-soft");
    const reason = screen.getByText("The allowance is used up.").closest("li")!;
    expect(reason.className).toContain("self-center");
    expect(reason.textContent).not.toContain("Planner:");
  });

  it("is sent again with its own ID and the list that was open then", async () => {
    const onSend = vi.fn(async () => null);
    show(onSend);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onSend).toHaveBeenCalledExactlyOnceWith("to Rome", "search-1", "m1");
  });

  it("shows the latest reason once when the next try fails too", async () => {
    show(async () => "Not connected.", {}, "error-again");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Not connected.")).toBeTruthy();
    expect(screen.queryByText("The allowance is used up.")).toBeNull();
    expect(screen.getAllByText("to Rome")).toHaveLength(1);
  });

  it("can't be sent again while the agent works, or when it was a button", async () => {
    const onSend = vi.fn(async () => null);
    const { unmount } = show(onSend, { busy: true });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onSend).not.toHaveBeenCalled();
    unmount();
    show(onSend, { messages: [{ ...messages[1]!, error: { messageId: null, seen: null } }] });
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("is gone after Discard when the agent never had it", async () => {
    show(async () => "Not connected.", { messages: [] }, "discard");
    await userEvent.type(box(), "to Rome{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Discard" }));
    expect(screen.queryByText("to Rome")).toBeNull();
  });
});

describe("the copy button", () => {
  const messages: ChatMessage[] = [{ id: "m1", role: "user", text: "to Rome\nin May" }, { id: "m2", role: "assistant", text: "Where from?" }];
  const copy = async (index: number, writeText: (text: string) => Promise<void>) => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(writeText);
    render(<Chat conversationId="copy" {...idle} trip={{ ...empty, messages }} onSend={async () => null} />);
    await user.click(screen.getAllByRole("button", { name: "Copy message" })[index]!);
  };

  it.each([0, 1])("copies message %i as it was written", async (index) => {
    const writeText = vi.fn(async () => {});
    await copy(index, writeText);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(messages[index]!.text);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("says so when the browser forbids it", async () => {
    await copy(0, async () => Promise.reject(new Error("NotAllowedError")));
    expect(await screen.findByRole("button", { name: "Couldn't copy" })).toBeTruthy();
  });
});

describe("an empty chat", () => {
  const chat = (trip: TripState, props = {}) => <Chat conversationId="empty" {...idle} trip={trip} onSend={async () => null} {...props} />;

  it("shows the welcome in the middle and not as a message, until something is said", () => {
    const { rerender } = render(chat(initialTripState));
    expect(screen.getByText(WELCOME).closest("li")).toBeNull();
    rerender(chat({ ...initialTripState, messages: [...initialTripState.messages, { id: "1", role: "user", text: "to Rome" }] }));
    expect(screen.queryByText(WELCOME)).toBeNull();
    expect(screen.getByText("to Rome")).toBeTruthy();
  });

  it("has a way to the form, which takes the place of the welcome", async () => {
    function Page({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
      const [open, setOpen] = useState(initiallyOpen);
      return chat(initialTripState, {
        onForm: async () => {
          setOpen(true);
          return true;
        },
        form: open && <TripForm trip={initialTripState} edits={{}} onEdits={() => {}} onSave={nothing} onStop={nothing} onAdd={nothing} onClose={() => setOpen(false)} stopDrafts={undefined} dateDraft={undefined} />,
      });
    }
    const { unmount } = render(<Page />);
    const button = screen.getByRole("button", { name: "Fill in a form" });
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByText(WELCOME)).toBeNull();
    expect(screen.queryByRole("button", { name: "Fill in a form" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Fill in your trip" }));

    unmount();
    render(<Page initiallyOpen />);
    expect(document.activeElement).toBe(document.body);
  });
});

it("shows later replies and send failures above an open form", async () => {
  const messages: ChatMessage[] = [{ id: "reply", role: "assistant", text: "Here are the details." }];
  const onSend = async () => "Not connected.";
  const form = <section data-trip-form>Trip form</section>;
  const chat = (trip: TripState, open: boolean) => (
    <Chat conversationId="form-scroll" {...idle} trip={trip} onSend={onSend} form={open && form} />
  );
  const { rerender } = render(chat(empty, false));
  // jsdom has no layout; give the message rows and form distinct positions.
  const offset = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-trip-form") ? 300 : this.hasAttribute("data-error") ? 180 : 100;
  });
  try {
    rerender(chat(empty, true));
    expect(Element.prototype.scrollTo).toHaveBeenLastCalledWith({ top: 288 });
    rerender(chat({ ...empty, messages }, true));
    expect(Element.prototype.scrollTo).toHaveBeenLastCalledWith({ top: 88 });
    await userEvent.type(box(), "to Rome{Enter}");
    await screen.findByText("Not connected.");
    expect(Element.prototype.scrollTo).toHaveBeenLastCalledWith({ top: 168 });
  } finally {
    offset.mockRestore();
  }
});

it.each(["Fill in a form", "Fill in the details"])("focuses and preserves drafts when opened with %s", async (opener) => {
  const trip = { ...empty, details: { ...empty.details, destination: "Rome", departOn: "2028-04-03", returnOn: "2028-04-09", budget: 900, needsTransport: false } };
  const onSave = vi.fn(async () => ({ problems: [], refused: [] }));
  function Page() {
    const [edits, setEdits] = useState({});
    const [open, setOpen] = useState(false);
    const [formRequest, requestForm] = useState(0);
    const stopDrafts = useState<StopDrafts>({});
    const dateDraft = useState<DateDraft>({});
    return (
      <>
        <DetailsList details={trip.details} onChange={() => {
          setOpen(true);
          requestForm((count) => count + 1);
        }} />
        <Chat {...idle} conversationId="drafts" trip={trip} formRequest={formRequest} onSend={nothing} onForm={() => setOpen(true)}
          form={open && <TripForm trip={trip} edits={edits} stopDrafts={stopDrafts} dateDraft={dateDraft}
            onEdits={setEdits} onSave={onSave} onStop={nothing} onAdd={nothing} onClose={() => setOpen(false)} />}
        />
      </>
    );
  }
  render(<Page />);
  const list = within(screen.getByRole("region", { name: "Trip details" }));
  expect(list.getByText(/^€900/)).toBeTruthy();
  expect(list.queryByRole("textbox")).toBeNull();
  const open = () => userEvent.click(screen.getByRole("button", { name: opener }));
  await open();
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Fill in your trip" }));
  await userEvent.type(screen.getByLabelText("From"), "Lisbon");
  await userEvent.click(screen.getByRole("button", { name: "Fill in the details" }));
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Fill in your trip" }));
  await userEvent.type(screen.getByLabelText("Then stay in"), "Florence");
  await userEvent.type(screen.getByLabelText("Nights there"), "2");
  fireEvent.change(screen.getByLabelText("Other departure"), { target: { value: "2028-05-01" } });
  fireEvent.change(screen.getByLabelText("Other return"), { target: { value: "2028-05-07" } });
  await userEvent.click(screen.getByRole("button", { name: "Close the form" }));
  await open();
  expect(screen.getByLabelText<HTMLInputElement>("From").value).toBe("Lisbon");
  expect(screen.getByLabelText<HTMLInputElement>("Then stay in").value).toBe("Florence");
  expect(screen.getByLabelText<HTMLInputElement>("Nights there").value).toBe("2");
  expect(screen.getByLabelText<HTMLInputElement>("Other departure").value).toBe("2028-05-01");
  expect(screen.getByLabelText<HTMLInputElement>("Other return").value).toBe("2028-05-07");
  await userEvent.click(screen.getByRole("button", { name: "Save details" }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith({ origin: "Lisbon" });
});

it("keeps newer date and stop drafts when requests from the previous form finish", async () => {
  const trip = {
    ...empty,
    details: { ...empty.details, destination: "Rome", departOn: "2028-04-03", returnOn: "2028-04-09" },
    stops: [{ id: "florence", destination: "Florence", nights: 1, area: "anywhere" }],
  };
  const dates = Promise.withResolvers<null>();
  const added = Promise.withResolvers<null>();
  const saved = Promise.withResolvers<null>();
  function Page({ open }: { open: boolean }) {
    const stopDrafts = useState<StopDrafts>({ place: "Pisa", count: "1", edits: { florence: { nights: "2", area: "anywhere" } } });
    const dateDraft = useState<DateDraft>({ from: "2028-05-01", to: "2028-05-07" });
    return open && (
      <TripForm trip={trip} edits={{}} onEdits={() => {}} onSave={nothing} onClose={() => {}}
        stopDrafts={stopDrafts} dateDraft={dateDraft} onAdd={() => dates.promise}
        onStop={(request) => request.destination === "Florence" ? saved.promise : added.promise} />
    );
  }
  const { rerender } = render(<Page open />);
  for (const name of ["Add these dates", "Add this place", "Save Florence"]) {
    const button = screen.getByRole("button", { name });
    await userEvent.click(button);
    expect(button.getAttribute("aria-busy")).toBe("true");
  }

  rerender(<Page open={false} />);
  rerender(<Page open />);
  const florence = within(screen.getByRole("listitem", { name: "Florence" }));
  const field = (label: string) => (label === "Area" || label === "Nights" ? florence : screen).getByLabelText<HTMLInputElement>(label);
  const newer = { "Other return": "2028-05-08", "Then stay in": "Siena", Area: "City centre" };
  for (const [label, value] of Object.entries(newer)) {
    fireEvent.change(field(label), { target: { value } });
  }

  await act(async () => {
    dates.resolve(null);
    added.resolve(null);
    saved.resolve(null);
  });
  for (const [label, value] of Object.entries({ ...newer, "Other departure": "2028-05-01", "Nights there": "1", Nights: "2" })) {
    expect(field(label).value).toBe(value);
  }
});
