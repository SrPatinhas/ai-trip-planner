const CURRENCY_WORDS =
  /\b(euros?|cents?|dollars?|bucks?|pounds?|quid|pence|francs?|yen|yuan|rupees?|reais|crowns?|zlotys?)\b/i;
const NUMBER_WORDS =
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(thir|four|fif|six|seven|eigh|nine)teen|(twen|thir|for|fif|six|seven|eigh|nine)ty|hundreds?|thousands?|dozens?)\b/i;
const CURRENCY_CODES = new Set(Intl.supportedValuesOf("currency"));

/**
 * Whether a text could state a price. Prices can be written in too many ways to
 * list, so this looks for what they all need: a number, in digits or words, or
 * the name of a currency. It is strict on purpose, and also matches "25 degrees".
 */
export function mayStatePrice(text: string): boolean {
  return (
    /[\p{N}\p{Sc}]/u.test(text) ||
    NUMBER_WORDS.test(text) ||
    CURRENCY_WORDS.test(text) ||
    (text.match(/\b[A-Z]{3}\b/g) ?? []).some((code) => CURRENCY_CODES.has(code))
  );
}

/** Whether an amount is given in a currency other than the euro. Exchange rates are never guessed. */
export function namesOtherCurrency(text: string): boolean {
  return (
    /[^\P{Sc}€]/u.test(text) ||
    /\b(dollars?|bucks?|pounds?|quid|pence|francs?|yen|yuan|rupees?|reais|crowns?|zlotys?)\b/i.test(text) ||
    (text.match(/\b[a-z]{3}\b/gi) ?? []).some((code) => code.toUpperCase() !== "EUR" && CURRENCY_CODES.has(code.toUpperCase()))
  );
}
