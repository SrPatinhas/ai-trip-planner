import { z } from "zod";
import type { Money } from "../domain/money";
import type { PriceWatch } from "../domain/watch";
import { ProviderError } from "./errors";
import { HttpError, requestJson } from "./http";

export type PriceQuery = Pick<PriceWatch, "from" | "to" | "departOn" | "returnOn"> & {
  /** How many checks came before. Only the demo uses it, to make prices fall. */
  checks: number;
};

export interface PriceAnswer {
  /** The lowest round trip price for one traveller. */
  price: Money;
  typical: [number, number] | null;
}

export interface PriceProvider {
  lowest(query: PriceQuery): Promise<PriceAnswer>;
}

/** Only demo mode uses invented prices. A missing key is an error, never a silent switch. */
export function priceProvider(env: Env): PriceProvider {
  if (env.DEMO === "true") return new DemoPrices();
  if (!env.SERPAPI_API_KEY) {
    throw new ProviderError("Price watches aren't set up yet: SERPAPI_API_KEY is missing.");
  }
  return new SerpApiPrices(env.SERPAPI_API_KEY);
}

const flight = z.object({ price: z.number().nullish() });
const results = z.object({
  error: z.string().optional(),
  best_flights: z.array(flight).default([]),
  other_flights: z.array(flight).default([]),
  price_insights: z
    .object({
      lowest_price: z.number().nullish(),
      typical_price_range: z.tuple([z.number(), z.number()]).nullish(),
    })
    .nullish(),
});

/** Reads Google Flights prices. Asking for one adult keeps the price clearly "for one traveller". */
export class SerpApiPrices implements PriceProvider {
  constructor(private readonly key: string) {}

  async lowest({ from, to, departOn, returnOn }: PriceQuery): Promise<PriceAnswer> {
    const url = new URL("https://serpapi.com/search.json");
    url.search = new URLSearchParams({
      engine: "google_flights",
      type: "1",
      departure_id: from,
      arrival_id: to,
      outbound_date: departOn,
      return_date: returnOn,
      adults: "1",
      currency: "EUR",
      hl: "en",
      api_key: this.key,
    }).toString();

    const found = await this.request(url);
    const prices = [...found.best_flights, ...found.other_flights].map(({ price }) => price);
    const all = [found.price_insights?.lowest_price, ...prices].filter((price) => price != null);
    if (all.length === 0) throw new ProviderError("Google Flights has no price for these dates.");
    return {
      price: { amount: Math.min(...all), currency: "EUR" },
      typical: found.price_insights?.typical_price_range ?? null,
    };
  }

  /** The key is part of the URL, so nothing that could contain the URL may leave this method. */
  private async request(url: URL): Promise<z.infer<typeof results>> {
    try {
      return await requestJson(url, results, { headers: {} });
    } catch (error) {
      const status = error instanceof HttpError ? error.status : null;
      if (status === 401) throw new ProviderError("SerpApi refused the key. Check SERPAPI_API_KEY.");
      if (status === 429) throw new ProviderError("The SerpApi searches for this month are used up.");
      throw new Error(`SerpApi did not answer${status ? ` (${status})` : ""}`);
    }
  }
}

class DemoPrices implements PriceProvider {
  async lowest({ checks }: PriceQuery): Promise<PriceAnswer> {
    return {
      price: { amount: Math.max(60, 140 - checks * 20), currency: "EUR" },
      typical: [110, 190],
    };
  }
}
