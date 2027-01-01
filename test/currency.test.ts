import { afterEach, describe, expect, it, vi } from "vitest";
import { converted, type Exchange, showMoney, showPricesIn } from "../src/domain/currency";
import { ratesResponse } from "../src/providers/rates";

const exchange: Exchange = { to: "USD", date: "2027-01-01", rates: { USD: 1.25, GBP: 0.5 } };

describe("prices in another currency", () => {
  it("goes through the euro, and leaves what is right already or has no rate", () => {
    expect(converted({ amount: 100, currency: "EUR" }, exchange)).toEqual({ amount: 125, currency: "USD" });
    expect(converted({ amount: 100, currency: "GBP" }, exchange)).toEqual({ amount: 250, currency: "USD" });
    expect(converted({ amount: 100, currency: "GBP" }, { ...exchange, to: "EUR" })).toEqual({ amount: 200, currency: "EUR" });
    expect(converted({ amount: 100, currency: "USD" }, exchange)).toBeNull();
    expect(showMoney({ amount: 100, currency: "XAF" }, exchange)).not.toContain("≈");
    expect(showMoney({ amount: 100, currency: "EUR" }, null)).toBe("€100.00");
  });

  it("converts every price in a text, and nothing else", () => {
    expect(showPricesIn("From €1,234.50, or £10 each on 12 May. US$5.00 stays.", exchange)).toBe("From ≈\u00a0US$1,543.13, or ≈\u00a0US$25.00 each on 12 May. US$5.00 stays.");
    expect(showPricesIn("€220.00 for 2 travellers", null)).toBe("€220.00 for 2 travellers");
  });
});

describe("the exchange rates", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ask = (method = "GET", DEMO = "") => ratesResponse(new Request("https://trip.test/api/rates", { method }), { DEMO } as never);

  it("gives the oldest date of the rates, and sends nothing about the user", async () => {
    const asked: [URL, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      asked.push([url, init]);
      return Response.json([{ date: "2027-01-02", base: "EUR", quote: "USD", rate: 1.06 }, { date: "2027-01-01", base: "EUR", quote: "BRL", rate: 6.04 }]);
    });
    const response = await ask();
    expect(await response.json()).toEqual({ date: "2027-01-01", rates: { USD: 1.06, BRL: 6.04 } });
    expect(response.headers.get("Cache-Control")).toContain("max-age");
    expect(asked[0]![0].href).toMatch(/^https:\/\/api\.frankfurter\.dev\/v2\/rates\?base=EUR&quotes=USD/);
    expect(asked[0]![1].headers).toEqual({ Accept: "application/json" });
  });

  it("says so when there are none, asks nobody in the demo, and only answers a GET", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", fetch);
    expect((await ask()).status).toBe(502);
    expect((await ask("POST")).status).toBe(405);
    fetch.mockClear();
    expect((await ask("GET", "true")).status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
  });
});
