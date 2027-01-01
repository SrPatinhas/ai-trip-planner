import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reading } from "../src/agent/assistant";
import { openPlace, shownList, shownListId } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import type { CityMatch } from "../src/domain/cities";
import { around, fitMap, kmBetween } from "../src/domain/geo";
import { askForPlace, chosenPlace, describeChoice, firstSentences, isArea, mentionsPlace, pageFor, placeLabel, type PlaceOption, placeOptions, sightScore, stayTown } from "../src/domain/place-choice";
import { DemoFlights } from "../src/providers/demo-flights";
import { DemoStays } from "../src/providers/demo-stays";
import { DuffelFlights } from "../src/providers/duffel";
import { flightRoute, stayPlaces } from "../src/lib/trip-map";
import { DemoPlaces, LivePlaces, placeProvider } from "../src/providers/places";

const airport = (city: string, country: string, code: string, lat: number, lng: number, name = `${city} Airport`): CityMatch => ({ city, country, code, name, isCity: false, at: { lat, lng } });
const CAPE_VERDE = [airport("Praia", "CV", "RAI", 14.94, -23.49), airport("Espargos", "CV", "SID", 16.74, -22.95, "Amílcar Cabral International Airport"), airport("São Filipe", "CV", "SFL", 14.89, -24.48)];
const options = placeOptions(CAPE_VERDE).map((option) => (option.city === "Espargos" ? { ...option, known: "Sal" } : option));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the map", () => {
  it("measures distances", () => {
    expect(kmBetween({ lat: 38.78, lng: -9.14 }, { lat: 41.25, lng: -8.68 })).toBeCloseTo(277, -1);
  });

  it.each([
    ["islands", CAPE_VERDE.map(({ at }) => at!)],
    ["both sides of the date line", [{ lat: -17.75, lng: 177.44 }, { lat: -16.69, lng: -179.88 }]],
    ["one place", [{ lat: 38.78, lng: -9.14 }]],
  ])("fits %s, and covers the frame", (_name, points) => {
    const frame = { width: 640, height: 272, margin: 40 };
    const { zoom, tiles, pins } = fitMap(points, frame);
    expect(zoom).toBeGreaterThan(5);
    for (const { left, top } of pins) {
      expect(left).toBeGreaterThanOrEqual(39);
      expect(left).toBeLessThanOrEqual(601);
      expect(top).toBeGreaterThanOrEqual(39);
      expect(top).toBeLessThanOrEqual(233);
    }
    expect(tiles.every(({ x, y }) => x >= 0 && x < 2 ** zoom && y >= 0 && y < 2 ** zoom)).toBe(true);
    const covers = (x: number, y: number) => tiles.some(({ left, top }) => left <= x && x <= left + 256 && top <= y && y <= top + 256);
    for (const [x, y] of [[0, 0], [640, 0], [0, 272], [640, 272]] as const) expect(covers(x, y)).toBe(true);
  });

  it("finds the middle across the date line", () => {
    expect(Math.abs(around([{ lat: 0, lng: 179 }, { lat: 0, lng: -179 }]).middle.lng)).toBeCloseTo(180);
  });
});

