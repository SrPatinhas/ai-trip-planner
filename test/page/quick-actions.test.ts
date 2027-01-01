import { expect, it } from "vitest";
import { initialTripState, type TripState } from "../../src/agent/state";
import { quickActions } from "../../src/lib/quick-actions";

const details = {
  ...initialTripState.details,
  origin: "Lisbon",
  destination: "Rome",
  departOn: "2027-05-12",
  returnOn: "2027-05-16",
  travellers: 2,
  budget: 900,
  needsTransport: false,
};
const wishes = { stayType: "hotel", stayArea: "anywhere", nightlyBudget: 100 } as const;
const ready = { ...initialTripState.flights, status: "ready", options: [{ id: "1" }] };
const chosen = { ...ready, selectedId: "1" };
const failed = { ...initialTripState.flights, status: "failed" };
const item = { kind: "flight", status: "approval", approvalId: "a" };

const actions = (changes: object) => quickActions({ ...initialTripState, details, ...changes } as TripState);
const labels = (changes: object) => actions(changes).map(({ label }) => label);

it.each<[string, object, string[]]>([
  ["nothing while a detail has to be typed", { details: { ...details, budget: null } }, []],
  ["an answer about transport", { details: { ...details, needsTransport: null } }, ["Yes, I need transport", "No transport"]],
  ["a search that a restart cut off", {}, ["Search flights"]],
  ["another try after a failed search", { flights: failed }, ["Search flights again"]],
  ["the places that the name can mean", { flights: { ...failed, unclear: { place: "Rome", choices: ["Rome, Italy", "Rome, United States"] } } }, ["Rome, Italy", "Rome, United States"]],
  ["those places before an older list of stays", { stays: ready, flights: { ...failed, unclear: { place: "Rome", choices: ["Rome, Italy"] } } }, ["Rome, Italy"]],
  ["another try once that place has left the trip", { flights: { ...failed, unclear: { place: "Florence", choices: ["Florence, Italy"] } } }, ["Search flights again"]],
  ["nothing while a search runs", { flights: { ...failed, status: "searching" } }, []],
  ["another search while a list is open", { flights: ready }, ["Search again", "Try one week later"]],
  ["no more dates once there are some to compare", { flights: ready, alternatives: [{ id: "b" }] }, ["Search again"]],
  ["one more option while dates are compared", { flights: ready, comparing: true, alternatives: [{ id: "b" }] }, ["Try one week later"]],
  ["nothing when a week later is already there", { flights: ready, comparing: true, alternatives: [{ id: "b", departOn: "2027-05-19", returnOn: "2027-05-23" }] }, []],
  ["no other dates while the stay is booked", { flights: ready, booking: { id: "b", running: false, items: [{ kind: "stay", status: "booked" }] } }, ["Search again"]],
  ["nothing when all date options are there", { flights: ready, comparing: true, alternatives: [{ id: "b" }, { id: "c" }, { id: "d" }] }, []],
  ["the kind of place to stay", { flights: chosen }, ["Hotel", "Apartment", "Hostel"]],
  ["nothing while the area has to be typed", { flights: chosen, details: { ...details, stayType: "hotel" } }, []],
  ["another try for the stays", { flights: chosen, details: { ...details, ...wishes }, stays: failed }, ["Search stays again"]],
  ["the booking once all is chosen", { flights: chosen, stays: chosen, details: { ...details, ...wishes } }, ["Go to booking", "Find a cheaper flight", "Change the stay"]],
  ["an approval before an open list", { flights: ready, booking: { id: "b", running: true, items: [item] } }, ["Approve the flight"]],
  ["a booking that is not confirmed", { flights: chosen, booking: { id: "b", running: false, items: [{ ...item, status: "unknown" }] } }, ["Settle the flight"]],
  ["nothing while a booking runs", { flights: chosen, stays: chosen, booking: { id: "b", running: true, items: [{ ...item, status: "booking" }] } }, []],
])("offers %s", (_name, changes, expected) => expect(labels(changes)).toEqual(expected));

it("only shows the booking, and never starts or approves it", () => {
  for (const changes of [{ flights: chosen, stays: chosen, details: { ...details, ...wishes } }, { booking: { id: "b", running: true, items: [item] } }]) {
    const [first, ...others] = actions(changes);
    expect(first).toMatchObject({ kind: "planner", tab: "overview" });
    // The others only ask the agent something.
    expect(others.every(({ kind }) => kind === "say")).toBe(true);
  }
});

it("offers flight clarification ahead of a retained stay list, with booking approval still first", () => {
  const trip = {
    details: { ...details, destination: "Florence", ...wishes },
    flights: { ...failed, unclear: { place: "Florence", choices: ["Florence, Italy", "Florence, United States"] } },
    stays: ready,
  };
  expect(actions(trip)).toEqual(
    trip.flights.unclear.choices.map((name) => ({ kind: "place", field: "destination", name, label: name })),
  );
  expect(labels({ ...trip, booking: { id: "b", running: true, items: [item] } })).toEqual(["Approve the flight"]);
});
