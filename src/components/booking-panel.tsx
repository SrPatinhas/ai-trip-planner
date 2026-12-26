import { useState } from "react";
import { selected, type TripState } from "../agent/state";
import { type BookingItem, isHeld, type ItemStatus, TRIP_NOT_SAVED } from "../domain/booking";
import { formatMoney } from "../domain/format";
import type { Money } from "../domain/money";
import type { Party } from "../domain/travellers";
import { loadParty, saveParty } from "../lib/party";
import { TravellersForm } from "./travellers-form";

interface BookingPanelProps {
  trip: TripState;
  /** Whether this browser can open the trip again. */
  saved: boolean;
  onStart: () => void;
  onApprove: (approvalId: string, price: Money, party: Party) => void;
  onDecline: (approvalId: string) => void;
  onCancel: (approvalId: string) => void;
}

const STATUS: Record<ItemStatus, string> = {
  waiting: "Waiting",
  checking: "Checking the price…",
  approval: "Needs your approval",
  booking: "Booking…",
  booked: "Booked (test)",
  failed: "Not booked",
  unknown: "Not confirmed",
  cancelled: "Cancelled",
};

export function BookingPanel({ trip, saved: tripSaved, onStart, onApprove, onDecline, onCancel }: BookingPanelProps) {
  const { booking, details } = trip;
  const [saved, setSaved] = useState(() => loadParty());
  const [kept, setKept] = useState(true);
  // Details saved for another number of travellers have to be completed first.
  const party = saved?.travellers.length === details.travellers ? saved : null;

  const hasTrip = selected(trip.flights) && selected(trip.stays);
  const done = isHeld(booking, "flight") && isHeld(booking, "stay");
  if (!booking && !hasTrip) return null;

  return (
    <section className="card">
      <h2>Booking</h2>
      {booking && (
        <ul className="booking">
          {booking.items.map((item) => (
            <Item
              key={item.kind}
              item={item}
              canCancel={!booking.running && !trip.busy}
              party={party}
              onApprove={onApprove}
              onDecline={onDecline}
              onCancel={onCancel}
            />
          ))}
        </ul>
      )}
      {hasTrip && !done && (
        <TravellersForm
          key={details.travellers}
          count={details.travellers ?? 1}
          saved={saved}
          onSave={(next) => {
            setKept(saveParty(next));
            setSaved(next);
          }}
        />
      )}
      {!kept && (
        <p className="error" role="alert">
          This browser couldn't save the traveller details. You can use them now, but they are gone
          once you refresh or close this page.
        </p>
      )}
      {hasTrip && !done && !booking?.running && (
        <>
          <button type="button" disabled={!tripSaved || !party || trip.busy} onClick={onStart}>
            Book this trip
          </button>
          <small>
            {!tripSaved
              ? `${TRIP_NOT_SAVED}.`
              : party
                ? "You approve each item and its exact price before it is booked."
                : "Save the traveller details first."}
          </small>
        </>
      )}
    </section>
  );
}

interface ItemProps {
  item: BookingItem;
  canCancel: boolean;
  party: Party | null;
  onApprove: BookingPanelProps["onApprove"];
  onDecline: BookingPanelProps["onDecline"];
  onCancel: BookingPanelProps["onCancel"];
}

function Item({ item, canCancel, party, onApprove, onDecline, onCancel }: ItemProps) {
  const { title, price, previousPrice, status, approvalId, reference, problem } = item;
  return (
    <li>
      <div className="card-header">
        <strong>{title}</strong>
        <span className={`status ${status}`}>{STATUS[status]}</span>
      </div>
      <p>
        {formatMoney(price)}
        {status === "approval" && previousPrice && (
          <span className="error"> changed from {formatMoney(previousPrice)}</span>
        )}
      </p>
      {reference && status === "booked" && <p>Confirmation code: {reference}</p>}
      {problem && <p className="error">{problem}</p>}
      {status === "approval" && approvalId && (
        <div className="actions">
          <button
            type="button"
            disabled={!party}
            onClick={() => party && onApprove(approvalId, price, party)}
          >
            Approve {formatMoney(price)}
          </button>
          <button type="button" className="quiet" onClick={() => onDecline(approvalId)}>
            Don't book
          </button>
        </div>
      )}
      {status === "booked" && approvalId && (
        <button type="button" className="quiet" disabled={!canCancel} onClick={() => onCancel(approvalId)}>
          Cancel this booking
        </button>
      )}
    </li>
  );
}
