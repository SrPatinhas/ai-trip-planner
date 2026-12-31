import { useState } from "react";
import type { BookingItem } from "../domain/booking";
import { Section } from "./section";
import { Button } from "./ui/button";

interface ClearDataProps {
  /** Bookings that nobody can cancel or look up here once the trip is gone. */
  bookings: BookingItem[];
  /** Gets the approval IDs of the bookings that were on screen. */
  onClear: (released: string[]) => void;
}

/** Deletes the trip. With bookings in it, it first shows what the user would leave behind. */
export function ClearData({ bookings, onClear }: ClearDataProps) {
  const [asking, setAsking] = useState(false);

  if (!asking || bookings.length === 0) {
    return (
      <Button
        className="justify-self-start"
        variant="outline"
        onClick={() => (bookings.length > 0 ? setAsking(true) : onClear([]))}
      >
        Clear my data
      </Button>
    );
  }

  return (
    <Section title="This trip still has bookings" role="alert">
      <p>
        Clearing doesn't cancel them, and this app can't find them again. Cancel them first, or
        write down what you need.
      </p>
      <ul className="grid w-full gap-3">
        {bookings.map(({ kind, title, status, reference }) => (
          <li key={kind} className="rounded-lg border bg-secondary p-3">
            <strong>{title}</strong>
            <p>
              {status === "booked"
                ? `Confirmation code: ${reference}`
                : "Not confirmed. It may be booked, so check it in the provider's dashboard."}
            </p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setAsking(false)}>
          Keep the trip
        </Button>
        <Button
          variant="outline"
          onClick={() => onClear(bookings.map(({ approvalId }) => approvalId!))}
        >
          Clear my data anyway
        </Button>
      </div>
    </Section>
  );
}
