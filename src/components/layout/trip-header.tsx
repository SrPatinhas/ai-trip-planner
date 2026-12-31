import { CalendarDays, Menu, PanelRightClose, PanelRightOpen, Users } from "lucide-react";
import type { ReactNode, Ref } from "react";
import type { TripState } from "../../agent/state";
import { formatDateRange, plural } from "../../domain/format";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

interface TripHeaderProps {
  trip: Pick<TripState, "details" | "demo">;
  /** Opens the conversations on a small screen. Left out when the sidebar is always there. */
  onMenu?: () => void;
  menuButtonRef?: Ref<HTMLButtonElement>;
  planner: { open: boolean; toggle: () => void; buttonRef: Ref<HTMLButtonElement> };
}

export const tripTitle = ({ destination }: TripState["details"]): string => destination ?? "New trip";

export const tripDates = ({ departOn, returnOn }: TripState["details"]): string | null =>
  departOn && returnOn ? formatDateRange(departOn, returnOn) : null;

export function TripHeader({ trip, onMenu, menuButtonRef, planner }: TripHeaderProps) {
  const { details, demo } = trip;
  const dates = tripDates(details);
  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-6">
      {onMenu && (
        <Button ref={menuButtonRef} variant="ghost" size="icon" aria-label="Open the conversations" onClick={onMenu}>
          <Menu />
        </Button>
      )}
      <h1 className="min-w-0 flex-1 truncate text-xl leading-9 font-semibold sm:text-2xl sm:leading-9">{tripTitle(details)}</h1>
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
      <ul className="flex basis-full flex-wrap gap-2 text-sm">
        <Fact icon={<CalendarDays aria-hidden />}>{dates ?? "No dates yet"}</Fact>
        {details.travellers && <Fact icon={<Users aria-hidden />}>{plural(details.travellers, "traveller")}</Fact>}
        <li>
          <Badge variant="warning" className="h-7 rounded-lg px-2.5">
            {demo ? "Demo, test bookings only" : "Test bookings only"}
          </Badge>
        </li>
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