describe("the options", () => {
  it("are one for each city, the nearest first when the place is known", () => {
    const rome: CityMatch = { city: "Rome", country: "IT", code: "ROM", name: "Rome", isCity: true };
    const found = placeOptions([rome, airport("Rome", "IT", "FCO", 41.8, 12.24), airport("Rome", "IT", "CIA", 41.8, 12.59), airport("Milan", "IT", "MXP", 45.63, 8.73)]);
    expect(found).toMatchObject([{ name: "Rome, Italy", code: "ROM", airport: "2 airports", at: { lat: 41.8 }, km: null }, { name: "Milan, Italy" }]);
    expect(placeOptions(CAPE_VERDE, { lat: 16.7, lng: -22.9 }).map(({ city }) => city)).toEqual(["Espargos", "Praia", "São Filipe"]);
  });

  it("keep two cities of one name when only their regions differ", () => {
    const found = placeOptions([airport("Springfield, Illinois", "US", "SPI", 39.8, -89.7), airport("Springfield, Missouri", "US", "SGF", 37.2, -93.4)]);
    expect(found.map(({ name }) => name)).toEqual(["Springfield (SPI), United States", "Springfield (SGF), United States"]);
    const city = { ...airport("Springfield, Illinois", "US", "SPI", 39.8, -89.7), isCity: true };
    const mixed = placeOptions([city, airport("Springfield, Missouri", "US", "SGF", 37.2, -93.4)]);
    expect(mixed).toMatchObject([{ code: "SPI", at: { lat: 39.8 } }, { code: "SGF", name: "Springfield (SGF), United States", at: { lat: 37.2 } }]);
  });

  it("are not lost behind eight others", () => {
    const others = Array.from({ length: 9 }, (_, index) => airport(`Other ${index}`, "US", `X${index}X`, 1, 1));
    expect(placeOptions([...others, CAPE_VERDE[0]!], null, ["Praia, Cape Verde"])).toMatchObject([{ city: "Praia" }]);
  });

  it("tell two airports of an island apart, and have no region in their name", () => {
    const found = placeOptions([airport("Tenerife", "ES", "TFS", 28, -16.6), airport("Tenerife", "ES", "TFN", 28.5, -16.3), airport("Alajero, La Gomera Island", "ES", "GMZ", 28, -17.2)]);
    expect(found.map(({ name }) => name)).toEqual(["Tenerife (TFS), Spain", "Tenerife (TFN), Spain", "Alajero, Spain"]);
    expect(placeLabel({ ...found[0]!, known: "Tenerife Island" })).toBe("Tenerife (TFS)");
  });

  it.each([
    ["Sal", "Espargos"], ["to Sal, please", "Espargos"], ["I'd like to go to the island of Sal", "Espargos"], ["SID", "Espargos"], ["Praia, Cape Verde", "Praia"], ["Sal, Cape Verde", "Espargos"], ["from Praia", null], ["I leave from Praia", null],
    ["the second one", "Espargos"], ["2", "Espargos"], ["number three", "São Filipe"], ["3rd", "São Filipe"], ["sao filipe", "São Filipe"],
    ["Is Sal nice?", null], ["Sal for 3 people", null], ["Lisbon", null], ["the ninth one", null], ["8", null], ["Cape Verde", null],
  ])("understand %j as %s", (answer, city) => {
    expect(chosenPlace(answer, options, "destination")?.option.city ?? null).toBe(city);
  });

  it("requires an explicit airport code in a longer reply", () => {
    const guangzhou = { city: "Guangzhou", known: null, code: "CAN", airport: "Guangzhou Baiyun International Airport" };
    expect(mentionsPlace("can you take the second one for 3 people", guangzhou)).toBe(false);
    expect(mentionsPlace("CAN YOU TAKE THE SECOND ONE", guangzhou)).toBe(false);
    expect(mentionsPlace("the airport code can be changed", guangzhou)).toBe(false);
    for (const reply of ["CAN", "use (CAN) for 3 people", "airport code: can for 3 people", "Guangzhou for 3 people"]) {
      expect(mentionsPlace(reply, guangzhou)).toBe(true);
    }
  });

  it("does not recognize an airport count as a place name", () => {
    const rome = { ...options[0]!, name: "Rome, Italy", city: "Rome", known: null, code: "ROM", airport: "2 airports" };
    expect(mentionsPlace("the second one, with 2 airports to choose from", rome)).toBe(false);
    expect(chosenPlace("2 airports", [rome], "destination")).toBeNull();
    expect(mentionsPlace("Fiumicino Airport for 3 people", { ...rome, airport: "Fiumicino Airport" })).toBe(true);
  });

  it("are for the end of the trip that the question is about", () => {
    const origin = (answer: string) => chosenPlace(answer, options, "origin")?.option.city ?? null;
    expect(origin("I'd like to leave from Praia")).toBe("Praia");
    expect(origin("Praia")).toBe("Praia");
    expect(origin("to Praia")).toBeNull();
    expect(origin("I want to go to Praia")).toBeNull();
  });

  it("are asked about in words that work in a call", () => {
    const ask = (problem: Parameters<typeof askForPlace>[0]["problem"], changes: object = {}) => askForPlace({ problem, field: "destination", place: "Cape Verde", options, ...changes });
    expect(ask("country")).toBe("Cape Verde is a country, so I need one of its airports: Praia, Espargos (Sal), or São Filipe. Where would you like to go?");
    expect(ask("near", { place: "Sintra", options: [{ ...options[0]!, km: 22 }] })).toBe("I found no airport for Sintra. The nearest is Praia (22 km). Where would you like to go?");
    expect(ask("area", { field: "origin" })).toMatch(/In or near it: Praia.*leave from\?$/);
    expect(ask("unknown", { place: "Xyzzy", options: [] })).toMatch(/couldn't find “Xyzzy”/);
    expect(ask("country", { options: Array.from({ length: 8 }, (_, index) => ({ ...options[0]!, name: `${index}`, city: `City ${index}` })) })).toContain("City 4, or 3 more on the map");
    expect(describeChoice({ problem: "near", field: "destination", place: "Sintra" }, options[0]!)).toMatch(/“2 nights in Sintra”/);
    expect(describeChoice({ problem: "country", field: "destination", place: "Cape Verde" }, options[0]!)).toBe("Your trip now goes to Praia, Cape Verde.");
  });
});

describe("texts from Wikimedia", () => {
  it("come from the page with the name of the city, or else from the nearest one", () => {
    const pages = [
      { title: "Cape Verde", at: { lat: 16.74, lng: -22.95 } },
      { title: "Sal", at: { lat: 16.74, lng: -22.94 } },
      { title: "Praia", at: { lat: 14.92, lng: -23.52 } },
      { title: "Praia International Airport", at: { lat: 14.94, lng: -23.49 } },
    ];
    const page = (city: string) => pageFor(options.find((option) => option.city === city)!, pages);
    expect(page("Espargos")).toMatchObject({ page: { title: "Sal" }, isNamed: false });
    expect(page("Praia")).toMatchObject({ page: { title: "Praia" }, isNamed: true });
    expect(page("São Filipe")).toBeNull();
  });

  it("leave out notes that lead to other pages", () => {
    expect(firstSentences("This page is about an island. For the city in Brazil see Boa Vista.\nBoa Vista is an island (see map) . It has dunes.")).toBe("Boa Vista is an island (see map). It has dunes.");
    expect(firstSentences("\n")).toBeNull();
    expect(firstSentences(`${"word ".repeat(100)}end.`)!.length).toBeLessThanOrEqual(241);
  });

  it("put what is worth a visit first, and leave out the rest", () => {
    const score = (description: string, title = "X") => sightScore({ title, description });
    expect(score("Bay on Sal Island, Cape Verde")).toBeGreaterThan(score("Hill in Espargos, Cape Verde"));
    expect(score("Hill in Espargos, Cape Verde")).toBeGreaterThan(score("Settlement in Sal, Cape Verde"));
    for (const other of ["Airport in Sal, Cape Verde", "Sports stadium in Sal Island, Cape Verde", "Roman Catholic diocese in Cape Verde", ""]) expect(score(other)).toBe(0);
    expect(isArea("Portuguese archipelago in the North Atlantic")).toBe(true);
    expect(isArea("Municipality in the Lisbon Region, Portugal")).toBe(false);
  });
});

/** Answers as Duffel and Wikimedia do. `busy` makes Wikimedia refuse that many questions first. */
function world({ busy = 0, pages = [{ title: "Sintra", description: "Municipality in the Lisbon Region, Portugal", coordinates: [{ lat: 38.8, lon: -9.39, country: "PT" }] }] as object[], search }: { busy?: number; pages?: object[]; search?: () => Response } = {}) {
  const asked: URL[] = [];
  const known: Record<string, CityMatch[]> = { "Cape Verde": CAPE_VERDE, Praia: [CAPE_VERDE[0]!], "Praia, Cape Verde": [CAPE_VERDE[0]!], Lisbon: [airport("Lisbon", "PT", "LIS", 38.78, -9.14)], Sintra: [airport("Sintang-Borneo Island", "ID", "SQG", 0, 111)], Mexico: [airport("Mexico City", "MX", "MEX", 19.4, -99), airport("Cancún", "MX", "CUN", 21, -86.9)] };
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(input);
    asked.push(url);
    const ask = url.searchParams;
    if (url.hostname === "api.duffel.com") {
      const found = ask.has("lat") ? [airport("Porto", "PT", "OPO", 41.25, -8.68), airport("Lisbon", "PT", "LIS", 38.78, -9.14)] : (known[ask.get("query")!] ?? []);
      return Response.json({ data: found.map(({ code, country, name, city, at }) => ({ iata_code: code, iata_country_code: country, name, city_name: city, type: "airport", latitude: at!.lat, longitude: at!.lng })) });
    }
    if (busy-- > 0) return new Response("You are making too many requests", { status: 429 });
    if (url.hostname === "en.wikivoyage.org") {
      const sal = { title: "Sal", coordinates: [{ lat: 16.74, lon: -22.94 }] };
      return Response.json({ query: ask.has("gsrsearch") ? { pages: [sal] } : { redirects: [{ from: "São Filipe", to: "Fogo" }], pages: [{ ...sal, extract: "Sal is an island." }, { title: "Fogo", coordinates: [{ lat: 14.95, lon: -24.35 }], extract: "Fogo has a volcano." }, { title: "Praia", missing: true }] } });
    }
    if (ask.get("generator") === "geosearch") return Response.json({ query: { pages: [{ title: "Sal Airport", index: 0, description: "Airport", pageimage: "A.jpg" }, { title: "Buracona, Sal", index: 3, description: "Bay", pageimage: "Blue_eye.jpg" }, { title: "Old map", index: 1, description: "Fort", pageimage: "Sal_map.jpg" }] } });
    if (ask.get("prop") === "imageinfo") return Response.json({ query: { pages: [{ title: "File:Blue eye.jpg", imageinfo: [{ thumburl: "https://thumb.wikimedia.org/blue.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Blue_eye.jpg", extmetadata: { Artist: { value: "Jo" }, LicenseShortName: { value: "CC0" } } }] }] } });
    if (ask.get("generator") === "search" && search) return search();
    return Response.json({ query: { pages } });
  });
  return asked;
}
const live = () => placeProvider({ DEMO: "false", DUFFEL_ACCESS_TOKEN: "duffel_test_example" } as Env);
const cities = (found: { options: PlaceOption[] } | null) => found?.options.map(({ city }) => city);

