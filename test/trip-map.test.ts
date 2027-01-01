import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initialTripState, stopMapContext, type TripState } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import type { FlightOffer } from "../src/domain/flights";
import { fitMap, kmBetween, shortestWay } from "../src/domain/geo";
import { emptyDetails } from "../src/domain/trip";
import { flightRoute, stayPlaces } from "../src/lib/trip-map";
import { DemoFlights } from "../src/providers/demo-flights";
import { DuffelFlights } from "../src/providers/duffel";
import { LivePlaces } from "../src/providers/places";
import { DEPART, RETURN } from "./dates";

afterEach(() => vi.unstubAllGlobals());

const LISBON = { lat: 38.78, lng: -9.14 };
const ROME = { lat: 41.8, lng: 12.25 };
const NEW_YORK = { lat: 40.64, lng: -73.78 };
const SYDNEY = { lat: -33.95, lng: 151.18 };
const LOS_ANGELES = { lat: 33.94, lng: -118.41 };
const LONDON = { lat: 51.47, lng: -0.46 };

describe("the line of a flight", () => {
  it("starts and ends at the airports and bends towards the pole", () => {
    const way = shortestWay(LISBON, NEW_YORK);
    expect([way[0], way.at(-1)]).toEqual([LISBON, NEW_YORK]);
    expect(Math.max(...way.map(({ lat }) => lat))).toBeGreaterThan(42);
    const length = way.slice(1).reduce((sum, point, index) => sum + kmBetween(way[index]!, point), 0);
    expect(length).toBeCloseTo(kmBetween(LISBON, NEW_YORK), 0);
    expect(shortestWay(ROME, ROME)).toEqual([ROME, ROME]);
  });

  it("zooms out far enough to fit a polar route", () => {
    const route = shortestWay({ lat: -43.5, lng: 172.5 }, { lat: 78.25, lng: 15.46 });
    const { zoom, pins } = fitMap(route, { width: 400, height: 300, margin: 48, isRoute: true });
    expect(zoom).toBe(0);
    expect(pins.every(({ left, top }) => left >= 0 && left <= 400 && top >= 0 && top <= 300)).toBe(true);
  });

  it("goes on over the edge of the map, and doesn't jump back", () => {
    const frame = { width: 400, height: 300, margin: 48, isRoute: true };
    for (const stops of [[LOS_ANGELES, SYDNEY], [LONDON, LOS_ANGELES, SYDNEY]]) {
      const { pins } = fitMap(stops.slice(1).flatMap((stop, index) => shortestWay(stops[index]!, stop)), frame);
      // Always to the west.
      expect(pins.slice(1).every(({ left }, index) => left <= pins[index]!.left + 0.01)).toBe(true);
      expect(pins.every(({ left, top }) => left >= 0 && left <= 400 && top >= 0 && top <= 300)).toBe(true);
    }
  });
});

const query = { origin: "Lisbon", destination: "Rome, Italy", departOn: DEPART, returnOn: RETURN, travellers: 1 };
const trip: TripState = {
  ...initialTripState,
  details: { ...emptyDetails, ...query },
  spots: [
    { name: "Lisbon", code: "LIS", at: LISBON },
    { name: "Rome, Italy", code: "ROM", at: ROME },
  ],
};
const chosen = async (path?: FlightOffer["outbound"]["path"]): Promise<TripState> => {
  const [offer] = await new DemoFlights().search(query);
  const option = { ...offer!, outbound: { ...offer!.outbound, path } };
  return { ...trip, flights: { ...trip.flights, status: "ready", options: [option], selectedId: option.id } };
};

