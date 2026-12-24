import { type FormEvent, useState } from "react";
import type { TripState } from "../agent/state";
import { formatDate, formatEuros, formatMoney } from "../domain/format";
import { NOT_SAVED, type WatchRequest } from "../domain/watch";
import { supportsPush } from "../lib/notifications";

interface PriceWatchProps {
  trip: TripState;
  /** False when this browser would lose the trip, and with it the way to stop a watch. */
  saved: boolean;
  onStart: (request: WatchRequest) => void;
  onCheck: () => void;
  onStop: () => void;
  /** Turns notifications on and resolves to a message for the user. */
  onNotify: () => Promise<string>;
}

const SHOWN_CHECKS = 7;
const moment = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function PriceWatchCard({ trip, saved, onStart, onCheck, onStop, onNotify }: PriceWatchProps) {
  const { watch, flights, demo, busy } = trip;
  const [notice, setNotice] = useState<string>();
  if (!watch && flights.status !== "ready") return null;

  async function notify() {
    setNotice(await onNotify().catch(() => "Notifications couldn't be turned on in this browser."));
  }

  return (
    <section className="card">
      <header className="card-header">
        <h2>Price watch</h2>
        <small className="notice">
          {demo ? "Invented prices that fall with each check" : "Live prices from Google Flights"}
        </small>
      </header>
      {!demo && <small>These are real fares. The flights you book here are test ones.</small>}
      {watch ? (
        <>
          <p>
            {watch.from} to {watch.to}, {formatDate(watch.departOn)} to {formatDate(watch.returnOn)}, checked
            every {watch.every} at {watch.time} ({watch.timeZone.replaceAll("_", " ")} time). Target:{" "}
            {formatEuros(watch.target)} for one traveller.
          </p>
          {watch.typical && (
            <small>
              Usual price: {formatEuros(watch.typical[0])} to {formatEuros(watch.typical[1])}
            </small>
          )}
          {watch.problem && <p className="error">{watch.problem}</p>}
          {watch.history.length > 0 && (
            <table className="summary">
              <caption className="visually-hidden">Latest checks, newest first</caption>
              <tbody>
                {watch.history
                  .slice(-SHOWN_CHECKS)
                  .reverse()
                  .map(({ at, price }) => (
                    <tr key={at}>
                      <th scope="row">{moment.format(new Date(at))}</th>
                      <td>
                        {price.amount <= watch.target && <span className="status booked">On target </span>}
                        {formatMoney(price)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          <small>
            {watch.nextCheckAt
              ? `Next check: ${moment.format(new Date(watch.nextCheckAt))}`
              : "This watch has ended, because the trip is about to start."}
          </small>
          <div className="actions">
            <button type="button" className="quiet" disabled={busy} onClick={onCheck}>
              Check now
            </button>
            {supportsPush() && (
              <button type="button" className="quiet" onClick={notify}>
                Turn on notifications
              </button>
            )}
            <button type="button" className="quiet" disabled={busy} onClick={onStop}>
              Stop watching
            </button>
          </div>
          {notice && <small role="status">{notice}</small>}
        </>
      ) : saved ? (
        <WatchForm disabled={busy} onStart={onStart} />
      ) : (
        <p>{NOT_SAVED}</p>
      )}
    </section>
  );
}

function WatchForm({ disabled, onStart }: { disabled: boolean; onStart: PriceWatchProps["onStart"] }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onStart({
      target: Number(data.get("target")),
      every: data.get("every") === "week" ? "week" : "day",
      time: String(data.get("time")),
    });
  }

  return (
    <form className="details" onSubmit={submit}>
      <label>
        Tell me at or below (€)
        <input name="target" type="number" min={1} step="any" required />
      </label>
      <label>
        Check every
        <select name="every">
          <option value="day">day</option>
          <option value="week">week</option>
        </select>
      </label>
      <label>
        At
        <input name="time" type="time" defaultValue="08:00" required />
      </label>
      <button type="submit" disabled={disabled}>
        Watch the price
      </button>
    </form>
  );
}
