import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import type { PlaceOption, PlaceQuestion, Sight } from "../../src/domain/place-choice";
import { quickActions } from "../../src/lib/quick-actions";

const nothing = async () => null;
const photo = (name: string) => ({ url: `https://thumb.wikimedia.org/${name}.jpg`, author: "Jo", license: "CC0", page: `https://commons.wikimedia.org/wiki/${name}` });
const sights: Sight[] = [{ name: "Buracona", text: "Bay", photo: photo("a") }, { name: "Pedra de Lume", text: "Crater", photo: photo("b") }];
const option = (city: string, code: string, lat: number, changes: Partial<PlaceOption> = {}): PlaceOption => ({
  name: `${city}, Cape Verde`, city, known: null, code, airport: `${city} Airport`, at: { lat, lng: -23 }, km: null, about: null, guide: null, sights: [], ...changes,
});
const question = (changes: Partial<PlaceQuestion> = {}): PlaceQuestion => ({
  id: "q", field: "destination", place: "Cape Verde", problem: "country", at: null, loading: false,
  options: [option("Espargos", "SID", 16.7, { known: "Sal", about: "An island.", guide: "https://en.wikivoyage.org/wiki/Sal", sights }), option("Praia", "RAI", 14.9)],
  ...changes,
});
const trip = (asked: PlaceQuestion, changes: Partial<TripState> = {}): TripState => ({ ...initialTripState, details: { ...initialTripState.details, destination: "Cape Verde" }, placeQuestion: asked, ...changes });
const chat = (state: TripState, onPlace = vi.fn(nothing)) => (
  <Chat conversationId="p" trip={state} onSend={async () => null} onChoose={nothing} onSearch={nothing} onPlace={onPlace} onPlanner={() => {}} onView={nothing} dates={{ onAdd: nothing, onChoose: nothing, onPrice: nothing, onRemove: nothing, onTake: nothing }} />
);
const card = (name: string) => within(screen.getByRole("listitem", { name }));
const map = () => within(screen.getByRole("group", { name: "Map of the places" }));
beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
});

describe("the places to choose from", () => {
  it("are on cards, and one is chosen with a button", async () => {
    const onPlace = vi.fn(nothing);
    render(chat(trip(question()), onPlace));
    expect(card("Espargos (Sal)").getByText(/Espargos Airport \(SID\)/)).toBeTruthy();
    expect(card("Espargos (Sal)").getByRole("link", { name: /Wikivoyage about Espargos/ }).getAttribute("href")).toBe("https://en.wikivoyage.org/wiki/Sal");
    await userEvent.click(card("Espargos (Sal)").getByRole("button", { name: "Choose Espargos (Sal)" }));
    expect(onPlace).toHaveBeenCalledWith("destination", "Espargos, Cape Verde");
  });

  it("are on the map, where a pin shows its card", async () => {
    render(chat(trip(question())));
    expect(map().getByRole("link", { name: /OpenStreetMap/ })).toBeTruthy();
    const pin = map().getByRole("button", { name: "2. Praia" });
    await userEvent.click(pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0]).toBe(screen.getByRole("listitem", { name: "Praia" }));
  });

  it("have a small carousel of what to see, with a credit for each photo", async () => {
    render(chat(trip(question())));
    const sal = card("Espargos (Sal)");
    expect(sal.getByRole("img", { name: "Buracona" }).getAttribute("src")).toContain("a.jpg");
    await userEvent.click(sal.getByRole("button", { name: /Next sight/ }));
    expect(sal.getByRole("img", { name: "Pedra de Lume" })).toBeTruthy();
    expect(sal.getByText("2 of 2")).toBeTruthy();
    expect(sal.getByRole("link", { name: "Jo, CC0" }).getAttribute("href")).toContain("/b");
    await userEvent.click(sal.getByRole("button", { name: /Next sight/ }));
    expect(sal.getByRole("img", { name: "Buracona" })).toBeTruthy();
    expect(card("Praia").queryByRole("button", { name: /Next sight/ })).toBeNull();
  });

  it("say that the photos are on their way", () => {
    render(chat(trip(question({ loading: true }))));
    expect(card("Praia").getByText("Looking for what to see…")).toBeTruthy();
  });

  it("tell a screen reader once when they are ready", () => {
    const { rerender } = render(chat(trip(question({ loading: true }))));
    const region = screen.getByRole("region", { name: "Places to choose from" });
    const status = within(region).getByRole("status");
    expect(status.textContent).toBe("Looking for what to see…");
    rerender(chat(trip(question())));
    expect(within(region).getByRole("status")).toBe(status);
    expect(status.textContent).toBe("The cards are ready.");
  });

  it("show how far they are from a town without an airport", () => {
    render(chat(trip(question({ problem: "near", at: { lat: 15, lng: -23 }, options: [option("Praia", "RAI", 14.9, { km: 22 })] }))));
    expect(card("Praia").getByText(/22 km from Cape Verde/)).toBeTruthy();
    expect(map().getByText("Cape Verde")).toBeTruthy();
  });

  it("keep the pins when the map can't be loaded, and ask no map service in the demo", () => {
    const { container, rerender } = render(chat(trip(question())));
    const tiles = () => container.querySelectorAll('img[src*="openstreetmap"]');
    const before = tiles().length;
    expect(before).toBeGreaterThan(0);
    fireEvent.error(tiles()[0]!);
    expect(tiles()).toHaveLength(before - 1);
    expect(map().getAllByRole("button")).toHaveLength(2);
    rerender(chat(trip(question(), { demo: true })));
    expect(tiles()).toHaveLength(0);
  });

  it("are not also buttons above the message box, and go once the trip goes elsewhere", () => {
    expect(quickActions(trip(question()))).toEqual([]);
    render(chat(trip(question(), { details: { ...initialTripState.details, destination: "Rome" } })));
    expect(screen.queryByRole("region", { name: "Places to choose from" })).toBeNull();
  });
});
