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
      // Without a year, leave decimals, ranges, 24/7 and unpadded small fractions as written.
      if (!year && (sign !== "/" || found === "24/7" || (day.length === 1 && month.length === 1 && Number(day) < Number(month)))) return found;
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

/** Words that start the next part of a sentence, so that a name or a birth date ends before them. */
const GOES_ON = {
  pt: "(?:eu |nós )?(?:quero|queremos|gostava|gostaria|gostaríamos|preciso|precisamos|procuro|procuramos|vou|vamos|parto|partimos|saio|saímos|viajo|viajamos|volto|voltamos|sou|somos|estou|estamos|tenho|temos)",
  es: "(?:yo |nosotros )?(?:quiero|queremos|quisiera|quisiéramos|necesito|necesitamos|busco|buscamos|voy|vamos|salgo|salimos|viajo|viajamos|regreso|regresamos|soy|somos|estoy|estamos|tengo|tenemos)",
  fr: "(?:je|nous|on|j['’]\\p{L}+|voudrais|voudrions|cherche|cherchons|veux|voulons|pars|partons|voyage|voyageons|reviens|revenons)",
  de: "(?:ich|wir|möchte|möchten|will +(?:nach|zu|reisen|fliegen|fahren|buchen)|wollen|suche|suchen|brauche|brauchen|fahre|fahren|reise|reisen|fliege|fliegen|bin|sind|habe|haben)",
  it: "(?:io |noi )?(?:voglio|vogliamo|vorrei|vorremmo|devo|dobbiamo|cerco|cerchiamo|vado|andiamo|parto|partiamo|viaggio|viaggiamo|torno|torniamo|sono|siamo|abbiamo)",
} as const;
/** Other request openings that can follow an introduced name. */
const REQUEST = {
  pt: "(?:o )?(?:meu|nosso) +orçamento",
  es: "(?:me|nos) +gustaría",
  fr: "(?:mon|notre) +budget",
  de: "will +(?:ein(?:en|e)?|den|die|das) +(?:[\\p{L}\\p{M}-]+ +){1,5}(?:buchen|reservieren|planen)",
  it: "(?:mi|ci) +piacerebbe",
} as const;

