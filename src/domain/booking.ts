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
  /** Names one request for approval. A new price means a new ID. */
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

/** What the user sends when they tap "Approve". */
export type Approval<Party> = { approved: true; price: Money; party: Party } | { approved: false };

export type BookResult =
  | { status: "booked"; id: string; reference: string }
  | { status: "price-changed"; price: Money }
  | { status: "failed"; problem: string }
  | { status: "unknown" };
