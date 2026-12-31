import { z } from "zod";
import { choiceAirportCode, cityOf, isCountry, simple, withoutChoiceAirportCode } from "../domain/cities";
import { categoriesOf, type Experience, type ExperienceQuery } from "../domain/experiences";
import { ProviderError } from "./errors";
import type { ExperienceProvider } from "./experiences";
import { HttpError, httpsUrl, type RequestOptions, requestJson } from "./http";

const API = "https://api.viator.com/partner";
/** Viator asks to keep these two lists and to refresh them once a week. */
const WEEK = 7 * 86_400;
const MAX_FOUND = 24;
const MAX_DESCRIPTION = 280;
/** Sharp enough for a card. */
const PHOTO_WIDTH = 480;
const CITY_ALIASES: ReadonlyMap<string, string> = new Map([
  ["US:new york", "new york city"],
  ["US:washington", "washington dc"],
]);

const destinations = z.object({
  destinations: z.array(
    z.object({
      destinationId: z.number(),
      name: z.string(),
      type: z.string().nullish(),
      parentDestinationId: z.number().nullish(),
      iataCodes: z.array(z.string()).nullish(),
    }),
  ),
});
type Destination = z.infer<typeof destinations>["destinations"][number];

const tags = z.object({
  tags: z.array(z.object({ tagId: z.number(), allNamesByLocale: z.record(z.string(), z.string()).nullish() })),
});

// Only what a card can't do without is required.
const products = z.object({
  products: z
    .array(
      z.object({
        productCode: z.string(),
        title: z.string(),
        description: z.string().nullish(),
        images: z
          .array(z.object({ isCover: z.boolean().nullish(), variants: z.array(z.object({ url: z.string(), width: z.number() })).nullish() }))
          .nullish(),
        reviews: z.object({ totalReviews: z.number().nullish(), combinedAverageRating: z.number().nullish() }).nullish(),
        duration: z
          .object({
            fixedDurationInMinutes: z.number().nullish(),
            variableDurationFromMinutes: z.number().nullish(),
            variableDurationToMinutes: z.number().nullish(),
          })
          .nullish(),
        pricing: z.object({ summary: z.object({ fromPrice: z.number().nullish() }).nullish(), currency: z.string().nullish() }).nullish(),
        productUrl: z.string().nullish(),
        flags: z.array(z.string()).nullish(),
        tags: z.array(z.number()).nullish(),
      }),
    )
    .default([]),
});
type Product = z.infer<typeof products>["products"][number];

/** Searches Viator's catalogue. Its Basic access has no way to book, so nothing here can cost money. */
export class ViatorExperiences implements ExperienceProvider {
  constructor(private readonly key: string) {}

  async search(query: ExperienceQuery, signal?: AbortSignal): Promise<Experience[]> {
    const [destination, labels] = await Promise.all([this.findDestination(query, signal), this.findLabels(signal)]);
    const found = await this.request("/products/search", products, {
      signal,
      method: "POST",
      body: {
        filtering: { destination: String(destination), startDate: query.from, endDate: query.to },
        sorting: { sort: "DEFAULT" },
        pagination: { start: 1, count: MAX_FOUND },
        currency: "EUR",
      },
    });
    return found.products.flatMap((product) => toExperience(product, labels) ?? []);
  }

  /** Viator has its own number for each place. Many places share a name, so the country has to fit too. */
  private async findDestination({ place, country }: ExperienceQuery, signal?: AbortSignal): Promise<number> {
    const { destinations: all } = await this.request("/destinations", destinations, { signal, cacheSeconds: WEEK });
    const byId = new Map(all.map((one) => [one.destinationId, one]));
    const city = cityOf(withoutChoiceAirportCode(place));
    const name = simple(city);
    const alias = CITY_ALIASES.get(`${country}:${name}`);
    const airport = choiceAirportCode(place);
    const named = all.filter((one) => {
      const candidate = simple(one.name);
      return (candidate === name || (candidate === alias && isType(one, "CITY"))) &&
        !isType(one, "COUNTRY") && (!country || isIn(one, country, byId));
    });
    if (named.length === 0) throw new ProviderError(`Viator lists nothing under the name ${cityOf(place)}.`);

    // A region or province can have the name of its city.
    const cities = named.filter((one) => isType(one, "CITY"));
    const candidates = cities.length > 0 ? cities : named;
    const matches = airport ? candidates.filter(({ iataCodes }) => iataCodes?.includes(airport)) : candidates;
    if (matches.length === 1) return matches[0]!.destinationId;
    if (airport && matches.length === 0) {
      const [onlyCity] = cities;
      if (country && cities.length === 1 && onlyCity && !onlyCity.iataCodes?.length) return onlyCity.destinationId;
      throw new ProviderError(`Viator couldn't match the airport ${airport} for ${city}.`);
    }
    throw new ProviderError(`Viator has more than one ${city}, and I can't tell which one is yours.`);
  }

