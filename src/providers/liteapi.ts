import { z } from "zod";
import { choiceAirportCode, cityOf, countryCode, endsWithCountry, withCountry, withoutChoiceAirportCode } from "../domain/cities";
import { addUp, type Money } from "../domain/money";
import type { StayOffer, StayQuery } from "../domain/stays";
import { ANYWHERE, type StayType } from "../domain/trip";
import type { BookResult } from "../domain/booking";
import type { Offer, Order, Quote } from "./booking";
import { ProviderError } from "./errors";
import { HttpError, httpsUrl, type RequestOptions, requestJson } from "./http";
import type { StayProvider } from "./stays";

const API = "https://api.liteapi.travel";
const BOOKING_API = "https://book.liteapi.travel";
/** Booking calls can take about two minutes. */
const BOOKING_TIMEOUT_MS = 130_000;
const GUEST_NATIONALITY = "PT";
const ADULTS_PER_ROOM = 2;
const MAX_HOTELS = 50;

const money = z.object({ amount: z.number(), currency: z.string() });
const places = z.object({
  data: z.array(z.object({ placeId: z.string(), displayName: z.string().nullish(), formattedAddress: z.string().nullish() })).default([]),
});
type FoundPlace = z.infer<typeof places>["data"][number];
const hotelTypes = z.object({
  data: z.array(z.object({ id: z.number(), name: z.string() })).default([]),
});
const rate = z.object({
  name: z.string().nullish(),
  boardName: z.string().nullish(),
  boardType: z.string().nullish(),
  retailRate: z.object({
    total: z.array(money).min(1),
    taxesAndFees: z
      .array(
        z.object({
          included: z.boolean(),
          amount: z.number().nullish(),
          currency: z.string().nullish(),
        }),
      )
      .nullish(),
  }),
  cancellationPolicies: z
    .object({
      refundableTag: z.string().nullish(),
      cancelPolicyInfos: z.array(z.object({ cancelTime: z.string(), amount: z.number() })).nullish(),
    })
    .nullish(),
});
const roomType = z.object({ offerId: z.string(), rates: z.array(rate).min(1) });
const rates = z.object({
  data: z.array(z.object({ hotelId: z.string(), roomTypes: z.array(roomType) })).default([]),
  hotels: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        address: z.string().nullish(),
        rating: z.number().nullish(),
        stars: z.number().nullish(),
        city_name: z.string().nullish(),
        country_code: z.string().nullish(),
        main_photo: z.string().nullish(),
        thumbnail: z.string().nullish(),
      }),
    )
    .default([]),
  sandbox: z.boolean().optional(),
});
const prebook = z.object({
  data: z.object({ prebookId: z.string(), price: z.number(), currency: z.string() }),
});
const confirmation = z.object({
  data: z.object({
    bookingId: z.string(),
    status: z.string(),
    hotelConfirmationCode: z.string().nullish(),
  }),
});
const cancelled = z.object({
  data: z
    .object({
      status: z.string().nullish(),
      refund_amount: z.number().nullish(),
      currency: z.string().nullish(),
    })
    .nullish(),
});
type RoomType = z.infer<typeof roomType>;
type Hotel = z.infer<typeof rates>["hotels"][number];

const TYPE_NAMES: Record<StayType, RegExp> = {
  hotel: /^hotels?$/i,
  apartment: /^(apartments?|aparthotels?)$/i,
  hostel: /^hostels?$/i,
};

export class LiteApiStays implements StayProvider {
  /** Answers about places and types, which stay the same while several dates are searched. */
  private readonly known = new Map<string, Promise<unknown>>();

  constructor(private readonly key: string) {
    if (!/^(sand|sandbox)_/.test(key)) {
      throw new ProviderError("Only LiteAPI sandbox keys are allowed, so stay search is off.");
    }
  }

