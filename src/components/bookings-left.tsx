import type { BookingItem } from "../domain/booking";

/** Bookings that nobody can cancel or look up here once their trip is gone. */
export const BookingsLeft = ({ bookings }: { bookings: BookingItem[] }) => (
  <>
    <p>
      Deleting doesn't cancel these bookings, and this app can't find them again. Cancel them first, or write down what
      you need.
    </p>
    <ul className="grid w-full gap-3">
      {bookings.map(({ key, kind, title, status, reference, providerId, approvalId }) => (
        <li key={approvalId ?? key ?? kind} className="rounded-lg border bg-secondary p-3">
          <strong>{title}</strong>
          <p>
            {status === "booked"
              ? `Confirmation code: ${reference}`
              : "Not confirmed. It may be booked, so check it in the provider's dashboard."}
          </p>
          {status !== "booked" && providerId && <p className="wrap-anywhere">The provider calls it {providerId}.</p>}
        </li>
      ))}
    </ul>
  </>
);
