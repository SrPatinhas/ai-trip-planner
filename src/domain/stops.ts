import { cityOf } from "./cities";
import { formatDateRange, plural } from "./format";
import { addDays, nights, type TripDetails } from "./trip";

/** A place to sleep after the first destination. The first one keeps the nights that the others leave. */
export interface Stop {
  id: string;
  destination: string;
  /** A neighbourhood or landmark, or "anywhere". */
  area: string;
  nights: number;
}

/** A request about the stops, from the page, the LLM or the demo's stand-in. Nothing in it is trusted yet. */
export type StopRequest =
  | { action: "set"; destination: string; nights?: number | null; area?: string | null }
  | { action: "remove"; destination: string };

/** Each one needs a search of its own for every date option, and a day has 20. */
export const MAX_STOPS = 3;
export const MAX_STOP_NIGHTS = 60;

/** Names the stay at the first destination. It is what bookings from before there were stops say too. */
export const FIRST_STAY = "stay";
/** Names the stay at a stop, in the trip and in its bookings. Only letters, digits and dashes, for the workflow. */
export const stayKey = ({ id }: Pick<Stop, "id">): string => `${FIRST_STAY}-${id}`;
export const stayKeys = ({ stops }: { stops?: Stop[] }): string[] => [FIRST_STAY, ...(stops ?? []).map(stayKey)];

const placeName = (place: string): string => place.trim().toLowerCase();

/** A full name match takes priority over a bare city matching a qualified name. */
export const exactPlace = (a: string, b: string): boolean => placeName(a) === placeName(b);

/** "Florence" is also "Florence, Italy", but not when both name a country and they differ. */
export function samePlace(a: string | null, b: string | null): boolean {
  if (!a || !b) return a === b;
  return exactPlace(a, b) || (!(a.includes(",") && b.includes(",")) && cityOf(placeName(a)) === cityOf(placeName(b)));
}

export interface StayDates {
  checkIn: string;
  checkOut: string;
}

/**
 * The nights at one place, counted back from the day of return. Only the
 * first place depends on the flight, so another flight leaves the others alone.
 */
export function plannedNights(arriveOn: string | null, returnOn: string | null, stops: Stop[], key: string): StayDates | null {
  if (!returnOn) return null;
  let checkOut = returnOn;
  for (const stop of stops.toReversed()) {
    const checkIn = addDays(checkOut, -stop.nights);
    if (stayKey(stop) === key) return { checkIn, checkOut };
    checkOut = checkIn;
  }
  return arriveOn && key === FIRST_STAY ? { checkIn: arriveOn, checkOut } : null;
}

/** Why the stops don't fit between the dates of the trip, or null. */
export function tooManyNights({ destination, departOn, returnOn }: Pick<TripDetails, "destination" | "departOn" | "returnOn">, stops: Stop[]): string | null {
  if (!departOn || !returnOn || stops.length === 0) return null;
  const all = nights({ checkIn: departOn, checkOut: returnOn });
  const taken = stops.reduce((sum, stop) => sum + stop.nights, 0);
  if (taken < all) return null;
  const names = stops.map((stop) => stop.destination).join(" and ");
  return `The trip has ${plural(all, "night")} from ${formatDateRange(departOn, returnOn)}, and ${names} would take ${taken}. That leaves none for ${destination ?? "the first place"}. Give them fewer nights, or change the dates.`;
}
