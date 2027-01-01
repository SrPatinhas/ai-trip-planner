import type { Point } from "./geo";

/** A photo with what its licence asks to show next to it. */
export interface Photo {
  url: string;
  author: string;
  license: string;
  /** The photo's own page, with the full licence. */
  page: string;
}

/** What is known about a destination, for its flag and photo. Anything that is not certain is null. */
export interface Place {
  /** The destination as the trip has it. */
  name: string;
  /** ISO 3166 code of two letters. */
  country: string | null;
  photo: Photo | null;
  /** The middle of the place. Missing in trips from before the app read it. */
  at?: Point | null;
}

/** Where a name of the trip is on the map. */
export interface Spot {
  /** The start, the destination or a stop, as the trip has it. */
  name: string;
  /** Its airport, or the code for all airports of a city. Null for a place without one. */
  code: string | null;
  at: Point;
}
