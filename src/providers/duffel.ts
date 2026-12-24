import { z } from "zod";
import type { FlightLeg, FlightOffer, FlightQuery } from "../domain/flights";
import { ProviderError } from "./errors";
import type { FlightProvider } from "./flights";
import { HttpError, requestJson } from "./http";

const API = "https://api.duffel.com";
const SUPPLIER_TIMEOUT_MS = 20_000;

const airport = z.object({ iata_code: z.string() });
const segment = z.object({
  origin: airport,
  destination: airport,
  departing_at: z.string(),
  arriving_at: z.string(),
  stops: z.array(z.unknown()).nullish(),
});
const slice = z.object({ duration: z.string().nullish(), segments: z.array(segment).min(1) });
const offer = z.object({
  id: z.string(),
  live_mode: z.boolean(),
  total_amount: z.string(),
  total_currency: z.string(),
  expires_at: z.string(),
  owner: z.object({ name: z.string() }),
  slices: z.array(slice),
});
type DuffelOffer = z.infer<typeof offer>;

const offerRequest = z.object({ data: z.object({ offers: z.array(offer) }) });
const suggestions = z.object({
  data: z.array(z.object({ iata_code: z.string().nullish(), name: z.string() })),
});

export class DuffelFlights implements FlightProvider {
  constructor(private readonly token: string) {
    if (!token.startsWith("duffel_test_")) {
      throw new ProviderError("Only Duffel test tokens are allowed, so flight search is off.");
    }
  }

  async search(query: FlightQuery, signal?: AbortSignal): Promise<FlightOffer[]> {
    const [origin, destination] = await Promise.all([
      this.findPlace(query.origin, signal),
      this.findPlace(query.destination, signal),
    ]);
    const url = new URL("/air/offer_requests", API);
    url.searchParams.set("return_offers", "true");
    url.searchParams.set("supplier_timeout", String(SUPPLIER_TIMEOUT_MS));

    const { data } = await this.request(url, offerRequest, signal, {
      data: {
        slices: [
          { origin, destination, departure_date: query.departOn },
          { origin: destination, destination: origin, departure_date: query.returnOn },
        ],
        passengers: Array.from({ length: query.travellers }, () => ({ type: "adult" })),
        cabin_class: "economy",
      },
    });
    return data.offers.filter((found) => !found.live_mode && found.slices.length === 2).map(toOffer);
  }

  /** Turns "Lisbon" into LIS. A city code covers all of its airports. */
  private async findPlace(name: string, signal?: AbortSignal): Promise<string> {
    const url = new URL("/places/suggestions", API);
    url.searchParams.set("query", name);
    const { data } = await this.request(url, suggestions, signal);
    const code = data.find((place) => place.iata_code)?.iata_code;
    if (!code) throw new ProviderError(`I couldn't find an airport for "${name}". Try a nearby city.`);
    return code;
  }

  private async request<T>(url: URL, schema: z.ZodType<T>, signal?: AbortSignal, body?: unknown): Promise<T> {
    try {
      return await requestJson(url, schema, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${this.token}`, "Duffel-Version": "v2" },
        body,
        signal,
        timeoutMs: SUPPLIER_TIMEOUT_MS + 10_000,
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        throw new ProviderError("Duffel refused the token. Check DUFFEL_ACCESS_TOKEN.");
      }
      throw error;
    }
  }
}

function toOffer(found: DuffelOffer): FlightOffer {
  return {
    id: found.id,
    airline: found.owner.name,
    price: { amount: Number(found.total_amount), currency: found.total_currency },
    outbound: toLeg(found.slices[0]!),
    inbound: toLeg(found.slices[1]!),
    expiresAt: found.expires_at,
  };
}

function toLeg({ segments, duration }: DuffelOffer["slices"][number]): FlightLeg {
  const first = segments[0]!;
  const last = segments.at(-1)!;
  const stopsOnTheWay = segments.reduce((total, { stops }) => total + (stops?.length ?? 0), 0);
  return {
    from: first.origin.iata_code,
    to: last.destination.iata_code,
    departAt: first.departing_at,
    arriveAt: last.arriving_at,
    durationMinutes: duration ? toMinutes(duration) : null,
    stops: segments.length - 1 + stopsOnTheWay,
  };
}

/** ISO 8601 durations, such as PT2H55M or P1DT3H. */
function toMinutes(duration: string): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(duration);
  if (!match) return null;
  const [days, hours, minutes] = match.slice(1).map((part) => Number(part ?? 0));
  return days! * 1440 + hours! * 60 + minutes!;
}
