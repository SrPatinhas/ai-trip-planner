import { CalendarPlus, CircleCheck, ListOrdered, Printer, ReceiptText, Ticket } from "lucide-react";
import { createPortal } from "react-dom";
import type { Itinerary } from "../agent/itinerary";
import type { TripState } from "../agent/state";
import { summaryOf } from "../agent/summary";
import { itemKey } from "../domain/booking";
import { formatDateRange, formatMoney, plural } from "../domain/format";
import { download, tripCalendar } from "../lib/calendar";
import { BOOKINGS } from "./booking-panel";
import { ITINERARY, ItineraryDays } from "./itinerary";
import { Hint, Section } from "./section";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { useMoney } from "../lib/use-money";

const TEST_NOTE = "These are test bookings. Nothing is reserved, and no ticket is valid.";

/** Takes the user to a part of the same tab, with the keyboard too. */
function show(id: string) {
  const part = document.getElementById(id);
  part?.scrollIntoView({ block: "start" });
  part?.focus({ preventScroll: true });
}

/** The confirmation, once the provider confirmed the flight and every stay. */
export function BookedTrip({ trip, itinerary, onExperiences }: { trip: TripState; itinerary: Itinerary; onExperiences: () => void }) {
  const { about } = useMoney();
  const { totals, extras } = summaryOf(trip);
  const { destination, departOn } = trip.details;
  const count = trip.booking!.items.filter(({ status }) => status === "booked").length;
  const file = `${destination!.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "trip"}-${departOn}.ics`;
  return (
    <Section title="Your trip is booked" note={<Badge variant="success">Test booking</Badge>}>
      <p className="flex items-start gap-2">
        <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
        {plural(count, "booking")} confirmed {trip.demo ? "in this demo" : "by the providers' test systems"}. Nothing is reserved and no money moved.
      </p>
      <p className="flex w-full flex-wrap justify-between gap-x-3 border-t pt-3 text-lg font-semibold">
        <span>{extras.length > 0 ? "Estimated total" : "Total"}</span>
        <span className="tabular-nums">{totals.map((total) => formatMoney(total) + about(total)).join(" + ")}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => show(ITINERARY)}>
          <ListOrdered aria-hidden /> Itinerary
        </Button>
        <Button variant="outline" onClick={() => show(BOOKINGS)}>
          <ReceiptText aria-hidden /> Bookings
        </Button>
        <Button variant="outline" onClick={onExperiences}>
          <Ticket aria-hidden /> Experiences
        </Button>
        <Button variant="outline" onClick={() => download(file, "text/calendar;charset=utf-8", tripCalendar(itinerary, trip.tripId))}>
          <CalendarPlus aria-hidden /> Add to calendar
        </Button>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden /> Print or save as PDF
        </Button>
      </div>
      <Hint>The calendar file opens in Google, Apple and Outlook calendars. Things to do without a day are not in it.</Hint>
      {createPortal(<PrintedTrip trip={trip} itinerary={itinerary} />, document.body)}
    </Section>
  );
}

/** What the browser prints instead of the app. Without grids around a page break, because browsers put the rest of one in the wrong place. */
function PrintedTrip({ trip, itinerary }: { trip: TripState; itinerary: Itinerary }) {
  const { destination, departOn, returnOn, travellers } = trip.details;
  const { totals, extras } = summaryOf(trip);
  return (
    <article data-print className="hidden space-y-5 text-black print:block">
      <header className="grid gap-1">
        <h1 className="text-2xl font-semibold">{[destination, ...trip.stops.map((stop) => stop.destination)].join(", ")}</h1>
        <p>
          {formatDateRange(departOn!, returnOn!)}, {plural(travellers ?? 1, "traveller")}
        </p>
        <p className="font-semibold">{TEST_NOTE}</p>
      </header>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Bookings</h2>
        <ul className="space-y-3">
          {trip.booking!.items
            .filter(({ status }) => status === "booked")
            .map((item) => (
              <li key={itemKey(item)} className="grid gap-0.5 break-inside-avoid">
                <strong>{item.title}</strong>
                {item.facts?.map((fact) => <span key={fact}>{fact}</span>)}
                {item.terms && <span>{item.terms}</span>}
                <span>
                  {formatMoney(item.price)}
                  {item.payAtStay && ` plus ${formatMoney(item.payAtStay)} paid at the stay`}
                </span>
                {item.reference && <span>Confirmation code: {item.reference}</span>}
              </li>
            ))}
        </ul>
        <p className="font-semibold">
          {extras.length > 0 ? "Estimated total with things to do" : "Total"}: {totals.map(formatMoney).join(" + ")}
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Itinerary</h2>
        <ItineraryDays itinerary={itinerary} trip={trip} />
      </section>
    </article>
  );
}
