/**
 * Daily limits, reset at 00:00 UTC. "browser" limits one visitor. "total"
 * covers everyone, so strangers cannot use up the accounts behind the app.
 */
export const DAILY_LIMITS = {
  /** Each message is one LLM call of about 45 Neurons, so 200 stay near the 10,000 free ones. */
  messages: { browser: 60, total: 200 },
} as const;

export type Limited = keyof typeof DAILY_LIMITS;

const NAMES: Record<Limited, string> = {
  messages: "messages",
};

export const limitMessage = (what: Limited): string =>
  `This demo has reached its daily limit for ${NAMES[what]}. It resets at midnight UTC.`;
