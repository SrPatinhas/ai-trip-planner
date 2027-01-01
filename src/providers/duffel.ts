import { z } from "zod";
import type { Condition, FlightLeg, FlightOffer, FlightQuery, FlightTerms } from "../domain/flights";
import type { BookResult } from "../domain/booking";
import { type Money, samePrice } from "../domain/money";
import type { Offer, Order, Quote } from "./booking";
import { messageFor, ProviderError, UnclearPlaceError } from "./errors";
import { choiceAirportCode, type CityMatch, cityOf, countryCode, findCity, type FoundCity, simple } from "../domain/cities";
import { countryName } from "../domain/format";
import { around, type Point } from "../domain/geo";
import type { Spot } from "../domain/place";
import { type PlaceChoices, placeOptions } from "../domain/place-choice";
import type { FlightProvider } from "./flights";
import { HttpError, httpsUrl, isRefusal, type RequestOptions, requestJson } from "./http";

const API = "https://api.duffel.com";
const SUPPLIER_TIMEOUT_MS = 20_000;
/** Far enough for a whole group of islands. */
const NEARBY_METRES = 300_000;

/** For "unknown", the options only have a similar name. */
export type Unclear = Pick<PlaceChoices, "options"> & { problem: "country" | "name" | "unknown" };

/** Airlines can take up to 120 seconds to confirm. */
const BOOKING_TIMEOUT_MS = 130_000;

const airport = z.object({ iata_code: z.string(), time_zone: z.string().nullish(), latitude: z.number().nullish(), longitude: z.number().nullish() });
const baggage = z.object({ type: z.string(), quantity: z.number() });
const condition = z
  .object({ allowed: z.boolean(), penalty_amount: z.string().nullish(), penalty_currency: z.string().nullish() })
  .nullish();
const segment = z.object({
  origin: airport,
  destination: airport,
  departing_at: z.string(),
  arriving_at: z.string(),
  stops: z.array(z.object({ airport: airport.nullish().catch(null) })).nullish(),
  passengers: z.array(z.object({ baggages: z.array(baggage).nullish() })).nullish(),
});
const slice = z.object({ duration: z.string().nullish(), segments: z.array(segment).min(1) });
const offer = z.object({
  id: z.string(),
  live_mode: z.boolean(),
  total_amount: z.string(),
  total_currency: z.string(),
  expires_at: z.string(),
  owner: z.object({ name: z.string(), logo_symbol_url: z.string().nullish() }),
  conditions: z.object({ refund_before_departure: condition, change_before_departure: condition }).nullish(),
  slices: z.array(slice),
});
type DuffelOffer = z.infer<typeof offer>;

