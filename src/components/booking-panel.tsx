import { useEffect, useRef, useState } from "react";
import { itemsToBook, reviewItems } from "../agent/booking-items";
import { EXPIRED_FLIGHT_PRICE } from "../agent/replies";
import { isAllHeld, isComplete, selected, type TripState } from "../agent/state";
import { type BookingItem, itemKey, itemName, type ItemStatus, TRIP_NOT_SAVED, unconfirmed } from "../domain/booking";
import { formatMoney } from "../domain/format";
import { addUp, type Money } from "../domain/money";
import type { Party } from "../domain/travellers";
import { loadParty, onPartyCleared, saveParty } from "../lib/party";
import { useRenderAt } from "../lib/use-render-at";
import { ActionButton } from "./action-button";
import { type BookingLock, CancelDialog, lockOn } from "./booking-lock";
import { Hint, Section } from "./section";
import { TravellersForm } from "./travellers-form";
import { Badge } from "./ui/badge";
import { useMoney } from "../lib/use-money";

interface BookingPanelProps {
  trip: TripState;
  /** Whether this browser can open the trip again. */
  saved: boolean;
  /** False while the connection is down. An approval must not be sent later by itself. */
  online: boolean;
  /** Each resolves to why nothing was done, or to null. */
  onStart: () => Promise<string | null>;
  onApprove: (approvalId: string, price: Money, party: Party) => Promise<string | null>;
  onDecline: (approvalId: string) => Promise<string | null>;
  onCancel: (approvalId: string) => Promise<string | null>;
  onNotBooked: (approvalId: string) => Promise<string | null>;
}

const STATUS: Record<ItemStatus, string> = {
  waiting: "Waiting",
  checking: "Checking the price…",
  approval: "Needs your approval",
  booking: "Booking…",
  booked: "Booked (test)",
  failed: "Not booked",
  unknown: "Not confirmed",
  cancelled: "Cancelled",
};

const BADGE: Record<ItemStatus, "secondary" | "warning" | "success" | "destructive"> = {
  waiting: "secondary",
  checking: "secondary",
  approval: "warning",
  booking: "secondary",
  booked: "success",
  failed: "destructive",
  unknown: "destructive",
  cancelled: "secondary",
};

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

export const BOOKINGS = "bookings";

export function BookingPanel({ trip, saved: tripSaved, online, onStart, onNotBooked, onCancel, ...answers }: BookingPanelProps) {
  const { booking, details } = trip;
  const [saved, setSaved] = useState(() => loadParty());
  const [kept, setKept] = useState(true);
  const [formVersion, setFormVersion] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => onPartyCleared(() => {
    setSaved(null);
    setKept(true);
    setFormVersion((version) => version + 1);
  }), []);
  // Details saved for another number of travellers have to be completed first.
  const party = saved?.travellers.length === details.travellers ? saved : null;

  const hasTrip = isComplete(trip);
  const open = unconfirmed(booking);
  const done = isAllHeld(trip);
  const flight = selected(trip.flights);
  useRenderAt(flight?.expiresAt);
  if (!booking && !hasTrip) return null;

  const items = reviewItems(trip);
  const booked = items.filter(({ item }) => item.status === "booked").length;
  const isReview = hasTrip && !done && !booking?.running;
  const toBook = isReview ? itemsToBook(trip) : [];
  const fees = addUp(toBook.flatMap(({ payAtStay }) => payAtStay ?? []));
  const expired = toBook.some(({ kind }) => kind === "flight") && flight !== null && Date.parse(flight.expiresAt) <= Date.now();

  return (
    <Section
      title="Booking"
      id={BOOKINGS}
      note={booking && <Hint>{booked} of {items.length} booked</Hint>}
      ref={panel}
      tabIndex={-1}
    >
      {isReview && <p>{booking ? "This is what is left to book, and what is already there." : "Check what will be booked."}</p>}
      {items.length > 0 && (
        <ul className="grid w-full gap-3">
          {items.map(({ item, isDraft }) => (
            <Item
              key={itemKey(item)}
              item={item}
              isDraft={isDraft}
              lock={lockOn(trip, itemKey(item), online, onCancel)}
              idle={online && !booking?.running && !trip.busy}
              online={online}
              // Another tab may have changed the details. If this one couldn't save its own, the saved ones are older.
              readParty={() => {
                const latest = kept ? loadParty() : party;
                return latest?.travellers.length === details.travellers ? latest : null;
              }}
              hasParty={party !== null}
              onNotBooked={onNotBooked}
              {...answers}
            />
          ))}
        </ul>
      )}
      {toBook.length > 0 && (
        <p className="flex w-full flex-wrap justify-between gap-x-3 border-t pt-3 font-semibold">
          <span>{booking ? "Left to book" : "Total to book"}</span>
          <span className="text-right tabular-nums">
            {addUp(toBook.map(({ price }) => price)).map(formatMoney).join(" + ")}
            {fees.length > 0 && <Hint className="block font-normal">plus {fees.map(formatMoney).join(" + ")} paid at the stay</Hint>}
          </span>
        </p>
      )}
      {expired && <p className="text-destructive">{EXPIRED_FLIGHT_PRICE}</p>}
      {hasTrip && !done && (
        <TravellersForm
          key={`${details.travellers}:${formVersion}`}
          count={details.travellers ?? 1}
          departOn={details.departOn}
          saved={saved}
          onSave={(next) => {
            setKept(saveParty(next));
            setSaved(next);
          }}
        />
      )}
      {!kept && (
        <p className="text-destructive" role="alert">
          This browser couldn't save the traveller details. You can use them now, but they are gone
          once you refresh or close this page.
        </p>
      )}
      {isReview && (
        <>
          <ActionButton
            blocked={!online || !tripSaved || !party || trip.busy || open !== null || expired}
            next={panel}
            onAction={onStart}
          >
            Book this trip
          </ActionButton>
          <Hint>
            {!tripSaved
              ? `${TRIP_NOT_SAVED}.`
              : open
                ? `Settle the ${itemName(open)} above first.`
                : party
                ? "You approve each item and its exact price before it is booked."
                : "Save the traveller details first."}
          </Hint>
        </>
      )}
    </Section>
  );
}

