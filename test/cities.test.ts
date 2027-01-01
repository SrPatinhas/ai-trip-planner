import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TripAgent } from "../src/agent/trip-agent";
import { chosenCity, type CityMatch, cityOf, endsWithCountry, findCity, withCountry } from "../src/domain/cities";
import { samePlace } from "../src/domain/stops";
import { DEPART, RETURN } from "./dates";

const airport = (city: string, country: string, code: string, name = `${city} Airport`): CityMatch => ({ city, country, code, name, isCity: false });
const city = (name: string, country: string, code: string): CityMatch => ({ city: name, country, code, name, isCity: true });
const codeOf = (name: string, matches: CityMatch[]) => {
  const found = findCity(name, matches);
  return found.status === "found" ? found.match.code : found.status === "unsure" ? found.choices : null;
};

// The answers and their order are the ones that Duffel gave on 31 December 2026.
const FLORENCE = [airport("Florence", "US", "FLO"), airport("Florence", "IT", "FLR", "Amerigo Vespucci Airport"), airport("Florencia", "CO", "FLA")];

describe("the place that a name means", () => {
  it("is asked for when several countries have it", () => {
    expect(findCity("Florence", FLORENCE)).toEqual({ status: "unsure", isShared: true, choices: ["Florence, United States", "Florence, Italy"] });
    expect(codeOf("birmingham", [airport("Birmingham", "US", "BHM"), airport("Birmingham", "GB", "BHX")])).toEqual([
      "Birmingham, United States",
      "Birmingham, United Kingdom",
    ]);
  });

  it("keeps airports in same-country namesakes distinct in the question and the answer", () => {
    const portland = [airport("Portland", "US", "PDX"), airport("Portland", "US", "PWM"), airport("Portland", "AU", "PTJ")];
    const choices = ["Portland (PDX), United States", "Portland (PWM), United States", "Portland, Australia"];
    expect(findCity("Portland", portland)).toEqual({ status: "unsure", isShared: true, choices });
    expect(codeOf("Portland, United States", portland)).toEqual(choices.slice(0, 2));
    expect(chosenCity("United States", choices)).toBeNull();
    expect(chosenCity("PWM", choices)).toBe(choices[1]);
    expect(codeOf(choices[1]!, portland)).toBe("PWM");
  });

  it("does not ask an empty question when the only close match lacks a country", () => {
    const matches = [{ ...airport("Lisbon", "PT", "LIS"), country: null }, airport("Luanda", "AO", "LAD")];
    expect(findCity("Lisboa", matches)).toEqual({ status: "none" });
  });

  it("is clear once the country is there, however it is written", () => {
    expect(codeOf("Florence, Italy", FLORENCE)).toBe("FLR");
    expect(codeOf("Florence Italy", FLORENCE)).toBe("FLR");
    expect(codeOf("Florence, USA", FLORENCE)).toBe("FLO");
    expect(codeOf("FLR", FLORENCE)).toBe("FLR");
  });

  it("is the large city, not a small namesake", () => {
    const paris = [city("Paris", "FR", "PAR"), airport("Paris", "FR", "CDG"), airport("Paros", "GR", "PAS")];
    expect(codeOf("Paris", paris)).toBe("PAR");
    expect(codeOf("London", [city("London", "GB", "LON"), airport("London", "CA", "YXU")])).toBe("LON");
    expect(codeOf("New York City", [city("New York", "US", "NYC"), airport("Newburgh", "US", "SWF")])).toBe("NYC");
  });

  it("asks before using a city whose country does not match the qualifier", () => {
    expect(findCity("Paris, Texas", [city("Paris", "FR", "PAR"), airport("Paris", "FR", "CDG")])).toEqual({
      status: "unsure", isShared: false, choices: ["Paris, France"],
    });
    expect(codeOf("Rome, Spain", [airport("Rome", "IT", "FCO")])).toEqual(["Rome, Italy"]);
  });

  it("can have other letters, or be the name of an airport or island", () => {
    expect(codeOf("Lisboa", [airport("Lisbon", "PT", "LIS")])).toBe("LIS");
    expect(codeOf("Malaga", [airport("Málaga", "ES", "AGP"), airport("Antananarivo", "MG", "TNR")])).toBe("AGP");
    expect(codeOf("Santorini", [airport("Thira", "GR", "JTR", "Santorini (Thira) International Airport")])).toBe("JTR");
    expect(codeOf("Heathrow", [airport("London", "GB", "LHR", "Heathrow Airport")])).toBe("LHR");
  });

  it("uses the named airport and asks about an unrecognised region even when the city has a code", () => {
    const london = [city("London", "GB", "LON"), airport("London", "GB", "LHR", "Heathrow Airport"), airport("London", "CA", "YXU")];
    expect(codeOf("London Heathrow", london)).toBe("LHR");
    expect(findCity("London Ontario", london)).toEqual({
      status: "unsure",
      isShared: false,
      choices: ["London, United Kingdom", "London, Canada"],
    });
  });

  it("is never just the most similar one", () => {
    expect(findCity("Siena", [airport("Staunton", "US", "SHD", "Shenandoah Valley Regional Airport"), airport("Johor Bahru", "MY", "JHB", "Senai International Airport")])).toEqual({ status: "none" });
    expect(findCity("Bali", [airport("Edremit", "TR", "EDO", "Balıkesir Koca Seyit Airport"), airport("Balikpapan", "ID", "BPN")])).toEqual({
      status: "unsure",
      isShared: false,
      choices: ["Balikpapan, Indonesia"],
    });
    expect(codeOf("Florence, France", FLORENCE)).toEqual(["Florence, United States", "Florence, Italy"]);
    expect(codeOf("Nowhere", [])).toBeNull();
  });
});

