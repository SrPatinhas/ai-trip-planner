import { z } from "zod";
import { countryName } from "../domain/format";
import type { Photo, Place } from "../domain/place";
import { DuffelFlights } from "./duffel";
import { requestJson } from "./http";

export interface PlaceProvider {
  find(name: string, signal?: AbortSignal): Promise<Place>;
}

export function placeProvider(env: Env): PlaceProvider {
  if (env.DEMO === "true") return new DemoPlaces();
  const duffel = env.DUFFEL_ACCESS_TOKEN ? new DuffelFlights(env.DUFFEL_ACCESS_TOKEN) : null;
  return new LivePlaces(async (name, signal) => (await duffel?.countryOf(name, signal)) ?? null);
}

const WIKIPEDIA = "https://en.wikipedia.org/w/api.php";
/** Wikimedia asks every program to name itself. */
const HEADERS = { "User-Agent": "trip-planner-demo/1.0" };
const DAY = 86_400;
const TIMEOUT_MS = 8_000;
/** Wide enough for the planner on a sharp screen. */
const PHOTO_WIDTH = 960;

const articlePage = z.object({
  title: z.string(),
  index: z.number(),
  description: z.string().optional(),
  pageimage: z.string().optional(),
  coordinates: z.array(z.object({ country: z.string().optional() })).optional(),
});
const articles = z.object({ query: z.object({ pages: z.array(articlePage) }).optional() });
const text = z.object({ value: z.coerce.string() }).optional();
const images = z.object({
  query: z.object({
    pages: z.array(
      z.object({
        imageinfo: z
          .array(
            z.object({
              thumburl: z.url(),
              descriptionurl: z.url(),
              extmetadata: z.object({ Artist: text, LicenseShortName: text }),
            }),
          )
          .optional(),
      }),
    ),
  }),
});

/** The country from the flight provider, and a photo from Wikipedia's article about the place. */
export class LivePlaces implements PlaceProvider {
  constructor(private readonly countryOf: (name: string, signal?: AbortSignal) => Promise<string | null>) {}

  async find(name: string, signal?: AbortSignal): Promise<Place> {
    const found = await this.countryOf(name, signal);
    const country = found && /^[A-Z]{2}$/.test(found) ? found : null;
    // Without the country, nothing says that an article is about this place.
    const photo = country && (await this.findPhoto(name, country, signal).catch((error) => {
      console.warn("Could not find a photo of the destination", error);
      return null;
    }));
    return { name, country, photo: photo || null };
  }

  private async findPhoto(name: string, country: string, signal?: AbortSignal): Promise<Photo | null> {
    const { query } = await this.ask(articles, signal, {
      generator: "search",
      gsrsearch: name,
      gsrlimit: "6",
      prop: "pageimages|coordinates|description",
      piprop: "name",
      pilicense: "free",
      coprop: "country",
      colimit: "max",
    });
    const isThePlace = ({ title, coordinates, description = "" }: z.infer<typeof articlePage>) => {
      const at = coordinates?.[0];
      if (!at) return false;
      if (at.country) return at.country === country;
      // Some large cities lack it there, but say "City in Portugal".
      return title.toLowerCase() === name.toLowerCase() && description.includes(countryName(country));
    };
    const article = query?.pages.toSorted((a, b) => a.index - b.index).find(isThePlace);
    // Other formats are mostly flags, maps and logos.
    if (!article?.pageimage || !/\.jpe?g$/i.test(article.pageimage)) return null;

    const { query: file } = await this.ask(images, signal, {
      titles: `File:${article.pageimage}`,
      prop: "imageinfo",
      iiprop: "url|extmetadata",
      iiurlwidth: String(PHOTO_WIDTH),
      iiextmetadatafilter: "Artist|LicenseShortName",
    });
    const info = file.pages[0]?.imageinfo?.[0];
    const author = plainText(info?.extmetadata.Artist?.value);
    const license = plainText(info?.extmetadata.LicenseShortName?.value);
    // A photo can only be shown with its credit.
    if (!info || !author || !license || !isWikimedia(info.thumburl) || !isWikimedia(info.descriptionurl)) return null;
    const photo = new URL(info.thumburl);
    // Only there for Wikimedia's own statistics.
    photo.search = "";
    return { url: photo.href, author, license, page: info.descriptionurl };
  }

  private ask<T>(schema: z.ZodType<T>, signal: AbortSignal | undefined, params: Record<string, string>): Promise<T> {
    const url = new URL(WIKIPEDIA);
    url.search = new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params }).toString();
    return requestJson(url, schema, { headers: HEADERS, cacheSeconds: DAY, timeoutMs: TIMEOUT_MS, signal });
  }
}

const isWikimedia = (address: string): boolean => {
  const url = URL.parse(address);
  return url?.protocol === "https:" && url.hostname.endsWith(".wikimedia.org");
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Reads "amp", "#233" and "#xE9". Null when there is no such character. */
function decoded(entity: string): string | null {
  if (!entity.startsWith("#")) return ENTITIES[entity] ?? null;
  const code = Number(entity.replace(/^#x/i, "0x").replace(/^#/, ""));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null;
}

/** The credit arrives as HTML. */
const plainText = (html = ""): string =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#?\w+);/g, (entity, name: string) => decoded(name) ?? entity)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

const COUNTRIES: Record<string, string> = {
  amsterdam: "NL", athens: "GR", barcelona: "ES", berlin: "DE", copenhagen: "DK", dublin: "IE", lisbon: "PT",
  london: "GB", madrid: "ES", milan: "IT", "new york": "US", nice: "FR", oslo: "NO", paris: "FR", porto: "PT",
  prague: "CZ", rome: "IT", "san francisco": "US", tokyo: "JP", venice: "IT", vienna: "AT",
};

/** A few well-known cities, so that the demo asks no other service. */
class DemoPlaces implements PlaceProvider {
  async find(name: string): Promise<Place> {
    return { name, country: COUNTRIES[name.toLowerCase()] ?? null, photo: null };
  }
}