interface ItemProps
  extends Pick<BookingPanelProps, "online" | "onApprove" | "onDecline" | "onNotBooked"> {
  item: BookingItem;
  /** Chosen, but not part of a booking yet. */
  isDraft: boolean;
  lock: BookingLock | null;
  /** Whether nothing else is going on, so that a finished item can be changed. */
  idle: boolean;
  hasParty: boolean;
  readParty: () => Party | null;
}

function Item({ item, isDraft, lock, idle, online, hasParty, readParty, onApprove, onDecline, onNotBooked }: ItemProps) {
  const { title, facts, terms, price, payAtStay, previousPrice, status, approvalId, approveBy, reference, providerId, problem } = item;
  const self = useRef<HTMLLIElement>(null);
  const [asking, setAsking] = useState(false);
  const said = isDraft ? "Selected" : STATUS[status];

  async function approve(): Promise<string | null> {
    const party = readParty();
    return party ? onApprove(approvalId!, price, party) : "Save the traveller details first.";
  }

  const { about } = useMoney();
  return (
    <li
      ref={self}
      tabIndex={-1}
      className="grid justify-items-start gap-2 rounded-lg border bg-secondary p-3"
      aria-label={`${title}: ${said}`}
    >
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <strong>{title}</strong>
        <Badge variant={isDraft ? "outline" : BADGE[status]}>{said}</Badge>
      </div>
      {facts?.map((fact) => (
        <Hint key={fact}>{fact}</Hint>
      ))}
      {terms && <Hint>{terms}</Hint>}
      <p>
        {formatMoney(price)}
        {about(price)}
        {payAtStay && ` plus ${formatMoney(payAtStay)}${about(payAtStay)} paid at the stay`}
        {status === "approval" && previousPrice && (
          <span className="text-destructive"> changed from {formatMoney(previousPrice)}</span>
        )}
      </p>
      {reference && status === "booked" && (
        <p>
          Confirmation code: <strong className="tabular-nums">{reference}</strong>
        </p>
      )}
      {problem && <p className="text-destructive">{problem}</p>}
      {status === "unknown" && providerId && <p>The provider calls it {providerId}.</p>}
      {status === "approval" && approvalId && (
        <>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              blocked={!online || !hasParty}
              next={self}
              label={`Approve ${formatMoney(price)} for ${title}`}
              onAction={approve}
            >
              Approve {formatMoney(price)}
            </ActionButton>
            <ActionButton quiet blocked={!online} next={self} onAction={() => onDecline(approvalId)}>
              Don't book
            </ActionButton>
          </div>
          {approveBy && <Hint>Answer before {clock.format(new Date(approveBy))}. After that, it is not booked.</Hint>}
        </>
      )}
      {status === "booked" && approvalId && (
        <ActionButton
          quiet
          blocked={!idle}
          next={self}
          onAction={async () => {
            setAsking(true);
            return null;
          }}
        >
          Cancel this booking
        </ActionButton>
      )}
      <CancelDialog lock={lock} open={asking} onOpen={setAsking} next={self} />
      {status === "unknown" && approvalId && (
        <>
          <ActionButton quiet blocked={!idle} next={self} onAction={() => onNotBooked(approvalId)}>
            It was not booked
          </ActionButton>
          <Hint>Tap this only after you, or whoever runs this app, looked in the provider's dashboard.</Hint>
        </>
      )}
    </li>
  );
}
