import { createAI } from "agents/models/ai-sdk";
import { generateText, Output } from "ai";
import { z } from "zod";
import { mayStatePrice, namesOtherCurrency } from "../domain/amounts";
import { FLIGHT_FILTERS, FLIGHT_SORTS, type ListName } from "../domain/list-view";
import { MAX_STOPS, type StopRequest } from "../domain/stops";
import type { DetailChanges, DetailField, TripDetails } from "../domain/trip";
import { questionFor, STAY_TYPES } from "../domain/trip";
import { type WatchRequest, watchRequestSchema } from "../domain/watch";
import { type CompareRequest, NIGHTS_QUESTION } from "../domain/date-research";
import { meteredModel, type OnAiUse } from "./ai-meter";
import type { DateRequest } from "./date-options";
import { readCompare as readPlainCompare, removedStop } from "./demo-assistant";
import { oneLine, readMessagePrompt } from "./prompts";
import type { ChatMessage } from "./state";

export interface Reading {
  changes: DetailChanges;
  /** The number of the option the user picked from the list on screen, starting at 1. */
  pick: number | null;
  /** What the user called the option, if they said "flight" or a kind of stay. */
  pickKind?: "flight" | "stay" | null;
  /** A request about other dates for the trip, if the message has one. */
  dates?: DateRequest | null;
  /** Months or dates to choose the dates of the trip from, if the message has any. */
  compare?: CompareRequest | null;
  /** Requests about places to stay at after the first destination, in the order of the trip. */
  stops?: StopRequest[] | null;
  /** A request to sort or filter a list, if the message has one. */
  view?: ViewRequest | null;
  /** Something to do with what the trip has, such as "find a cheaper flight". */
  request?: TripRequest | null;
  /** A request to watch the price, if the message has one. */
  watch: WatchRequest | null;
  /** A reply to something the user asked, if anything. */
  answer: string | null;
}

export const REQUESTS = ["cheaper", "change", "about", "costs", "find-experiences", "add-experience", "remove-experience", "form", "discover"] as const;

/** Something to do with the trip as it is, without naming its details again. Code decides whether and how. */
export interface TripRequest {
  action: (typeof REQUESTS)[number];
  /** For "cheaper" and "change", if the user names it. */
  part?: "flight" | "stay";
  /** The number of an option or experience on screen, starting at 1. */
  number?: number;
  /** A place of the trip, or an experience. */
  name?: string;
}

export interface ViewRequest {
  /** The list that the user names. Without it, the open one is meant. */
  list?: ListName;
  sort?: string;
  /** Filters to add. */
  only?: string[];
  /** Drops the filters that are set. */
  all?: boolean;
}

export interface ReadingContext {
  today: string;
  details: TripDetails;
  /** The detail the planner last asked for. */
  asked: DetailField | null;
  /** True when it asked for the nights of a comparison instead. */
  asksNights?: boolean;
  /** The options on screen that the user can pick from, one line each. */
  options: string[];
  /** The date options of the trip, one line each. */
  dateOptions?: string[];
  /** The places after the first destination, one line each. */
  stops?: string[];
  /** What is chosen or booked, one line each. */
  chosen?: string[];
  /** The things to do that were found, in the order of their numbers. */
  experiences?: string[];
  /** The things to do that the user added. */
  added?: string[];
  /** Earlier messages, oldest first. */
  history: ChatMessage[];
}

/** Turns a message into data. The agent decides what to do with it. */
export interface Assistant {
  read(message: string, context: ReadingContext, onUse?: OnAiUse): Promise<Reading>;
}

/** Replies name flights, stays and things to do in the words of their providers. */
const MAX_EARLIER_REPLY = 1_500;

export const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const HISTORY_LENGTH = 6;

const readingSchema = z.object({
  changes: z.object({
    origin: z.string().nullable(),
    destination: z.string().nullable(),
    departOn: z.string().nullable(),
    returnOn: z.string().nullable(),
    travellers: z.number().nullable(),
    budget: z.number().nullable(),
    needsTransport: z.boolean().nullable(),
    transportFrom: z.string().nullable(),
    stayType: z.enum(STAY_TYPES).nullable(),
    stayArea: z.string().nullable(),
    nightlyBudget: z.number().nullable(),
  }),
  pick: z.number().int().nullable(),
  // Flat, because the model fills in a choice between shapes less reliably.
  dates: z
    .object({
      action: z.enum(["add", "shift", "choose"]),
      departOn: z.string().nullish(),
      returnOn: z.string().nullish(),
      days: z.number().int().nullish(),
      letter: z.string().nullish(),
    })
    .nullish(),
  compare: z
    .object({
      options: z.array(z.object({ month: z.string().nullish(), departOn: z.string().nullish(), returnOn: z.string().nullish() })),
      nights: z.number().int().nullish(),
    })
    .nullish(),
  stops: z
    .array(
      z.object({
        action: z.enum(["set", "remove"]),
        destination: z.string(),
        nights: z.number().int().nullish(),
        area: z.string().nullish(),
      }),
    )
    .nullish(),
  view: z
    .object({
      list: z.enum(["flights", "stays"]).nullish(),
      sort: z.enum([...FLIGHT_SORTS, "rating"]).nullish(),
      only: z.array(z.enum([...FLIGHT_FILTERS, "breakfast"])).nullish(),
      all: z.boolean().nullish(),
    })
    .nullish(),
  request: z
    .object({
      action: z.enum(REQUESTS),
      part: z.enum(["flight", "stay"]).nullish(),
      number: z.number().int().nullish(),
      name: z.string().nullish(),
    })
    .nullish(),
  watch: watchRequestSchema.nullable(),
  pickKind: z.enum(["flight", "stay"]).nullish(),
  answer: z.string().nullable(),
});

