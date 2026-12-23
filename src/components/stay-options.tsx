import type { Choice } from "../agent/state";
import { formatMoney, plural } from "../domain/format";
import type { StayOffer } from "../domain/stays";
import { nights, type TripDetails } from "../domain/trip";
import { OptionList } from "./option-list";

interface StayOptionsProps {
  stays: Choice<StayOffer>;
  details: TripDetails;
  demo: boolean;
  disabled: boolean;
  waiting: boolean;
  onSelect: (id: string) => void;
  onSearch: () => void;
}

export function StayOptions({ stays, details, demo, ...actions }: StayOptionsProps) {
  const { departOn, returnOn } = details;
  const length = departOn && returnOn ? plural(nights({ departOn, returnOn }), "night") : "the stay";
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