it("is not the whole city when more words are there", () => {
  const london = [city("London", "GB", "LON"), airport("London", "GB", "LHR", "Heathrow Airport"), airport("London", "CA", "YXU", "London International Airport")];
  expect(codeOf("London Heathrow", london)).toBe("LHR");
  expect(codeOf("London LHR", london)).toBe("LHR");
  expect(codeOf("London Ontario", london)).toEqual(["London, United Kingdom", "London, Canada"]);
});

it("is never guessed from a region that nothing confirms", () => {
  expect(findCity("Paris, Texas", [city("Paris", "FR", "PAR"), airport("Paris", "FR", "CDG")])).toEqual({ status: "unsure", isShared: false, choices: ["Paris, France"] });
  expect(codeOf("London, Ontario", [city("London", "GB", "LON"), airport("London", "CA", "YXU")])).toEqual(["London, United Kingdom", "London, Canada"]);
  const portlands = [airport("Portland", "US", "PDX"), airport("Portland", "US", "PWM")];
  expect(codeOf("Portland, Maine", portlands)).toBeNull();
  expect(codeOf("Portland, Maine, USA", portlands)).toBeNull();
  expect(codeOf("Portland, Maine, USA", [portlands[0]!])).toEqual(["Portland, United States"]);
});

it("compares the whole country qualifier", () => {
  expect(codeOf("Newcastle, New South Wales", [airport("Newcastle", "AU", "NTL"), airport("Newcastle", "GB", "NCL")]))
    .toEqual(["Newcastle, Australia", "Newcastle, United Kingdom"]);
  expect(codeOf("Apia, American Samoa", [airport("Apia", "WS", "APW")])).toEqual(["Apia, Samoa"]);
});

it("keeps the airport codes when the city and country are shared", () => {
  const portlands = [airport("Portland", "US", "PDX"), airport("Portland", "US", "PWM")];
  const choices = ["Portland (PDX), United States", "Portland (PWM), United States"];
  expect(codeOf("Portland, USA", portlands)).toEqual(choices);
  expect(chosenCity("United States", choices)).toBeNull();
  expect(chosenCity("United States", choices.slice(0, 1))).toBeNull();
  expect(chosenCity("PWM please", choices)).toBe(choices[1]);
  expect(codeOf(choices[1]!, portlands)).toBe("PWM");
  expect(codeOf(choices[1]!, portlands.slice(0, 1))).toBeNull();
});

it("does not offer an ambiguous city label when only one of its airport codes matches", () => {
  const portland = [airport("Portland", "US", "PWM"), airport("Portland", "US", "PDX")];
  expect(findCity("PDX, Oregon", portland)).toEqual({ status: "none" });
  expect(codeOf("PDX", portland)).toBe("PDX");
});

