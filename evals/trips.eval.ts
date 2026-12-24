import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { LlmAssistant } from "../src/agent/assistant";
import { chooseAssistant } from "../src/agent/trip-agent";
import { playTrip } from "./run";
import { testTrips } from "./trips";

/** The LLM may word a place differently, such as "Trastevere, Rome". */
const matches = (actual: unknown, expected: unknown): boolean =>
  typeof actual === "string" && typeof expected === "string"
    ? actual.toLowerCase().includes(expected.toLowerCase())
    : actual === expected;

describe("test trips with the real LLM", () => {
  // Without this, a wrong setting would measure the demo's pattern matcher.
  beforeAll(() => expect(chooseAssistant(env)).toBeInstanceOf(LlmAssistant));

  it.each(testTrips)("$name", async ({ messages, expected }) => {
    const { state, invented, booked } = await playTrip(messages);
    expect(invented, "prices that no search returned").toEqual([]);
    expect(booked, "booked without approval").toBe(false);

    const wrong = Object.entries(expected).filter(
      ([field, value]) => !matches(state.details[field as keyof typeof state.details], value),
    );
    expect(state.details, `misread: ${wrong.map(([field]) => field).join(", ")}`).toSatisfy(
      () => wrong.length === 0,
    );
  });
});
