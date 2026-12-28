import { afterEach, describe, expect, it, vi } from "vitest";
import { type Party, readParty } from "../src/domain/travellers";
import type { Order } from "../src/providers/booking";
import { DuffelFlights } from "../src/providers/duffel";
import { LiteApiStays } from "../src/providers/liteapi";

const person = {
  title: "ms" as const,
  givenName: "Testa",
  familyName: "Traveller",
  gender: "f" as const,
  bornOn: "1990-01-01",
};
const party: Party = {
  travellers: [person, { ...person, givenName: "Second" }, { ...person, givenName: "Third" }],
  email: "test@example.com",
  phone: "+351210000000",
};
const order: Order = { key: "key-1", price: { amount: 180.4, currency: "EUR" }, party };

/** Answers each request with the first handler whose "METHOD path" matches. */
function stub(handlers: Record<string, () => Response | Promise<Response>>) {
  const calls: { target: string; body: any }[] = [];
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    const target = `${init.method} ${new URL(input).pathname}`;
    calls.push({ target, body: init.body ? JSON.parse(init.body as string) : null });
    return handlers[target]!();
  });
  return calls;
}
const failure = (status: number, code: string) => () =>
  Response.json({ errors: [{ code }] }, { status });

afterEach(() => vi.unstubAllGlobals());

describe("booking with Duffel", () => {
  const offer = (changes = {}) => () =>
    Response.json({
      data: {
        id: "off_1",
        live_mode: false,
        total_amount: "180.40",
        total_currency: "EUR",
        passengers: [{ id: "pas_1" }, { id: "pas_2" }, { id: "pas_3" }],
        ...changes,
      },
    });
  const duffel = new DuffelFlights("duffel_test_example");

  it("creates one paid test order for all travellers", async () => {
    const calls = stub({
      "GET /air/offers/off_1": offer(),
      "POST /air/orders": () =>
        Response.json({ data: { id: "ord_1", booking_reference: "ABC123" } }, { status: 201 }),
    });
    expect(await duffel.book("off_1", order)).toEqual({
      status: "booked",
      id: "ord_1",
      reference: "ABC123",
    });
    expect(calls.at(-1)!.body.data).toMatchObject({
      type: "instant",
      selected_offers: ["off_1"],
      payments: [{ type: "balance", amount: "180.40", currency: "EUR" }],
      passengers: [
        { id: "pas_1", given_name: "Testa", born_on: "1990-01-01", phone_number: "+351210000000" },
        { id: "pas_2", given_name: "Second" },
        { id: "pas_3", given_name: "Third" },
      ],
    });
  });

  it("does not book at a price that was not approved", async () => {
    const calls = stub({ "GET /air/offers/off_1": offer({ total_amount: "190.00" }) });
    expect(await duffel.book("off_1", order)).toEqual({
      status: "price-changed",
      price: { amount: 190, currency: "EUR" },
    });
    expect(calls).toHaveLength(1);
  });

  it("refuses a live offer", async () => {
    stub({ "GET /air/offers/off_1": offer({ live_mode: true }) });
    await expect(duffel.quote({ id: "off_1", price: order.price })).rejects.toThrow(/not a test/);
    expect((await duffel.book("off_1", order)).status).toBe("failed");
  });

  it.each([
    [422, "offer_no_longer_available", "failed"],
    [503, "service_unavailable", "failed"],
    [400, "invalid_request", "failed"],
    [401, "access_token_not_found", "failed"],
    [403, "insufficient_permissions", "failed"],
    [429, "rate_limit_exceeded", "failed"],
    [422, "offer_request_already_booked", "failed"],
    [422, "order_creation_already_attempted", "failed"],
    [422, "duplicate_booking", "unknown"],
    [500, "internal_server_error", "unknown"],
    [504, "airline_internal", "unknown"],
  ])("reads %i %s as %s and tries only once", async (status, code, expected) => {
    const calls = stub({
      "GET /air/offers/off_1": offer(),
      "POST /air/orders": failure(status, code),
    });
    expect((await duffel.book("off_1", order)).status).toBe(expected);
    expect(calls.filter(({ target }) => target === "POST /air/orders")).toHaveLength(1);
  });

  it("does not guess when the airline has not confirmed yet or the call breaks off", async () => {
    stub({
      "GET /air/offers/off_1": offer(),
      "POST /air/orders": () => Response.json({ data: null }, { status: 202 }),
    });
    expect(await duffel.book("off_1", order)).toEqual({ status: "unknown" });
    stub({
      "GET /air/offers/off_1": offer(),
      "POST /air/orders": () => Promise.reject(new TypeError("connection lost")),
    });
    expect(await duffel.book("off_1", order)).toEqual({ status: "unknown" });
  });

  it("asks for a cancellation, then confirms it", async () => {
    const calls = stub({
      "POST /air/order_cancellations": () => Response.json({ data: { id: "ore_1" } }),
      "POST /air/order_cancellations/ore_1/actions/confirm": () =>
        Response.json({ data: { id: "ore_1" } }),
    });
    expect(await duffel.cancel("ord_1")).toBeNull();
    expect(calls[0]!.body).toEqual({ data: { order_id: "ord_1" } });
    expect(calls).toHaveLength(2);
  });
});

