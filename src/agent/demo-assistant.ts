import { ANYWHERE, type DetailChanges, STAY_TYPES } from "../domain/trip";
import type { WatchRequest } from "../domain/watch";
import type { Assistant, Reading, ReadingContext } from "./assistant";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";
const DATE = new RegExp(
  `(\\d{4}-\\d{2}-\\d{2})|(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}(?:,? (\\d{4}))?|${MONTH} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`,
  "gi",
);
const NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** A place name runs until punctuation, a digit or a word that starts the next detail. */
const PLACE = "([\\p{L}][\\p{L}'. -]*?)(?=\\s+(?:to|from|on|in|for|with|leaving|departing|returning|and|next|by)\\b|\\s*[,.;!?\\d]|\\s*$)";

/**
 * Reads messages with patterns instead of an LLM, so the app can be tried and
 * tested without a Cloudflare account. It understands simple sentences only.
 */
export class DemoAssistant implements Assistant {
  async read(message: string, context: ReadingContext): Promise<Reading> {
    const watch = readWatch(message);
    if (watch) return { changes: {}, pick: null, watch, answer: null };

    const changes: DetailChanges = {};
    // "12 to 16 May" becomes "12 May to 16 May".
    const text = message
      .trim()
      .replace(
        new RegExp(`\\b(\\d{1,2})(?= ?(?:to|-|–) ?\\d{1,2} ${MONTH})`, "gi"),
        (_match, day, month) => `${day} ${month}`,
      );

    // Without the dates, "May 12 to May 16" is not a route.
    const route = text.replace(DATE, ";");
    const from = new RegExp(`\\bfrom ${PLACE}`, "iu").exec(route);
    const to = new RegExp(`\\b(?:to|visit) ${PLACE}`, "iu").exec(route);
    const pair = new RegExp(`^(\\p{L}[\\p{L}'. -]*?) to ${PLACE}`, "iu").exec(route);
    if (from ?? pair) changes.origin = (from ?? pair)![1];
    if (to) changes.destination = to[1];

    const dates = [...text.matchAll(DATE)].map((match) => toIsoDate(match, context.today));
    if (dates.length > 1) [changes.departOn, changes.returnOn] = dates;
    else if (dates.length === 1) {
      const returning = context.asked === "returnOn" || /\b(return|back)/i.test(text);
      changes[returning ? "returnOn" : "departOn"] = dates[0];
    }

    const people = /\b(\d+|one|two|three|four|five|six|seven|eight|nine) (?:people|persons?|adults?|travell?ers?|of us)\b/i.exec(text);
    if (people) changes.travellers = toNumber(people[1]!);
    const budget = /€\s?(\d[\d.,]*)|(\d+(?:[.,]\d+)*)\s?(?:€(?!\s?\d)|eur\b|euros?\b)/i.exec(text);
    if (budget) {
      const nightly = context.asked === "nightlyBudget" || /\b(?:per|a|each) night\b/i.test(text);
      changes[nightly ? "nightlyBudget" : "budget"] = toNumber(budget[1] ?? budget[2]!);
    }

    const stay = STAY_TYPES.find((type) => new RegExp(`\\b${type}s?\\b`, "i").test(text));
    if (stay) changes.stayType = stay;

    if (context.asked === "needsTransport") {
      if (/^(?:no|nope|not)\b/i.test(text)) return onlyChanges({ needsTransport: false });
      const place = from?.[1];
      if (/^(?:yes|yeah|sure)\b/i.test(text) || place) {
        return onlyChanges({ needsTransport: true, transportFrom: place });
      }
    }
    if (context.asked && Object.keys(changes).length === 0 && !text.endsWith("?")) {
      const asked = context.asked;
      if (asked === "travellers" || asked === "budget" || asked === "nightlyBudget") {
        changes[asked] = toNumber(text);
      } else if (asked === "stayArea") {
        changes.stayArea = /\b(?:any|anywhere|don't mind)\b/i.test(text) ? ANYWHERE : text;
      } else if (asked === "origin" || asked === "destination") {
        changes[asked] = text;
      }
    }
    // An answer such as "from Rossio" names the start of the airport transfer, not a new trip.
    if (context.asked === "transportFrom") return onlyChanges({ transportFrom: from?.[1] ?? text });
    return {
      changes,
      pick: context.options.length > 0 ? readPick(text) : null,
      watch: null,
      answer: null,
    };
  }
}

const onlyChanges = (changes: DetailChanges): Reading => ({
  changes,
  pick: null,
  watch: null,
  answer: null,
});

/** Understands "check every day at 8:00 and tell me if flights drop below €200". */
function readWatch(text: string): WatchRequest | null {
  const every = /\b(?:every|each) (day|week)\b|\b(daily|weekly)\b/i.exec(text);
  const target = /\b(?:below|under) €?\s?(\d+)/i.exec(text);
  if (!every || !target) return null;
  const time = /\bat (\d{1,2})(?::(\d{2}))?\b/i.exec(text);
  return {
    target: Number(target[1]),
    every: /week/i.test(every[0]) ? "week" : "day",
    time: time ? `${time[1]!.padStart(2, "0")}:${time[2] ?? "00"}` : "08:00",
  };
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth"];
/** The whole message must be a choice. A question or a refusal can mention an option too. */
const PICK = new RegExp(
  "^(?:(?:ok|okay|yes|great|please)[,.!]? )*" +
    "(?:(?:i'll|i will|let's|i'd like to|i want to) )?(?:(?:take|have|choose|pick|select|go (?:with|for)|i'd like|i would like|i want|i prefer) )?" +
    `(?:the )?(?:(cheapest|${ORDINALS.join("|")})(?: (?:one|option|flight|stay|hotel|apartment|hostel))?|(?:(?:option|number|flight|stay) ?)?(\\d))` +
    "(?:,? (?:please|thanks|thank you))?[.!]?$",
  "i",
);

function readPick(text: string): number | null {
  const match = PICK.exec(text.replaceAll("’", "'").replace(/\s+/g, " "));
  if (!match) return null;
  if (match[2]) return Number(match[2]);
  const word = match[1]!.toLowerCase();
  // Options are sorted by price.
  return word === "cheapest" ? 1 : ORDINALS.indexOf(word) + 1;
}

function toNumber(text: string): number | undefined {
  const word = NUMBER_WORDS.indexOf(text.toLowerCase());
  if (word >= 0) return word + 1;
  const digits = /\d[\d.,]*/.exec(text)?.[0].replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".");
  return digits ? Number.parseFloat(digits) : undefined;
}

function toIsoDate(match: RegExpExecArray, today: string): string {
  if (match[1]) return match[1];
  const day = (match[2] ?? match[6])!.padStart(2, "0");
  const month = MONTHS.indexOf((match[3] ?? match[5])!.slice(0, 3).toLowerCase()) + 1;
  const monthDay = `${String(month).padStart(2, "0")}-${day}`;
  const year = match[4] ?? match[7];
  if (year) return `${year}-${monthDay}`;
  const thisYear = Number(today.slice(0, 4));
  return `${thisYear}-${monthDay}` > today ? `${thisYear}-${monthDay}` : `${thisYear + 1}-${monthDay}`;
}
