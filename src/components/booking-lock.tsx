import { Lock } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import type { TripState } from "../agent/state";
import { type BookingItem, heldItems, itemKey, itemName } from "../domain/booking";
import { formatMoney } from "../domain/format";
import { FIRST_STAY } from "../domain/stops";
import { ActionButton } from "./action-button";
import { Hint } from "./section";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "./ui/alert-dialog";
import { Button } from "./ui/button";

/** What keeps a part of the trip as it is. */
export interface BookingLock {
  item: BookingItem;
  /** What else is booked, or may be. */
  others: BookingItem[];
  /** Whether nothing else is going on, so that the booking can be cancelled. */
  idle: boolean;
  /** Resolves to why nothing was cancelled, or to null. */
  onCancel: (approvalId: string) => Promise<string | null>;
}

/** The lock on one part of the trip, or null when it can change freely. */
export function lockOn(trip: Pick<TripState, "booking" | "busy">, key: string, online: boolean, onCancel: BookingLock["onCancel"]): BookingLock | null {
  const { booking, busy } = trip;
  const held = heldItems(booking);
  const item = held.find((candidate) => itemKey(candidate) === key);
  if (!item) return null;
  return { item, others: held.filter((other) => other !== item), idle: online && !busy && !booking?.running, onCancel };
}

/** Whether cancelling is the way to change this part. For anything else, the planner says why it can't change. */
export const canCancel = ({ item, idle }: BookingLock): boolean => item.status === "booked" && item.approvalId !== null && idle;

export const LockNote = ({ children }: { children: ReactNode }) => (
  <p className="flex w-full items-start gap-2 rounded-lg bg-success-soft p-3 text-[0.8125rem]">
    <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
    <span className="min-w-0">{children}</span>
  </p>
);

/** What a lock means, above a list whose choice is booked. */
export const lockSaid = ({ item }: BookingLock): string => {
  if (item.status === "booked") return `Your ${itemName(item)} is booked. You can still compare. To change it, you have to cancel its booking first.`;
  return item.status === "unknown"
    ? `Your ${itemName(item)} may be booked. Settle it in the overview before you change it.`
    : `Your ${itemName(item)} is being booked, so it can't change now.`;
};

function effects({ item, others }: BookingLock): string[] {
  const isFlight = item.kind === "flight";
  const unchanged = (status: BookingItem["status"], description: string) => {
    const items = others.filter((other) => other.status === status);
    const names = new Intl.ListFormat("en").format(items.map((other) => `the ${itemName(other)}`));
    return items.length > 0 ? [`${names[0]!.toUpperCase()}${names.slice(1)} ${items.length === 1 ? "stays" : "stay"} ${description}.`] : [];
  };
  const firstStay = others.find((other) => itemKey(other) === FIRST_STAY);
  return [
    "The provider may keep part of the price, or all of it.",
    isFlight ? "The flights that were found go too. You search again and choose a new one." : "You can then choose another place to stay from the list.",
    ...unchanged("booked", "as booked"),
    ...unchanged("unknown", "unconfirmed and unchanged"),
    ...unchanged("booking", "unchanged while the booking is in progress"),
    ...(isFlight && firstStay ? [firstStay.status === "booked"
      ? "A new flight has to land on the same day, because that stay is booked from then."
      : "While the first stay is locked, a new flight has to land on the same day."] : []),
    "A new booking needs your approval again, and its price can differ.",
  ];
}

interface CancelDialogProps {
  /** Null once the booking is gone. An open dialog stays until the answer is here. */
  lock: BookingLock | null;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** True when the user tried to change this part, and not to cancel it. */
  isChange?: boolean;
  /** Gets the focus afterwards when the button that opened this is gone. */
  next: RefObject<HTMLElement | null>;
}

/** Explains what it means to change something that is booked, and cancels it only after a clear yes. */
export function CancelDialog({ lock, open, onOpen, isChange = false, next }: CancelDialogProps) {
  const keep = useRef<HTMLButtonElement>(null);
  const [last, setLast] = useState(lock);
  if (lock && lock !== last) setLast(lock);
  const shown = lock ?? last;
  if (!shown) return null;
  const { item, onCancel } = shown;
  return (
    <AlertDialog open={open} onOpenChange={onOpen}>
      <AlertDialogContent
        initialFocus={keep}
        // The button that opened this can be gone with the booking.
        finalFocus={() => (lock ? true : next.current)}
      >
        <AlertDialogTitle>{isChange ? `Your ${itemName(item)} is booked` : `Cancel the ${itemName(item)}?`}</AlertDialogTitle>
        <AlertDialogDescription>
          {isChange && "To change it, this booking has to be cancelled for good first. "}
          <strong>{item.title}</strong>, {formatMoney(item.price)}
          {item.reference && `, confirmation code ${item.reference}`}.
        </AlertDialogDescription>
        {item.terms && <Hint>What the search said about its terms: {item.terms}</Hint>}
        <ul className="grid list-disc gap-1.5 pl-5 text-sm">
          {effects(shown).map((effect) => (
            <li key={effect}>{effect}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button ref={keep} onClick={() => onOpen(false)}>
            Keep it
          </Button>
          <ActionButton
            quiet
            blocked={!lock?.idle}
            onAction={async () => {
              const refusal = await onCancel(item.approvalId!);
              if (!refusal) onOpen(false);
              return refusal;
            }}
          >
            Yes, cancel it
          </ActionButton>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
