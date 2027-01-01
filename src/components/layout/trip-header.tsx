import { CalendarDays, Menu, PanelRightClose, PanelRightOpen, Users } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import { placeOf, type TripState } from "../../agent/state";
import { plural } from "../../domain/format";
import { Flag } from "../flag";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { autoTitle, tripDates } from "./sidebar";

interface TripHeaderProps {
  trip: Pick<TripState, "details" | "demo" | "place" | "option" | "alternatives" | "stops">;
  /** What the user calls it, in place of the destinations. */
  name?: string;
  /** Opens the date options in the planner. */
  onDates?: () => void;
  /** Opens the conversations on a small screen. Left out when the sidebar is always there. */
  onMenu?: () => void;
  menuButtonRef?: Ref<HTMLButtonElement>;
  modes?: ReactNode;
  /** What is left of the daily limits. */
  usage?: ReactNode;
  /** Left out until the trip is there. */
  planner?: { open: boolean; toggle: () => void; buttonRef: Ref<HTMLButtonElement> };
  /** Whether the user just moved here from another conversation, so that the focus follows. */
  focus: boolean;
}

export function TripHeader({ trip, name, onMenu, menuButtonRef, modes, usage, planner, onDates, focus }: TripHeaderProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  const { details, demo, option, alternatives, stops } = trip;
  const dates = tripDates(details);
  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-6">
      {onMenu && (
        <Button ref={menuButtonRef} variant="ghost" size="icon" aria-label="Open the conversations" onClick={onMenu}>
          <Menu />
        </Button>
      )}
      <Flag country={placeOf(trip)?.country} className="w-8" />
      <h1 ref={heading} tabIndex={-1} className="outline-none min-w-0 flex-1 truncate text-xl leading-9 font-semibold sm:text-2xl sm:leading-9">{name ?? [autoTitle(details), ...stops.map((stop) => stop.destination)].join(", ")}</h1>
      {modes}
      {planner && (
        <Button
          ref={planner.buttonRef}
          variant="outline"
          aria-expanded={planner.open}
          aria-label={planner.open ? "Hide the trip planner" : "Show the trip planner"}
          onClick={planner.toggle}
        >
          {planner.open ? <PanelRightClose /> : <PanelRightOpen />}
          Trip
        </Button>
      )}
      <ul className="flex basis-full flex-wrap items-center gap-2 text-sm">
        <Fact icon={<CalendarDays aria-hidden />}>{dates ?? "No dates yet"}</Fact>
        {alternatives.length > 0 && (
          <li>
            <Button variant="outline" size="sm" className="h-7 px-2.5 text-sm" onClick={onDates}>
              Option {option.letter} of {alternatives.length + 1}
              <span className="sr-only">: compare the dates</span>
            </Button>
          </li>
        )}
        {details.travellers && <Fact icon={<Users aria-hidden />}>{plural(details.travellers, "traveller")}</Fact>}
        <li>
          <Badge variant="warning" className="h-7 rounded-lg px-2.5">
            {demo ? "Demo, test bookings only" : "Test bookings only"}
          </Badge>
        </li>
        {usage && <li className="-mr-1.5 ml-auto">{usage}</li>}
      </ul>
    </header>
  );
}

const Fact = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <li className="flex h-7 items-center gap-1.5 rounded-lg border bg-card px-2.5 [&_svg]:size-4 [&_svg]:text-primary-strong">
    {icon}
    {children}
  </li>
);
