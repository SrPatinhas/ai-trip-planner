import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { ActionButton } from "../../src/components/action-button";
import { AppShell } from "../../src/components/layout/app-shell";
import { PlannerPanel } from "../../src/components/layout/planner-panel";
import type { SidebarContent } from "../../src/components/layout/sidebar";
import { type Conversation, MAX_CONVERSATIONS } from "../../src/lib/browser-id";
import { type PlannerTab, type Stage, stageOf } from "../../src/lib/stage";
import { setWidth } from "./setup";

const trip: TripState = {
  ...initialTripState,
  details: { ...initialTripState.details, destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 2 },
};
const idle: Stage = { tab: "overview", action: null };

const conversation = (id: string, destination: string | null, usedAt: number | null = 1): Conversation => ({
  id,
  destination,
  departOn: null,
  returnOn: null,
  lastMessageId: null,
  usedAt,
});
const sidebar: SidebarContent = {
  conversations: [conversation("a", "Rome"), conversation("b", "Paris")],
  openId: "a",
  name: "",
  onOpen: () => {},
  onStart: () => {},
  onSettings: () => {},
};

/** The chat has a button for the next step, as in the app. */
function Shell({ stage, content }: { stage: Stage; content?: Partial<SidebarContent> }) {
  const [asked, setAsked] = useState<{ tab: PlannerTab }>();
  return (
    <AppShell
    trip={trip}
    sidebar={{ ...sidebar, ...content }}
    moved={false}
    notices={null}
    onTab={(tab) => setAsked({ tab })}
    chat={(open) => <button key={stage.action} onClick={() => open(stage.tab)}>{stage.action ?? "The chat"}</button>}
    planner={<PlannerPanel stage={stage} asked={asked} overview={<input aria-label="Note" />} map="Map" flights={<button>A flight</button>} stays="Stays" experiences="Things to do" />}
    />
  );
}
const shell = (stage = idle, content?: Partial<SidebarContent>) => <Shell stage={stage} content={content} />;

it("closes the sheet when the planner leads to the chat", async () => {
  setWidth(390);
  const page = (toChat: number) => (
    <AppShell trip={trip} sidebar={sidebar} moved={false} toChat={toChat} notices={null} onTab={() => {}} chat={() => null} planner={<p>Planner</p>} />
  );
  const { rerender } = render(page(0));
  await userEvent.click(screen.getByRole("button", { name: "Show the trip planner" }));
  expect(screen.getByRole("dialog", { name: "Trip planner" })).toBeTruthy();
  rerender(page(1));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Trip planner" })).toBeNull());
});

it("leaves the focus in the form that the closing sheet made room for", async () => {
  setWidth(390);
  function Form() {
    const form = useRef<HTMLElement>(null);
    useEffect(() => form.current?.focus(), []);
    return <section ref={form} data-trip-form tabIndex={-1} aria-label="Form"><input aria-label="From" /></section>;
  }
  const page = (toChat: number) => (
    <AppShell trip={trip} sidebar={sidebar} moved={false} toChat={toChat} notices={null} onTab={() => {}} chat={() => toChat > 0 && <Form />} planner={<p>Planner</p>} />
  );
  const { rerender } = render(page(0));
  await userEvent.click(screen.getByRole("button", { name: "Show the trip planner" }));
  rerender(page(1));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Trip planner" })).toBeNull());
  await act(async () => {});
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Form" }));
});

