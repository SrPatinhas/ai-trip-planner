import { useAgent } from "agents/react";
import { useEffect, useState } from "react";
import type { TripState } from "../agent/state";
import type { TripAgent } from "../agent/trip-agent";
import { clearBrowserData, getBrowserId } from "../lib/browser-id";
import { BookingPanel } from "./booking-panel";
import { Chat } from "./chat";
import { DetailsForm } from "./details-form";
import { FlightOptions } from "./flight-options";
import { StayOptions } from "./stay-options";
import { Summary } from "./summary";
import { TransportLinks } from "./transport-links";

export function TripApp() {
  const [browserId, setBrowserId] = useState<string>();
  const [online, setOnline] = useState(false);
  /** Stays true once this trip was cleared, here or in another tab. */
  const [cleared, setCleared] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [leftover, setLeftover] = useState(false);
  const [trip, setTrip] = useState<TripState>();
  const [error, setError] = useState<string>();
  const agent = useAgent<TripAgent, TripState>({
    agent: "TripAgent",
    name: browserId,
    // Wait for the saved ID, so that every tab opens the same agent.
    // After clearing, reconnecting would create an empty agent that nobody can find again.
    enabled: browserId !== undefined && (clearing || !cleared),
    onOpen: () => setOnline(true),
    onClose: () => setOnline(false),
    onStateUpdate: (next) => {
      setTrip(next);
      if (next.cleared) setCleared(true);
    },
  });

  useEffect(() => {
    void getBrowserId().then(setBrowserId);
  }, []);

  /** Runs an action on the agent and shows a message if it fails. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(undefined);
    try {
      await action();
      return true;
    } catch (cause) {
      console.error(cause);
      setError("That didn't work. Check your connection and try again.");
      return false;
    }
  }

  async function clearData() {
    setClearing(true);
    const done = await run(() => agent.stub.clearData());
    setClearing(false);
    if (!done) return;
    setCleared(true);
    await startOver();
  }

  /** Deletes this browser's copy, then opens a new trip. */
  async function startOver() {
    try {
      await clearBrowserData(browserId!);
      location.reload();
    } catch (cause) {
      console.error(cause);
      setLeftover(true);
    }
  }

  if (!trip) return <p className="loading">Connecting to your trip…</p>;

  if (cleared) {
    return (
      <main className="cleared">
        <p role="status">This trip was deleted.</p>
        {leftover && (
          <p className="error" role="alert">
            This browser may still keep data from the deleted trip. Try again, or delete this
            site's data in your browser settings.
          </p>
        )}
        <button type="button" disabled={clearing} onClick={startOver}>
          {leftover ? "Try again" : "Start a new trip"}
        </button>
      </main>
    );
  }

  return (
    <main className="planner">
      {!online && (
        // The trip stays on screen while the connection is down.
        <p className="error wide" role="status">
          Connection lost. Reconnecting…
        </p>
      )}
      {trip.demo && (
        <p className="notice wide">
          <strong>Demo mode:</strong> everything here is invented, and the chat only understands
          simple sentences.
        </p>
      )}
      {error && (
        <p className="error wide" role="alert">
          {error}
        </p>
      )}
      <Chat
        messages={trip.messages}
        busy={trip.busy}
        onSend={(text) => run(() => agent.stub.sendMessage(text))}
      />
      <div className="trip">
        <DetailsForm
          details={trip.details}
          disabled={trip.busy}
          onSave={(changes) => run(() => agent.stub.updateDetails(changes))}
        />
        <FlightOptions
          flights={trip.flights}
          travellers={trip.details.travellers ?? 1}
          demo={trip.demo}
          disabled={trip.busy}
          onSelect={(id) => run(() => agent.stub.selectFlight(id))}
          onSearch={() => run(() => agent.stub.searchAgain("flights"))}
        />
        <TransportLinks transport={trip.transport} />
        <StayOptions
          stays={trip.stays}
          details={trip.details}
          demo={trip.demo}
          disabled={trip.busy}
          onSelect={(id) => run(() => agent.stub.selectStay(id))}
          onSearch={() => run(() => agent.stub.searchAgain("stays"))}
        />
        <Summary trip={trip} />
        <BookingPanel
          trip={trip}
          onStart={() => run(() => agent.stub.startBooking())}
          onApprove={(id, price, party) => run(() => agent.stub.approveItem(id, price, party))}
          onDecline={(id) => run(() => agent.stub.declineItem(id))}
          onCancel={(kind) => run(() => agent.stub.cancelItem(kind))}
        />
        <button type="button" className="quiet" onClick={clearData}>
          Clear my data
        </button>
      </div>
    </main>
  );
}
