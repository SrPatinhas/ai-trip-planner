import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOnTrip } from "../src/agent/experiences";
import type { TripAgent } from "../src/agent/trip-agent";
import { itemsToBook } from "../src/agent/booking-items";
import type { Booking, ItemStatus } from "../src/domain/booking";
import { categoriesOf, type Experience, filterExperiences } from "../src/domain/experiences";
import { DemoExperiences, experienceProvider } from "../src/providers/experiences";
import { ViatorExperiences } from "../src/providers/viator";
import { DEPART, RETURN } from "./dates";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PLACES = [
  { destinationId: 1, name: "Italy", type: "COUNTRY" },
  { destinationId: 2, name: "USA", type: "COUNTRY" },
  { destinationId: 10, name: "Tuscany", type: "REGION", parentDestinationId: 1 },
  { destinationId: 11, name: "South Carolina", type: "STATE", parentDestinationId: 2 },
  { destinationId: 519, name: "Florence", type: "CITY", parentDestinationId: 10 },
  { destinationId: 520, name: "Florence", type: "CITY", parentDestinationId: 11 },
  { destinationId: 12, name: "New York", type: "STATE", parentDestinationId: 2 },
  { destinationId: 540, name: "New York City", type: "CITY", parentDestinationId: 12 },
  { destinationId: 541, name: "Washington DC", type: "CITY", parentDestinationId: 2 },
  { destinationId: 530, name: "Portland", type: "CITY", parentDestinationId: 2, iataCodes: ["PDX"] },
  { destinationId: 531, name: "Portland", type: "CITY", parentDestinationId: 2, iataCodes: ["PWM"] },
];
const PRODUCT = {
  productCode: "1P1",
  title: "Wine tasting",
  description: "Taste\n\n  wine.",
  images: [{ isCover: false, variants: [{ url: "https://media.example/other.jpg", width: 500 }] }, { isCover: true, variants: [{ url: "https://media.example/big.jpg", width: 720 }, { url: "https://media.example/tiny.jpg", width: 100 }, { url: "https://media.example/card.jpg", width: 480 }] }],
  reviews: { totalReviews: 73, combinedAverageRating: 4.972603 },
  duration: { variableDurationFromMinutes: 120, variableDurationToMinutes: 180 },
  pricing: { summary: { fromPrice: 35.5 }, currency: "EUR" },
  productUrl: "https://www.viator.com/tours/x?mcid=1&pid=P2&medium=api",
  flags: ["FREE_CANCELLATION"],
  tags: [7, 8],
};

function stubViator(found: object[] = [PRODUCT], { labels = true, status = 200, places = PLACES } = {}) {
  const searches: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    const { pathname } = new URL(input);
    if (pathname.endsWith("/destinations")) return Response.json({ destinations: places });
    if (pathname.endsWith("/tags")) return labels ? Response.json({ tags: [{ tagId: 7, allNamesByLocale: { en: "Wine Tastings" } }] }) : new Response(null, { status: 500 });
    searches.push({ headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    return status === 200 ? Response.json({ products: found, totalCount: found.length }) : Response.json({}, { status });
  });
  return searches;
}
const query = { place: "Florence", country: "IT", from: "2027-05-12", to: "2027-05-16" };
const search = (changes = {}) => new ViatorExperiences("example").search({ ...query, ...changes });