  /** The names of Viator's labels by number. Without them there are only no categories to filter by. */
  private async findLabels(signal?: AbortSignal): Promise<Map<number, string>> {
    try {
      const { tags: all } = await this.request("/products/tags", tags, { signal, cacheSeconds: WEEK });
      return new Map(all.flatMap(({ tagId, allNamesByLocale }) => (allNamesByLocale?.en ? [[tagId, allNamesByLocale.en] as const] : [])));
    } catch (error) {
      signal?.throwIfAborted();
      console.warn("Could not read Viator's labels", error instanceof Error ? error.name : "");
      return new Map();
    }
  }

  private async request<T>(path: string, schema: z.ZodType<T>, options: RequestOptions): Promise<T> {
    try {
      return await requestJson(new URL(API + path), schema, {
        ...options,
        headers: { "exp-api-key": this.key, Accept: "application/json;version=2.0", "Accept-Language": "en-US" },
      });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      if (error.status === 401 || error.status === 403) throw new ProviderError("Viator refused the key, so experience search is off.");
      if (error.status === 429) throw new ProviderError("Viator is too busy. Try again in a minute.");
      throw error;
    }
  }
}

const isType = ({ type }: Destination, wanted: string): boolean => type?.toUpperCase() === wanted;

/** Follows a place up to its country. */
function isIn(place: Destination, country: string, byId: Map<number, Destination>): boolean {
  let at: Destination | undefined = place;
  // The list is short in depth. The limit is for one that points to itself.
  for (let depth = 0; at && depth < 10; depth++) {
    if (isType(at, "COUNTRY")) return isCountry(at.name, country);
    at = at.parentDestinationId ? byId.get(at.parentDestinationId) : undefined;
  }
  return false;
}

function toExperience(product: Product, labels: Map<number, string>): Experience | null {
  const { productCode, title, images, reviews, duration, pricing, flags } = product;
  const url = viatorUrl(product.productUrl);
  const amount = pricing?.summary?.fromPrice;
  // Without a price or a page to book on, there is nothing to add to a trip.
  if (!url || !amount || amount <= 0 || !pricing?.currency) return null;
  const description = product.description?.replace(/\s+/g, " ").trim() ?? "";
  const variants = (images?.find(({ isCover }) => isCover) ?? images?.[0])?.variants?.toSorted((a, b) => a.width - b.width) ?? [];
  const from = duration?.fixedDurationInMinutes ?? duration?.variableDurationFromMinutes;
  const to = duration?.fixedDurationInMinutes ?? duration?.variableDurationToMinutes ?? from;
  const count = reviews?.totalReviews ?? 0;
  return {
    id: productCode,
    title: title.trim(),
    description: description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION)}…` : description,
    photo: httpsUrl((variants.find(({ width }) => width >= PHOTO_WIDTH) ?? variants.at(-1))?.url),
    minutes: from && to ? { from, to } : null,
    price: { amount, currency: pricing.currency },
    rating: count > 0 && reviews?.combinedAverageRating ? Math.round(reviews.combinedAverageRating * 10) / 10 : null,
    reviews: count,
    freeCancellation: flags?.includes("FREE_CANCELLATION") ?? false,
    categories: categoriesOf((product.tags ?? []).flatMap((tag) => labels.get(tag) ?? [])),
    url,
  };
}

/** The link as it came, or null when it leads anywhere else than to Viator. */
function viatorUrl(address: string | null | undefined): string | null {
  const host = URL.parse(address ?? "")?.hostname;
  return host === "viator.com" || host?.endsWith(".viator.com") ? httpsUrl(address) : null;
}
