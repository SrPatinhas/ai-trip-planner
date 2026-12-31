import type { ReactNode, RefObject } from "react";
import { atStay, openStay, shownFlights, shownStays, stayOf, type TripState } from "../../agent/state";
import { FIRST_STAY } from "../../domain/stops";
import { ActionButton } from "../action-button";
import { FLIGHTS_NOTE, FlightFacts, FlightPrice } from "../flight-options";
import { ListControls, NothingFits, type OnView } from "../list-controls";
import { SourceNote } from "../section";
import { StayFacts, StayPhoto, StayPrice, STAYS_NOTE, staysTitle } from "../stay-options";
import { Button } from "../ui/button";

interface OptionCardsProps {
  trip: TripState;
  /** The list that the user is choosing from. */
  list: "flights" | "stays";
  /** Resolves to why nothing was done, or to null. `searchId` names the list that was on screen. */
  onChoose: (list: "flights" | "stays", id: string, searchId: string | null) => Promise<string | null>;
  /** Opens the same list in the trip planner. */
  onDetails: () => void;
  onView: OnView;
  /** Gets the focus once a choice takes the cards away. */
  next: RefObject<HTMLElement | null>;
}

interface Card {
  id: string;
  name: string;
  photo?: ReactNode;
  facts: ReactNode;
  price: ReactNode;
}

/** The open list as cards below the latest message. The numbers are the ones that the user can say or type. */
export function OptionCards({ trip, list, onChoose, onDetails, onView, next }: OptionCardsProps) {
  const isFlights = list === "flights";
  // The list of the first place that still needs a stay.
  const stay = openStay(trip) ?? FIRST_STAY;
  const { searchId } = isFlights ? trip.flights : stayOf(trip, stay);
  const travellers = trip.details.travellers ?? 1;
  const cards: Card[] = isFlights
    ? shownFlights(trip).map((flight) => ({
        id: flight.id,
        name: flight.airline,
        facts: <FlightFacts flight={flight} />,
        price: <FlightPrice flight={flight} travellers={travellers} />,
      }))
    : shownStays(atStay(trip, stay)).map((offer) => ({
        id: offer.id,
        name: offer.name,
        photo: <StayPhoto stay={offer} className="h-32 w-full rounded-lg bg-muted object-cover" />,
        facts: <StayFacts stay={offer} />,
        price: <StayPrice stay={offer} trip={trip} of={stay} />,
      }));

  return (
    <section aria-label={isFlights ? "Flights to choose from" : `${staysTitle(trip, stay)} to choose from`} className="grid gap-2">
      <div className="mx-auto grid w-full max-w-3xl justify-items-start gap-2 px-4 sm:px-6">
        {!isFlights && trip.stops.length > 0 && <strong>{staysTitle(trip, stay)}</strong>}
        <SourceNote>{(isFlights ? FLIGHTS_NOTE : STAYS_NOTE)[trip.demo ? "demo" : "test"]}</SourceNote>
        <ListControls trip={trip} list={list} onView={onView} />
        {cards.length === 0 && <NothingFits list={list} />}
      </div>
      <ol className="mx-auto flex w-full max-w-3xl snap-x scroll-px-4 gap-3 overflow-x-auto [scrollbar-width:thin] px-4 pt-1 pb-4 sm:scroll-px-6 sm:px-6">
        {cards.map(({ id, name, photo, facts, price }, index) => (
          <li
            // A new list can use the same option IDs again.
            key={`${searchId} ${id}`}
            className="flex w-[min(17rem,80vw)] shrink-0 snap-start flex-col gap-3 rounded-xl border bg-card p-4 shadow-soft"
          >
            {photo}
            <div className="flex items-start gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold tabular-nums">
                {index + 1}
              </span>
              <span className="grid min-w-0 gap-0.5 wrap-anywhere">{facts}</span>
            </div>
            <span className="mt-auto grid justify-items-end text-right tabular-nums">{price}</span>
            <div className="flex flex-wrap gap-2">
              <ActionButton
                blocked={trip.busy}
                next={next}
                label={`Choose option ${index + 1}, ${name}`}
                onAction={() => onChoose(list, id, searchId)}
              >
                Choose
              </ActionButton>
              <Button variant="ghost" aria-label={`Details of option ${index + 1}, ${name}`} onClick={onDetails}>
                Details
              </Button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
