import { type CityMatch, choiceAirportCode, choiceName, cityOf, FILLERS, simple, withoutChoiceAirportCode } from "./cities";
import { kmBetween, type Point } from "./geo";
import type { Photo } from "./place";
import { UnclearPlaceError } from "../providers/errors";

/** Something to see near a place. */
export interface Sight {
  name: string;
  /** What it is, in a few words. */
  text: string | null;
  photo: Photo | null;
}

/** A place with an airport that the user can choose. */
export interface PlaceOption {
  /** What the trip stores, such as "Praia, Cape Verde". Flights and stays can both be searched with it. */
  name: string;
  city: string;
  /** What travellers call it, when that is something else: Espargos is on Sal. */
  known: string | null;
  code: string;
  airport: string;
  at: Point | null;
  /** How far it is from the place that the user named, when that one is known. */
  km: number | null;
  about: string | null;
  /** The page of the travel guide that `about` comes from. */
  guide: string | null;
  sights: Sight[];
}

/** Why a name is not one clear place to fly to. */
export type PlaceProblem =
  /** It is a country with several airports. */
  | "country"
  /** It is known, but has no airport. The options are the nearest ones. */
  | "near"
  /** It is a region or a group of islands. The options are in it or close to it. */
  | "area"
  /** Several places have this name. */
  | "name"
  /** None has this name, but some have a similar one. */
  | "similar"
  /** Nothing is known about it. */
  | "unknown";

export interface PlaceChoices {
  problem: PlaceProblem;
  /** Where the named place is, when it has no airport. */
  at: Point | null;
  options: PlaceOption[];
}

/** A place of the trip that the user has to choose before anything is searched. */
export interface PlaceQuestion extends PlaceChoices {
  id: string;
  field: "origin" | "destination";
  /** What the user called it. */
  place: string;
  /** True while texts and photos are on their way. */
  loading: boolean;
}

export const MAX_PLACES = 8;

/** One option for each city, in the order of the provider. `only` has the names that count. */
export function placeOptions(matches: CityMatch[], from: Point | null = null, only: string[] | null = null): PlaceOption[] {
  const options = new Map<string, PlaceOption>();
  const names = new Map(matches.map((match) => [match, choiceName(match, matches)]));
  for (const [match, name] of names) {
    if (!name || options.has(name) || (only && !only.includes(name))) continue;
    const same = matches.filter((other) => !other.isCity && names.get(other) === name);
    const at = match.at ?? same.find((other) => other.at)?.at ?? null;
    options.set(name, {
      name,
      city: cityOf(match.city),
      known: null,
      code: match.code,
      airport: same.length > 1 ? `${same.length} airports` : (same[0] ?? match).name,
      at,
      km: from && at ? Math.round(kmBetween(from, at)) : null,
      about: null,
      guide: null,
      sights: [],
    });
  }
  const all = [...options.values()];
  return (from ? all.toSorted((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity)) : all).slice(0, MAX_PLACES);
}

/** What the user sees and hears. Two airports of one island need their codes to tell them apart. */
export function placeLabel({ name, city, known }: Pick<PlaceOption, "name" | "city" | "known">): string {
  const note = choiceAirportCode(name) ?? known;
  return note ? `${city} (${note})` : city;
}

/** As many as someone can remember from a call. */
const MAX_NAMED = 5;
const list = (names: string[], type: "conjunction" | "disjunction") =>
  new Intl.ListFormat("en", { type }).format(names.length > MAX_NAMED + 1 ? [...names.slice(0, MAX_NAMED), `${names.length - MAX_NAMED} more on the map`] : names);

/** Says why there is a choice, and what it is. It also has to work in a call, where nobody sees the cards. */
export function askForPlace({ problem, field, place, options }: Pick<PlaceQuestion, "problem" | "field" | "place" | "options">): string {
  const which = field === "destination" ? "Where would you like to go?" : "Where would you like to leave from?";
  switch (problem) {
    case "country":
      return `${place} is a country, so I need one of its airports: ${list(options.map(placeLabel), "disjunction")}. ${which}`;
    case "area":
      return `I need an airport for ${place}. In or near it: ${list(options.map(placeLabel), "conjunction")}. ${which}`;
    case "near":
      return `I found no airport for ${place}. The nearest ${options.length > 1 ? "are" : "is"} ${list(options.map((option) => `${placeLabel(option)}${option.km === null ? "" : ` (${option.km} km)`}`), "conjunction")}. ${which}`;
    case "name":
    case "similar":
      return new UnclearPlaceError(place, options.map(({ name }) => name), problem === "name").message;
    case "unknown":
      return `I couldn't find “${place}”, or an airport near it. Try a nearby city, by its English name, or the code of an airport.`;
  }
}