describe("the search on Viator", () => {
  it("looks in the right country, for the days of the stay, in euros", async () => {
    const searches = stubViator();
    await search();
    expect(searches[0]!.body).toMatchObject({ filtering: { destination: "519", startDate: "2027-05-12", endDate: "2027-05-16" }, currency: "EUR" });
    expect(searches[0]!.headers).toMatchObject({ "exp-api-key": "example", Accept: "application/json;version=2.0" });
    await search({ place: "Florence, United States", country: "US" });
    await search({ place: "Portland (PWM), United States", country: "US" });
    expect(searches.slice(1).map(({ body }) => (body.filtering as { destination: string }).destination)).toEqual(["520", "531"]);
  });

  it.each([["New York", "540"], ["Washington", "541"]])("looks up the Viator city name for %s", async (place, destination) => {
    const searches = stubViator();
    await search({ place, country: "US" });
    expect(searches[0]!.body).toMatchObject({ filtering: { destination } });
  });

  it("accepts a unique city in the country when Viator has no airport codes for it", async () => {
    const searches = stubViator([PRODUCT], { places: [PLACES[1]!, { destinationId: 530, name: "Portland", type: "CITY", parentDestinationId: 2 }] });
    await search({ place: "Portland (PDX), United States", country: "US" });
    expect(searches[0]!.body).toMatchObject({ filtering: { destination: "530" } });
  });

  it("reports the airport mismatch when a unique city's codes do not include it", async () => {
    const searches = stubViator([PRODUCT], { places: PLACES.filter(({ destinationId }) => destinationId !== 530) });
    await expect(search({ place: "Portland (PDX), United States", country: "US" })).rejects.toThrow("couldn't match the airport PDX for Portland");
    expect(searches).toEqual([]);
  });

  it("never guesses between places with the same name", async () => {
    const searches = stubViator();
    await expect(search({ country: null })).rejects.toThrow("more than one Florence");
    await expect(search({ place: "Portland", country: "US" })).rejects.toThrow("more than one Portland");
    await expect(search({ country: "FR" })).rejects.toThrow("lists nothing under the name Florence");
    await expect(search({ place: "Italy" })).rejects.toThrow("lists nothing");
    expect(searches).toEqual([]);
  });

  it("reads what a card shows, and leaves the link as it came", async () => {
    stubViator();
    expect(await search()).toEqual([{
      id: "1P1", title: "Wine tasting", description: "Taste wine.", photo: "https://media.example/card.jpg",
      minutes: { from: 120, to: 180 }, price: { amount: 35.5, currency: "EUR" }, rating: 5, reviews: 73,
      freeCancellation: true, categories: ["Food and drink"], url: PRODUCT.productUrl,
    }]);
  });

  it("fills in nothing that Viator leaves out", async () => {
    stubViator([{ productCode: "2", title: "Walk", pricing: PRODUCT.pricing, productUrl: PRODUCT.productUrl }], { labels: false });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await search()).toMatchObject([{ description: "", photo: null, minutes: null, rating: null, reviews: 0, freeCancellation: false, categories: [] }]);
  });

  it("drops what has no price, or a link to anywhere else", async () => {
    stubViator([
      { ...PRODUCT, pricing: null },
      { ...PRODUCT, productUrl: "https://viator.com.example.com/x" },
      { ...PRODUCT, productUrl: "javascript:alert(1)" },
      { ...PRODUCT, productUrl: "http://www.viator.com/x" },
      { ...PRODUCT, productUrl: null },
    ]);
    expect(await search()).toEqual([]);
  });

  it("explains a refused key and a busy service", async () => {
    stubViator([], { status: 401 });
    await expect(search()).rejects.toThrow("Viator refused the key");
    stubViator([], { status: 429 });
    await expect(search()).rejects.toThrow("too busy");
  });

  it("says that the key is missing instead of inventing something", () => {
    expect(() => experienceProvider({ DEMO: "false" } as Env)).toThrow("VIATOR_API_KEY is missing");
  });
});

it("filters by what is known only", () => {
  const one = (id: string, changes: Partial<Experience>) => ({ id, minutes: null, categories: [], price: { amount: 30, currency: "EUR" }, ...changes }) as unknown as Experience;
  const all = [one("short", { minutes: { from: 60, to: 180 } }), one("half", { minutes: { from: 240, to: 240 }, categories: ["Outdoors"] }), one("long", { minutes: { from: 480, to: 480 }, price: { amount: 90, currency: "EUR" } }), one("open", {}), one("pounds", { price: { amount: 5, currency: "GBP" } })];
  const ids = (filter: object) => filterExperiences(all, { category: null, length: null, maxPrice: null, ...filter }).map(({ id }) => id);
  expect(ids({})).toHaveLength(5);
  expect([ids({ length: "short" }), ids({ length: "medium" }), ids({ length: "long" })]).toEqual([["short"], ["half"], ["long"]]);
  expect(ids({ maxPrice: 50 })).toEqual(["short", "half", "open"]);
  expect(ids({ category: "Outdoors" })).toEqual(["half"]);
  expect(categoriesOf(["Party Planning", "Startup Visits"])).toEqual([]);
});

