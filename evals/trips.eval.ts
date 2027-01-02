import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { LlmAssistant } from "../src/agent/assistant";
import { chooseAssistant } from "../src/agent/trip-agent";
import { LlmGuide } from "../src/agent/guide";
import { type DiscoverRequest, nextMonths } from "../src/domain/discovery";
import { Wikivoyage } from "../src/providers/web";
import { simple } from "../src/domain/cities";
import { arrange } from "../src/domain/list-view";
import { playTrip } from "./run";
import { testTrips } from "./trips";

/** The LLM may word a place differently, such as "Trastevere, Rome", or leave out an accent. */
const matches = (actual: unknown, expected: unknown): boolean =>
  typeof actual === "string" && typeof expected === "string"
    ? simple(actual).includes(simple(expected))
    : actual === expected;

describe("test trips with the real LLM", () => {
  // Without this, a wrong setting would measure the demo's pattern matcher.
  beforeAll(() => expect(chooseAssistant(env)).toBeInstanceOf(LlmAssistant));

  it.each(testTrips)("$name", async ({ messages, language, expected, stops, flights, hasFlight, compared, month, discovers }) => {
    const { state, invented, claimed, booked } = await playTrip(messages, undefined, language);
    expect(invented, "prices that no search returned").toEqual([]);
    expect(claimed, "changes that did not happen").toEqual([]);
    expect(booked, "booked without approval").toBe(false);

    if (stops) expect(state.stops.map(({ destination, nights }) => ({ destination, nights }))).toEqual(stops);
    if (compared) expect(state.research?.options.map(({ label }) => label)).toEqual(compared);
    if (discovers) expect(state.discovering, "offers no surprise").toBe(true);
    if (month) expect(state.details.departOn, "another month").toMatch(new RegExp(`^${month}-`));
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

describe("ideas from the real LLM, with pages of the real travel guide", () => {
  const today = new Date().toISOString().slice(0, 10);
  const months = nextMonths(today);
  const request: DiscoverRequest = { known: "month", place: null, month: months[4]!, departOn: null, nights: 4, origin: "Lisbon", travellers: 2, mood: "quiet" };

  it.each([
    { name: "a place for a month", request, language: "en" as const },
    { name: "a place for a month, in Portuguese", request: { ...request, mood: "nature" as const }, language: "pt" as const },
    { name: "the best months for a place", request: { ...request, known: "place" as const, place: "Tbilisi, Georgia", month: null, mood: null }, language: "en" as const },
  ])("$name", async ({ request, language }) => {
    const pages = await new Wikivoyage().pages(request);
    const input = { request, pages, months: request.place ? months.map((month) => ({ month, weather: null })) : [], seen: [], language };
    const ideas = await LlmGuide.onWorkersAI(env.AI!).suggest(input, () => {});
    console.log(JSON.stringify(ideas, null, 1));
    // Numbers, prices, links and unknown months are gone by now, so this counts what is left to show.
    expect(ideas.length).toBeGreaterThanOrEqual(3);
    expect(ideas.every(({ title, todo }) => title && todo.length > 0), "left out too much").toBe(true);
  });
});