it("knows the countries by the names that people and providers use", () => {
  expect(endsWithCountry("London, UK", "GB")).toBe(true);
  expect(endsWithCountry("Paris, Texas, USA", "US")).toBe(true);
  expect(endsWithCountry("Florence", "IT")).toBe(false);
  expect(withCountry("Florence, Italy", "IT")).toBe("Florence, Italy");
  expect(withCountry("Florence", "IT")).toBe("Florence, Italy");
  expect(cityOf("Florence, Italy")).toBe("Florence");
  expect(samePlace("Florence, Italy", "florence")).toBe(true);
  expect(samePlace("Florence, Italy", "Florence, United States")).toBe(false);
});

it("understands the country as the answer", () => {
  const choices = ["Birmingham, United States", "Birmingham, United Kingdom"];
  expect(chosenCity("the one in the UK", choices)).toBe("Birmingham, United Kingdom");
  expect(chosenCity("United States please", choices)).toBe("Birmingham, United States");
  expect(chosenCity("let us think about it", choices)).toBeNull();
  expect(chosenCity("the UK, not the USA", choices)).toBeNull();
  expect(chosenCity("the U.S. one", choices)).toBe("Birmingham, United States");
  const florence = ["Florence, United States", "Florence, Italy"];
  expect(chosenCity("I live in Italy, going to the US one", florence)).toBeNull();
  expect(chosenCity("let us go to Italy", florence)).toBe("Florence, Italy");
});

it("is not chosen by a question, a refusal or another city", () => {
  const florence = ["Florence, United States", "Florence, Italy"];
  for (const answer of ["Is Italy warm?", "not Italy", "to Rome, Italy", "from Milan, Italy", "Italy?"]) expect(chosenCity(answer, florence)).toBeNull();
  for (const answer of ["Italy", "Yes, the one in Italy please.", "I meant Florence, Italy", "It's Italy", "I'm going to Italy", "I am going to Italy"]) expect(chosenCity(answer, florence)).toBe("Florence, Italy");
});

it("does not take a similar name for the place when there are others", () => {
  expect(codeOf("Grenada", [airport("St. George's", "GD", "GND", "Maurice Bishop International Airport"), airport("Granada", "ES", "GRX")])).toEqual(["Granada, Spain"]);
  expect(codeOf("Grenada", [airport("Granada", "ES", "GRX")])).toEqual(["Granada, Spain"]);
  expect(codeOf("Sevilla", [airport("Seville", "ES", "SVQ")])).toBe("SVQ");
});

