import { useAgent } from "agents/react";
import { useState } from "react";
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
  const [browserId] = useState(() => getBrowserId());
  const [trip, setTrip] = useState<TripState>();
  const [error, setError] = useState<string>();
  const agent = useAgent<TripAgent, TripState>({
    agent: "TripAgent",
    name: browserId,
    onStateUpdate: setTrip,
  });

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
    if (await run(() => agent.stub.clearData())) {
      clearBrowserData();
      location.reload();
    }
  }

  if (!trip) return <p className="loading">Connecting to your trip…</p>;

  return (
    <main className="planner">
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
          // A new key resets the fields when the chat changes the trip.
          key={JSON.stringify(trip.details)}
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