/** These follow a name, but can also stand before a birth date. */
const AFTER_NAME = { pt: "para|em", es: "para|en", fr: "pour|à", de: "für|nach|in", it: "per|in" } as const;
const AND = { pt: "e", es: "y|e", fr: "et", de: "und", it: "e|ed" } as const;
// On a separate line, these describe the trip rather than another traveller.
const TRIP_LINE = {
  pt: "origem|destino|voos?|ida|regresso|volta|datas?|orçamento|hot[eé]is|hotel",
  es: "origen|destino|vuelos?|ida|regreso|vuelta|fechas?|presupuesto|hotel(?:es)?",
  fr: "départ|destination|vols?|aller|retour|dates?|budget|hôtels?",
  de: "abflug|abfahrt|reiseziel|ziel|flug|flüge|hinflug|rückflug|reisedaten|budget|hotels?",
  it: "partenza|destinazione|voli?|andata|ritorno|date|budget|hotel|albergh[io]",
} as const;
const TRIP_COUNT = {
  pt: "pessoas?|viajantes?|adultos?|noites?|dias?",
  es: "personas?|viajeros?|adultos?|noches?|días?",
  fr: "personnes?|voyageurs?|adultes?|nuits?|jours?",
  de: "person(?:en)?|reisende|erwachsene|nächte?|tage?",
  it: "person[ae]|viaggiator[ei]|adult[io]|nott[ei]|giorn[oi]",
} as const;
const COUNT_NUMBER = {
  pt: "um|uma|dois|duas|três|quatro|cinco|seis|sete|oito|nove|dez",
  es: "un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez",
  fr: "un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix",
  de: "ein(?:e)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn",
  it: "un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci",
} as const;
const NO_TRANSPORT = {
  pt: "sem +(?:transporte|voos?)", es: "sin +transporte", fr: "sans +transport", de: "ohne +transport", it: "senza +trasporto",
} as const;
const FLIGHT = { pt: "voos?", es: "vuelos?", fr: "vols?", de: "flug|flüge", it: "voli?" } as const;
const ROUTE = { pt: "a|até|para", es: "a|hasta", fr: "à|vers", de: "nach|bis", it: "a|verso" } as const;
const MY = "(?:o meu|meu|mi|mon|ma|mein|il mio|la mia)";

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
  const goesOn = `(?<!\\p{L})(?:${GOES_ON[language]})(?!\\p{L})`;
  const next = `(?:${goesOn}|(?:${REQUEST[language]}|${BORN[language]}|${NAMED[language]}|${NAME_LIST[language]}|${AFTER_NAME[language]})(?!\\p{L})|(?:${MY}\\s+)?(?:${DOCUMENTS})(?!\\p{L}))`;
  const word = "\\p{L}[\\p{L}\\p{M}'’-]*";
  const space = "[^\\S\\r\\n]";
  // "And" can join names or start the next part. Small letters don't tell, because many people type without capitals.
  const part = `(?!(?:${AND[language]})\\s+${next})(?!${next})${word}`;
  const route = `${part}(?:${space}+${part})*?${space}+(?:${ROUTE[language]})${space}+${part}(?:${space}+${part})*`;
  const count = `(?:\\d+|${COUNT_NUMBER[language]})${space}+(?:${TRIP_COUNT[language]})`;
  const detail = `(?:${TRIP_LINE[language]})(?:${space}*:.*|${space}+[^\\r\\n]*\\d[^\\r\\n]*)`;
  const flight = `(?:${FLIGHT[language]})${space}+${word}${space}+${word}`;
  const trip = new RegExp(`^(?:${count}|${NO_TRANSPORT[language]}|${detail}|${flight}|${route})[.!?]?$`, "iu");
  const redactNames = (input: string, label: string, joint: string, list: boolean) => {
    const labels = new RegExp(`(?<!\\p{L})(?:${label})(?:(?<=:)|(?!\\p{L}))`, "giu");
    const inline = new RegExp(`${space}*${word}(?:${joint}${part})*`, "iyu");
    const nameLine = new RegExp(`^${part}(?:${joint}${part})*`, "iu");
    const followingLine = /[^\S\r\n]*\r?\n([^\r\n]*)/y;
    let output = "";
    let copied = 0;
    for (let match = labels.exec(input); match; match = labels.exec(input)) {
      const afterLabel = labels.lastIndex;
      inline.lastIndex = afterLabel;
      const first = inline.exec(input);
      let end = first ? inline.lastIndex : afterLabel;
      let replacement = first ? ` ${REMOVED}` : "";
      let crossedTrip = false;
      let at = end;
      for (;;) {
        followingLine.lastIndex = at;
        const line = followingLine.exec(input);
        if (!line) break;
        const raw = line[1]!;
        const content = raw.trimStart().replace(/^(?:[-*+•]|\d+[.)])[^\S\r\n]+/u, "");
        const trimmed = content.trimEnd();
        if (!trimmed) {
          at = followingLine.lastIndex;
          continue;
        }
        if (trip.test(trimmed)) {
          if (!list) break;
          crossedTrip = true;
          at = followingLine.lastIndex;
          continue;
        }
        const name = nameLine.exec(content)?.[0];
        // The first line after a bare label may contain both names and a request.
        if (!name || (replacement && name !== trimmed)) break;
        if (crossedTrip) {
          replacement += input.slice(end, followingLine.lastIndex - raw.length) + REMOVED;
          crossedTrip = false;
        } else if (!replacement) {
          replacement = ` ${REMOVED}`;
        }
        end = followingLine.lastIndex - content.length + name.length;
        at = end;
      }
      if (!replacement) continue;
      output += input.slice(copied, afterLabel) + replacement;
      copied = end;
      labels.lastIndex = end;
    }
    return output + input.slice(copied);
  };
  const birth = `(?<!\\p{L})(${BORN[language]})(?!\\p{L})(?:(?!${goesOn})[^,.;!?\\n\\d]){0,20},?${space}*\\d{1,4}(?:[./ -]+(?:de |del )?[\\p{L}\\d]+\\.?(?:[./ -]*(?:de |del )?\\d{2,4})?)?`;
  const before = { de: `${BEFORE_GEBOREN}|`, fr: "(?<!\\p{L})(n[ée]e?\\s+en)\\s+\\d{4}(?!\\d)()|", pt: "", es: "", it: "" }[language];
  const clean = text
    .replace(new RegExp(`(?<!\\p{L})(${DOCUMENTS})(?!\\p{L})(?:${space}*(?:n\\.[º°]|(?:nr|núm|n)\\.))?[^.;!?\\r\\n\\d]{0,25}?(?=[a-z]*\\d)[a-z0-9]{5,}`, "giu"), `$1 ${REMOVED}`)
    // Both orders at once, or a trip date after "geboren" would count as a second birth date.
    .replace(new RegExp(before + birth, "giu"), (_, ...found: (string | undefined)[]) => {
      if (language === "de" && found[0]) return `${REMOVED}${found[1]}`;
      return `${found[0] ?? found[2]} ${REMOVED}`;
    });
  // Only a list, such as "Nomes:", goes on after a comma or across trip details.
  const lists = redactNames(clean, NAME_LIST[language], `(?:${space}*[,/&]${space}*|${space}+)`, true);
  return redactNames(lists, NAMED[language], `${space}+`, false);
}
