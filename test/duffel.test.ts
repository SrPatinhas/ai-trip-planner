import { afterEach, describe, expect, it, vi } from "vitest";
import { bestFlights } from "../src/domain/flights";
import { DemoFlights } from "../src/providers/demo-flights";
import { DuffelFlights } from "../src/providers/duffel";
import { flightProvider } from "../src/providers/flights";

const TOKEN = "duffel_test_example";
const query = {
  origin: "Lisbon",
  destination: "Rome",
  departOn: "2027-05-12",
  returnOn: "2027-05-16",
  travellers: 2,
};

const segment = (from: string, to: string, departing_at: string, arriving_at: string) => ({
  origin: { iata_code: from },
  destination: { iata_code: to },
  departing_at,
  arriving_at,
});

const offer = (id: string, total_amount: string, departOn = query.departOn) => ({
  id,
  live_mode: false,
  total_amount,
  total_currency: "EUR",
  expires_at: "2027-03-01T12:00:00Z",
  owner: { name: "Duffel Airways" },
  slices: [
    {
      duration: "PT5H30M",
      segments: [
        segment("LIS", "MAD", `${departOn}T08:00:00`, `${departOn}T10:20:00`),
        segment("MAD", "FCO", `${departOn}T11:30:00`, `${departOn}T14:30:00`),
      ],
    },
    {
      duration: "P1DT2H",
      segments: [segment("FCO", "LIS", "2027-05-16T18:00:00", "2027-05-17T20:00:00")],
    },
  ],
});

/** Answers Duffel requests from the given handlers and records them. */
function stubDuffel(offers: unknown[], places: Record<string, string> = { Lisbon: "LIS", Rome: "ROM" }) {
  const calls: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    const url = new URL(input);
    calls.push({ url, init });
    if (url.pathname === "/places/suggestions") {
      const name = url.searchParams.get("query")!;
      return Response.json({ data: places[name] ? [{ iata_code: places[name], name }] : [] });
    }
    return Response.json({ data: { offers } });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("DuffelFlights", () => {
  it("searches both directions for every traveller", async () => {
    const calls = stubDuffel([offer("off_1", "180.40")]);
    const [found] = await new DuffelFlights(TOKEN).search(query);

    const { init } = calls.find(({ url }) => url.pathname === "/air/offer_requests")!;
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(init.body as string).data).toMatchObject({
      slices: [
        { origin: "LIS", destination: "ROM", departure_date: "2027-05-12" },
        { origin: "ROM", destination: "LIS", departure_date: "2027-05-16" },
      ],
      passengers: [{ type: "adult" }, { type: "adult" }],
    });
    expect(found).toMatchObject({
      id: "off_1",
      price: { amount: 180.4, currency: "EUR" },
      outbound: { from: "LIS", to: "FCO", stops: 1, durationMinutes: 330 },
      inbound: { from: "FCO", to: "LIS", stops: 0, durationMinutes: 1560 },
    });
  });

  it("refuses a live token", () => {
    expect(() => new DuffelFlights("duffel_live_example")).toThrow(/Only Duffel test tokens/);
  });

  it("drops an offer that is not a test one", async () => {
    stubDuffel([{ ...offer("off_1", "10.00"), live_mode: true }]);
    expect(await new DuffelFlights(TOKEN).search(query)).toEqual([]);
  });

  it("explains an unknown place", async () => {
    stubDuffel([], { Rome: "ROM" });
    await expect(new DuffelFlights(TOKEN).search(query)).rejects.toThrow(/airport for "Lisbon"/);
  });

  it("keeps the token out of errors", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ errors: [{ code: "bad" }] }, { status: 500 }));
    const error = await new DuffelFlights(TOKEN).search(query).catch((cause: Error) => cause);
    expect(String(error)).toContain("500 (bad)");
    expect(JSON.stringify(error) + (error as Error).stack).not.toContain(TOKEN);
  });
});

it("says that the key is missing instead of inventing flights", () => {
  const env = { DEMO: "false" } as unknown as Env;
  expect(() => flightProvider(env)).toThrow(/DUFFEL_ACCESS_TOKEN is missing/);
});

it("keeps five flights on the right days, cheapest first", async () => {
  stubDuffel([
    offer("wrong-day", "1.00", "2027-05-13"),
    ...[60, 50, 40, 30, 20, 10].map((price) => offer(`off_${price}`, `${price}.00`)),
  ]);
  const offers = await new DuffelFlights(TOKEN).search(query);
  expect(bestFlights(offers, query).map(({ price }) => price.amount)).toEqual([10, 20, 30, 40, 50]);
});

it("gives demo places that start alike different airports", async () => {
  const search = (origin: string, destination: string) =>
    new DemoFlights().search({ ...query, origin, destination });
  for (const [origin, destination] of [["San Francisco", "Santiago"], ["Rome", "Rom"], ["東京", "大阪"]] as const) {
    const offers = await search(origin, destination);
    expect(bestFlights(offers, query)).toHaveLength(3);
    expect(offers[0]!.outbound.to).toMatch(/^[A-Z]{3}$/);
  }
  expect(bestFlights(await search("São Paulo", "sao paulo"), query)).toEqual([]);
});