describe("what the map shows", () => {
  it("is a preview between the cities until a flight is chosen", () => {
    expect(flightRoute(trip)).toMatchObject({ from: { name: "Lisbon", code: "LIS" }, to: { name: "Rome", code: "ROM" }, via: [], flight: null });
    expect(flightRoute({ ...trip, spots: trip.spots.slice(1) })).toBeNull();
    expect(flightRoute({ ...trip, details: { ...trip.details, origin: null } })).toBeNull();
  });

  it("follows the airports of the chosen flight", async () => {
    const madrid = { code: "MAD", at: { lat: 40.47, lng: -3.56 } };
    const route = flightRoute(await chosen([{ code: "LIS", at: LISBON }, madrid, { code: "FCO", at: ROME }]))!;
    expect(route).toMatchObject({ to: { name: "Rome", code: "FCO" }, via: [madrid] });
    expect(route.km).toBeGreaterThan(kmBetween(LISBON, ROME));
    expect(route.flight).not.toBeNull();
    // Without the airports, the cities are still there.
    expect(flightRoute(await chosen())).toMatchObject({ to: { code: "ROM" }, via: [] });
  });

  it("has nothing while the user still has to choose the place", () => {
    const asked = { ...trip, placeQuestion: { id: "q", field: "destination", place: "Rome, Italy", problem: "country", at: null, options: [], loading: false } as TripState["placeQuestion"] };
    expect(flightRoute(asked)).toBeNull();
    expect(stayPlaces(asked)).toEqual([]);
  });

  it("shows the middle of the city and not its airport, and then the stops", () => {
    const middle = { lat: 41.89, lng: 12.48 };
    const at = { lat: 43.77, lng: 11.26 };
    const stops = [{ id: "a", destination: "Florence, Italy", area: "anywhere", nights: 2 }, { id: "b", destination: "Nowhere", area: "anywhere", nights: 1 }];
    const full = { ...trip, stops, place: { name: "Rome, Italy", country: "IT", photo: null, at: middle }, spots: [...trip.spots, { name: "Florence, Italy", code: null, at }] };
    expect(stayPlaces(full)).toEqual([{ name: "Rome", code: "ROM", at: middle }, { name: "Florence", code: null, at }]);
    expect(stayPlaces({ ...full, place: null })[0]!.at).toEqual(ROME);
  });
});

it("uses only the current stay search's country for a bare stop", () => {
  const stop = { id: "p", destination: "Perth", area: "anywhere", nights: 1 };
  const context = stopMapContext(trip.details.destination, stop);
  const australia = { lat: -31.95, lng: 115.86 };
  const scotland = { lat: 56.4, lng: -3.43 };
  const spots = [...trip.spots, { name: "Perth", code: "PER", at: australia }, { name: "Perth, Australia", code: "PER", at: australia }];
  const state = { ...trip, stops: [stop], spots };
  const resolve = (name: string) => ({ ...state, stopMapLocations: { p: { context, name } } });
  expect(stayPlaces(state).map(({ name }) => name)).toEqual(["Rome"]);
  expect(stayPlaces(resolve("Perth, Australia")).at(-1)?.at).toEqual(australia);
  const uk = resolve("Perth, United Kingdom");
  expect(stayPlaces(uk).map(({ name }) => name)).toEqual(["Rome"]);
  expect(stayPlaces({ ...uk, spots: [...spots, { name: "Perth, United Kingdom", code: null, at: scotland }] }).at(-1)?.at).toEqual(scotland);
  expect(stayPlaces({ ...resolve("Perth, Australia"), details: { ...trip.details, destination: "London" } })).toEqual([]);
});

/** Answers as Duffel and Wikipedia do. */
function world(suggestions: object[], pages: object[] = []) {
  const asked: URL[] = [];
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(input);
    asked.push(url);
    return url.hostname === "api.duffel.com" ? Response.json({ data: suggestions }) : Response.json({ query: { pages } });
  });
  return asked;
}
const airport = (iata_code: string, city_name: string, iata_country_code: string, latitude: number, longitude: number) => ({ iata_code, city_name, iata_country_code, latitude, longitude, name: `${city_name} Airport`, type: "airport" });
const live = () => {
  const duffel = new DuffelFlights("duffel_test_x");
  return new LivePlaces(async () => null, duffel);
};

