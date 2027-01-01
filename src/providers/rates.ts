import { z } from "zod";
import { CURRENCIES, type Rates } from "../domain/currency";
import { requestJson } from "./http";

const CACHE_SECONDS = 6 * 3600;
const answer = z.array(z.object({ date: z.string(), quote: z.string(), rate: z.number().positive() })).min(1);

/** Demo mode invents these too. */
const DEMO_RATES = { USD: 1.1, GBP: 0.85, BRL: 6, CHF: 0.95, CAD: 1.5, AUD: 1.7, JPY: 160, SEK: 11, NOK: 11.5, DKK: 7.46, PLN: 4.3 };

/** What a euro is worth, from Frankfurter. It is the same for everyone, and nothing about the user is sent. */
export async function readRates({ DEMO }: Pick<Env, "DEMO">): Promise<Rates> {
  if (DEMO === "true") return { date: new Date().toISOString().slice(0, 10), rates: DEMO_RATES };
  const url = new URL("https://api.frankfurter.dev/v2/rates");
  url.searchParams.set("base", "EUR");
  url.searchParams.set("quotes", CURRENCIES.filter((currency) => currency !== "EUR").join());
  const list = await requestJson(url, answer, { headers: {}, timeoutMs: 10_000, cacheSeconds: CACHE_SECONDS });
  // Each bank reports at another time. The oldest date promises nothing that is not true.
  return { date: list.map(({ date }) => date).toSorted()[0]!, rates: Object.fromEntries(list.map(({ quote, rate }) => [quote, rate])) };
}

/** Answers the page, which asks here so that the user's address doesn't reach another service. */
export async function ratesResponse(request: Request, env: Pick<Env, "DEMO">): Promise<Response> {
  if (request.method !== "GET") return new Response("Use GET", { status: 405, headers: { Allow: "GET" } });
  try {
    return Response.json(await readRates(env), { headers: { "Cache-Control": "public, max-age=3600" } });
  } catch (error) {
    console.error("Could not read the exchange rates", error);
    return new Response("No rates now", { status: 502 });
  }
}
