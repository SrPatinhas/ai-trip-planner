import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { Chat } from "../../src/components/chat";
import { type DateResearch, noTask, planResearch, type SearchTask, tally } from "../../src/domain/date-research";
import { quickActions } from "../../src/lib/quick-actions";
import { ExchangeContext } from "../../src/lib/use-money";

const nothing = async () => null;
const found = (...amounts: number[]): SearchTask => ({ status: "done", prices: tally(amounts.map((amount) => ({ amount, currency: "EUR" }))), problem: null });
const failed: SearchTask = { status: "failed", prices: [], problem: "No flights on these days." };
const planned = planResearch([{ month: "2027-05" }, { departOn: "2027-06-09", returnOn: null }], 4, "2027-01-01");
const research = (changes: Partial<DateResearch> = {}): DateResearch => ({
  id: "r", status: "ready", wishes: [], nights: 4, onlyFirst: false,
  trip: { origin: "Lisbon", destination: "Rome", travellers: 2, stayType: "hotel", stayArea: "anywhere" },
  options: planned.map((option) => ({
    ...option,
    dates: option.dates.map((one, index) => ({ ...one, flights: index === 2 ? failed : found(100 + index * 10, 400), stays: found(300 - index * 20, 1000) })),
  })),
  ...changes,
});
const trip = (found: DateResearch, busy = false): TripState => ({ ...initialTripState, busy, research: found });
const chat = (state: TripState, onTake = vi.fn(async () => null)) => (
  <Chat conversationId="r" trip={state} onSend={async () => null} onChoose={nothing} onSearch={nothing} onPlace={nothing} onPlanner={() => {}} onView={nothing} dates={{ onAdd: nothing, onChoose: nothing, onPrice: nothing, onRemove: nothing, onTake }} />
);
beforeEach(() => void (Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo));

describe("the cards of a comparison", () => {
  const card = (name: string) => within(screen.getByRole("listitem", { name }));
  const cells = (name: string, row: string) => within(card(name).getByRole("row", { name: new RegExp(`^${row}`) })).getAllByRole("cell").map(({ textContent }) => textContent);

  it("show the lowest, average and highest price of flights and stays", () => {
    render(chat(trip(research())));
    expect(cells("9 – 13 Jun 2027", "Flights")).toEqual(["€100.00", "€250.00", "€400.00"]);
    expect(cells("9 – 13 Jun 2027", "Stays")).toEqual(["€300.00", "€650.00", "€1,000.00"]);
    expect(card("May 2027").getByText(/From 14 flight prices and 16 stay prices, for 7 of 8 dates/)).toBeTruthy();
    expect(card("May 2027").getByText("No flights on these days.")).toBeTruthy();
    expect(card("May 2027").getByText("Lowest total")).toBeTruthy();
    expect(screen.getAllByText("Test prices")).toHaveLength(2);
  });

  it("say how long each option is, and when a fee is missing", () => {
    const options = planResearch([{ departOn: "2027-05-01", returnOn: "2027-05-08" }, { departOn: "2027-06-01", returnOn: "2027-06-06" }], 4, "2027-01-01");
    const withFee = options.map((option, index) => ({ ...option, dates: option.dates.map((one) => ({ ...one, flights: found(100), stays: { ...found(200), ...(index && { fees: 1, feePrices: tally([{ amount: 20, currency: "USD" }]) }) } })) }));
    render(chat(trip(research({ options: withFee }))));
    expect(card("1 – 8 May 2027").getByText(/7 nights, 2 travellers/)).toBeTruthy();
    expect(card("1 – 6 Jun 2027").getByText(/5 nights, 2 travellers/)).toBeTruthy();
    expect(card("1 – 8 May 2027").queryByText(/another currency/)).toBeNull();
    expect(card("1 – 6 Jun 2027").getByText(/Fees payable at the stay: .*20[.]00/)).toBeTruthy();
    expect(card("1 – 6 Jun 2027").queryByText(/lowest together/i)).toBeNull();
  });

  it.each([
    { currency: "GBP", rate: 0.8, expected: "31.25 to ≈ US$62.50" },
    { currency: "CAD", rate: 1.5, expected: "16.67 to ≈ US$33.33" },
  ])("show the $currency fee range in the chosen currency", ({ currency, rate, expected }) => {
    const options = planResearch([{ departOn: "2027-05-01", returnOn: "2027-05-08" }, { departOn: "2027-06-01", returnOn: "2027-06-06" }], 4, "2027-01-01")
      .map((option) => ({ ...option, dates: option.dates.map((one) => ({ ...one, flights: found(100), stays: { ...found(200), fees: 2, feePrices: tally([{ amount: 20, currency }, { amount: 40, currency }]) } })) }));
    render(
      <ExchangeContext value={{ to: "USD", date: "2027-01-01", rates: { USD: 1.25, [currency]: rate } }}>
        {chat(trip(research({ options })))}
      </ExchangeContext>,
    );
    expect(card("1 – 8 May 2027").getByText(/Fees payable at the stay:/).textContent?.replaceAll("\u00a0", " "))
      .toContain(`which is not in these prices. Fees payable at the stay: ≈ US$${expected}.`);
  });

  it("choose the best dates, or another one of the month", async () => {
    const onTake = vi.fn(async () => null);
    render(chat(trip(research()), onTake));
    await userEvent.click(card("May 2027").getByRole("button", { name: /the best dates in May 2027/ }));
    expect(onTake).toHaveBeenLastCalledWith("r", "1", null);
    await userEvent.click(card("May 2027").getByRole("button", { name: "Other dates in May 2027" }));
    const others = within(card("May 2027").getByRole("list", { name: "Other dates in May 2027" })).getAllByRole("listitem");
    // The best one is above, and one had no flights.
    expect(others).toHaveLength(6);
    await userEvent.click(within(others[0]!).getByRole("button", { name: "Choose 4 – 8 May 2027" }));
    expect(onTake).toHaveBeenLastCalledWith("r", "1", "2027-05-04");
  });
});

