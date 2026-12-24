import { useState } from "react";
import type { BookingItem } from "../domain/booking";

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
      <button
        type="button"
        className="quiet"
        onClick={() => (bookings.length > 0 ? setAsking(true) : onClear([]))}
      >
        Clear my data
      </button>
    );
  }

  return (
    <section className="card" role="alert">
      <h2>This trip still has bookings</h2>
      <p>
        Clearing doesn't cancel them, and this app can't find them again. Cancel them first, or
        write down what you need.
      </p>
      <ul className="booking">
        {bookings.map(({ kind, title, status, reference }) => (
          <li key={kind}>
            <strong>{title}</strong>
            <p>
              {status === "booked"
                ? `Confirmation code: ${reference}`
                : "Not confirmed. It may be booked, so check it in the provider's dashboard."}
            </p>
          </li>
        ))}
      </ul>
      <div className="actions">
        <button type="button" onClick={() => setAsking(false)}>
          Keep the trip
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => onClear(bookings.map(({ approvalId }) => approvalId!))}
        >
          Clear my data anyway
        </button>
      </div>
    </section>
  );
}
