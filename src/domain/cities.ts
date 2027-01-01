import { countryName } from "./format";
import type { Point } from "./geo";

/** An airport, or a city with several, as the flight provider lists it. */
export interface CityMatch {
  code: string;
  /** The code of the country, or null when the provider doesn't say. */
  country: string | null;
  /** The city, also for an airport. */
  city: string;
  /** What the airport itself is called. */
  name: string;
  /** Covers all airports of a city. Only large cities have one. */
  isCity: boolean;
  /** Where the airport is. A city has none of its own. */
  at?: Point | null;
}

/** What people and providers write instead of the full name. */
const ALIASES: Record<string, string[]> = {
  GB: ["uk", "great britain", "england", "scotland", "wales", "northern ireland"],
  US: ["usa", "us", "united states of america", "america"],
  AE: ["uae"],
  CV: ["cabo verde"],
  CZ: ["czech republic"],
  NL: ["holland", "the netherlands"],
  TR: ["turkey"],
};
const LETTERS: Record<string, string> = { ł: "l", ø: "o", ı: "i", ß: "ss", đ: "d", æ: "ae" };

/** Only lower-case letters and digits with single spaces, so that "Málaga" and "malaga" are the same. */
export const simple = (text: string): string =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}|['’.]/gu, "")
    .replace(/[łøıßđæ]/g, (letter) => LETTERS[letter]!)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const countryNames = (country: string): string[] => [countryName(country), ...(ALIASES[country] ?? [])].map(simple);

/** Whether this is a name of the country. */
export const isCountry = (name: string, country: string): boolean => countryNames(country).includes(simple(name));

/** Whether an address or a place ends with this country: "Florence, Italy", or "London, UK". */
export const endsWithCountry = (text: string, country: string): boolean =>
  countryNames(country).some((name) => ` ${simple(text)}`.endsWith(` ${name}`));

/** "Florence" for "Florence, Italy". */
export const cityOf = (place: string): string => place.split(",")[0]!.trim();

const AIRPORT_SUFFIX = /\s*\(([A-Z]{3})\)\s*$/;

/** A choice that must be distinguished from another airport by its code. */
export const choiceAirportCode = (choice: string): string | undefined => AIRPORT_SUFFIX.exec(cityOf(choice))?.[1];

/** The city and country on a choice, without its airport code. */
export function withoutChoiceAirportCode(choice: string): string {
  const [city, ...qualifiers] = choice.split(",");
  return [city!.replace(AIRPORT_SUFFIX, ""), ...qualifiers].join(",");
}

/** Adds the country, unless the place already has it. */
export const withCountry = (place: string, country: string): string =>
  endsWithCountry(place, country) ? place : `${place}, ${countryName(country)}`;

/** The country with this name. Intl has no region list API, so this checks the names it knows for two-letter region codes. */
export function countryCode(place: string): string | null {
  const name = simple(place);
  const regions = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const first of letters) {
    for (const second of letters) {
      const region = regions.of(first + second);
      if (region && simple(region) === name) return first + second;
    }
  }
  return Object.entries(ALIASES).find(([, aliases]) => aliases.includes(name))?.[0] ?? null;
}
const isCountryName = (name: string): boolean => countryCode(name) !== null;

/** One letter added, left out or changed, as between Lisboa and Lisbon. */
function isNearly(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  const [restA, restB] = [a.slice(start), b.slice(start)];
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1);
}

const hasWords = (text: string, words: string): boolean => {
  const all = new Set(text.split(" "));
  return words.split(" ").every((word) => all.has(word));
};

export type FoundCity =
  | { status: "found"; match: CityMatch }
  /** `isShared` when several places have this name. Otherwise none has it, and the choices are only similar. */
  | { status: "unsure"; isShared: boolean; choices: string[] }
  | { status: "none" };

const MAX_CHOICES = 3;

/**
 * Picks the place that a name means. The provider's first answer is often a
 * small airport elsewhere, such as Florence in South Carolina, or only looks
 * similar. So the user is asked unless one country is left.
 */
export function findCity(name: string, matches: CityMatch[]): FoundCity {
  const parts = name.split(",");
  const qualifier = parts.length > 1 ? simple(parts.at(-1)!) : null;
  const inCountry = matches.filter(({ country }) => country && (
    qualifier === null
      ? endsWithCountry(name, country) && simple(name) !== simple(countryName(country))
      : countryNames(country).includes(qualifier)
  ));
  const code = choiceAirportCode(name);
  if (code && qualifier !== null) {
    const match = inCountry.find((candidate) => candidate.code === code);
    return match ? { status: "found", match } : { status: "none" };
  }
  const open = inCountry.length > 0 ? inCountry : matches;
  const wanted = simple(name);
  const names = [wanted, simple(cityOf(name))];
  const country = inCountry[0]?.country;
  for (const ending of country ? countryNames(country) : []) {
    if (wanted.endsWith(` ${ending}`)) names.push(wanted.slice(0, -ending.length - 1));
  }
  // A country can narrow the matches, but it cannot verify a region such as Maine.
  const unverifiedQualifier = qualifier !== null && (inCountry.length === 0 || parts.length > 2);

  const tests: ((match: CityMatch) => boolean)[] = [
    ({ code, city }) => names.some((one) => one === simple(city) || one === code.toLowerCase()),
    ({ city }) => names.some((one) => isNearly(one, simple(city))),
    // "London Heathrow" is that airport, and not all of London.
    ({ code, city, name: airport }) => names.some((one) => hasWords(simple(`${city} ${airport} ${code}`), one)),
    ({ city }) => names.some((one) => hasWords(one, simple(city))),
  ];
  for (const [index, test] of tests.entries()) {
    const fits = open.filter(test);
    if (fits.length === 0) continue;
    const main = fits.find((match) => match.isCity && !differentRegions(sameName(match, fits)));
    // "New York City" is New York, but nothing says where the "London" in "London Ontario" is.
    const isPartial = index === tests.length - 1 && !fits.some(({ city }) => names.some((one) => simple(`${city} city`) === one));
    if (unverifiedQualifier || isPartial) {
      return clarify(fits.filter((match) => isOnlyOne(match, open)), false, matches);
    }
    // Lisboa is Lisbon when nothing else was found. But Grenada and Granada are two places.
    if (index === 1 && (new Set(open.map(({ country }) => country)).size > 1 || names.some(isCountryName))) {
      return clarify(fits, false, matches);
    }
    if (main || (new Set(fits.map(({ country }) => country)).size === 1 && fits.every((match) => isOnlyOne(match, fits)))) {
      return { status: "found", match: main ?? fits[0]! };
    }
    return clarify(fits, true, matches);
  }
  // Duffel answers "Crete" with Kalamazoo. Only names that start alike are worth a question.
  return clarify(open.filter(({ city }) => simple(city).slice(0, 3) === wanted.slice(0, 3)), false, matches);
}

