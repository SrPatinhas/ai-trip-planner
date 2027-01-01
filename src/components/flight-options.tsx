import { flightTerms, flightTermsSaid } from "../agent/replies";
import { selected, shownFlights, type TripState } from "../agent/state";
import type { FlightLeg, FlightOffer } from "../domain/flights";
import { formatDate, formatDuration, formatTime, plural } from "../domain/format";
import type { BookingLock } from "./booking-lock";
import type { CompareRow } from "./compare-table";
import { ListControls, type OnView } from "./list-controls";
import { OptionList } from "./option-list";
import { Picture } from "./picture";
import { PriceChange } from "./price-change";
import { Each, Hint } from "./section";
import { Converted, Price, useMoney } from "../lib/use-money";

interface FlightOptionsProps {
  trip: TripState;
  waiting: boolean;
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
  lock?: BookingLock | null;
  onView: OnView;
}

export const FLIGHTS_NOTE = { demo: "Invented flights", test: "Test flights: times and prices may be invented" };

const stopsSaid = ({ stops }: FlightLeg) => (stops ? plural(stops, "stop") : "direct");
/** Both times are local, so a flight can even arrive on an earlier date than it left. */
const arrivalSaid = ({ departAt, arriveAt }: FlightLeg) => {
  const day = arriveAt.slice(0, 10);
  return day === departAt.slice(0, 10) ? formatTime(arriveAt) : `${formatTime(arriveAt)} (${formatDate(day)})`;
};
const legSaid = (leg: FlightLeg) => (
  <>
    {leg.from} {formatTime(leg.departAt)} to {leg.to} {arrivalSaid(leg)}
    <Hint className="block">
      {leg.durationMinutes === null ? "Duration not stated" : formatDuration(leg.durationMinutes)}, {stopsSaid(leg)}
    </Hint>
  </>
);
const ROWS: CompareRow<FlightOffer>[] = [
  { label: "Price", value: (flight) => <><strong><Price of={flight.price} /></strong><PriceChange offer={flight} all /></> },
  { label: "Out", value: ({ outbound }) => legSaid(outbound) },
  { label: "Back", value: ({ inbound }) => legSaid(inbound) },
  { label: "Bags", value: (flight) => flightTerms(flight).bags },
  { label: "Changes before departure", value: (flight) => <Converted>{flightTerms(flight).changes}</Converted> },
  { label: "Refunds before departure", value: (flight) => <Converted>{flightTerms(flight).refunds}</Converted> },
];

export function FlightOptions({ trip, onView, ...actions }: FlightOptionsProps) {
  return (
    <OptionList
      title="Flights"
      list="flights"
      note={FLIGHTS_NOTE[trip.demo ? "demo" : "test"]}
      choice={trip.flights}
      shown={shownFlights(trip)}
      chosen={selected(trip.flights)?.airline}
      controls={<ListControls trip={trip} list="flights" onView={onView} />}
      rows={ROWS}
      name={({ airline }) => airline}
      disabled={trip.busy}
      {...actions}
      render={(flight) => (
        <>
          <span className="grid min-w-0 flex-[1_1_11rem] gap-0.5">
            <FlightFacts flight={flight} />
          </span>
          <span className="ml-auto grid justify-items-end tabular-nums">
            <FlightPrice flight={flight} travellers={trip.details.travellers ?? 1} />
          </span>
        </>
      )}
    />
  );
}

/** Shared by the list in the planner and the cards in the chat. */
export function FlightFacts({ flight }: { flight: FlightOffer }) {
  const { pricesIn } = useMoney();
  return (
    <>
      <strong className="flex items-center gap-2">
        {/* The name says the same, so the logo is decoration. */}
        <Picture src={flight.logo} alt="" className="size-5 shrink-0 object-contain" />
        {flight.airline}
      </strong>
      <Leg leg={flight.outbound} />
      <Leg leg={flight.inbound} />
      <Hint>{pricesIn(flightTermsSaid(flight))}</Hint>
    </>
  );
}

export const FlightPrice = ({ flight, travellers }: { flight: FlightOffer; travellers: number }) => (
  <>
    <strong className="text-base"><Price of={flight.price} /></strong>
    <Hint>for {plural(travellers, "traveller")}</Hint>
    <PriceChange offer={flight} />
    <Each prices={[flight.price]} travellers={travellers} />
  </>
);

function Leg({ leg }: { leg: FlightLeg }) {
  return (
    <span className="text-[0.8125rem] text-muted-foreground">
      {leg.from} {formatTime(leg.departAt)} to {leg.to} {arrivalSaid(leg)}
      {leg.durationMinutes !== null && ` · ${formatDuration(leg.durationMinutes)}`}
      {` · ${stopsSaid(leg)}`}
    </span>
  );
}
