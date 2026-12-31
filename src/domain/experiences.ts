import type { Money } from "./money";

/** Something to do at a place of the trip. The app only links to it, and never books it. */
export interface Experience {
  id: string;
  title: string;
  description: string;
  photo: string | null;
  /** How long it takes. Null when the provider doesn't say. */
  minutes: { from: number; to: number } | null;
  /** The lowest price for one adult. The final one depends on the day and the option, and only Viator knows it. */
  price: Money;
  /** Out of 5, or null when the provider does not give an average. */
  rating: number | null;
  reviews: number;
  freeCancellation: boolean;
  categories: Category[];
  /** Used exactly as it came, because it says where the visitor comes from. */
  url: string;
}

/** Where and when an experience was searched for. */
export interface Visit {
  place: string;
  /** The country code resolved for this visit, or null when unknown. */
  country: string | null;
  /** The first and last day, which are the same when the user chose one. */
  from: string;
  to: string;
}

export type AddedExperience = Experience & { visit: Visit };

export type ExperienceQuery = Visit;

/** The kinds that the page can filter by, and the words that show one in the provider's own labels. */
const KINDS = {
  "Food and drink": /\b(food|drinks?|wine|beer|culinary|dining|dinner|tastings?|cooking)\b/i,
  "Art and history": /\b(museums?|arts?|cultur\w*|histor\w*|architecture|archaeolog\w*)\b/i,
  Outdoors: /\b(outdoors?|nature|hiking|bike|cycling|kayak\w*|water sports|adventure|beach\w*|wildlife)\b/i,
  "Day trips": /\b(day trips?|excursions?)\b/i,
  Shows: /\b(shows?|concerts?|theat\w+|performances?|opera)\b/i,
} as const;
export type Category = keyof typeof KINDS;
export const CATEGORIES = Object.keys(KINDS) as Category[];

export const categoriesOf = (labels: string[]): Category[] =>
  CATEGORIES.filter((category) => labels.some((label) => KINDS[category].test(label)));

export const LENGTHS = {
  short: { label: "Up to 3 hours", fits: ({ to }: { from: number; to: number }) => to <= 180 },
  medium: { label: "3 to 6 hours", fits: ({ from, to }: { from: number; to: number }) => to > 180 && from <= 360 },
  long: { label: "More than 6 hours", fits: ({ to }: { from: number; to: number }) => to > 360 },
} as const;
export type Length = keyof typeof LENGTHS;

export interface ExperienceFilter {
  category: Category | null;
  length: Length | null;
  /** The most that one adult may cost. */
  maxPrice: number | null;
}

/** What is not known about an experience never passes a filter for it. */
export const filterExperiences = (experiences: Experience[], { category, length, maxPrice }: ExperienceFilter): Experience[] =>
  experiences.filter(
    ({ categories, minutes, price }) =>
      (!category || categories.includes(category)) &&
      (!length || (minutes !== null && LENGTHS[length].fits(minutes))) &&
      (maxPrice === null || (price.currency === "EUR" && price.amount <= maxPrice)),
  );

/** What it costs for everyone, going by the lowest price. */
export const estimate = ({ price }: Pick<Experience, "price">, travellers: number): Money => ({
  amount: Math.round(price.amount * travellers * 100) / 100,
  currency: price.currency,
});

/** The most that a trip can have. */
export const MAX_EXPERIENCES = 12;
