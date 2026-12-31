import { useRef, useState } from "react";
import { selected, type TripState } from "../agent/state";
import { type BookingItem, isHeld, type ItemStatus, TRIP_NOT_SAVED, unconfirmed } from "../domain/booking";
import { formatMoney } from "../domain/format";
import type { Money } from "../domain/money";
import type { Party } from "../domain/travellers";
import { loadParty, saveParty } from "../lib/party";
import { ActionButton } from "./action-button";
import { Hint, Section } from "./section";
import { TravellersForm } from "./travellers-form";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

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

export function BookingPanel({ trip, saved: tripSaved, online, onStart, onNotBooked, ...answers }: BookingPanelProps) {
  const { booking, details } = trip;
  const [saved, setSaved] = useState(() => loadParty());
  const [kept, setKept] = useState(true);
  const panel = useRef<HTMLDivElement>(null);
  // Details saved for another number of travellers have to be completed first.
  const party = saved?.travellers.length === details.travellers ? saved : null;

  const hasTrip = selected(trip.flights) && selected(trip.stays);
  const open = unconfirmed(booking);
  const done = isHeld(booking, "flight") && isHeld(booking, "stay");
  if (!booking && !hasTrip) return null;

  return (
    <Section title="Booking" ref={panel} tabIndex={-1}>
      {booking && (
        <ul className="grid w-full gap-3">
          {booking.items.map((item) => (
            <Item
              key={item.kind}
              item={item}
              idle={online && !booking.running && !trip.busy}
              online={online}
              // Another tab may have changed the details. If this one couldn't save its own, the saved ones are older.
              readParty={() => {
                const latest = (kept && loadParty()) || party;
                return latest?.travellers.length === details.travellers ? latest : null;
              }}
              hasParty={party !== null}
              onNotBooked={onNotBooked}
              {...answers}
            />
          ))}
        </ul>
      )}
      {hasTrip && !done && (
        <TravellersForm
          key={details.travellers}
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
      {hasTrip && !done && !booking?.running && (
        <>
          <ActionButton
            blocked={!online || !tripSaved || !party || trip.busy || open !== null}
            next={panel}
            onAction={onStart}
          >
            Book this trip
          </ActionButton>
          <Hint>
            {!tripSaved
              ? `${TRIP_NOT_SAVED}.`
              : open
                ? `Settle the ${open.kind} above first.`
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
  extends Pick<BookingPanelProps, "online" | "onApprove" | "onDecline" | "onCancel" | "onNotBooked"> {
  item: BookingItem;
  /** Whether nothing else is going on, so that a finished item can be changed. */
  idle: boolean;
  hasParty: boolean;
  readParty: () => Party | null;
}

function Item({ item, idle, online, hasParty, readParty, onApprove, onDecline, onCancel, onNotBooked }: ItemProps) {
  const { title, facts, price, payAtStay, previousPrice, status, approvalId, approveBy, reference, providerId, problem } = item;
  const self = useRef<HTMLLIElement>(null);
  const [asking, setAsking] = useState(false);

  async function approve(): Promise<string | null> {
    const party = readParty();
    return party ? onApprove(approvalId!, price, party) : "Save the traveller details first.";
  }

  return (
    <li
      ref={self}
      tabIndex={-1}
      className="grid justify-items-start gap-2 rounded-lg border bg-secondary p-3"
      aria-label={`${title}: ${STATUS[status]}`}
    >
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <strong>{title}</strong>
        <Badge variant={BADGE[status]}>{STATUS[status]}</Badge>
      </div>
      {facts?.map((fact) => (
        <Hint key={fact}>{fact}</Hint>
      ))}
      <p>
        {formatMoney(price)}
        {payAtStay && ` plus ${formatMoney(payAtStay)} paid at the stay`}
        {status === "approval" && previousPrice && (
          <span className="text-destructive"> changed from {formatMoney(previousPrice)}</span>
        )}
      </p>
      {reference && status === "booked" && <p>Confirmation code: {reference}</p>}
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
      {status === "booked" && approvalId && !asking && (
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
      {status === "booked" && approvalId && asking && (
        <div role="group" aria-label={`Cancel ${title}?`}>
          <p>Cancel it for good? The provider may keep part of the price.</p>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              quiet
              blocked={!idle}
              next={self}
              onAction={async () => {
                const refusal = await onCancel(approvalId);
                if (!refusal) setAsking(false);
                return refusal;
              }}
            >
              Yes, cancel it
            </ActionButton>
            <Button
              onClick={() => {
                setAsking(false);
                self.current?.focus();
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      )}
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
