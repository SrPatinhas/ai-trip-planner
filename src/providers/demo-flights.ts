import type { FlightLeg, FlightOffer, FlightQuery } from "../domain/flights";
import { DemoBooking } from "./demo-booking";
import type { FlightProvider } from "./flights";

const AIRLINES = ["Demo Air", "Sample Airways", "Price Rise Jet"];
const OFFER_LIFETIME_MS = 30 * 60_000;

/** Invented flights for demo mode and tests. The same query always gives the same prices. */
export class DemoFlights extends DemoBooking implements FlightProvider {
  async search(query: FlightQuery): Promise<FlightOffer[]> {
    const from = demoCode(query.origin);
    const to = demoCode(query.destination);
    const base = 60 + ([...`${from}${to}`].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 60);

    return AIRLINES.map((airline, index) => ({
      id: index === 2 ? "demo-flight-price-rise" : `demo-flight-${index + 1}`,
      airline,
      price: { amount: (base + index * 35) * query.travellers, currency: "EUR" },
      outbound: leg(from, to, query.departOn, 7 + index * 4, index),
      inbound: leg(to, from, query.returnOn, 9 + index * 4, index),
      expiresAt: new Date(Date.now() + OFFER_LIFETIME_MS).toISOString(),
    }));
  }
}

function leg(from: string, to: string, date: string, hour: number, index: number): FlightLeg {
  const stops = index === 1 ? 1 : 0;
  const durationMinutes = 150 + stops * 120;
  const at = (minutes: number) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 60_000).toISOString().slice(0, 19);
  return {
    from,
    to,
    departAt: at(hour * 60 + 20),
    arriveAt: at(hour * 60 + 20 + durationMinutes),
    durationMinutes,
    stops,
  };
}

const demoCode = (place: string): string =>
  place.normalize("NFD").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase().padEnd(3, "X");