describe("the agents at work", () => {
  const running = research({
    status: "searching",
    options: planned.map((option) => ({ ...option, dates: option.dates.map((one, index) => (index === 0 ? { ...one, flights: found(1), stays: { ...noTask, status: "searching" as const } } : one)) })),
  });

  it("are in a dropdown below the status, each with its tasks, and not read out", async () => {
    render(chat(trip(running, true)));
    const status = screen.getByText("Comparing dates…");
    const agents = screen.getByRole("button", { name: "2 agents searching" });
    expect(status.closest("[aria-live]")!.contains(agents)).toBe(false);
    // Only how many still search is read out, not every task.
    expect(screen.getByText("2 agents searching").getAttribute("aria-live")).toBe("polite");
    expect(agents.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(agents);
    await userEvent.click(screen.getByRole("button", { name: /^May 2027/ }));
    const tasks = within(screen.getByRole("list", { name: "Searches for May 2027" })).getAllByRole("listitem");
    expect(tasks).toHaveLength(8);
    expect(tasks[0]!.textContent).toBe("4 – 8 May 2027: flights found, searching stays");
    expect(tasks[1]!.textContent).toContain("waiting");
  });

  it("are gone when the cards are there", async () => {
    const { rerender } = render(chat(trip(running, true)));
    rerender(chat(trip(research())));
    await waitFor(() => expect(screen.queryByRole("button", { name: /agents? searching/ })).toBeNull());
    expect(screen.getByRole("region", { name: "Months and dates to choose from" })).toBeTruthy();
  });
});

it("offers what fits the comparison", () => {
  const labels = (changes: Partial<DateResearch>) => quickActions(trip(research(changes))).map(({ label }) => label);
  expect(labels({})).toEqual(["Close the comparison"]);
  expect(labels({ status: "stopped" })).toEqual(["Compare the dates again", "Don't compare"]);
  expect(labels({ status: "waiting" })).toEqual(["Don't compare dates"]);
});
