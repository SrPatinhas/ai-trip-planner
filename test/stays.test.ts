import { WebSearchError } from "agents/websearch";
import { afterEach, describe, expect, it, vi } from "vitest";
import { summarise } from "../src/domain/summary";
import type { StayOffer, StayQuery } from "../src/domain/stays";
import { LiteApiStays } from "../src/providers/liteapi";
import { WebTransport } from "../src/providers/transport";

const query: StayQuery = {
  destination: "Rome",
  departOn: "2027-05-12",
  returnOn: "2027-05-16",
  travellers: 3,
  stayType: "apartment",
  stayArea: "Trastevere",
  nightlyBudget: 200,
};

const rate = (amount: number, refundableTag = "RFN") => ({
  name: "Studio",
  boardName: "Room Only",
  retailRate: {
    total: [{ amount, currency: "EUR" }],
    taxesAndFees: [
      { included: true, amount: 9, currency: "EUR" },
      { included: false, amount: 6, currency: "EUR" },
    ],
  },
  cancellationPolicies: { refundableTag },
});

function stubLiteApi(ratesResponse: () => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    const url = new URL(input);
    calls.push({ url, init });
    if (url.pathname.endsWith("/places")) {
      return Response.json({ data: [{ placeId: "place-1", displayName: "Trastevere" }] });
    }
    if (url.pathname.endsWith("/hotelTypes")) {
      return Response.json({ data: [{ id: 201, name: "Apartments" }, { id: 204, name: "Hotels" }] });
    }
    return ratesResponse();
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("LiteApiStays", () => {
  it("adds up the rooms and keeps fees paid there apart", async () => {
    const calls = stubLiteApi(() =>
      Response.json({
        data: [
          { hotelId: "h1", roomTypes: [{ offerId: "offer-1", rates: [rate(100.1), rate(80.2, "NRFN")] }] },
          { hotelId: "unknown", roomTypes: [{ offerId: "offer-2", rates: [rate(1)] }] },
        ],
        hotels: [{ id: "h1", name: "Casa Test", address: "Via Test 1", rating: 8.7 }],
        sandbox: true,
      }),
    );
    expect(await new LiteApiStays("sand_example").search(query)).toEqual([
      {
        id: "offer-1",
        name: "Casa Test",
        address: "Via Test 1",
        rating: 8.7,
        room: "2 rooms: Studio, Room Only",
        price: { amount: 180.3, currency: "EUR" },
        payAtStay: { amount: 12, currency: "EUR" },
        refundable: false,
      },
    ]);

    expect(calls[0]!.url.searchParams.get("textQuery")).toBe("Trastevere, Rome");
    expect(JSON.parse(calls.at(-1)!.init.body as string)).toMatchObject({
      placeId: "place-1",
      hotelTypeIds: [201],
      checkin: "2027-05-12",
      checkout: "2027-05-16",
      occupancies: [{ adults: 2 }, { adults: 1 }],
      currency: "EUR",
    });
  });

  it("treats an empty answer as no stays", async () => {
    stubLiteApi(() => new Response(null, { status: 204 }));
    expect(await new LiteApiStays("sandbox_example").search(query)).toEqual([]);
  });

  it("refuses production keys and answers from production", async () => {
    expect(() => new LiteApiStays("prod_example")).toThrow(/sandbox keys/);
    stubLiteApi(() => Response.json({ data: [], sandbox: false }));
    await expect(new LiteApiStays("sand_example").search(query)).rejects.toThrow(/sandbox/);
  });
});

describe("WebTransport", () => {
  const search = { from: "Rossio", airport: "LIS", city: "Lisbon" };

  it("keeps only secure links and shortens descriptions", async () => {
    const provider = new WebTransport({
      search: async () => ({
        items: [
          { url: "https://metro.example/airport", title: "Metro", description: "a ".repeat(400) },
          { url: "javascript:alert(1)", title: "Bad", description: "" },
        ],
        metadata: { query: "", requestId: "test", latencyMs: 0 },
      }),
    });
    const links = await provider.search(search);
    expect(links.map(({ title }) => title)).toEqual(["Metro"]);
    expect(links[0]!.description.length).toBeLessThanOrEqual(201);
  });

  it("explains missing credits", async () => {
    const provider = new WebTransport({
      search: async () => {
        throw Object.assign(Object.create(WebSearchError.prototype), {
          code: "web_search_payment_required",
        });
      },
    });
    await expect(provider.search(search)).rejects.toThrow(/AI Gateway credits/);
  });
});

describe("summarise", () => {
  const stay = {
    name: "Casa Test",
    price: { amount: 180.3, currency: "EUR" },
    payAtStay: { amount: 12, currency: "EUR" },
  } as StayOffer;

  it("includes fees paid at the stay in the total", () => {
    const { totals, left } = summarise({ flight: null, stay, budget: 200 });
    expect(totals).toEqual([{ amount: 192.3, currency: "EUR" }]);
    expect(left).toBe(7.7);
  });

  it("does not compare the budget with another currency", () => {
    const inPounds = { ...stay, payAtStay: null, price: { amount: 10, currency: "GBP" } };
    expect(summarise({ flight: null, stay: inPounds, budget: 200 }).left).toBeNull();
  });
});
