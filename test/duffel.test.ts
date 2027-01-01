import { afterEach, describe, expect, it, vi } from "vitest";
import { flightTerms } from "../src/agent/replies";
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
  it("keeps the time zones of the first and the last airport, for the calendar", async () => {
    const zoned = offer("off_1", "180.40");
    const [first, last] = zoned.slices[0]!.segments;
    Object.assign(first!.origin, { time_zone: "Europe/Lisbon" });
    Object.assign(first!.destination, { time_zone: "Europe/Madrid" });
    Object.assign(last!.destination, { time_zone: "Europe/Rome" });
    stubDuffel([zoned]);
    const [found] = await new DuffelFlights(TOKEN).search(query);
    expect(found!.outbound).toMatchObject({ departZone: "Europe/Lisbon", arriveZone: "Europe/Rome" });
    expect(found!.inbound).toMatchObject({ departZone: null, arriveZone: null });
  });

  it("says where the airports on the way are, but not when one is missing", async () => {
    const place = (iata_code: string, latitude?: number) => ({ iata_code, latitude, longitude: 1 });
    const found = offer("a", "100.00");
    const [first, second] = found.slices[0]!.segments;
    const withPlaces = (middle?: number) => ({ ...found, slices: [{ ...found.slices[0]!, segments: [{ ...first!, origin: place("LIS", 38), destination: place("MAD", middle) }, { ...second!, origin: place("MAD", middle), destination: place("FCO", 41) }] }, found.slices[1]!] });
    stubDuffel([withPlaces(40), withPlaces()]);
    const [known, unknown] = await new DuffelFlights("duffel_test_x").search(query);
    expect(known!.outbound.path).toEqual([{ code: "LIS", at: { lat: 38, lng: 1 } }, { code: "MAD", at: { lat: 40, lng: 1 } }, { code: "FCO", at: { lat: 41, lng: 1 } }]);
    expect(unknown!.outbound).not.toHaveProperty("path");
  });

  it("counts a stop without a change of plane as an airport on the way", async () => {
    const place = (iata_code: string, latitude: number) => ({ iata_code, latitude, longitude: 1 });
    const found = offer("a", "100.00");
    const withStop = (stop: object) => ({ ...found, slices: [{ ...found.slices[0]!, segments: [{ ...found.slices[0]!.segments[0]!, origin: place("LIS", 38), destination: place("FCO", 41), stops: [stop] }] }, found.slices[1]!] });
    stubDuffel([withStop({ airport: place("NCE", 43) }), withStop({ id: "stp_1" })]);
    const [known, unknown] = await new DuffelFlights("duffel_test_x").search(query);
    expect(known!.outbound).toMatchObject({ stops: 1, path: [{ code: "LIS" }, { code: "NCE" }, { code: "FCO" }] });
    expect(unknown!.outbound.stops).toBe(1);
    expect(unknown!.outbound).not.toHaveProperty("path");
  });

  it("includes both airports when a connection changes airports", async () => {
    const found = offer("transfer", "100.00");
    const [first, second] = found.slices[0]!.segments;
    const withTransfer = (latitude?: number) => ({
      ...found,
      slices: [{
        ...found.slices[0]!,
        segments: [
          { ...first!, origin: { iata_code: "LIS", latitude: 38.8, longitude: -9.1 }, destination: { iata_code: "LHR", latitude: 51.5, longitude: -0.5 } },
          { ...second!, origin: { iata_code: "LGW", latitude, longitude: -0.2 }, destination: { iata_code: "FCO", latitude: 41.8, longitude: 12.2 } },
        ],
      }, found.slices[1]!],
    });
    stubDuffel([withTransfer(51.1), withTransfer()]);
    const [known, unknown] = await new DuffelFlights(TOKEN).search(query);
    expect(known!.outbound.stops).toBe(1);
    expect(known!.outbound.path?.map(({ code }) => code)).toEqual(["LIS", "LHR", "LGW", "FCO"]);
    expect(unknown!.outbound).not.toHaveProperty("path");
  });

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

describe("what an airline states about a fare", () => {
  const terms = async (change: (found: ReturnType<typeof offer>) => object) => {
    stubDuffel([{ ...offer("off_1", "100.00"), ...change(offer("off_1", "100.00")) }]);
    return (await new DuffelFlights(TOKEN).search(query))[0]!;
  };
  const withBags = (lists: object[][]) => (found: ReturnType<typeof offer>) => {
    let at = 0;
    return { slices: found.slices.map((slice) => ({ ...slice, segments: slice.segments.map((one) => ({ ...one, passengers: [{ baggages: lists[at++] }] })) })) };
  };
  const checked = { type: "checked", quantity: 2 };
  const cabin = { type: "carry_on", quantity: 1 };

  it("counts only the bags that every flight of the trip includes", async () => {
    const flight = await terms(withBags([[checked, cabin], [{ ...checked, quantity: 1 }, cabin], [checked]]));
    expect(flight.terms!.bags).toEqual({ cabin: 0, checked: 1 });
    expect(flightTerms(flight).bags).toBe("1 checked bag each");
  });

  it("claims nothing about bags or terms that are not there", async () => {
    for (const change of [withBags([[], [], []]), withBags([[checked], [], [checked]]), () => ({})]) {
      expect((await terms(change)).terms).toEqual({ bags: null, refund: null, change: null });
    }
    expect(flightTerms(await terms(() => ({})))).toEqual({ bags: "Bags not stated", changes: "Changes not stated", refunds: "Refunds not stated" });
  });

  it("tells a free change from a fee that is not stated", async () => {
    const fee = (allowed: boolean, penalty_amount: string | null) => ({ allowed, penalty_amount, penalty_currency: penalty_amount && "EUR" });
    const said = async (change: object | null, refund: object | null) =>
      flightTerms(await terms(() => ({ conditions: { change_before_departure: change, refund_before_departure: refund } })));
    expect(await said(fee(true, "50.00"), fee(false, null))).toMatchObject({ changes: "Changes for €50.00", refunds: "No refunds" });
    expect(await said(fee(true, "0.00"), fee(true, null))).toMatchObject({ changes: "Free changes", refunds: "Refunds allowed, fee not stated" });
  });

  it("only takes a logo from a secure address", async () => {
    const logo = async (logo_symbol_url: string | null) => (await terms(() => ({ owner: { name: "Air", logo_symbol_url } }))).logo;
    expect(await logo("https://assets.duffel.com/a.svg")).toBe("https://assets.duffel.com/a.svg");
    for (const bad of ["javascript:alert(1)", "http://assets.duffel.com/a.svg", null]) expect(await logo(bad)).toBeNull();
  });
});
