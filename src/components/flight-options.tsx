import type { Choice } from "../agent/state";
import type { FlightLeg, FlightOffer } from "../domain/flights";
import { formatDate, formatDuration, formatMoney, formatTime, plural } from "../domain/format";
import { OptionList } from "./option-list";
import { Hint } from "./section";

interface FlightOptionsProps {
  flights: Choice<FlightOffer>;
  travellers: number;
  demo: boolean;
  disabled: boolean;
  waiting: boolean;
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
}

export const FLIGHTS_NOTE = { demo: "Invented flights", test: "Test flights: times and prices may be invented" };

export function FlightOptions({ flights, travellers, demo, ...actions }: FlightOptionsProps) {
  return (
    <OptionList
      title="Flights"
      note={FLIGHTS_NOTE[demo ? "demo" : "test"]}
      choice={flights}
      {...actions}
      render={(flight) => (
        <>
          <span className="grid min-w-0 flex-[1_1_11rem]">
            <FlightFacts flight={flight} />
          </span>
          <span className="ml-auto grid justify-items-end tabular-nums">
            <FlightPrice flight={flight} travellers={travellers} />
          </span>
        </>
      )}
    />
  );
}

/** Shared by the list in the planner and the cards in the chat. */
export const FlightFacts = ({ flight }: { flight: FlightOffer }) => (
  <>
    <strong>{flight.airline}</strong>
    <Leg leg={flight.outbound} />
    <Leg leg={flight.inbound} />
  </>
);

export const FlightPrice = ({ flight, travellers }: { flight: FlightOffer; travellers: number }) => (
  <>
    <strong className="text-base">{formatMoney(flight.price)}</strong>
    <Hint>for {plural(travellers, "traveller")}</Hint>
  </>
);

function Leg({ leg }: { leg: FlightLeg }) {
  // Both times are local, so a flight can even arrive on an earlier date than it left.
  const arrivalDate = leg.arriveAt.slice(0, 10);
  return (
    <span className="text-[0.8125rem] text-muted-foreground">
      {leg.from} {formatTime(leg.departAt)} to {leg.to} {formatTime(leg.arriveAt)}
      {arrivalDate !== leg.departAt.slice(0, 10) && ` (${formatDate(arrivalDate)})`}
      {leg.durationMinutes !== null && ` · ${formatDuration(leg.durationMinutes)}`}
      {` · ${leg.stops ? plural(leg.stops, "stop") : "direct"}`}
    </span>
  );
}
