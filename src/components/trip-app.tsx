import { useAgent } from "agents/react";
import { BedDouble, MapPinned, Plane } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { initialTripState, placeOf, selected, stayOf, TRIP_DELETED, type TripState } from "../agent/state";
import { isTripBooked, plannedExperiences } from "../agent/experiences";
import { itineraryOf } from "../agent/itinerary";
import { stayKeys } from "../domain/stops";
import type { SavedDetails, TripAgent } from "../agent/trip-agent";
import { APPROVAL_ENDED, CLEAR_PROBLEMS, TRIP_NOT_SAVED, unresolved } from "../domain/booking";
import type { DailyUsage } from "../domain/ai-use";
import { PARTY_PROBLEMS } from "../domain/travellers";
import { type DetailChanges, emptyDetails, hasStayWishes, missingForFlights } from "../domain/trip";
import { type Conversation, type ConversationSummary, forgetTrip, keepTrip } from "../lib/browser-id";
import { subscribeToPush, unsubscribeFromPush } from "../lib/notifications";
import { type PlannerTab, stageOf } from "../lib/stage";
import type { Send } from "../lib/unsent";
import { useLanguage } from "../lib/use-language";
import { workingOn } from "../lib/working";
import { lockOn } from "./booking-lock";
import { ActivityLog } from "./activity-log";
import { BookedTrip } from "./booked-trip";
import { BookingPanel } from "./booking-panel";
import { Chat } from "./chat";
import { DiscoverForm } from "./chat/discover-form";
import { TripForm } from "./chat/trip-form";
import { type DateDraft, type DateActions, DateOptions } from "./date-options";
import { DeleteTrip } from "./delete-trip";
import { DeletedTrip } from "./deleted-trip";
import type { DetailEdits } from "./details-form";
import { DetailsList } from "./details-list";
import { EmptyTab } from "./empty-tab";
import { Experiences } from "./experiences";
import { FlightOptions } from "./flight-options";
import { ItineraryCard } from "./itinerary";
import { AppShell } from "./layout/app-shell";
import type { SidebarContent } from "./layout/sidebar";
import type { OnView } from "./list-controls";
import { PlannerPanel } from "./layout/planner-panel";
import { PriceWatchCard } from "./price-watch";
import { Hint } from "./section";
import { StayOptions } from "./stay-options";
import { type StopDrafts, StopsList } from "./stops";
import { Summary } from "./summary";
import { TripMap } from "./trip-map";
import { TripOverview } from "./trip-overview";
import { TransportLinks } from "./transport-links";
import { Button } from "./ui/button";
import { UsageMeter } from "./usage-meter";
import { CallBar } from "./voice/call-bar";
import { CallProvider } from "./voice/call-provider";
import { type Mode, ModeSwitch } from "./voice/mode-switch";
import { VoiceMode } from "./voice/voice-mode";

/** A search can take a minute, so the library's 30 seconds would report failures that are none. */
const ANSWER_TIMEOUT_MS = 150_000;
/** After this long without a first connection, the page says so. */
const SLOW_CONNECTION_MS = 12_000;
/** The library's errors for a request that may have arrived. */
const NO_ANSWER = /timed out|connection closed/i;

/** Messages from the agent that help the user. Anything else is shown as a connection problem. */
const REFUSALS = new Set<string>([...Object.values(PARTY_PROBLEMS), ...Object.values(CLEAR_PROBLEMS), TRIP_NOT_SAVED, APPROVAL_ENDED]);

interface TripAppProps {
  /** Names the agent of this conversation. */
  id: string;
  /** The browser's own ID, for the daily limits. */
  owner: string;
  /** False when the browser refused to save this conversation, or another tab removed it. */
  saved: boolean;
  /** Whether the user just moved here from another conversation. */
  moved: boolean;
  /** What the list knows about the trip, to show until the agent answers. */
  summary: Conversation | undefined;
  /** Gets what the list shows, and whether something happened in the trip. */
  onDescribe: (summary: ConversationSummary, used: boolean) => void;
  sidebar: SidebarContent;
}

