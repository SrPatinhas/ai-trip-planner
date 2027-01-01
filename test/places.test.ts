import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TripAgent } from "../src/agent/trip-agent";
import { LivePlaces, placeProvider } from "../src/providers/places";

const file = {
  thumburl: "https://thumb.wikimedia.org/nice.jpg?utm_source=x",
  descriptionurl: "https://commons.wikimedia.org/wiki/File:Nice.jpg",
  extmetadata: { Artist: { value: '<a href="//x">Jo &amp; <b>Co</b></a>' }, LicenseShortName: { value: "CC BY-SA 4.0" } },
};
const nice = { title: "Nice", index: 1, pageimage: "Nice.jpg", coordinates: [{ country: "FR", lat: 43.7, lon: 7.27 }] };

/** Answers the search with these articles, and the question about the photo with this file. */
function wikipedia(pages: object[], image: object | null = file) {
  const asked: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    asked.push(url);
    const isSearch = url.searchParams.get("generator") === "search";
    return Response.json({ query: { pages: isSearch ? pages : [image ? { imageinfo: [image] } : { missing: true }] } });
  });
  return asked;
}
const find = (country: string | null = "FR", name = "Nice") => new LivePlaces(async () => country).find(name);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("looking up a destination", () => {
  it("finds the country, and a photo with its credit as plain text", async () => {
    const asked = wikipedia([nice]);
    expect(await find()).toEqual({
      name: "Nice",
      country: "FR",
      photo: { url: "https://thumb.wikimedia.org/nice.jpg", author: "Jo & Co", license: "CC BY-SA 4.0", page: file.descriptionurl },
      at: { lat: 43.7, lng: 7.27 },
    });
    expect(asked.every(({ hostname }) => hostname === "en.wikipedia.org")).toBe(true);
  });

  it("only takes an article about a place in that country", async () => {
    const other = { ...nice, title: "The Nice", coordinates: undefined };
    const asked = wikipedia([{ ...nice, index: 3 }, other, { ...nice, index: 2, pageimage: "Other.jpg", coordinates: [{ country: "US" }] }]);
    expect((await find())!.photo).not.toBeNull();
    expect(asked[1]!.searchParams.get("titles")).toBe("File:Nice.jpg");
  });

  it("does not take an exact-title match without a country on its coordinates", async () => {
    const described = { ...nice, coordinates: [{}], description: "City in Southern France" };
    const asked = wikipedia([described]);
    expect((await find("FR", "nice")).photo).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it.each([
    ["a map or a logo", { ...nice, pageimage: "Nice.svg" }, file],
    ["a photo without an author", nice, { ...file, extmetadata: { LicenseShortName: { value: "CC0" } } }],
    ["a photo from elsewhere", nice, { ...file, thumburl: "https://evil.test/nice.jpg" }],
    ["a link to elsewhere", nice, { ...file, descriptionurl: "javascript:alert(1)" }],
    ["a missing file", nice, null],
  ])("shows no photo for %s", async (_name, article, image) => {
    wikipedia([article], image);
    expect(await find()).toEqual({ name: "Nice", country: "FR", photo: null, at: { lat: 43.7, lng: 7.27 } });
  });

  it("shows letters in a credit that are written as numbers", async () => {
    const credit = (value: string) => ({ ...file, extmetadata: { ...file.extmetadata, Artist: { value } } });
    for (const name of ["Jos&#233; &#39;S&#39;", "Jos&#xE9; &#x27;S&#x27;"]) {
      wikipedia([nice], credit(name));
      expect((await find()).photo!.author).toBe("José 'S'");
    }
    wikipedia([nice], credit("A&#99999999999;B"));
    expect((await find()).photo!.author).toBe("A&#99999999999;B");
  });

  it("asks Cloudflare to keep answers for a day, but not failures", async () => {
    const kept: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: URL, init: RequestInit) => {
      kept.push(init.cf);
      return Response.json({ query: { pages: [] } });
    });
    await find();
    expect(kept).toEqual([{ cacheEverything: true, cacheTtlByStatus: { "200-299": 86_400, "300-599": -1 } }]);
  });

  it("says so when a stay search can't know the country", async () => {
    const places = (country: string | null) => new LivePlaces(async () => country);
    expect(await places("IT").countryOf("Rome")).toBe("IT");
    await expect(places(null).countryOf("Rome")).rejects.toThrow(/which country Rome is in.*"City, Country"/);
  });

  it("tries again when Wikipedia is too busy", async () => {
    wikipedia([nice]);
    const answer = globalThis.fetch;
    let refusals = 1;
    vi.stubGlobal("fetch", async (url: URL) => (refusals-- > 0 ? new Response(null, { status: 429 }) : answer(url)));
    expect(await find()).toMatchObject({ at: { lat: 43.7, lng: 7.27 }, photo: { author: "Jo & Co" } });
  });

  it("asks for no photo without a country", async () => {
    const asked = wikipedia([nice]);
    expect(await find(null)).toEqual({ name: "Nice", country: null, photo: null, at: null });
    expect(asked).toEqual([]);
  });

  it("keeps the country when Wikipedia is down", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("Too many requests", { status: 429 }));
    expect(await find()).toEqual({ name: "Nice", country: "FR", photo: null, at: null });
  });

  it("asks no service in demo mode", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await placeProvider({ DEMO: "true" } as Env).find("Rome")).toEqual({ name: "Rome", country: "IT", photo: null });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("follows the destination of the trip", async () => {
    const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
    const place = () => runInDurableObject(agent, (instance: TripAgent) => instance.state.place);
    await agent.updateDetails({ destination: "Rome" });
    await vi.waitFor(async () => expect(await place()).toMatchObject({ name: "Rome", country: "IT" }));
    await agent.updateDetails({ destination: "Paris" });
    await vi.waitFor(async () => expect(await place()).toMatchObject({ name: "Paris", country: "FR" }));
  });
});
