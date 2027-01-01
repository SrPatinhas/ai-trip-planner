import { type Category, type Experience, type ExperienceQuery } from "../domain/experiences";
import { ProviderError } from "./errors";
import { ViatorExperiences } from "./viator";

export interface ExperienceProvider {
  /** It can only search. Booking happens on the provider's own site. */
  search(query: ExperienceQuery, signal?: AbortSignal): Promise<Experience[]>;
}

/** Only demo mode uses invented experiences. A missing key is an error, never a silent switch. */
export function experienceProvider(env: Env): ExperienceProvider {
  if (env.DEMO === "true") return new DemoExperiences();
  if (!env.VIATOR_API_KEY) {
    throw new ProviderError("Experience search isn't set up yet: VIATOR_API_KEY is missing.");
  }
  return new ViatorExperiences(env.VIATOR_API_KEY);
}

const DEMO: [title: string, category: Category, hours: number | null, price: number, rating: number | null][] = [
  ["Old town walk", "Art and history", 2, 18, 4.7],
  ["Street food tasting", "Food and drink", 3, 45, 4.9],
  ["Bike ride along the water", "Outdoors", 4, 39.5, 4.4],
  ["Villages by coach", "Day trips", 9, 85, 4.2],
  ["Evening concert", "Shows", 1.5, 32, null],
  ["Museum at your own pace", "Art and history", null, 21, 4.5],
];

/** Invented experiences for demo mode and tests. The same place always gives the same ones. */
export class DemoExperiences implements ExperienceProvider {
  async search({ place }: ExperienceQuery): Promise<Experience[]> {
    return DEMO.map(([title, category, hours, price, rating], index) => ({
      id: `demo-${place.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}-${index + 1}`,
      title: `${title} in ${place}`,
      description: "An invented example. Outside demo mode, this is what Viator says about it.",
      photo: null,
      minutes: hours === null ? null : { from: hours * 60, to: hours * 60 },
      price: { amount: price, currency: "EUR" },
      rating,
      reviews: rating ? 120 - index * 15 : 0,
      freeCancellation: index % 2 === 0,
      categories: [category],
      url: `https://example.com/experience-${index + 1}`,
    }));
  }
}
