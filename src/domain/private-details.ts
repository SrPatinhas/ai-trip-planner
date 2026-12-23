const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY = "\\d{1,2}(?:st|nd|rd|th)?";
/** A date with a four-digit year, in digits or with the month in words. */
const FULL_DATE = `(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{4}|${DAY}(?: of)? ${MONTH},? \\d{4}|${MONTH} ${DAY},? \\d{4})`;
const SHORT_DATE = `(?:\\d{1,2}[-/.]\\d{1,2}(?:[-/.]\\d{2})?|${DAY}(?: of)? ${MONTH}|${MONTH} ${DAY}|\\d{4})`;

const EMAIL = /[^\s@<>,;]+@[^\s@<>,;]+\.\p{L}{2,}/giu;
const DOCUMENT =
  /\b(?:passport|id card|identity card|driving licen[cs]e)(?:\s+(?:number|no\.?|is|number is))?[\s:#]*(?=[a-z]*\d)[a-z0-9]{5,}/gi;
const BIRTH_DATE = new RegExp(
  `\\b(?:born|dob|date of birth|birth ?date)\\b[^.;!?\\n]{0,30}?(?:${FULL_DATE}|${SHORT_DATE})`,
  "gi",
);
const ANY_FULL_DATE = new RegExp(`\\b${FULL_DATE}\\b`, "gi");
const PHONE = /(?<![\d\p{Sc}])(?:\+\s?)?\d(?:[ .()-]{0,2}\d){8,14}(?!\d)/gu;
const NAME =
  /\b(name(?: is|:|'s)\s+)\p{L}[\p{L}'’ -]*?(?=\s+(?:and|from|to|with|for|born|going|travelling|i|i'm|we|we're|my|her|his|their)\b|\s*[,.;!?\d[]|\s*$)/giu;
const NAMES = /\b(names(?: are|:)\s+)[^.;!?\n]+/gi;

const REMOVED = "[removed]";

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
  const isTripDate = (date: string) => Number(/\d{4}/.exec(date)![0]) >= thisYear - 1;

  // Trip dates are set aside first, because two in a row look like a phone number.
  const dates: string[] = [];
  const clean = text
    .replace(EMAIL, REMOVED)
    .replace(DOCUMENT, REMOVED)
    .replace(BIRTH_DATE, REMOVED)
    .replace(ANY_FULL_DATE, (date) => {
      if (!isTripDate(date)) return REMOVED;
      dates.push(date);
      return "\u0000";
    })
    .replace(PHONE, REMOVED)
    .replace(NAMES, `$1${REMOVED}`)
    .replace(NAME, `$1${REMOVED}`)
    .replace(/\u0000/g, () => dates.shift() ?? "");
  return { text: clean, removed: clean !== text };
}