/** One conversation with its trip. */
export function TripApp({ id, owner, saved: listSaved, moved, summary, onDescribe, sidebar }: TripAppProps) {
  /** Whether another tab removed this conversation, which this tab can find out before the list does. */
  const [removed, setRemoved] = useState(false);
  const saved = listSaved && !removed;
  const [online, setOnline] = useState(false);
  /** Whether this trip was cleared, here or in another tab. It never goes back to "none". */
  const [deletion, setDeletion] = useState<"none" | "running" | "confirmed">("none");
  const clearedHere = useRef(false);
  const [leftover, setLeftover] = useState(false);
  const [trip, setTrip] = useState<TripState>();
  /** The planner tab that the user asked for in the chat. */
  const [asked, setAsked] = useState<{ tab: PlannerTab }>();
  /** How often a button of the planner led to the chat. */
  const [toChat, setToChat] = useState(0);
  const [mode, setMode] = useState<Mode>("chat");
  const [usage, setUsage] = useState<DailyUsage | null>(null);
  const [error, setError] = useState<string>();
  /** What the user typed in the form and has not saved. */
  const [edits, setEdits] = useState<DetailEdits>({});
  const stopDrafts = useState<StopDrafts>({});
  const dateDraft = useState<DateDraft>({});
  const agent = useAgent<TripAgent, TripState>({
    agent: "TripAgent",
    name: id,
    // After a deletion, reconnecting would create an empty agent that nobody can find again.
    enabled: deletion !== "confirmed",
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

  const [slow, setSlow] = useState(false);
  const connected = trip !== undefined;
  useEffect(() => {
    if (connected) return;
    const timer = setTimeout(() => setSlow(true), SLOW_CONNECTION_MS);
    return () => clearTimeout(timer);
  }, [connected]);

  const openTrip = trip && !trip.cleared ? trip.tripId : null;
  useEffect(() => {
    if (!online || !openTrip) return;
    // The limits belong to the browser, so the agent has to know it first.
    void reportBrowser(openTrip).catch(console.error).then(refreshUsage);
  }, [agent, online, saved, openTrip]);

  const { language } = useLanguage();
  useEffect(() => {
    if (online && openTrip) void agent.stub.setLanguage(language).catch(console.error);
  }, [agent, online, openTrip, language]);

  const destination = trip?.details.destination ?? null;
  const country = (trip && placeOf(trip)?.country) ?? null;
  const departOn = trip?.details.departOn ?? null;
  const returnOn = trip?.details.returnOn ?? null;
  const lastMessageId = trip?.messages.at(-1)?.id ?? null;
  const hasFlight = trip !== undefined && selected(trip.flights) !== null;
  const hasStay = trip !== undefined && stayKeys(trip).some((key) => selected(stayOf(trip, key)) !== null);
  const hasExperiences = trip !== undefined && plannedExperiences(trip).length > 0;
  const isBooked = trip !== undefined && isTripBooked(trip);
  const used = destination !== null || (trip?.messages.length ?? 0) > 1;
  useEffect(() => {
    if (openTrip && saved) {
      onDescribe({ destination, country, departOn, returnOn, lastMessageId, hasFlight, hasStay, hasExperiences, isBooked }, used);
    }
    // Only what the list shows counts, not a new function from the parent.
  }, [openTrip, saved, destination, country, departOn, returnOn, lastMessageId, hasFlight, hasStay, hasExperiences, isBooked, used]);

  /** Tells the agent the time zone, and whether this browser can open this trip again. */
  async function reportBrowser(tripId: string) {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    const kept = saved && (await keepTrip(id, tripId));
    // Another tab has cleaned up this ID in the meantime.
    if (saved && !kept) setRemoved(true);
    else await agent.stub.setTimeZone(timeZone, kept, owner);
  }

  /** Reads what is left today. Without an answer, the last numbers stay. */
  async function refreshUsage() {
    try {
      const now = await agent.stub.readUsage();
      if (now) setUsage(now);
    } catch (cause) {
      console.error(cause);
    }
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
      saved = await agent.stub.updateDetails(changes, true);
    });
    return saved;
  }

  const send: Send = (text, listId, id) => {
    // A problem with an earlier action is over once the user goes on.
    setError(undefined);
    return attempt(() => agent.stub.sendMessage(text, listId, id));
  };

  const showForm = (open: boolean) => run(() => agent.stub.showForm(open));

  const showDiscovery = (open: boolean) => run(() => agent.stub.showDiscovery(open));

  const cancelItem = (approvalId: string) => attempt(() => agent.stub.cancelItem(approvalId));

  /** `released` names the bookings that the user chose to leave behind. */
  async function deleteTrip(released: string[] = []) {
    clearedHere.current = true;
    await run(() => agent.stub.clearData(trip!.tripId, released));
  }

  useEffect(() => {
    if (deletion === "confirmed" && clearedHere.current) void startOver();
  }, [deletion]);

  /** Deletes this browser's copy, then opens the latest of the other trips, or a new one. */
  async function startOver() {
    const { tripId } = trip!;
    // One that fails must not keep the other from being cleaned up.
    const results = await Promise.allSettled([unsubscribeFromPush(tripId), forgetTrip(id, tripId)]);
    const failures = results.filter(({ status }) => status === "rejected");
    if (failures.length === 0) return location.reload();
    console.error("Could not clean up this browser", failures);
    setLeftover(true);
  }

  if (!trip) {
    const { destination = null, country = null, departOn = null, returnOn = null } = summary ?? {};
    return (
      <AppShell
        trip={{
          ...initialTripState,
          details: { ...emptyDetails, destination, departOn, returnOn },
          place: destination ? { name: destination, country, photo: null } : null,
        }}
        name={summary?.name}
        sidebar={sidebar}
        moved={moved}
        onTab={() => {}}
        notices={null}
        chat={() => (
          <div className="m-auto grid max-w-md justify-items-center gap-4 p-6 text-center">
            {slow ? (
              <>
                <p role="alert">
                  I can't reach this trip yet, and I'm still trying. Check your connection, or wait a minute and load
                  the page again.
                </p>
                <Button onClick={() => location.reload()}>Load the page again</Button>
              </>
            ) : (
              // It waits a moment to appear, because it would only flash when the trip answers at once.
              <p role="status" className="animate-in fade-in fill-mode-both delay-500">
                Connecting to your trip…
              </p>
            )}
          </div>
        )}
        planner={null}
      />
    );
  }

  if (deletion !== "none") {
    return (
      <DeletedTrip
        confirmed={deletion === "confirmed"}
        leftover={leftover}
        onRetry={() => deleteTrip()}
        onStartOver={startOver}
      />
    );
  }

  const stage = stageOf(trip);
  const itinerary = itineraryOf(trip);
  const onView: OnView = (list, view) => attempt(() => agent.stub.setView(list, view));
  const dates: DateActions = {
    onAdd: (request) => attempt(() => agent.stub.addDates(request)),
    onChoose: (option) => attempt(() => agent.stub.chooseDates(option)),
    onPrice: (option) => attempt(() => agent.stub.priceDates(option)),
    onRemove: (option) => attempt(() => agent.stub.removeDates(option)),
    onTake: (...taken) => attempt(() => agent.stub.takeResearched(...taken)),
  };
  return (
    <CallProvider conversationId={id}>
      <AppShell
        trip={trip}
        name={summary?.name}
        sidebar={sidebar}
        moved={moved}
        onTab={(tab) => setAsked({ tab })}
        notices={
          <>
            {/* The trip stays on screen while the connection is down. */}
            {!online && <Notice role="status">Connection lost. Reconnecting…</Notice>}
            {!saved && (
              <Notice role="alert">
                <strong>This browser isn't saving data.</strong> If you refresh or close this page, you lose this trip for
                good and can no longer delete it. Use "Delete this trip" before you leave.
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
        toChat={toChat}
        isEmpty={Object.values(trip.details).every((value) => value === null)}
        usage={<UsageMeter usage={usage} busy={trip.busy} onRefresh={refreshUsage} />}
        modes={<ModeSwitch mode={mode} onMode={setMode} />}
        chat={(openPlanner) => {
          const talk = {
            conversationId: id,
            formRequest: toChat,
            trip,
            onSend: send,
            onChoose: (list: "flights" | "stays", option: string, searchId: string | null) =>
              attempt(() => (list === "flights" ? agent.stub.selectFlight(option, searchId) : agent.stub.selectStay(option, searchId))),
            onSearch: (part: "flights" | "transport" | "stays") => attempt(() => agent.stub.searchAgain(part)),
            onPlace: (field: "origin" | "destination", name: string) =>
              attempt(async () => {
                const { problems, refused } = await agent.stub.updateDetails({ [field]: name });
                return refused.length > 0 ? problems.join(" ") : null;
              }),
            onPlanner: openPlanner,
            dates,
            onView,
            ideas: {
              onOpen: () => void showDiscovery(true),
              onTake: (discovery: string, idea: string | null) => attempt(() => agent.stub.takeIdea(discovery, idea)),
              onOthers: (discovery: string) => attempt(() => agent.stub.discoverOthers(discovery)),
            },
            form: trip.discovering ? (
              <DiscoverForm trip={trip} onDiscover={(asked) => attempt(() => agent.stub.discover(asked))} onClose={() => showDiscovery(false)} />
            ) : trip.filling && (
              <TripForm
                trip={trip}
                edits={edits}
                stopDrafts={stopDrafts}
                dateDraft={dateDraft}
                onEdits={setEdits}
                onSave={saveDetails}
                onStop={(request) => attempt(() => agent.stub.setStop(request))}
                onAdd={dates.onAdd}
                onClose={() => showForm(false)}
              />
            ),
          };
          return mode === "voice" ? (
            <VoiceMode {...talk} />
          ) : (
            <Chat {...talk} onForm={() => showForm(true)}>
              <CallBar working={workingOn(trip)} />
            </Chat>
          );
        }}
        planner={
          <PlannerPanel
            stage={stage}
            hasDestination={trip.details.destination !== null}
            asked={asked}
            overview={
              <>
                {itinerary && (
                  <>
                    <TripOverview trip={trip} />
                    <BookedTrip trip={trip} itinerary={itinerary} onExperiences={() => setAsked({ tab: "experiences" })} />
                    <ItineraryCard trip={trip} itinerary={itinerary} />
                  </>
                )}
                <BookingPanel
                  trip={trip}
                  saved={saved}
                  online={online}
                  onStart={() => attempt(() => agent.stub.startBooking())}
                  onApprove={(id, price, party) => attempt(() => agent.stub.approveItem(id, price, party))}
                  onDecline={(id) => attempt(() => agent.stub.declineItem(id))}
                  onCancel={cancelItem}
                  onNotBooked={(id) => attempt(() => agent.stub.confirmNotBooked(id))}
                />
                {!itinerary && <TripOverview trip={trip} />}
                <Summary trip={trip} />
                <DetailsList details={trip.details} onChange={() => {
                  setToChat((times) => times + 1);
                  showForm(true);
                }} />
                <StopsList trip={trip} />
                <DateOptions trip={trip} {...dates} />
                <TransportLinks transport={trip.transport} />
                <ActivityLog activity={trip.activity} />
                <DeleteTrip bookings={unresolved(trip.booking)} onDelete={deleteTrip} onAsk={sidebar.onDelete && (() => sidebar.onDelete?.(id))} />
                <Hint>Test bookings only. Nothing is reserved and no money moves.</Hint>
              </>
            }
            map={
              <>
                <TripMap trip={trip} />
                <EmptyTab icon={<MapPinned />}>A map appears here once the agent knows where you're going.</EmptyTab>
              </>
            }
            flights={
              <>
                <FlightOptions
                  trip={trip}
                  onView={onView}
                  waiting={missingForFlights(trip.details) === null}
                  onSelect={(id) => attempt(() => agent.stub.selectFlight(id, trip.flights.searchId))}
                  onSearch={() => attempt(() => agent.stub.searchAgain("flights"))}
                  lock={lockOn(trip, "flight", online, cancelItem)}
                />
                <PriceWatchCard
                  trip={trip}
                  saved={saved}
                  onStart={(request) => attempt(() => agent.stub.startWatch(request))}
                  onCheck={() => attempt(() => agent.stub.checkPriceNow())}
                  onStop={() => attempt(() => agent.stub.stopWatch())}
                  onNotify={enableNotifications}
                />
                <EmptyTab icon={<Plane />}>Flights appear here once the agent knows your trip.</EmptyTab>
              </>
            }
            stays={
              <>
                {stayKeys(trip).map((key) => (
                  <StayOptions
                    key={key}
                    trip={trip}
                    stay={key}
                    onView={onView}
                    waiting={selected(trip.flights) !== null && hasStayWishes(trip.details)}
                    onSelect={(id) => attempt(() => agent.stub.selectStay(id, stayOf(trip, key).searchId))}
                    onSearch={() => attempt(() => agent.stub.searchAgain("stays", key))}
                    lock={lockOn(trip, key, online, cancelItem)}
                  />
                ))}
                <EmptyTab icon={<BedDouble />}>Places to stay appear here after you choose a flight.</EmptyTab>
              </>
            }
            experiences={
              <Experiences
                trip={trip}
                onFind={(stay, day) => attempt(() => agent.stub.findExperiences(stay, day))}
                onAdd={(experience, searchId) => attempt(() => agent.stub.addExperience(experience, searchId))}
                onRemove={(experience) => attempt(() => agent.stub.removeExperience(experience))}
              />
            }
          />
        }
      />
    </CallProvider>
  );
}

const Notice = ({ warning, ...props }: ComponentProps<"p"> & { warning?: boolean }) => (
  <p
    className={cn(
      "border-b px-4 py-2 text-sm sm:px-6",
      warning ? "bg-warning-soft" : "bg-card text-destructive",
    )}
    {...props}
  />
);
