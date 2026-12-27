import type { Choice } from "../agent/state";
import type { FlightLeg, FlightOffer } from "../domain/flights";
import { formatDate, formatDuration, formatMoney, formatTime, plural } from "../domain/format";
import { OptionList } from "./option-list";

interface FlightOptionsProps {
  flights: Choice<FlightOffer>;
  travellers: number;
  demo: boolean;
  disabled: boolean;
  waiting: boolean;
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
}

export function FlightOptions({ flights, travellers, demo, ...actions }: FlightOptionsProps) {
  return (
    <OptionList
      title="Flights"
      note={demo ? "Invented flights" : "Test flights: times and prices may be invented"}
      choice={flights}
      {...actions}
      render={(flight) => (
        <>
          <span className="option-main">
            <strong>{flight.airline}</strong>
            <Leg leg={flight.outbound} />
            <Leg leg={flight.inbound} />
          </span>
          <span className="option-price">
            <strong>{formatMoney(flight.price)}</strong>
            <small>for {plural(travellers, "traveller")}</small>
          </span>
        </>
      )}
    />
  );
}

function Leg({ leg }: { leg: FlightLeg }) {
  // Both times are local, so a flight can even arrive on an earlier date than it left.
  const arrivalDate = leg.arriveAt.slice(0, 10);
  return (
    <span className="leg">
      {leg.from} {formatTime(leg.departAt)} to {leg.to} {formatTime(leg.arriveAt)}
      {arrivalDate !== leg.departAt.slice(0, 10) && ` (${formatDate(arrivalDate)})`}
      {leg.durationMinutes !== null && ` · ${formatDuration(leg.durationMinutes)}`}
      {` · ${leg.stops ? plural(leg.stops, "stop") : "direct"}`}
    </span>
  );
}