  async search(query: StayQuery, signal?: AbortSignal, onPlaceCountry?: (country: string | null) => void): Promise<StayOffer[]> {
    const [placeId, hotelTypeIds] = await Promise.all([
      this.findPlace(query, signal).then((place) => {
        signal?.throwIfAborted();
        if (onPlaceCountry) {
          const land = place.formattedAddress?.split(",").at(-1)?.trim();
          onPlaceCountry(land ? countryCode(land) : null);
        }
        return place.placeId;
      }),
      this.findTypeIds(query.stayType, signal),
    ]);
    const found = await this.request("/v3.0/hotels/rates", rates, {
      signal,
      body: {
        placeId,
        hotelTypeIds,
        checkin: query.checkIn,
        checkout: query.checkOut,
        occupancies: rooms(query.travellers),
        currency: "EUR",
        guestNationality: GUEST_NATIONALITY,
        limit: MAX_HOTELS,
        maxRatesPerHotel: 1,
        includeHotelData: true,
      },
    });
    if (found.sandbox === false) throw new ProviderError("Stay search did not use the sandbox.");

    const hotels = new Map(found.hotels.map((hotel) => [hotel.id, hotel]));
    return found.data.flatMap(({ hotelId, roomTypes }) => {
      const hotel = hotels.get(hotelId);
      // The search takes the first place with that name, which can be in another country.
      const isElsewhere = query.country && hotel?.country_code && hotel.country_code.toUpperCase() !== query.country;
      const offer = hotel && !isElsewhere && roomTypes.map((room) => toOffer(hotel, room)).find((option) => option !== null);
      return offer ? [offer] : [];
    });
  }

  /** Prebooking holds the price, so the approved price is the one that is booked. */
  async quote({ id }: Offer): Promise<Quote> {
    const { data } = await this.request(
      new URL("/v3.0/rates/prebook", BOOKING_API),
      prebook,
      { body: { offerId: id, usePaymentSdk: false }, timeoutMs: BOOKING_TIMEOUT_MS },
    );
    return { token: data.prebookId, price: { amount: data.price, currency: data.currency } };
  }

  async book(prebookId: string, { key, party }: Order): Promise<BookResult> {
    const { travellers, email, phone } = party;
    const guest = ({ givenName, familyName }: (typeof travellers)[number]) => ({
      firstName: givenName,
      lastName: familyName,
      email,
      phone,
    });
    try {
      const { data } = await this.request(
        new URL("/v3.0/rates/book", BOOKING_API),
        confirmation,
        {
          timeoutMs: BOOKING_TIMEOUT_MS,
          body: {
            prebookId,
            clientReference: key,
            holder: guest(travellers[0]!),
            // In the sandbox, this simulates a payment without a card.
            payment: { method: "ACC_CREDIT_CARD" },
            // One name for each room.
            guests: rooms(travellers.length).map((_, index) => ({
              occupancyNumber: index + 1,
              ...guest(travellers[index * ADULTS_PER_ROOM]!),
            })),
          },
        },
      );
      if (data.status !== "CONFIRMED") return { status: "unknown", id: data.bookingId };
      return {
        status: "booked",
        id: data.bookingId,
        reference: data.hotelConfirmationCode || data.bookingId,
      };
    } catch (error) {
      return readBookingError(error);
    }
  }

  async cancel(bookingId: string): Promise<Money | null> {
    const url = new URL(`/v3.0/bookings/${encodeURIComponent(bookingId)}`, BOOKING_API);
    const { data } = await this.request(url, cancelled, {
      method: "PUT",
      timeoutMs: BOOKING_TIMEOUT_MS,
    });
    if (data?.status && !/^cancell?ed/i.test(data.status)) throw new Error("LiteAPI did not cancel the booking");
    const { refund_amount: amount, currency } = data ?? {};
    return amount != null && currency ? { amount, currency } : null;
  }

