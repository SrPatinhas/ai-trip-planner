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

/** Cloudflare has voices for these. For the others, the browser reads the answers of a call. */
export const hasOwnVoice = (language: Language): boolean => language === "en" || language === "es";

const MONEY_WORDS: Record<Language, { euros: string; and: string; cents: [one: string, many: string] }> = {
  en: { euros: "euros", and: "and", cents: ["cent", "cents"] },
  pt: { euros: "euros", and: "e", cents: ["cêntimo", "cêntimos"] },
  es: { euros: "euros", and: "con", cents: ["céntimo", "céntimos"] },
  fr: { euros: "euros", and: "et", cents: ["centime", "centimes"] },
  de: { euros: "Euro", and: "und", cents: ["Cent", "Cent"] },
  it: { euros: "euro", and: "e", cents: ["centesimo", "centesimi"] },
};

/** Writes amounts the way people say them, because speech models stumble over "€220.00". */
export const forSpeech = (text: string, language: Language = "en"): string => {
  const { euros: many, and, cents: centNames } = MONEY_WORDS[language];
  return text.replace(/€(\d[\d,]*)(?:\.(\d{2}))?/g, (_match, euros: string, cents?: string) => {
    const whole = `${euros.replaceAll(",", "")} ${euros === "1" ? (language === "de" ? "Euro" : "euro") : many}`;
    return cents && cents !== "00" ? `${whole} ${and} ${Number(cents)} ${centNames[Number(cents) === 1 ? 0 : 1]}` : whole;
  });
};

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
  pt: "(?:o )?meu nome é|chamo-me|me chamo|nomes?:",
  es: "mi nombre es|me llamo|nombres?:",
  fr: "mon nom est|je m['’]appelle|noms?:",
  de: "mein name ist|ich hei(?:ß|ss)e|namen?:",
  it: "il mio nome è|mi chiamo|nom(?:e|i):",
} as const;
const DOCUMENTS = "passaporte|pasaporte|passeport|reisepass|passnummer|passaporto|cart[ãa]o de cidad[ãa]o|dni|carte d['’]identité|personalausweis|carta d['’]identità";

const TRAVEL_CLAUSE = {
  pt: "(?:eu |nós )?(?:quero|queremos|vou|vamos|parto|partimos|saio|saímos|viajo|viajamos|volto|voltamos)",
  es: "(?:yo )?(?:quiero|queremos|voy|vamos|salgo|salimos|viajo|viajamos|regreso|regresamos)",
  fr: "(?:je |nous |on )?(?:veux|voulons|pars|partons|voyage|voyageons|reviens|revenons)",
  de: "(?:ich |wir )?(?:möchte|möchten|will|wollen|fahre|fahren|reise|reisen|fliege|fliegen)",
  it: "(?:io |noi )?(?:voglio|vogliamo|parto|partiamo|viaggio|viaggiamo|torno|torniamo)",
} as const;
const AND = { pt: "e", es: "y|e", fr: "et", de: "und", it: "e|ed" } as const;

/**
 * Takes out names, birth dates and document numbers that are introduced in
 * another language, before the LLM translates the message. The English patterns
 * of `removePrivateDetails` don't know those words.
 */
export function withoutForeignDetails(text: string, language: Language): string {
  if (language === "en") return text;
  const travel = `(?<!\\p{L})(?:${TRAVEL_CLAUSE[language]})(?!\\p{L})`;
  const clause = `(?:${travel}|(?:${BORN[language]}|${NAMED[language]})(?!\\p{L})|(?:(?:o meu|meu|mon|mi|mein|il mio)\\s+)?(?:${DOCUMENTS})(?!\\p{L}))`;
  const name = `(?!${clause})\\p{L}[\\p{L}'’-]*`;
  const separator = `(?:[ \\t]*[,/&][ \\t]*|[ \\t]+)(?!(?:${AND[language]})\\s+${clause})`;
  return text
    .replace(new RegExp(`(?<!\\p{L})(${DOCUMENTS})(?!\\p{L})[^.;!?\\n\\d]{0,25}?(?=[a-z]*\\d)[a-z0-9]{5,}`, "giu"), `$1 ${REMOVED}`)
    .replace(new RegExp(`(?<!\\p{L})(${BORN[language]})(?!\\p{L})(?:(?!${travel})[^,.;!?\\n\\d]){0,20},?[ \\t]*\\d{1,4}(?:[./ -]+(?:de |del )?[\\p{L}\\d]+\\.?(?:[./ -]*(?:de |del )?\\d{2,4})?)?`, "giu"), `$1 ${REMOVED}`)
    // A conjunction can join names or start a new clause. Letter case does not tell them apart.
    .replace(
      new RegExp(`(?<!\\p{L})(${NAMED[language]})(?:(?<=:)|(?!\\p{L}))\\s*${name}(?:${separator}${name})*`, "giu"),
      `$1 ${REMOVED}`,
    );
}