/** Oregon and Maine both have a Portland, and "Portland, United States" would not tell them apart. A region in the name doesn't help, because `choiceName` leaves it out. */
const sameName = ({ city, country }: CityMatch, all: CityMatch[]): CityMatch[] =>
  all.filter((other) => simple(cityOf(other.city)) === simple(cityOf(city)) && other.country === country);

const differentRegions = (same: CityMatch[]): boolean => new Set(same.map(({ city }) => simple(city))).size > 1;

const isOnlyOne = (match: CityMatch, all: CityMatch[]): boolean => {
  const same = sameName(match, all);
  return new Set(same.map(({ code }) => code)).size === 1 || (!differentRegions(same) && same.some(({ isCity }) => isCity));
};

/** What to call a place among others, as "City, Country". "Alajero, La Gomera Island" is only Alajero, because a part between the two reads as a region. Null when nobody says in which country it is. */
export const choiceName = (match: CityMatch, all: CityMatch[]): string | null =>
  match.country && withCountry(isOnlyOne(match, all) ? cityOf(match.city) : `${cityOf(match.city)} (${match.code})`, match.country);

/** A question with these choices, or nothing found when there is none to offer. */
function clarify(matches: CityMatch[], isShared: boolean, all: CityMatch[]): FoundCity {
  const choices = [...new Set(matches.flatMap((match) => choiceName(match, all) ?? []))].slice(0, MAX_CHOICES);
  return choices.length > 0 ? { status: "unsure", isShared, choices } : { status: "none" };
}

const choiceCountry = (choice: string): string => simple(choice.slice(choice.lastIndexOf(",") + 1));
const countryAliases = (land: string): string[] =>
  Object.entries(ALIASES).find(([country]) => simple(countryName(country)) === land)?.[1] ?? [];

/** Whether an extracted value names only the country of a choice. */
export function isChoiceCountry(value: string, choice: string): boolean {
  const land = choiceCountry(choice);
  const name = simple(value);
  return name === land || countryAliases(land).includes(name);
}

/** Words that can stand around an answer without changing it. */
export const FILLERS = new Set("a am an and actually city definitely for go going i id im in is it its let like lets mean meant of ok okay one please sorry thanks that the to us want would yes".split(" "));

// "Let us go" is not the United States.
const mentionsUS = (answer: string): boolean => /\b(?:US|U\.S\.)(?![\p{L}\p{N}_])/u.test(answer);

/** Whether the reply names just this choice's country, with optional filler words. */
export function isCountryReply(answer: string, choice: string): boolean {
  if (answer.includes("?")) return false;
  const said = ` ${simple(answer)} `;
  const land = choiceCountry(choice);
  return [land, ...countryAliases(land)].some((name) => {
    const phrase = ` ${name} `;
    if (!said.includes(phrase) || (name === "us" && !mentionsUS(answer))) return false;
    return said.replace(phrase, " ").trim().split(" ").every((word) => !word || FILLERS.has(word));
  });
}

/** The one choice that an answer names, such as "Italy" or "the one in the UK". Anything more, as in "Is Italy warm?", is no answer. */
export function chosenCity(answer: string, choices: string[]): string | null {
  const said = ` ${simple(answer)} `;
  const isSaid = (name: string) => said.includes(` ${name} `);
  const saysUS = mentionsUS(answer);
  const airports = choices.filter((choice) => {
    const code = choiceAirportCode(choice);
    return code && isSaid(code.toLowerCase());
  });
  const named = airports.length ? airports : choices.filter((choice) => {
    if (choiceAirportCode(choice)) return false;
    const land = choiceCountry(choice);
    return isSaid(land) || countryAliases(land).some((alias) => alias === "us" ? saysUS : isSaid(alias));
  });
  const [choice] = named;
  if (!choice || named.length > 1 || answer.includes("?")) return null;
  const land = choiceCountry(choice);
  const expected = new Set([...FILLERS, ...[cityOf(choice), land, ...countryAliases(land)].flatMap((name) => simple(name).split(" "))]);
  return simple(answer).split(" ").every((word) => expected.has(word)) ? choice : null;
}