/** Keeps a request only when it has what its action needs. */
function readDates(dates: z.infer<typeof readingSchema>["dates"]): DateRequest | null {
  if (!dates) return null;
  const { action, departOn, returnOn, days, letter } = dates;
  if (action === "add") return departOn && returnOn ? { action, departOn, returnOn } : null;
  if (action === "shift") return days ? { action, days } : null;
  const known = /^(?:option )?([a-d])$/i.exec(letter?.trim() ?? "");
  return known ? { action, letter: known[1]!.toUpperCase() } : null;
}

/** One date or month alone is no comparison. */
function readCompare(compare: z.infer<typeof readingSchema>["compare"]): CompareRequest | null {
  const options = compare?.options.filter(({ month, departOn }) => month || departOn) ?? [];
  return options.length > 1 ? { options, nights: compare!.nights } : null;
}

function readView(view: z.infer<typeof readingSchema>["view"]): ViewRequest | null {
  const { list, sort, only, all } = view ?? {};
  if (!sort && !only?.length && !all) return null;
  return { ...(list && { list }), ...(sort && { sort }), ...(only?.length && { only }), ...(all && { all }) };
}

function readRequest(request: z.infer<typeof readingSchema>["request"]): TripRequest | undefined {
  if (!request) return undefined;
  const { action, part, number, name } = request;
  return { action, ...(part && { part }), ...(number && { number }), ...(name?.trim() && { name: name.trim() }) };
}

/**
 * Workers AI has no class of its own for this, and the AI SDK puts the error inside others. Only the start counts,
 * because errors about an unreadable answer quote what the LLM wrote, and a user can make it write anything.
 */
const USED_UP = /^(?:\w+: )*you have used up your daily free allocation/i;
const MAX_DEPTH = 5;

/** Whether the AI can't be used any more today. */
export function isAiUsedUp(error: unknown, depth = 0): boolean {
  if (typeof error !== "object" || error === null || depth > MAX_DEPTH) return false;
  const { message, cause, lastError } = error as Record<string, unknown>;
  return (typeof message === "string" && USED_UP.test(message)) || [cause, lastError].some((inner) => isAiUsedUp(inner, depth + 1));
}

/** Tells the user why an action failed, without anything from the error itself. */
export const explainFailure = (error: unknown): string =>
  isAiUsedUp(error)
    ? "The free AI allowance for today is used up, so I can't read messages until midnight UTC. Until then, you can use \"Fill in a form\" below and choose from the lists."
    : "Something went wrong, so that didn't work. Please try again.";

export class LlmAssistant implements Assistant {
  constructor(private readonly model: Parameters<typeof meteredModel>[0]) {}

  static onWorkersAI(binding: Ai): LlmAssistant {
    return new LlmAssistant(createAI({ binding })(MODEL));
  }

  async read(message: string, context: ReadingContext, onUse: OnAiUse = () => {}): Promise<Reading> {
    const { output } = await generateText({
      model: meteredModel(this.model, onUse),
      output: Output.object({ schema: readingSchema }),
      system: readMessagePrompt(
        context.today,
        context.details,
        context.asksNights ? NIGHTS_QUESTION : context.asked && questionFor(context.asked),
        context.options,
        context.dateOptions ?? [],
        context.stops ?? [],
        { chosen: context.chosen ?? [], experiences: context.experiences ?? [], added: context.added ?? [] },
      ),
      messages: [
        ...context.history.slice(-HISTORY_LENGTH).map(({ role, text }) => ({ role, content: role === "assistant" ? oneLine(text, MAX_EARLIER_REPLY) : text })),
        { role: "user" as const, content: message },
      ],
      temperature: 0,
      maxOutputTokens: 700,
      maxRetries: 1,
      timeout: 30_000,
    });
    // The LLM sometimes misses a plain "skip Siena".
    const missed = removedStop(message, context.stops);
    // And sometimes a plain "May or June?", or it takes that for something else.
    const compare = readCompare(output.compare) ?? readPlainCompare(message, context.today);
    const stops = output.stops?.length ? output.stops.slice(0, MAX_STOPS * 2) : missed ? [missed] : null;
    return { ...output, dates: readDates(output.dates), compare: compare && { options: compare.options, nights: output.compare?.nights }, view: readView(output.view), request: readRequest(output.request), stops, answer: checkedAnswer(output.answer, message) };
  }
}

