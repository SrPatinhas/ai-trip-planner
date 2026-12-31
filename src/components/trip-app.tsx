import { useAgent } from "agents/react";
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { openList, selected, TRIP_DELETED, type TripState } from "../agent/state";
import type { SavedDetails, TripAgent } from "../agent/trip-agent";
import { APPROVAL_ENDED, CLEAR_PROBLEMS, TRIP_NOT_SAVED, unresolved } from "../domain/booking";
import { PARTY_PROBLEMS } from "../domain/travellers";
import { type DetailChanges, hasStayWishes, missingForFlights } from "../domain/trip";
import { type BrowserId, clearBrowserData, getBrowserId, keepTrip } from "../lib/browser-id";
import { subscribeToPush, unsubscribeFromPush } from "../lib/notifications";
import { stageOf } from "../lib/stage";
import { BookingPanel } from "./booking-panel";
import { Chat } from "./chat";
import { ClearData } from "./clear-data";
import { DeletedTrip } from "./deleted-trip";
import { DetailsForm } from "./details-form";
import { FlightOptions } from "./flight-options";
import { FullPage } from "./full-page";
import { AppShell } from "./layout/app-shell";
import { PlannerPanel } from "./layout/planner-panel";
import { PriceWatchCard } from "./price-watch";
import { Hint } from "./section";
import { StayOptions } from "./stay-options";
import { Summary } from "./summary";
import { TransportLinks } from "./transport-links";
import { Button } from "./ui/button";
import { VoiceCall } from "./voice-call";

/** A search can take a minute, so the library's 30 seconds would report failures that are none. */
const ANSWER_TIMEOUT_MS = 150_000;
/** After this long without a first connection, the page says so. */
const SLOW_CONNECTION_MS = 12_000;
/** The library's errors for a request that may have arrived. */
const NO_ANSWER = /timed out|connection closed/i;

/** Messages from the agent that help the user. Anything else is shown as a connection problem. */
const REFUSALS = new Set<string>([...Object.values(PARTY_PROBLEMS), ...Object.values(CLEAR_PROBLEMS), TRIP_NOT_SAVED, APPROVAL_ENDED]);