/** What to say once one is chosen. */
export function describeChoice({ problem, field, place }: Pick<PlaceQuestion, "problem" | "field" | "place">, option: PlaceOption): string {
  if (field === "origin") return `You leave from ${option.name}.`;
  const going = `Your trip now goes to ${option.name}.`;
  // The stays follow the airport, which is not what someone who named a town wants.
  return problem === "near" ? `${going} To sleep in ${place} too, say for example “2 nights in ${place}”.` : going;
}

/**
 * Where to look for stays. The hotels of Sal are not in Espargos, where its airport is, and "Tenerife (TFS)" is only a
 * name for flights. Airports with one city name far apart, as in two states, keep their codes.
 */
export function stayTown({ problem }: Pick<PlaceQuestion, "problem">, { name, city, known }: PlaceOption): string {
  const isClose = problem === "area" || problem === "near";
  return known || (isClose && choiceAirportCode(name)) ? `${known ?? city}, ${countryIn(name)}` : name;
}

/** A grouped option displays an airport count in place of an airport name. */
const airportName = (airport: string): string | null => /^\d+ airports$/.test(airport) ? null : airport;

/** The option with this name, or null when none or several have it. */
export function placeNamed(text: string, options: PlaceOption[]): PlaceOption | null {
  const said = simple(text);
  if (!said) return null;
  const isNamed = (test: (option: PlaceOption) => boolean) => {
    const found = options.filter(test);
    return found.length === 1 ? found[0]! : null;
  };
  return (
    options.find(({ name }) => simple(name) === said) ??
    isNamed(({ name, city, known, code, airport }) =>
      [city, known, code, airportName(airport), known && `${city} ${known}`, known && `${known}, ${countryIn(name)}`, withoutChoiceAirportCode(name), choiceAirportCode(name)].some((one) => one && simple(one) === said),
    )
  );
}

/** Whether a message has one of the names of this option in it. */
export function mentionsPlace(message: string, { city, known, code, airport }: Pick<PlaceOption, "city" | "known" | "code" | "airport">): boolean {
  const said = ` ${simple(message)} `;
  if ([city, known, airportName(airport)].some((name) => name && said.includes(` ${simple(name)} `))) return true;
  if (simple(message) === simple(code)) return true;
  // A code such as CAN can also be an ordinary word in a longer reply.
  const references = message.matchAll(/\(\s*([a-z]{3})\s*\)|\b(?:airport code|iata(?: code)?)\s*:\s*([a-z]{3})\b/gi);
  return [...references].some(([, bracketed, labeled]) => (bracketed ?? labeled)?.toUpperCase() === code);
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight"];
const NUMBERED = new RegExp(`^(?:the )?(?:(?:(?:number|option) )?(\\d|${NUMBERS.join("|")})|(\\d)(?:st|nd|rd|th)(?: one)?|(${ORDINALS.join("|")})(?: one)?)$`);

/** What says that the answer is about the other end of the trip: "from Porto" is no destination. */
const OTHER_END = { destination: /\b(?:from|leave|leaving|depart|departing|start|starting)\b/, origin: /^to\b|\b(?:go|going|fly|flying|travel|travelling|heading) to\b/ };

/** The option that a short answer chooses, by its name or its number. Anything more needs the LLM. */
export function chosenPlace(answer: string, options: PlaceOption[], field: PlaceQuestion["field"]): { option: PlaceOption; isNumber: boolean } | null {
  if (answer.includes("?") || OTHER_END[field].test(simple(answer))) return null;
  const named = (text: string) => {
    const option = placeNamed(text, options);
    return option && { option, isNumber: false };
  };
  const words = simple(answer).split(" ");
  const bare = simple(answer).replace(/^(?:ok |okay |yes )?/, "").replace(/ please$/, "");
  const match = NUMBERED.exec(bare);
  if (match) {
    const [, number, short, ordinal] = match;
    const index = ordinal ? ORDINALS.indexOf(ordinal) : NUMBERS.includes(number ?? "") ? NUMBERS.indexOf(number!) : Number(number ?? short) - 1;
    const option = options[index];
    return option ? { option, isNumber: true } : null;
  }
  const direct = named(answer);
  if (direct) return direct;
  // "I'd like to go to Sal, please", but not the start of "La Palma".
  while (words.length > 1 && (FILLERS.has(words[0]!) || ["d", "ll", "fly", "take", "choose", "island", "leave", "from"].includes(words[0]!))) {
    words.shift();
    const found = named(words.join(" "));
    if (found) return found;
  }
  while (words.length > 1 && (FILLERS.has(words.at(-1)!) || words.at(-1) === "island")) {
    words.pop();
    const found = named(words.join(" "));
    if (found) return found;
  }
  return null;
}

/** A page of the travel guide, or of an encyclopedia, about somewhere. */
export interface GuidePage {
  title: string;
  at: Point;
}

/** "Boa Vista" for "Boa Vista (Cape Verde)". */
export const withoutNote = (title: string): string => title.replace(/\s*\([^)]*\)$/, "");