describe("what a name can mean", () => {
  it("is every airport of a country, also by its other name", async () => {
    world();
    for (const name of ["Cape Verde", "Cabo Verde"]) {
      const found = await live().choices(name);
      expect(found).toMatchObject({ problem: "country", at: null });
      expect(cities(found)).toEqual(["Praia", "Espargos", "São Filipe"]);
    }
    expect(cities(await live().choices("Mexico"))).toEqual(["Mexico City", "Cancún"]);
  });

  it("is nothing else when it is clear", async () => {
    const asked = world();
    expect(await live().choices("Lisbon")).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("is the nearest airports for a town without one, and not one with a similar name", async () => {
    world();
    const found = await live().choices("Sintra");
    expect(found).toMatchObject({ problem: "near", at: { lat: 38.8, lng: -9.39 } });
    expect(found!.options).toMatchObject([{ city: "Lisbon", km: 22 }, { city: "Porto" }]);
  });

  it("uses the article country to distinguish towns with the same title", async () => {
    const portuguese = { title: "Sintra", coordinates: [{ lat: 38.8, lon: -9.39, country: "PT" }] };
    const namesake = { title: "Sintra", coordinates: [{ lat: 1, lon: 1, country: "BR" }] };
    const asked = world({ pages: [namesake, portuguese] });
    expect(await live().choices("Sintra, Portugal")).toMatchObject({
      problem: "near", at: { lat: 38.8, lng: -9.39 }, options: [{ city: "Lisbon" }, { city: "Porto" }],
    });
    expect(asked.some((url) => url.searchParams.get("coprop") === "country")).toBe(true);

    const mismatched = world({ pages: [namesake] });
    expect((await live().choices("Sintra, Portugal"))?.problem).not.toBe("near");
    expect(mismatched.some((url) => url.searchParams.has("lat"))).toBe(false);
  });

  it("prefers confirmed countries and tries other unconfirmed namesakes if needed", async () => {
    const first = { title: "Newport", coordinates: [{ lat: 41, lon: -71 }] };
    const second = { title: "Newport", coordinates: [{ lat: 51, lon: -3 }] };
    const near = vi.fn(async ({ lat }: { lat: number }) => lat === 51
      ? [airport("Cardiff", "GB", "CWL", 51, -3)]
      : [airport("Providence", "US", "PVD", 41, -71)]);
    const provider = new LivePlaces(async () => null, { unclear: async () => ({ problem: "unknown", options: [] }), near, spot: async () => null });
    world({ pages: [first, { ...second, coordinates: [{ ...second.coordinates[0]!, country: "GB" }] }] });
    expect((await provider.choices("Newport, United Kingdom"))?.options[0]?.code).toBe("CWL");
    expect(near.mock.calls.map(([point]) => point.lat)).toEqual([51]);

    near.mockClear();
    world({ pages: [first, second] });
    expect((await provider.choices("Newport, United Kingdom"))?.options[0]?.code).toBe("CWL");
    expect(near.mock.calls.map(([point]) => point.lat)).toEqual([41, 51]);
  });

  it("prefers the article that says the country", async () => {
    world({ pages: [{ title: "Sintra", coordinates: [{ lat: 60, lon: 60 }] }, { title: "Sintra", coordinates: [{ lat: 38.8, lon: -9.39, country: "PT" }] }] });
    expect(await live().choices("Sintra, Portugal")).toMatchObject({ problem: "near", at: { lat: 38.8 } });
  });

  it("takes the country from the airports nearby when the article has none", async () => {
    world({ pages: [{ title: "Sintra", coordinates: [{ lat: 38.8, lon: -9.39 }] }] });
    expect(await live().choices("Sintra, Portugal")).toMatchObject({ problem: "near", options: [{ city: "Lisbon" }, { city: "Porto" }] });
    expect((await live().choices("Sintra, Japan"))!.problem).not.toBe("near");
  });

  it("checks the exact location if the namesake search fails and reports the failure if the country cannot be confirmed", async () => {
    world({ pages: [{ title: "Sintra", coordinates: [{ lat: 38.8, lon: -9.39 }] }], search: () => new Response(null, { status: 500 }) });
    expect(await live().choices("Sintra, Portugal")).toMatchObject({ problem: "near", options: [{ city: "Lisbon" }, { city: "Porto" }] });
    await expect(live().choices("Sintra, Japan")).rejects.toMatchObject({ status: 500 });
  });

  it("does not check nearby airports after the namesake search is cancelled", async () => {
    const controller = new AbortController();
    const asked = world({ pages: [{ title: "Sintra", coordinates: [{ lat: 38.8, lon: -9.39 }] }], search: () => {
      controller.abort();
      throw controller.signal.reason;
    } });
    await expect(live().choices("Sintra, Portugal", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(asked.some((url) => url.searchParams.has("lat"))).toBe(false);
  });

  it("rejects cancellation even when the successful search returns no usable points", async () => {
    const controller = new AbortController();
    const response = Response.json({ query: { pages: [] } });
    const read = response.json.bind(response);
    vi.spyOn(response, "json").mockImplementation(async () => {
      const body = await read();
      controller.abort();
      return body;
    });
    world({ pages: [], search: () => response });
    await expect(live().choices("Unmapped place", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("has no distances in a region", async () => {
    world({ pages: [{ title: "Azores", description: "Portuguese archipelago in the North Atlantic", coordinates: [{ lat: 38.66, lon: -28 }] }] });
    const found = await live().choices("azores");
    expect(found).toMatchObject({ problem: "area", at: null });
    expect(found!.options.every(({ km }) => km === null)).toBe(true);
  });

  it("is unknown when the search finds a page about something else", async () => {
    world({ pages: [{ title: "QWERTY", coordinates: [{ lat: 1, lon: 1 }] }] });
    // The first question is for the exact title, which the stand-in answers in the same way.
    vi.spyOn(LivePlaces.prototype as unknown as { ask: () => Promise<unknown> }, "ask").mockResolvedValueOnce({ query: { pages: [{ title: "Asdfgh" }] } });
    expect(await live().choices("asdfgh")).toEqual({ problem: "unknown", at: null, options: [] });
  });

  it("is a question when a city has a namesake in another region", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ data: [["city", "Springfield, Illinois", "SPI"], ["airport", "Springfield, Missouri", "SGF"]].map(([type, city, code]) => ({ type, name: city, city_name: city, iata_code: code, iata_country_code: "US", latitude: 39, longitude: -90 })) }));
    const found = await live().choices("Springfield");
    expect(found!.problem).toBe("name");
    expect(found!.options.map(({ name }) => name)).toEqual(["Springfield (SPI), United States", "Springfield (SGF), United States"]);
  });

  it("is not guessed while Wikipedia is too busy", async () => {
    vi.useFakeTimers();
    world({ busy: 99 });
    const found = expect(live().choices("Sintra")).rejects.toThrow(/429/);
    await vi.runAllTimersAsync();
    await found;
  });
});

describe("the cards", () => {
  async function described(busy = 0) {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const asked = world({ busy });
    const steps: PlaceOption[][] = [];
    const namesDone = vi.fn(() => steps.length);
    const done = live().describe(placeOptions(CAPE_VERDE), (found) => steps.push(found), undefined, namesDone);
    await vi.runAllTimersAsync();
    await done;
    return { asked, steps, namesDone, card: (city: string) => steps.at(-1)?.find((option) => option.city === city) };
  }

  it("get texts first, then sights with photos", async () => {
    const { steps, namesDone, card } = await described();
    expect(namesDone).toHaveReturnedWith(1);
    expect(steps.length).toBeGreaterThan(1);
    expect(steps[0]!.find(({ city }) => city === "Espargos")).toMatchObject({ known: "Sal", about: "Sal is an island.", guide: "https://en.wikivoyage.org/wiki/Sal", sights: [] });
    expect(card("São Filipe")).toMatchObject({ known: "Fogo", about: "Fogo has a volcano." });
    expect(card("Espargos")!.sights).toEqual([{ name: "Buracona", text: "Bay", photo: { url: "https://thumb.wikimedia.org/blue.jpg", author: "Jo", license: "CC0", page: "https://commons.wikimedia.org/wiki/File:Blue_eye.jpg" } }]);
  });

  it("wait and try again while Wikimedia is too busy, and give up in the end", async () => {
    expect((await described(2)).card("Espargos")!.sights).toHaveLength(1);
    vi.useRealTimers();
    const { steps, asked, namesDone } = await described(999);
    expect(namesDone).toHaveBeenCalledOnce();
    expect(steps).toEqual([]);
    expect(asked.length).toBeLessThan(12);
  });
});

describe("a trip to a place that is not clear", () => {
  const LATER = { departOn: `${new Date().getUTCFullYear() + 1}-05-12`, returnOn: `${new Date().getUTCFullYear() + 1}-05-16` };
  async function start() {
    const agent = exports.TripAgent.getByName(crypto.randomUUID());
    const inside = <T>(run: (instance: TripAgent) => T) => runInDurableObject(agent, run);
    const state = () => inside((instance: TripAgent) => instance.state);
    const say = async (text: string, seen?: string | null) => {
      await agent.sendMessage(text, seen);
      return state();
    };
    const read = (reading: Partial<Reading>) => inside((instance) => void Object.assign(instance, { assistant: { read: async () => ({ changes: {}, pick: null, watch: null, answer: null, ...reading }) } }));
    return { agent, inside, state, say, read };
  }
  const last = ({ messages }: { messages: { text: string }[] }) => messages.at(-1)!.text;

  it("asks which one before it asks or searches for anything else", async () => {
    const { agent, state, say } = await start();
    const asked = await say("I want to go to Cape Verde");
    expect(last(asked)).toMatch(/^Cape Verde is a country.*Espargos \(Sal\)/);
    expect(shownList(asked)).toBe("places");
    await agent.updateDetails({ origin: "Lisbon", ...LATER, travellers: 2, budget: 900, needsTransport: false });
    expect((await state()).flights.status).toBe("idle");
    const chosen = await say("Sal");
    expect(chosen.details.destination).toBe("Espargos, Cape Verde");
    expect(last(chosen)).toMatch(/^Your trip now goes to Espargos, Cape Verde\. I found/);
    expect(chosen).toMatchObject({ placeQuestion: null, flights: { status: "ready" } });
  });

  it("takes a tap, a number, and a choice among other changes", async () => {
    const tapped = await start();
    await tapped.say("I want to go to Cape Verde");
    await tapped.agent.updateDetails({ destination: "Praia, Cape Verde" });
    expect(last(await tapped.state())).toMatch(/^Your trip now goes to Praia, Cape Verde\. Where are you travelling from\?/);

    for (const reading of [{ pick: 2, changes: { travellers: 3 } }, { changes: { destination: "Praia", travellers: 3 } }]) {
      const { say, read, state } = await start();
      const id = shownListId(await say("I want to go to Cape Verde"));
      await read(reading);
      await say("that one, for 3 people", id);
      expect((await state()).details).toMatchObject({ destination: "Praia, Cape Verde", travellers: 3 });
    }
  });

  it("chooses nothing by a number from an older list", async () => {
    const { say, read } = await start();
    await say("I want to go to Cape Verde");
    for (const text of ["the second one", "the second one for 3 people"]) {
      await read({ pick: 2, changes: {} });
      const after = await say(text, "older");
      expect(after.details.destination).toBe("Cape Verde");
      expect(last(after)).toContain("The options have changed");
    }
  });

  it.each([
    ["Praia", "Praia, Cape Verde"],
    ["Amílcar Cabral International Airport", "Espargos, Cape Verde"],
  ])("only accepts %s from an older numbered reply when the user said it", async (name, destination) => {
    const { say, read } = await start();
    await say("I want to go to Cape Verde");
    await read({ pick: 2, changes: { destination, travellers: 3 } });
    const after = await say("the second one for 3 people", "older");
    expect(after.details).toMatchObject({ destination: "Cape Verde", travellers: 3 });
    expect(last(after)).toContain("The options have changed");
    // A name that the user said still counts.
    expect((await say(`the second one, ${name}, for 3 people`, "older")).details.destination).toBe(destination);
  });

  it("forgets the question when the trip goes somewhere else", async () => {
    const { say } = await start();
    await say("I want to go to Cape Verde");
    const after = await say("I want to go to Rome");
    expect(openPlace(after)).toBeNull();
    expect(last(after)).toBe("Where are you travelling from?");
  });

  it("looks for stays where travellers stay, and not at the village of the airport", async () => {
    const asked: string[] = [];
    const real = DemoStays.prototype.search;
    vi.spyOn(DemoStays.prototype, "search").mockImplementation(function (this: DemoStays, query) {
      asked.push(query.destination);
      return real.call(this, query);
    });
    const { agent, say, inside } = await start();
    await agent.updateDetails({ origin: "Lisbon", ...LATER, travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 });
    await say("I want to go to Cape Verde");
    const { flights } = await say("Sal");
    await inside((instance) => instance.selectFlight(flights.options[0]!.id, flights.searchId));
    expect(asked).toEqual(["Sal, Cape Verde"]);
    await vi.waitFor(async () => {
      const maps = await inside(({ state }) => ({ flight: flightRoute(state), stays: stayPlaces(state) }));
      expect(maps.flight?.to.name).toBe("Espargos");
      expect(maps.stays[0]?.name).toBe("Sal");
    });
    const [tenerife] = placeOptions([airport("Tenerife", "ES", "TFS", 28, -16.6), airport("Tenerife", "ES", "TFN", 28.5, -16.3)]);
    expect(stayTown({ problem: "area" }, tenerife!)).toBe("Tenerife, Spain");
    // Two cities of one name can be a continent apart.
    expect(stayTown({ problem: "name" }, tenerife!)).toBe("Tenerife (TFS), Spain");
    expect(stayTown({ problem: "country" }, options[0]!)).toBe("Praia, Cape Verde");
  });

  it("asks before it searches for other dates", async () => {
    const search = vi.spyOn(DemoFlights.prototype, "search");
    const { agent, say, state } = await start();
    await say("I want to go to Cape Verde");
    await agent.updateDetails({ origin: "Lisbon", ...LATER, travellers: 2, budget: 900, needsTransport: false });
    expect(await agent.addDates({ action: "shift", days: 7 })).toMatch(/^Cape Verde is a country/);
    expect((await state()).alternatives).toEqual([]);
    // One from before the question, which has no prices yet.
    await runInDurableObject(agent, (instance: TripAgent) => {
      const { flights, transport, stays } = instance.state;
      instance.setState({ ...instance.state, alternatives: [{ id: "b", letter: "B", ...LATER, flights, transport, stays }] });
    });
    expect(await agent.priceDates("b")).toMatch(/^Cape Verde is a country/);
    expect(search).not.toHaveBeenCalled();
  });

  it("uses the name that travellers know when it comes after the choice", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { agent, say, state, inside } = await start();
    await say("I want to go to Cape Verde");
    const { placeQuestion } = await state();
    const question = { ...placeQuestion!, options: placeQuestion!.options.map((option) => ({ ...option, known: null })) };
    await inside((instance) => instance.setState({ ...instance.state, placeQuestion: question }));
    await agent.updateDetails({ destination: "Espargos, Cape Verde" });
    expect((await state()).stayTown).toEqual({ destination: "Espargos, Cape Verde", name: "Espargos, Cape Verde" });

    let tell = (_options: PlaceOption[]) => {};
    vi.spyOn(DemoPlaces.prototype, "describe").mockImplementation((async (_options: PlaceOption[], told: typeof tell) => void (tell = told)) as never);
    await inside((instance) => (instance as unknown as { describePlaces: (asked: typeof question) => Promise<void> }).describePlaces(question));
    await inside(() => tell(placeQuestion!.options));
    expect((await state()).stayTown!.name).toBe("Sal, Cape Verde");
  });

  it("looks for stays again when the name comes after the list", async () => {
    const { agent, say, inside, state } = await start();
    await agent.updateDetails({ origin: "Lisbon", ...LATER, travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 });
    const question = (await say("I want to go to Cape Verde")).placeQuestion!;
    const { flights } = await say("Sal");
    const nameIt = async () => {
      await inside((instance) => {
        (instance as unknown as { searchedTowns: Map<string, string> }).searchedTowns.set(instance.state.option.id, "Espargos, Cape Verde").set("another", "Sal, Cape Verde");
        instance.setState({ ...instance.state, stayTown: { destination: "Espargos, Cape Verde", name: "Espargos, Cape Verde" } });
        (instance as unknown as { nameStayTown: (...given: unknown[]) => void }).nameStayTown(question, question.options);
      });
      await vi.waitFor(async () => expect((await state()).busy).toBe(false));
    };
    await agent.selectFlight(flights.options[0]!.id, flights.searchId);
    const before = (await state()).stays;
    await nameIt();
    await vi.waitFor(async () => expect((await state()).stays).toMatchObject({ status: "ready" }));
    const after = await state();
    expect(after.stays.searchId).not.toBe(before.searchId);
    expect(last(after)).toMatch(/^Travellers know this place as Sal/);

    // One that was chosen stays.
    await agent.selectStay(after.stays.options[0]!.id, after.stays.searchId);
    await nameIt();
    expect((await state()).stays).toMatchObject({ searchId: after.stays.searchId, selectedId: after.stays.options[0]!.id });
  });

  it("compares the dates again when the name comes after the prices", async () => {
    const { say, inside, state } = await start();
    const year = new Date().getUTCFullYear() + 1;
    const question = (await say(`Is May ${year} or June ${year} better for Cape Verde from Lisbon for 2 people, 4 nights?`)).placeQuestion!;
    const first = (await say("Sal")).research!;
    expect(first.trip!.staysIn).toBe("Sal, Cape Verde");
    await inside((instance) => {
      const { research } = instance.state;
      instance.setState({ ...instance.state, stayTown: { destination: "Espargos, Cape Verde", name: "Espargos, Cape Verde" }, research: { ...research!, trip: { ...research!.trip!, staysIn: "Espargos, Cape Verde" } } });
      (instance as unknown as { nameStayTown: (...given: unknown[]) => void }).nameStayTown(question, question.options);
    });
    await vi.waitFor(async () => {
      const { research, busy } = await state();
      expect(busy).toBe(false);
      expect(research).toMatchObject({ status: "ready", trip: { staysIn: "Sal, Cape Verde" } });
    }, 5_000);
    expect((await state()).messages.some(({ text }) => text.startsWith("Travellers know this place as Sal, so I compared"))).toBe(true);
  });

  it("asks again after the trip went elsewhere and came back", async () => {
    const { agent, state, say } = await start();
    await say("I want to go to Cape Verde");
    const first = (await state()).placeQuestion!;
    await agent.updateDetails({ destination: "Rome" });
    expect((await state()).placeQuestion).toBeNull();
    await agent.updateDetails({ destination: "Cape Verde" });
    const again = (await state()).placeQuestion!;
    expect(again.place).toBe("Cape Verde");
    // Its own lookup belongs to it, and not the one from before.
    expect(again.id).not.toBe(first.id);
  });

  it("looks up names again after leaving and returning to a pending destination question", async () => {
    const { agent, inside, state } = await start();
    world();
    await inside((instance) => {
      Object.assign(instance, { env: { ...(instance as unknown as { env: Env }).env, DEMO: "false" } });
      instance.setState({ ...instance.state, demo: false });
    });
    vi.spyOn(LivePlaces.prototype, "choices").mockImplementation(async (name) =>
      name === "Cape Verde" ? { problem: "country", at: null, options: placeOptions(CAPE_VERDE) } : null);
    const complete: ((described: PlaceOption[]) => void)[] = [];
    vi.spyOn(LivePlaces.prototype, "describe").mockImplementation((_options, tell) =>
      new Promise<void>((resolve) => {
        complete.push((described) => {
          tell(described);
          resolve();
        });
      }));

    try {
      await agent.updateDetails({ destination: "Cape Verde" });
      const first = openPlace(await state());
      expect(first?.loading).toBe(true);
      await agent.updateDetails({ destination: "Rome" });
      await agent.updateDetails({ destination: "Cape Verde" });
      const returned = openPlace(await state());
      expect(returned?.loading).toBe(true);
      expect(returned?.id).not.toBe(first?.id);

      await agent.updateDetails({ destination: "Espargos, Cape Verde" });
      await inside(() => complete[0]!(options.map((option) => ({ ...option, known: "Old name" }))));
      expect((await state()).stayTown?.name).toBe("Espargos, Cape Verde");
      await inside(() => complete[1]!(options));
      expect((await state()).stayTown?.name).toBe("Sal, Cape Verde");
    } finally {
      await inside(() => {
        for (const finish of complete) finish(options);
      });
    }
  });

  it("does not wait for a name for long", async () => {
    const { agent, say, inside } = await start();
    await agent.updateDetails({ origin: "Lisbon", ...LATER, travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 });
    await say("I want to go to Cape Verde");
    const { flights } = await say("Sal");
    const waits: number[] = [];
    const later = globalThis.setTimeout;
    vi.stubGlobal("setTimeout", (run: () => void, ms = 0) => later(run, waits.push(ms) && ms === 10_000 ? 0 : ms));
    await inside((instance) => void Object.assign(instance, { names: new Promise<void>(() => {}) }));
    await agent.selectFlight(flights.options[0]!.id, flights.searchId);
    expect(waits).toContain(10_000);
    expect((await inside((instance) => instance.state)).stays.status).toBe("ready");
  });

  it("waits with the stay search for that name", async () => {
    const asked: string[] = [];
    const real = DemoStays.prototype.search;
    vi.spyOn(DemoStays.prototype, "search").mockImplementation(function (this: DemoStays, query) {
      asked.push(query.destination);
      return real.call(this, query);
    });
    const { agent, say, inside } = await start();
    await agent.updateDetails({ origin: "Lisbon", ...LATER, travellers: 2, budget: 900, needsTransport: false, stayType: "hotel", stayArea: "anywhere", nightlyBudget: 300 });
    const question = (await say("I want to go to Cape Verde")).placeQuestion!;
    const { flights } = await say("Sal");
    await inside((instance) => {
      instance.setState({ ...instance.state, stayTown: { destination: "Espargos, Cape Verde", name: "Espargos, Cape Verde" } });
      const names = new Promise<void>((resolve) => setTimeout(() => {
        (instance as unknown as { nameStayTown: (...given: unknown[]) => void }).nameStayTown(question, question.options);
        resolve();
      }, 50));
      Object.assign(instance, { names });
    });
    await agent.selectFlight(flights.options[0]!.id, flights.searchId);
    // And it does not look twice, although the name came during the search.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked).toEqual(["Sal, Cape Verde"]);
  });

  it("asks before it compares dates, and then goes on with that", async () => {
    const { say } = await start();
    const year = new Date().getUTCFullYear() + 1;
    const asked = await say(`Is May ${year} or June ${year} better for Cape Verde from Lisbon for 2 people, 4 nights?`);
    expect(asked.research?.status).toBe("waiting");
    expect(shownList(asked)).toBe("places");
    const after = await say("Praia");
    expect(after.research).toMatchObject({ status: "ready", trip: { destination: "Praia, Cape Verde" } });
  });

  it("goes on without the question when the check fails, and tries again later", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { agent, inside, state } = await start();
    world({ busy: 99 });
    await inside((instance) => void Object.assign(instance, { env: { ...(instance as unknown as { env: Env }).env, DEMO: "false", DUFFEL_ACCESS_TOKEN: "duffel_test_example" } }));
    vi.spyOn(LivePlaces.prototype, "choices").mockRejectedValueOnce(new Error("busy"));
    await agent.updateDetails({ destination: "Cape Verde" });
    expect(last(await state())).toBe("Where are you travelling from?");
    await agent.updateDetails({ origin: "Lisbon" });
    expect(openPlace(await state())?.problem).toBe("country");
  });
});

it("looks for airports only with a test token", () => {
  expect(() => new DuffelFlights("duffel_live_example")).toThrow(/test tokens/);
});
