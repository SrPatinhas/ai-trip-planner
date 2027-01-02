import { createAIWebSearch, type WebSearchSource } from "agents/websearch";
import { z } from "zod";
import { oneLine } from "../agent/prompts";
import { cityOf } from "../domain/cities";
import { formatMonth } from "../domain/date-research";
import { discoveryQueries, type DiscoverRequest, type Mood } from "../domain/discovery";
import { firstSentences } from "../domain/place-choice";
import { ProviderError } from "./errors";
import { requestJson } from "./http";
import { HEADERS, patiently, SHORT_WAITS_MS, WIKIVOYAGE } from "./places";

/** A page that a search found. Its text is from strangers, so it is only ever data. */
export interface WebPage {
  title: string;
  url: string;
  text: string;
}

/** Finds pages about the best time for a place, or about places for a time. */
export interface WebProvider {
  pages(request: DiscoverRequest, signal?: AbortSignal): Promise<WebPage[]>;
}

/** For each of the two questions. */
const MAX_PAGES = 5;
/** Enough to learn something from, and little enough for the free AI of the day. */
const MAX_TEXT = 700;
const TIMEOUT_MS = 15_000;

export function webProvider(env: Env): WebProvider {
  if (env.DEMO === "true") return new DemoWeb();
  const guide = new Wikivoyage();
  return env.AI ? new EitherWeb(new CloudflareWeb(createAIWebSearch({ binding: env.AI })), guide) : guide;
}

/** Cloudflare's web search. It costs prepaid credits. */
export class CloudflareWeb implements WebProvider {
  constructor(private readonly source: WebSearchSource) {}

  async pages(request: DiscoverRequest, signal?: AbortSignal): Promise<WebPage[]> {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const either = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const found = await Promise.all(discoveryQueries(request).map((query) => this.source.search({ query, limit: MAX_PAGES }, { signal: either })));
    return found
      .flatMap(({ items }) => items)
      .filter(({ url }, index, all) => URL.parse(url)?.protocol === "https:" && all.findIndex((other) => other.url === url) === index)
      .map(({ url, title, description }) => ({ url, title: oneLine(title ?? "", 120) || new URL(url).hostname, text: oneLine(description ?? "", MAX_TEXT) }));
  }
}

const articles = z.object({ query: z.object({ pages: z.array(z.object({ title: z.string(), extract: z.string().optional() })) }).optional() });
/** With capitals, because "you may" is no month. */
const TIMES = /\b(?:[Ss]easons?|[Ss]ummer|[Ww]inter|[Ss]pring|[Aa]utumn|[Cc]limate|[Ff]estivals?|[Cc]arnival|[Bb]est time|January|February|March|April|May|June|July|August|September|October|November|December)\b/;
/** Timetables, old news and prices say nothing about a season. */
const NOT_ABOUT_TIMES = /\b(?:19|20)\d\d\b|\d:\d\d|\b(?:bus|buses|trains?|tickets?|flights?|ferry|ferries|hostel|dorms?|visa)\b/i;
const MAX_GUIDE_TEXT = 1_800;
const TOWNS = 12;
const TOWN_TEXT = 260;
/** Shorter is only a stray character or a note. */
const MIN_TOWN_TEXT = 20;

/** What a town's page has to say for each mood. Wikivoyage marks how complete a page is, and the famous places have the better ones. */
const SEARCHES: Record<Mood | "any", string> = {
  any: "festival incategory:Usable_cities",
  famous: "festival incategory:Guide_cities",
  quiet: '"off the beaten" incategory:Usable_cities',
  nature: "hiking incategory:Usable_cities",
  beach: "beach incategory:Usable_cities",
  city: "nightlife museum incategory:Guide_cities",
};

/** The free travel guide that the cards for unclear places use too. */
export class Wikivoyage implements WebProvider {
  async pages({ place, month, departOn, mood }: DiscoverRequest, signal?: AbortSignal): Promise<WebPage[]> {
    if (place) {
      // Only one whole page comes at a time.
      const [page] = await this.ask({ titles: cityOf(place), redirects: "1", exlimit: "1" }, signal);
      const text = page?.extract ?? "";
      const times = text.split(/(?<=[.!?])\s+|\n+/).filter((line) => line.length > 30 && TIMES.test(line) && !NOT_ABOUT_TIMES.test(line));
      return page && text ? [this.toPage(page.title, [firstSentences(text), ...times].filter(Boolean).join(" "), MAX_GUIDE_TEXT)] : [];
    }
    const when = formatMonth(month ?? departOn!.slice(0, 7)).split(" ")[0]!;
    const towns = await this.ask(
      // In any order, because another place each time is the point of a surprise.
      { generator: "search", gsrsearch: `"in ${when}" ${SEARCHES[mood ?? "any"]}`, gsrlimit: String(TOWNS), gsrsort: "random", exintro: "1", exlimit: "max" },
      signal,
    );
    return towns.flatMap(({ title, extract }) => {
      const text = extract && firstSentences(extract);
      return text && text.length >= MIN_TOWN_TEXT ? [this.toPage(title, text, TOWN_TEXT)] : [];
    });
  }

  private toPage = (title: string, text: string, max: number): WebPage => ({
    title: `${oneLine(title, 90)} – Wikivoyage`,
    url: `https://en.wikivoyage.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
    text: oneLine(text, max),
  });

  private async ask(params: Record<string, string>, signal?: AbortSignal) {
    const url = new URL(WIKIVOYAGE);
    url.search = new URLSearchParams({ action: "query", format: "json", formatversion: "2", prop: "extracts", explaintext: "1", ...params }).toString();
    const { query } = await patiently(() => requestJson(url, articles, { headers: HEADERS, timeoutMs: TIMEOUT_MS, signal }), SHORT_WAITS_MS, signal);
    return query?.pages ?? [];
  }
}

/** The second one helps when the first has no credits left, doesn't answer or finds nothing. */
export class EitherWeb implements WebProvider {
  constructor(
    private readonly first: WebProvider,
    private readonly second: WebProvider,
  ) {}

  async pages(request: DiscoverRequest, signal?: AbortSignal): Promise<WebPage[]> {
    try {
      const pages = await this.first.pages(request, signal);
      if (pages.length > 0) return pages;
    } catch (error) {
      signal?.throwIfAborted();
      console.warn("The web search didn't work, so the travel guide has to do", error);
    }
    try {
      return await this.second.pages(request, signal);
    } catch (error) {
      signal?.throwIfAborted();
      console.error("The travel guide didn't answer either", error);
      throw new ProviderError("I couldn't look anything up just now. Try again in a minute.");
    }
  }
}

class DemoWeb implements WebProvider {
  async pages(request: DiscoverRequest): Promise<WebPage[]> {
    return discoveryQueries(request).map((query, index) => ({ title: `An invented page: ${query}`, url: `https://example.com/travel/${index + 1}`, text: "Outside demo mode, this comes from a web search." }));
  }
}
