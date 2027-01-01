import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { TripMap } from "../../src/components/trip-map";
import { emptyDetails } from "../../src/domain/trip";
import { DemoFlights } from "../../src/providers/demo-flights";

const LISBON = { code: "LIS", at: { lat: 38.78, lng: -9.14 } };
const MADRID = { code: "MAD", at: { lat: 40.47, lng: -3.56 } };
const ROME = { code: "FCO", at: { lat: 41.8, lng: 12.25 } };
const details = { ...emptyDetails, origin: "Lisbon", destination: "Rome", departOn: "2027-05-12", returnOn: "2027-05-16", travellers: 1 };
const trip: TripState = { ...initialTripState, details, spots: [{ name: "Lisbon", ...LISBON }, { name: "Rome", ...ROME, code: "ROM" }] };
const section = (name: string) => within(screen.getByRole("region", { name }));

it("previews the flight as a line, and shows the destination", () => {
  render(<TripMap trip={trip} />);
  const flight = section("Your flight");
  const map = flight.getByRole("group", { name: "Map of the flight from Lisbon to Rome" });
  expect(map.querySelectorAll("polyline")).toHaveLength(2);
  expect(flight.getByText(/Lisbon \(LIS\) to Rome \(ROM\)/).parentElement!.textContent).toMatch(/about 1,8\d0 km in a straight line/);
  expect(flight.getByText(/^A preview/)).toBeTruthy();
  expect(section("Rome").getByRole("link", { name: /Open a larger map/ }).getAttribute("href")).toContain("mlat=41.8000&mlon=12.2500");
  // A tab that is not open must load no pictures.
  expect([...map.querySelectorAll("img")].every((tile) => tile.getAttribute("loading") === "lazy")).toBe(true);
});

it("shows the stops of the chosen flight", async () => {
  const [offer] = await new DemoFlights().search({ ...details, origin: "Lisbon", destination: "Rome", departOn: details.departOn, returnOn: details.returnOn, travellers: 1 });
  const option = { ...offer!, airline: "Iberia", outbound: { ...offer!.outbound, stops: 1, durationMinutes: 300, path: [LISBON, MADRID, ROME] } };
  render(<TripMap trip={{ ...trip, flights: { ...trip.flights, status: "ready", options: [option], selectedId: option.id } }} />);
  const flight = section("Your flight");
  expect(flight.getByText("Iberia, 5h 00m, 1 stop in MAD")).toBeTruthy();
  expect(flight.getByRole("group").querySelectorAll("polyline")).toHaveLength(4);
  expect(flight.queryByText(/^A preview/)).toBeNull();
});

it("numbers the places of a trip with stops", () => {
  const stops = [{ id: "a", destination: "Florence, Italy", area: "anywhere", nights: 2 }];
  render(<TripMap trip={{ ...trip, stops, spots: [...trip.spots, { name: "Florence, Italy", code: null, at: { lat: 43.77, lng: 11.26 } }] }} />);
  expect(section("Where you stay").getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    expect.stringMatching(/^1\. Rome: /),
    expect.stringMatching(/^2\. Florence, about 2\d0 km from Rome: /),
  ]);
});

it("shows only the destination without a start, and nothing without both", () => {
  const { rerender, container } = render(<TripMap trip={{ ...trip, details: { ...details, origin: null } }} />);
  expect(screen.queryByRole("region", { name: "Your flight" })).toBeNull();
  expect(section("Rome")).toBeTruthy();
  rerender(<TripMap trip={initialTripState} />);
  expect(container.textContent).toBe("");
});
