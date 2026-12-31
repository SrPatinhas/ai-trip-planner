import { countryName } from "./format";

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
}

/** What people and providers write instead of the full name. */
const ALIASES: Record<string, string[]> = {
  GB: ["uk", "great britain", "england", "scotland", "wales", "northern ireland"],
  US: ["usa", "us", "united states of america", "america"],
  AE: ["uae"],
  CZ: ["czech republic"],
  NL: ["holland", "the netherlands"],
  TR: ["turkey"],
};
const LETTERS: Record<string, string> = { ł: "l", ø: "o", ı: "i", ß: "ss", đ: "d", æ: "ae" };

/** Only lower-case letters and digits with single spaces, so that "Málaga" and "malaga" are the same. */
const simple = (text: string): string =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}|['’.]/gu, "")
    .replace(/[łøıßđæ]/g, (letter) => LETTERS[letter]!)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const countryNames = (country: string): string[] => [countryName(country), ...(ALIASES[country] ?? [])].map(simple);

/** Whether an address or a place ends with this country: "Florence, Italy", or "London, UK". */
export const endsWithCountry = (text: string, country: string): boolean =>
  countryNames(country).some((name) => ` ${simple(text)}`.endsWith(` ${name}`));

/** "Florence" for "Florence, Italy". */
export const cityOf = (place: string): string => place.split(",")[0]!.trim();

/** Adds the country, unless the place already has it. */
export const withCountry = (place: string, country: string): string =>
  endsWithCountry(place, country) ? place : `${place}, ${countryName(country)}`;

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
const AIRPORT_CHOICE = /^(.+) \(([A-Z]{3})\), [^,]+$/;
/** Airport code carried by a clarification label, such as "Portland (PWM), United States". */
export const choiceAirport = (label: string): string | undefined => label.match(AIRPORT_CHOICE)?.[2];

/**
 * Picks the place that a name means. The provider's first answer is often a
 * small airport elsewhere, such as Florence in South Carolina, or only looks
 * similar. So the user is asked unless one country is left.
 */
export function findCity(name: string, matches: CityMatch[]): FoundCity {
  const inCountry = matches.filter(({ country }) => country && endsWithCountry(name, country) && simple(name) !== simple(countryName(country)));
  const airport = name.match(AIRPORT_CHOICE);
  if (airport) {
    const match = inCountry.find(({ code, city }) => code === airport[2] && simple(city) === simple(airport[1]!));
    return match ? { status: "found", match } : { status: "none" };
  }
  const open = inCountry.length > 0 ? inCountry : matches;
  const wanted = simple(name);
  const names = [wanted, simple(cityOf(name))];
  const country = inCountry[0]?.country;
  for (const ending of country ? countryNames(country) : []) {
    if (wanted.endsWith(` ${ending}`)) names.push(wanted.slice(0, -ending.length - 1));
  }
  // Without its country in the answers, "Florence, France" must not become just any Florence.
  const unverifiedQualifier = inCountry.length === 0 && name.includes(",");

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
    const main = fits.find(({ isCity }) => isCity);
    // Lisboa is Lisbon when nothing else was found. But Grenada and Granada are two places.
    if (index === 1 && new Set(open.map((match) => match.country)).size > 1) return clarify(fits, false);
    // "New York City" is New York, but nothing says where the "London" in "London Ontario" is.
    const isPartial = index === tests.length - 1 && !fits.some(({ city }) => names.some((one) => simple(`${city} city`) === one));
    if (unverifiedQualifier || isPartial) {
      return clarify(fits.filter((match) => isOnlyOne(match, fits)), false);
    }
    if (main || (new Set(fits.map((match) => match.country)).size === 1 && fits.every((match) => isOnlyOne(match, fits)))) {
      return { status: "found", match: main ?? fits[0]! };
    }
    return clarify(fits, true);
  }
  // Duffel answers "Crete" with Kalamazoo. Only names that start alike are worth a question.
  return clarify(open.filter(({ city }) => simple(city).slice(0, 3) === wanted.slice(0, 3)), false);
}

/** Oregon and Maine both have a Portland, and "Portland, United States" would not tell them apart. */
const isOnlyOne = ({ city, country }: CityMatch, all: CityMatch[]): boolean => {
  const same = all.filter((other) => simple(other.city) === simple(city) && other.country === country);
  return new Set(same.map(({ code }) => code)).size === 1 || same.some(({ isCity }) => isCity);
};

function clarify(matches: CityMatch[], isShared: boolean): FoundCity {
  const labels = matches.flatMap((match) => {
    const { city, country, code } = match;
    if (!country) return [];
    return [withCountry(isOnlyOne(match, matches) ? city : `${city} (${code})`, country)];
  });
  const choices = [...new Set(labels)].slice(0, MAX_CHOICES);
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
const FILLERS = new Set("a an and actually city definitely for go going i id im in is it its let like lets mean meant of ok okay one please sorry thanks that the to us want would yes".split(" "));

/** The one choice that an answer names, such as "Italy" or "the one in the UK". Anything more, as in "Is Italy warm?", is no answer. */
export function chosenCity(answer: string, choices: string[]): string | null {
  const said = ` ${simple(answer)} `;
  const isSaid = (name: string) => said.includes(` ${name} `);
  // "Let us go" is not the United States.
  const saysUS = /\b(?:US|U\.S\.)(?![\p{L}\p{N}_])/u.test(answer);
  const named = choices.filter((choice) => {
    const airport = choiceAirport(choice);
    if (airport) return isSaid(simple(airport));
    const land = choiceCountry(choice);
    return isSaid(land) || countryAliases(land).some((alias) => alias === "us" ? saysUS : isSaid(alias));
  });
  const [choice] = named;
  if (!choice || named.length > 1 || answer.includes("?")) return null;
  const land = choiceCountry(choice);
  const expected = new Set([...FILLERS, ...[cityOf(choice), land, ...countryAliases(land)].flatMap((name) => simple(name).split(" "))]);
  return simple(answer).split(" ").every((word) => expected.has(word)) ? choice : null;
}
