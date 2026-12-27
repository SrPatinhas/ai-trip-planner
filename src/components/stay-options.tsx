import { type Choice, searchedStayDates, type TripState } from "../agent/state";
import { formatDate, formatMoney, plural } from "../domain/format";
import type { StayOffer } from "../domain/stays";
import { nights } from "../domain/trip";
import { OptionList } from "./option-list";

interface StayOptionsProps {
  stays: Choice<StayOffer>;
  trip: TripState;
  demo: boolean;
  disabled: boolean;
  waiting: boolean;
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
}

export function StayOptions({ stays, trip, demo, ...actions }: StayOptionsProps) {
  const dates = searchedStayDates(trip);
  const length = dates
    ? `${plural(nights(dates), "night")} from ${formatDate(dates.checkIn)}`
    : "the stay";
  return (
    <OptionList
      title="Places to stay"
      note={demo ? "Invented stays" : "Sandbox stays: test bookings only"}
      choice={stays}
      {...actions}
      render={(stay) => (
        <>
          <span className="option-main">
            <strong>{stay.name}</strong>
            {stay.address && <small>{stay.address}</small>}
            <small>
              {[stay.room, stay.rating && `${stay.rating}/10`, stay.refundable ? "refundable" : "not refundable"]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </span>
          <span className="option-price">
            <strong>{formatMoney(stay.price)}</strong>
            <small>for {length}</small>
            {stay.payAtStay && <small>+ {formatMoney(stay.payAtStay)} paid there</small>}
          </span>
        </>
      )}
    />
  );
}