/** A trip in the demo with everything chosen, and with bookings in these states. */
async function start(flight: ItemStatus = "booked", stay: ItemStatus = "booked") {
  const agent = exports.TripAgent.getByName(crypto.randomUUID());
  const state = () => runInDurableObject(agent, (instance: TripAgent) => instance.state);
  await agent.setTimeZone("Europe/Lisbon", true);
  await agent.updateDetails({ origin: "Lisbon", destination: "Rome", departOn: DEPART, returnOn: RETURN, travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 });
  await agent.selectFlight("demo-flight-1", (await state()).flights.searchId);
  await agent.selectStay("demo-stay-1", (await state()).stays.searchId);
  const setStatus = (statuses: Record<string, ItemStatus>) =>
    runInDurableObject(agent, (instance: TripAgent) => {
      const items = (instance.state.booking?.items ?? itemsToBook({ ...instance.state, booking: null })).map((item) => ({ ...item, status: statuses[item.kind]!, approvalId: `approve-${item.kind}`, providerId: "example" }));
      instance.setState({ ...instance.state, booking: { id: "b", running: false, items } as Booking });
    });
  await setStatus({ flight, stay });
  return { agent, state, setStatus, last: async () => (await state()).messages.at(-1)!.text };
}

describe("experiences in a trip", () => {
  it.each([["booked", "failed"], ["unknown", "booked"], ["booked", "booking"]] as const)("wait for the provider to confirm everything (flight %s, stay %s)", async (flight, stay) => {
    const find = vi.spyOn(DemoExperiences.prototype, "search");
    const { agent, state } = await start(flight, stay);
    expect(await agent.findExperiences("stay")).toContain("once your flight and every stay are booked");
    expect(find).not.toHaveBeenCalled();
    expect((await state()).experiences.status).toBe("idle");
  });

  it("are looked for where and when the trip is, and change the total", async () => {
    const find = vi.spyOn(DemoExperiences.prototype, "search");
    const { agent, state, last } = await start();
    expect(await agent.findExperiences("stay")).toBeNull();
    expect(find.mock.calls[0]![0]).toEqual({ place: "Rome", from: DEPART, to: RETURN, country: "IT" });
    const { experiences } = await state();
    const [walk, food] = experiences.options;
    const total = async () => Number(/about €([\d,.]+)/.exec(await last())![1]!.replace(",", ""));

    expect(await agent.addExperience(walk!.id, experiences.searchId)).toBeNull();
    expect(await last()).toContain("It isn't booked: you do that on Viator.");
    const one = await total();
    await agent.addExperience(food!.id, experiences.searchId);
    // Two travellers at 45 euros each.
    expect(await total()).toBeCloseTo(one + 90, 2);
    await agent.removeExperience(food!.id);
    expect(await total()).toBeCloseTo(one, 2);
    expect((await state()).added.map(({ id }) => id)).toEqual([walk!.id]);
    expect((await state()).booking!.items).toHaveLength(2);
  });

  it("are not added twice, or from an older list", async () => {
    const { agent, state } = await start();
    await agent.findExperiences("stay");
    const { searchId, options } = (await state()).experiences;
    await agent.addExperience(options[0]!.id, searchId);
    expect(await agent.addExperience(options[0]!.id, searchId)).toBe("That is already in your trip.");
    await agent.findExperiences("stay", DEPART);
    expect((await state()).experiences.visit).toEqual({ place: "Rome", country: "IT", from: DEPART, to: DEPART });
    expect(await agent.addExperience(options[1]!.id, searchId)).toContain("The list has changed");
    expect((await state()).added).toHaveLength(1);
  });

  it("stay in the plan after a cancellation, but no longer count once the trip moves", async () => {
    const { agent, state, setStatus, last } = await start();
    await agent.findExperiences("stay");
    const { searchId, options } = (await state()).experiences;
    await agent.addExperience(options[0]!.id, searchId);
    await setStatus({ flight: "cancelled", stay: "cancelled" });
    expect(await agent.addExperience(options[1]!.id, searchId)).toContain("The list has changed");
    await agent.updateDetails({ destination: "Paris" });
    const after = await state();
    expect(after.added).toHaveLength(1);
    expect(isOnTrip(after, after.added[0]!.visit)).toBe(false);
    await agent.removeExperience(options[0]!.id);
    expect(await last()).toContain("I removed");
  });

  it("refuse a day or place that is not in the trip", async () => {
    const { agent } = await start();
    await runInDurableObject(agent, async (instance: TripAgent) => {
      await expect(instance.findExperiences("stay", "2020-01-01")).rejects.toThrow("Unknown place or day");
      await expect(instance.findExperiences("stay-nowhere")).rejects.toThrow("Unknown place or day");
    });
  });

  it("say why a search found nothing", async () => {
    const { agent, state } = await start();
    vi.spyOn(DemoExperiences.prototype, "search").mockResolvedValue([]);
    await agent.findExperiences("stay");
    expect((await state()).experiences).toMatchObject({ status: "failed", problem: "I found nothing to do in Rome on those days." });
  });
});
