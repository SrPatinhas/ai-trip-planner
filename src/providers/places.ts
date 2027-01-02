import { z } from "zod";
import { type CityMatch, choiceAirportCode, cityOf, countryCode, simple } from "../domain/cities";
import { around, type Point } from "../domain/geo";
import type { Photo, Place, Spot } from "../domain/place";
import { firstSentences, type GuidePage, isArea, pageFor, type PlaceChoices, type PlaceOption, placeOptions, type Sight, sightScore, withoutNote } from "../domain/place-choice";
import { DuffelFlights, type Unclear } from "./duffel";
import { ProviderError, UnclearPlaceError } from "./errors";
import { HttpError, requestJson } from "./http";

export interface PlaceProvider {
  find(name: string, signal?: AbortSignal): Promise<Place>;
  /** The country that a stay search has to look in. It fails when nothing is sure, because many cities share a name. */
  countryOf(name: string, signal?: AbortSignal): Promise<string | null>;
  /** What the user can choose from when a name is not one clear place to fly to, or null when it is. */
  choices(name: string, signal?: AbortSignal): Promise<PlaceChoices | null>;
  /** Where a start, a destination or a stop is, or null when that is not known or not clear. */
  spot(name: string, signal?: AbortSignal): Promise<Spot | null>;
  /** Adds texts, then sights. Reports when the name lookup ends, even if the guide wasn't available. */
  describe(options: PlaceOption[], tell: (options: PlaceOption[]) => void, signal?: AbortSignal, namesDone?: () => void): Promise<void>;
}

/** What the flight provider knows about airports. */
export interface AirportSearch {
  unclear(name: string, signal?: AbortSignal): Promise<Unclear | null>;
  near(at: Point, signal?: AbortSignal): Promise<CityMatch[]>;
  spot(name: string, signal?: AbortSignal): Promise<Omit<Spot, "name"> | null>;
}

export function placeProvider(env: Env): PlaceProvider {
  if (env.DEMO === "true") return new DemoPlaces();
  const duffel = env.DUFFEL_ACCESS_TOKEN ? new DuffelFlights(env.DUFFEL_ACCESS_TOKEN) : null;
  return new LivePlaces(async (name, signal) => (await duffel?.countryOf(name, signal)) ?? null, duffel);
}

const WIKIPEDIA = "https://en.wikipedia.org/w/api.php";
/** A travel guide by the same people, with a page for most places that travellers go to. */
export const WIKIVOYAGE = "https://en.wikivoyage.org/w/api.php";
/** Wikimedia asks every program to name itself. */
export const HEADERS = { "User-Agent": "trip-planner-demo/1.0" };
const DAY = 86_400;
const TIMEOUT_MS = 8_000;
/** Wide enough for the planner on a sharp screen. */
const PHOTO_WIDTH = 960;
/** Wikimedia only makes some sizes. This one is enough for a card. */
const CARD_PHOTO_WIDTH = 500;
/** Wikimedia refuses programs that ask a lot at once, so these requests go one after another. */
const PAUSE_MS = 500;
/** The waits before each new try when it is too busy. The user waits for the first kind, and the second is in the background. */
export const SHORT_WAITS_MS = [1_000, 2_500];
const LONG_WAITS_MS = [5_000, 15_000, 30_000];
const MAX_SIGHTS = 5;
/** The most that one question about files can name. */
const MAX_FILES = 50;
const SIGHTS_METRES = 10_000;

