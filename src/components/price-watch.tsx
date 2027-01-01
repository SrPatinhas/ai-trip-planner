import { type FormEvent, useRef, useState } from "react";
import type { TripState } from "../agent/state";
import { formatDate } from "../domain/format";
import { NOT_SAVED, type WatchRequest } from "../domain/watch";
import { supportsPush } from "../lib/notifications";
import { ActionButton } from "./action-button";
import { Field, FIELDS, Hint, Section, SourceNote } from "./section";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { useMoney } from "../lib/use-money";

interface PriceWatchProps {
  trip: TripState;
  /** False when this browser would lose the trip, and with it the way to stop a watch. */
  saved: boolean;
  /** Each resolves to why nothing was done, or to null. */
  onStart: (request: WatchRequest) => Promise<string | null>;
  onCheck: () => Promise<string | null>;
  onStop: () => Promise<string | null>;
  /** Turns notifications on and resolves to a message for the user. */
  onNotify: () => Promise<string>;
}

const SHOWN_CHECKS = 7;
const moment = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function PriceWatchCard({ trip, saved, onStart, onCheck, onStop, onNotify }: PriceWatchProps) {
  const { money, euros } = useMoney();
  const { watch, flights, demo, busy } = trip;
  const [notice, setNotice] = useState<string>();
  const card = useRef<HTMLDivElement>(null);
  if (!watch && flights.status !== "ready") return null;

  async function notify() {
    setNotice(await onNotify().catch(() => "Notifications couldn't be turned on in this browser."));
  }

  return (
    <Section
      title="Price watch"
      ref={card}
      tabIndex={-1}
      note={
        <SourceNote>
          {demo ? "Invented prices that fall with each check" : "Live prices from Google Flights"}
        </SourceNote>
      }
    >
      {!demo && <Hint>These are real fares. The flights you book here are test ones.</Hint>}
      {watch ? (
        <>
          <p>
            {watch.from} to {watch.to}, {formatDate(watch.departOn)} to {formatDate(watch.returnOn)}, checked
            every {watch.every} at {watch.time} ({watch.timeZone.replaceAll("_", " ")} time). Target:{" "}
            {euros(watch.target)} for one traveller.
          </p>
          {watch.typical && (
            <Hint>
              Usual price: {euros(watch.typical[0])} to {euros(watch.typical[1])}
            </Hint>
          )}
          {watch.problem && <p className="text-destructive">{watch.problem}</p>}
          {watch.history.length > 0 && (
            <table className="w-full">
              <caption className="sr-only">Latest checks, newest first</caption>
              <tbody>
                {watch.history
                  .slice(-SHOWN_CHECKS)
                  .reverse()
                  .map(({ at, price }) => (
                    <tr key={at} className="border-b last:border-0 [&>td]:py-2 [&>td]:pl-3 [&>td]:text-right [&>td]:whitespace-nowrap [&>td]:tabular-nums [&>th]:py-2 [&>th]:text-left [&>th]:font-normal">
                      <th scope="row">{moment.format(new Date(at))}</th>
                      <td>
                        {price.amount <= watch.target && <Badge variant="success" className="mr-2">On target</Badge>}
                        {money(price)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          <Hint>
            {watch.nextCheckAt
              ? `Next check: ${moment.format(new Date(watch.nextCheckAt))}`
              : "This watch has ended."}
          </Hint>
          <div className="flex flex-wrap gap-2">
            <ActionButton quiet blocked={busy} onAction={onCheck}>
              Check now
            </ActionButton>
            {supportsPush() && (
              <Button variant="outline" onClick={notify}>
                Turn on notifications
              </Button>
            )}
            <ActionButton quiet blocked={busy} next={card} onAction={onStop}>
              Stop watching
            </ActionButton>
          </div>
          {notice && <Hint role="status">{notice}</Hint>}
        </>
      ) : saved ? (
        <WatchForm disabled={busy} onStart={onStart} />
      ) : (
        <p>{NOT_SAVED}</p>
      )}
    </Section>
  );
}

function WatchForm({ disabled, onStart }: { disabled: boolean; onStart: PriceWatchProps["onStart"] }) {
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const data = new FormData(event.currentTarget);
    setProblem(null);
    const refusal = await onStart({
      target: Number(data.get("target")),
      every: data.get("every") === "week" ? "week" : "day",
      time: String(data.get("time")),
    });
    setProblem(refusal);
  }

  return (
    <form className={FIELDS} onSubmit={submit}>
      <Field label="Tell me at or below (€ per traveller)">
        <Input name="target" type="number" min={1} step="any" required />
      </Field>
      <Field label="Check every">
        <NativeSelect name="every">
          <NativeSelectOption value="day">day</NativeSelectOption>
          <NativeSelectOption value="week">week</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field label="At">
        <Input name="time" type="time" defaultValue="08:00" required />
      </Field>
      <Button type="submit" aria-disabled={disabled}>
        Watch the price
      </Button>
      {problem && (
        <p className="col-span-full text-destructive" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