describe("a trip without any details", () => {
  const empty = (isEmpty: boolean) => (
    <AppShell trip={trip} sidebar={sidebar} moved={false} isEmpty={isEmpty} notices={null} onTab={() => {}} chat={() => null} planner={<p>Planner</p>} />
  );
  const planner = () => screen.queryByRole("complementary", { name: "Trip planner" });

  it("keeps the planner closed until there is something in it", () => {
    const { rerender } = render(empty(true));
    expect(planner()).toBeNull();
    rerender(empty(false));
    expect(planner()).toBeTruthy();
  });

  it("opens it when the user wants to, and leaves it closed for who closed it before", async () => {
    const { rerender, unmount } = render(empty(true));
    await userEvent.click(screen.getByRole("button", { name: "Show the trip planner" }));
    expect(planner()).toBeTruthy();
    rerender(empty(false));
    await userEvent.click(screen.getByRole("button", { name: "Hide the trip planner" }));
    unmount();
    render(empty(false));
    expect(planner()).toBeNull();
  });

  it("has no experiences to open before there is a destination", () => {
    const panel = (hasDestination: boolean) => <PlannerPanel stage={idle} hasDestination={hasDestination} overview="" map="" flights="" stays="" experiences="" />;
    const { rerender } = render(panel(false));
    const isOff = () => screen.getByRole("tab", { name: /^Experiences/ }).getAttribute("aria-disabled") === "true";
    expect(isOff()).toBe(true);
    rerender(panel(true));
    expect(isOff()).toBe(false);
  });
});

