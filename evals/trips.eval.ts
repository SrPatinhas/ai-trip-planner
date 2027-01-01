import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { LlmAssistant } from "../src/agent/assistant";
import { chooseAssistant } from "../src/agent/trip-agent";
import { arrange } from "../src/domain/list-view";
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

  it.each(testTrips)("$name", async ({ messages, expected, stops, flights, hasFlight }) => {
    const { state, invented, claimed, booked } = await playTrip(messages);
    expect(invented, "prices that no search returned").toEqual([]);
    expect(claimed, "changes that did not happen").toEqual([]);
    expect(booked, "booked without approval").toBe(false);

    if (stops) expect(state.stops.map(({ destination, nights }) => ({ destination, nights }))).toEqual(stops);
    if (hasFlight) expect(state.flights.selectedId, "lost the flight").not.toBeNull();
    if (flights) {
      expect(state.views.flights).toEqual(flights);
      const [cheapest] = arrange("flights", state.flights.options, { ...flights, sort: "cheapest" });
      expect(state.flights.selectedId, "not the cheapest that fits").toBe(cheapest?.id);
    }

    const wrong = Object.entries(expected).filter(
      ([field, value]) => !matches(state.details[field as keyof typeof state.details], value),
    );
    expect(state.details, `misread: ${wrong.map(([field]) => field).join(", ")}`).toSatisfy(
      () => wrong.length === 0,
    );
  });
});
