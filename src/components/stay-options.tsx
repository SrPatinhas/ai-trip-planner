import { type Choice, searchedStayDates, type TripState } from "../agent/state";
import { formatDate, formatMoney, plural } from "../domain/format";
import type { StayOffer } from "../domain/stays";
import { nights } from "../domain/trip";
import { OptionList } from "./option-list";
import { Hint } from "./section";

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
          <span className="grid min-w-0 flex-[1_1_11rem]">
            <strong>{stay.name}</strong>
            {stay.address && <Hint>{stay.address}</Hint>}
            <Hint>
              {[stay.room, stay.rating && `${stay.rating}/10`, stay.refundable ? "refundable" : "not refundable"]
                .filter(Boolean)
                .join(" · ")}
            </Hint>
          </span>
          <span className="ml-auto grid justify-items-end tabular-nums">
            <strong className="text-base">{formatMoney(stay.price)}</strong>
            <Hint>for {length}</Hint>
            {stay.payAtStay && <Hint>+ {formatMoney(stay.payAtStay)} paid there</Hint>}
          </span>
        </>
      )}
    />
  );
}
