import type { Limited } from "./limits";

/** What the AI did in a day, in the units that Cloudflare charges. */
export interface AiUse {
  /** Tokens that the LLM read and wrote. */
  read: number;
  written: number;
  /** Seconds of speech that were listened to, and characters that were spoken. */
  listened: number;
  spoken: number;
  /** Neurons on top of that, for speech models that cost more than the English ones. */
  extra: number;
}

export const noAiUse: AiUse = { read: 0, written: 0, listened: 0, spoken: 0, extra: 0 };

/** What Workers AI gives every account each day. */
export const FREE_NEURONS = 10_000;

/** https://developers.cloudflare.com/workers-ai/platform/pricing/, read on 1 January 2027: Llama 3.3 70B, Flux and Aura 1. */
const NEURONS = { read: 26_668 / 1e6, written: 204_805 / 1e6, listened: 700 / 60, spoken: 1_363.64 / 1000 } as const satisfies Omit<AiUse, "extra">;
/** The same for calls in other languages: Nova 3 over a WebSocket, and Aura 2. */
const OTHER_NEURONS = { listened: 836.36 / 60, spoken: 2_727.27 / 1000 } as const;

/** What a model for another language costs on top of the English one. */
export const extraFor = ({ listened = 0, spoken = 0 }: Partial<AiUse>): number =>
  listened * (OTHER_NEURONS.listened - NEURONS.listened) + spoken * (OTHER_NEURONS.spoken - NEURONS.spoken);

/** What the answers in the chat and the speech of calls cost. Cloudflare doesn't say it with an answer, so this is an estimate. */
export function neurons(use: AiUse): { chat: number; calls: number } {
  return {
    chat: use.read * NEURONS.read + use.written * NEURONS.written,
    calls: use.listened * NEURONS.listened + use.spoken * NEURONS.spoken + use.extra,
  };
}

export interface DailyUsage {
  /** What everyone on the site used, or null when it runs without AI. */
  ai: (AiUse & { usedUp: boolean }) | null;
  /** What this browser can still do today. It can be less than its own share, when others used up the total. */
  left: Record<Limited, number>;
}

/** When the daily limits start again. */
export const nextReset = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
