import "fake-indexeddb/auto";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/components/app";
import { BookingsLeft } from "../../src/components/bookings-left";
import type { SidebarContent } from "../../src/components/layout/sidebar";
import { Sidebar } from "../../src/components/layout/sidebar";
import type { BookingItem } from "../../src/domain/booking";
import { connectTrip } from "../../src/lib/all-trips";
import * as browser from "../../src/lib/browser-id";

// The page of one trip needs the server. The sidebar is what matters here.
vi.mock("../../src/components/trip-app", () => ({
  TripApp: ({ id, sidebar }: { id: string; sidebar: SidebarContent }) => (
    <>
      <p data-testid="open">{id}</p>
      <Sidebar expanded {...sidebar} />
    </>
  ),
}));
vi.mock("../../src/lib/all-trips", () => ({ connectTrip: vi.fn() }));
vi.mock("../../src/lib/browser-id", async (original) => ({ ...(await original<typeof browser>()) }));

const removed: string[] = [];
const summary = { destination: "Rome", departOn: null, returnOn: null, lastMessageId: "m1" };
const openId = async () => (await screen.findByTestId("open")).textContent!;
/** Uses a conversation, so that it has a trip on the server. */
const use = async (id: string, tripId: string) => {
  await browser.describeConversation(id, summary, true);
  await browser.keepTrip(id, tripId);
};
/** The page loads again after this. Waiting for it keeps one test from cleaning up in the next one. */
const allForgotten = () => waitFor(() => expect(localStorage.getItem("trip-planner:name")).toBeNull());
const deleteAll = async () => {
  localStorage.setItem("trip-planner:name", "Test");
  await userEvent.click(screen.getByRole("button", { name: "Settings" }));
  await userEvent.click(await screen.findByRole("button", { name: "Delete all my data" }));
};

beforeEach(() => {
  vi.restoreAllMocks();
  globalThis.indexedDB = new IDBFactory();
  removed.length = 0;
  vi.mocked(connectTrip).mockImplementation(async (id) => ({
    id,
    state: { tripId: `trip-${id}`, booking: null } as never,
    delete: async () => void removed.push(id),
    close: () => {},
  }));
});

describe("with another tab", () => {
  it("shows the new conversation, also when the other tab opens one at the same moment", async () => {
    render(<App />);
    const first = await openId();
    await act(() => use(first, "trip-first"));
    const start = browser.startConversation;
    let started: string | undefined;
    vi.spyOn(browser, "startConversation").mockImplementation(async () => {
      started = await start();
      await browser.rememberOpen(first);
      return started;
    });
    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    await waitFor(async () => expect(await openId()).toBe(started));
    expect(started).not.toBe(first);
  });

  it("does not leave a trip that the other tab took off the list", async () => {
    render(<App />);
    const first = await openId();
    await act(() => use(first, "trip-first"));
    await act(async () => use((await browser.startConversation())!, "trip-second"));
    expect(screen.getByRole("button", { name: "New chat" })).toBeTruthy();
    await act(() => browser.forgetTrip(first, "trip-first"));
    expect(await screen.findByText(/open trip isn't saved/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New chat" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Rome/ }));
    expect(await openId()).toBe(first);
  });

  it("asks about a trip that the other tab starts while everything is deleted", async () => {
    render(<App />);
    const first = await openId();
    await act(() => use(first, `trip-${first}`));
    let second = "";
    vi.mocked(connectTrip).mockImplementationOnce(async (id) => ({
      id,
      state: { tripId: `trip-${id}`, booking: null } as never,
      delete: async () => {
        removed.push(id);
        second = (await browser.startConversation())!;
        await use(second, `trip-${second}`);
      },
      close: () => {},
    }));
    // Wait for local cleanup too: the server mock records deletion before IndexedDB finishes.
    localStorage.setItem("trip-planner:name", "Test");
    await deleteAll();
    await userEvent.click(await screen.findByRole("button", { name: "Delete everything" }));
    expect(await screen.findByText(/Another tab started a trip/)).toBeTruthy();
    expect(removed).toEqual([first]);
    expect((await browser.openBrowser()).conversations.map(({ id }) => id)).toEqual([second]);
    await userEvent.click(screen.getByRole("button", { name: "Delete everything" }));
    await allForgotten();
    expect(removed).toEqual([first, second]);
  });
});

it("finishes when an earlier deletion ended after the page gave up on it", async () => {
  render(<App />);
  const first = await openId();
  await act(() => use(first, "trip-that-is-gone"));
  localStorage.setItem("trip-planner:name", "Test");
  await deleteAll();
  await userEvent.click(await screen.findByRole("button", { name: "Delete everything" }));
  await allForgotten();
  expect((await browser.openBrowser()).conversations.map(({ id }) => id)).not.toContain(first);
  expect(screen.queryByText(/Another tab started a trip/)).toBeNull();
  expect(removed).toEqual([first]);
});

it("deletes the open trip when the browser saves nothing", async () => {
  globalThis.indexedDB = { open: () => { throw new Error("blocked"); } } as unknown as IDBFactory;
  render(<App />);
  const first = await openId();
  localStorage.setItem("trip-planner:party", "{}");
  await deleteAll();
  await userEvent.click(await screen.findByRole("button", { name: "Delete everything" }));
  await waitFor(() => expect(localStorage.getItem("trip-planner:party")).toBeNull());
  expect(removed).toEqual([first]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows what the provider calls a booking that is not confirmed", () => {
  const item = { kind: "stay", title: "Hotel", status: "unknown", providerId: "abc-1", approvalId: "a" } as BookingItem;
  render(<BookingsLeft bookings={[item]} />);
  expect(screen.getByText(/calls it abc-1/)).toBeTruthy();
});
