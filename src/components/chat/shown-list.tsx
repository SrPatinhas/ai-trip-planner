import type { ComponentProps } from "react";
import { shownList } from "../../agent/state";
import type { PlannerTab } from "../../lib/stage";
import { type DateActions, DateCards } from "../date-options";
import { OptionCards } from "./option-cards";
import { type IdeaActions, IdeaCards } from "./idea-cards";
import { type OnPlace, PlaceCards } from "./place-cards";
import { ResearchCards } from "./research-cards";

interface ShownListProps extends Pick<ComponentProps<typeof OptionCards>, "trip" | "onChoose" | "onView" | "next"> {
  onPlanner: (tab: PlannerTab) => void;
  dates: DateActions;
  onPlace: OnPlace;
  ideas?: IdeaActions;
}

/** What the user can choose from now, as cards below the latest message. */
export function ShownList({ trip, onChoose, onPlanner, onPlace, onView, dates, ideas, next }: ShownListProps) {
  const list = shownList(trip);
  if (!list) return null;
  if (list === "ideas") return ideas && <IdeaCards key={trip.discovery!.id} discovery={trip.discovery!} busy={trip.busy} demo={trip.demo} onTake={ideas.onTake} onOthers={ideas.onOthers} next={next} />;
  // Another question starts with no card marked.
  if (list === "places") return <PlaceCards key={trip.placeQuestion!.id} question={trip.placeQuestion!} busy={trip.busy} demo={trip.demo} onPlace={onPlace} next={next} />;
  if (list === "research") return <ResearchCards research={trip.research!} busy={trip.busy} onTake={dates.onTake} next={next} />;
  if (list !== "dates") return <OptionCards trip={trip} list={list} onChoose={onChoose} onDetails={() => onPlanner(list)} onView={onView} next={next} />;
  return (
    <section aria-label="Dates to choose from">
      <DateCards
        trip={trip}
        next={next}
        {...dates}
        className="mx-auto flex w-full max-w-3xl snap-x scroll-px-4 gap-3 overflow-x-auto [scrollbar-width:thin] px-4 pt-1 pb-4 sm:scroll-px-6 sm:px-6"
        itemClassName="w-[min(18rem,80vw)] shrink-0 snap-start shadow-soft"
      />
    </section>
  );
}
