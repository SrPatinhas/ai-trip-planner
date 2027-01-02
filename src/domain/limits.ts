/**
 * Daily limits, reset at 00:00 UTC. "browser" limits one visitor. "total"
 * covers everyone, so strangers cannot use up the accounts behind the app.
 */
export const DAILY_LIMITS = {
  /** Each message is one LLM call of about 45 Neurons, so 200 stay near the 10,000 free ones. In another language than English it also takes two translations. */
  messages: { browser: 60, total: 200 },
  /** Answers that the LLM translates, also those to a button, which are no message. One takes about 20 Neurons. */
  translations: { browser: 80, total: 250 },
  flights: { browser: 20, total: 200 },
  stays: { browser: 20, total: 200 },
  /** Each transport search costs AI Gateway credits. */
  transport: { browser: 10, total: 100 },
  /**
   * A trip looks up its start twice, its destination three times and each stop once. Each asks Duffel once or twice. A photo takes two
   * questions to Wikipedia, and a place that isn't clear about a dozen to Wikipedia and Wikivoyage.
   */
  places: { browser: 60, total: 600 },
  /** Each search asks Viator once. Its lists of places and labels are cached for a week. */
  experiences: { browser: 20, total: 200 },
  /** Each one takes up to 16 searches for flights and 16 for stays, which don't count as searches above. */
  comparisons: { browser: 2, total: 10 },
  /**
   * Each one takes two web searches, about 200 Neurons, and looks up to six places and three flights up, which don't count as searches above.
   * Asking for other ideas is another one.
   */
  discoveries: { browser: 4, total: 12 },
  bookings: { browser: 10, total: 100 },
  /** SerpApi's free plan has 250 searches a month, so 8 a day is the most it can take. */
  prices: { browser: 3, total: 8 },
  /** "Check now" also counts as a price check. This leaves one a day for each of the MAX_WATCHES. */
  manualPrices: { browser: 2, total: 3 },
  /** Listening for five minutes costs about 3,500 of the 10,000 free Neurons a day. */
  calls: { browser: 3, total: 10 },
} as const;

export type Limited = keyof typeof DAILY_LIMITS;

/** Five daily watches use about 150 of the 250 monthly searches. */
export const MAX_WATCHES = 5;

export const MAX_CALL_MINUTES = 5;

export const LIMIT_NAMES: Record<Limited, string> = {
  messages: "messages",
  translations: "translated answers",
  flights: "flight searches",
  stays: "stay searches",
  transport: "transport searches",
  places: "destination lookups",
  experiences: "experience searches",
  comparisons: "date comparisons",
  discoveries: "surprises",
  bookings: "bookings",
  prices: "price checks",
  manualPrices: 'checks with "Check now"',
  calls: "voice calls",
};

export const limitMessage = (what: Limited): string =>
  `This demo has reached its daily limit for ${LIMIT_NAMES[what]}. It resets at midnight UTC.`;
