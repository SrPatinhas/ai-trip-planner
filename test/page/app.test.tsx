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
import { unsubscribeFromPush } from "../../src/lib/notifications";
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
vi.mock("../../src/lib/notifications", () => ({ unsubscribeFromPush: vi.fn(async () => {}) }));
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

it("renames a chat in a popup that starts with its name, and goes back to the destination", async () => {
  render(<App />);
  const id = await openId();
  await act(() => use(id, `trip-${id}`));
  const open = async (now: string) => {
    await userEvent.click(await screen.findByRole("button", { name: `Options for ${now}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    return screen.findByLabelText<HTMLInputElement>("Name");
  };
  const field = await open("Rome");
  expect(field.value).toBe("Rome");
  await userEvent.clear(field);
  await userEvent.type(field, "  Summer with friends {Enter}");
  expect(await screen.findByRole("button", { name: /^Summer with friends/ })).toBeTruthy();
  // What the agent reports later must not take the name away.
  await act(() => browser.describeConversation(id, { ...summary, destination: "Paris" }, true));
  expect(screen.getByRole("button", { name: /^Summer with friends/ })).toBeTruthy();
  await userEvent.clear(await open("Summer with friends"));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("button", { name: /^Paris/ })).toBeTruthy();
});

it("lists a new chat once something happened in it", async () => {
  render(<App />);
  const first = await openId();
  expect(screen.getByText(/appears here with your first message/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^New trip/ })).toBeNull();
  await act(() => use(first, `trip-${first}`));
  await userEvent.click(screen.getByRole("button", { name: "New chat" }));
  await waitFor(async () => expect(await openId()).not.toBe(first));
  expect(screen.queryByRole("button", { name: /^New trip/ })).toBeNull();
  const second = await openId();
  await act(() => browser.describeConversation(second, { destination: null, departOn: null, returnOn: null, lastMessageId: "m2" }, true));
  expect(await screen.findByRole("button", { name: /^New trip/ })).toBeTruthy();
});

describe("deleting one chat of the list", () => {
  const fillList = async () => {
    for (let count = 0; count < browser.MAX_CONVERSATIONS; count++) {
      const id = (await browser.startConversation())!;
      await browser.describeConversation(id, { ...summary, destination: `Place ${count}.` }, true);
      await browser.keepTrip(id, `trip-${id}`);
    }
  };

  const open = async () => {
    render(<App />);
    const first = await openId();
    await act(() => use(first, `trip-${first}`));
    const second = (await browser.startConversation())!;
    await act(async () => {
      await browser.describeConversation(second, { ...summary, destination: "Paris" }, true);
      await browser.keepTrip(second, `trip-${second}`);
    });
    await userEvent.click(await screen.findByRole("button", { name: "Options for Paris" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    return { first, second };
  };

  it("asks first, and leaves the open one alone", async () => {
    const { first, second } = await open();
    expect(await screen.findByRole("alertdialog", { name: 'Delete "Paris"?' })).toBeTruthy();
    expect(removed).toEqual([]);
    await userEvent.click(await screen.findByRole("button", { name: "Delete it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(removed).toEqual([second]);
    expect(await openId()).toBe(first);
    await waitFor(() => expect(screen.queryByText("Paris")).toBeNull());
  });

  it("opens a new chat behind the popup when the open one goes, without loading the page again", async () => {
    render(<App />);
    const first = await openId();
    await act(() => use(first, `trip-${first}`));
    localStorage.setItem("trip-planner:party", "{}");
    const order: string[] = [];
    vi.mocked(connectTrip).mockImplementation(async (id) => ({
      id, state: { tripId: `trip-${id}`, booking: null } as never, close: () => {},
      delete: async () => void order.push(id, screen.getByTestId("open").textContent!),
    }));
    await userEvent.click(await screen.findByRole("button", { name: "Options for Rome" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const now = await openId();
    expect(now).not.toBe(first);
    // The page had left the trip before anything was deleted.
    expect(order).toEqual([first, now]);
    expect((await browser.openBrowser())).toMatchObject({ openId: now, conversations: [{ id: now }] });
    expect(screen.queryByText("Rome")).toBeNull();
    // It was the only trip, and the new chat is none yet, so the traveller details go too.
    expect(localStorage.getItem("trip-planner:party")).toBeNull();
  });

  it("forgets the trip in this browser even when its notifications can't be turned off", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(unsubscribeFromPush).mockRejectedValueOnce(new Error("no service worker"));
    render(<App />);
    const first = await openId();
    await act(() => use(first, `trip-${first}`));
    await userEvent.click(await screen.findByRole("button", { name: "Options for Rome" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete it" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((await browser.openBrowser()).conversations.map(({ id }) => id)).not.toContain(first);
  });

  it("shows the bookings that would stay behind, and names them to the server", async () => {
    const booking = { running: false, items: [{ kind: "stay", title: "Hotel Lutetia", status: "booked", reference: "R1", approvalId: "ok-1" }] };
    const remove = vi.fn(async () => {});
    vi.mocked(connectTrip).mockImplementation(async (id) => ({ id, state: { tripId: `trip-${id}`, booking } as never, delete: remove, close: () => {} }));
    await open();
    expect(await screen.findByText("Confirmation code: R1")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Delete it anyway" }));
    await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith(["ok-1"]));
  });

  it("keeps the trip on the list when the server can't confirm", async () => {
    vi.mocked(connectTrip).mockImplementation(async (id) => ({
      id, state: { tripId: `trip-${id}`, booking: null } as never, close: () => {}, delete: async () => { throw new Error("offline"); },
    }));
    const { second } = await open();
    await userEvent.click(await screen.findByRole("button", { name: "Delete it" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/may not be deleted yet/);
    expect((await browser.openBrowser()).conversations.map(({ id }) => id)).toContain(second);
  });

  it.each([false, true])("keeps another tab's replacement when closing the dialog (confirmed: %s)", async (confirmed) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(connectTrip).mockImplementation(async (id) => ({
      id, state: { tripId: `trip-${id}`, booking: null } as never, close: () => {}, delete: async () => { throw new Error("offline"); },
    }));
    await fillList();
    render(<App />);
    const first = await openId();
    const last = `Place ${browser.MAX_CONVERSATIONS - 1}.`;
    await userEvent.click(await screen.findByRole("button", { name: `Options for ${last}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));

    const anotherTrip = (await browser.openBrowser()).conversations.find(({ id }) => id !== first)!;
    const replacement = await act(() => browser.startConversation(anotherTrip.id));
    if (confirmed) {
      await userEvent.click(await screen.findByRole("button", { name: "Delete it" }));
      await screen.findByRole("alert");
      expect(await openId()).toBe(replacement);
    }

    await act(async () => {
      await userEvent.click(screen.getByRole("button", { name: "Keep the trip" }));
    });
    expect((await browser.openBrowser()).conversations).toContainEqual(expect.objectContaining({ id: replacement }));
  });

  it("goes back to the trip when a full list has no room for its replacement after all", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(connectTrip).mockImplementation(async (id) => ({
      id, state: { tripId: `trip-${id}`, booking: null } as never, close: () => {}, delete: async () => { throw new Error("offline"); },
    }));
    await fillList();
    render(<App />);
    const first = await openId();
    const last = `Place ${browser.MAX_CONVERSATIONS - 1}.`;
    await userEvent.click(await screen.findByRole("button", { name: `Options for ${last}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete it" }));
    await screen.findByRole("alert");
    expect(await openId()).not.toBe(first);
    await userEvent.click(screen.getByRole("button", { name: /Keep the trip|Close/ }));
    await waitFor(async () => expect(await openId()).toBe(first));
    const after = await browser.openBrowser();
    expect(after.openId).toBe(first);
    expect(after.conversations).toHaveLength(browser.MAX_CONVERSATIONS);
  });
});

it("finishes when an earlier deletion ended after the page gave up on it", async () => {
  render(<App />);
  const first = await openId();
  await act(() => use(first, "trip-that-is-gone"));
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
