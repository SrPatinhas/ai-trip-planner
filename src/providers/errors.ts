import { cityOf } from "../domain/cities";

/** A failure that can be explained to the user. The message is shown as it is. */
export class ProviderError extends Error {
  override name = "ProviderError";
}

/** A place that the user has to name more exactly. */
export class UnclearPlaceError extends ProviderError {
  constructor(
    /** What the user called it. */
    readonly place: string,
    /** What it can be, as "City, Country". */
    readonly choices: string[],
    isShared: boolean,
  ) {
    const all = new Intl.ListFormat("en", { type: "disjunction", style: "long" }).format(choices.map((choice) => `“${choice}”`));
    super(
      isShared
        ? `There is more than one ${cityOf(place)}. Do you mean ${all}?`
        : `I'm not sure which airport to use for ${place}. Do you mean ${all}? If not, name a nearby city with an airport.`,
    );
  }
}

export const messageFor = (error: unknown, fallback: string): string =>
  error instanceof ProviderError ? error.message : fallback;
