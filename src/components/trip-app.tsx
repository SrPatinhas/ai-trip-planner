import { useAgent } from "agents/react";
import { useEffect, useState } from "react";
import type { TripState } from "../agent/state";
import type { TripAgent } from "../agent/trip-agent";
import { clearBrowserData, getBrowserId } from "../lib/browser-id";
import { subscribeToPush, unsubscribeFromPush } from "../lib/notifications";
import { BookingPanel } from "./booking-panel";
import { Chat } from "./chat";
import { DetailsForm } from "./details-form";
import { FlightOptions } from "./flight-options";
import { PriceWatchCard } from "./price-watch";
import { StayOptions } from "./stay-options";
import { Summary } from "./summary";
import { TransportLinks } from "./transport-links";
import { VoiceCall } from "./voice-call";

export function TripApp() {
  const [browserId, setBrowserId] = useState<string>();
  const [online, setOnline] = useState(false);
  const [trip, setTrip] = useState<TripState>();
  const [error, setError] = useState<string>();
  const agent = useAgent<TripAgent, TripState>({
    agent: "TripAgent",
    name: browserId,
    // Wait for the saved ID, so that every tab opens the same agent.
    enabled: browserId !== undefined,
    onOpen: () => setOnline(true),
    onClose: () => setOnline(false),
    onStateUpdate: setTrip,
  });

  useEffect(() => {
    void getBrowserId().then(setBrowserId);
  }, []);

  useEffect(() => {
    if (!online) return;
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    agent.stub.setTimeZone(timeZone).catch(console.error);
  }, [agent, online]);

  /** Turns notifications on and returns what to tell the user. */
  async function enableNotifications(): Promise<string> {
    const key = await agent.stub.getPushKey();
    if (!key) return "Notifications aren't set up here. Price drops still appear in the chat.";
    const subscription = await subscribeToPush(key);
    if (!subscription) return "Your browser is blocking notifications for this site.";
    await agent.stub.savePushSubscription(subscription);
    return "Notifications are on for this browser.";
  }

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
      await unsubscribeFromPush().catch(console.error);
      await clearBrowserData();
      location.reload();
    }
  }

  if (!browserId || !trip) return <p className="loading">Connecting to your trip…</p>;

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
      >
        {trip.demo ? (
          <p className="voice">
            <small>Voice calls need Workers AI, so they are off in demo mode.</small>
          </p>
        ) : (
          <VoiceCall browserId={browserId} />
        )}
      </Chat>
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
        <PriceWatchCard
          trip={trip}
          onStart={(request) => run(() => agent.stub.startWatch(request))}
          onCheck={() => run(() => agent.stub.checkPriceNow())}
          onStop={() => run(() => agent.stub.stopWatch())}
          onNotify={enableNotifications}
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