/** The page about the place of an airport: the one with its name, or else the nearest. Airports are often in a village that no guide has. */
export function pageFor({ city, at, name }: Pick<PlaceOption, "city" | "at" | "name">, pages: GuidePage[]): { page: GuidePage; isNamed: boolean } | null {
  if (!at) return null;
  const near = pages
    .map((page) => ({ page, km: kmBetween(at, page.at) }))
    .filter(({ page }) => !/\bairport\b/i.test(page.title) && simple(page.title) !== simple(countryIn(name)))
    .toSorted((a, b) => a.km - b.km);
  const named = near.find(({ page, km }) => km < 80 && simple(withoutNote(page.title)) === simple(city));
  if (named) return { page: named.page, isNamed: true };
  return near[0] && near[0].km < 20 ? { page: near[0].page, isNamed: false } : null;
}

const countryIn = (name: string): string => name.slice(name.lastIndexOf(",") + 1).trim();

const HIGHLIGHT = /\b(?:bay|beach|lighthouse|peak|volcano|crater|island|islet|park|garden|museum|church|cathedral|basilica|chapel|monastery|fort|fortress|castle|palace|tower|temple|mosque|synagogue|shrine|bridge|lake|lagoon|waterfall|cave|canyon|valley|ruins?|archaeological|aquarium|zoo|theatre|theater|opera|gallery|market|cultural centre|viewpoint|reef|dunes?|historic)\b/i;
const WORTH_SEEING = /\b(?:mountain|hill|monument|square|plaza|harbou?r|building|street)\b/i;
const A_PLACE = /\b(?:settlement|village|town|city|neighbou?rhood|quarter)\b/i;
const NOT_A_SIGHT = /\b(?:airport|air base|airline|stadium|diocese|school|university|college|hospital|station|railway|company|embassy|battle|election|disaster|attack|accident|crash|murder|football|club|prison|cemetery|road|motorway|municipality|district|province|parish|bank|hotel|language|newspaper|ministry|court|agency|organi[sz]ation|association|union|war|siege|massacre|shooting|fire|earthquake|flood)\b/i;

/** How much a page is about something to see. Zero when it isn't. */
export function sightScore({ title, description }: { title: string; description?: string | null }): number {
  const text = `${title} ${description ?? ""}`;
  // "Castle in Lisbon District" is a castle, so what it is comes first.
  const kind = (description ?? "").split(/\b(?:in|on|of|near|at)\b/)[0]!;
  if (NOT_A_SIGHT.test(kind) || NOT_A_SIGHT.test(title)) return 0;
  if (HIGHLIGHT.test(kind)) return 4;
  if (WORTH_SEEING.test(kind)) return 3;
  if (HIGHLIGHT.test(text) || WORTH_SEEING.test(text)) return 2;
  return A_PLACE.test(kind) ? 1 : 0;
}

/** Whether the short description of a page is about something larger than a town. */
export const isArea = (description: string): boolean =>
  /\b(?:islands?|archipelago|region|province|state|county|peninsula|coast|mountain range|mountains|valley|national park)\b/i.test(description.split(/\b(?:in|of|off|near|on)\b/)[0]!);

const HATNOTE = /^(?:this (?:page|article) |for (?:the |other |an? )|see also|not to be confused|.{0,80} redirects here)/i;
const MAX_ABOUT = 240;

/** The first sentences of a page, without the notes that lead to other pages. */
export function firstSentences(text: string): string | null {
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line && !HATNOTE.test(line));
  const first = lines[0]?.replace(/\s+/g, " ").replace(/ (?=[.,;])/g, "");
  if (!first) return null;
  let short = "";
  for (const { segment } of new Intl.Segmenter("en", { granularity: "sentence" }).segment(first)) {
    if (short && short.length + segment.trimEnd().length > MAX_ABOUT) break;
    short += segment;
  }
  short = short.trim();
  return short.length > MAX_ABOUT ? `${short.slice(0, short.lastIndexOf(" ", MAX_ABOUT))}…` : short;
}
