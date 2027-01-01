import { itemKey, itemName, type ItemStatus } from "../domain/booking";
import { formatMoney } from "../domain/format";
import { stayKeys } from "../domain/stops";
import { optionDates } from "./date-options";
import { isTripBooked } from "./experiences";
import { type Choice, selected, stayOf, stayPlace, type TripState } from "./state";

export type ActivityType =
  | "created"
  | "destination"
  | "dates"
  | "dates-added"
  | "selected"
  | "price"
  | "booked"
  | "not-booked"
  | "unconfirmed"
  | "cancelled"
  | "experience-added"
  | "experience-removed"
  | "completed";

/** Something that really happened to the trip. */
export interface Activity {
  id: string;
  /** In UTC. */
  at: string;
  type: ActivityType;
  /** The part of the trip that it is about: "trip", "experience", or the key of a flight or stay. */
  part: string;
  text: string;
  /** The value before and after, when there is one. */
  from?: string | null;
  to?: string | null;
}
type Happened = Omit<Activity, "id" | "at">;

/** Older ones go. The list travels to the page with every change of the trip. */
export const MAX_ACTIVITY = 60;

const RESULTS: Partial<Record<ItemStatus, [ActivityType, string]>> = {
  booked: ["booked", "booked (test)"],
  failed: ["not-booked", "not booked"],
  unknown: ["unconfirmed", "not confirmed by the provider"],
  cancelled: ["cancelled", "booking cancelled"],
};

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What happened between two states of the trip. Every change goes through one
 * method of the agent, which asks this, so that an event can't be forgotten and
 * none is made up: it makes no difference whether a tap, a message or a call
 * caused it.
 */
export function activityBetween(before: TripState, after: TripState): Happened[] {
  const events: Happened[] = [];
  const [old, now] = [before.details, after.details];
  if (now.destination && old.destination !== now.destination) {
    const isFirst = !old.destination && !before.activity.some(({ type }) => type === "created");
    events.push(
      isFirst
        ? { type: "created", part: "trip", text: "Trip created", to: now.destination }
        : { type: "destination", part: "trip", text: "Destination changed", from: old.destination, to: now.destination },
    );
  }
  const isSwapped = before.option.id !== after.option.id;
  if (old.departOn && old.returnOn && now.departOn && now.returnOn && (old.departOn !== now.departOn || old.returnOn !== now.returnOn)) {
    const named = (trip: TripState) => `${isSwapped ? `option ${trip.option.letter}, ` : ""}${optionDates(trip.details)}`;
    events.push({ type: "dates", part: "trip", text: "Travel dates changed", from: named(before), to: named(after) });
  }
  // Another option brings its own choices along. Nobody made them just now.
  if (!isSwapped) {
    for (const option of after.alternatives) {
      if (before.alternatives.some(({ id }) => id === option.id)) continue;
      events.push({ type: "dates-added", part: "trip", text: `Date option ${option.letter} added`, to: optionDates(option) });
    }
    events.push(...chosen(before, after, "flight", "Flight", before.flights, after.flights, ({ airline }) => airline));
    for (const key of stayKeys(after)) {
      const place = stayPlace(after, key);
      events.push(...chosen(before, after, key, place ? `Stay in ${place}` : "Stay", stayOf(before, key), stayOf(after, key), ({ name }) => name));
    }
  }
  if (before.booking !== after.booking) {
    for (const item of after.booking?.items ?? []) {
      const key = itemKey(item);
      const last = before.booking?.items.find((candidate) => itemKey(candidate) === key);
      const name = capital(itemName(item));
      if (item.previousPrice && last?.approvalId !== item.approvalId) {
        events.push({ type: "price", part: key, text: `${name}: new price before booking`, from: formatMoney(item.previousPrice), to: formatMoney(item.price) });
      }
      const result = last && last.status !== item.status && RESULTS[item.status];
      if (result) events.push({ type: result[0], part: key, text: `${name} ${result[1]}`, to: `${item.title}, ${formatMoney(item.price)}` });
    }
    if (!isTripBooked(before) && isTripBooked(after)) events.push({ type: "completed", part: "trip", text: "Everything is booked (test)" });
  }
  if (before.added !== after.added) {
    for (const { id, title } of after.added) {
      if (!before.added.some((one) => one.id === id)) events.push({ type: "experience-added", part: "experience", text: "Experience added", to: title });
    }
    for (const { id, title } of before.added) {
      if (!after.added.some((one) => one.id === id)) events.push({ type: "experience-removed", part: "experience", text: "Experience removed", from: title });
    }
  }
  return events;
}

function chosen<Option extends { id: string; price: Parameters<typeof formatMoney>[0] }>(
  before: TripState,
  after: TripState,
  part: string,
  name: string,
  old: Choice<Option>,
  now: Choice<Option>,
  nameOf: (option: Option) => string,
): Happened[] {
  const option = selected(now);
  // A new price for the same choice is no new choice.
  if (old === now || !option || (old.selectedId === now.selectedId && old.searchId === now.searchId)) return [];
  const said = (one: Option) => `${nameOf(one)}, ${formatMoney(one.price)}`;
  const last = selected(old);
  // A new search forgets the choice before it, but the list still knows it.
  const isSamePlan = before.details.destination === after.details.destination;
  const logged = isSamePlan ? before.activity.findLast((one) => one.type === "selected" && one.part === part)?.to : null;
  return [{ type: "selected", part, text: `${name} selected`, from: last ? said(last) : (logged ?? null), to: said(option) }];
}