export function TripApp() {
  const [browserId, setBrowserId] = useState<BrowserId>();
  const [online, setOnline] = useState(false);
  /** Whether this trip was cleared, here or in another tab. It never goes back to "none". */
  const [deletion, setDeletion] = useState<"none" | "running" | "confirmed">("none");
  const clearedHere = useRef(false);
  const [leftover, setLeftover] = useState(false);
  const [trip, setTrip] = useState<TripState>();
  /** How often the user asked for the next step. */
  const [asked, setAsked] = useState(0);
  const [error, setError] = useState<string>();
  const agent = useAgent<TripAgent, TripState>({
    agent: "TripAgent",
    name: browserId?.id,
    // Wait for the saved ID, so that every tab opens the same agent.
    // After a deletion, reconnecting would create an empty agent that nobody can find again.
    enabled: browserId !== undefined && deletion !== "confirmed",
    defaultCallTimeout: ANSWER_TIMEOUT_MS,
    onOpen: () => setOnline(true),
    onClose: () => setOnline(false),
    onMessage: ({ data }) => {
      if (typeof data === "string" && JSON.parse(data).type === TRIP_DELETED) setDeletion("confirmed");
    },
    onStateUpdate: (next) => {
      // Keep the cleared trip, because its cleanup must not touch the new one under the same ID.
      setTrip((current) => (current?.cleared && !next.cleared ? current : next));
      setDeletion((current) => {
        if (next.cleared && current === "none") return "running";
        // An open trip under the same ID is a new, empty one, so the old one is gone.
        return !next.cleared && current === "running" ? "confirmed" : current;
      });
    },
  });

  useEffect(() => {
    void getBrowserId().then(setBrowserId);
  }, []);

  const [slow, setSlow] = useState(false);
  const connected = trip !== undefined;
  useEffect(() => {
    if (connected) return;
    const timer = setTimeout(() => setSlow(true), SLOW_CONNECTION_MS);
    return () => clearTimeout(timer);
  }, [connected]);

  const openTrip = trip && !trip.cleared ? trip.tripId : null;
  useEffect(() => {
    if (!online || !browserId || !openTrip) return;
    void reportBrowser(browserId, openTrip).catch(console.error);
  }, [agent, online, browserId, openTrip]);

  /** Tells the agent the time zone, and whether this browser can open this trip again. */
  async function reportBrowser({ id, saved }: BrowserId, tripId: string) {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    const kept = saved && (await keepTrip(id, tripId));
    // Another tab has cleaned up this ID in the meantime.
    if (saved && !kept) setBrowserId({ id, saved: false });
    else await agent.stub.setTimeZone(timeZone, kept);
  }

  /** Turns notifications on and returns what to tell the user. */
  async function enableNotifications(): Promise<string> {
    const key = await agent.stub.getPushKey();
    if (!key) return "Notifications aren't set up here. Price drops still appear in the chat.";
    const subscription = await subscribeToPush(key, trip!.tripId);
    if (!subscription) return "Your browser is blocking notifications for this site.";
    await agent.stub.savePushSubscription(subscription);
    return "Notifications are on for this browser.";
  }

  /** What to tell the user when a request to the agent fails. */
  function explain(cause: unknown): string {
    console.error(cause);
    const reason = cause instanceof Error ? cause.message : "";
    if (REFUSALS.has(reason)) return `${reason}.`;
    if (NO_ANSWER.test(reason)) return "No answer yet. It may still have worked, so look at the trip before you try again.";
    return "That didn't work. Check your connection and try again.";
  }

  /** Runs an action and resolves to why nothing was done, or to null. The button shows it. */
  async function attempt(action: () => Promise<string | null | void>): Promise<string | null> {
    try {
      return (await action()) ?? null;
    } catch (cause) {
      return explain(cause);
    }
  }

  /** The same for what has no button of its own. It shows the message at the top. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(undefined);
    try {
      await action();
      return true;
    } catch (cause) {
      setError(explain(cause));
      return false;
    }
  }

  async function saveDetails(changes: DetailChanges): Promise<SavedDetails | null> {
    let saved: SavedDetails | null = null;
    await run(async () => {
      saved = await agent.stub.updateDetails(changes);
    });
    return saved;
  }

  /** Resolves to false when the agent did not take the message. */
  async function send(text: string, listId: string | null, id: string): Promise<boolean> {
    let refusal: string | null = null;
    const answered = await run(async () => {
      refusal = await agent.stub.sendMessage(text, listId, id);
    });
    if (refusal) setError(refusal);
    return answered && !refusal;
  }

  /** `released` names the bookings that the user chose to leave behind. */
  async function clearData(released: string[] = []) {
    clearedHere.current = true;
    await run(() => agent.stub.clearData(trip!.tripId, released));
  }

  useEffect(() => {
    if (deletion === "confirmed" && clearedHere.current) void startOver();
  }, [deletion]);

  /** Deletes this browser's copy, then opens a new trip. */
  async function startOver() {
    const { id } = browserId!;
    const { tripId } = trip!;
    // One that fails must not keep the other from being cleaned up.
    const results = await Promise.allSettled([unsubscribeFromPush(tripId), clearBrowserData(id, tripId)]);
    const failures = results.filter(({ status }) => status === "rejected");
    if (failures.length === 0) return location.reload();
    console.error("Could not clean up this browser", failures);
    setLeftover(true);
  }

  if (!browserId || !trip) {
    return slow ? (
      <FullPage>
        <p role="alert">
          I can't reach your trip yet, and I'm still trying. Check your connection, or wait a minute and load the page
          again.
        </p>
        <Button onClick={() => location.reload()}>Try again</Button>
      </FullPage>
    ) : (
      <FullPage>Connecting to your trip…</FullPage>
    );
  }

  if (deletion !== "none") {
    return (
      <DeletedTrip
        confirmed={deletion === "confirmed"}
        leftover={leftover}
        onRetry={() => clearData()}
        onStartOver={startOver}
      />
    );
  }

  const list = openList(trip);
  const stage = stageOf(trip);
  return (
    <AppShell
      trip={trip}
      stage={stage}
      onNextStep={() => setAsked((times) => times + 1)}
      notices={
        <>
          {/* The trip stays on screen while the connection is down. */}
          {!online && <Notice role="status">Connection lost. Reconnecting…</Notice>}
          {!browserId.saved && (
            <Notice role="alert">
              <strong>This browser isn't saving data.</strong> If you refresh or close this page, you lose this trip for
              good and can no longer delete it. Use "Clear my data" before you leave.
            </Notice>
          )}
          {trip.demo && (
            <Notice warning>
              <strong>Demo mode:</strong> everything here is invented, and the chat only understands simple sentences.
            </Notice>
          )}
          {error && <Notice role="alert">{error}</Notice>}
        </>
      }
      chat={
        <Chat messages={trip.messages} busy={trip.busy} listId={list && trip[list].searchId} onSend={send}>
          {trip.demo ? (
            <Hint>Voice calls need Workers AI, so they are off in demo mode.</Hint>
          ) : (
            <VoiceCall browserId={browserId.id} />
          )}
        </Chat>
      }
      planner={
        <PlannerPanel
          stage={stage}
          asked={asked}
          overview={
            <>
              <BookingPanel
                trip={trip}
                saved={browserId.saved}
                online={online}
                onStart={() => attempt(() => agent.stub.startBooking())}
                onApprove={(id, price, party) => attempt(() => agent.stub.approveItem(id, price, party))}
                onDecline={(id) => attempt(() => agent.stub.declineItem(id))}
                onCancel={(id) => attempt(() => agent.stub.cancelItem(id))}
                onNotBooked={(id) => attempt(() => agent.stub.confirmNotBooked(id))}
              />
              <Summary trip={trip} />
              <DetailsForm
                details={trip.details}
                disabled={trip.busy}
                onSave={saveDetails}
              />
              <TransportLinks transport={trip.transport} />
              <ClearData bookings={unresolved(trip.booking)} onClear={clearData} />
              <Hint>Test bookings only. Nothing is reserved and no money moves.</Hint>
            </>
          }
          flights={
            <>
              <FlightOptions
                flights={trip.flights}
                travellers={trip.details.travellers ?? 1}
                demo={trip.demo}
                disabled={trip.busy}
                waiting={missingForFlights(trip.details) === null}
                onSelect={(id) => attempt(() => agent.stub.selectFlight(id, trip.flights.searchId))}
                onSearch={() => attempt(() => agent.stub.searchAgain("flights"))}
              />
              <PriceWatchCard
                trip={trip}
                saved={browserId.saved}
                onStart={(request) => attempt(() => agent.stub.startWatch(request))}
                onCheck={() => attempt(() => agent.stub.checkPriceNow())}
                onStop={() => attempt(() => agent.stub.stopWatch())}
                onNotify={enableNotifications}
              />
              <EmptyTab>Flights appear here once the agent knows your trip.</EmptyTab>
            </>
          }
          stays={
            <>
              <StayOptions
                stays={trip.stays}
                trip={trip}
                demo={trip.demo}
                disabled={trip.busy}
                waiting={selected(trip.flights) !== null && hasStayWishes(trip.details)}
                onSelect={(id) => attempt(() => agent.stub.selectStay(id, trip.stays.searchId))}
                onSearch={() => attempt(() => agent.stub.searchAgain("stays"))}
              />
              <EmptyTab>Places to stay appear here after you choose a flight.</EmptyTab>
            </>
          }
        />
      }
    />
  );
}

/** Shows only while the tab has nothing else. */
const EmptyTab = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground not-only:hidden">{children}</p>
);

const Notice = ({ warning, ...props }: ComponentProps<"p"> & { warning?: boolean }) => (
  <p
    className={cn(
      "border-b px-4 py-2 text-sm sm:px-6",
      warning ? "bg-warning-soft" : "bg-card text-destructive",
    )}
    {...props}
  />
);
