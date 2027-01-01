import { useRef, useState } from "react";
import type { BookingItem } from "../domain/booking";
import { BookingsLeft } from "./bookings-left";
import { Section } from "./section";
import { Button } from "./ui/button";

interface DeleteTripProps {
  /** Bookings that nobody can cancel or look up here once the trip is gone. */
  bookings: BookingItem[];
  /** Gets the approval IDs of the bookings that were on screen. */
  onDelete: (released: string[]) => void;
  /** Asks in a popup over the page instead. Left out when this browser doesn't keep the trip. */
  onAsk?: () => void;
}

/** Moves the focus, because the button that was pressed is gone. Defined once, or each render would move it again. */
const focus = (node: HTMLElement | null) => node?.focus();

/** Deletes the open trip. It asks first, and shows the bookings that the user would leave behind. */
export function DeleteTrip({ bookings, onDelete, onAsk }: DeleteTripProps) {
  const [asking, setAsking] = useState(false);
  const wasAsking = useRef(false);

  if (!asking) {
    return (
      <Button
        ref={wasAsking.current ? focus : undefined}
        className="justify-self-start"
        variant="outline"
        onClick={() => {
          if (onAsk) return onAsk();
          wasAsking.current = true;
          setAsking(true);
        }}
      >
        Delete this trip
      </Button>
    );
  }

  return (
    <Section title={bookings.length > 0 ? "This trip still has bookings" : "Delete this trip?"} role="alert">
      {bookings.length > 0 ? (
        <BookingsLeft bookings={bookings} />
      ) : (
        <p>The chat, the options and the price watch are deleted for good.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button ref={focus} onClick={() => setAsking(false)}>
          Keep the trip
        </Button>
        <Button variant="outline" onClick={() => onDelete(bookings.map(({ approvalId }) => approvalId!))}>
          {bookings.length > 0 ? "Delete it anyway" : "Delete it"}
        </Button>
      </div>
    </Section>
  );
}
