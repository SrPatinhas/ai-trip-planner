import { cn } from "@/lib/utils";
import { cancelTerms } from "../agent/replies";
import { searchedStayDates, selected, shownStays, type TripState } from "../agent/state";
import { formatDate, formatMoney, plural } from "../domain/format";
import { addUp } from "../domain/money";
import type { StayOffer } from "../domain/stays";
import { nights } from "../domain/trip";
import type { CompareRow } from "./compare-table";
import { ListControls, type OnView } from "./list-controls";
import { OptionList } from "./option-list";
import { Picture } from "./picture";
import { Each, Hint } from "./section";

interface StayOptionsProps {
  trip: TripState;
  waiting: boolean;
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
  onView: OnView;
}

export const STAYS_NOTE = { demo: "Invented stays", test: "Sandbox stays: test bookings only" };

const ROWS: CompareRow<StayOffer>[] = [
  { label: "Price", value: ({ price }) => <strong>{formatMoney(price)}</strong> },
  { label: "Paid there", value: ({ payAtStay }) => (payAtStay ? formatMoney(payAtStay) : "Nothing stated") },
  { label: "Guest rating", value: ({ rating }) => (rating ? `${rating}/10` : "Not rated") },
  { label: "Room", value: ({ room }) => room },
  { label: "Cancelling", value: cancelTerms },
  { label: "Where", value: ({ address }) => address ?? "Not stated" },
];

export function StayOptions({ trip, onView, ...actions }: StayOptionsProps) {
  return (
    <OptionList
      title="Places to stay"
      list="stays"
      note={STAYS_NOTE[trip.demo ? "demo" : "test"]}
      choice={trip.stays}
      shown={shownStays(trip)}
      chosen={selected(trip.stays)?.name}
      controls={<ListControls trip={trip} list="stays" onView={onView} />}
      rows={ROWS}
      name={({ name }) => name}
      disabled={trip.busy}
      {...actions}
      render={(stay) => (
        <>
          <StayPhoto stay={stay} className="h-20 w-20 shrink-0 rounded-md bg-muted object-cover" />
          <span className="grid min-w-0 flex-[1_1_9rem] gap-0.5">
            <StayFacts stay={stay} />
          </span>
          <span className="ml-auto grid justify-items-end text-right tabular-nums">
            <StayPrice stay={stay} trip={trip} />
          </span>
        </>
      )}
    />
  );
}

export const StayPhoto = ({ stay, className }: { stay: StayOffer; className: string }) => (
  <Picture
    src={stay.photo}
    alt={`Photo of ${stay.name}`}
    className={className}
    // As large as a photo, so that the options line up.
    fallback={<Hint className={cn("grid place-items-center", className)}>No photo</Hint>}
  />
);

/** Shared by the list in the planner and the cards in the chat. */
export const StayFacts = ({ stay }: { stay: StayOffer }) => (
  <>
    <strong>{stay.name}</strong>
    {stay.address && <Hint>{stay.address}</Hint>}
    <Hint>
      {[stay.stars && plural(stay.stars, "star"), stay.rating && `${stay.rating}/10`, stay.room].filter(Boolean).join(" · ")}
    </Hint>
    <Hint>{cancelTerms(stay)}</Hint>
  </>
);

export function StayPrice({ stay, trip }: { stay: StayOffer; trip: TripState }) {
  const dates = searchedStayDates(trip);
  const length = dates
    ? `${plural(nights(dates), "night")} from ${formatDate(dates.checkIn)}`
    : "the stay";
  const flight = selected(trip.flights);
  const whole = addUp([stay.price, ...(stay.payAtStay ? [stay.payAtStay] : [])]);
  const together = flight && addUp([flight.price, ...whole]);
  return (
    <>
      <strong className="text-base">{formatMoney(stay.price)}</strong>
      <Hint>for {length}</Hint>
      {stay.payAtStay && <Hint>+ {formatMoney(stay.payAtStay)} paid there</Hint>}
      <Each prices={whole} travellers={trip.details.travellers ?? 1} />
      {together && <Hint className="font-medium text-foreground">{together.map(formatMoney).join(" + ")} with your flight</Hint>}
    </>
  );
}
