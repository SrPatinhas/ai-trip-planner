import { PHRASES } from "./phrases";

/** What the user can write and talk in, by the name that its speakers use. */
export const LANGUAGES = {
  en: "English",
  pt: "Português",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
} as const;
export type Language = keyof typeof LANGUAGES;
/** The ones that need a translation, in the order of the columns in `PHRASES`. */
export const OTHERS = ["pt", "es", "fr", "de", "it"] as const satisfies Language[];

export const isLanguage = (value: unknown): value is Language => typeof value === "string" && Object.hasOwn(LANGUAGES, value);

const longestFirst = Object.keys(PHRASES).sort((a, b) => b.length - a.length);

/** A fixed text of the app in another language, or several of them after each other. Null when a part is not known. */
export function phraseIn(text: string, language: Language): string | null {
  if (language === "en") return text;
  const column = OTHERS.indexOf(language);
  const parts: string[] = [];
  let rest = text.trim();
  while (rest) {
    const known = longestFirst.find((phrase) => rest === phrase || rest.startsWith(`${phrase} `));
    if (!known) return null;
    parts.push(PHRASES[known]![column]!);
    rest = rest.slice(known.length).trim();
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

/** The English for a fixed text, such as what a quick action says for the user. */
export function phraseInEnglish(text: string, language: Language): string | null {
  if (language === "en") return text;
  const column = OTHERS.indexOf(language);
  return Object.entries(PHRASES).find(([, translations]) => translations[column] === text.trim())?.[0] ?? null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Writes dates and amounts the English way, before a text is translated. All of
 * these languages put the day first and use a comma for cents, and an LLM can
 * read "03/05" or "1.500" the other way round.
 */
export const withEnglishNumbers = (text: string): string =>
  text
    .replace(/(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d/-]|\.\d)/g, (found, day: string, sign: string, month: string, year?: string) => {
      // "2.5" and "3-4" can be anything, so without a year only "12/05" counts as a date.
      if (!year && sign !== "/") return found;
      const name = MONTHS[Number(month) - 1];
      if (!name || Number(day) < 1 || Number(day) > 31) return found;
      return `${Number(day)} ${name}${year ? ` ${year.length === 2 ? `20${year}` : year}` : ""}`;
    })
    .replace(/(?<![\d.,])\d{1,3}(?:[. \u00a0\u202f]\d{3})+(?![\d.])/g, (amount) => amount.replace(/\D/g, ""))
    .replace(/(?<![\d.,])(\d+),(\d{1,2})(?![\d,])/g, "$1.$2");

/** Every number in a text, without the signs around it. */
const numbers = (text: string): string[] => (text.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((number) => number.replace(/,(?=\d{3}(?!\d))/g, ""));
const signs = (text: string): string[] => text.match(/\p{Sc}|≈/gu) ?? [];
const isSame = (one: string[], other: string[]): boolean => one.length === other.length && one.toSorted().join() === other.toSorted().join();

/** Whether a reply still says every number and price, and no others. */
export const keepsNumbers = (reply: string, translation: string): boolean =>
  isSame(numbers(reply), numbers(translation)) && isSame(signs(reply), signs(translation));

/** Whether a message still has every number. It may have more, because "dos" can become "2". */
export function hasNumbersOf(message: string, translation: string): boolean {
  const left = numbers(translation);
  return numbers(message).every((number) => {
    const at = left.indexOf(number);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  });
}

const REMOVED = "[removed]";
const BORN = {
  pt: "nasci|nascid[oa]|data de nascimento",
  es: "nac[ií]|nacid[oa]|fecha de nacimiento",
  fr: "n[ée]+e? le|date de naissance",
  de: "geboren|geburtsdatum|geburtstag",
  it: "nat[oa] il|nat[oa] nel|data di nascita",
} as const;
const NAMED = {
  pt: "(?:o )?meu nome é|chamo-me|me chamo|nome:",
  es: "mi nombre es|me llamo|nombre:",
  fr: "mon nom est|je m['’]appelle|nom:",
  de: "mein name ist|ich hei(?:ß|ss)e|name:",
  it: "il mio nome è|mi chiamo|nome:",
} as const;
const NAME_LIST = { pt: "nomes:", es: "nombres:", fr: "noms:", de: "namen:", it: "nomi:" } as const;
const DOCUMENTS = "passaporte|pasaporte|passeport|reisepass(?:nummer)?|passnummer|passaporto|cart[ãa]o de cidad[ãa]o|dni|carte d['’]identité|personalausweis|carta d['’]identità";

// These words signal that the sentence has moved on from the name.
const AFTER_NAME = {
  pt: "(?:e +)?(?:(?:eu|nós) +)?(?:quero|queremos|gostaria|preciso|procuro|procuramos|vou|vamos|nasci)",
  es: "(?:[ye] +)?(?:(?:yo|nosotros) +)?(?:quiero|queremos|quisiera|necesito|busco|buscamos|voy|vamos|nací)",
  fr: "(?:et +)?(?:je|j['’]\\p{L}*|nous|voudrais|voudrions|cherche|cherchons|mon +passeport|ma +carte)",
  de: "(?:und +)?(?:ich|wir|möchte|möchten|suche|suchen|geboren)",
  it: "(?:e +)?(?:(?:io|noi) +)?(?:voglio|vogliamo|vorrei|devo|cerco|cerchiamo|andiamo|sono)",
} as const;

// German can put the date before "geboren", including with a month in words.
const GERMAN_MONTH = "(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)";
const BEFORE_GEBOREN = `(?<![\\p{L}\\d./-])(\\d{1,2}\\.\\s*${GERMAN_MONTH}\\s+\\d{4}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{4}-\\d{1,2}-\\d{1,2})(\\s+geboren)(?!\\p{L})`;

/**
 * Takes out names, birth dates and document numbers that are introduced in
 * another language, before the LLM translates the message. The English patterns
 * of `removePrivateDetails` don't know those words.
 */
export function withoutForeignDetails(text: string, language: Language): string {
  if (language === "en") return text;
  const boundary = AFTER_NAME[language].replaceAll(" +", "\\s+");
  const nameWord = "\\p{L}[\\p{L}\\p{M}'’-]*";
  const name = (label: string, separator: string) =>
    new RegExp(`(?<!\\p{L})(${label})\\s*${nameWord}(?:${separator}(?!(?:${boundary})(?!\\p{L}))${nameWord})*`, "giu");
  const birthAfter = `(?<!\\p{L})(${BORN[language]})(?!\\p{L})[^.;!?\\n\\d]{0,20}\\d{1,4}(?:[./ -]+(?:de |del )?[\\p{L}\\d]+\\.?(?:[./ -]*(?:de |del )?\\d{2,4})?)?`;
  const birth = new RegExp(language === "de" ? `${BEFORE_GEBOREN}|${birthAfter}` : birthAfter, "giu");
  const withoutDocuments = text
    .replace(new RegExp(`(?<!\\p{L})(${DOCUMENTS})(?!\\p{L})[^.;!?\\n\\d]{0,25}?(?=[a-z]*\\d)[a-z0-9]{5,}`, "giu"), `$1 ${REMOVED}`);
  const withoutBirthDates = language === "de"
    ? withoutDocuments.replace(birth, (_match, before, born, label) => before ? `${REMOVED}${born}` : `${label} ${REMOVED}`)
    : withoutDocuments.replace(birth, `$1 ${REMOVED}`);
  const clean = language === "fr"
    ? withoutBirthDates.replace(/(?<!\p{L})(n[ée]e?\s+en)\s+\d{4}(?!\d)/giu, `$1 ${REMOVED}`)
    : withoutBirthDates;
  return clean
    // Only an explicit list label allows a comma to join names.
    .replace(name(NAME_LIST[language], "(?:\\s*,\\s*|\\s+)"), `$1 ${REMOVED}`)
    .replace(name(NAMED[language], "\\s+"), `$1 ${REMOVED}`);
}