/** True at every step of a trip, also before there is anything to book. */
const APPROVAL_RULE =
  "I can't book or cancel anything from the chat. You approve each item and its price on the screen first.";
const BOOKING_CLAIM = /\b(booked|reserved|purchased|paid|cancell?ed)\b/i;

const CHANGED = "removed|deleted|dropped|skipped|added|included|changed|updated|adjusted|moved|switched|swapped|replaced|set|selected|chosen|chose|picked|saved|noted";
const CHANGING = "removing|deleting|dropping|skipping|adding|including|changing|updating|adjusting|moving|switching|swapping|replacing|setting|selecting|choosing|saving|noting";
const CHANGES = "remove|delete|drop|skip|add|include|change|update|adjust|move|switch|swap|replace|set|select|choose|pick|save|note";
/** Says that the trip changed or is about to. Only the code that changes it can know that. */
const CHANGE_CLAIM = new RegExp(
  [
    // "If we moved the trip" only explains something.
    `(?<!\\b(?:if|unless|whether) )\\b(?:I|we)(?:['’]ve| have)?(?: (?:just|now|already|also))* (?:${CHANGED})\\b`,
    `\\b(?:I|we)(?:['’]ll| will|['’]m going to| am going to) (?:${CHANGES})\\b`,
    `(?:^|[.!] )(?:(?:ok|okay|sure|alright|all right|great|understood|got it)[,.!]? )?(?:${CHANGING})\\b`,
    `\\b(?:I|we)(?:['’]m|['’]re| am| are) (?:now )?(?:${CHANGING})\\b`,
    `\\b(?:has|have) (?:now |just )?been (?:${CHANGED})\\b`,
    `\\b(?:is|are) now (?:${CHANGED})\\b`,
    "\\byou(?:['’]re| are)? now\\b",
    "\\byour (?:trip|plan|itinerary|stay)s? (?:is |are )?now\\b",
    "\\bno longer (?:go|going|visit|visiting|stay|staying|in your|part of|to)\\b",
    "^(?:done|all set)\\b",
  ].join("|"),
  "i",
);

/** Calls have no punctuation, so a question can also start like one or ask for advice directly. */
const QUESTION = /[?？]|^(?:(?:and|so|but|ok|okay|well|please|hey|hi|hello)[, ]+)*(?:(?:in|on|at|for|during|by|about|with|if) [^.]{1,40}?[, ]+)?(?:what|when|where|which|who|whose|why|how|is|are|was|were|do|does|did|can|could|should|would|will|has|have|tell me|explain|describe|recommend|suggest|(?:any|give me(?: some)?) (?:tips|ideas|advice))\b/i;
/** Needs no reply of its own. */
export const SMALL_TALK =
  /^(?:(?:hi|hello|hey|thanks|thank you|thx|ok|okay|great|perfect|cool|nice|good|there|so much|very much|a lot|for (?:your|the) help)(?:[ ,.!]+|$))+$/i;

/**
 * Passes on an answer only when the user asked something, and never one that
 * claims a change: the LLM writes "I removed it" without asking for the removal.
 */
export function checkedAnswer(answer: string | null, message: string): string | null {
  const safe = safeAnswer(answer);
  // What the code says instead of the answer is always true.
  if (!safe || safe !== answer?.trim()) return safe;
  // A watch in another currency gets an explanation.
  const isAsked = QUESTION.test(message.trim()) || namesOtherCurrency(message);
  return isAsked && !CHANGE_CLAIM.test(safe) ? safe : null;
}

/** The planner never needs a link in an answer. One could come from a provider's text. */
const LINK = /[a-z][a-z\d+.-]*:\/\/|\b(?:mailto|tel|javascript|data):|@|[\p{L}\p{N}-]+\.\p{L}[\p{L}\p{N}-]+/iu;
// The ideographic full stop between East Asian characters can end a sentence without a space.
const DOMAIN_IDEOGRAPHIC_DOT = /(?<![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])。|。(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu;
// Check for a whole domain suffix. An ideographic comma followed by text signals continuing prose.
const CJK_DOMAIN = /[\p{L}\p{N}-]。(?:中国|中國|台湾|台灣|香港|澳門|新加坡|公司|网络|网址|みんな|한국)(?![\p{L}\p{M}\p{N}-]|、\s*\p{L})/u;

/**
 * Replaces an answer that has any number, a link or claims a booking. The prompt
 * forbids them, but a prompt is not a guarantee.
 */
export function safeAnswer(answer: string | null): string | null {
  if (!answer?.trim()) return null;
  if (mayStatePrice(answer)) return "I'd rather not guess at numbers. I only quote prices from a real search.";
  if (BOOKING_CLAIM.test(answer)) return APPROVAL_RULE;
  const normalized = answer.normalize("NFKC").replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "");
  if (CJK_DOMAIN.test(normalized) || LINK.test(normalized.replace(DOMAIN_IDEOGRAPHIC_DOT, "."))) return "I can't share links in the chat. The ones on the screen come from the search.";
  return answer.trim();
}