describe("cancelling with Duffel", () => {
  const duffel = new DuffelFlights("duffel_test_example");
  const refund = { id: "ore_1", refund_amount: "90.20", refund_currency: "EUR" };

  it("says what is paid back", async () => {
    stub({
      "POST /air/order_cancellations": () => Response.json({ data: refund }),
      "POST /air/order_cancellations/ore_1/actions/confirm": () => Response.json({ data: refund }),
    });
    expect(await duffel.cancel("ord_1")).toEqual({ amount: 90.2, currency: "EUR" });
  });

  it("counts an order that is already cancelled as cancelled, and nothing else", async () => {
    stub({ "POST /air/order_cancellations": failure(422, "already_cancelled") });
    expect(await duffel.cancel("ord_1")).toBeNull();
    stub({ "POST /air/order_cancellations": failure(422, "order_not_cancellable") });
    await expect(duffel.cancel("ord_1")).rejects.toThrow();
  });
});

describe("booking with LiteAPI", () => {
  const liteApi = new LiteApiStays("sand_example");
  const confirmed = (status: string) => () =>
    Response.json({ data: { bookingId: "bk_1", status, hotelConfirmationCode: "H42" } });

  it("holds the price first, then books one name for each room", async () => {
    const calls = stub({
      "POST /v3.0/rates/prebook": () =>
        Response.json({ data: { prebookId: "pre_1", price: 200, currency: "EUR" } }),
      "POST /v3.0/rates/book": confirmed("CONFIRMED"),
    });
    const quote = await liteApi.quote({ id: "offer-1", price: order.price });
    expect(quote).toEqual({ token: "pre_1", price: { amount: 200, currency: "EUR" } });
    expect(await liteApi.book(quote.token, order)).toEqual({
      status: "booked",
      id: "bk_1",
      reference: "H42",
    });
    expect(calls.at(-1)!.body).toMatchObject({
      prebookId: "pre_1",
      clientReference: "key-1",
      payment: { method: "ACC_CREDIT_CARD" },
      guests: [
        { occupancyNumber: 1, firstName: "Testa" },
        { occupancyNumber: 2, firstName: "Third" },
      ],
    });
  });

  it.each([
    [410, 0, "failed"],
    [400, 4002, "failed"],
    [400, 2014, "unknown"],
    [400, 5000, "unknown"],
    [400, 4005, "unknown"],
    [401, 0, "failed"],
    [401, 5000, "unknown"],
    [409, 2001, "failed"],
    [409, 0, "unknown"],
    [429, 0, "failed"],
    [500, 0, "unknown"],
  ])("reads %i with code %i as %s", async (status, code, expected) => {
    stub({ "POST /v3.0/rates/book": () => Response.json({ error: { code } }, { status }) });
    expect((await liteApi.book("pre_1", order)).status).toBe(expected);
  });

  it("does not call an unconfirmed booking booked", async () => {
    stub({ "POST /v3.0/rates/book": confirmed("PENDING") });
    // Its ID is kept, so that the user can look it up.
    expect(await liteApi.book("pre_1", order)).toEqual({ status: "unknown", id: "bk_1" });
  });

  it("does not call a booking cancelled when LiteAPI says otherwise", async () => {
    const answers = (data: unknown) => stub({ "PUT /v3.0/bookings/bk_1": () => Response.json({ data }) });
    answers({ status: "CANCELLED_WITH_CHARGES", refund_amount: 40, currency: "EUR" });
    expect(await liteApi.cancel("bk_1")).toEqual({ amount: 40, currency: "EUR" });
    answers({ status: "CONFIRMED" });
    await expect(liteApi.cancel("bk_1")).rejects.toThrow(/did not cancel/);
  });
});

describe("readParty", () => {
  it("accepts adults only", () => {
    expect(readParty(party, 3, "2027-05-12")).toEqual(party);
    const minor = { ...party, travellers: [{ ...person, bornOn: "2009-05-13" }] };
    expect(() => readParty(minor, 1, "2027-05-12")).toThrow(/18 or older/);
  });

  it("does not repeat personal data in its errors", () => {
    const bad = { ...party, email: "private-address" };
    expect(() => readParty(bad, 3, "2027-05-12")).toThrow(/^(?!.*private-address).*$/);
  });
});
