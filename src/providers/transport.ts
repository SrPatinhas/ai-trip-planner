import { createAIWebSearch, WebSearchError, type WebSearchSource } from "agents/websearch";
import type { TransportLink, TransportQuery } from "../domain/transport";
import { ProviderError } from "./errors";

export interface TransportProvider {
  search(query: TransportQuery, signal?: AbortSignal): Promise<TransportLink[]>;
}

const MAX_LINKS = 4;
const MAX_DESCRIPTION = 200;
/** The rest of the trip waits for the links, so do not wait long. */
const TIMEOUT_MS = 15_000;

export function transportProvider(env: Env): TransportProvider {
  if (env.DEMO === "true") return new DemoTransport();
  if (!env.AI) throw new ProviderError("Transport search isn't set up yet.");
  return new WebTransport(createAIWebSearch({ binding: env.AI }));
}

/** Finds pages about getting to the airport. The app links to them and books nothing. */
export class WebTransport implements TransportProvider {
  constructor(private readonly source: WebSearchSource) {}

  async search({ from, airport, city }: TransportQuery, signal?: AbortSignal): Promise<TransportLink[]> {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    try {
      const { items } = await this.source.search(
        {
          query: `How to get from ${from} to ${city} airport (${airport}): train, bus, taxi or transfer`,
          limit: MAX_LINKS,
        },
        { signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
      );
      return items.filter(({ url }) => URL.parse(url)?.protocol === "https:").map(toLink);
    } catch (error) {
      if (error instanceof WebSearchError && error.code === "web_search_payment_required") {
        throw new ProviderError("Transport search needs AI Gateway credits.");
      }
      throw error;
    }
  }
}

function toLink(item: { url: string; title?: string; description?: string }, index: number): TransportLink {
  const description = item.description?.replace(/\s+/g, " ").trim() ?? "";
  return {
    id: `link-${index + 1}`,
    title: item.title?.trim().slice(0, 120) || new URL(item.url).hostname,
    url: item.url,
    description:
      description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION)}…` : description,
  };
}

class DemoTransport implements TransportProvider {
  async search({ from, airport }: TransportQuery): Promise<TransportLink[]> {
    return ["Train", "Bus", "Taxi"].map((kind) => ({
      id: `demo-${kind.toLowerCase()}`,
      title: `${kind} from ${from} to ${airport}`,
      url: `https://example.com/${kind.toLowerCase()}`,
      description: "An invented example. Outside demo mode, this is a link from a web search.",
    }));
  }
}