const offerRequest = z.object({ data: z.object({ offers: z.array(offer) }) });
const singleOffer = z.object({
  data: z.object({
    id: z.string(),
    live_mode: z.boolean(),
    total_amount: z.string(),
    total_currency: z.string(),
    passengers: z.array(z.object({ id: z.string() })),
    passenger_identity_documents_required: z.boolean().nullish(),
  }),
});
const createdOrder = z.object({ data: z.object({ id: z.string(), booking_reference: z.string() }) });
const cancellation = z.object({
  data: z.object({
    id: z.string(),
    refund_amount: z.string().nullish(),
    refund_currency: z.string().nullish(),
  }),
});
const suggestions = z.object({
  data: z.array(z.object({ iata_code: z.string().nullish(), iata_country_code: z.string().nullish(), name: z.string(), city_name: z.string().nullish(), type: z.string().nullish(), latitude: z.number().nullish(), longitude: z.number().nullish() })),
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

    const { data } = await this.request(url, offerRequest, {
      signal,
      body: {
        data: {
          slices: [
            { origin, destination, departure_date: query.departOn },
            { origin: destination, destination: origin, departure_date: query.returnOn },
          ],
          passengers: Array.from({ length: query.travellers }, () => ({ type: "adult" })),
          cabin_class: "economy",
        },
      },
    });
    return data.offers.filter((found) => !found.live_mode && found.slices.length === 2).map(toOffer);
  }

  async quote({ id }: Offer): Promise<Quote> {
    const { data } = await this.fetchOffer(id);
    if (data.passenger_identity_documents_required) {
      throw new ProviderError("This airline needs passport details, which the app doesn't collect.");
    }
    return { token: id, price: toPrice(data) };
  }

  async book(offerId: string, { key, price, party }: Order): Promise<BookResult> {
    let current: z.infer<typeof singleOffer>["data"];
    try {
      ({ data: current } = await this.fetchOffer(offerId));
    } catch (error) {
      return { status: "failed", problem: messageFor(error, isRefusal(error) ? "The offer is no longer available." : NO_ANSWER) };
    }
    if (!samePrice(toPrice(current), price)) return { status: "price-changed", price: toPrice(current) };

    try {
      const { data } = await this.request(
        new URL("/air/orders", API),
        createdOrder,
        {
          timeoutMs: BOOKING_TIMEOUT_MS,
          body: {
            data: {
              type: "instant",
              selected_offers: [offerId],
              payments: [
                { type: "balance", amount: current.total_amount, currency: current.total_currency },
              ],
              passengers: current.passengers.map(({ id }, index) => {
                const traveller = party.travellers[index]!;
                return {
                  id,
                  title: traveller.title,
                  given_name: traveller.givenName,
                  family_name: traveller.familyName,
                  gender: traveller.gender,
                  born_on: traveller.bornOn,
                  email: party.email,
                  phone_number: party.phone,
                };
              }),
              metadata: { booking_key: key },
            },
          },
        },
      );
      return { status: "booked", id: data.id, reference: data.booking_reference };
    } catch (error) {
      return this.readBookingError(error, offerId);
    }
  }

  async cancel(orderId: string): Promise<Money | null> {
    const url = new URL("/air/order_cancellations", API);
    try {
      const { data } = await this.request(url, cancellation, { body: { data: { order_id: orderId } } });
      await this.request(new URL(`${url.pathname}/${data.id}/actions/confirm`, API), cancellation, { body: {} });
      const { refund_amount: amount, refund_currency: currency } = data;
      return amount && currency ? { amount: Number(amount), currency } : null;
    } catch (error) {
      // An earlier try worked, but its answer got lost.
      if (error instanceof HttpError && error.code === "already_cancelled") return null;
      throw error;
    }
  }

  /**
   * Duffel documents 422 and 503 as "nothing was booked", and it refuses 400,
   * 401, 403 and 429 before it asks the airline. For anything else, such as a
   * timeout or a 500, the airline may have booked it.
   */
  private async readBookingError(error: unknown, offerId: string): Promise<BookResult> {
    // The status and code only. Anything else could repeat what was sent.
    console.error("Duffel did not book", error instanceof HttpError ? error.message : (error as Error).name);
    // A refused token.
    if (error instanceof ProviderError) return { status: "failed", problem: error.message };
    if (!(error instanceof HttpError)) return { status: "unknown" };
    if (error.status === 503) return { status: "failed", problem: NO_ANSWER };
    if (error.status === 429) return { status: "failed", problem: "Duffel is too busy. Try again in a minute." };
    if ([400, 403].includes(error.status)) return { status: "failed", problem: "Duffel refused the booking." };
    if (error.status !== 422 || error.code === "duplicate_booking") return { status: "unknown" };
    if (error.code === "price_changed") {
      const found = await this.fetchOffer(offerId).catch(() => null);
      if (found) return { status: "price-changed", price: toPrice(found.data) };
    }
    return { status: "failed", problem: PROBLEMS[error.code ?? ""] ?? "The airline refused the booking." };
  }

  private async fetchOffer(id: string) {
    const url = new URL(`/air/offers/${encodeURIComponent(id)}`, API);
    const found = await this.request(url, singleOffer);
    if (found.data.live_mode) throw new ProviderError("This is not a test offer, so it can't be booked.");
    return found;
  }

  /** The country of the place that a flight search for this name uses, or null. */
  async countryOf(name: string, signal?: AbortSignal): Promise<string | null> {
    return (await this.locate(name, signal))?.country ?? null;
  }

  /** Where the airport for this name is. For a city with several, that is the middle of them. It fails when the name isn't clear. */
  async spot(name: string, signal?: AbortSignal): Promise<Omit<Spot, "name"> | null> {
    const { found, matches } = await this.look(name, signal);
    if (found.status === "unsure") throw new UnclearPlaceError(name, found.choices, found.isShared);
    if (found.status !== "found") return null;
    const { code, country, city, at, isCity } = found.match;
    if (at) return { code, at };
    if (!isCity) return null;
    const airports = matches.flatMap((match) => (!match.isCity && match.at && match.city === city && match.country === country ? [match.at] : []));
    return airports.length > 0 ? { code, at: around(airports).middle } : null;
  }

  /** Turns "Lisbon" into LIS. A city code covers all of its airports. */
  private async findPlace(name: string, signal?: AbortSignal): Promise<string> {
    const code = (await this.locate(name, signal))?.code;
    if (!code) throw new ProviderError(`I couldn't find an airport for "${name}". Try a nearby city, by its English name, or the code of an airport.`);
    return code;
  }

  /** The one place that this name means, or null when there is none. It fails with a question when it isn't clear. */
  private async locate(name: string, signal?: AbortSignal): Promise<CityMatch | null> {
    const { found } = await this.look(name, signal);
    if (found.status === "unsure") throw new UnclearPlaceError(name, found.choices, found.isShared);
    return found.status === "found" ? found.match : null;
  }

  private async look(name: string, signal?: AbortSignal): Promise<{ found: FoundCity; matches: CityMatch[] }> {
    const code = choiceAirportCode(name);
    let matches = await this.suggest(code ?? name, signal);
    let found = findCity(name, matches);
    // Duffel knows no "Birmingham, UK", but it knows Birmingham.
    if (!code && found.status !== "found" && name.includes(",")) {
      const wider = await this.suggest(cityOf(name), signal);
      const again = findCity(name, wider);
      if (again.status !== "none") [found, matches] = [again, wider];
    }
    return { found, matches };
  }

  /** What a name can mean when it is not one clear place, or null when it is. */
  async unclear(name: string, signal?: AbortSignal): Promise<Unclear | null> {
    const { found, matches } = await this.look(name, signal);
    const country = countryCode(name);
    // "Mexico" is not only Mexico City, but Singapore is a city too.
    const isCity = found.status === "found" && (!country || simple(found.match.city) === simple(name));
    if (isCity) return null;
    if (country) {
      const named = matches.length > 0 ? matches : await this.suggest(countryName(country), signal);
      const options = placeOptions(named.filter((match) => match.country === country));
      if (options.length > 0) return { problem: "country", options };
    }
    if (found.status === "found") return null;
    const options = found.status === "unsure" ? placeOptions(matches, null, found.choices) : [];
    return { problem: found.status === "unsure" && found.isShared ? "name" : "unknown", options };
  }

  /** The airports around a point. */
  async near({ lat, lng }: Point, signal?: AbortSignal): Promise<CityMatch[]> {
    return this.places({ lat: String(lat), lng: String(lng), rad: String(NEARBY_METRES) }, signal);
  }

  private suggest(name: string, signal?: AbortSignal): Promise<CityMatch[]> {
    return this.places({ query: name }, signal);
  }

  private async places(query: Record<string, string>, signal?: AbortSignal): Promise<CityMatch[]> {
    const url = new URL("/places/suggestions", API);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const { data } = await this.request(url, suggestions, { signal });
    return data.flatMap(({ iata_code, iata_country_code, name: title, city_name, type, latitude, longitude }) =>
      iata_code
        ? [{ code: iata_code, country: iata_country_code ?? null, city: city_name || title, name: title, isCity: type === "city", at: latitude != null && longitude != null ? { lat: latitude, lng: longitude } : null }]
        : [],
    );
  }

  private async request<T>(url: URL, schema: z.ZodType<T>, options: RequestOptions = {}): Promise<T> {
    try {
      return await requestJson(url, schema, {
        method: options.body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${this.token}`, "Duffel-Version": "v2" },
        timeoutMs: SUPPLIER_TIMEOUT_MS + 10_000,
        ...options,
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        throw new ProviderError("Duffel refused the token. Check DUFFEL_ACCESS_TOKEN.");
      }
      throw error;
    }
  }
}

const NO_ANSWER = "The airline isn't answering. Try again later.";
/** The agent never orders again while an earlier order is in doubt, so these are about one that has ended. */
const USED_SEARCH = "These flights were already used for a booking. Search again for new ones.";
const PROBLEMS: Record<string, string> = {
  offer_no_longer_available: "This flight is no longer available.",
  order_creation_already_attempted: USED_SEARCH,
  offer_request_already_booked: USED_SEARCH,
  offer_expired: "This offer has expired. Search again for new prices.",
  insufficient_balance: "The Duffel test account has no balance left.",
  invalid_phone_number: "The airline refused the phone number.",
  invalid_email_address: "The airline refused the email address.",
  duplicate_passenger_names: "Two travellers have the same name.",
};

const toPrice = (found: { total_amount: string; total_currency: string }) => ({
  amount: Number(found.total_amount),
  currency: found.total_currency,
});

function toOffer(found: DuffelOffer): FlightOffer {
  return {
    id: found.id,
    airline: found.owner.name,
    price: toPrice(found),
    outbound: toLeg(found.slices[0]!),
    inbound: toLeg(found.slices[1]!),
    expiresAt: found.expires_at,
    terms: {
      bags: toBags(found),
      refund: toCondition(found.conditions?.refund_before_departure),
      change: toCondition(found.conditions?.change_before_departure),
    },
    logo: httpsUrl(found.owner.logo_symbol_url),
  };
}

/** The bags that every traveller has on every flight. Duffel gives them for each, and a promise holds for the whole trip. */
function toBags({ slices }: DuffelOffer): FlightTerms["bags"] {
  const lists = slices.flatMap(({ segments }) =>
    segments.flatMap(({ passengers }) => (passengers?.length ? passengers.map(({ baggages }) => baggages ?? []) : [[]])),
  );
  const least = (type: string) =>
    Math.min(...lists.map((bags) => bags.reduce((sum, bag) => sum + (bag.type === type ? bag.quantity : 0), 0)));
  const bags = { cabin: least("carry_on"), checked: least("checked") };
  // An empty list doesn't say that bags cost extra, so nothing is claimed.
  return bags.cabin || bags.checked ? bags : null;
}

const toCondition = (stated: z.infer<typeof condition>): Condition | null =>
  stated
    ? {
        allowed: stated.allowed,
        fee:
          stated.allowed && stated.penalty_amount && stated.penalty_currency
            ? { amount: Number(stated.penalty_amount), currency: stated.penalty_currency }
            : null,
      }
    : null;

function toLeg({ segments, duration }: DuffelOffer["slices"][number]): FlightLeg {
  const first = segments[0]!;
  const last = segments.at(-1)!;
  const stopsOnTheWay = segments.reduce((total, { stops }) => total + (stops?.length ?? 0), 0);
  // Include both airports of a transfer when the next segment leaves from a different airport.
  const airports = segments.flatMap(({ origin, stops, destination }, index) => [
    ...(origin.iata_code !== segments[index - 1]?.destination.iata_code ? [origin] : []),
    ...(stops ?? []).map(({ airport }) => airport),
    destination,
  ]);
  const path = airports.flatMap((known) =>
    known?.latitude != null && known.longitude != null ? [{ code: known.iata_code, at: { lat: known.latitude, lng: known.longitude } }] : [],
  );
  return {
    ...(path.length === airports.length && { path }),
    from: first.origin.iata_code,
    to: last.destination.iata_code,
    departAt: first.departing_at,
    arriveAt: last.arriving_at,
    departZone: first.origin.time_zone ?? null,
    arriveZone: last.destination.time_zone ?? null,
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
