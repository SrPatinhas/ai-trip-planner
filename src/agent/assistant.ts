import { createAI } from "agents/models/ai-sdk";
import { generateText, type LanguageModel, Output } from "ai";
import { z } from "zod";
import type { DetailChanges, DetailField, TripDetails } from "../domain/trip";
import { questionFor, STAY_TYPES } from "../domain/trip";
import { type WatchRequest, watchRequestSchema } from "../domain/watch";
import { readMessagePrompt } from "./prompts";
import type { ChatMessage } from "./state";

export interface Reading {
  changes: DetailChanges;
  /** The number of the option the user picked from the list on screen, starting at 1. */
  pick: number | null;
  /** A request to watch the price, if the message has one. */
  watch: WatchRequest | null;
  /** A reply to something the user asked, if anything. */
  answer: string | null;
}

export interface ReadingContext {
  today: string;
  details: TripDetails;
  /** The detail the planner last asked for. */
  asked: DetailField | null;
  /** The options on screen that the user can pick from, one line each. */
  options: string[];
  /** Earlier messages, oldest first. */
  history: ChatMessage[];
}

/** Turns a message into data. The agent decides what to do with it. */
export interface Assistant {
  read(message: string, context: ReadingContext): Promise<Reading>;
}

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
  watch: watchRequestSchema.nullable(),
  answer: z.string().nullable(),
});

export class LlmAssistant implements Assistant {
  constructor(private readonly model: LanguageModel) {}

  static onWorkersAI(binding: Ai): LlmAssistant {
    return new LlmAssistant(createAI({ binding })(MODEL));
  }

  async read(message: string, context: ReadingContext): Promise<Reading> {
    const { output } = await generateText({
      model: this.model,
      output: Output.object({ schema: readingSchema }),
      system: readMessagePrompt(
        context.today,
        context.details,
        context.asked && questionFor(context.asked),
        context.options,
      ),
      messages: [
        ...context.history.slice(-HISTORY_LENGTH).map(({ role, text }) => ({ role, content: text })),
        { role: "user" as const, content: message },
      ],
      temperature: 0,
      maxOutputTokens: 400,
      maxRetries: 1,
      timeout: 30_000,
    });
    return { ...output, answer: safeAnswer(output.answer) };
  }
}

const PRICE = /[€$£]\s?\d|\d\s?(€|\$|£|eur\b|euros?\b|usd\b|dollars?\b|gbp\b|pounds?\b)/i;
const BOOKING_CLAIM = /\b(booked|reserved|purchased|paid|cancell?ed)\b/i;

/**
 * Replaces an answer that gives a price or claims a booking. The prompt
 * forbids both, but a prompt is not a guarantee.
 */
export function safeAnswer(answer: string | null): string | null {
  if (!answer?.trim()) return null;
  if (PRICE.test(answer)) return "I can only quote prices from a real search, so I'd rather not guess.";
  if (BOOKING_CLAIM.test(answer)) return "The Booking section on the screen shows what is booked.";
  return answer.trim();
}
