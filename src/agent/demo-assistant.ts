import type { AskedDates } from "../domain/date-research";
import { namesOtherCurrency } from "../domain/amounts";
import { ANYWHERE, type DetailChanges, STAY_TYPES } from "../domain/trip";
import { simple } from "../domain/cities";
import { asksForSurprise } from "../domain/discovery";
import type { Assistant, Reading, ReadingContext, TripRequest, ViewRequest } from "./assistant";
import { samePlace, type StopRequest } from "../domain/stops";
import type { DateRequest } from "./date-options";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";
const DATE = new RegExp(
  `(\\d{4}-\\d{2}-\\d{2})|(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}(?:,? (\\d{4}))?|${MONTH} (\\d{1,2})(?!\\d)(?:st|nd|rd|th)?(?:,? (\\d{4}))?`,
  "gi",
);
const NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** A place name runs until punctuation, a digit or a word that starts the next detail. */
const PLACE = "([\\p{L}][\\p{L}'. -]*?)(?=\\s+(?:to|from|on|in|for|with|leaving|departing|returning|and|next|by)\\b|\\s*[,.;!?\\d]|\\s*$)";

/** Without an explicit route, "I want to return later" names no place. */
const NO_VERB = "(?!(?:return|come|go|leave|move|change|travel|fly|visit|see|stay|spend|book|be|get|make|add|try|take|have|know|plan|look|show)\\b(?!'))";

/**
 * Reads messages with patterns instead of an LLM, so the app can be tried and
 * tested without a Cloudflare account. It understands simple sentences only.
 */
