import { WebSearchError } from "agents/websearch";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelTerms, describeStayPrice } from "../src/agent/replies";
import type { FlightOffer } from "../src/domain/flights";
import { summarise } from "../src/domain/summary";
import { bestStays, type StayOffer, type StayQuery } from "../src/domain/stays";
import { LiteApiStays } from "../src/providers/liteapi";
import { WebTransport } from "../src/providers/transport";

const query: StayQuery = {
  destination: "Rome",
  checkIn: "2027-05-12",
  checkOut: "2027-05-16",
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
  it("looks up the place and the types once for several dates, and again after a failure", async () => {
    const calls = stubLiteApi(() => Response.json({ data: [], hotels: [], sandbox: true }));
    const stays = new LiteApiStays("sand_x");
    const query = { destination: "Rome", travellers: 1, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 0, checkIn: "2027-05-04", checkOut: "2027-05-08" } as const;
    for (const checkIn of ["2027-05-04", "2027-05-05", "2027-05-06"]) await stays.search({ ...query, checkIn });
    expect(calls.map(({ url }) => url.pathname.split("/").at(-1)).toSorted()).toEqual(["hotelTypes", "places", "rates", "rates", "rates"]);
    vi.stubGlobal("fetch", async () => new Response(null, { status: 429 }));
    const other = new LiteApiStays("sand_x");
    await expect(other.search(query)).rejects.toThrow("429");
    stubLiteApi(() => Response.json({ data: [], hotels: [], sandbox: true }));
    expect(await other.search(query)).toEqual([]);
  });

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
        feeFrom: null,
        breakfast: false,
        photo: null,
        stars: null,
        country: null,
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

  it("reads the photo, meals and cancellation terms of every room", async () => {
    const terms = (cancelTime: string, amount = 50) => ({ refundableTag: "RFN", cancelPolicyInfos: [{ cancelTime, amount, currency: "EUR" }] });
    const room = (cancellationPolicies: object, boardType = "BI") => ({ ...rate(50), boardType, cancellationPolicies });
    const hotel = { name: "Test", stars: 4, city_name: "Rome", address: "Via Test 1" };
    stubLiteApi(() =>
      Response.json({
        data: [
          // The first room whose cancellation costs something decides, and a policy without a fee doesn't count.
          { hotelId: "h1", roomTypes: [{ offerId: "a", rates: [room(terms("2027-05-10 10:00:00")), room({ refundableTag: "RFN", cancelPolicyInfos: [...terms("2027-05-01 00:00:00", 0).cancelPolicyInfos, ...terms("2027-05-09 22:00:00").cancelPolicyInfos] })] }] },
          { hotelId: "h2", roomTypes: [{ offerId: "b", rates: [room(terms("2027-05-10 10:00:00")), room({ refundableTag: "RFN" }, "RO")] }] },
        ],
        hotels: [{ id: "h1", ...hotel, main_photo: "https://static.cupid.travel/1.jpg", thumbnail: "https://static.cupid.travel/small/1.jpg" }, { id: "h2", ...hotel, main_photo: "http://static.cupid.travel/2.jpg" }],
      }),
    );
    const [first, second] = await new LiteApiStays("sand_example").search(query);
    expect(first).toMatchObject({ feeFrom: "2027-05-09T22:00:00.000Z", breakfast: true, photo: "https://static.cupid.travel/small/1.jpg", stars: 4, address: "Via Test 1, Rome" });
    expect(cancelTerms(first!)).toBe("Free to cancel until Sun, 9 May 2027, 22:00 GMT");
    expect(second).toMatchObject({ refundable: true, feeFrom: null, breakfast: false, photo: null });
    expect(cancelTerms(second!)).toBe("Refundable, terms not stated");
  });

  it("looks for a stop in the country of the trip first, and elsewhere only when it isn't there", async () => {
    const asked: string[] = [];
    const answers: Record<string, object[]> = {
      "Siena, Italy": [{ placeId: "siena", displayName: "Siena", formattedAddress: "Province of Siena, Italy" }],
      "Valencia, Spain": [{ placeId: "valencia", displayName: "Val\u00e8ncia", formattedAddress: "Spain" }],
      // What the real service answers: things that only resemble it.
      "Bratislava, Austria": [{ placeId: "embassy", displayName: "Austrian Embassy", formattedAddress: "Old Town, Slovakia" }, { placeId: "outlet", displayName: "Outlet Bratislava", formattedAddress: "Parndorf, Austria" }],
      Bratislava: [{ placeId: "bratislava", displayName: "Bratislava", formattedAddress: "Slovakia" }],
      "Downtown, Rome, United States": [
        { placeId: "wrong-rome", displayName: "Downtown", formattedAddress: "Romeoville, United States" },
        { placeId: "right-rome", displayName: "Downtown", formattedAddress: "12345 Rome, United States" },
      ],
      "Santa Croce, Florence, Italy": [{ placeId: "duomo", displayName: "Piazza del Duomo", formattedAddress: "Florence, Italy" }, { placeId: "croce", displayName: "Santa Croce", formattedAddress: "Florence, Metropolitan City of Florence, Italy" }],
      "near the Duomo, Florence, Italy": [{ placeId: "venice", displayName: "Duomo", formattedAddress: "Venice, Italy" }, { placeId: "duomo", displayName: "Piazza del Duomo", formattedAddress: "Piazza del Duomo, Florence, Italy" }],
      "City Centre, Cambridge, United Kingdom": [
        { placeId: "north-cambridge", displayName: "City Centre", formattedAddress: "North Cambridge CB2 1TN, UK" },
        { placeId: "cambridge-centre", displayName: "City Centre", formattedAddress: "Cambridge CB2 1TN, UK" },
      ],
      "City Centre, Cambridge": [{ placeId: "us-fallback", displayName: "City Centre", formattedAddress: "Cambridge, United States" }],
      "near the Duomo, Pisa, Italy": [
        { placeId: "no-address", formattedAddress: null },
        { placeId: "wrong-city", formattedAddress: "Via Pisana, Florence, Italy" },
      ],
      "near the Duomo, Pisa": [{ placeId: "pisa-fallback", formattedAddress: "Piazza del Duomo, 56126 Pisa PI, Italy" }],
      "Santa Maria, Pisa, Italy": [{ placeId: "pisa-locality", formattedAddress: "Santa Maria, 56126 Pisa PI, Italy" }],
      "Downtown, 100 Mile House, Canada": [{ placeId: "mile-house", displayName: "Downtown", formattedAddress: "Downtown, 100 Mile House, BC, Canada" }],
      "Gare, Luxembourg, Luxembourg": [
        { placeId: "esch", displayName: "Gare", formattedAddress: "Gare, Esch-sur-Alzette, Luxembourg" },
        { placeId: "luxembourg-city", displayName: "Gare", formattedAddress: "Gare, 1616 Luxembourg, Luxembourg" },
      ],
      "Gare, Luxembourg": [
        { placeId: "esch", displayName: "Gare", formattedAddress: "Gare, Esch-sur-Alzette, Luxembourg" },
        { placeId: "luxembourg-city", displayName: "Gare", formattedAddress: "Gare, 1616 Luxembourg, Luxembourg" },
      ],
      "Cambridge, United Kingdom": [{ placeId: "cambridge", displayName: "Cambridge", formattedAddress: "UK" }],
    };
    const searched: string[] = [];
    vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/places")) {
        asked.push(url.searchParams.get("textQuery")!);
        return Response.json({ data: answers[asked.at(-1)!] ?? [] });
      }
      if (url.pathname.endsWith("/hotelTypes")) return Response.json({ data: [{ id: 201, name: "Apartments" }] });
      searched.push(JSON.parse(init.body as string).placeId);
      return Response.json({ data: [{ hotelId: "h", roomTypes: [{ offerId: "o", rates: [rate(50)] }] }], hotels: [{ id: "h", name: "Test", country_code: "sk" }] });
    });
    const resolved: (string | null)[] = [];
    const find = (destination: string, near: string, stayArea = "anywhere") =>
      new LiteApiStays("sand_example").search({ ...query, destination, stayArea, near }, undefined, (country) => resolved.push(country));
    await find("Siena", "IT");
    await find("Valencia", "ES");
    await find("Santa Croce", "IT").catch(() => {});
    await find("Florence", "IT", "Santa Croce");
    await find("Florence", "IT", "near the Duomo");
    await find("Pisa", "IT", "near the Duomo");
    await find("Pisa", "IT", "Santa Maria");
    await find("Cambridge", "GB");
    await find("Cambridge", "GB", "City Centre");
    expect(asked).not.toContain("City Centre, Cambridge");
    await find("Rome", "US", "Downtown");
    await find("100 Mile House", "CA", "Downtown");
    await find("Luxembourg", "LU", "Gare");
    // A hotel abroad is no mistake here, and its country is passed on for the screen.
    expect(await find("Bratislava", "AT")).toMatchObject([{ country: "SK" }]);
    expect(searched).toEqual(["siena", "valencia", "croce", "duomo", "pisa-fallback", "pisa-locality", "cambridge", "cambridge-centre", "right-rome", "mile-house", "luxembourg-city", "bratislava"]);
    expect(asked.slice(-2)).toEqual(["Bratislava, Austria", "Bratislava"]);
    expect(resolved.slice(-4)).toEqual(["US", "CA", "LU", "SK"]);
  });

  it("searches in the country that the flights go to, and drops hotels from another one", async () => {
    const calls = stubLiteApi(() =>
      Response.json({
        data: ["it", "us"].map((id) => ({ hotelId: id, roomTypes: [{ offerId: id, rates: [rate(50)] }] })),
        hotels: [{ id: "it", name: "Roma", country_code: "IT" }, { id: "us", name: "Georgia", country_code: "US" }],
      }),
    );
    const found = await new LiteApiStays("sand_example").search({ ...query, stayArea: "anywhere", country: "IT" });
    expect(calls[0]!.url.searchParams.get("textQuery")).toBe("Rome, Italy");
    expect(found.map(({ id }) => id)).toEqual(["it"]);
  });

  it("uses the confirmed stay region instead of the flight's airport code", async () => {
    const lookups: string[] = [];
    const searched: string[] = [];
    const places = [
      { placeId: "oregon", displayName: "Portland", formattedAddress: "Portland, OR 97201, USA" },
      { placeId: "maine", displayName: "Portland", formattedAddress: "Portland, ME 04101, USA" },
    ];
    vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/places")) {
        lookups.push(url.searchParams.get("textQuery")!);
        return Response.json({ data: places });
      }
      if (url.pathname.endsWith("/hotelTypes")) return Response.json({ data: [{ id: 201, name: "Apartments" }] });
      searched.push(JSON.parse(init.body as string).placeId);
      return Response.json({ data: [] });
    });
    const find = (code: string, stayArea: string) => new LiteApiStays("sand_example").search({
      ...query, destination: `Portland (${code}), United States`, country: "US", stayArea,
    });

    await expect(find("PWM", "anywhere")).rejects.toThrow(/Add a state or region/);
    expect(lookups).toEqual([]);
    await find("PWM", "Portland, ME");
    await find("PDX", "Portland, OR");
    await expect(find("PWM", "Portland, TX")).rejects.toThrow(/couldn't verify/);
    expect(lookups).toEqual(["Portland, ME, United States", "Portland, OR, United States", "Portland, TX, United States"]);
    expect(searched).toEqual(["maine", "oregon"]);
  });

  it("leaves out a stay whose fees are in several currencies", async () => {
    const mixed = rate(50);
    mixed.retailRate.taxesAndFees.push({ included: false, amount: 5, currency: "USD" });
    stubLiteApi(() =>
      Response.json({
        data: [
          { hotelId: "h1", roomTypes: [{ offerId: "mixed", rates: [mixed] }] },
          { hotelId: "h2", roomTypes: [{ offerId: "mixed-2", rates: [mixed] }, { offerId: "clear", rates: [rate(90)] }] },
        ],
        hotels: [{ id: "h1", name: "One" }, { id: "h2", name: "Two" }],
        sandbox: true,
      }),
    );
    expect((await new LiteApiStays("sand_example").search(query)).map(({ id }) => id)).toEqual(["clear"]);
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

  it("passes a cancellation on to a running search", async () => {
    const clear = new AbortController();
    const provider = new WebTransport({
      search: (_request, options) =>
        new Promise((_resolve, reject) => {
          options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason));
        }),
    });
    const running = provider.search(search, clear.signal);
    clear.abort(new Error("cleared"));
    await expect(running).rejects.toThrow("cleared");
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

describe("bestStays", () => {
  const offer = (id: string, amount: number, fees: number) =>
    ({ id, price: { amount, currency: "EUR" }, payAtStay: { amount: fees, currency: "EUR" } }) as StayOffer;

  it("names one price with the fees in it, unless they are in another currency", () => {
    expect(describeStayPrice(offer("a", 100, 20))).toBe("€120.00 including €20.00 paid there");
    const inDollars = { ...offer("b", 100, 0), payAtStay: { amount: 20, currency: "USD" } };
    expect(describeStayPrice(inDollars)).toMatch(/^€100\.00 plus \S*\$20\.00 paid there$/);
  });

  it("counts the fees paid on arrival towards the nightly budget", () => {
    // Four nights at €200 allow €800.
    const { options, cheapest } = bestStays([offer("over", 790, 11), offer("fits", 780, 20)], query);
    expect(options.map(({ id }) => id)).toEqual(["fits"]);
    expect(cheapest?.id).toBe("fits");
  });
});

describe("summarise", () => {
  const stay = {
    name: "Casa Test",
    price: { amount: 180.3, currency: "EUR" },
    payAtStay: { amount: 12, currency: "EUR" },
  } as StayOffer;

  it("includes fees paid at the stay in the total", () => {
    const { totals, left } = summarise({ flight: null, stays: [{ key: "stay", offer: stay, place: null }], budget: 200 });
    expect(totals).toEqual([{ amount: 192.3, currency: "EUR" }]);
    expect(left).toBe(7.7);
  });

  it("does not compare the budget with another currency", () => {
    const inPounds = { ...stay, payAtStay: null, price: { amount: 10, currency: "GBP" } };
    expect(summarise({ flight: null, stays: [{ key: "stay", offer: inPounds, place: null }], budget: 200 }).left).toBeNull();
  });

  it("does not count an expired flight price as current", () => {
    const flight = {
      airline: "Demo Air",
      outbound: { from: "LIS", to: "FCO", departAt: "2027-05-12T08:00:00" },
      price: { amount: 100, currency: "EUR" },
      expiresAt: "2027-03-01T10:00:00Z",
    } as FlightOffer;
    const at = (time: string) => summarise({ flight, stays: [], budget: 200 }, Date.parse(time));
    expect(at("2027-03-01T09:59:00Z")).toMatchObject({ expired: false, left: 100 });
    expect(at("2027-03-01T10:00:00Z")).toMatchObject({ expired: true, left: null });
  });
});
