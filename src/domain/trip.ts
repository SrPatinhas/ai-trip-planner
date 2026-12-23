import { z } from "zod";
import { mayStatePrice } from "./amounts";
import { removePrivateDetails } from "./private-details";

/** Everything the planner must know before it can search. */
export interface TripDetails {
  origin: string | null;
  destination: string | null;
  departOn: string | null;
  returnOn: string | null;
  travellers: number | null;
  /** Total for everyone, in euros. */
  budget: number | null;
}

export type DetailField = keyof TripDetails;

export const emptyDetails: TripDetails = {
  origin: null,
  destination: null,
  departOn: null,
  returnOn: null,
  travellers: null,
  budget: null,
};

export const MAX_TRAVELLERS = 9;
const MAX_BUDGET = 1_000_000;

/** Fields with free text. The planner repeats them, stores them and sends them to the LLM. */
const PLACES: readonly DetailField[] = ["origin", "destination"];

const place = z.string().trim().min(2).max(80);
const fields = {
  origin: place,
  destination: place,
  departOn: z.iso.date(),
  returnOn: z.iso.date(),
  travellers: z.number().int().min(1).max(MAX_TRAVELLERS),
  budget: z.number().positive().max(MAX_BUDGET),
};

/** Changes as they arrive from the form or the LLM. Nothing in here is trusted yet. */
export type DetailChanges = Partial<Record<DetailField, unknown>>;

const problems: Record<DetailField, string> = {
  origin: "I didn't recognise where you're leaving from.",
  destination: "I didn't recognise where you're going.",
  departOn: "I couldn't use that departure date.",
  returnOn: "I couldn't use that return date.",
  travellers: `I can plan for 1 to ${MAX_TRAVELLERS} travellers.`,
  budget: "The budget has to be an amount above zero, in euros.",
};

/** Applies the changes that are valid and explains the ones that are not. */
export function mergeDetails(
  current: TripDetails,
  changes: DetailChanges,
  today: string,
): { details: TripDetails; problems: string[] } {
  const details = { ...current };
  const found: string[] = [];

  for (const field of Object.keys(fields) as DetailField[]) {
    const value = changes[field];
    if (value === undefined || value === null || value === "") continue;
    if (PLACES.includes(field) && typeof value === "string" && removePrivateDetails(value, today).removed) {
      found.push("I didn't save a place that had personal details in it.");
      continue;
    }
    const parsed = fields[field].safeParse(value);
    if (parsed.success) Object.assign(details, { [field]: parsed.data });
    else found.push(problems[field]);
  }

  // A saved date is checked too, because days pass between visits.
  if (details.departOn && details.departOn <= today) {
    found.push("The departure date has to be after today.");
    details.departOn = null;
  }
  if (details.departOn && details.returnOn && details.returnOn <= details.departOn) {
    found.push("The return date has to be after the departure date.");
    details.returnOn = null;
  }
  if (
    details.origin &&
    details.destination &&
    details.origin.toLowerCase() === details.destination.toLowerCase()
  ) {
    found.push("The start and the destination can't be the same place.");
    details.destination = null;
  }
  return { details, problems: found };
}

const questions: Record<DetailField, string> = {
  destination: "Where would you like to go?",
  origin: "Where are you travelling from?",
  departOn: "What day do you want to leave?",
  returnOn: "What day do you want to come back?",
  travellers: "How many people are travelling?",
  budget: "What is your total budget in euros, for everyone?",
};

/**
 * Drops places from the LLM that could state a price, because the planner
 * repeats places in its replies. Names such as "Three Rivers" pass when the user
 * wrote them.
 */
export function withoutInventedPrices(
  changes: DetailChanges,
  message: string,
): { changes: DetailChanges; problems: string[] } {
  const checked = { ...changes };
  const rejected: string[] = [];
  const typed = message.toLowerCase();
  for (const field of PLACES) {
    const place = checked[field];
    if (typeof place !== "string" || !mayStatePrice(place)) continue;
    if (!typed.includes(place.trim().toLowerCase())) {
      delete checked[field];
      rejected.push(problems[field]);
    }
  }
  return { changes: checked, problems: rejected };
}

/** The next detail to ask for, or null once the trip can be searched. */
export function nextMissing(details: TripDetails): DetailField | null {
  const order = Object.keys(questions) as DetailField[];
  return order.find((field) => details[field] === null) ?? null;
}

export function questionFor(field: DetailField): string {
  return questions[field];
}

export type CompleteDetails = { [K in DetailField]: NonNullable<TripDetails[K]> };

export function isComplete(details: TripDetails): details is CompleteDetails {
  return nextMissing(details) === null;
}

export function nights(details: CompleteDetails): number {
  return Math.round((Date.parse(details.returnOn) - Date.parse(details.departOn)) / 86_400_000);
}