export class DemoAssistant implements Assistant {
  async read(message: string, context: ReadingContext): Promise<Reading> {
    // Strip the form request before reading details, so it cannot become a place name.
    const typed = message.trim();
    const withoutForm = typed.replace(FORM_CLAUSE, "").trim();
    if (withoutForm !== typed) {
      const reading = asksForForm(withoutForm) ? onlyChanges({}) : await this.read(withoutForm, context);
      return { ...reading, request: { action: "form" } };
    }

    if (asksForSurprise(typed)) return { ...onlyChanges({}), request: { action: "discover" } };

    const watch = readWatch(message);
    if (watch) return { changes: {}, pick: null, ...watch };

    const changes: DetailChanges = {};
    let text = withFullRanges(typed);

    const request = readRequest(text, context);
    if (request) return { ...onlyChanges({}), request };

    const comparison = readCompare(text, context.today);
    if (comparison) {
      const { changes: others, stops } = await this.read(comparison.rest, { ...context, asked: null });
      return { ...onlyChanges({ ...comparison.route, ...others }), ...(stops && { stops }), compare: { options: comparison.options } };
    }

    // A leading filter command isn't a stop name, but can include other details.
    if (CLEAR_FILTERS.exec(text)?.index !== 0) {
      const removed = removedStop(text, context.stops);
      if (removed) return { ...onlyChanges({}), stops: [removed] };
      if (REMOVE.test(text)) return onlyChanges({});
    }

    const { stops, rest } = readStops(text, context);
    if (stops.length > 0) {
      const { changes: others, dates, view } = await this.read(rest, context);
      // What is left of the sentence is no answer to the last question.
      const asked = context.asked;
      if (asked && others[asked] === rest.trim()) delete others[asked];
      return { ...onlyChanges(others), stops, ...(dates && { dates }), ...(view && { view }) };
    }

    const other = readDates(text, context);
    if (other?.action === "choose") return { ...onlyChanges({}), dates: other };
    if (other?.action === "shift") text = text.replace(SHIFT, ";");

    const view = readView(text);

    // Without the dates, "May 12 to May 16" is not a route.
    const route = text.replace(DATE, ";");
    const from = new RegExp(`\\bfrom ${PLACE}`, "iu").exec(route);
    // In "from Phoenix to Show Low", "to" links two places instead of introducing a verb.
    const explicitTo = from && new RegExp(`^\\s+to ${PLACE}`, "iu").exec(route.slice(from.index + from[0].length));
    const guardedTo = new RegExp(`\\b(?:to|visit) ${NO_VERB}${PLACE}`, "iu").exec(route);
    // A later purpose clause must not replace a destination already named before "from".
    const to = from && guardedTo && guardedTo.index < from.index ? guardedTo : explicitTo ?? guardedTo;
    const pair = new RegExp(`^(\\p{L}(?:(?! to )[\\p{L}'. -])*?) to ${NO_VERB}${PLACE}`, "iu").exec(route);
    if (from ?? pair) changes.origin = (from ?? pair)![1];
    if (to) changes.destination = to[1];

    const dates = other ? [] : readAllDates(text, context.today);
    if (dates.length > 1) [changes.departOn, changes.returnOn] = dates;
    else if (dates.length === 1) {
      const returning = context.asked === "returnOn" || /\b(return|back)/i.test(text);
      changes[returning ? "returnOn" : "departOn"] = dates[0];
    }

    Object.assign(changes, readTravellers(text), readBudgets(text, context.asked === "nightlyBudget" ? "nightlyBudget" : "budget"));

    const stay = STAY_TYPES.find((type) => new RegExp(`\\b${type}s?\\b`, "i").test(text));
    if (stay) changes.stayType = stay;

    if (other) return { ...onlyChanges(changes), dates: other };

    if (context.asked === "needsTransport") {
      const rest = withoutTransferRoute(changes, Boolean(from));
      if (/^(?:no|nope|not)\b/i.test(text)) return onlyChanges({ ...rest, needsTransport: false });
      const place = from?.[1];
      if (/^(?:yes|yeah|sure)\b/i.test(text) || place) {
        return onlyChanges({ ...rest, needsTransport: true, transportFrom: place });
      }
    }
    // An answer such as "from Rossio" names the start of the airport transfer, not a new trip.
    if (context.asked === "transportFrom" && (from || !view)) {
      const rest = withoutTransferRoute(changes, Boolean(from));
      const alone = Object.keys(rest).length === 0 && !text.endsWith("?");
      if (view) delete rest.stayType;
      return {
        ...onlyChanges({ ...rest, transportFrom: from?.[1] ?? (alone ? text : undefined) }),
        ...(view && { view }),
      };
    }
    if (!view && context.asked && Object.keys(changes).length === 0 && !text.endsWith("?")) {
      const asked = context.asked;
      if (asked === "travellers" || asked === "budget" || asked === "nightlyBudget") {
        if (asked === "travellers" || !namesOtherCurrency(text)) changes[asked] = toNumber(text);
      } else if (asked === "stayArea") {
        changes.stayArea = /\b(?:any|anywhere|don't mind)\b/i.test(text) ? ANYWHERE : text;
      } else if (asked === "origin" || asked === "destination") {
        changes[asked] = text;
      }
    }
    // "Only refundable hotels" is about the list and not about the kind of stay.
    if (view) {
      delete changes.stayType;
      return { ...onlyChanges(changes), view };
    }
    // With no list to choose from, a number is about the things to do.
    const list = context.options.length > 0 ? context.options : (context.experiences ?? []);
    const choice = list.length > 0 ? readPick(text) : null;
    // Date options are in the order of their letters, so the first one is not the cheapest.
    if (choice?.isCheapest && /^Option [A-D]\b/.test(list[0]!)) return onlyChanges(changes);
    // "The second hotel" chooses from the list. It does not change the kind of stay.
    if (choice) delete changes.stayType;
    const pick = choice?.isCheapest ? cheapestOf(list) : (choice?.pick ?? null);
    return { changes, pick, pickKind: choice?.pickKind, watch: null, answer: null };
  }
}

/** "12 to 16 May" becomes "12 May to 16 May". */
const withFullRanges = (text: string): string =>
  text.replace(new RegExp(`\\b(\\d{1,2})(?= ?(?:to|-|–) ?\\d{1,2} ${MONTH})`, "gi"), (_match, day, month) => `${day} ${month}`);

/** What links two options. "12 May, returning 16 May" has two dates and no choice. */
const JOIN = /^(?:\s|,|;|\b(?:or|vs|versus|and|maybe|rather|in|on|the)\b\.?)+$/i;
const CHOICE = /\b(?:or|vs|versus)\b/i;
const COMPARES = /\b(?:better|compare)\b/i;
/** A month without a day. "May" is only one with its capital, because "we may go" is none. */
const WHOLE_MONTH = new RegExp(`(?<!\\d(?:st|nd|rd|th)?(?: of)? )\\b${MONTH}(?:,? (20\\d{2}))?(?! \\d)`, "gi");

/** Understands "is May or June better for Rome?" and "12 May or 9 June?". `rest` is the message without the dates. */
export function readCompare(message: string, today: string): { options: AskedDates[]; rest: string; route: DetailChanges } | null {
  const text = withFullRanges(message);
  const found: { at: number; end: number; option: AskedDates }[] = [];
  const days = [...text.matchAll(DATE)];
  const dates = readAllDates(text, today);
  for (let index = 0; index < days.length; index++) {
    const [day, next] = [days[index]!, days[index + 1]];
    const isRange = next && /^ ?(?:to|until|till|-|–) ?$/i.test(text.slice(day.index + day[0].length, next.index));
    const last = isRange ? next : day;
    found.push({ at: day.index, end: last.index + last[0].length, option: { departOn: dates[index]!, returnOn: isRange ? dates[index + 1]! : null } });
    if (isRange) index++;
  }
  for (const month of text.matchAll(WHOLE_MONTH)) {
    if (month[1] === "may" || found.some(({ at, end }) => month.index >= at && month.index < end)) continue;
    const number = String(MONTHS.indexOf(month[1]!.slice(0, 3).toLowerCase()) + 1).padStart(2, "0");
    const thisYear = Number(today.slice(0, 4));
    const year = month[2] ?? (`${thisYear}-${number}` >= today.slice(0, 7) ? thisYear : thisYear + 1);
    found.push({ at: month.index, end: month.index + month[0].length, option: { month: `${year}-${number}` } });
  }
  if (found.length < 2) return null;
  found.sort((a, b) => a.at - b.at);
  const links = found.slice(1).map(({ at }, index) => text.slice(found[index]!.end, at));
  if (!links.every((link) => JOIN.test(link)) || !(links.some((link) => CHOICE.test(link)) || COMPARES.test(text))) return null;
  const rest = found.toReversed().reduce((left, { at, end }) => `${left.slice(0, at)};${left.slice(end)}`, text);
  const to = new RegExp(`\\b(?:for|in) (?=\\p{Lu})${PLACE}`, "u").exec(rest);
  return { options: found.map(({ option }) => option), rest, route: to ? { destination: to[1] } : {} };
}

const onlyChanges = (changes: DetailChanges): Reading => ({
  changes,
  pick: null,
  watch: null,
  answer: null,
});

function readTravellers(text: string): DetailChanges {
  const people = /\b(\d+|one|two|three|four|five|six|seven|eight|nine) (?:people|persons?|adults?|travell?ers?|of us)\b/i.exec(text);
  return people ? { travellers: toNumber(people[1]!) } : {};
}

// Match a whole-trip request at the start, with room for further details.
const SHIFT = /^(?:please,? )?(?:(?:move|shift|push) (?:the |our |my )?trip |try (?:it )?|(?:what|how) about )(?:(a|an|\d+|one|two|three|four|five|six|seven|eight|nine) )?(day|week)s? (later|earlier)(?=$|[,.!?;]| (?:and|with|for|from|to|please)\b)/i;
const ASKS_TO_COMPARE = /\b(?:also|compare|add|try|what about|how about|look at|check)\b/i;
const NAMES_OPTION = /^(?:(?:ok|okay|yes|please|let's|i'll|i want to|i'd like to)[,.!]? )*(?:(?:go|switch|change|move) (?:back )?(?:to|with|for)|choose|take|pick|select|use|back to)? ?(?:the )?(?:date )?option ([a-d])(?:,? (?:please|thanks|thank you|instead|then|again|now))*[.!]*$/i;

/** Understands "move the trip one week later", "what about 19 to 23 May" and "go back to option A". */
function readDates(text: string, { today, details }: ReadingContext): DateRequest | null {
  const letter = NAMES_OPTION.exec(text.replaceAll("’", "'"))?.[1];
  if (letter) return { action: "choose", letter: letter.toUpperCase() };
  if (!details.departOn || !details.returnOn) return null;
  const dates = readAllDates(text, today);
  const shift = SHIFT.exec(text);
  if (shift && dates.length === 0) {
    const count = !shift[1] || /^an?$/i.test(shift[1]) ? 1 : toNumber(shift[1])!;
    const days = count * (/week/i.test(shift[2]!) ? 7 : 1);
    return { action: "shift", days: /earlier/i.test(shift[3]!) ? -days : days };
  }
  const isNew = dates.length === 2 && (dates[0] !== details.departOn || dates[1] !== details.returnOn);
  if (isNew && ASKS_TO_COMPARE.test(text)) return { action: "add", departOn: dates[0]!, returnOn: dates[1]! };
  return null;
}

const COUNT = "(\\d+|an?|one|two|three|four|five|six|seven|eight|nine)";
/** A name starts with a capital letter, so "add breakfast" is no place. Small words can join two, as in "Rio de Janeiro". */
const NAME = "(\\p{Lu}[\\p{L}'-]*(?:(?: (?:de|di|da|do|dos|del|della|la|las|le|les|los|el|of|the|am|sur|upon)){0,2} \\p{Lu}[\\p{L}'-]*)*)";
const NIGHTS_IN = new RegExp(`,?(?: ?(?:[Aa]nd|[Tt]hen|[Aa]lso))* ?\\b${COUNT} nights? in ${NAME}`, "gu");
const ADD = new RegExp(`^(?:[Pp]lease )?(?:[Aa]dd|[Aa]lso (?:visit|stay in)) ${NAME}(?: for ${COUNT} nights?)?`, "u");
const REMOVE = new RegExp(`^(?:[Pp]lease )?(?:(?:[Aa]ctually|[Oo]k|[Oo]kay),? )?(?:[Ll]et's |[Ww]e can )?(?:[Rr]emove|[Dd]rop|[Ss]kip|[Ff]orget(?: about)?|[Tt]ake(?=.* out\\b)) ${NAME}(?: out\\b)?`, "u");

/** A fallback removal needs a complete command, optionally ending in "please". */
const PLAIN_END = /^(?:,? please)?[.!]*$/i;

/** The place of the trip that a plain sentence such as "let's skip Siena" takes out, or null. */
export function removedStop(text: string, known: string[] = []): StopRequest | null {
  const command = text.trim();
  const [whole = "", name] = REMOVE.exec(command) ?? [];
  return name && PLAIN_END.test(command.slice(whole.length)) && known.some((stop) => samePlace(stop.split(",")[0]!, name)) ? { action: "remove", destination: name } : null;
}

/** Understands "then 2 nights in Florence", "add Siena for 1 night". `rest` is the message without them. */
function readStops(text: string, { details, stops: known = [] }: ReadingContext): { stops: StopRequest[]; rest: string } {
  const none = { stops: [], rest: text };
  const added = ADD.exec(text);
  const count = (word: string | undefined) => (!word ? null : /^an?$/i.test(word) ? 1 : (toNumber(word) ?? null));
  if (added && details.destination) {
    return { stops: [{ action: "set", destination: added[1]!, nights: count(added[2]) }], rest: text.replace(ADD, "") };
  }
  const found = [...text.matchAll(NIGHTS_IN)].map((match) => ({ action: "set" as const, destination: match[2]!, nights: count(match[1]) }));
  const first = details.destination ?? new RegExp(`\\b(?:to|visit) ${NAME}`, "u").exec(text)?.[1];
  // "5 nights in Rome" alone is about the trip itself.
  const stops = first ? found.filter(({ destination }) => known.length > 0 || !samePlace(destination, first)) : [];
  if (stops.length === 0) return none;
  return { stops, rest: text.replace(NIGHTS_IN, "") };
}

const NAMED_PLACE = new RegExp(`\\bin ${NAME}`, "u");
const PART = "(flight|hotel|apartment|hostel|stay|place to stay|room)s?";
const CHEAPER = new RegExp(`\\b(?:cheaper|less expensive) ${PART}\\b|\\b(?:find|get|show)\\b.*\\b(?:cheaper|less expensive)\\b(?: ${PART}\\b)?`, "i");
const CHANGE = new RegExp(`\\b(?:change|swap|replace|switch)\\s+(?:the |my |our )?${PART}\\b(?! to\\b)|\\b(?:another|a different|other) ${PART}\\b`, "i");
const ABOUT = new RegExp("^(?:and )?(?:what|how) about (?:the )?(?:(first|second|third|fourth|fifth)(?: (?:one|option|flight|hotel|stay))?|(?:option|number) (\\d))[?.!]*$|^tell me (?:more )?about (?:the )?(?:(first|second|third|fourth|fifth)(?: \\w+)?|(?:option|number) (\\d))[?.!]*$", "i");
/** With case, because Tours is a city too. */
const FIND = /\b(?:[Tt]hings to do|[Ww]hat can (?:we|I) do|[Aa]ctivities|[Ee]xperiences|tours)\b/;
const COSTS = /\b(?:how much (?:is|does|will) (?:it|the trip|my trip|everything|the whole trip)\b.*|(?:recalculate|add up|what are|what is|what's) (?:the |my |our )?(?:trip |total )?(?:costs?|total|price))\b/i;

/** Understands "find a cheaper flight", "change the hotel", "what about the second option?" and "add the food tasting". */
function readRequest(text: string, { experiences = [], added = [], chosen = [], options }: ReadingContext): TripRequest | null {
  const about = ABOUT.exec(text);
  if (about) {
    const word = about[1] ?? about[3];
    return { action: "about", number: word ? ORDINALS.indexOf(word.toLowerCase()) + 1 : Number(about[2] ?? about[4]) };
  }
  const edit = /^(?:please )?(add|remove|drop) (?:the )?(?:(?:experience|activity|tour|number) (\d+)|(.+?))[.!]*$/i.exec(text);
  if (edit) {
    const isAdd = edit[1]!.toLowerCase() === "add";
    const list = isAdd ? experiences : added;
    if (list.length > 0 && edit[2]) return { action: isAdd ? "add-experience" : "remove-experience", number: Number(edit[2]) };
    const name = edit[3] ?? "";
    if (name.length > 3 && list.some((one) => simple(one).includes(simple(name)))) return { action: isAdd ? "add-experience" : "remove-experience", name };
  }
  // Before there is a choice, such words describe what to look for.
  if (chosen.length === 0 && options.length === 0) return null;
  const name = NAMED_PLACE.exec(text)?.[1];
  const place = name ? { name } : {};
  for (const [action, pattern] of [["cheaper", CHEAPER], ["change", CHANGE]] as const) {
    const match = pattern.exec(text);
    if (!match) continue;
    const named = match[1] ?? match[2];
    return { action, ...(named && { part: /flight/i.test(named) ? "flight" : "stay" }), ...place };
  }
  if (COSTS.test(text)) return { action: "costs" };
  return FIND.test(text) ? { action: "find-experiences", ...place } : null;
}

const SORTS: [RegExp, string][] = [
  [/\bfastest|shortest|quickest|by (?:duration|time)\b/i, "fastest"],
  [/\brecommended|best value\b/i, "recommended"],
  [/\b(?:best|highest|top)[- ]rated|by (?:rating|reviews)\b/i, "rating"],
  [/\bcheapest|by price\b/i, "cheapest"],
];
const FILTERS: [RegExp, string][] = [
  [/\b(?:direct|non-?stop)\b/i, "direct"],
  [/\b(?:bags?|luggage|baggage)\b/i, "bag"],
  [/\b(?:refundable|free cancellation)\b/i, "refundable"],
  [/\bbreakfast\b/i, "breakfast"],
];

function namedViewList(text: string): ViewRequest["list"] {
  const flight = /\bflights?\b/i.exec(text);
  const stay = STAY.exec(text);
  return flight && (!stay || flight.index < stay.index) ? "flights" : stay ? "stays" : undefined;
}

const CLEAR_FILTERS = /\b(?:please,?\s+)?(?:clear|remove) (?:the |all )?filters?\b/i;

/** Understands "show the fastest first", "only direct flights with a bag" and "show all flights". */
function readView(text: string): ViewRequest | null {
  const action = /\b(?:sort|order|show|list|clear|remove)\b/i.exec(text);
  // "Show the cheapest hotels after my flight" names hotels as the thing to show.
  const target = text.slice(action?.index ?? 0).split(/\b(?:after|before|once|when)\b/i, 1)[0]!;
  // A bare heading like "Flights:" can name the list when the action omits it.
  const heading = action && /^(?:the\s+)?(\p{L}+)\s*[:,–-]?\s*$/iu.exec(text.slice(0, action.index));
  const named = namedViewList(target) ?? (heading ? namedViewList(heading[1]!) : undefined);
  const list = named ? { list: named } : {};
  if (/\bshow (?:me )?(?:all|every)\b/i.test(text) || CLEAR_FILTERS.test(text)) return { ...list, all: true };
  const sort = /\b(?:sort|order|show|list)\b|\bfirst[.!?]?$/i.test(text) ? SORTS.find(([words]) => words.test(text))?.[1] : undefined;
  const only = /\b(?:only|just)\b/i.test(text) ? FILTERS.filter(([words]) => words.test(text)).map(([, filter]) => filter) : [];
  if (!sort && only.length === 0) return null;
  return { ...list, ...(sort && { sort }), ...(only.length > 0 && { only }) };
}

/** The number of the option with the lowest price. Each line starts with its name and price. */
function cheapestOf(options: string[]): number {
  const prices = options.map((option) => toNumber(/€([\d.,]*\d)/.exec(option)?.[1] ?? "") ?? Infinity);
  return prices.indexOf(Math.min(...prices)) + 1;
}

const FORM_REQUEST =
  "(?:please,? )?(?:(?:i (?:want|need|would like) to|i['’]d (?:like to|rather)|let me|can i|could i|can you|could you) )?" +
  "(?:(?:fill(?: in| out)?|enter|type|put(?: in)?) (?:the |my |our |a )?(?:trip details|details|fields|form|it(?: in)?)(?: (?:manually|by hand|myself|ourselves|in (?:a|the) form))?|" +
  "(?:show(?: me)?|open|give me|use|want|need|see) (?:a|the) (?:trip )?form|do it (?:manually|by hand|myself|ourselves))(?:,? please)?";
const FORM_JOIN = "(?:[.?!,;]\\s+(?:(?:and|but)\\s+)?|\\s+(?:and|but)\\s+)";
const FORM_ONLY = new RegExp(`^${FORM_REQUEST}[.?!]*$`, "i");
const FORM_FIRST = new RegExp(`^${FORM_REQUEST}${FORM_JOIN}`, "i");
const FORM_CLAUSE = new RegExp(`^${FORM_REQUEST}${FORM_JOIN}|${FORM_JOIN}${FORM_REQUEST}[.?!]*$`, "i");

/** The shortcut is only for messages that ask for the form and give no trip details. */
export function asksForForm(text: string): boolean {
  let rest = text.trim();
  // One request at a time. A single pattern for all of them would take endless on a crafted message.
  while (!FORM_ONLY.test(rest)) {
    const next = rest.replace(FORM_FIRST, "");
    if (next === rest) return false;
    rest = next;
  }
  return true;
}

const ASKS_TO_WATCH = /\b(?:check|watch|monitor|track|tell|let me know|notify|alert|warn|drops?|falls?)\b/i;
const FLIGHT_PRICE = /\b(?:flights?|fares?|tickets?|prices?|it)\b/i;
const STAY = /\b(?:hotels?|apartments?|hostels?|stays?|rooms?|nights?|nightly)\b/i;
/** The amount with the words around it, which can name a currency. */
const TARGET = /\b(?:below|under)\s+\p{L}{0,3}\p{Sc}?\s?(\d[\d.,]*)(?:\s?\p{Sc}|(?:\s\p{L}+){1,2})?/iu;

/** Understands "check every day at 8:00 and tell me if flights drop below €200". */
function readWatch(text: string): Pick<Reading, "watch" | "answer"> | null {
  const every = /\b(?:every|each) (day|week)\b|\b(daily|weekly)\b/i.exec(text);
  const target = TARGET.exec(text);
  if (!every || !target || !ASKS_TO_WATCH.test(text) || !FLIGHT_PRICE.test(text)) return null;
  // "A hotel with weekly cleaning, tell me if it is under €150" is about the stay.
  if (STAY.test(text) && !/\b(?:flights?|fares?)\b/i.test(text)) return null;
  if (namesOtherCurrency(target[0])) return { watch: null, answer: "I can only watch prices in euros." };
  const time = /\bat (\d{1,2})(?::(\d{2}))?\b/i.exec(text);
  return {
    watch: {
      target: toNumber(target[1]!)!,
      every: /week/i.test(every[0]) ? "week" : "day",
      time: time ? `${time[1]!.padStart(2, "0")}:${time[2] ?? "00"}` : "08:00",
    },
    answer: null,
  };
}

/** Drops places that describe the way to the airport, and keeps a real change of route. */
function withoutTransferRoute(changes: DetailChanges, startsTransfer: boolean): DetailChanges {
  const { origin, destination, ...rest } = changes;
  if (typeof destination !== "string" || /\bairport\b/i.test(destination)) return rest;
  return startsTransfer || origin === undefined ? { ...rest, destination } : { ...rest, origin, destination };
}

/**
 * An amount before or after the sign. In "2027 €900" the sign belongs to the
 * number after it, and in "900 € 2 people" to the one before it. A match never
 * starts inside a number, so what is left of a year is not an amount.
 */
const AMOUNT = /€\s?(\d[\d.,]*)|(?<!\d[.,]?)(?!20[2-4]\d\s?€\s?\d)(\d+(?:[.,]\d+)*)\s?(?:€(?!\d)|eur\b|euros?\b)/gi;
const QUALIFIER = /\b(?:(per night|\/ ?night|a night|each night|nightly)|in total|total|overall|altogether|in all|whole trip)\b/i;

/** Reads each amount with the words next to it, such as "€900 in total and €120 per night". */
function readBudgets(text: string, asked: "budget" | "nightlyBudget"): DetailChanges {
  const found: DetailChanges = {};
  const unqualified: (number | undefined)[] = [];
  for (const clause of text.split(/[,;](?!\d)|\b(?:and|but|with)\b/i)) {
    const amounts = [...clause.matchAll(AMOUNT)];
    amounts.forEach((amount, index) => {
      const value = toNumber(amount[1] ?? amount[2]!);
      const qualifier = QUALIFIER.exec(clause.slice(index === 0 ? 0 : amount.index, amounts[index + 1]?.index));
      if (qualifier) found[qualifier[1] ? "nightlyBudget" : "budget"] = value;
      else unqualified.push(value);
    });
  }
  // What was asked only decides about amounts that the message leaves open.
  const [open] = unqualified;
  if (open !== undefined) {
    const other = asked === "budget" ? "nightlyBudget" : "budget";
    if (found[asked] === undefined) found[asked] = open;
    else found[other] ??= open;
  }
  return found;
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth"];
const KINDS = "(?:flight|stay|hotel|apartment|hostel)";
/** The whole message must be a choice. A question or a refusal can mention an option too. */
const PICK = new RegExp(
  "^(?:(?:ok|okay|yes|great|please)[,.!]? )*" +
    "(?:(?:i'll|i will|let's|i'd like to|i want to) )?(?:(?:take|have|choose|pick|select|go (?:with|for)|i'd like|i would like|i want|i prefer) )?" +
    `(?:the )?(?:(cheapest|${ORDINALS.join("|")})(?: (?:one|option|${KINDS}))?|(?:(?:option|number|${KINDS}) ?)?(\\d))` +
    "(?:,? (?:please|thanks|thank you))?[.!]?$",
  "i",
);

function readPick(text: string): (Pick<Reading, "pick" | "pickKind"> & { isCheapest?: boolean }) | null {
  const match = PICK.exec(text.replaceAll("’", "'").replace(/\s+/g, " "));
  if (!match) return null;
  const kind = new RegExp(`\\b${KINDS}`, "i").exec(text)?.[0].toLowerCase();
  const pickKind = kind ? (kind === "flight" ? "flight" : "stay") : null;
  if (match[2]) return { pick: Number(match[2]), pickKind };
  const word = match[1]!.toLowerCase();
  return { pick: word === "cheapest" ? 1 : ORDINALS.indexOf(word) + 1, pickKind, isCheapest: word === "cheapest" };
}

function toNumber(text: string): number | undefined {
  const word = NUMBER_WORDS.indexOf(text.toLowerCase());
  if (word >= 0) return word + 1;
  const digits = /\d[\d.,]*/.exec(text)?.[0].replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".");
  return digits ? Number.parseFloat(digits) : undefined;
}

/** In "28 May to 3 June 2028", the year is about both dates. */
function readAllDates(text: string, today: string): string[] {
  const matches = [...text.matchAll(DATE)];
  const dates = matches.map((match) => toIsoDate(match, today));
  return dates.map((date, index) => {
    const [match, next, end] = [matches[index]!, matches[index + 1], dates[index + 1]];
    const hasYear = (one: RegExpExecArray) => Boolean(one[1] ?? one[4] ?? one[7]);
    if (!next || !end || hasYear(match) || !hasYear(next)) return date;
    if (!/^ ?(?:to|until|till|-|–) ?$/i.test(text.slice(match.index + match[0].length, next.index))) return date;
    const year = Number(end.slice(0, 4));
    return `${date.slice(5) <= end.slice(5) ? year : year - 1}${date.slice(4)}`;
  });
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
