import type { FlightOffer, FlightQuery } from "../domain/flights";
import type { BookingProvider } from "./booking";
import { DemoFlights } from "./demo-flights";
import { DuffelFlights } from "./duffel";
import { ProviderError } from "./errors";

export interface FlightProvider extends BookingProvider {
  search(query: FlightQuery, signal?: AbortSignal): Promise<FlightOffer[]>;
}

/** Only demo mode uses invented flights. A missing key is an error, never a silent switch. */
export function flightProvider(env: Env): FlightProvider {
  if (env.DEMO === "true") return new DemoFlights();
  if (!env.DUFFEL_ACCESS_TOKEN) {
    throw new ProviderError("Flight search isn't set up yet: DUFFEL_ACCESS_TOKEN is missing.");
  }
  return new DuffelFlights(env.DUFFEL_ACCESS_TOKEN);
}
