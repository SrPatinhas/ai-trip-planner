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
}
