import { cn } from "@/lib/utils";
import { cancelTerms } from "../agent/replies";
import { atStay, chosenStays, searchedStayDates, selected, shownStays, stayOf, stayPlace, type TripState } from "../agent/state";
import { countryName, formatDate, plural } from "../domain/format";
import { addUp } from "../domain/money";
import { sharedCountry, type StayOffer } from "../domain/stays";
import { FIRST_STAY } from "../domain/stops";
import { nights } from "../domain/trip";
import type { BookingLock } from "./booking-lock";
import type { CompareRow } from "./compare-table";
import { ListControls, type OnView } from "./list-controls";
import { OptionList } from "./option-list";
import { Picture } from "./picture";
import { PriceChange } from "./price-change";
import { Each, Hint } from "./section";
import { Price, useMoney } from "../lib/use-money";

interface StayOptionsProps {
  trip: TripState;
  /** Which stay of the trip this list is for. */
  stay?: string;
  waiting: boolean;
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
  lock?: BookingLock | null;
  onView: OnView;
}

export const STAYS_NOTE = { demo: "Invented stays", test: "Sandbox stays: test bookings only" };

const ROWS: CompareRow<StayOffer>[] = [
  { label: "Price", value: (stay) => <><strong><Price of={stay.price} /></strong><PriceChange offer={stay} all /></> },
  { label: "Paid there", value: ({ payAtStay }) => (payAtStay ? <Price of={payAtStay} /> : "Nothing stated") },
  { label: "Guest rating", value: ({ rating }) => (rating ? `${rating}/10` : "Not rated") },
  { label: "Room", value: ({ room }) => room },
  { label: "Cancelling", value: cancelTerms },
  { label: "Where", value: ({ address }) => address ?? "Not stated" },
];

/** The heading of a list. It names the country too, because many cities share a name. */
export function staysTitle(trip: TripState, stay: string): string {
  const place = stayPlace(trip, stay);
  const country = sharedCountry(stayOf(trip, stay).options);
  return `Places to stay${place ? ` in ${place}` : ""}${place && country ? `, ${countryName(country)}` : ""}`;
}

export function StayOptions({ trip: whole, stay: key = FIRST_STAY, onView, ...actions }: StayOptionsProps) {
  const trip = atStay(whole, key);
  return (
    <OptionList
      title={staysTitle(whole, key)}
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
            <StayPrice stay={stay} trip={whole} of={key} />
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

/** `of` names the stay of the trip that this is an option for. */
export function StayPrice({ stay, trip, of }: { stay: StayOffer; trip: TripState; of: string }) {
  const { money } = useMoney();
  const dates = searchedStayDates(atStay(trip, of));
  const length = dates
    ? `${plural(nights(dates), "night")} from ${formatDate(dates.checkIn)}`
    : "the stay";
  const flight = selected(trip.flights);
  const whole = addUp([stay.price, ...(stay.payAtStay ? [stay.payAtStay] : [])]);
  const others = chosenStays(trip).filter(({ key }) => key !== of);
  const rest = others.flatMap(({ offer: { price, payAtStay } }) => (payAtStay ? [price, payAtStay] : [price]));
  const together = flight && addUp([flight.price, ...whole, ...rest]);
  return (
    <>
      <strong className="text-base">{money(stay.price)}</strong>
      <Hint>for {length}</Hint>
      <PriceChange offer={stay} />
      {stay.payAtStay && <Hint>+ {money(stay.payAtStay)} paid there</Hint>}
      <Each prices={whole} travellers={trip.details.travellers ?? 1} />
      {together && <Hint className="font-medium text-foreground">{together.map(money).join(" + ")} with your flight{others.length > 0 && ` and ${plural(others.length, "other stay")}`}</Hint>}
    </>
  );
}