describe("the sidebar", () => {
  it("collapses, keeps the conversation reachable by name and remembers the choice", async () => {
    const { unmount } = render(shell());
    await userEvent.click(screen.getByRole("button", { name: "Collapse the sidebar" }));
    expect(within(screen.getByRole("navigation", { name: "Conversations" })).getByRole("button", { name: /^Rome/ })).toBeTruthy();
    expect(screen.queryByText("TravelAgent AI")).toBeNull();
    unmount();
    render(shell());
    expect(screen.getByRole("button", { name: "Expand the sidebar" })).toBeTruthy();
  });

  it("keeps every conversation when it is collapsed, with its name and dates in a tooltip", async () => {
    const conversations = [conversation("a", "Rome"), { ...conversation("b", "Paris"), departOn: "2027-05-12", returnOn: "2027-05-16", hasFlight: true, isBooked: true }];
    const onOpen = vi.fn();
    render(shell(idle, { conversations, onOpen }));
    await userEvent.click(screen.getByRole("button", { name: "Collapse the sidebar" }));
    const paris = screen.getByRole("button", { name: "Paris, 12 – 16 May 2027, flight chosen, booked" });
    expect(screen.getByRole("button", { name: /Rome/ }).getAttribute("aria-current")).toBe("page");
    await userEvent.hover(paris);
    await waitFor(() => expect(document.querySelector("[data-slot=tooltip-content]")?.textContent).toMatch(/^Paris12 – 16 May 2027.*Booked$/));
    await userEvent.click(paris);
    expect(onOpen).toHaveBeenCalledWith("b");
  });

  it("pins and deletes a chat from the menu of the right button, or of the dots", async () => {
    const [onPin, onRename, onDelete] = [vi.fn(), vi.fn(), vi.fn()];
    render(shell(idle, { conversations: [{ ...conversation("a", "Rome"), pinned: true }, conversation("b", "Paris")], onPin, onRename, onDelete }));
    await userEvent.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: /^Paris/ }) });
    await userEvent.click(await screen.findByRole("menuitem", { name: "Pin to the top" }));
    expect(onPin).toHaveBeenLastCalledWith("b", true);
    await userEvent.click(screen.getByRole("button", { name: "Options for Rome" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Unpin" }));
    expect(onPin).toHaveBeenLastCalledWith("a", false);
    await userEvent.click(screen.getByRole("button", { name: "Options for Rome" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("shows what a trip already has", () => {
    render(shell(idle, { conversations: [{ ...conversation("a", "Rome"), hasFlight: true, hasStay: true, hasExperiences: true, isBooked: true }, conversation("b", "Paris")] }));
    expect(screen.getByRole("button", { name: /Rome.*Flight chosen.*Stay chosen.*Experiences added.*Booked/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Paris/ }).textContent).not.toMatch(/chosen|Booked/);
  });

  it("opens another conversation, and marks the open one", async () => {
    const onOpen = vi.fn();
    render(shell(idle, { onOpen }));
    expect(screen.getByRole("button", { name: /Rome/ }).getAttribute("aria-current")).toBe("page");
    await userEvent.click(screen.getByRole("button", { name: /Rome/ }));
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Paris/ }));
    expect(onOpen).toHaveBeenCalledWith("b");
  });

  it("does not start a chat over the limit, and says why", async () => {
    const onStart = vi.fn();
    const conversations = Array.from({ length: MAX_CONVERSATIONS }, (_, n) => conversation(String(n), "Rome"));
    render(shell(idle, { onStart, conversations, openId: "0" }));
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByText(/Delete one to start another/)).toBeTruthy();
  });

  it("starts collapsed on a tablet", () => {
    setWidth(820);
    render(shell());
    expect(screen.getByRole("button", { name: "Expand the sidebar" })).toBeTruthy();
  });

  it("is a drawer on a phone", async () => {
    setWidth(390);
    render(shell());
    expect(screen.queryByRole("navigation", { name: "Conversations" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Open the conversations" }));
    expect(await screen.findByRole("navigation", { name: "Conversations" })).toBeTruthy();
  });

  it("moves focus to the conversations button when the sidebar disappears", async () => {
    setWidth(820);
    render(shell());
    screen.getByRole("button", { name: "Expand the sidebar" }).focus();
    act(() => setWidth(390));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open the conversations" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("navigation", { name: "Conversations" })).toBeTruthy();
  });

  it("keeps focus outside the sidebar when the sidebar disappears", () => {
    setWidth(820);
    render(shell());
    const tripButton = screen.getByRole("button", { name: "Show the trip planner" });
    tripButton.focus();
    act(() => setWidth(390));
    expect(document.activeElement).toBe(tripButton);
  });
});

describe("the trip planner", () => {
  it("keeps what was typed while it is hidden", async () => {
    render(shell());
    await userEvent.type(screen.getByLabelText("Note"), "window seat");
    await userEvent.click(screen.getByRole("button", { name: /Hide the trip planner/ }));
    expect(screen.queryByRole("textbox", { name: "Note" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Show the trip planner/ }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Note" }).value).toBe("window seat");
  });

  it("opens from the next step on a phone, and keeps what was typed", async () => {
    setWidth(390);
    render(shell({ tab: "overview", action: "Approve the flight" }));
    await userEvent.click(screen.getByRole("button", { name: "Approve the flight" }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Note" }), "aisle");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Note" })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Approve the flight" }));
    await userEvent.click(screen.getByRole("button", { name: "Approve the flight" }));
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Note" })).value).toBe("aisle");
  });

  it("leaves the focus on the Trip button when the step that opened it is done", async () => {
    setWidth(390);
    const { rerender } = render(shell({ tab: "overview", action: "Approve the flight" }));
    await userEvent.click(screen.getByRole("button", { name: "Approve the flight" }));
    await screen.findByRole("textbox", { name: "Note" });
    rerender(shell());
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show the trip planner" })));
  });

  it("moves focus to the Trip button on resize and keeps the draft", async () => {
    render(shell());
    await userEvent.type(screen.getByLabelText("Note"), "Rome");
    act(() => setWidth(820));
    const tripButton = screen.getByRole("button", { name: "Show the trip planner" });
    expect(document.activeElement).toBe(tripButton);
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.keyboard("{Enter}");
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Note" })).value).toBe("Rome");
    act(() => setWidth(1440));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Note" }).value).toBe("Rome");
  });

  it("does not take focus from outside the planner when the window narrows", () => {
    render(shell());
    const sidebarToggle = screen.getByRole("button", { name: "Collapse the sidebar" });
    sidebarToggle.focus();
    act(() => setWidth(820));
    expect(document.activeElement).toBe(sidebarToggle);
  });

  it("opens the tab of the next step, also when the user left that tab", async () => {
    setWidth(390);
    render(shell({ tab: "flights", action: "Choose a flight" }));
    await userEvent.click(screen.getByRole("button", { name: "Choose a flight" }));
    await userEvent.click(await screen.findByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await userEvent.click(await screen.findByRole("button", { name: "Choose a flight" }));
    expect((await screen.findByRole("tab", { name: /Flights/ })).getAttribute("aria-selected")).toBe("true");
  });

  it("does not move the focus when the user opens a tab after a step in the same tab", async () => {
    const { rerender } = render(shell());
    screen.getByLabelText("Note").focus();
    rerender(shell({ tab: "overview", action: "Approve the flight" }));
    const flights = screen.getByRole("tab", { name: "Flights" });
    await userEvent.click(flights);
    expect(document.activeElement).toBe(flights);
  });

  it("follows the trip to its next tab without losing the keyboard focus", async () => {
    const { rerender } = render(shell({ tab: "flights", action: "Choose a flight" }));
    screen.getByRole("button", { name: "A flight" }).focus();
    rerender(shell(idle));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true"));
    expect(document.activeElement).toBe(screen.getByRole("tabpanel", { name: "Overview" }));
  });

  it("does not take the focus from the chat", async () => {
    const { rerender } = render(shell({ tab: "flights", action: "Choose a flight" }));
    const toggle = screen.getByRole("button", { name: "Collapse the sidebar" });
    toggle.focus();
    rerender(shell(idle));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true"));
    expect(document.activeElement).toBe(toggle);
  });
});

describe("stageOf", () => {
  const item = { kind: "flight", status: "approval" } as NonNullable<TripState["booking"]>["items"][number];

  it("puts an approval before anything else", () => {
    const flights = { ...initialTripState.flights, status: "ready" as const };
    expect(stageOf({ ...trip, flights })).toEqual({ tab: "flights", action: "Choose a flight" });
    expect(stageOf({ ...trip, flights, booking: { id: "1", running: true, items: [item] } })).toEqual({
      tab: "overview",
      action: "Approve the flight",
    });
  });

  it("points to the booking once everything is chosen, until it is booked", () => {
    const chosen = { status: "ready" as const, selectedId: "1" };
    const flights = { ...initialTripState.flights, ...chosen, options: [{ id: "1" }] } as unknown as TripState["flights"];
    const stays = { ...initialTripState.stays, ...chosen, options: [{ id: "1" }] } as unknown as TripState["stays"];
    expect(stageOf({ flights, stays, booking: null })).toEqual({ tab: "overview", action: "Go to booking" });
    const items = [{ ...item, status: "booked" as const }, { ...item, kind: "stay" as const, status: "booked" as const }];
    expect(stageOf({ flights, stays, booking: { id: "1", running: false, items } }).action).toBeNull();
  });

  it("points to a booking that was not confirmed", () => {
    const booking = { id: "1", running: false, items: [{ ...item, status: "unknown" as const }] };
    expect(stageOf({ ...trip, booking }).action).toBe("Settle the flight");
  });
});

describe("ActionButton", () => {
  function Approval({ onAction }: { onAction: () => Promise<string | null> }) {
    const [asking, setAsking] = useState(true);
    const next = useRef<HTMLDivElement>(null);
    const act = async () => {
      const refusal = await onAction();
      if (!refusal) setAsking(false);
      return refusal;
    };
    return (
      <div ref={next} tabIndex={-1} data-testid="item">
        {asking && <ActionButton next={next} onAction={act}>Approve</ActionButton>}
      </div>
    );
  }

  it("takes a double tap once, and says why nothing was done", async () => {
    let answer = (_refusal: string | null) => {};
    let taps = 0;
    render(<Approval onAction={() => new Promise((resolve) => ((taps += 1), (answer = resolve)))} />);
    const button = screen.getByRole("button", { name: "Approve" });
    await userEvent.dblClick(button);
    expect(taps).toBe(1);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    answer("The price has changed.");
    expect((await screen.findByRole("alert")).textContent).toBe("The price has changed.");
  });

  it("moves the focus on when it disappears", async () => {
    render(<Approval onAction={async () => null} />);
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("item")));
  });

  it("does nothing while it is blocked, but keeps the focus", async () => {
    let taps = 0;
    render(<ActionButton blocked onAction={async () => ((taps += 1), null)}>Book</ActionButton>);
    const button = screen.getByRole("button", { name: "Book" });
    await userEvent.click(button);
    expect(taps).toBe(0);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(button);
  });
});
