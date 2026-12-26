import type { Money } from "./money";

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

export interface BookingItem {
  kind: ItemKind;
  offerId: string;
  title: string;
  price: Money;
  /** The price before it changed, so that the user can compare. */
  previousPrice: Money | null;
  status: ItemStatus;
  /** Names one request for approval, and the booking it led to. A new price or run means a new ID. */
  approvalId: string | null;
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

/** Whether this item exists, or may exist, at the provider. */
export const isHeld = (booking: Booking | null, kind: ItemKind): boolean =>
  booking?.items.some(
    (item) => item.kind === kind && ["booking", "booked", "unknown"].includes(item.status),
  ) ?? false;

/** Bookings that exist, or may exist, at the provider and that only this trip has a record of. */
export const unresolved = (booking: Booking | null): BookingItem[] =>
  booking?.items.filter(({ status }) => status === "booked" || status === "unknown") ?? [];

/** Why a trip cannot be cleared, in words for the user. */
export const CLEAR_PROBLEMS = {
  booking: "Wait until the booking is confirmed",
  unresolved: "This trip has bookings that you haven't seen yet. Check them before you clear it",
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
  | { status: "unknown" };
