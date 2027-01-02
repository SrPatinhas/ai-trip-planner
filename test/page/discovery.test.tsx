import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { DiscoverForm } from "../../src/components/chat/discover-form";
import type { Discovery } from "../../src/domain/discovery";
import { workingOn } from "../../src/lib/working";

const nothing = async () => null;
const discovery: Discovery = {
  id: "d", status: "ready", step: "checks", seen: [],
  request: { known: "month", place: null, month: "2027-05", departOn: null, nights: 4, origin: "Lisbon", travellers: 2, mood: null },
  ideas: [
    { id: "1", place: "Tbilisi, Georgia", departOn: "2027-05-18", returnOn: "2027-05-22", title: "Wine and baths", why: "The hills are green.", todo: ["Visit the baths"], sources: [{ title: "A guide", url: "https://example.com/a" }], weather: { high: 23, rainDays: 9 }, photo: { url: "https://upload.wikimedia.org/a.jpg", author: "Ana", license: "CC BY 4.0", page: "https://commons.wikimedia.org/a" }, flight: { amount: 240, currency: "EUR" } },
    { id: "2", place: "Siena, Italy", departOn: "2027-05-18", returnOn: "2027-05-22", title: "", why: "It is calm.", todo: [], sources: [], weather: null, photo: null, flight: null },
  ],
};
const ideas = { onOpen: vi.fn(), onTake: vi.fn(nothing), onOthers: vi.fn(nothing) };
const chat = (changes: Partial<TripState> = {}) => (
  <Chat conversationId="r" trip={{ ...initialTripState, ...changes }} onSend={nothing} onChoose={nothing} onSearch={nothing} onPlace={nothing} onPlanner={() => {}} onView={nothing} ideas={ideas}
    dates={{ onAdd: nothing, onChoose: nothing, onPrice: nothing, onRemove: nothing, onTake: nothing }} />
);
beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
});

it("offers a surprise in an empty chat only", async () => {
  const { rerender } = render(chat());
  await userEvent.click(screen.getByRole("button", { name: "Discover and surprise me" }));
  expect(ideas.onOpen).toHaveBeenCalledOnce();
  rerender(chat({ discovery }));
  expect(screen.queryByRole("button", { name: "Discover and surprise me" })).toBeNull();
});

describe("the ideas", () => {
  const card = (name: string) => within(screen.getByRole("listitem", { name }));

  it("say why, what to do, what a flight costs and where that comes from", () => {
    render(chat({ discovery }));
    const first = card("Tbilisi, Georgia");
    for (const text of ["Wine and baths", "The hills are green.", "Visit the baths", "€240.00", "Test price", /around 23 °C by day, rain on 9 days/, "18 – 22 May 2027"]) expect(first.getByText(text)).toBeTruthy();
    expect(first.getByRole("link", { name: /A guide/ }).getAttribute("href")).toBe("https://example.com/a");
    expect(first.getByRole("link", { name: "Ana, CC BY 4.0" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open-Meteo" })).toBeTruthy();
  });

  it("say when something is missing", () => {
    render(chat({ discovery }));
    expect(card("Siena, Italy").getByText("No flight price found")).toBeTruthy();
    expect(card("Siena, Italy").getByText(/From the AI itself/)).toBeTruthy();
  });

  it("can be chosen, changed for others and closed", async () => {
    render(chat({ discovery }));
    await userEvent.click(screen.getByRole("button", { name: "Choose Siena, Italy" }));
    await userEvent.click(screen.getByRole("button", { name: "Show me others" }));
    await userEvent.click(screen.getByRole("button", { name: "Close the ideas" }));
    expect(ideas.onTake.mock.calls).toEqual([["d", "2"], ["d", null]]);
    expect(ideas.onOthers).toHaveBeenCalledWith("d");
  });

  it("are named by their month when the place is known", () => {
    render(chat({ discovery: { ...discovery, request: { ...discovery.request, known: "place", place: "Tbilisi, Georgia" } } }));
    expect(screen.getAllByRole("button", { name: "Choose May 2027" })).toHaveLength(2);
  });
});

describe("the questions", () => {
  const form = (details = {}, onDiscover = vi.fn(nothing as () => Promise<string | null>)) => {
    render(<DiscoverForm trip={{ ...initialTripState, details: { ...initialTripState.details, ...details } }} onDiscover={onDiscover} onClose={() => {}} />);
    return onDiscover;
  };

  it("ask for a mood when the place is open, and send numbers", async () => {
    const onDiscover = form({ origin: "Lisbon" });
    await userEvent.click(screen.getByRole("radio", { name: "Beach" }));
    await userEvent.click(screen.getByRole("button", { name: "Surprise me" }));
    expect(onDiscover).toHaveBeenCalledWith(expect.objectContaining({ known: "month", mood: "beach", nights: 4, travellers: 2, origin: "Lisbon" }));
  });

  it("start with the place of the trip, and ask for no mood then", async () => {
    const onDiscover = form({ origin: "Lisbon", destination: "Rome" });
    expect((screen.getByLabelText("Place") as HTMLInputElement).value).toBe("Rome");
    expect(screen.queryByRole("radio", { name: "Beach" })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "I know the day" }));
    expect(screen.getByLabelText("Leave")).toBeTruthy();
    expect(onDiscover).not.toHaveBeenCalled();
  });

  it("show why it didn't work, next to the button", async () => {
    form({ origin: "Lisbon" }, vi.fn(async () => "Choose a month that isn't over yet."));
    await userEvent.click(screen.getByRole("button", { name: "Surprise me" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/isn't over/));
  });
});

it("says what is happening", () => {
  const at = (step: Discovery["step"]) => workingOn({ ...initialTripState, busy: true, discovery: { ...discovery, status: "searching", step } });
  expect([at("web"), at("ideas"), at("checks")]).toEqual(["Searching the web…", "Choosing ideas…", "Checking weather and flights…"]);
});