  private async findPlace(query: StayQuery, signal?: AbortSignal): Promise<FoundPlace> {
    const { stayArea, destination, country, near } = query;
    const name = stayArea === ANYWHERE ? destination : `${stayArea}, ${destination}`;
    const ask = async (textQuery: string) =>
      (await this.once(`/v3.0/data/places?${new URLSearchParams({ textQuery })}`, places, signal)).data;
    let place: FoundPlace | undefined;
    if (choiceAirportCode(destination)) {
      // An airport code identifies a flight endpoint, but doesn't qualify a LiteAPI city search.
      const [area, region, ...extra] = stayArea.split(",").map((part) => part.trim());
      const city = cityOf(withoutChoiceAirportCode(destination));
      if (!area || !region || extra.length > 0) {
        throw new ProviderError("Add a state or region to the stay area. Enter the city or neighborhood, followed by a comma and the state or region abbreviation.");
      }
      const land = destination.split(",").at(-1)!.trim();
      const wholeCity = plain(area) === plain(city);
      const locality = wholeCity ? city : `${area}, ${city}`;
      const qualified = `${locality}, ${region}, ${land}`;
      place = (await ask(qualified)).find(({ displayName, formattedAddress }) => {
        const address = formattedAddress ?? "";
        const parts = address.split(",");
        return plain(displayName ?? "") === plain(area)
          && (wholeCity || parts.some((part) => plain(part) === plain(city)))
          && (country ? endsWithCountry(address, country) : plain(parts.at(-1) ?? "") === plain(land))
          && parts.slice(0, -1).some((part) => plain(part.replace(/\s+\d[\d -]*$/, "")) === plain(region));
      });
      if (!place) throw new ProviderError(`I couldn't verify “${qualified}” for stays. Try the city or neighborhood with its state or region abbreviation.`);
    } else if (near && !destination.includes(",")) {
      // A stop such as "Bratislava, Slovakia" already says where it is.
      // A stop is mostly in the country of the first destination, but Vienna and Bratislava are not.
      const inside = await ask(withCountry(name, near));
      const local = inside.filter(({ formattedAddress }) => endsWithCountry(formattedAddress ?? "", near));
      const city = plain(destination);
      if (stayArea === ANYWHERE) {
        place = local.find(({ displayName }) => plain(displayName ?? "") === city);
      } else {
        const inCity = local.filter(({ formattedAddress }) => addressHasCity(formattedAddress ?? "", city, near));
        place = inCity.find(({ displayName }) => plain(displayName ?? "") === plain(stayArea)) ?? inCity[0];
      }
      place ??= (await ask(name))[0];
    } else {
      // "Rome" alone finds the one in Georgia, USA.
      [place] = await ask(country ? withCountry(name, country) : name);
    }
    if (!place) throw new ProviderError(`I couldn't find "${name}" to search for stays. Try another area.`);
    return place;
  }

  private async findTypeIds(type: StayType, signal?: AbortSignal): Promise<number[]> {
    const { data } = await this.once("/v3.0/data/hotelTypes", hotelTypes, signal);
    const ids = data.filter(({ name }) => TYPE_NAMES[type].test(name.trim())).map(({ id }) => id);
    if (!ids.length) throw new ProviderError(`The stay search has no "${type}" type right now.`);
    return ids;
  }

  private once<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
    const asked = (this.known.get(path) as Promise<T> | undefined) ?? this.request(path, schema, { signal });
    this.known.set(path, asked);
    // A failure is no answer, so the next search asks again.
    asked.catch(() => this.known.delete(path));
    return asked;
  }

  private async request<T>(
    path: string | URL,
    schema: z.ZodType<T>,
    options: RequestOptions = {},
  ): Promise<T> {
    try {
      return await requestJson(new URL(path, API), schema, {
        method: options.body ? "POST" : "GET",
        headers: { "X-API-Key": this.key },
        ...options,
      });
    } catch (error) {
      // With code 5000, a 401 is a failure during the booking and says nothing about the key.
      if (error instanceof HttpError && error.status === 401 && error.code !== "5000") {
        throw new ProviderError("LiteAPI refused the key. Check LITEAPI_KEY.");
      }
      throw error;
    }
  }
}

/** Answers with an error status after which the room may still be booked, as "status/code". */
const DOUBTFUL = new Set(["400/2014", "400/4005", "400/5000"]);

/** LiteAPI's status alone does not say whether it booked, so this also reads its code. */
function readBookingError(error: unknown): BookResult {
  // The status and code only. Anything else could repeat what was sent.
  console.error("LiteAPI did not book", error instanceof HttpError ? error.message : (error as Error).name);
  // A refused key.
  if (error instanceof ProviderError) return { status: "failed", problem: error.message };
  if (!(error instanceof HttpError) || DOUBTFUL.has(`${error.status}/${error.code}`)) return { status: "unknown" };
  if (error.status === 410 || (error.status === 409 && error.code === "2001")) {
    return { status: "failed", problem: "This room is no longer available." };
  }
  if (error.status === 429) return { status: "failed", problem: "LiteAPI is too busy. Try again in a minute." };
  if (error.status === 400) return { status: "failed", problem: "The stay refused the booking." };
  return { status: "unknown" };
}

