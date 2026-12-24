import { z } from "zod";
import { addUp, type Money } from "../domain/money";
import type { StayOffer, StayQuery } from "../domain/stays";
import { ANYWHERE, type StayType } from "../domain/trip";
import type { BookResult } from "../domain/booking";
import type { Offer, Order, Quote } from "./booking";
import { ProviderError } from "./errors";
import { HttpError, type RequestOptions, requestJson } from "./http";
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
  data: z.array(z.object({ placeId: z.string(), displayName: z.string() })).default([]),
});
const hotelTypes = z.object({
  data: z.array(z.object({ id: z.number(), name: z.string() })).default([]),
});
const rate = z.object({
  name: z.string().nullish(),
  boardName: z.string().nullish(),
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
  cancellationPolicies: z.object({ refundableTag: z.string().nullish() }).nullish(),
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
type RoomType = z.infer<typeof roomType>;
type Hotel = z.infer<typeof rates>["hotels"][number];

const TYPE_NAMES: Record<StayType, RegExp> = {
  hotel: /^hotels?$/i,
  apartment: /^(apartments?|aparthotels?)$/i,
  hostel: /^hostels?$/i,
};

export class LiteApiStays implements StayProvider {
  constructor(private readonly key: string) {
    if (!/^(sand|sandbox)_/.test(key)) {
      throw new ProviderError("Only LiteAPI sandbox keys are allowed, so stay search is off.");
    }
  }

  async search(query: StayQuery, signal?: AbortSignal): Promise<StayOffer[]> {
    const [placeId, hotelTypeIds] = await Promise.all([
      this.findPlace(query, signal),
      this.findTypeIds(query.stayType, signal),
    ]);
    const found = await this.request("/v3.0/hotels/rates", rates, {
      signal,
      body: {
        placeId,
        hotelTypeIds,
        checkin: query.departOn,
        checkout: query.returnOn,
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
      const offer = hotel && roomTypes.map((room) => toOffer(hotel, room)).find((option) => option !== null);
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
      if (data.status !== "CONFIRMED") return { status: "unknown" };
      return {
        status: "booked",
        id: data.bookingId,
        reference: data.hotelConfirmationCode || data.bookingId,
      };
    } catch (error) {
      if (error instanceof HttpError && error.status === 410) {
        return { status: "failed", problem: "This room is no longer available." };
      }
      // 4005 means that this reference already has a booking.
      if (error instanceof HttpError && error.status === 400 && error.code !== "4005") {
        return { status: "failed", problem: "The stay refused the booking." };
      }
      return { status: "unknown" };
    }
  }

  async cancel(bookingId: string): Promise<void> {
    const url = new URL(`/v3.0/bookings/${encodeURIComponent(bookingId)}`, BOOKING_API);
    await this.request(url, z.unknown(), {
      method: "PUT",
      timeoutMs: BOOKING_TIMEOUT_MS,
    });
  }

  private async findPlace({ stayArea, destination }: StayQuery, signal?: AbortSignal): Promise<string> {
    const name = stayArea === ANYWHERE ? destination : `${stayArea}, ${destination}`;
    const { data } = await this.request(`/v3.0/data/places?${new URLSearchParams({ textQuery: name })}`, places, { signal });
    const place = data[0];
    if (!place) throw new ProviderError(`I couldn't find "${name}" to search for stays. Try another area.`);
    return place.placeId;
  }

  private async findTypeIds(type: StayType, signal?: AbortSignal): Promise<number[]> {
    const { data } = await this.request("/v3.0/data/hotelTypes", hotelTypes, { signal });
    const ids = data.filter(({ name }) => TYPE_NAMES[type].test(name.trim())).map(({ id }) => id);
    if (!ids.length) throw new ProviderError(`The stay search has no "${type}" type right now.`);
    return ids;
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
      if (error instanceof HttpError && error.status === 401) {
        throw new ProviderError("LiteAPI refused the key. Check LITEAPI_KEY.");
      }
      throw error;
    }
  }
}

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
    address: hotel.address ?? null,
    rating: hotel.rating || null,
    room: roomRates.length > 1 ? `${roomRates.length} rooms: ${room}` : room,
    price,
    payAtStay: fees[0] ?? null,
    refundable: roomRates.every(({ cancellationPolicies }) => cancellationPolicies?.refundableTag === "RFN"),
  };
}
