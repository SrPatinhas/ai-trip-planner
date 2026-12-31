import type { ReactNode, RefObject } from "react";
import type { TripState } from "../../agent/state";
import { ActionButton } from "../action-button";
import { FLIGHTS_NOTE, FlightFacts, FlightPrice } from "../flight-options";
import { SourceNote } from "../section";
import { StayFacts, StayPrice, STAYS_NOTE } from "../stay-options";
import { Button } from "../ui/button";

interface OptionCardsProps {
  trip: TripState;
  /** The list that the user is choosing from. */
  list: "flights" | "stays";
  /** Resolves to why nothing was done, or to null. `searchId` names the list that was on screen. */
  onChoose: (list: "flights" | "stays", id: string, searchId: string | null) => Promise<string | null>;
  /** Opens the same list in the trip planner. */
  onDetails: () => void;
  /** Gets the focus once a choice takes the cards away. */
  next: RefObject<HTMLElement | null>;
}

interface Card {
  id: string;
  name: string;
  facts: ReactNode;
  price: ReactNode;
}

/** The open list as cards below the latest message. The numbers are the ones that the user can say or type. */
export function OptionCards({ trip, list, onChoose, onDetails, next }: OptionCardsProps) {
  const isFlights = list === "flights";
  const { searchId } = trip[list];
  const travellers = trip.details.travellers ?? 1;
  const cards: Card[] = isFlights
    ? trip.flights.options.map((flight) => ({
        id: flight.id,
        name: flight.airline,
        facts: <FlightFacts flight={flight} />,
        price: <FlightPrice flight={flight} travellers={travellers} />,
      }))
    : trip.stays.options.map((stay) => ({
        id: stay.id,
        name: stay.name,
        facts: <StayFacts stay={stay} />,
        price: <StayPrice stay={stay} trip={trip} />,
      }));

  return (
    <section aria-label={isFlights ? "Flights to choose from" : "Places to stay to choose from"} className="grid gap-2">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6">
        <SourceNote>{(isFlights ? FLIGHTS_NOTE : STAYS_NOTE)[trip.demo ? "demo" : "test"]}</SourceNote>
      </div>
      <ol className="mx-auto flex w-full max-w-3xl snap-x scroll-px-4 gap-3 overflow-x-auto [scrollbar-width:thin] px-4 pt-1 pb-4 sm:scroll-px-6 sm:px-6">
        {cards.map(({ id, name, facts, price }, index) => (
          <li
            // A new list can use the same option IDs again.
            key={`${searchId} ${id}`}
            className="flex w-[min(17rem,80vw)] shrink-0 snap-start flex-col gap-3 rounded-xl border bg-card p-4 shadow-soft"
          >
            <div className="flex items-start gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold tabular-nums">
                {index + 1}
              </span>
              <span className="grid min-w-0 gap-0.5 wrap-anywhere">{facts}</span>
            </div>
            <span className="mt-auto grid justify-items-end tabular-nums">{price}</span>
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
