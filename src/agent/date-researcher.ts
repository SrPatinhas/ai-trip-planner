import { Agent } from "agents";
import { flightPrices, type ResearchOption, type ResearchTrip, type SearchedDates, type SearchTask, stayPrices, tally } from "../domain/date-research";
import { cheapest } from "../domain/money";
import { messageFor, UnclearPlaceError } from "../providers/errors";
import { flightProvider } from "../providers/flights";
import { HttpError } from "../providers/http";
import { placeProvider } from "../providers/places";
import { type StayProvider, stayProvider } from "../providers/stays";

export interface ResearchJob {
  trip: ResearchTrip;
  option: ResearchOption;
  /** The country of the destination, when the trip knows it already. */
  country: string | null;
}

/** What an agent found out about one date, as soon as it knows. */
export interface Finding {
  departOn: string;
  changes: Partial<Pick<SearchedDates, "flights" | "stays">>;
  /** Set when the search can't go on until the user names a place more exactly. */
  unclear?: { place: string; choices: string[]; problem: string };
}

const AT_ONCE = 4;
const BUSY_WAIT_MS = 2_000;
const MAX_RETRIES = 2;
/** LiteAPI's sandbox takes five requests a second from everyone together, and up to four agents run. */
const STAY_PACE_MS = 1_000;

const isBusy = (error: unknown): boolean => error instanceof HttpError && [429, 503].includes(error.status);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tries again when the provider says that it is too busy, and waits longer each time. */
async function patiently<Result>(search: () => Promise<Result>, retries = MAX_RETRIES, wait = BUSY_WAIT_MS): Promise<Result> {
  try {
    return await search();
  } catch (error) {
    if (!isBusy(error) || retries === 0) throw error;
    await sleep(wait * (1 + Math.random()));
    return patiently(search, retries - 1, wait * 2);
  }
}

/** Lets one start at a time go, this far apart. */
function paced(ms: number): () => Promise<void> {
  let next = 0;
  return async () => {
    const at = Math.max(next, Date.now());
    next = at + ms;
    if (at > Date.now()) await sleep(at - Date.now());
  };
}

const searching: SearchTask = { status: "searching", prices: [], problem: null };
const failed = (problem: string): SearchTask => ({ status: "failed", prices: [], problem });

/**
 * Searches one month or date for a comparison. A trip starts one for each
 * option and deletes it afterwards. It has no LLM: it only asks the providers,
 * so it can't invent a price. It can't book, and only its trip can reach it.
 */
export class DateResearcher extends Agent<Env> {
  async research({ trip, option, country }: ResearchJob, tell: (finding: Finding) => Promise<boolean>): Promise<void> {
    const waiting = [...option.dates];
    let isOver = false;
    /** The trip says whether it still wants to know. It can be deleted in the meantime. */
    const report = async (finding: Finding) => {
      if (isOver) return;
      if (!(await tell(finding)) || finding.unclear) isOver = true;
    };
    // One for all dates, because it remembers the city and the types.
    let stays: StayProvider | undefined;
    const turn = paced(this.env.DEMO === "true" ? 0 : STAY_PACE_MS);
    let place: Promise<string | null> | undefined;
    const countryOnce = () =>
      (place ??= country
        ? Promise.resolve(country)
        : patiently(() => placeProvider(this.env).countryOf(trip.destination)).catch((error) => {
            // The next date tries again.
            place = undefined;
            throw error;
          }));

    const look = async ({ departOn, returnOn }: SearchedDates) => {
      let arriveOn = departOn;
      await report({ departOn, changes: { flights: searching } });
      try {
        const offers = await patiently(() => flightProvider(this.env).search({ ...trip, departOn, returnOn }));
        const prices = flightPrices(offers, departOn, returnOn);
        const first = cheapest(offers.filter(({ outbound }) => outbound.departAt.startsWith(departOn)), ({ price }) => price.amount);
        // A night in the air needs no hotel.
        arriveOn = first?.outbound.arriveAt.slice(0, 10) ?? departOn;
        await report({
          departOn,
          changes: { flights: prices.length > 0 ? { status: "done", prices: tally(prices), problem: null } : failed("No flights on these days."), stays: searching },
        });
      } catch (error) {
        if (error instanceof UnclearPlaceError) {
          const { place: name, choices, message } = error;
          return report({ departOn, changes: { flights: failed(message) }, unclear: { place: name, choices, problem: message } });
        }
        console.error("A flight search for a comparison failed", error);
        await report({ departOn, changes: { flights: failed(messageFor(error, "The flight search didn't answer.")), stays: searching } });
      }
      if (isOver) return;
      if (arriveOn >= returnOn) return report({ departOn, changes: { stays: failed("No night is left after the flight.") } });
      try {
        // The prices are for a comparison, so no limit per night applies.
        const query = { ...trip, checkIn: arriveOn, checkOut: returnOn, nightlyBudget: 0, country: await countryOnce() };
        const offers = await patiently(async () => {
          await turn();
          return (stays ??= stayProvider(this.env)).search(query);
        });
        const prices = stayPrices(offers);
        const fees = offers.filter(({ price, payAtStay }) => payAtStay && payAtStay.currency !== price.currency).length;
        await report({ departOn, changes: { stays: prices.length > 0 ? { status: "done", prices: tally(prices), problem: null, ...(fees > 0 && { fees }) } : failed("No stays on these days.") } });
      } catch (error) {
        console.error("A stay search for a comparison failed", error);
        await report({ departOn, changes: { stays: failed(messageFor(error, "The stay search didn't answer.")) } });
      }
    };

    const work = async () => {
      for (let next = waiting.shift(); next && !isOver; next = waiting.shift()) await look(next);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
  }
}