const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** The city in one part of an address, such as "56126 Pisa PI", "Pisa (PI)" or "Cambridge CB2 1TN". */
const addressLocality = (part: string, country: string): string => plain(part.trim()
  .replace(/^(?:[A-Z]{2}-)?\d[\d-]*\s+/, "")
  // Only for the UK, so that no other place name loses a word.
  .replace(country === "GB" ? /\s+(?:\d[\d-]*|(?:[A-Z]{1,2}\d[A-Z\d]?|GIR)\s*\d[A-Z]{2})$/i : /\s+\d[\d-]*$/, "")
  .replace(/\s+(?:[A-Z]{2}|\([A-Z]{2}\))$/, ""));

/** Whether the address is in this city, and not only in a street, a country or a town with a similar name. */
const addressHasCity = (address: string, city: string, country: string): boolean =>
  // The last part is the country, and Luxembourg is one too. "100 Mile House" is a whole name.
  address.split(",").slice(0, -1).some((part) => plain(part) === city || addressLocality(part, country) === city);

/** Two adults to a room, so five travellers get three rooms. */
function rooms(travellers: number): { adults: number }[] {
  return Array.from({ length: Math.ceil(travellers / ADULTS_PER_ROOM) }, (_, index) => ({
    adults: Math.min(ADULTS_PER_ROOM, travellers - index * ADULTS_PER_ROOM),
  }));
}

/**
 * An offer has one rate for each room, so its price is their sum. Null when the
 * fees on arrival are in several currencies, because no total would be complete.
 */
function toOffer(hotel: Hotel, { offerId, rates: roomRates }: RoomType): StayOffer | null {
  const price = addUp(roomRates.map(({ retailRate }) => retailRate.total[0]!))[0]!;
  const later: Money[] = roomRates.flatMap(({ retailRate }) =>
    (retailRate.taxesAndFees ?? [])
      .filter(({ included, amount }) => !included && amount)
      .map(({ amount, currency }) => ({ amount: amount!, currency: currency ?? price.currency })),
  );
  const fees = addUp(later);
  if (fees.length > 1) return null;
  const [first] = roomRates;
  const room = [first?.name, first?.boardName].filter(Boolean).join(", ") || "Room";
  return {
    id: offerId,
    name: hotel.name,
    address: [hotel.address, hotel.city_name].filter(Boolean).join(", ") || null,
    rating: hotel.rating || null,
    room: roomRates.length > 1 ? `${roomRates.length} rooms: ${room}` : room,
    price,
    payAtStay: fees[0] ?? null,
    refundable: roomRates.every(({ cancellationPolicies }) => cancellationPolicies?.refundableTag === "RFN"),
    feeFrom: feeFrom(roomRates),
    breakfast: roomRates.every(({ boardType, boardName }) => BREAKFAST.test(boardType ?? "") || /breakfast/i.test(boardName ?? "")),
    // The main photo can be 3,000 pixels wide, and a card is 270.
    photo: httpsUrl(hotel.thumbnail) ?? httpsUrl(hotel.main_photo),
    stars: hotel.stars || null,
    country: hotel.country_code?.toUpperCase() ?? null,
  };
}

/** The meal plans with breakfast: with it alone, half and full board, and all inclusive. */
const BREAKFAST = /^(?:B[BDIL]|HB|FB|AI|TI)\d?$/;

/** When cancelling the first room starts to cost something, in UTC. LiteAPI gives every time in GMT. */
function feeFrom(roomRates: RoomType["rates"]): string | null {
  const times = roomRates.map(({ cancellationPolicies: terms }) => {
    if (terms?.refundableTag !== "RFN") return null;
    const fees = (terms.cancelPolicyInfos ?? []).filter(({ amount }) => amount > 0);
    const starts = fees.map(({ cancelTime }) => Date.parse(`${cancelTime.replace(" ", "T")}Z`));
    return starts.length && starts.every(Number.isFinite) ? Math.min(...starts) : null;
  });
  return times.every((time) => time !== null) ? new Date(Math.min(...times)).toISOString() : null;
}
