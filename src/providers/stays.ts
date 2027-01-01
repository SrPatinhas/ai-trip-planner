import type { StayOffer, StayQuery } from "../domain/stays";
import type { BookingProvider } from "./booking";
import { DemoStays } from "./demo-stays";
import { ProviderError } from "./errors";
import { LiteApiStays } from "./liteapi";

export interface StayProvider extends BookingProvider {
  search(query: StayQuery, signal?: AbortSignal, onPlaceCountry?: (country: string | null) => void): Promise<StayOffer[]>;
}

/** Only demo mode uses invented stays. A missing key is an error, never a silent switch. */
export function stayProvider(env: Env): StayProvider {
  if (env.DEMO === "true") return new DemoStays();
  if (!env.LITEAPI_KEY) {
    throw new ProviderError("Stay search isn't set up yet: LITEAPI_KEY is missing.");
  }
  return new LiteApiStays(env.LITEAPI_KEY);
}
