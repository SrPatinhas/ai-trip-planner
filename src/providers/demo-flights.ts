import type { FlightLeg, FlightOffer, FlightQuery, FlightTerms } from "../domain/flights";
import { DemoBooking } from "./demo-booking";
import type { FlightProvider } from "./flights";

const AIRLINES = ["Demo Air", "Sample Airways", "Price Rise Jet"];
const euros = (amount: number) => ({ amount, currency: "EUR" });
/** One of them states nothing, as real airlines sometimes do. */
const TERMS: FlightTerms[] = [
  { bags: { cabin: 1, checked: 0 }, refund: { allowed: false, fee: null }, change: { allowed: true, fee: euros(50) } },
  { bags: { cabin: 1, checked: 1 }, refund: { allowed: true, fee: euros(40) }, change: { allowed: true, fee: euros(0) } },
  { bags: null, refund: null, change: null },
];
const OFFER_LIFETIME_MS = 30 * 60_000;

/** Invented flights for demo mode and tests. The same query always gives the same prices. */
export class DemoFlights extends DemoBooking implements FlightProvider {
  async search(query: FlightQuery): Promise<FlightOffer[]> {
    const [from, to] = demoCodes(query.origin, query.destination);
    const base = 60 + ([...`${from}${to}`].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 60);

    return AIRLINES.map((airline, index) => ({
      id: index === 2 ? "demo-flight-price-rise" : `demo-flight-${index + 1}`,
      airline,
      price: { amount: (base + index * 35) * query.travellers, currency: "EUR" },
      outbound: leg(from, to, query.departOn, 7 + index * 4, index),
      inbound: leg(to, from, query.returnOn, 9 + index * 4, index),
      expiresAt: new Date(Date.now() + OFFER_LIFETIME_MS).toISOString(),
      terms: TERMS[index],
      logo: null,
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

/** Invents an airport code for each place: the same one only when both are the same place. */
function demoCodes(origin: string, destination: string): [string, string] {
  const from = letters(origin).slice(0, 3).padEnd(3, "X");
  const to = letters(destination).slice(0, 3).padEnd(3, "X");
  if (from !== to || normal(origin) === normal(destination)) return [from, to];
  // San Francisco and Santiago would both be SAN.
  const last = [...letters(destination).slice(3), "X", "Z"].find((letter) => letter !== from[2]);
  return [from, `${to.slice(0, 2)}${last}`];
}

const letters = (place: string) => place.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase();
const normal = (place: string) => place.normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
