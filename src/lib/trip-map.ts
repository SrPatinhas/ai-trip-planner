import { openPlace, selected, spotOf, staysIn, stopMapName, type TripState } from "../agent/state";
import { cityOf } from "../domain/cities";
import type { FlightOffer } from "../domain/flights";
import { kmBetween, type Point } from "../domain/geo";

/** A place on a map, with the name that the user knows it by. */
export interface MapPlace {
  name: string;
  code: string | null;
  at: Point;
}

export interface FlightRoute {
  from: MapPlace;
  to: MapPlace;
  /** The airports where the chosen flight stops. */
  via: { code: string; at: Point }[];
  /** The length of the whole way, in straight lines. */
  km: number;
  /** The chosen flight, or null while the route is only a preview. */
  flight: FlightOffer | null;
}

type MapTrip = Pick<TripState, "details" | "flights" | "spots" | "place" | "placeQuestion" | "stops">;

/** The way there: between the airports of the chosen flight, and before that between the two cities. */
export function flightRoute(trip: MapTrip): FlightRoute | null {
  const { origin, destination } = trip.details;
  if (!origin || !destination || openPlace(trip)) return null;
  const flight = selected(trip.flights);
  const path = flight?.outbound.path ?? [origin, destination].flatMap((name) => spotOf(trip, name) ?? []);
  const [first, last] = [path[0], path.at(-1)];
  if (!first || !last || path.length < 2 || kmBetween(first.at, last.at) < 1) return null;
  return {
    from: { ...first, name: cityOf(origin) },
    to: { ...last, name: cityOf(destination) },
    via: path.slice(1, -1).map(({ code, at }) => ({ code: code!, at })),
    km: path.slice(1).reduce((sum, { at }, index) => sum + kmBetween(path[index]!.at, at), 0),
    flight,
  };
}

/** Where the user stays, in the order of the trip. The middle of a city is better to see than its airport. */
export function stayPlaces(trip: MapTrip & Pick<TripState, "stayTown" | "stopMapLocations" | "demo">): MapPlace[] {
  const destination = staysIn(trip);
  if (!destination || openPlace(trip)) return [];
  const middle = trip.place?.name === destination ? trip.place.at : null;
  return [destination, ...trip.stops.map((stop) => stopMapName(trip, stop))].flatMap((name, index) => {
    if (!name) return [];
    const spot = spotOf(trip, name);
    const at = (index === 0 && middle) || spot?.at;
    return at ? [{ name: cityOf(name), code: spot?.code ?? null, at }] : [];
  });
}