describe("a trip to a name that several countries have", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A planner that searches with a pretended Duffel, and what it asked for. */
  async function start(destination = "Florence", suggestions = FLORENCE) {
    const routes: string[] = [];
    vi.stubGlobal("fetch", async (input: URL | string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname === "/places/suggestions") {
        const query = url.searchParams.get("query");
        const found = query === "Lisbon" ? [airport("Lisbon", "PT", "LIS")]
          : (query === "Rome" || query === "Rome, Italy") ? [airport("Rome", "IT", "FCO")]
          : (query === "Milan" || query === "Milan, Italy") ? [airport("Milan", "IT", "MXP")]
          : destination === "Portland" && query !== "Portland" ? suggestions.filter(({ code }) => code === query)
          : suggestions;
        return Response.json({ data: found.map((one) => ({ iata_code: one.code, iata_country_code: one.country, name: one.name, city_name: one.city, type: "airport" })) });
      }
      if (url.pathname === "/air/offer_requests") {
        routes.push(JSON.parse(init!.body as string).data.slices[0].destination);
        return Response.json({ data: { offers: [] } });
      }
      return Response.json({});
    });
    const agent = exports.TripAgent.getByName(crypto.randomUUID());
    await runInDurableObject(agent, (instance: TripAgent) => {
      Object.assign(instance, { env: { ...env, DEMO: "false", DUFFEL_ACCESS_TOKEN: "duffel_test_example" } });
    });
    await agent.updateDetails({ origin: "Lisbon", destination, departOn: DEPART, returnOn: RETURN, travellers: 1, budget: 900, needsTransport: false });
    const state = () => runInDurableObject(agent, (instance: TripAgent) => instance.state);
    return { agent, routes, state };
  }

  it("searches for no flights before the user says which one", async () => {
    const { agent, routes, state } = await start();
    expect(routes).toEqual([]);
    expect((await state()).messages.at(-1)!.text).toBe("There is more than one Florence. Do you mean “Florence, United States” or “Florence, Italy”?");
    await agent.updateDetails({ destination: "Florence, Italy" });
    expect(routes).toEqual(["FLR"]);
  });

  it("searches Duffel by the selected airport code for same-country namesakes", async () => {
    const { agent, routes, state } = await start("Portland", [airport("Portland", "US", "PDX"), airport("Portland", "US", "PWM"), airport("Portland", "AU", "PTJ")]);
    expect(routes).toEqual([]);
    expect((await state()).placeQuestion?.options.map(({ name }) => name)).toContain("Portland (PWM), United States");
    await agent.updateDetails({ destination: "Portland (PWM), United States" });
    expect(routes).toEqual(["PWM"]);
  });

  it("keeps another destination named in a reply and searches for flights there", async () => {
    const { agent, routes, state } = await start();
    await agent.sendMessage("to Rome, Italy");
    expect((await state()).details.destination).toBe("Rome");
    expect(routes).toEqual(["FCO"]);
  });

  it.each(["Milan", "Milan, Italy"])("does not use the country of a new origin as the destination answer (%s)", async (origin) => {
    const { agent, routes, state } = await start();
    const read = async () => ({ changes: { origin }, pick: null, watch: null, answer: null });
    await runInDurableObject(agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read } }));
    await agent.sendMessage("from Milan, Italy");
    expect((await state()).details).toMatchObject({ origin, destination: "Florence" });
    expect(routes).toEqual([]);
  });

  it("does not take the country for the other end of the trip", async () => {
    const { agent, state } = await start();
    const read = async () => ({ changes: { origin: "Italy" }, pick: null, watch: null, answer: null });
    await runInDurableObject(agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read } }));
    await agent.sendMessage("the one in Italy");
    expect((await state()).details).toMatchObject({ origin: "Lisbon", destination: "Florence, Italy" });
  });

  it.each(["Portland", "Portland, United States", "USA"])("keeps the selected airport when the assistant extracts %s", async (destination) => {
    const { agent, routes, state } = await start("Portland", [airport("Portland", "US", "PDX"), airport("Portland", "US", "PWM")]);
    const read = async () => ({ changes: { destination }, pick: null, watch: null, answer: null });
    await runInDurableObject(agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read } }));
    await agent.sendMessage("PWM please");
    expect((await state()).details.destination).toBe("Portland (PWM), United States");
    expect(routes).toEqual(["PWM"]);
  });

  it.each(["origin", "destination"])("asks again if the assistant puts the country in %s", async (field) => {
    const { agent, routes, state } = await start("Portland", [airport("Portland", "US", "PDX"), airport("Portland", "US", "PWM")]);
    const read = async (message: string) => ({
      changes: message === "I'm leaving from Rome" ? { origin: "Rome" } : { [field]: "USA" },
      pick: null, watch: null, answer: null,
    });
    await runInDurableObject(agent, (instance: TripAgent) => void Object.assign(instance, { assistant: { read } }));
    await agent.sendMessage("United States");
    expect((await state()).details).toMatchObject({ origin: "Lisbon", destination: "Portland" });
    expect((await state()).messages.at(-1)!.text).toMatch(/Portland \(PDX\).*Portland \(PWM\)/);
    expect(routes).toEqual([]);
    await agent.sendMessage("I'm leaving from Rome");
    expect((await state()).details).toMatchObject({ origin: "Rome", destination: "Portland" });
  });

  it("takes the country as the answer in the chat", async () => {
    const { agent, routes, state } = await start();
    await agent.sendMessage("Italy");
    expect((await state()).details).toMatchObject({ origin: "Lisbon", destination: "Florence, Italy" });
    expect(routes).toEqual(["FLR"]);
  });

  it("keeps a change to another city in one of the offered countries", async () => {
    const { agent, routes, state } = await start();
    await runInDurableObject(agent, (instance: TripAgent) => {
      Object.assign(instance, {
        assistant: { read: async () => ({ changes: { destination: "Rome, Italy" }, pick: null }) },
      });
    });
    await agent.sendMessage("Actually let's go to Rome, Italy instead");
    expect((await state()).details.destination).toBe("Rome, Italy");
    expect(routes).toEqual(["FCO"]);
  });
});
