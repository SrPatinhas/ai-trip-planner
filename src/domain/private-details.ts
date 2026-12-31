const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY = "\\d{1,2}(?:st|nd|rd|th)?";
/** A date with a four-digit year, in digits or with the month in words. */
const FULL_DATE = `(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{4}|${DAY}(?: of)? ${MONTH},? \\d{4}|${MONTH} ${DAY},? \\d{4})`;
/** What counts as a date only where a birth date is expected, such as a year alone or "19850503". */
const SHORT_DATE = `(?:\\d{1,2}[-/.]\\d{1,2}(?:[-/.]\\d{2})?|${DAY}(?: of)? ${MONTH}|${MONTH} ${DAY}|(?:19|20)\\d{2}|\\d{8}|\\d{6})`;

/** The same with a two-digit year. */
const TWO_DIGIT_YEAR = "\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2}(?!\\d)";

const EMAIL = /[^\s@<>,;]+@[^\s@<>,;]+\.\p{L}{2,}/giu;
const DOCUMENT =
  /\b(?:passport|id card|identity card|driving licen[cs]e)(?:\s+(?:number|no\.?|is|number is))?[\s:#]*(?=[a-z]*\d)[a-z0-9]{5,}/gi;
const TRAVEL =
  "(?:from|to|leav(?:e|ing)|depart(?:ing|ure)?|return(?:ing)?|arriv(?:e|ing|al)|going|travel(?:l?ing)?|fly(?:ing)?|trip|dates?)";
/** What may stand between the word for a birth date and the date. A line that starts with a word for travel has a travel date. */
const BIRTH_GAP = `[^.;!?\\n]{0,30}?(?:\\n\\s*(?!\\s|${TRAVEL}\\b)[^.;!?\\n]{0,20}?){0,2}`;
/** The date is never a part of a longer number, or the rest of a phone number would stay. */
const BIRTH_DATE = new RegExp(
  `(?:\\b(?:born|date[ -]of[ -]birth|birth[ -]?date|birthday(?: is|:|'s))|\\bd\\.? ?o\\.? ?b\\.?)(?!\\p{L})${BIRTH_GAP}(?<!\\d)(?:${FULL_DATE}|${SHORT_DATE})(?![-/.]?\\d)`,
  "giu",
);
const DATE_WITH_YEAR = new RegExp(`\\b(?:${FULL_DATE}|${TWO_DIGIT_YEAR})\\b`, "gi");
/** Groups of digits as a phone number has them, with any dates in between. */
const DIGIT_GROUPS = /(?<![\d\p{Sc}])(?:\+\s?)?\d(?:[ .()-]{0,2}\d)*/gu;
const PHONE = /(?<![\d\p{Sc}])(?:\+\s?)?\d(?:[ .()-]{0,2}\d){8,14}(?!\d)/gu;
const NAME =
  /\b(name(?: is|:|'s)\s+)\p{L}[\p{L}\p{M}'’ -]*?(?=\s+(?:and|from|to|with|for|born|going|travelling|i|i'm|we|we're|my|her|his|their)\b|\s*[,.;!?\d[\u0000\n]|\s*$)/giu;
const MONEY = "(?:[€$£]\\s?\\d[\\d,]*|\\d[\\d,]*\\s?(?:€|(?:euros?|eur|usd|gbp)\\b))";
/** A whole line that can't have a name in it. */
const TRIP_LINE = `(?:${MONEY}|(?:total )?budget:?\\s(?:is )?(?:${MONEY}|\\d[\\d,]*)|\\d{1,2} (?:people|persons?|travell?ers?|adults?|nights?|days?)|${DAY} ?(?:to|until|-|–) ?${DAY}(?: ${MONTH})?|(?:a )?(?:hotel|apartment|hostel))`;
// Require a clause separator or a travel verb with a date or route after it.
// A bare word such as "To" can be part of a name. A message can have several
// lines, and a list of names can too, so a new line counts as a comma. Lines
// about the trip end the list only when no other line follows, because a name
// can come after "2 people" too.
const NAMES = new RegExp(
  "\\b(names(?: are|:)\\s+)[^.;!?]+?(?=" +
    [
      "(?:[^\\S\\n]*[,\\n]\\s*(?:and\\s+)?|\\s+and\\s+)(?:from|to|leaving|departing|return(?:ing)?|going|travell?ing|flying)\\b",
      "\\s+(?:leaving|departing|return(?:ing)?|going|travell?ing|flying)\\s+(?:\\u0000date:|\\d|(?:on|for|from|to)\\b)",
      `(?:[^\\S\\n]*\\n\\s*${TRIP_LINE}(?=[^\\S\\n]*(?:\\n|$)))+\\s*$`,
      "\\s*\\u0000date:",
      "[.;!?]",
      "$",
    ].join("|") +
    ")",
  "gi",
);

const REMOVED = "[removed]";

const countDigits = (text: string) => text.replace(/\D/g, "").length;

/**
 * Whether these groups of digits are a phone number with a part that looks like
 * a date, such as "+351 12-05-27 123". Dates next to other numbers are not:
 * "2027-05-12 2027-05-16" or "2027-05-12 900".
 */
function isPhoneWithDate(groups: string): boolean {
  const digits = countDigits(groups);
  if (digits < 9 || digits > 15) return false;
  // What is left between the dates. Joined by "-" or ".", it belongs to the date.
  const rest = groups.split(DATE_WITH_YEAR);
  if (rest.length < 2) return false;
  // A whole phone number beside a date is found on its own.
  if (rest.some((part) => countDigits(part) >= 9)) return false;
  const joined = rest.some((part) => /^[.-]\d{2}|\d{2}[.-]$/.test(part));
  const between = countDigits(rest[0]!) >= 3 && countDigits(rest.at(-1)!) >= 3;
  return joined || between || (groups.startsWith("+") && countDigits(rest.join("")) > 0);
}

/**
 * Removes traveller details that the planner must neither store nor send to the
 * LLM. It finds contacts, document numbers, birth dates and names that are
 * introduced as names. A name on its own looks like any other word, so the page
 * also asks people to leave names out.
 */
export function removePrivateDetails(
  text: string,
  today: string,
): { text: string; removed: boolean } {
  const thisYear = Number(today.slice(0, 4));
  /** Trips are planned a few years ahead at most. "85" means 1985, not 2085. */
  const isTripDate = (date: string) => {
    const year = Number(/\d{4}/.exec(date)?.[0] ?? `20${date.slice(-2)}`);
    return year >= thisYear - 1 && (/\d{4}/.test(date) || year <= thisYear + 5);
  };

  // Trip dates are set aside first, because two in a row look like a phone number.
  let marker = "\u0000date:";
  while (text.includes(marker)) marker += ":";
  const dates: string[] = [];
  const clean = text
    .replace(EMAIL, REMOVED)
    .replace(DOCUMENT, REMOVED)
    .replace(DIGIT_GROUPS, (groups) => (isPhoneWithDate(groups) ? REMOVED : groups))
    .replace(BIRTH_DATE, REMOVED)
    .replace(DATE_WITH_YEAR, (date) => {
      if (!isTripDate(date)) return REMOVED;
      return `${marker}${dates.push(date) - 1}\u0000`;
    })
    .replace(PHONE, REMOVED)
    .replace(NAMES, `$1${REMOVED}`)
    .replace(NAME, `$1${REMOVED}`)
    .replace(new RegExp(`${marker}(\\d+)\u0000`, "g"), (_, index: string) => dates[Number(index)]!);
  return { text: clean, removed: clean !== text };
}
