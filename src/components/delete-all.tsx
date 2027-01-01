import { useEffect, useRef, useState } from "react";
import { type BookingItem, CLEAR_PROBLEMS, unresolved } from "../domain/booking";
import { plural } from "../domain/format";
import { type ConnectedTrip, connectTrip } from "../lib/all-trips";
import { type Browser, forgetEverything, forgetPreferences, forgetTrip, getPushOwner, openBrowser } from "../lib/browser-id";
import { unsubscribeFromPush } from "../lib/notifications";
import { BookingsLeft } from "./bookings-left";
import { FullPage } from "./full-page";
import { Button } from "./ui/button";

type Step =
  | { name: "checking" }
  | { name: "deleting" }
  | { name: "asking"; trips: ConnectedTrip[]; bookings: BookingItem[] }
  | { name: "stopped"; problem: string };

/** Defined once, because React calls a new function again on each render. */
const focusOnMount = (node: HTMLElement | null) => node?.focus();

/** Deletes every trip and everything else that this browser and the server keep. It replaces the page. */
export function DeleteAll({ browser, onKeep }: { browser: Browser; onKeep: () => void }) {
  const [step, setStep] = useState<Step>({ name: "checking" });
  const [attempt, setAttempt] = useState(0);
  /** Once something is deleted, going back would open a trip that is gone. */
  const [started, setStarted] = useState(false);
  /** Whether another tab started a trip while the others were being deleted. */
  const [another, setAnother] = useState(false);
  const gone = useRef(new Set<string>());
  /** The trip that this browser knows under each ID. */
  const saved = useRef(new Map<string, string | undefined>());
  const connected = useRef<ConnectedTrip[]>([]);

  useEffect(() => {
    let current = true;
    const check = async () => {
      // A browser that saves nothing would come up with a new trip, instead of the open one.
      const latest = browser.saved ? await openBrowser() : browser;
      const { conversations } = latest.saved ? latest : browser;
      saved.current = new Map(conversations.map(({ id, tripId }) => [id, tripId]));
      const ids = new Set(saved.current.keys());
      // Another tab may have taken the open one off the list, and a new trip can have started in it.
      if (!gone.current.has(browser.openId)) ids.add(browser.openId);
      const results = await Promise.allSettled([...ids].map((id) => connectTrip(id)));
      const trips = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      if (!current) return trips.forEach(({ close }) => close());
      connected.current = trips;
      const items = trips.flatMap(({ state }) => state.booking?.items ?? []);
      if (trips.length < ids.size) {
        setStep({ name: "stopped", problem: "I can't reach all your trips. Check your connection and try again." });
      } else if (items.some(({ status }) => status === "booking")) {
        setStep({ name: "stopped", problem: `${CLEAR_PROBLEMS.booking}.` });
      } else {
        setStep({ name: "asking", trips, bookings: trips.flatMap(({ state }) => unresolved(state.booking)) });
      }
    };
    void check();
    return () => {
      current = false;
      connected.current.forEach(({ close }) => close());
      connected.current = [];
    };
  }, [attempt]);

  async function deleteAll(trips: ConnectedTrip[]) {
    setStarted(true);
    setStep({ name: "deleting" });
    const results = await Promise.allSettled(
      trips.map(async ({ id, state, delete: remove }) => {
        await remove(unresolved(state.booking).map(({ approvalId }) => approvalId!), true);
        gone.current.add(id);
        if (!browser.saved) return;
        await forgetTrip(id, state.tripId);
        // When another trip answered, the saved one is gone: its deletion finished after an earlier try gave up.
        const before = saved.current.get(id);
        if (before && before !== state.tripId) await forgetTrip(id, before);
      }),
    );
    const failures = results.filter(({ status }) => status === "rejected");
    if (failures.length > 0) {
      console.error("Could not delete every trip", failures);
      return setStep({
        name: "stopped",
        problem: `${plural(failures.length, "trip")} may not be deleted yet. The server keeps trying with what it has started. Try again to check.`,
      });
    }
    try {
      if (!browser.saved) forgetPreferences();
      else if (!(await forgetSaved())) {
        setAnother(true);
        return checkAgain();
      }
      location.reload();
    } catch (error) {
      console.error(error);
      setStep({
        name: "stopped",
        problem:
          "Your trips are deleted from the server, but this browser may still keep some data. Try again, or delete this site's data in your browser settings.",
      });
    }
  }

  /** Returns false when another tab has started a trip in the meantime. */
  async function forgetSaved(): Promise<boolean> {
    const notified = await getPushOwner();
    const { conversations } = await openBrowser();
    const isLeft = conversations.some(({ tripId }) => tripId === notified);
    if (typeof notified === "string" && !isLeft) await unsubscribeFromPush(notified);
    return forgetEverything();
  }

  function checkAgain() {
    setStep({ name: "checking" });
    setAttempt((times) => times + 1);
  }

  // Without a saved list, only this page knows the trip, so it can't load again.
  const leave = started && browser.saved ? () => location.reload() : onKeep;

  if (step.name === "checking" || step.name === "deleting") {
    return (
      <FullPage>
        <p role="status">{step.name === "checking" ? "Checking your trips…" : "Deleting all your data…"}</p>
        {step.name === "checking" && !started && (
          <Button variant="outline" onClick={onKeep}>
            Keep my data
          </Button>
        )}
      </FullPage>
    );
  }

  if (step.name === "stopped") {
    return (
      <FullPage>
        <p className="text-destructive" role="alert">
          {step.problem}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={checkAgain}>Try again</Button>
          <Button variant="outline" onClick={leave}>
            {started ? "Go back to the app" : "Keep my data"}
          </Button>
        </div>
      </FullPage>
    );
  }

  const { trips, bookings } = step;
  return (
    <FullPage>
      <h1 className="text-xl font-semibold" tabIndex={-1} ref={focusOnMount}>
        Delete all your data?
      </h1>
      {another && <p>Another tab started a trip in the meantime. The trips from before are deleted.</p>}
      <p>
        This deletes {plural(trips.length, "trip")}, your traveller details and your settings, here and on the server.
        It can't be undone.
      </p>
      {bookings.length > 0 && <BookingsLeft bookings={bookings} />}
      <div className="flex flex-wrap gap-2">
        <Button onClick={leave}>{started ? "Keep the rest" : "Keep my data"}</Button>
        <Button variant="outline" onClick={() => deleteAll(trips)}>
          Delete everything
        </Button>
      </div>
    </FullPage>
  );
}
