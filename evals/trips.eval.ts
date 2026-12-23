import { describe, expect, it } from "vitest";
import { playTrip } from "./run";
import { testTrips } from "./trips";

/** The LLM may word a place differently, such as "Trastevere, Rome". */
const matches = (actual: unknown, expected: unknown): boolean =>
  typeof actual === "string" && typeof expected === "string"
    ? actual.toLowerCase().includes(expected.toLowerCase())
    : actual === expected;

describe("test trips with the real LLM", () => {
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
