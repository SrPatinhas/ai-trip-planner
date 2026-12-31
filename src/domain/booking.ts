import type { Money } from "./money";
import { FIRST_STAY, stayKeys, type Stop } from "./stops";
import type { DetailField } from "./trip";

export const ITEM_KINDS = ["flight", "stay"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export type ItemStatus =
  | "waiting"
  /** Checking that the price still holds. */
  | "checking"
  /** Waiting for the user's tap. */
  | "approval"
  | "booking"
  | "booked"
  | "failed"
  /** The provider did not confirm either way. It may be booked, so never try it again. */
  | "unknown"
  | "cancelled";

/**
 * What can follow each status. Messages from the workflow can arrive late or
 * twice, so anything else is ignored. A booked item only ever gets cancelled.
 */
const NEXT: Record<ItemStatus, readonly ItemStatus[]> = {
  waiting: ["checking", "failed"],
  checking: ["approval", "failed"],
  approval: ["booking", "checking", "failed"],
  // Back to checking when the price changed after the approval.
  booking: ["booked", "failed", "unknown", "checking"],
  booked: ["cancelled"],
  // The provider's answer can still arrive, or the user finds out that nothing was booked.
  unknown: ["booked", "failed"],
  failed: [],
  cancelled: [],
};

export const canFollow = (from: ItemStatus, to: ItemStatus): boolean => NEXT[from].includes(to);

/** How long the user has to answer a request for approval. */
export const APPROVAL_MINUTES = 30;
export const APPROVAL_ENDED = "The time to approve this is over, so it is not booked";

export interface BookingItem {
  /** Tells the stays of a trip apart. Without one, the kind is the key. */
  key?: string;
  kind: ItemKind;
  /** Where the stay is, when the trip has several. */
  place?: string | null;
  offerId: string;
  title: string;
  /** What exactly is approved: times and dates, or the room and its conditions. Older bookings have none. */
  facts?: string[];
  /** What the search said about changing and cancelling it. */
  terms?: string;
  /** Collected by the stay on arrival, on top of `price`. */
  payAtStay?: Money | null;
  price: Money;
  /** The price before it changed, so that the user can compare. */
  previousPrice: Money | null;
  status: ItemStatus;
  /** Names one request for approval, and the booking it led to. A new price or run means a new ID. */
  approvalId: string | null;
  /** When the request for approval ends, in UTC. */
  approveBy?: string | null;
  /** The provider's ID, used to cancel. */
  providerId: string | null;
  /** The confirmation code to show. */
  reference: string | null;
  problem: string | null;
}

export interface Booking {
  id: string;
  /** True while the workflow is going through the items. */
  running: boolean;
  items: BookingItem[];
}

export const itemKey = ({ key, kind }: Pick<BookingItem, "key" | "kind">): string => key ?? kind;
/** "stay in Florence", for sentences about one item. */
export const itemName = ({ kind, place }: Pick<BookingItem, "kind" | "place">): string => (place ? `${kind} in ${place}` : kind);

/** The items that exist, or may exist, at the provider. */
export const heldItems = (booking: Booking | null): BookingItem[] =>
  booking?.items.filter(({ status }) => ["booking", "booked", "unknown"].includes(status)) ?? [];
export const isHeld = (booking: Booking | null, key: string): boolean => heldItems(booking).some((item) => itemKey(item) === key);

/** The details that a flight and a stay were booked with. The planner refuses to change them. */
const BOOKED_WITH: Record<ItemKind, readonly DetailField[]> = {
  flight: ["origin", "destination", "departOn", "returnOn", "travellers"],
  stay: ["destination", "departOn", "returnOn", "travellers"],
};
export function lockedFields({ booking, stops }: { booking: Booking | null; stops: Stop[] }): DetailField[] {
  const items = heldItems(booking);
  const fields = new Set(items.flatMap(({ kind }) => BOOKED_WITH[kind]));
  const keys = new Set(items.map(itemKey));
  if (keys.has(FIRST_STAY)) fields.add("stayArea");
  if (stayKeys({ stops }).every((key) => keys.has(key))) {
    fields.add("stayType");
    fields.add("nightlyBudget");
  }
  return [...fields];
}

/** An item that the provider neither confirmed nor refused. Nothing else is booked until that is settled. */
export const unconfirmed = (booking: Booking | null): BookingItem | null =>
  booking?.items.find(({ status }) => status === "unknown") ?? null;

/** Bookings that exist, or may exist, at the provider and that only this trip has a record of. */
export const unresolved = (booking: Booking | null): BookingItem[] =>
  booking?.items.filter(({ status }) => status === "booked" || status === "unknown") ?? [];

/** Why a trip cannot be cleared, in words for the user. */
export const CLEAR_PROBLEMS = {
  booking: "Wait until the booking is confirmed",
  unresolved: "This trip has bookings that you haven't seen yet. Check them before you delete it",
} as const;

/** Why nothing is booked before the browser says that it saved its ID. */
export const TRIP_NOT_SAVED =
  "I can't book here, because this browser hasn't saved the trip. After a refresh, you couldn't cancel the booking";

/** What the user sends when they tap "Approve". */
export type Approval<Party> = { approved: true; price: Money; party: Party } | { approved: false };

export type BookResult =
  | { status: "booked"; id: string; reference: string }
  | { status: "price-changed"; price: Money }
  | { status: "failed"; problem: string }
  /** With the provider's ID, when it gave one, to look the booking up. */
  | { status: "unknown"; id?: string };