const articlePage = z.object({
  index: z.number(),
  pageimage: z.string().optional(),
  coordinates: z.array(z.object({ country: z.string().optional(), lat: z.number().optional(), lon: z.number().optional() })).optional(),
});
const articles = z.object({ query: z.object({ pages: z.array(articlePage) }).optional() });
const text = z.object({ value: z.coerce.string() }).optional();
const spot = z.object({ lat: z.number(), lon: z.number() });
const located = z.object({ query: z.object({ pages: z.array(z.object({ title: z.string(), description: z.string().optional(), coordinates: z.array(spot.extend({ country: z.string().optional() })).optional() })) }).optional() });
const guides = z.object({
  query: z.object({
    redirects: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
    pages: z.array(z.object({ title: z.string(), extract: z.string().optional(), coordinates: z.array(spot).optional() })),
  }).optional(),
});
const sightPages = z.object({
  query: z.object({ pages: z.array(z.object({ title: z.string(), index: z.number(), description: z.string().optional(), pageimage: z.string().optional() })) }).optional(),
});
const images = z.object({
  query: z.object({
    pages: z.array(
      z.object({
        title: z.string().optional(),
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

/** The code of the country in "Sintra, Portugal", or null. */
const namedCountry = (name: string): string | null => (name.includes(",") ? countryCode(name.slice(name.lastIndexOf(",") + 1)) : null);

/** The country from the flight provider, and a photo from Wikipedia's article about the place. */
export class LivePlaces implements PlaceProvider {
  constructor(
    private readonly lookUp: (name: string, signal?: AbortSignal) => Promise<string | null>,
    private readonly airports: AirportSearch | null = null,
  ) {}

  async choices(name: string, signal?: AbortSignal): Promise<PlaceChoices | null> {
    const unclear = await this.airports?.unclear(name, signal);
    if (!unclear) return null;
    if (unclear.problem !== "unknown") return { ...unclear, at: null };
    // Without an answer, a place with a similar name would be a wild guess. So this fails, and the next message tries again.
    const country = namedCountry(name);
    for await (const spot of this.locations(name, country, signal)) {
      const nearby = await this.airports!.near(spot.at, signal);
      // When the article lacks a country, the nearby airports must confirm it.
      if (country && spot.country !== country && !nearby.some((airport) => airport.country === country)) continue;
      const near = placeOptions(nearby, spot.at);
      if (near.length === 0) continue;
      // The middle of a region is no place to measure from.
      return spot.isArea ? { problem: "area", at: null, options: near.map((option) => ({ ...option, km: null })) } : { problem: "near", at: spot.at, options: near };
    }
    // A similar name is a guess, so it only counts when the map knows nothing.
    return { problem: unclear.options.length > 0 ? "similar" : "unknown", at: null, options: unclear.options };
  }

  /** Where a place without an airport is. */
  private async *locations(name: string, country: string | null, signal?: AbortSignal) {
    const wanted = simple(country ? name.slice(0, name.lastIndexOf(",")) : name).split(" ");
    const fallbacks = new Map<string, { at: Point; country: string | null; isArea: boolean }>();
    const seen = new Set<string>();
    function* points({ query }: z.infer<typeof located>, matchTitle: boolean) {
      for (const page of query?.pages ?? []) {
        const [at] = page.coordinates ?? [];
        if (!at || (country && at.country && at.country !== country)) continue;
        const words = new Set(simple(page.title).split(" "));
        if (matchTitle && !wanted.every((word) => words.has(word))) continue;
        const point = { at: { lat: at.lat, lng: at.lon }, country: at.country ?? null, isArea: isArea(page.description ?? "") };
        const key = `${at.lat},${at.lon}`;
        if (country && !point.country) fallbacks.set(key, point);
        else if (!seen.has(key)) {
          seen.add(key);
          yield point;
        }
      }
    }
    const ask = (params: Record<string, string>) => patiently(() => this.ask(located, signal, {
      ...params, prop: "coordinates|description", ...(country && { coprop: "country" }),
    }), SHORT_WAITS_MS, signal);
    yield* points(await ask({ titles: name, redirects: "1" }), false);
    function* remaining() {
      for (const [key, point] of fallbacks) if (!seen.has(key)) yield point;
    }
    // Search can return namesakes and unrelated pages. Check both the town and any given country.
    let searched: z.infer<typeof located>;
    try {
      searched = await ask({ generator: "search", gsrsearch: name, gsrlimit: country ? "5" : "1" });
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof Error && error.name === "AbortError") throw error;
      // Try the exact pages before reporting the failed search.
      yield* remaining();
      throw error;
    }
    signal?.throwIfAborted();
    yield* points(searched, true);
    yield* remaining();
  }

  async describe(options: PlaceOption[], tell: (options: PlaceOption[]) => void, signal?: AbortSignal, namesDone?: () => void): Promise<void> {
    let current = options;
    const centres = new Map<string, Point>();
    try {
      const found = await patiently(() => this.findGuides(options, signal), LONG_WAITS_MS, signal);
      current = options.map((option) => {
        const guide = found.get(option.name);
        if (!guide) return option;
        centres.set(option.name, guide.page.at);
        const known = withoutNote(guide.page.title);
        return {
          ...option,
          known: guide.isNamed || simple(known) === simple(option.city) ? null : known,
          about: guide.about,
          guide: guide.about && `https://en.wikivoyage.org/wiki/${encodeURIComponent(guide.page.title.replaceAll(" ", "_"))}`,
        };
      });
      tell(current);
    } catch (error) {
      signal?.throwIfAborted();
      console.warn("Could not read the travel guide", error);
    } finally {
      namesDone?.();
    }

    // Two airports of one island can share a page, and then they share what there is to see.
    const groups = Map.groupBy(
      current.flatMap(({ name, at }) => {
        const centre = centres.get(name) ?? at;
        return centre ? [{ name, centre }] : [];
      }),
      ({ centre }) => `${centre.lat} ${centre.lng}`,
    );
    const sights = new Map<string, { sight: Sight; file: string }[]>();
    const photos = new Map<string, Photo>();
    let waiting: string[] = [];
    const show = async () => {
      if (waiting.length === 0) return;
      await wait(PAUSE_MS, signal);
      for (const [file, photo] of await patiently(() => this.findPhotos(waiting, CARD_PHOTO_WIDTH, signal), LONG_WAITS_MS, signal)) photos.set(file, photo);
      waiting = [];
      tell(current.map((option) => ({ ...option, sights: (sights.get(option.name) ?? []).flatMap(({ sight, file }) => (photos.has(file) ? [{ ...sight, photo: photos.get(file)! }] : [])) })));
    };
    try {
      for (const [index, group] of [...groups.values()].entries()) {
        await wait(PAUSE_MS, signal);
        const found = await patiently(() => this.findSights(group[0]!.centre, signal), LONG_WAITS_MS, signal);
        for (const { name } of group) sights.set(name, found);
        waiting = [...new Set([...waiting, ...found.map(({ file }) => file)])];
        // The first cards are the ones in view, so they don't wait for the others.
        if (index === 1 || waiting.length > MAX_FILES - MAX_SIGHTS) await show();
      }
      await show();
    } catch (error) {
      signal?.throwIfAborted();
      console.warn("Could not find what there is to see", error);
    }
  }

  /** The page of the travel guide for each option, by its name. */
  private async findGuides(options: PlaceOption[], signal?: AbortSignal) {
    const found = new Map<string, { page: GuidePage; isNamed: boolean; about: string | null }>();
    const points = options.flatMap(({ at }) => at ?? []);
    if (points.length === 0) return found;
    const { middle, km } = around(points);
    const pagesOf = (pages: { title: string; coordinates?: { lat: number; lon: number }[] }[]): GuidePage[] =>
      pages.flatMap(({ title, coordinates }) => (coordinates?.[0] ? [{ title, at: { lat: coordinates[0].lat, lng: coordinates[0].lon } }] : []));
    const { query: all } = await this.ask(located, signal, {
      generator: "search",
      gsrsearch: `nearcoord:${Math.ceil(km) + 30}km,${middle.lat.toFixed(2)},${middle.lng.toFixed(2)}`,
      gsrlimit: "50",
      prop: "coordinates",
      colimit: "max",
    }, WIKIVOYAGE);
    const near = pagesOf(all?.pages ?? []);
    const first = new Map(options.map((option) => [option.name, pageFor(option, near)]));
    // The search doesn't list every page, and some names lead to a page with another one: São Filipe is on Fogo.
    const titles = [...new Set(options.flatMap(({ name, city }) => {
      const match = first.get(name);
      return match?.isNamed ? [match.page.title] : [city, ...(match ? [match.page.title] : [])];
    }))].filter((title) => !/[|#<>[\]{}]/.test(title));
    const { query } = await this.ask(guides, signal, {
      titles: titles.join("|"),
      redirects: "1",
      prop: "extracts|coordinates",
      exintro: "1",
      explaintext: "1",
      exlimit: "max",
      colimit: "max",
    }, WIKIVOYAGE);
    const pages = pagesOf(query?.pages ?? []);
    for (const option of options) {
      const title = query?.redirects.find(({ from }) => from === option.city)?.to;
      const led = pageFor({ ...option, city: title ?? option.city }, pages);
      const match = led?.isNamed ? { ...led, isNamed: !title } : (first.get(option.name) ?? null);
      if (!match) continue;
      const text = query?.pages.find((page) => page.title === match.page.title)?.extract;
      found.set(option.name, { ...match, about: text ? firstSentences(text) : null });
    }
    return found;
  }

  /** What there is to see around a point, the most interesting first. Only what has a photo, because most pages without one say little. */
  private async findSights({ lat, lng }: Point, signal?: AbortSignal): Promise<{ sight: Sight; file: string }[]> {
    const { query } = await this.ask(sightPages, signal, {
      generator: "geosearch",
      ggscoord: `${lat.toFixed(3)}|${lng.toFixed(3)}`,
      ggsradius: String(SIGHTS_METRES),
      ggslimit: "50",
      prop: "pageimages|description",
      piprop: "name",
      pilicense: "free",
      pilimit: "max",
    });
    const used = new Set<string>();
    return (query?.pages ?? [])
      .map((page) => ({ ...page, score: sightScore(page) }))
      .filter(({ score, pageimage }) => score > 0 && isPhoto(pageimage) && !used.has(pageimage!) && used.add(pageimage!))
      // The nearest first, among those that are as interesting.
      .toSorted((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, MAX_SIGHTS)
      .map(({ title, description, pageimage }) => ({ sight: { name: cityOf(withoutNote(title)), text: description ?? null, photo: null }, file: pageimage!.replaceAll("_", " ") }));
  }

  async countryOf(name: string, signal?: AbortSignal): Promise<string> {
    const country = await this.findCountry(name, signal);
    if (country) return country;
    throw new ProviderError(`I couldn't tell which country ${name} is in, so I didn't search for stays. Give the destination as "City, Country".`);
  }

  private async findCountry(name: string, signal?: AbortSignal): Promise<string | null> {
    const found = await this.lookUp(name, signal);
    return found && /^[A-Z]{2}$/.test(found) ? found : null;
  }

  async find(name: string, signal?: AbortSignal): Promise<Place> {
    const country = await this.findCountry(name, signal).catch((error) => {
      // The flight search asks the user which one they mean.
      if (error instanceof UnclearPlaceError) return null;
      throw error;
    });
    // Without the country, nothing says that an article is about this place.
    const article = country ? await this.findArticle(name, country, signal).catch(withoutIt) : null;
    const [middle] = article?.coordinates ?? [];
    const file = article?.pageimage;
    const photos = file && isPhoto(file) ? await this.findPhotos([file], PHOTO_WIDTH, signal).catch(withoutIt) : null;
    return {
      name,
      country,
      photo: [...(photos?.values() ?? [])][0] ?? null,
      at: middle?.lat != null && middle.lon != null ? { lat: middle.lat, lng: middle.lon } : null,
    };
  }

  async spot(name: string, signal?: AbortSignal): Promise<Spot | null> {
    const country = namedCountry(name);
    try {
      const airport = await this.airports?.spot(name, signal);
      if (airport) return { name, ...airport };
    } catch (error) {
      if (!(error instanceof UnclearPlaceError)) throw error;
      // If Duffel only knows namesakes abroad, try the town in the requested country.
      if (!country || choiceAirportCode(name) || error.choices.some((choice) => namedCountry(choice) === country)) return null;
    }
    // Not every stop has an airport.
    for await (const found of this.locations(name, country, signal)) {
      // When the article lacks a country, the nearby airports must confirm it.
      const isSure = !country || found.country === country || (await this.airports?.near(found.at, signal))?.some((airport) => airport.country === country);
      if (isSure) return { name, code: null, at: found.at };
    }
    return null;
  }

  private async findArticle(name: string, country: string, signal?: AbortSignal) {
    const { query } = await patiently(() => this.ask(articles, signal, {
      generator: "search",
      gsrsearch: name,
      gsrlimit: "6",
      prop: "pageimages|coordinates",
      piprop: "name",
      pilicense: "free",
      coprop: "country",
      colimit: "max",
    }), SHORT_WAITS_MS, signal);
    return query?.pages.toSorted((a, b) => a.index - b.index).find(({ coordinates }) => coordinates?.[0]?.country === country) ?? null;
  }

  /** The photos that can be shown, by the names of their files. */
  private async findPhotos(files: string[], width: number, signal?: AbortSignal): Promise<Map<string, Photo>> {
    const { query } = await this.ask(images, signal, {
      titles: files.map((file) => `File:${file}`).join("|"),
      prop: "imageinfo",
      iiprop: "url|extmetadata",
      iiurlwidth: String(width),
      iiextmetadatafilter: "Artist|LicenseShortName",
    });
    return new Map(query.pages.flatMap(({ title, imageinfo }) => {
      const photo = this.toPhoto(imageinfo?.[0]);
      return photo ? [[title?.replace(/^File:/, "") ?? files[0]!, photo] as const] : [];
    }));
  }

  private toPhoto(info: NonNullable<z.infer<typeof images>["query"]["pages"][number]["imageinfo"]>[number] | undefined): Photo | null {
    const author = plainText(info?.extmetadata.Artist?.value);
    const license = plainText(info?.extmetadata.LicenseShortName?.value);
    // A photo can only be shown with its credit.
    if (!info || !author || !license || !isWikimedia(info.thumburl) || !isWikimedia(info.descriptionurl)) return null;
    const photo = new URL(info.thumburl);
    // Only there for Wikimedia's own statistics.
    photo.search = "";
    return { url: photo.href, author, license, page: info.descriptionurl };
  }

  private ask<T>(schema: z.ZodType<T>, signal: AbortSignal | undefined, params: Record<string, string>, site = WIKIPEDIA): Promise<T> {
    const url = new URL(site);
    url.search = new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params }).toString();
    return requestJson(url, schema, { headers: HEADERS, cacheSeconds: DAY, timeoutMs: TIMEOUT_MS, signal });
  }
}

/** Other formats are mostly flags, maps and logos. */
const isPhoto = (file: string | undefined): boolean => file !== undefined && /\.jpe?g$/i.test(file) && !/(?:^|[\W_])(?:map|mapa|karte|flag|logo|coat of arms)(?:[\W_]|$)/i.test(file);

/** Waits, unless the signal stops it. */
const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop, { once: true });
  });

/** Tries again after each of these waits while the service is too busy. */
export async function patiently<T>(ask: () => Promise<T>, waits: number[], signal?: AbortSignal): Promise<T> {
  for (const ms of waits) {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof HttpError) || ![429, 503].includes(error.status)) throw error;
      await wait(ms, signal);
    }
  }
  return ask();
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

/** A destination without its photo or its middle is fine. */
const withoutIt = (error: unknown): null => {
  console.warn("Could not find the article or a photo of the destination", error);
  return null;
};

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

const POSITIONS: Record<string, [lat: number, lng: number]> = {
  amsterdam: [52.37, 4.9], athens: [37.98, 23.73], barcelona: [41.39, 2.17], berlin: [52.52, 13.4], copenhagen: [55.68, 12.57],
  dublin: [53.35, -6.26], florence: [43.77, 11.26], lisbon: [38.72, -9.14], london: [51.51, -0.13], madrid: [40.42, -3.7], milan: [45.46, 9.19],
  "new york": [40.71, -74.01], nice: [43.71, 7.26], oslo: [59.91, 10.75], paris: [48.86, 2.35], porto: [41.15, -8.61], prague: [50.08, 14.44],
  sal: [16.74, -22.95], rome: [41.89, 12.48], "san francisco": [37.77, -122.42], siena: [43.32, 11.33], tokyo: [35.68, 139.65], venice: [45.44, 12.32], vienna: [48.21, 16.37],
};

const sight = (name: string, text: string): Sight => ({ name, text, photo: null });
const demoPlace = (city: string, country: string, code: string, airport: string, lat: number, lng: number, known: string | null, about: string, sights: Sight[]): PlaceOption => ({
  name: `${city}, ${country}`, city, known, code, airport, at: { lat, lng }, km: null, about, guide: null, sights,
});
/** One country and one town without an airport, to try the choice in the demo. */
const DEMO_CHOICES: Record<string, PlaceChoices> = {
  "cape verde": {
    problem: "country",
    at: null,
    options: [
      demoPlace("Espargos", "Cape Verde", "SID", "Amílcar Cabral International Airport", 16.74, -22.95, "Sal", "A flat, sunny island with long white beaches.", [sight("Buracona", "Bay with natural pools"), sight("Pedra de Lume", "Salt pans in an old crater")]),
      demoPlace("Praia", "Cape Verde", "RAI", "Nelson Mandela International Airport", 14.94, -23.49, null, "The capital, on the island of Santiago.", [sight("Cidade Velha", "The first colonial town in the tropics")]),
      demoPlace("São Vicente", "Cape Verde", "VXE", "Cesária Évora Airport", 16.83, -25.05, "Mindelo", "The island of music, with the port of Mindelo.", [sight("Monte Cara", "Mountain that looks like a face"), sight("Baía das Gatas", "Bay with a music festival")]),
      demoPlace("Boa Vista", "Cape Verde", "BVC", "Aristides Pereira International Airport", 16.14, -22.89, null, "Dunes and quiet beaches, where turtles nest.", [sight("Viana Desert", "Dunes of white sand")]),
    ],
  },
  sintra: {
    problem: "near",
    at: { lat: 38.8, lng: -9.39 },
    options: [
      { ...demoPlace("Lisbon", "Portugal", "LIS", "Humberto Delgado Airport", 38.78, -9.14, null, "The capital, on hills by the river Tagus.", [sight("Belém Tower", "Fort by the river")]), km: 22 },
      { ...demoPlace("Porto", "Portugal", "OPO", "Porto Airport", 41.25, -8.68, null, "A city on the Douro, known for its wine.", [sight("Dom Luís I Bridge", "Iron bridge over the Douro")]), km: 279 },
    ],
  },
};

/** A few well-known cities, so that the demo asks no other service. */
export class DemoPlaces implements PlaceProvider {
  async find(name: string): Promise<Place> {
    return { name, country: await this.countryOf(name), photo: null };
  }

  async countryOf(name: string): Promise<string | null> {
    return COUNTRIES[name.toLowerCase()] ?? null;
  }

  async spot(name: string): Promise<Spot | null> {
    const at = POSITIONS[simple(cityOf(name))];
    return at ? { name, code: null, at: { lat: at[0], lng: at[1] } } : null;
  }

  async choices(name: string): Promise<PlaceChoices | null> {
    return DEMO_CHOICES[simple(name)] ?? null;
  }

  /** The demo's texts are there from the start. */
  async describe(): Promise<void> {}
}
