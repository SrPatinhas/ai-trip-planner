import { BadgeCheck, CalendarDays, CircleX, type LucideIcon, MapPin, PartyPopper, Plane, Tag, Ticket, TriangleAlert, BedDouble } from "lucide-react";
import { useId, useState } from "react";
import type { Activity, ActivityType } from "../agent/activity";
import { Hint, Section } from "./section";
import { Button } from "./ui/button";
import { useMoney } from "../lib/use-money";

const SHOWN = 5;
const moment = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

const ICONS: Record<ActivityType, LucideIcon | null> = {
  created: MapPin,
  destination: MapPin,
  dates: CalendarDays,
  "dates-added": CalendarDays,
  // The part decides.
  selected: null,
  price: Tag,
  booked: BadgeCheck,
  "not-booked": CircleX,
  unconfirmed: TriangleAlert,
  cancelled: CircleX,
  "experience-added": Ticket,
  "experience-removed": Ticket,
  completed: PartyPopper,
};

/** What happened to the trip, the latest first. */
export function ActivityLog({ activity }: { activity: Activity[] }) {
  const [isOpen, setOpen] = useState(false);
  const list = useId();
  const { pricesIn } = useMoney();
  if (activity.length === 0) return null;
  const latest = activity.toReversed();
  return (
    <Section title="Activity">
      <ol id={list} aria-label="What happened to the trip, the latest first" className="grid w-full gap-3">
        {(isOpen ? latest : latest.slice(0, SHOWN)).map(({ id, at, type, part, text, from, to }) => {
          const Icon = ICONS[type] ?? (part === "flight" ? Plane : BedDouble);
          return (
            <li key={id} className="flex gap-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-primary-strong">
                <Icon aria-hidden className="size-4" />
              </span>
              <span className="grid min-w-0 gap-0.5 wrap-anywhere">
                <strong className="text-sm">{text}</strong>
                {from && to ? (
                  <span className="text-[0.8125rem]">
                    From {pricesIn(from)} to {pricesIn(to)}
                  </span>
                ) : (
                  (from ?? to) && <span className="text-[0.8125rem]">{pricesIn((from ?? to)!)}</span>
                )}
                <Hint>
                  <time dateTime={at}>{moment.format(new Date(at))}</time>
                </Hint>
              </span>
            </li>
          );
        })}
      </ol>
      {latest.length > SHOWN && (
        <Button variant="outline" aria-expanded={isOpen} aria-controls={list} onClick={() => setOpen(!isOpen)}>
          {isOpen ? "Show fewer" : `Show all ${latest.length}`}
        </Button>
      )}
    </Section>
  );
}