describe("finding a place on the map", () => {
  it("takes the middle of the airports of a large city, without a namesake in another country", async () => {
    world([
      { iata_code: "LON", iata_country_code: "GB", name: "London", type: "city" },
      airport("LHR", "London", "GB", 51.4, -0.4),
      airport("STN", "London", "GB", 51.8, 0.2),
      airport("YXU", "London", "CA", 43, -81),
    ]);
    const spot = (await live().spot("London, United Kingdom"))!;
    expect(spot).toMatchObject({ name: "London, United Kingdom", code: "LON" });
    expect(spot.at.lat).toBeCloseTo(51.6);
    expect(spot.at.lng).toBeCloseTo(-0.1);
  });

  it("never puts a named airport at the coordinates of another airport", async () => {
    const heathrow = { ...airport("LHR", "London", "GB", 51.47, -0.45), name: "London Heathrow" };
    const stansted = { ...airport("STN", "London", "GB", 51.89, 0.24), name: "London Stansted" };
    const duffel = new DuffelFlights("duffel_test_x");
    world([heathrow, stansted]);
    expect(await duffel.spot(heathrow.name)).toEqual({ code: "LHR", at: { lat: 51.47, lng: -0.45 } });
    world([{ ...heathrow, latitude: null }, stansted]);
    expect(await duffel.spot(heathrow.name)).toBeNull();
  });

  it("finds a country-qualified town when Duffel only knows a namesake abroad", async () => {
    world([airport("PER", "Perth", "AU", -31.95, 115.86)], [{ title: "Perth", coordinates: [{ lat: 56.4, lon: -3.43, country: "GB" }] }]);
    expect(await live().spot("Perth, United Kingdom")).toMatchObject({ code: null, at: { lat: 56.4, lng: -3.43 } });
  });

  it("asks Wikipedia about a town without an airport", async () => {
    world([], [{ title: "Siena", coordinates: [{ lat: 43.32, lon: 11.33, country: "IT" }] }]);
    expect(await live().spot("Siena, Italy")).toEqual({ name: "Siena, Italy", code: null, at: { lat: 43.32, lng: 11.33 } });
  });

  it("takes no namesake in another country when Wikipedia doesn't say the country", async () => {
    const at = (lat: number, lon: number) => ({ title: "Newport", coordinates: [{ lat, lon }] });
    world([], [at(41, -71), at(51, -3)]);
    const near = async ({ lat }: { lat: number }) => [{ code: "X", city: "X", name: "X", isCity: false, country: lat === 51 ? "GB" : "US" }];
    const places = new LivePlaces(async () => null, { unclear: async () => null, near, spot: async () => null });
    expect((await places.spot("Newport, United Kingdom"))!.at).toEqual({ lat: 51, lng: -3 });
    expect(await places.spot("Newport, Japan")).toBeNull();
  });

  it("doesn't guess when a name has several places", async () => {
    const asked = world([airport("FLR", "Florence", "IT", 43.8, 11.2), airport("FLO", "Florence", "US", 34.2, -79.7)]);
    expect(await live().spot("Florence")).toBeNull();
    expect(asked.every(({ hostname }) => hostname === "api.duffel.com")).toBe(true);
  });
});

describe("a trip", () => {
  it("finds its places once they are clear, and drops those that left", async () => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    const spots = () => runInDurableObject(agent, ({ state }: TripAgent) => state.spots.map(({ name }) => name).toSorted());
    await agent.updateDetails({ origin: "Lisbon", destination: "Cape Verde" });
    expect(await spots()).toEqual([]);
    // The option that was chosen has its position already.
    await agent.updateDetails({ destination: "Praia, Cape Verde" });
    await vi.waitFor(async () => expect(await spots()).toEqual(["Lisbon", "Praia, Cape Verde"]));
    await agent.updateDetails({ destination: "Rome" });
    await vi.waitFor(async () => expect(await spots()).toEqual(["Lisbon", "Rome"]));
  });
});
