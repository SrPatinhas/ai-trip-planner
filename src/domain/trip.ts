import { z } from "zod";
import { mayStatePrice } from "./amounts";
import { removePrivateDetails } from "./private-details";

export const STAY_TYPES = ["hotel", "apartment", "hostel"] as const;
export type StayType = (typeof STAY_TYPES)[number];

/** What the planner must know before it can search for flights. */
export interface TripBasics {
  origin: string;
  destination: string;
  departOn: string;
  returnOn: string;
  travellers: number;
  /** Total for everyone, in euros. */
  budget: number;
}

export interface TransportWishes {
  needsTransport: boolean;
  /** Where the trip to the airport starts. */
  transportFrom: string;
}

export interface StayWishes {
  stayType: StayType;
  /** A neighbourhood or landmark, or "anywhere". */
  stayArea: string;
  /** The most to pay per night for everyone, in euros. */
  nightlyBudget: number;
}

type AllDetails = TripBasics & TransportWishes & StayWishes;
export type DetailField = keyof AllDetails;
export type TripDetails = { [Field in DetailField]: AllDetails[Field] | null };

export const emptyDetails: TripDetails = {
  origin: null,
  destination: null,
  departOn: null,
  returnOn: null,
  travellers: null,
  budget: null,
  needsTransport: null,
  transportFrom: null,
  stayType: null,
  stayArea: null,
  nightlyBudget: null,
};

export const ANYWHERE = "anywhere";
export const MAX_TRAVELLERS = 9;
const MAX_BUDGET = 1_000_000;

/** Fields with free text. The planner repeats them, stores them and sends them to the LLM. */
const PLACES: readonly DetailField[] = ["origin", "destination", "transportFrom", "stayArea"];

const MAX_PLACE_LENGTH = 80;
const place = z.string().trim().min(2).max(MAX_PLACE_LENGTH);
const fields = {
  origin: place,
  destination: place,
  departOn: z.iso.date(),
  returnOn: z.iso.date(),
  travellers: z.number().int().min(1).max(MAX_TRAVELLERS),
  budget: z.number().positive().max(MAX_BUDGET),
  needsTransport: z.boolean(),
  transportFrom: place,
  stayType: z.enum(STAY_TYPES),
  stayArea: place,
  nightlyBudget: z.number().positive().max(MAX_BUDGET),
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
  needsTransport: "I didn't catch whether you need transport to the airport.",
  transportFrom: "I didn't recognise where you're going to the airport from.",
  stayType: "I can look for a hotel, an apartment or a hostel.",
  stayArea: "I didn't recognise that area.",
  nightlyBudget: "The price per night has to be an amount above zero, in euros.",
};

const STREET =
  /\b(?:street|st|road|rd|avenue|ave|lane|ln|drive|boulevard|blvd|rua|avenida|av|travessa|largo|calle|via|rue|stra(?:ss|ß)e|str)\b|stra(?:ss|ß)e\b/iu;
const NUMBERED_PLACE = /\b(?:terminal|platform|gate|pier|exit|line|zone|district)\s+\d+\b/gi;

/**
 * Whether a place looks like someone's address: a postcode, or a number next to
 * a street or at either end. The place goes to a web search, which needs no more
 * than an area.
 */
export function isStreetAddress(place: string): boolean {
  const text = place.trim().replace(NUMBERED_PLACE, "");
  return (
    /\b\d{4,5}(?:-\d{3})?\b/.test(text) ||
    /^\d+\s*[a-z]?[\s,]+\p{L}/iu.test(text) ||
    /\p{L}[\s,]+(?:n\.?[ºo°]?\s*)?\d+\s*[a-z]?(?:$|\s*,)/iu.test(text) ||
    (STREET.test(text) && /\d/.test(text))
  );
}

/** Applies the changes that are valid and explains the ones that are not. */
export function mergeDetails(
  current: TripDetails,
  changes: DetailChanges,
  today: string,
  keepSavedDeparture = false,
): { details: TripDetails; problems: string[] } {
  const details = { ...current };
  const found: string[] = [];

  for (const field of Object.keys(fields) as DetailField[]) {
    const value = changes[field];
    if (value === undefined || value === null || value === "") continue;
    // Long text is refused before the patterns below read it, because they are slow on it.
    if (typeof value === "string" && value.trim().length > MAX_PLACE_LENGTH) {
      found.push(problems[field]);
      continue;
    }
    if (PLACES.includes(field) && typeof value === "string" && removePrivateDetails(value, today).removed) {
      found.push("I didn't save a place that had personal details in it.");
      continue;
    }
    if (field === "transportFrom" && typeof value === "string" && isStreetAddress(value)) {
      found.push("An area or station is enough, so I didn't save the full address.");
      continue;
    }
    const parsed = fields[field].safeParse(value);
    if (parsed.success) Object.assign(details, { [field]: parsed.data });
    else found.push(problems[field]);
  }

  // A saved date is checked too, because days pass between visits.
  const kept = keepSavedDeparture && details.departOn === current.departOn;
  if (details.departOn && details.departOn <= today && !kept) {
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
  travellers: "How many adults are travelling? I can only plan for people of 18 or older.",
  budget: "What is your total budget in euros, for everyone?",
  needsTransport: "Do you need transport to the airport?",
  transportFrom: "Which area or station would you leave for the airport from?",
  stayType: "Would you like a hotel, an apartment or a hostel?",
  stayArea: "Which area would you like to stay in? Say “anywhere” if you don't mind.",
  nightlyBudget: "What is the most you'd pay per night in euros, for everyone?",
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

export function questionFor(field: DetailField): string {
  return questions[field];
}

const BASICS = ["destination", "origin", "departOn", "returnOn", "travellers", "budget"] as const;
const STAY = ["stayType", "stayArea", "nightlyBudget"] as const;

/** The next detail to ask for before searching for flights, or null when they are all known. */
export function missingForFlights(details: TripDetails): DetailField | null {
  const missing = BASICS.find((field) => details[field] === null);
  if (missing) return missing;
  if (details.needsTransport === null) return "needsTransport";
  return details.needsTransport && details.transportFrom === null ? "transportFrom" : null;
}

/** The next detail to ask for before searching for a stay, or null when they are all known. */
export function missingForStay(details: TripDetails): DetailField | null {
  return STAY.find((field) => details[field] === null) ?? null;
}

export function hasBasics(details: TripDetails): details is TripDetails & TripBasics {
  return BASICS.every((field) => details[field] !== null);
}

export function hasStayWishes(details: TripDetails): details is TripDetails & StayWishes {
  return missingForStay(details) === null;
}

const differ = (a: TripDetails, b: TripDetails, fields: readonly DetailField[]): boolean =>
  fields.some((field) => a[field] !== b[field]);

/** Which searches have to be repeated after a change. The total budget only affects the summary. */
export function outdatedBy(before: TripDetails, after: TripDetails) {
  const flights = differ(before, after, BASICS.filter((field) => field !== "budget"));
  return {
    flights,
    transport: flights || differ(before, after, ["needsTransport", "transportFrom"]),
    stays: differ(before, after, ["destination", "departOn", "returnOn", "travellers", ...STAY]),
  };
}

export function nights({ checkIn, checkOut }: { checkIn: string; checkOut: string }): number {
  return Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
}

export const addDays = (isoDate: string, days: number): string =>
  new Date(Date.parse(isoDate) + days * 86_400_000).toISOString().slice(0, 10);
