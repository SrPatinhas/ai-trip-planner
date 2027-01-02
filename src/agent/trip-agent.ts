import { Agent, callable, type Connection, type WSMessage } from "agents";
import {
  type Transcriber,
  type TTSProvider,
  withVoice,
  WorkersAIFluxSTT, WorkersAINova3STT,
} from "agents/voice";
import {
  type Approval,
  APPROVAL_ENDED,
  APPROVAL_MINUTES,
  type BookingItem,
  type BookResult,
  canFollow,
  CLEAR_PROBLEMS,
  heldItems,
  isHeld,
  itemKey,
  itemName,
  type ItemStatus,
  TRIP_NOT_SAVED,
  unconfirmed,
  unresolved,
} from "../domain/booking";
import {
  answered,
  type CompareRequest,
  type DateResearch,
  datesToTake,
  describeResearch,
  describeFees,
  foundNothing,
  isDone,
  namedDates,
  needsNights,
  NIGHTS_QUESTION,
  planResearch,
  readNights,
  readWishes,
  type ResearchTrip,
  validNights,
  withoutRejectedLengths,
  withoutStopLengths,
  WHICH_DATES,
} from "../domain/date-research";
import {
  announceIdeas,
  asksForOthers,
  asksForSurprise,
  asksToClose,
  chosenIdea,
  datesIn,
  describeIdea,
  describeRequest,
  type Discovery,
  type DiscoverRequest,
  type Idea,
  MAX_IDEAS,
  nextMonths,
  readDiscovery,
  WHICH_IDEA,
} from "../domain/discovery";
import { MAX_EXPERIENCES } from "../domain/experiences";
import { askForPlace, chosenPlace, describeChoice, mentionsPlace, placeNamed, type PlaceOption, type PlaceQuestion, stayTown } from "../domain/place-choice";
import { bestFlights, type FlightOffer } from "../domain/flights";
import { cityOf, choiceAirportCode, chosenCity, isChoiceCountry, isCountryReply, simple, withCountry, withoutChoiceAirportCode } from "../domain/cities";
import { countryName, formatDate, formatDateRange, formatEuros, formatMoney, plural } from "../domain/format";
import { canView, filtersSaid, type ListName, type ListView, MAX_SHOWN, sortSaid } from "../domain/list-view";
import { type AiUse, type DailyUsage, extraFor } from "../domain/ai-use";
import { type Limited, limitMessage, MAX_CALL_MINUTES, MAX_WATCHES } from "../domain/limits";
import { DemoGuide, type Guide, LlmGuide, type Suggestion } from "./guide";
import { LlmTranslator, type Translator } from "./translator";
import { forSpeech, hasOwnVoice, isLanguage, type Language, phraseIn, phraseInEnglish, withEnglishNumbers, withoutForeignDetails } from "../domain/language";
import { removePrivateDetails } from "../domain/private-details";
import { cheapest, type Money, samePrice } from "../domain/money";
import { flightQuoteKey, MAX_EARLIER, type EarlierPrice, stayQuoteKey } from "../domain/price-history";
import { bestStays, fullPrice, sharedCountry, type StayOffer, type StayQuery } from "../domain/stays";
import { exactPlace, FIRST_STAY, MAX_STOP_NIGHTS, MAX_STOPS, samePlace, stayKey, stayKeys, type Stop, type StopRequest, tooManyNights } from "../domain/stops";
import {
  addDays,
  ANYWHERE,
  type DetailChanges,
  type DetailField,
  emptyDetails,
  hasBasics,
  hasStayWishes,
  mergeDetails,
  missingForFlights,
  missingForStay,
  nights,
  outdatedBy,
  questionFor,
  type TripBasics,
  withoutInventedPrices,
} from "../domain/trip";
import { type Party, readParty } from "../domain/travellers";
import {
  isTimeZone,
  MAX_HISTORY,
  MAX_WATCH_DAYS,
  nextCheck,
  localDate,
  NOT_REPORTED,
  NOT_SAVED,
  type PriceWatch,
  readDrop,
  type WatchRequest,
  WATCH_ENDED_ELSEWHERE,
  WATCHED_ELSEWHERE,
  watchRequestSchema,
} from "../domain/watch";
import { bookingProvider } from "../providers/booking";
import { messageFor, ProviderError, UnclearPlaceError } from "../providers/errors";
import { experienceProvider } from "../providers/experiences";
import { flightProvider } from "../providers/flights";
import type { Spot } from "../domain/place";
import { placeProvider } from "../providers/places";
import { priceProvider } from "../providers/prices";
import { canPush, type Notice, sendPush, subscriptionSchema } from "../providers/push";
import { stayProvider } from "../providers/stays";
import { transportProvider } from "../providers/transport";
import { weatherProvider } from "../providers/weather";
import { webProvider } from "../providers/web";
import type { BookingParams } from "../workflows/booking";
import { isRandomId } from "./access";
import { meteredSpeech, meteredTranscriber } from "./ai-meter";
import { type Assistant, explainFailure, isAiUsedUp, LlmAssistant, type Reading, SMALL_TALK, type TripRequest, type ViewRequest } from "./assistant";
import {
  dateOptions,
  type DateRequest,
  describeCosts,
  freeLetter,
  MAX_DATE_OPTIONS,
  moveDate,
  optionDates,
  swapped,
  costsOf,
  viewOf,
  withFreshAlternatives,
} from "./date-options";
import { DateResearcher, type Finding } from "./date-researcher";
import { asksForForm, DemoAssistant } from "./demo-assistant";
import {
  describeFlight,
  describeStay,
  describeStayPrice,
  describeSummary,
  EXPIRED_FLIGHT_PRICE,
  stopsNote,
} from "./replies";
import {
  atOpenStay,
  atStay,
  type ChatMessage,
  type Choice,
  chosenStays,
  type DateOption,
  initialTripState,
  isAllHeld,
  isComplete,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES,
  noChoice,
  openList,
  openStay,
  placeOf,
  searchedStayDates,
  type Searches,
  searchInputs,
  selected,
  shownList,
  shownFlights,
  shownListId,
  shownStays,
  stayDates,
  stayOf,
  stayPlace,
  TRIP_DELETED,
  type TripState,
  unclearPlace,
  openPlace,
  spotOf,
  errorOf,
  staysIn,
  stopMapContext,
  stopMapName,
  withoutOutdated,
} from "./state";
import { activityBetween, MAX_ACTIVITY } from "./activity";
import { itemsToBook } from "./booking-items";
import { summaryOf } from "./summary";
import { foundExperiences, isTripBooked, visitsOf } from "./experiences";

/** How many prices a trip remembers. One search finds a few dozen. */
const MAX_QUOTES = 2_000;

/** The silence after which someone on a call has finished. */
const PAUSE_MS = 800;
const FORM_OPEN = "Here is a form for your trip. Fill in what you know and save it, and I'll go on from there.";
const DISCOVER_OPEN = "Tell me below what you know already: a place, a month or a day. I'll look for the rest.";
/** A photo is nice to have, so nobody waits long for one. */
const MAX_PHOTO_WAIT_MS = 8_000;
export const PRIVATE =
  "I removed personal details from your message. You don't need to share them in the chat.";

/**
 * Cloudflare keeps a finished workflow's data for this long. It includes the
 * traveller details sent with each approval, so keep it short.
 */
const BOOKING_RETENTION = { successRetention: "1 hour", errorRetention: "1 hour" } as const;

/** The most workflows that Cloudflare deletes in one call. */
const MAX_WORKFLOW_BATCH = 100;

/** Names the runs that were started, so that clearing the trip can delete each one. */
const RUN_PREFIX = "booking-run:";

/** The page sends far less. Sound arrives as binary data and is not counted here. */
const MAX_TEXT_FRAME = 32_768;
/** How long a call that lost its connection can go on as the same one. */
const RESUME_MS = 60_000;

/**
 * How long to wait before checking what a restart cut off, in seconds. A
 * request that was on its way gets time to arrive.
 */
const REPAIR_DELAY = 30;
const BOOKING_CHECK_RETRY = 300;

/** Names the watch that a place is being reserved for, until the trip has that watch. */
const RESERVING_KEY = "reserving-watch";

const OWNER_KEY = "owner";
/** Set when the browser deletes all its trips, and with them what it used today. */
const FORGET_OWNER_KEY = "forget-owner";

const PUSH_KEY = "push-subscription";
/** How long to wait after each failed notification. */
const PUSH_RETRY_MINUTES = [5, 30, 120, 360, 960];

/** A price drop that the user should be told about. */
interface PriceDrop {
  watchId: string;
  dropId: string;
  price: number;
  notice: Notice;
  attempt: number;
}

const UNKNOWN_RESULT =
  "It may have been booked, so I won't try again. Check it in the provider's dashboard.";
const SETTLE_FIRST = `If it is there, cancel it there first. Then tap "It was not booked" on the screen.`;

const BOOK_FIRST = "I look for things to do once your flight and every stay are booked.";

const UNCHANGED = "I didn't change anything in your trip, because I'm not sure what you meant.";

/** What a comparison needs before it can start, in the order of the questions. */
const TO_COMPARE = ["destination", "origin", "travellers"] as const;
/** Anything else that changes makes its prices useless. */
const COMPARED = ["origin", "destination", "travellers", "stayType", "stayArea", "departOn", "returnOn"] as const;
const END_COMPARISON = /^(?:never ?mind|forget (?:it|about it|the comparison)|(?:no |don't |do not |stop |close |end )(?:the )?compar\w*(?: (?:the )?(?:dates|months))?)[.!]*$/i;
const COMPARE_AGAIN = /^compare (?:the |these |those )?(?:dates|months|them) again[.!]*$/i;

const CLOSED = "Your change needs other prices, so I closed the comparison.";
/** How long a question about a place waits for better names. */
const MAX_NAMES_WAIT_MS = 2_500;
/** A stay search waits longer, because without the name it can look in the wrong town. Wikimedia can take a minute. */
const MAX_STAY_NAMES_WAIT_MS = 10_000;

/** Waits for something that isn't needed, so not for long. */
async function atMost(promise: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([promise, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}
const FINISH_DETAILS = "I need the other details of your trip before I can look up prices.";

/** What the form shows after saving. */
export interface SavedDetails {
  problems: string[];
  /** The fields that did not get the value that was sent. */
  refused: DetailField[];
}

/** Whether Cloudflare says that a workflow run does not exist. */
const isMissing = ({ message }: { message: string }): boolean => /not.?found|not exist/i.test(message);

/** The type of a message from a browser, or null when it is not JSON. */
function typeOf(message: string): unknown {
  try {
    return (JSON.parse(message) as { type?: unknown } | null)?.type ?? null;
  } catch {
    return null;
  }
}

/** What to say when a list has options, but the filters leave none. */
const nothingFits = (list: ListName, view: ListView): string =>
  `I found ${list}, but none${filtersSaid(list, view)}. Say "show all" to see the others.`;

export function chooseAssistant({ AI, DEMO, EVAL }: Env): Assistant {
  if (DEMO === "true" && EVAL !== "true") return new DemoAssistant();
  if (AI) return LlmAssistant.onWorkersAI(AI);
  // Never answer with the demo's stand-in without saying so. The form still works.
  return { read: () => Promise.reject(new Error("The AI binding is missing")) };
}

const VoiceAgent = withVoice(Agent, { maxMessageCount: MAX_MESSAGES });

/** One agent per conversation. It owns the trip and is the only writer of its state. */
export class TripAgent extends VoiceAgent<Env, TripState> {
  override initialState: TripState = {
    ...initialTripState,
    tripId: crypto.randomUUID(),
    demo: this.env.DEMO === "true",
  };

  /**
   * The browser that this trip belongs to, so that a new conversation does not
   * reset its daily limits. Not in the state, which every page with the trip gets.
   * Until the browser says who it is, the trip counts for itself.
   */
  private savedOwner: string | null = null;
  /** "counted" once the daily counts are under the owner's name, and "saved" once nothing of the move is left to do. */
  private ownerMove: "none" | "counted" | "saved" = "none";
  private adoptingOwner?: Promise<void>;
  private usageQueue: Promise<void> = Promise.resolve();

  private readonly assistant: Assistant = chooseAssistant(this.env);
  /** Null without AI. The chat then only has its fixed texts in other languages. */
  private readonly translator: Translator | null = this.env.AI && this.assistant instanceof LlmAssistant ? LlmTranslator.onWorkersAI(this.env.AI) : null;
  /** Null without AI. */
  private readonly guide: Guide | null = this.env.DEMO === "true" && this.env.EVAL !== "true" ? new DemoGuide() : this.env.AI ? LlmGuide.onWorkersAI(this.env.AI) : null;
  /** The replies that are being translated, by their IDs. */
  private readonly translating = new Map<string, Promise<void>>();
  /** Stops searches that are still running when the trip is cleared. */
  private readonly searches = new AbortController();

  override transcriber: Transcriber | undefined = this.env.AI && meteredTranscriber(
    new WorkersAIFluxSTT(this.env.AI),
    (use) => this.countAi(use),
    (error) => this.recordAiRefusal(error),
  );
  override tts: TTSProvider | undefined = this.env.AI && this.voices(this.env.AI);

  /** The connection that is on a call, and the timer that ends it. */
  private call: { connection: Connection; endsAt?: number; timer?: ReturnType<typeof setTimeout> } | null = null;
  /** A call whose connection broke. The same call can go on for a moment. */
  private dropped: { endsAt: number; until: number } | null = null;
  /** The action in progress. It never rejects. */
  private current: Promise<void> = Promise.resolve();

  /** Why the action in progress did not do what was asked, for the page to show next to the button. */
  private refusal: string | null = null;

  /** What stopped the last action, or null. The user only gets a general message, so the evals look here. */
  lastFailure: unknown = null;
  /** The message that is being answered, so that an error can say which one it is about. */
  private answering: ChatMessage["error"] | null = null;

  /** The destination that was looked up last, so that one that can't be found isn't looked up again and again. */
  private lookedUp: string | null = null;
  /** Names that are being looked for on the map, or that are not on it. */
  private readonly unplaced = new Set<string>();
  /** Places that are clear, so that not every message checks them again. */
  private readonly clearPlaces = new Set<string>();
  /** Done once the destinations to choose from have the names that travellers know. */
  private names: Promise<void> = Promise.resolve();
  /** Where the last search for stays at the destination looked, by date option. */
  private readonly searchedTowns = new Map<string, string>();

  /** Every price of the stay searches, also of stays over the budget. Only the evals look here. */
  foundStayPrices: Money[] = [];

  /**
   * Drops the voice library's typed messages. They would skip the message limit
   * and be stored at any length, and the page never sends them. The library sets
   * its handler on each agent, so a method here would never run.
   */
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const handle = this.onMessage;
    this.onMessage = (connection: Connection, message: WSMessage) => {
      if (typeof message === "string") {
        if (message.length > MAX_TEXT_FRAME) return connection.close(1009, "Message too long");
        if (typeOf(message) === "text_message") return;
      }
      return handle(connection, message);
    };
  }

  /** Browsers can read the state but not write it. Every change goes through a method. */
  override validateStateChange(_next: TripState, source: Connection | "server"): void {
    if (source !== "server") throw new Error("The trip can only be changed by the agent");
  }

  /**
   * Fills in fields that an older version did not have, and drops work that a
   * restart cut off. What needs another service is repaired from an alarm, so
   * that the trip opens even when that service is down.
   */
  override async onStart(): Promise<void> {
    const owner = await this.ctx.storage.get<string | { pending: string }>(OWNER_KEY);
    if (owner) {
      this.savedOwner = typeof owner === "string" ? owner : owner.pending;
      this.ownerMove = typeof owner === "string" ? "saved" : "counted";
    }
    const saved: TripState = { ...this.initialState, ...this.state };
    const resume = <Option>(choice: Choice<Option>) =>
      choice.status === "searching" ? noChoice : choice;
    const resumeAll = (choices: TripState["moreStays"] = {}) =>
      Object.fromEntries(Object.entries(choices).map(([key, choice]) => [key, resume(choice)]));
    // A version of the app that did not know a part may have changed the trip around it.
    this.setState(
      withFreshAlternatives(withoutOutdated({
        ...saved,
        alternatives: saved.alternatives.map((option) => ({
          ...option,
          flights: resume(option.flights),
          transport: resume(option.transport),
          stays: resume(option.stays),
          moreStays: resumeAll(option.moreStays),
        })),
        busy: false,
        // Nothing translates these any more.
        messages: saved.messages.map(({ pending: _, ...message }) => message),
        details: { ...this.initialState.details, ...saved.details },
        flights: resume(saved.flights),
        transport: resume(saved.transport),
        stays: resume(saved.stays),
        moreStays: resumeAll(saved.moreStays),
        research: saved.research?.status === "searching" ? { ...saved.research, status: "stopped" } : saved.research,
        // The form is still there to start it again.
        ...(saved.discovery?.status === "searching" && { discovery: null, discovering: true }),
        placeQuestion: saved.placeQuestion && { ...saved.placeQuestion, loading: false },
        experiences: saved.experiences.status === "searching" ? this.initialState.experiences : saved.experiences,
      })),
    );
    await this.dropResearchers();
    const { booking, watch } = this.state;
    if (booking?.running) {
      await this.schedule(REPAIR_DELAY, "repairBooking", booking.id, { idempotent: true });
    }
    if (watch && (await this.lostSchedule(watch))) {
      await this.schedule(0, "repairWatch", watch.id, { idempotent: true });
    }
    const reserving = await this.ctx.storage.get<string>(RESERVING_KEY);
    if (reserving) await this.schedule(REPAIR_DELAY, "repairReservation", reserving, { idempotent: true });
  }

  /** Frees the place of a watch that a restart cut off before the trip had it. */
  async repairReservation(watchId: string): Promise<void> {
    if ((await this.ctx.storage.get(RESERVING_KEY)) !== watchId) return;
    await this.usage.releaseWatch(this.name, watchId);
    // A new watch may be reserving its own place by now.
    if ((await this.ctx.storage.get(RESERVING_KEY)) === watchId) await this.ctx.storage.delete(RESERVING_KEY);
  }

  /**
   * Watches a booking until its run ends. A run that never reached Cloudflare,
   * or that was stopped there, can't report that itself and would lock the trip.
   */
  async repairBooking(bookingId: string): Promise<void> {
    const { booking } = this.state;
    if (booking?.id !== bookingId || !booking.running) return;
    try {
      const { status } = await (await this.env.BOOKING.get(bookingId)).status();
      // A run that goes on reports its own progress.
      if (["complete", "errored", "terminated"].includes(status)) return this.finishBooking(bookingId);
    } catch (error) {
      if (error instanceof Error && isMissing(error)) return this.finishBooking(bookingId);
      console.error("Could not check whether the booking exists", error);
    }
    await this.schedule(BOOKING_CHECK_RETRY, "repairBooking", bookingId);
  }

  /** Plans the next check of a watch that a restart left without one. */
  async repairWatch(watchId: string): Promise<void> {
    const { watch } = this.state;
    if (watch?.id === watchId && (await this.lostSchedule(watch))) await this.scheduleCheck(watch, 0);
  }

  /** Whether a watch still runs, but nothing will check it. */
  private async lostSchedule({ nextCheckAt, scheduleId }: PriceWatch): Promise<boolean> {
    if (!nextCheckAt) return false;
    return !scheduleId || !(await this.getScheduleById(scheduleId));
  }

  /**
   * Reads a chat message, updates the trip and replies. Over the daily limit,
   * it stores nothing and returns what to tell the user. `seen` is the search
   * whose open list the user had on screen. Callers without a screen leave it out.
   * `messageId` is the browser's ID for the message, so that one that is sent
   * again after a lost answer counts once.
   */
  @callable()
  async sendMessage(text: string, seen?: string | null, messageId?: string): Promise<string | null> {
    const typed = typeof text === "string" ? text.trim() : "";
    const id = isRandomId(messageId) ? messageId : crypto.randomUUID();
    // Removing private details can make a retained message longer than the original.
    if (!typed || (typed.length > MAX_MESSAGE_LENGTH && !(
      errorOf(this.state.messages, id) &&
      this.state.messages.some((message) => message.id === id && message.role === "user" && (message.local ?? message.text) === text)
    ))) throw new Error("Invalid message");
    // One that ended in an error can be sent again.
    const isKnown = () => this.state.messages.some((message) => message.id === id) && !errorOf(this.state.messages, id);
    if (isKnown()) return null;
    this.assertReady();
    const day = this.today();
    if (!(await this.mayUse("messages"))) return limitMessage("messages");
    // Another message can start during that check, because speech does not wait for the chat.
    while (this.state.busy) await this.current;
    if (isKnown()) {
      await this.refund("messages", day);
      return null;
    }

    // Not `lastFailure`, because the next message can start before this one goes on.
    let failure: unknown = null;
    await this.work(async () => {
      // From here on, only the cleaned message is stored and sent to the LLM.
      const { text: written, removed: wasPrivate } = this.withoutPrivate(typed);
      this.update({ messages: this.state.messages.filter((earlier) => earlier.id !== id && earlier.error?.messageId !== id) });
      // What got no answer would only confuse the LLM.
      const history = this.state.messages.filter((earlier) => !earlier.error && !errorOf(this.state.messages, earlier.id));
      this.answering = { messageId: id, seen: seen ?? null };
      this.say("user", written, id);
      const { text: message, removed } = await this.inEnglish(id, written, wasPrivate);
      // Without the LLM, so that it also works when the free AI is used up.
      if (asksForForm(message)) {
        this.update({ filling: true, discovering: false });
        return this.say("assistant", [removed ? PRIVATE : null, FORM_OPEN].filter(Boolean).join(" "));
      }
      if (asksForSurprise(message)) return this.openDiscovery([removed ? PRIVATE : null]);
      if (await this.talkAboutIdeas(message, removed ? PRIVATE : null, seen)) return;
      if (await this.talkAboutPlace(message, removed ? PRIVATE : null, seen)) return;
      if (await this.talkAboutResearch(message, removed ? PRIVATE : null)) return;
      const { changes, pick, pickKind, watch, answer, view, stops, request, compare, dates: asksForDates } = await this.assistant.read(message, {
        today: this.tripToday(),
        details: this.state.details,
        asked: this.asked(),
        asksNights: this.asksNights(),
        options: this.openOptions(),
        dateOptions: this.describeDates(),
        stops: this.state.stops.map(({ destination, nights }) => `${destination}, ${plural(nights, "night")}`),
        chosen: this.describeChosen(),
        experiences: foundExperiences(this.state)?.options.map(({ title, price }) => `${title}, from ${formatMoney(price)}`) ?? [],
        added: this.state.added.map(({ title }) => title),
        history,
      }, (use) => this.countAi(use));
      const checked = withoutInventedPrices(changes, message);
      // "Italy" answers which Florence was meant.
      const open = unclearPlace(this.state);
      const meant = open && chosenCity(message, open.choices);
      const extracted = open && checked.changes[open.field];
      if (
        open && meant &&
        (!extracted || (typeof extracted === "string" && (samePlace(extracted, withoutChoiceAirportCode(meant)) || samePlace(extracted, meant) || isChoiceCountry(extracted, meant))))
      ) {
        const other = open.field === "origin" ? "destination" : "origin";
        // The answer alone names no other end of the trip.
        const said = checked.changes[other];
        if (typeof said === "string" && isChoiceCountry(said, meant)) delete checked.changes[other];
        checked.changes[open.field] = meant;
      } else if (open) {
        const airports = open.choices.filter(choiceAirportCode);
        // The country alone doesn't tell these airports apart.
        if (typeof extracted === "string" && airports.some((choice) => isChoiceCountry(extracted, choice))) {
          delete checked.changes[open.field];
        }
        const other = open.field === "origin" ? "destination" : "origin";
        const said = checked.changes[other];
        if (typeof said === "string" && airports.some((choice) => isChoiceCountry(said, choice) && isCountryReply(message, choice))) {
          delete checked.changes[other];
        }
      }
      const before = this.state;
      if (request?.action === "discover") {
        const problems = [...checked.problems, ...this.applyDetails(checked.changes)];
        return this.openDiscovery([removed ? PRIVATE : null, ...problems]);
      }
      if (shownList(before) === "ideas" && !request && !compare) {
        const { destination } = checked.changes;
        const named = typeof destination === "string" ? chosenIdea(destination, before.discovery!)?.idea : null;
        if (named || pick !== null) return this.pickIdea(named ?? before.discovery!.ideas[pick! - 1], !named, seen, [removed ? PRIVATE : null, ...checked.problems]);
      }
      const opensForm = request?.action === "form";
      if (opensForm) this.update({ filling: true, discovering: false });
      const question = openPlace(before);
      let unpicked: string | null = null;
      if (question && question.options.length > 0) {
        const said = checked.changes[question.field];
        // "Praia" alone could be another one, but the question is about these.
        let named = typeof said === "string" ? placeNamed(said, question.options) : null;
        // The LLM can take "the second one" for the second of the new list, and give its name.
        if (named && pick !== null && seen !== undefined && seen !== question.id && !mentionsPlace(message, named)) {
          named = null;
          delete checked.changes[question.field];
        }
        const isNumber = pick !== null && !pickKind && !named && !compare && !request;
        if (isNumber && seen !== undefined && seen !== question.id) unpicked = "The options have changed since you chose, so I didn't select one.";
        else if (isNumber && !question.options[pick - 1]) unpicked = `There is no option ${pick}.`;
        const option = named ?? (isNumber && !unpicked ? question.options[pick! - 1]! : null);
        if (option) checked.changes[question.field] = option.name;
      }
      const tripLengthText = withoutRejectedLengths(withoutStopLengths(message, [...before.stops, ...(stops ?? [])]));
      if (!compare && before.research?.status === "waiting" && needsNights(before.research)) {
        const length = readNights(tripLengthText, this.asksNights());
        if (length) this.update({ research: { ...before.research, nights: length } });
      }
      const hasChanged = () => JSON.stringify([before.details, before.stops]) !== JSON.stringify([this.state.details, this.state.stops]);
      let dates = asksForDates ?? null;
      if (dates?.action === "add" && !(before.details.departOn && before.details.returnOn)) {
        // The first dates of a trip are simply its dates.
        Object.assign(checked.changes, { departOn: dates.departOn, returnOn: dates.returnOn });
        dates = null;
      } else if (dates) {
        // Other dates become another option, so the ones of the trip must stay.
        delete checked.changes.departOn;
        delete checked.changes.returnOn;
      }
      if (compare) {
        dates = null;
        delete checked.changes.departOn;
        delete checked.changes.returnOn;
      }
      const researched = this.researchedDates(checked.changes);
      let picked: string | null = null;
      let taken = researched && !compare && !dates ? researched : null;
      const isNumbered = pick !== null && !taken && !dates && !request && !compare && shownList(before) === "research";
      // Before anything changes, because the number is about the list as it is now.
      if (isNumbered) {
        const { options, id: shown } = before.research!;
        const option = options[pick - 1];
        if (pickKind) picked = "I'm comparing dates now, so I didn't select anything. First choose the dates.";
        else if (seen !== undefined && seen !== shown) picked = "The options have changed since you chose, so I didn't select one.";
        else if (!option) picked = `There is no option ${pick}.`;
        else {
          taken = datesToTake(option);
          if (!taken) picked = `I have no price for ${option.label}. Choose another one.`;
        }
      }
      if (taken) {
        delete checked.changes.departOn;
        delete checked.changes.returnOn;
      }
      const problems = [...checked.problems, ...this.applyDetails(checked.changes)];
      const settled = this.placeSettled(question);
      if (settled || unpicked) problems.push((settled ?? unpicked)!);
      for (const request of stops ?? []) {
        const { changes: safe, problems: invented } = withoutInventedPrices({ destination: request.destination }, message);
        problems.push(...(safe.destination ? [this.changeStop(request).text ?? ""] : invented));
      }
      if (taken) return this.useDates(taken, [removed ? PRIVATE : null, answer, ...problems, opensForm ? FORM_OPEN : null]);
      // A question about an option does not choose it.
      if (pick !== null && !dates && !request && !compare && shownList(before) !== "research" && shownList(before) !== "places") {
        if (shownList(before) === "dates") {
          const found = this.pickDates(pick, pickKind, seen, before);
          if (typeof found === "string") picked = found;
          else dates = found;
        } else picked = this.pickOption(pick, pickKind, seen, before);
      }
      const viewed = view ? this.changeView(view) : null;
      const isUnderstood =
        answer || pick !== null || view || compare || asksForDates || request || watch || stops?.length || problems.some(Boolean) || Object.values(changes).some((value) => value != null && value !== "") || hasChanged() || this.state.research !== before.research || SMALL_TALK.test(message);
      const lead = [removed ? PRIVATE : null, ...problems, picked, viewed, !isUnderstood ? UNCHANGED : null, opensForm ? FORM_OPEN : null];
      if (compare) {
        const problem = this.askToCompare(compare, tripLengthText);
        return this.continueTrip([...lead, problem]);
      }
      if (dates?.action === "choose") {
        const { letter } = dates;
        const option = dateOptions(this.state).find((candidate) => candidate.letter === letter);
        const { text } = option ? this.chooseOption(option.id) : { text: `There is no option ${letter}.` };
        return this.continueTrip([...lead, text]);
      }
      if (dates) {
        const isChanged = hasChanged();
        if (isChanged) await this.continueTrip(lead);
        // That has just asked which place is meant.
        if (isChanged && openPlace(this.state)) return;
        const { done, text } = await this.addOption(dates);
        // An unclear place is the question already.
        const open = openPlace(this.state) ? null : this.asked();
        const question = open && questionFor(open);
        this.say("assistant", [...(isChanged ? [] : lead), text, question].filter(Boolean).join(" "));
        return this.update({ comparing: done || before.comparing });
      }
      if (opensForm && !watch && !hasChanged()) {
        return this.say("assistant", [lead[0], answer, ...lead.slice(1)].filter(Boolean).join(" "));
      }
      if (request && !opensForm && !watch) return this.doRequest(request, [lead[0]!, answer, ...lead.slice(1)], seen, before);
      if (!watch) return this.continueTrip([lead[0]!, answer, ...lead.slice(1)]);

      // A new trip needs its flights first, because the watch follows their airports.
      const changed = hasChanged();
      if (changed || picked) await this.continueTrip(lead);
      const { text: reply } = await this.setWatch(watch);
      this.say("assistant", changed || picked ? reply : [...lead, reply].filter(Boolean).join(" "));
    }, (error) => (failure = error));
    // It cost nothing, so the user doesn't lose one of the messages of the day.
    if (isAiUsedUp(failure)) {
      this.report(() => this.usage.aiUsedUp());
      await this.refund("messages", day);
    }
    return null;
  }

  /** What the AI used today, and what is left for this browser. Null once the trip is cleared. */
  @callable()
  async readUsage(): Promise<DailyUsage | null> {
    if (this.state.cleared) return null;
    const { ai, left } = await this.withUsage(() => this.usage.report(this.owner));
    return { ai: this.state.demo ? null : ai, left };
  }

  private recordAiRefusal(error: unknown): void {
    if (isAiUsedUp(error)) this.report(() => this.usage.aiUsedUp());
  }

  private countAi(use: Partial<AiUse>): void {
    this.report(() => this.usage.spend(use));
  }

  /** In order with the other counts, so that the page reads the new one. A count that fails must not stop an answer. */
  private report(count: () => Promise<void>): void {
    this.ctx.waitUntil(this.withUsage(count).catch((error) => console.error("Could not count the AI use", error)));
  }

  private voices(ai: Ai): TTSProvider {
    const refused = (error: unknown) => this.recordAiRefusal(error);
    const english = meteredSpeech(ai, (use) => this.countAi(use), refused);
    const spanish = meteredSpeech(ai, (use) => this.countAi({ ...use, extra: extraFor(use) }), refused, { model: "@cf/deepgram/aura-2-es", speaker: "aquila" });
    return {
      synthesize: async (text, signal) => {
        const { language } = this.state;
        // Without sound, the page reads the text aloud with a voice of the browser.
        return hasOwnVoice(language) ? (language === "es" ? spanish : english).synthesize(text, signal) : null;
      },
    };
  }

  /** Flux only understands English, so other languages have Nova 3. It waits longer for the end of a sentence than its default, which cuts people off. */
  override createTranscriber(): Transcriber | null {
    const { language } = this.state;
    if (language === "en" || !this.env.AI) return null;
    return meteredTranscriber(
      new WorkersAINova3STT(this.env.AI, { language, endpointingMs: PAUSE_MS }),
      (use) => this.countAi({ ...use, extra: extraFor(use) }),
      (error) => this.recordAiRefusal(error),
    );
  }

  /** Allows one call at a time, within the daily limits. */
  override async beforeCallStart(connection: Connection): Promise<boolean> {
    if (this.state.cleared || !this.transcriber || !this.tts) return false;
    if (this.call) {
      this.say("assistant", "A call is already open in another tab.");
      return false;
    }
    const { dropped } = this;
    this.dropped = null;
    if (dropped && Date.now() < Math.min(dropped.until, dropped.endsAt)) {
      // The browser is back after a short break. This call was already counted, and its time goes on.
      this.call = { connection, endsAt: dropped.endsAt };
      return true;
    }
    const call = { connection };
    this.call = call;
    const day = this.today();
    const allowed = await this.mayUse("calls");
    if (this.call !== call) {
      // The user hung up before the speech models were used, so this was no call.
      if (allowed) await this.refund("calls", day);
      return false;
    }
    if (allowed) return true;
    this.say("assistant", limitMessage("calls"));
    return false;
  }

  /** The voice library keeps its own copy of what is said, so clean that one too. */
  override saveMessage(role: "user" | "assistant", text: string): void {
    if (this.state.cleared) return;
    // What is said has no limit of its own, and the patterns are slow on long text.
    const short = role === "user" ? text.slice(0, MAX_MESSAGE_LENGTH) : text;
    super.saveMessage(role, role === "user" ? this.withoutPrivate(short).text : removePrivateDetails(short, this.tripToday()).text);
  }

  override onCallStart(connection: Connection): void {
    if (this.call?.connection.id !== connection.id) return;
    const endsAt = (this.call.endsAt ??= Date.now() + MAX_CALL_MINUTES * 60_000);
    this.call.timer = setTimeout(() => {
      this.say("assistant", `Calls end after ${MAX_CALL_MINUTES} minutes. You can go on in the chat.`);
      this.forceEndCall(connection);
    }, endsAt - Date.now());
  }

  override onCallEnd(connection: Connection): void {
    if (this.call?.connection.id !== connection.id) return;
    clearTimeout(this.call.timer);
    this.call = null;
  }

  /** A closed tab does not trigger `onCallEnd`. */
  override onClose(connection: Connection, code: number, reason: string, wasClean: boolean) {
    if (this.call?.connection.id === connection.id && this.call.endsAt) {
      this.dropped = { endsAt: this.call.endsAt, until: Date.now() + RESUME_MS };
    }
    this.onCallEnd(connection);
    return super.onClose(connection, code, reason, wasClean);
  }

  /**
   * Treats speech exactly like a typed message, so a call can do no more than
   * the chat: approvals still need a tap on the screen.
   */
  override async onTurn(transcript: string): Promise<string> {
    const seen = shownListId(this.state);
    // Someone who interrupts speaks while the last request may still be running.
    while (this.state.busy) await this.current;
    const refusal = await this.sendMessage(transcript.slice(0, MAX_MESSAGE_LENGTH), seen);
    const { messages, language } = this.state;
    if (refusal) return forSpeech(phraseIn(refusal, language) ?? refusal, language);
    const replies = messages.slice(messages.findLastIndex(({ role }) => role === "user") + 1);
    return forSpeech(replies.map(({ local, text }) => local ?? text).join(" "), language);
  }

  /** What the user writes and reads in the chat. What was said before stays as it is. */
  @callable()
  async setLanguage(language: Language): Promise<void> {
    if (!isLanguage(language) || language === this.state.language) return;
    this.update({ language });
    // It listens with a model for the other language.
    if (this.call) this.forceEndCall(this.call.connection);
  }

  private withoutPrivate(text: string): { text: string; removed: boolean } {
    const clean = removePrivateDetails(withoutForeignDetails(text, this.state.language), this.tripToday()).text;
    return { text: clean, removed: clean !== text };
  }

  /** The English for what the user wrote, which everything after this works with. The chat keeps their own words. */
  private async inEnglish(id: string, written: string, removed: boolean): Promise<{ text: string; removed: boolean }> {
    const { language, messages } = this.state;
    // Keep exact choices as written, and normalize numeric replies without using AI.
    const isChoice = (unclearPlace(this.state)?.choices ?? []).some((choice) => choice.toLowerCase() === written.trim().toLowerCase());
    if (language === "en" || isChoice) return { text: written, removed };
    const numeric = !/\p{L}/u.test(written);
    let english = numeric ? withEnglishNumbers(written) : phraseInEnglish(written, language);
    if (english === null && this.translator) {
      const asked = messages.findLast(({ role, error }) => role === "assistant" && !error)?.text ?? null;
      try {
        english = await this.translator.toEnglish(written, language, asked, (use) => this.countAi(use));
      } catch (error) {
        // The user can't be told more than that there is no AI left.
        if (isAiUsedUp(error)) throw error;
        console.error("Could not translate a message", error);
      }
    }
    // The LLM that reads the message knows these languages too, only less reliably.
    if (english === null || english === written) return { text: written, removed };
    // The original is already screened. A normalized decimal with a currency
    // sign can look like a phone number once its thousands separators are gone.
    const clean = numeric && /^\d+\.\d{1,2}\s*\p{Sc}$/u.test(english)
      ? { text: english, removed: false }
      : removePrivateDetails(english, this.tripToday());
    this.change(id, { text: clean.text, ...(!clean.removed && { local: written, localLanguage: language }) });
    return { text: clean.text, removed: removed || clean.removed };
  }

  /** Translates the replies that wait for it. One that can't be translated stays in English. */
  private async translateReplies(): Promise<void> {
    const { language, messages } = this.state;
    const waiting = messages.filter(({ pending }) => pending);
    for (const { id, text } of waiting) {
      if (this.translating.has(id)) continue;
      const work = (async () => {
        let local: string | null = null;
        try {
          // The user may have gone back to English in the meantime.
          if (language !== "en" && (await this.mayUse("translations"))) local = await this.translator!.fromEnglish(text, language, (use) => this.countAi(use));
        } catch (error) {
          this.recordAiRefusal(error);
          console.error("Could not translate a reply", error);
        }
        this.change(id, { pending: undefined, ...(local && { local, localLanguage: language }) });
      })().finally(() => this.translating.delete(id));
      this.translating.set(id, work);
    }
    await Promise.all(waiting.map(({ id }) => this.translating.get(id)));
  }

  private change(id: string, changes: Partial<ChatMessage>): void {
    this.update({ messages: this.state.messages.map((message) => (message.id === id ? { ...message, ...changes } : message)) });
  }

  /** Opens or closes the form in the chat. */
  @callable()
  async showForm(open: boolean): Promise<void> {
    if (!this.state.cleared) this.update({ filling: open === true, ...(open === true && { discovering: false }) });
  }

  /** Opens or closes the questions before a surprise. */
  @callable()
  async showDiscovery(open: boolean): Promise<void> {
    if (!this.state.cleared) this.update({ discovering: open === true, ...(open === true && { filling: false }) });
  }

  /** Looks for ideas with what the user knows. Nothing of the trip changes until one is chosen. */
  @callable()
  async discover(asked: Partial<Record<keyof DiscoverRequest, unknown>>): Promise<string | null> {
    const read = readDiscovery(asked ?? {}, this.tripToday());
    // The form shows it next to its button, so the chat doesn't say it too.
    if ("problem" in read) return read.problem;
    return this.work(() => this.findIdeas(read.request, []));
  }

  /** Looks for ideas that were not shown before. */
  @callable()
  async discoverOthers(discoveryId: string): Promise<string | null> {
    return this.work(async () => {
      const { discovery } = this.state;
      if (discovery?.status !== "ready" || discovery.id !== discoveryId) return this.refuse("These ideas have changed. Look at the chat for the latest ones.");
      await this.findIdeas(discovery.request, discovery.seen);
    });
  }

  /** Makes an idea the place and the dates of the trip, or closes them all without an ID. */
  @callable()
  async takeIdea(discoveryId: string, ideaId: string | null): Promise<string | null> {
    return this.work(async () => {
      const { discovery } = this.state;
      if (discovery?.status !== "ready" || discovery.id !== discoveryId) return this.refuse("These ideas have changed. Look at the chat for the latest ones.");
      if (ideaId === null) return this.closeIdeas([]);
      await this.pickIdea(discovery.ideas.find(({ id }) => id === ideaId), false, undefined, []);
    });
  }

  /** Saves changes made in the trip details form. `closes` takes the form away once they are in, before the searches start. */
  @callable()
  async updateDetails(changes: DetailChanges, closes = false): Promise<SavedDetails> {
    const sent = changes ?? {};
    let problems: string[] = [];
    const failure = await this.work(async () => {
      const question = openPlace(this.state);
      problems = this.applyDetails(sent);
      if (closes === true && problems.length === 0) this.update({ filling: false });
      await this.continueTrip([...problems, this.placeSettled(question)]);
    });
    const { details } = this.state;
    const refused = (Object.keys(details) as DetailField[]).filter((field) => {
      const value = sent[field];
      if (value === undefined || value === null || value === "") return false;
      return details[field] !== (typeof value === "string" ? value.trim() : value);
    });
    return { problems: failure ? [...problems, failure] : problems, refused };
  }

  /** Adds a place to stay at after the first destination, changes its nights or area, or removes it. */
  @callable()
  async setStop(request: StopRequest): Promise<string | null> {
    if (request?.action !== "set" && request?.action !== "remove") throw new Error("Unknown request");
    return this.work(async () => {
      const { done, text } = this.changeStop(request);
      return done ? this.continueTrip([text]) : this.refuse(text ?? "Your trip is like that already.");
    });
  }

  /** Searches again, for example after a failure or when offers have expired. */
  @callable()
  async searchAgain(part: keyof Searches, stay?: string): Promise<string | null> {
    if (!["flights", "transport", "stays"].includes(part)) throw new Error("Unknown search");
    if (stay !== undefined && !stayKeys(this.state).includes(stay)) throw new Error("Unknown stay");
    return this.work(async () => {
      // Without a name, it is the one that the chat asks about next.
      this.update({ research: null });
      const key = stay ?? stayKeys(this.state).find((candidate) => !selected(stayOf(this.state, candidate))) ?? FIRST_STAY;
      const locked = part === "transport" ? null : this.lockedReason(part === "stays" ? key : "flight");
      if (locked) return this.refuse(locked);
      this.reset(part, key);
      await this.continueTrip([]);
    });
  }

  /** Sorts and filters a list. Its choice and the trip stay as they are. */
  @callable()
  async setView(list: ListName, view: ListView): Promise<string | null> {
    const { sort, only } = view ?? {};
    const isKnown = (list === "flights" || list === "stays") && typeof sort === "string" && Array.isArray(only) && canView(list, { sort, only });
    if (!isKnown) throw new Error("Unknown view");
    return this.work(async () => this.update({ views: { ...this.state.views, [list]: { sort, only: [...new Set(only)] } } }));
  }

  @callable()
  async selectFlight(id: string, searchId: string | null): Promise<string | null> {
    return this.work(() => this.continueTrip([this.select("flights", id, searchId)]));
  }

  @callable()
  async selectStay(id: string, searchId: string | null): Promise<string | null> {
    return this.work(() => {
      // The search tells the stays of several places apart.
      const key = stayKeys(this.state).find((candidate) => stayOf(this.state, candidate).searchId === searchId);
      return this.continueTrip([this.select("stays", id, searchId, key)]);
    });
  }

  /** Adds dates to compare with, next to the trip's own, and looks up what they cost. */
  @callable()
  async addDates(request: DateRequest): Promise<string | null> {
    if (request?.action !== "add" && request?.action !== "shift") throw new Error("Unknown request");
    return this.work(async () => {
      const { done, text } = await this.addOption(request);
      if (!done) return this.refuse(text);
      this.say("assistant", text);
      this.update({ comparing: true });
    });
  }

  /** Makes this date option the trip's own. The one before stays in the list. */
  @callable()
  async chooseDates(id: string): Promise<string | null> {
    return this.work(async () => {
      const { done, text } = this.chooseOption(id);
      return done ? this.continueTrip([text]) : this.refuse(text);
    });
  }

  /** Looks up what another date option costs, for example after its prices have expired. */
  @callable()
  async priceDates(id: string): Promise<string | null> {
    return this.work(async () => {
      const option = this.alternative(id);
      const locked = this.datesLocked();
      if (locked) return this.refuse(locked);
      if (!hasBasics(viewOf(this.state, id).details)) return this.refuse(FINISH_DETAILS);
      const crowded = tooManyNights({ ...option, destination: this.state.details.destination }, this.state.stops);
      if (crowded) return this.refuse(crowded);
      const question = await this.findUnclearPlace();
      if (question) return this.refuse(askForPlace(question));
      await this.priceOption(id);
      this.say("assistant", `Option ${option.letter}, ${optionDates(option)}: ${describeCosts(this.alternative(id))}`);
    });
  }

  /** Takes dates that an agent searched as the dates of the trip. Without a departure, the best ones of the option. */
  @callable()
  async takeResearched(researchId: string, option: string, departOn: string | null): Promise<string | null> {
    return this.work(async () => {
      if (this.state.research?.status !== "ready" || this.state.research.id !== researchId) return this.refuse("These dates have changed. Look at the chat for the latest ones.");
      await this.takeDates(option, departOn, []);
    });
  }

  @callable()
  async removeDates(id: string): Promise<string | null> {
    return this.work(async () => {
      const { letter } = this.alternative(id);
      const locked = this.datesLocked();
      if (locked) return this.refuse(locked);
      this.update({ alternatives: this.state.alternatives.filter((option) => option.id !== id) });
      this.say("assistant", `I removed option ${letter}.`);
    });
  }

  /**
   * Looks for things to do at one place of the trip, on one day or on any. Only
   * once the flight and every stay are booked, because until then both can move.
   */
  @callable()
  async findExperiences(stay: string, day: string | null = null): Promise<string | null> {
    const visit = visitsOf(this.state).find(({ key }) => key === stay);
    if (!visit || (day !== null && (typeof day !== "string" || day < visit.from || day > visit.to))) throw new Error("Unknown place or day");
    return this.work(async () => {
      const refusal = await this.lookForExperiences(visit, day);
      if (refusal) this.refuse(refusal);
    });
  }

  /** Returns why it didn't search, or null. What came of a search is in the trip. */
  private async lookForExperiences(visit: ReturnType<typeof visitsOf>[number], day: string | null): Promise<string | null> {
    if (!isTripBooked(this.state)) return BOOK_FIRST;
    const today = this.tripToday();
    const { place, country, to } = visit;
    const asked = { place, country, from: day ?? (visit.from < today ? today : visit.from), to: day ?? to };
    if (asked.from < today || asked.to < today) return "That day has passed.";
    const store = (found: Partial<TripState["experiences"]>) => this.update({ experiences: { ...noChoice, visit: asked, ...found } });
    store({ status: "searching" });
    try {
      // Checked before it counts, so that a missing key costs nothing.
      const provider = experienceProvider(this.env);
      if (!(await this.mayUse("experiences"))) throw new ProviderError(limitMessage("experiences"));
      const options = await provider.search(asked, this.searches.signal);
      if (options.length === 0) throw new ProviderError(`I found nothing to do in ${place} ${day ? "on that day" : "on those days"}.`);
      store({ status: "ready", options, searchId: crypto.randomUUID() });
    } catch (error) {
      if (this.state.cleared) throw error;
      if (!(error instanceof ProviderError)) console.error("Search failed: experiences", error);
      store({ status: "failed", problem: messageFor(error, "The experience search didn't answer.") });
    }
    return null;
  }

  /** Puts an experience in the plan and in the total. It is never booked here. */
  @callable()
  async addExperience(id: string, searchId: string | null): Promise<string | null> {
    return this.work(async () => {
      const { done, text } = this.addFound(id, searchId);
      if (done) this.say("assistant", `${text} ${this.totalSaid()}`);
      else this.refuse(text);
    });
  }

  private addFound(id: string, searchId: string | null): { done: boolean; text: string } {
    const refused = (text: string) => ({ done: false, text });
    const { added } = this.state;
    const found = foundExperiences(this.state);
    const experience = found?.searchId === searchId ? found.options.find((option) => option.id === id) : undefined;
    if (!found || !experience) return refused("The list has changed since you chose, so I didn't add anything.");
    if (added.some((one) => one.id === id)) return refused("That is already in your trip.");
    if (added.length >= MAX_EXPERIENCES) return refused(`A trip can have ${MAX_EXPERIENCES} experiences. Remove one first.`);
    this.update({ added: [...added, { ...experience, visit: found.visit }] });
    return { done: true, text: `I added ${experience.title}, from ${formatMoney(experience.price)} for one adult. It isn't booked: you do that on Viator.` };
  }

  @callable()
  async removeExperience(id: string): Promise<string | null> {
    return this.work(async () => {
      const experience = this.state.added.find((one) => one.id === id);
      if (!experience) return this.refuse("That isn't in your trip any more.");
      this.say("assistant", `${this.removeAdded(experience)} ${this.totalSaid()}`);
    });
  }

  private removeAdded(experience: TripState["added"][number]): string {
    this.update({ added: this.state.added.filter((one) => one !== experience) });
    return `I removed ${experience.title}. If you booked it on Viator, cancel it there.`;
  }

  /** Does what the user asked for with the trip as it is. Chat and calls both end up here. */
  private async doRequest(request: TripRequest, lead: (string | null)[], seen: string | null | undefined, before: TripState): Promise<void> {
    const reply = (text: string) => this.say("assistant", [...lead, text].filter(Boolean).join(" "));
    const { action, number, name } = request;
    if (action === "cheaper" || action === "change") {
      const { done, text } = await this.findOther(request);
      return done ? this.continueTrip([...lead, text]) : reply(text);
    }
    if (action === "costs") {
      const said = this.totalSaid();
      return reply(said || "Nothing is in your trip yet, so there is no total.");
    }
    if (action === "about") {
      const options = this.openOptions();
      if (options.length === 0) return reply("There is no list open to choose from. You can open the flights and stays on the screen.");
      if (seen !== undefined && seen !== shownListId(before)) return reply("The options have changed since you asked. Look at the list on the screen.");
      const option = number && options[number - 1];
      if (!option) return reply(`There is no option ${number ?? "like that"}.`);
      return reply(`Option ${number}: ${option.replace(/\.$/, "")}. To choose it, say "take option ${number}".`);
    }
    if (action === "remove-experience") {
      const { added } = this.state;
      const matches = name ? added.filter(({ title }) => simple(title).includes(simple(name))) : number && added[number - 1] ? [added[number - 1]!] : [];
      if (matches.length !== 1) return reply(matches.length > 1 ? `Which one do you mean: ${matches.map(({ title }) => title).join(" or ")}?` : "That isn't one of the experiences in your trip.");
      return this.continueTrip([...lead, this.removeAdded(matches[0]!)]);
    }
    if (!isTripBooked(this.state)) return reply(BOOK_FIRST);
    if (action === "add-experience") {
      const found = foundExperiences(this.state);
      if (found?.status !== "ready") return reply("I haven't looked for things to do yet. Ask me to find some first.");
      if (number && !name && seen !== undefined && seen !== shownListId(before)) return reply("The list has changed since you chose, so I didn't add anything.");
      const matches = name ? found.options.filter(({ title }) => simple(title).includes(simple(name))) : number && found.options[number - 1] ? [found.options[number - 1]!] : [];
      if (matches.length !== 1) return reply(matches.length > 1 ? `Which one do you mean: ${matches.slice(0, 3).map(({ title }) => title).join(" or ")}?` : "That isn't in the list of things to do.");
      const { done, text } = this.addFound(matches[0]!.id, found.searchId);
      return done ? this.continueTrip([...lead, text]) : reply(text);
    }
    const visits = visitsOf(this.state);
    const visit = name ? visits.find(({ place }) => samePlace(place, name)) : visits[0];
    if (!visit) return reply(`Your trip doesn't go to ${name}.`);
    const refusal = await this.lookForExperiences(visit, null);
    if (refusal) return reply(refusal);
    const { options, problem } = this.state.experiences;
    if (options.length === 0) return reply(problem ?? "I found nothing to do there.");
    const lowest = options.toSorted((a, b) => a.price.amount - b.price.amount)[0]!;
    return reply(`I found ${plural(options.length, "thing")} to do in ${visit.place}, from ${formatMoney(lowest.price)} for one adult. They are under Experiences on the screen. Say the number or the name of one to add it.`);
  }

  /**
   * Looks for another flight or stay, and leaves everything else as it is. What
   * is chosen now stays when nothing better is found. `done` is false when the
   * trip does not go on from here.
   */
  private async findOther({ action, part: named, name }: TripRequest): Promise<{ done: boolean; text: string | null } & ({ done: true } | { text: string })> {
    const isCheaper = action === "cheaper";
    const open = openList(this.state);
    const part = named ?? (open === "flights" ? "flight" : open === "stays" ? "stay" : null);
    if (!part) return { done: false, text: "Do you mean the flight or the stay?" };
    const keys = part === "flight" ? ["flight"] : stayKeys(this.state);
    const places = name ? keys.filter((key) => samePlace(stayPlace(this.state, key) ?? this.state.details.destination, name)) : keys;
    const free = places.filter((key) => !this.lockedReason(key));
    const candidates = free.length > 0 ? free : places;
    const waiting = part === "stay" && open === "stays" && !name ? openStay(this.state) : null;
    const key = waiting ?? (candidates.length === 1 ? candidates[0] : undefined);
    if (!key) {
      if (part === "flight" || candidates.length === 0) return { done: false, text: `Your trip has no stay in ${name}.` };
      const names = candidates.map((candidate) => stayPlace(this.state, candidate)!);
      return { done: false, text: `Which stay do you mean? Say, for example, "${isCheaper ? "find a cheaper hotel" : "change the hotel"} in ${names[0]}" or "in ${names[1]}".` };
    }
    const locked = this.lockedReason(key);
    if (locked) return { done: false, text: locked };

    const { details } = this.state;
    const list = part === "flight" ? ("flights" as const) : ("stays" as const);
    const choice = part === "flight" ? this.state.flights : stayOf(this.state, key);
    const chosen = selected<FlightOffer | StayOffer>(choice);
    if (chosen && part === "stay" && !selected(this.state.flights)) return { done: false, text: "Choose a flight first. Then I can look for another place to stay." };
    if (isCheaper) this.update({ views: { ...this.state.views, [list]: { ...this.state.views[list], sort: "cheapest" } } });
    if (!chosen || !hasBasics(details)) {
      // Nothing can get lost, so the next step of the trip searches. A list that is there only needs its order.
      if (choice.status === "failed" || (!isCheaper && choice.status === "ready")) this.reset(list, key);
      return { done: true, text: null };
    }
    const cost = (offer: FlightOffer | StayOffer): Money => ("outbound" in offer ? offer.price : fullPrice(offer));
    const own = `${"airline" in chosen ? chosen.airline : chosen.name}, ${formatMoney(cost(chosen))}`;
    // Only the evals look here: the new list may not have this price any more.
    this.foundStayPrices.push(cost(chosen));
    if (part === "flight") await this.findFlights(details);
    else await this.findStays(key);
    const now = part === "flight" ? this.state.flights : stayOf(this.state, key);
    const shown: (FlightOffer | StayOffer)[] = part === "flight" ? shownFlights(this.state) : shownStays(atStay(this.state, key));
    const isLower = (offer: FlightOffer | StayOffer) => cost(offer).currency === cost(chosen).currency && cost(offer).amount < cost(chosen).amount;
    const better = shown.filter(isLower);
    if (now.status === "ready" && (isCheaper ? better.length > 0 : shown.length > 0)) {
      return { done: true, text: isCheaper ? `${better.length === 1 ? "One option costs" : `${better.length} options cost`} less than yours (${own}).` : `You had ${own}. Your other choices stay.` };
    }
    const isExpired = "expiresAt" in chosen && Date.parse(chosen.expiresAt) <= Date.now();
    const why = now.status === "failed" ? now.problem : isCheaper ? `I found no cheaper ${part} than yours.` : `I found no other ${part} that fits.`;
    // An expired price can't be booked, so the new list is more use than the old choice.
    if (isExpired) return { done: true, text: now.status === "failed" ? null : why };
    this.restore(part === "flight" ? { flights: choice as TripState["flights"] } : this.stayChange(key, choice as Choice<StayOffer>));
    return { done: true, text: `${why} Yours stays: ${own}.` };
  }

  /** What the trip has now, for the LLM. */
  private describeChosen(): string[] {
    const { booking, flights } = this.state;
    const status = (key: string) => booking?.items.find((item) => itemKey(item) === key)?.status ?? "chosen";
    const flight = selected(flights);
    return [
      ...(flight ? [`Flight, ${status("flight")}: ${describeFlight(flight)}`] : []),
      ...chosenStays(this.state).map(({ key, offer, place }) => `Stay${place ? ` in ${place}` : ""}, ${status(key)}: ${describeStay(offer)}`),
    ];
  }

  /** Starts booking the chosen items that are not booked yet. Every one still needs its own approval. */
  @callable()
  async startBooking(): Promise<string | null> {
    this.assertSaved();
    return this.work(async () => {
      const { booking } = this.state;
      if (booking?.running || !isComplete(this.state)) throw new Error("There is nothing to book");
      const open = unconfirmed(booking);
      if (open) return this.refuse(`First settle the ${itemName(open)}. ${UNKNOWN_RESULT} ${SETTLE_FIRST}`);

      const waiting = itemsToBook(this.state);
      if (waiting.length === 0) throw new Error("Everything is booked");
      const flight = selected(this.state.flights);
      if (waiting.some(({ kind }) => kind === "flight") && flight && Date.parse(flight.expiresAt) <= Date.now()) {
        return this.refuse(EXPIRED_FLIGHT_PRICE);
      }
      const day = this.today();
      if (!(await this.mayUse("bookings"))) return this.refuse(limitMessage("bookings"));

      const bookingId = crypto.randomUUID();
      // Kept apart from the trip, because clearing the trip forgets its booking.
      await this.ctx.storage.put(RUN_PREFIX + bookingId, true);
      if (this.state.cleared) return;
      this.update({ research: null, booking: { id: bookingId, running: true, items: [...heldItems(booking), ...waiting] } });
      this.say("assistant", "I'll check each price and ask you before I book anything.");

      const params: BookingParams = {
        bookingId,
        items: waiting.map(({ key, kind, offerId, price }) => ({ key, kind, offer: { id: offerId, price } })),
      };
      try {
        await this.schedule(BOOKING_CHECK_RETRY, "repairBooking", bookingId);
        await this.runWorkflow("BOOKING", params, {
          id: bookingId,
          agentBinding: "TripAgent",
          retention: BOOKING_RETENTION,
        });
        // The trip was cleared in the meantime, and its cleanup may have missed this run.
        if (this.state.cleared) await this.neverStarted(bookingId);
      } catch (error) {
        this.finishBooking(bookingId);
        if (await this.neverStarted(bookingId)) await this.refund("bookings", day);
        throw error;
      }
    });
  }

  /**
   * Whether a run that failed to start surely does not exist. Cloudflare can
   * create it and still lose the answer, so this also stops it. Only a clear
   * "not found" counts, because anything else may have used the service.
   */
  private async neverStarted(bookingId: string): Promise<boolean> {
    try {
      const { errors } = await this.env.BOOKING.deleteBatch([bookingId]);
      return errors.length > 0 && errors.every(isMissing);
    } catch (error) {
      console.error("Could not check whether the booking started", error);
      return false;
    }
  }

  /**
   * Books one item. Only the page's "Approve" button calls this, with the
   * price it showed. Chat and voice have no way to reach it.
   */
  @callable()
  async approveItem(approvalId: string, price: Money, party: unknown): Promise<void> {
    const item = this.itemAwaiting(approvalId);
    this.assertSaved();
    // The workflow starts to wait a little later, so it would still take an answer after the time on the screen.
    if (item.approveBy && Date.parse(item.approveBy) <= Date.now()) throw new Error(APPROVAL_ENDED);
    if (!samePrice(item.price, price)) throw new Error("The price has changed");
    const { travellers, departOn } = this.state.details;
    const checked = readParty(party, travellers!, departOn!);
    await this.answer(item, { approved: true, price: item.price, party: checked });
  }

  @callable()
  async declineItem(approvalId: string): Promise<void> {
    await this.answer(this.itemAwaiting(approvalId), { approved: false });
  }

  /** Cancels the booking that the page showed. Its approval ID tells it from a later one. */
  @callable()
  async cancelItem(approvalId: string): Promise<string | null> {
    return this.work(async () => {
      const { booking } = this.state;
      const item = booking?.items.find((candidate) => candidate.approvalId === approvalId);
      if (!booking || booking.running || item?.status !== "booked") {
        throw new Error("This item can't be cancelled");
      }
      const { kind, title } = item;
      try {
        const refund = await bookingProvider(this.env, kind).cancel(item.providerId!);
        this.moveItem(booking.id, itemKey(item), "cancelled");
        const paidBack = refund ? ` ${formatMoney(refund)} of ${formatMoney(item.price)} is paid back.` : "";
        this.say("assistant", `I cancelled the ${itemName(item)}: ${title}.${paidBack}`);
        // Airlines book the flights of one search only once.
        if (kind === "flight") this.reset("flights");
      } catch (error) {
        console.error(`Cancelling the ${kind} failed in booking ${booking.id}`, error);
        this.refuse(`I couldn't cancel the ${itemName(item)}, so treat it as still booked. Try again in a moment.`);
      }
    });
  }

  /** The user looked at the provider and found no booking there, so this item can be tried again. */
  @callable()
  async confirmNotBooked(approvalId: string): Promise<string | null> {
    return this.work(async () => {
      const { booking } = this.state;
      const item = booking?.items.find((candidate) => candidate.approvalId === approvalId);
      if (!booking || booking.running || item?.status !== "unknown") throw new Error("There is nothing to settle");
      this.moveItem(booking.id, itemKey(item), "failed", { problem: "You checked that it was not booked." });
      if (item.kind === "flight") this.reset("flights");
      await this.continueTrip([`The ${itemName(item)} is open again.`]);
    });
  }

  // The booking workflow calls the next five methods. They are not callable from the browser.
  // `key` tells the items of a booking apart.

  checkingItem(bookingId: string, key: string): void {
    this.moveItem(bookingId, key, "checking");
  }

  askApproval(bookingId: string, key: string, approvalId: string, price: Money): void {
    // A run that was replaced or cleared has nothing left to ask.
    const { booking } = this.state;
    const item = booking?.items.find((candidate) => itemKey(candidate) === key);
    if (booking?.id !== bookingId || !item) return;
    // The step can run again when its answer got lost. The user may have answered since.
    if (item.approvalId === approvalId) return;
    const changed = !samePrice(item.price, price);
    const asked = this.moveItem(bookingId, key, "approval", {
      approvalId,
      approveBy: new Date(Date.now() + APPROVAL_MINUTES * 60_000).toISOString(),
      price,
      previousPrice: changed ? item.price : null,
    });
    if (!asked) return;
    if (changed) this.updateOfferPrice(key, item.offerId, price);
    const news = changed
      ? `The price of the ${itemName(item)} changed from ${formatMoney(item.price)} to ${formatMoney(price)}.`
      : `The ${itemName(item)} is still ${formatMoney(price)}.`;
    this.say("assistant", `${news} To book it, tap Approve on the screen.`);
  }

  /**
   * The last check before an order. It answers "claimed" only once for each
   * approval, so that no attempt can book twice, and only for an item that the
   * user approved in a trip that is still open.
   */
  claimAttempt(bookingId: string, approvalId: string): "claimed" | "repeated" | "refused" {
    this.sql`CREATE TABLE IF NOT EXISTS booking_attempts (key TEXT PRIMARY KEY)`;
    const [earlier] = this.sql`SELECT key FROM booking_attempts WHERE key = ${approvalId}`;
    if (earlier) return "repeated";
    const { booking } = this.state;
    const item = booking?.items.find((candidate) => candidate.approvalId === approvalId);
    if (booking?.id !== bookingId || !booking.running || item?.status !== "booking") return "refused";
    this.sql`INSERT INTO booking_attempts (key) VALUES (${approvalId})`;
    return "claimed";
  }

  recordResult(
    bookingId: string,
    key: string,
    result: Exclude<BookResult, { status: "price-changed" }>,
  ): void {
    const { booking } = this.state;
    const item = booking?.items.find((candidate) => itemKey(candidate) === key);
    if (booking?.id !== bookingId || !item) return;
    const ordered = item.status === "booking";
    if (result.status === "booked") {
      const { id, reference } = result;
      const booked = this.moveItem(bookingId, key, "booked", { providerId: id, reference, problem: null });
      if (!booked) return;
      this.say("assistant", `The ${itemName(item)} is booked. Your confirmation code is ${reference}.`);
    } else if (result.status === "failed") {
      if (!this.moveItem(bookingId, key, "failed", { problem: result.problem })) return;
      this.say("assistant", `I didn't book the ${itemName(item)}. ${result.problem}`);
      // Airlines take one order for each search, also when they refuse it.
      if (ordered && item.kind === "flight") this.reset("flights");
    } else {
      const changes = { problem: UNKNOWN_RESULT, providerId: result.id ?? null };
      if (!this.moveItem(bookingId, key, "unknown", changes)) return;
      console.warn(`The ${key} in booking ${bookingId} was not confirmed`);
      this.say("assistant", `The ${itemName(item)} was not confirmed. ${UNKNOWN_RESULT}`);
    }
  }

  finishBooking(bookingId: string): void {
    const { booking } = this.state;
    if (booking?.id !== bookingId || !booking.running) return;
    const items = booking.items.map((item): BookingItem => {
      // An item that was being booked when the run broke off may have been booked.
      if (item.status === "booking") return { ...item, status: "unknown", problem: UNKNOWN_RESULT };
      const unfinished = ["waiting", "checking", "approval"].includes(item.status);
      return unfinished ? { ...item, status: "failed", problem: "Not booked." } : item;
    });
    this.update({ booking: { ...booking, running: false, items } });

    const booked = items.filter(({ status }) => status === "booked");
    const open = unconfirmed({ ...booking, items });
    if (open) {
      const also = booked.length > 0 ? ` Already booked: ${booked.map(({ title }) => title).join(" and ")}.` : "";
      this.say("assistant", `I stopped there, because I don't know whether the ${itemName(open)} was booked.${also} ${SETTLE_FIRST}`);
    } else if (booked.length === items.length) {
      this.say("assistant", "Everything is booked. These are test bookings, so nothing is reserved. Your itinerary is in the trip planner.");
    } else if (booked.length > 0) {
      const titles = booked.map(({ title }) => title).join(" and ");
      this.say(
        "assistant",
        `I stopped there. Already booked: ${titles}. You can choose another option and book the rest, or cancel what is booked.`,
      );
    } else {
      this.say("assistant", "I stopped there. Choose another option, or start the booking again.");
    }
  }

  override async onWorkflowError(_name: string, bookingId: string, error: string): Promise<void> {
    console.error("The booking workflow failed", error);
    this.finishBooking(bookingId);
  }

  /**
   * Remembers the browser's time zone, so "8:00" means 8:00 for the user, and
   * whether the browser saved its ID. Without that ID nobody can stop a watch,
   * so none starts before the browser says that it did.
   * `owner` is the browser's own ID, which all its conversations share.
   */
  @callable()
  async setTimeZone(timeZone: string, saved?: boolean, owner?: string): Promise<void> {
    if (isTimeZone(timeZone) && timeZone !== this.state.timeZone) this.update({ timeZone });
    if (typeof saved === "boolean") {
      if (this.state.temporary !== !saved) this.update({ temporary: !saved });
      if (!saved) await this.dropWatch();
    }
    this.lookUpPlace();
    this.findSpots();
    // Last, because it can fail, and the rest must be known by then.
    if (isRandomId(owner)) await this.setOwner(owner);
  }

  /** Ends the watch and takes it out of the trip, unless another one replaced it. Returns whether there was one. */
  private async dropWatch(): Promise<boolean> {
    const { watch } = this.state;
    if (!watch) return false;
    await this.endWatch(watch);
    if (this.state.watch?.id !== watch.id) return false;
    this.update({ watch: null });
    return true;
  }

  /** The first browser that says so keeps the trip, so that nobody can move to new limits halfway. */
  private async setOwner(owner: string): Promise<void> {
    if (this.state.cleared || this.ownerMove === "saved" || owner === this.name) return;
    if (this.savedOwner && this.savedOwner !== owner) return;
    this.adoptingOwner ??= this.withUsage(async () => {
      if (this.state.cleared) return;
      const isAlone = await this.usage.adopt(this.name, owner);
      this.savedOwner = owner;
      this.ownerMove = "counted";
      // Keep the owner even if ending the old watch fails or the agent restarts.
      await this.ctx.storage.put(OWNER_KEY, { pending: owner });
      if (this.state.cleared) return;
      if (!isAlone) {
        // Another trip already has this browser's watch. End ours before releasing its place.
        if (await this.dropWatch()) this.say("assistant", WATCH_ENDED_ELSEWHERE);
        if (!(await this.usage.adopt(this.name, owner))) throw new Error("This trip still has a second price watch");
      }
      if (!this.state.cleared) await this.ctx.storage.put(OWNER_KEY, owner);
      this.ownerMove = "saved";
    }).finally(() => {
      this.adoptingOwner = undefined;
    });
    await this.adoptingOwner;
  }

  /** Watches the price of the trip's flights. It replaces an earlier watch. */
  @callable()
  async startWatch(request: WatchRequest): Promise<string | null> {
    return this.work(async () => {
      const { started, text } = await this.setWatch(request);
      if (started) this.say("assistant", text);
      else this.refuse(text);
    });
  }

  @callable()
  async checkPriceNow(): Promise<string | null> {
    return this.work(() => this.recordPrice(this.state.watch?.id, "manual"));
  }

  @callable()
  async stopWatch(): Promise<string | null> {
    return this.work(async () => {
      await this.endWatch();
      this.update({ watch: null });
      this.say("assistant", "I stopped watching the price.");
    });
  }

  /** The key that a browser needs to accept notifications, or null when they are not set up. */
  @callable()
  getPushKey(): string | null {
    return canPush(this.env) ? this.env.VAPID_PUBLIC_KEY! : null;
  }

  /** Stored apart from the trip, because anyone who has it can send notifications to this browser. */
  @callable()
  async savePushSubscription(input: unknown): Promise<void> {
    const parsed = subscriptionSchema.safeParse(input);
    if (!parsed.success) throw new Error("Invalid push subscription");
    if (this.state.cleared) throw new Error("This trip was cleared");
    await this.ctx.storage.put(PUSH_KEY, parsed.data);
  }

  /** Runs on schedule, also when no browser is open. `watchId` names the watch that it was planned for. */
  async checkPrice(watchId = this.state.watch?.id): Promise<void> {
    const { watch } = this.state;
    if (!watch || watch.id !== watchId) return;
    // Set up the next check first, so that a failed one does not end the watch.
    await this.scheduleCheck(watch, watch.every === "week" ? 7 : 1);
    await this.recordPrice(watchId);
  }

  /**
   * Closes the trip for good and starts deleting it. The browser waits for
   * TRIP_DELETED before it says that the trip is gone. Calling this again
   * repeats a deletion that failed. A repeat that arrives after the deletion
   * finds another trip under the same browser ID, and leaves it alone.
   *
   * Nobody can cancel or look up a booking here afterwards, so `released` must
   * name the approval of every one that the user was shown and let go.
   *
   * The browser's daily counts stay, because its other trips share them.
   * `everything` deletes them too, for a browser that deletes all its trips.
   */
  @callable()
  async clearData(tripId: string, released: string[] = [], everything = false): Promise<void> {
    if (tripId !== this.state.tripId) return;
    const { booking } = this.state;
    if (booking?.items.some(({ status }) => status === "booking")) throw new Error(CLEAR_PROBLEMS.booking);
    if (unresolved(booking).some(({ approvalId }) => !released.includes(approvalId!))) {
      throw new Error(CLEAR_PROBLEMS.unresolved);
    }
    // Close the trip before anything else, so that no approval can slip in while the rest stops.
    this.setState({ ...this.initialState, tripId, cleared: true });
    this.searches.abort();
    if (everything === true) await this.ctx.storage.put(FORGET_OWNER_KEY, true);
    // Nobody listens to a trip that is closed, also when a browser keeps its connection open.
    if (this.call) this.forceEndCall(this.call.connection);
    await this.schedule(0, "deleteEverything", undefined, { idempotent: true });
  }

  /**
   * Runs from an alarm, because destroying an agent during a call would cut off
   * the reply. If a part cannot be deleted, it keeps what it needs and tries again.
   */
  async deleteEverything(attempt = 1): Promise<void> {
    try {
      // Other visitors get the watch's place back, also while the bookings can't be deleted.
      const results = await Promise.allSettled([this.forgetUsage(), this.deleteBookingRuns()]);
      const failed = results.find(({ status }) => status === "rejected");
      if (failed) throw (failed as PromiseRejectedResult).reason;
    } catch (error) {
      await this.schedule(Math.min(60 * attempt, 3600), "deleteEverything", attempt + 1, { idempotent: true });
      throw error;
    }
    await this.dropResearchers();
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.sync();
    this.broadcast(JSON.stringify({ type: TRIP_DELETED }));
    // Nothing is stored now. This closes the connections and stops the empty agent.
    await this.destroy();
  }

  private async forgetUsage(): Promise<void> {
    await this.withUsage(async () => {
      await this.usage.forget(this.name);
      if (await this.ctx.storage.get(FORGET_OWNER_KEY)) await this.usage.forget(this.owner);
    });
  }

  /** Returns what to tell the user, and whether the watch runs now. */
  private async setWatch(input: WatchRequest): Promise<{ started: boolean; text: string }> {
    const refused = (text: string) => ({ started: false, text });
    const parsed = watchRequestSchema.safeParse(input);
    if (!parsed.success) return refused("I need a price above zero and a time, such as 08:00.");
    const { details, flights, timeZone, temporary } = this.state;
    if (temporary) return refused(NOT_SAVED);
    const flight = selected(flights) ?? flights.options[0];
    if (!flight || !hasBasics(details)) return refused("Tell me the trip first, so I know which flights to watch.");
    if (temporary === null) return refused(NOT_REPORTED);

    await this.endWatch();
    this.update({ watch: null });
    const id = crypto.randomUUID();
    const latest = new Date(Date.now() + MAX_WATCH_DAYS * 86_400_000).toISOString().slice(0, 10);
    const endsOn = latest < details.departOn ? latest : details.departOn;
    await this.ctx.storage.put(RESERVING_KEY, id);
    const reserved = await this.withUsage<boolean | "elsewhere">(() =>
      this.usage.reserveWatch(this.name, endsOn, undefined, id, this.owner),
    );
    if (reserved !== true) {
      await this.ctx.storage.delete(RESERVING_KEY);
      if (reserved === "elsewhere") return refused(WATCHED_ELSEWHERE);
      return refused(`This demo watches at most ${MAX_WATCHES} trips at a time, and all places are taken.`);
    }
    if (this.state.cleared) {
      // Clearing the trip could not free a place that was taken a moment later.
      await this.usage.releaseWatch(this.name);
      throw new Error("This trip was cleared");
    }
    const { from, to } = flight.outbound;
    const { departOn, returnOn } = details;
    const watch: PriceWatch = {
      ...parsed.data,
      id,
      from,
      to,
      departOn,
      returnOn,
      endsOn,
      timeZone,
      scheduleId: null,
      nextCheckAt: nextCheck(new Date(), parsed.data.time, timeZone).toISOString(),
      history: [],
      typical: null,
      notifiedAt: null,
      dropId: null,
      problem: null,
    };
    // Both are written together, because nothing waits between them.
    this.update({ watch });
    void this.ctx.storage.delete(RESERVING_KEY);
    try {
      await this.scheduleCheck(watch, 0);
    } catch (error) {
      console.error("Could not plan the first price check", error);
      await this.endWatch(watch);
      if (this.state.watch?.id === id) this.update({ watch: null });
      return refused("I couldn't set up the price checks, so I'm not watching the price. Try again in a moment.");
    }
    const end = endsOn < departOn ? `, until ${formatDate(endsOn)},` : "";
    const text = `I'll check flights from ${from} to ${to} every ${watch.every} at ${watch.time}${end} and tell you when they cost ${formatEuros(watch.target)} or less for one traveller.`;
    return { started: true, text };
  }

  /** Plans the check that comes at least `days` after today, or ends the watch when its time is over by then. */
  private async scheduleCheck(watch: PriceWatch, days: number): Promise<void> {
    const next = nextCheck(new Date(), watch.time, watch.timeZone, days);
    if (watch.scheduleId) await this.cancelSchedule(watch.scheduleId);
    const day = localDate(next, watch.timeZone);
    if (day >= watch.departOn || (watch.endsOn && day > watch.endsOn)) {
      await this.usage.releaseWatch(this.name, watch.id);
      return this.updateWatch(watch.id, { scheduleId: null, nextCheckAt: null });
    }
    const { id } = await this.schedule(next, "checkPrice", watch.id);
    if (this.state.watch?.id === watch.id) {
      this.updateWatch(watch.id, { scheduleId: id, nextCheckAt: next.toISOString() });
    } else {
      // The watch was stopped or replaced in the meantime, and nothing else knows this schedule.
      await this.cancelSchedule(id);
    }
  }

  private async endWatch(watch = this.state.watch): Promise<void> {
    if (!watch) return;
    if (watch.scheduleId) await this.cancelSchedule(watch.scheduleId);
    await this.usage.releaseWatch(this.name, watch.id);
  }

  private async recordPrice(watchId: string | undefined, kind: "manual" | "scheduled" = "scheduled"): Promise<void> {
    /** The watch as it is now, unless it was stopped or replaced. */
    const current = () => (this.state.watch?.id === watchId ? this.state.watch : null);
    const asked = current();
    if (!asked) return;
    try {
      if (kind === "manual" && !(await this.mayUse("manualPrices"))) {
        throw new ProviderError(limitMessage("manualPrices"));
      }
      if (!(await this.mayUse("prices"))) throw new ProviderError(limitMessage("prices"));
      const { price, typical } = await priceProvider(this.env).lowest({
        ...asked,
        checks: asked.history.length,
      });
      // Another check of this watch can finish first, so decide on what is known now. Nothing waits from here on.
      const watch = current();
      if (!watch) return;
      const { notify, notifiedAt, dropId } = readDrop(watch, price.amount);
      const history = [...watch.history, { at: new Date().toISOString(), price }].slice(-MAX_HISTORY);
      this.updateWatch(watch.id, { history, typical, notifiedAt, dropId, problem: null });
      if (notify && dropId) {
        const body = `${watch.from} to ${watch.to} now costs ${formatMoney(price)} for one traveller, ${formatDate(watch.departOn)} to ${formatDate(watch.returnOn)}.`;
        this.say("assistant", `Price drop: ${body}`);
        const notice = { title: "Flight price drop", body };
        await this.sendNotice({ watchId: watch.id, dropId, price: price.amount, notice, attempt: 1 });
      }
    } catch (error) {
      if (!(error instanceof ProviderError)) console.error("Price check failed", error);
      const problem = messageFor(error, "The last price check didn't work. I'll try again next time.");
      this.updateWatch(asked.id, { problem });
    }
  }

  /**
   * Sends one notification, and plans another attempt when the push service
   * fails. It stops when a later drop was reported, or when the latest check
   * found another price.
   */
  async sendNotice(drop: PriceDrop): Promise<void> {
    const { watch } = this.state;
    if (watch?.id !== drop.watchId || watch.dropId !== drop.dropId) return;
    if (watch.history.at(-1)?.price.amount !== drop.price) return;
    const subscription = subscriptionSchema.safeParse(await this.ctx.storage.get(PUSH_KEY));
    if (!subscription.success || !canPush(this.env)) return;
    try {
      const { endpoint } = subscription.data;
      if ((await sendPush(subscription.data, drop.notice, this.env)) === "sent") return;
      // The browser can have a new address by now, which must stay.
      const latest = subscriptionSchema.safeParse(await this.ctx.storage.get(PUSH_KEY));
      if (!latest.success) return;
      if (latest.data.endpoint === endpoint) await this.ctx.storage.delete(PUSH_KEY);
      else await this.schedule(0, "sendNotice", drop);
    } catch (error) {
      // The price is already saved and shown in the chat, so the check itself worked.
      console.error("Could not send a notification", error);
      const wait = PUSH_RETRY_MINUTES[drop.attempt - 1];
      if (wait) await this.schedule(wait * 60, "sendNotice", { ...drop, attempt: drop.attempt + 1 });
    }
  }

  private updateWatch(id: string, changes: Partial<PriceWatch>): void {
    const { watch } = this.state;
    if (watch?.id === id) this.update({ watch: { ...watch, ...changes } });
  }

  /** Stops the booking workflows of this trip and deletes the traveller details that they keep. */
  private async deleteBookingRuns(): Promise<void> {
    const started = await this.ctx.storage.list({ prefix: RUN_PREFIX });
    const kept = [...started.keys()].map((key) => key.slice(RUN_PREFIX.length));
    for (let at = 0; at < kept.length; at += MAX_WORKFLOW_BATCH) {
      await this.deleteRuns(kept.slice(at, at + MAX_WORKFLOW_BATCH));
    }
    // Runs from before the trip kept its own list.
    let cursor: string | undefined;
    do {
      const page = this.getWorkflows({ workflowName: "BOOKING", limit: MAX_WORKFLOW_BATCH, cursor });
      const ids = page.workflows.map(({ workflowId }) => workflowId);
      if (ids.length > 0) await this.deleteRuns(ids);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }

  private async deleteRuns(ids: string[]): Promise<void> {
    const { errors } = await this.env.BOOKING.deleteBatch(ids);
    // Cloudflare may have deleted an old run already.
    const failed = errors.filter((error) => !isMissing(error));
    if (failed.length > 0) throw new Error(`Could not delete ${failed.length} booking workflows`);
  }

  /** Only a browser that kept the trip's ID can look up or cancel a booking later. */
  private assertSaved(): void {
    if (this.state.temporary !== false) throw new Error(TRIP_NOT_SAVED);
  }

  private itemAwaiting(approvalId: string): BookingItem {
    const { booking } = this.state;
    const item = booking?.items.find((candidate) => candidate.approvalId === approvalId);
    if (!booking?.running || item?.status !== "approval") {
      throw new Error("There is nothing to approve");
    }
    return item;
  }

  /**
   * Passes the user's answer to the workflow. A second tap finds nothing left to
   * approve. When sending fails, the answer may have arrived all the same, so
   * the item never goes back to waiting for one. Sending it again is safe,
   * because the workflow reads only the first.
   */
  private async answer(item: BookingItem, answer: Approval<Party>): Promise<void> {
    const { id } = this.state.booking!;
    this.moveItem(id, itemKey(item), answer.approved ? "booking" : "checking");
    const send = () => this.sendWorkflowEvent("BOOKING", id, { type: item.approvalId!, payload: answer });
    try {
      await send().catch(send);
    } catch (error) {
      console.error(`Could not pass on the answer for the ${item.kind} in booking ${id}`, error);
      await this.schedule(REPAIR_DELAY, "repairBooking", id);
      this.say(
        "assistant",
        `I'm not sure that your answer for the ${itemName(item)} arrived. Wait for the result here. Without one, this ends within ${APPROVAL_MINUTES} minutes.`,
      );
    }
  }

  /** Keeps the option list and the summary in line with the latest price. */
  private updateOfferPrice(key: string, offerId: string, price: Money): void {
    const reprice = <Option extends { id: string; price: Money; earlier?: EarlierPrice[] }>(choice: Choice<Option>): Choice<Option> => ({
      ...choice,
      options: choice.options.map((option) =>
        option.id === offerId ? { ...option, price, earlier: [{ price: option.price, at: null }, ...(option.earlier ?? [])].slice(0, MAX_EARLIER) } : option,
      ),
    });
    // Two stays can have offers with the same ID, so the price goes to this one only.
    this.update(key === "flight" ? { flights: reprice(this.state.flights) } : this.stayChange(key, reprice(stayOf(this.state, key))));
  }

  /** What to update to store this choice of a stay. */
  private stayChange(key: string, choice: Choice<StayOffer>): Partial<TripState> {
    return key === FIRST_STAY ? { stays: choice } : { moreStays: { ...this.state.moreStays, [key]: choice } };
  }

  /** Moves an item to its next status. Returns false, and changes nothing, when that status can't follow. */
  private moveItem(
    bookingId: string,
    key: string,
    status: ItemStatus,
    changes: Partial<Omit<BookingItem, "status">> = {},
  ): boolean {
    const { booking } = this.state;
    // A run that was replaced or cleared must not touch the current one.
    if (booking?.id !== bookingId) return false;
    const current = booking.items.find((item) => itemKey(item) === key);
    if (!current || !canFollow(current.status, status)) return false;
    const items = booking.items.map((item) => (item === current ? { ...item, ...changes, status } : item));
    this.update({ booking: { ...booking, items } });
    return true;
  }

  private assertReady(): void {
    if (this.state.cleared) throw new Error("This trip was cleared");
    if (this.state.busy) throw new Error("Still working on the last request");
  }

  /**
   * Runs one action at a time, so two of them can never change the trip at once.
   * Returns why it did not do what was asked, or null.
   */
  private async work(action: () => Promise<void>, onFailure?: (error: unknown) => void): Promise<string | null> {
    this.assertReady();
    this.update({ busy: true });
    this.lastFailure = null;
    this.refusal = null;
    let refusal: string | null = null;
    this.current = this.finish(action, onFailure).then(() => {
      const { messages } = this.state;
      refusal = messages.findLast(({ text }) => text === this.refusal)?.local ?? this.refusal;
    });
    await this.current;
    return refusal;
  }

  /** Says in the chat why something was not done, and lets the page show it next to the button too. */
  private refuse(text: string): void {
    this.refusal = text;
    this.say("assistant", text);
  }

  private async finish(action: () => Promise<void>, onFailure?: (error: unknown) => void): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.lastFailure = error;
      onFailure?.(error);
      if (this.state.cleared) return;
      console.error("An action failed", error);
      const text = explainFailure(error);
      this.refusal = text;
      this.say("assistant", text, undefined, this.answering ?? { messageId: null, seen: null });
    } finally {
      await this.translateReplies();
      this.answering = null;
      this.update({ busy: false });
      // Replies added during that await were not in the translation batch.
      if (this.state.messages.some(({ pending }) => pending)) this.ctx.waitUntil(this.translateReplies());
    }
  }

  private applyDetails(changes: DetailChanges, { keepResearch = false } = {}): string[] {
    const before = this.state.details;
    // The dates of a booked trip stay, also once the trip has started.
    const booked = this.datesLocked();
    // Checked first, so that what is left still gets the check for the same start and destination.
    const allowed = { ...changes };
    const taken: string[] = [];
    for (const field of ["origin", "destination"] as const) {
      const place = changes[field];
      const stop = typeof place === "string" && this.state.stops.find(({ destination }) => samePlace(destination, place.trim()));
      if (!stop) continue;
      delete allowed[field];
      taken.push(`${stop.destination} is already one of the other places in your trip. Remove it there first.`);
    }
    const { details, problems } = mergeDetails(before, allowed, this.tripToday(), booked !== null);
    problems.push(...taken);
    // What was left out can make both ends the same. Then the route stays as it was.
    if (taken.length > 0 && before.destination && !details.destination) Object.assign(details, { origin: before.origin, destination: before.destination });
    const same = this.state.alternatives.find(
      ({ departOn, returnOn }) => departOn === details.departOn && returnOn === details.returnOn,
    );
    if (same) {
      Object.assign(details, { departOn: before.departOn, returnOn: before.returnOn });
      problems.push(`Option ${same.letter} already has those dates. Choose it to use them.`);
    }
    const outdated = outdatedBy(before, details);
    // Wishes for a stay can still change for the places without a booking.
    const { stayType, stayArea, nightlyBudget } = before;
    const isMoved = outdatedBy(before, { ...details, stayType, stayArea, nightlyBudget }).stays;
    const keys = stayKeys(this.state);
    const held = keys.filter((key) => isHeld(this.state.booking, key));
    const isFixed = isMoved || held.length === keys.length || (details.stayArea !== stayArea && held[0] === FIRST_STAY);
    const locked =
      (outdated.flights && this.lockedReason("flight")) || (outdated.stays && this.lockedReason(isFixed ? (held[0] ?? null) : null));
    if (locked) return [locked];
    const { alternatives } = withFreshAlternatives({ ...this.state, details });
    const { moreStays } = withoutOutdated({ ...this.state, details });
    const { research } = this.state;
    const hasNewDates = details.departOn && details.returnOn && (details.departOn !== before.departOn || details.returnOn !== before.returnOn);
    // While it waits, other details are what it waits for. Dates are an answer of their own.
    const endsResearch = !keepResearch && research && (research.status === "waiting" ? hasNewDates : COMPARED.some((field) => before[field] !== details[field]));
    if (endsResearch && research.status === "ready") problems.push(CLOSED);
    const { discovery } = this.state;
    const endsIdeas = discovery?.status === "ready" && (["origin", "destination", "departOn", "returnOn", "travellers"] as const).some((field) => before[field] !== details[field]);
    this.update({
      details,
      ...(endsIdeas && { discovery: null }),
      ...(endsResearch && { research: null }),
      alternatives,
      ...(outdated.flights && { flights: noChoice }),
      ...(outdated.transport && { transport: noChoice }),
      ...(outdated.stays && !isHeld(this.state.booking, FIRST_STAY) && { stays: noChoice }),
      moreStays,
    });
    const { placeQuestion } = this.state;
    const isAboutGoal = placeQuestion?.field === "destination";
    if (details.destination !== before.destination && !(isAboutGoal && placeQuestion.options.some(({ name }) => name === details.destination))) {
      // The trip goes elsewhere, so its names don't matter any more. Coming back asks and looks them up again.
      this.names = Promise.resolve();
      if (isAboutGoal) this.update({ placeQuestion: null });
    }
    this.lookUpPlace();
    return problems;
  }

  /** Does the next step of the trip and tells the user. Code picks the step, never the LLM. */
  private async continueTrip(lead: (string | null)[]): Promise<void> {
    const reply = (text: string | null) =>
      this.say("assistant", [...lead, text].filter(Boolean).join(" "));

    this.update({ comparing: false });
    if (this.state.discovery?.status === "ready") return reply(WHICH_IDEA);
    const { research } = this.state;
    if (research?.status === "ready") return reply(WHICH_DATES);
    // Everything else depends on where the trip goes, so nothing is asked or searched before that is clear.
    const question = await this.findUnclearPlace();
    if (question) return reply(askForPlace(question));
    this.findSpots();
    if (research?.status === "waiting") return this.compareDates(research, lead);
    // A restart cut it off, and the user went on.
    if (research) this.update({ research: null });
    const { details } = this.state;
    const missing = missingForFlights(details);
    if (missing || !hasBasics(details)) return reply(questionFor(missing!));

    const { stops } = this.state;
    const crowded = tooManyNights(details, stops);
    if (crowded) return reply(crowded);
    if (this.state.flights.status === "idle") await this.findFlights(details);
    const { flights } = this.state;
    if (flights.status === "failed") return reply(flights.problem);
    const flight = selected(flights);
    if (!flight) {
      const shown = shownFlights(this.state);
      const view = this.state.views.flights;
      const count = shown.length;
      if (count === 0) return reply(nothingFits("flights", view));
      const cheapest = formatMoney(shown.toSorted((a, b) => a.price.amount - b.price.amount)[0]!.price);
      const found = count < MAX_SHOWN ? `I found ${plural(count, "flight")}` : `These are the ${count} ${sortSaid("flights", view)} flights`;
      return reply(
        `${found} from ${details.origin} to ${details.destination}${filtersSaid("flights", view)}, from ${cheapest} for ${plural(details.travellers, "traveller")}. Which one would you like?`,
      );
    }

    // Missing transport links should not hold up the rest of the trip.
    if (details.needsTransport && this.state.transport.status === "idle") {
      await this.findTransport(details.transportFrom!, flight.outbound.from, details.origin);
      lead.push(this.state.transport.problem ?? "I added ways to get to the airport.");
    }

    const dates = stayDates(this.state)!;
    if (nights(dates) < 1) {
      return reply(
        `This flight arrives on ${formatDate(dates.checkIn)}, so no night is left ${stops[0] ? `in ${details.destination} before ${stops[0].destination}` : "before you fly back"}. Choose another flight or change the dates.`,
      );
    }
    if (!hasStayWishes(details)) return reply(questionFor(missingForStay(details)!));
    for (const key of stayKeys(this.state)) {
      const place = stayPlace(this.state, key);
      if (stayOf(this.state, key).status === "idle") await this.findStays(key);
      const stays = stayOf(this.state, key);
      if (stays.status === "failed") return reply(place ? `${place}: ${stays.problem}` : stays.problem);
      if (selected(stays)) continue;
      const shown = shownStays(atStay(this.state, key));
      const view = this.state.views.stays;
      const count = shown.length;
      const [country, own] = [sharedCountry(stays.options), placeOf(this.state)?.country];
      // Another city with this name may be meant, so the user has to see where this one is.
      const abroad = place && country && own && country !== own ? `, ${countryName(country)}` : "";
      const where = place ? ` in ${place}${abroad}` : "";
      if (count === 0) return reply(nothingFits("stays", view));
      const cheapest = describeStayPrice(shown.toSorted((a, b) => fullPrice(a).amount - fullPrice(b).amount)[0]!);
      const option = `${details.stayType} option`;
      const found = count < MAX_SHOWN ? `I found ${plural(count, option)}` : `These are the ${count} ${sortSaid("stays", view)} ${option}s that fit`;
      return reply(
        `${found}${where}${filtersSaid("stays", view)}, for ${plural(nights(stayDates(this.state, key)!), "night")} from ${cheapest}. Which one would you like?`,
      );
    }
    const { booking } = this.state;
    const costs = summaryOf(this.state);
    const summary = describeSummary(costs);
    const open = !costs.expired && !booking?.running && !unconfirmed(booking) && !isAllHeld(this.state);
    return reply(open ? `${summary} To book it, tap Book this trip on the screen.` : summary);
  }

  private totalSaid(): string {
    const costs = summaryOf(this.state);
    return costs.totals.length > 0 ? describeSummary(costs) : "";
  }

  /** The start or destination that is not one clear place, or null. */
  private async findUnclearPlace(): Promise<PlaceQuestion | null> {
    const open = openPlace(this.state);
    if (open) return open;
    // Flights that were found are for places that were clear.
    if (!["idle", "failed"].includes(this.state.flights.status) || this.datesLocked()) return null;
    for (const field of ["destination", "origin"] as const) {
      const place = this.state.details[field];
      if (!place || this.clearPlaces.has(place)) continue;
      if (!this.state.demo && !(await this.mayUse("places"))) return null;
      try {
        const found = await placeProvider(this.env).choices(place, this.searches.signal);
        if (!found) {
          this.clearPlaces.add(place);
          continue;
        }
        const question: PlaceQuestion = { ...found, id: crypto.randomUUID(), field, place, loading: !this.state.demo && found.options.length > 0 };
        this.update({ placeQuestion: question });
        if (question.loading) await this.describePlaces(question);
        return openPlace(this.state);
      } catch (error) {
        if (this.state.cleared) throw error;
        // The flight search looks up the place again and says what is wrong.
        console.warn("Could not check a place", error);
      }
    }
    return null;
  }

  /**
   * Adds texts and photos to the cards. It is done once the first texts are there, because they have the names that
   * travellers know, such as Sal for Espargos. The photos can take longer, and the user can choose meanwhile.
   */
  private async describePlaces(question: PlaceQuestion): Promise<void> {
    const { id, options } = question;
    const change = (changes: Partial<PlaceQuestion>) => {
      const { placeQuestion } = this.state;
      if (placeQuestion?.id === id) this.update({ placeQuestion: { ...placeQuestion, ...changes } });
    };
    const { promise: names, resolve: named } = Promise.withResolvers<void>();
    if (question.field === "destination") this.names = names;
    this.ctx.waitUntil(
      placeProvider(this.env)
        .describe(
          options,
          (described) => {
            change({ options: described });
            if (this.names === names) this.nameStayTown(question, described);
          },
          this.searches.signal,
          named,
        )
        .catch((error) => {
          if (!this.state.cleared) console.warn("Could not describe the places", error);
        })
        .finally(() => {
          change({ loading: false });
          named();
        }),
    );
    await atMost(names, MAX_NAMES_WAIT_MS);
  }

  /** The user can choose a place before its name is there. Then the name still counts for the next stay search. */
  private nameStayTown(question: PlaceQuestion, described: PlaceOption[]): void {
    const destination = this.state.details.destination;
    const option = question.field === "destination" && this.state.placeQuestion?.id !== question.id && described.find(({ name }) => name === destination);
    if (!option || this.state.stayTown?.destination !== destination) return;
    const name = stayTown(question, option);
    if (name === this.state.stayTown.name) return;
    this.update({ stayTown: { destination: option.name, name } });
    this.findSpots();
    this.ctx.waitUntil(this.searchNamedTown(name).catch((error) => console.warn("Could not look for stays again", error)));
  }

  /** Looks for stays again when the list, or a comparison, is for the village of the airport. A stay that was chosen there is kept. */
  private async searchNamedTown(town: string): Promise<void> {
    while (this.state.busy) await this.current;
    const { stays, booking, research, option, cleared } = this.state;
    if (cleared || staysIn(this.state) !== town) return;
    const compared = research?.status === "ready" && research.trip;
    if (compared && (compared.staysIn ?? compared.destination) !== town) {
      await this.work(async () => {
        // The user asked for it once, so it counts once.
        this.update({ research: { ...research, status: "waiting", options: [], isPaid: true } });
        await this.continueTrip([`Travellers know this place as ${cityOf(town)}, so I compared the dates again with stays there.`]);
      });
      return;
    }
    const isOpen = ["ready", "failed"].includes(stays.status) && !selected(stays) && !booking?.running && !isHeld(booking, FIRST_STAY);
    if (!isOpen || this.searchedTowns.get(option.id) === town) return;
    await this.work(async () => {
      this.reset("stays");
      await this.continueTrip([`Travellers know this place as ${cityOf(town)}, so I looked for stays there.`]);
    });
  }

  /** What to say when the user has just answered this question, or null. */
  private placeSettled(question: PlaceQuestion | null): string | null {
    const option = question?.options.find(({ name }) => name === this.state.details[question.field]);
    if (!question || !option) return null;
    const isGoal = question.field === "destination";
    const { name, code, at } = option;
    if (at) this.addSpot({ name, code, at });
    this.update({ placeQuestion: null, ...(isGoal && { stayTown: { destination: option.name, name: stayTown(question, option) } }) });
    return describeChoice(question, option);
  }

  /** What a message that only chooses a place needs no LLM for. Returns whether that was all. */
  private async talkAboutPlace(message: string, lead: string | null, seen: string | null | undefined): Promise<boolean> {
    const question = openPlace(this.state);
    const chosen = question && chosenPlace(message, question.options, question.field);
    if (!chosen) return false;
    if (chosen.isNumber && seen !== undefined && seen !== question.id) {
      this.refuse([lead, "The options have changed since you chose, so I didn't select one."].filter(Boolean).join(" "));
      return true;
    }
    const problems = this.applyDetails({ [question.field]: chosen.option.name });
    await this.continueTrip([lead, ...problems, this.placeSettled(question)]);
    return true;
  }

  /** The names of the trip that a map can show. */
  private mapNames(): string[] {
    const { details, stops } = this.state;
    const names = [details.destination, details.origin, staysIn(this.state), ...stops.map((stop) => stopMapName(this.state, stop))];
    return [...new Set(names.filter((name) => name !== null))];
  }

  private addSpot(spot: Spot): void {
    const names = this.mapNames();
    this.update({ spots: [...this.state.spots.filter(({ name }) => name !== spot.name && names.includes(name)), spot] });
  }

  /** Finds the places of the trip on the map. The trip never waits for them, or fails without them. */
  private findSpots(): void {
    if (openPlace(this.state)) return;
    const wanted = this.mapNames();
    const spots = this.state.spots.filter(({ name }) => wanted.includes(name));
    if (spots.length !== this.state.spots.length) this.update({ spots });
    const names = wanted.filter((name) => !spotOf(this.state, name) && !this.unplaced.has(name));
    if (names.length === 0) return;
    for (const name of names) this.unplaced.add(name);
    const find = async (name: string) => {
      try {
        // The demo's own list costs nothing.
        if (!this.state.demo && !(await this.mayUse("places"))) return this.unplaced.delete(name);
        const spot = await placeProvider(this.env).spot(name, this.searches.signal);
        if (!spot) return;
        this.unplaced.delete(name);
        if (this.mapNames().includes(name)) this.addSpot(spot);
      } catch (error) {
        // The next change of the trip tries again.
        this.unplaced.delete(name);
        if (!this.state.cleared) console.warn("Could not find a place on the map", error);
      }
    };
    this.ctx.waitUntil(Promise.all(names.map(find)));
  }

  /** Finds the country and a photo of the destination. The trip never waits for them, or fails without them. */
  private lookUpPlace(): void {
    const { details, place, demo } = this.state;
    const { destination } = details;
    if (!destination || place?.name === destination || this.lookedUp === destination) return;
    this.lookedUp = destination;
    const find = async () => {
      // The demo's own list costs nothing.
      if (!demo && !(await this.mayUse("places"))) return;
      const found = await placeProvider(this.env).find(destination, this.searches.signal);
      if (this.state.details.destination === destination) this.update({ place: found });
    };
    this.ctx.waitUntil(
      find().catch((error) => {
        // The next change of the trip tries again.
        if (this.lookedUp === destination) this.lookedUp = null;
        if (!this.state.cleared) console.warn("Could not look up the destination", error);
      }),
    );
  }

  private alternative(id: string): DateOption {
    const option = this.state.alternatives.find((candidate) => candidate.id === id);
    if (!option) throw new Error("Unknown date option");
    return option;
  }

  /** Why the date options can only be looked at now, or null. */
  private datesLocked(): string | null {
    const [held] = heldItems(this.state.booking);
    return this.lockedReason(held ? itemKey(held) : null);
  }

  /** Adds, changes or removes a stop. The first destination keeps the nights that are left. */
  private changeStop(request: StopRequest): { done: boolean; text: string | null } {
    const refused = (text: string | null) => ({ done: false, text });
    const { stops, details, booking } = this.state;
    const asked = typeof request.destination === "string" ? request.destination : "";
    const exact = stops.filter(({ destination }) => exactPlace(destination, asked));
    const matches = exact.length > 0 ? exact : stops.filter(({ destination }) => samePlace(destination, asked));
    if (matches.length > 1) {
      return refused(`Which stop do you mean? Give the full place name: ${matches.map(({ destination }) => destination).join(" or ")}.`);
    }
    const [known] = matches;
    let next: Stop[];
    let changed: Stop | null = null;
    if (request.action === "remove") {
      if (!known) return refused("That isn't one of the other places in your trip, so I didn't remove anything.");
      next = stops.filter((stop) => stop !== known);
    } else {
      if (samePlace(asked, details.destination)) {
        // An LLM repeats the first destination, and then there is nothing to say.
        const left = stayDates(this.state);
        const isSaid = stops.length > 0 && left && request.nights && request.nights !== nights(left);
        return refused(isSaid ? `${details.destination} gets the nights that the other places leave, which are ${nights(left)} now.` : null);
      }
      if (!details.destination) return refused("Tell me the first destination first. Then I can add other places.");
      if (samePlace(asked, details.origin)) return refused("The trip starts there, so it can't be one of the places to stay.");
      if (!known && stops.length >= MAX_STOPS) return refused(`A trip can have ${MAX_STOPS} places after the first one. Remove one first.`);
      const checked = mergeDetails(emptyDetails, { destination: asked, stayArea: request.area }, this.tripToday());
      if (checked.problems.length > 0 || !checked.details.destination) {
        return refused(checked.problems.join(" ") || "I didn't recognise that place.");
      }
      const left = stayDates(this.state);
      const count = request.nights ?? known?.nights ?? Math.max(1, Math.floor((left ? nights(left) : 1) / 2));
      if (!Number.isInteger(count) || count < 1 || count > MAX_STOP_NIGHTS) return refused(`A place can have 1 to ${MAX_STOP_NIGHTS} nights.`);
      changed = {
        id: known?.id ?? crypto.randomUUID().slice(0, 8),
        destination: known && (known.destination.includes(",") || !checked.details.destination.includes(","))
          ? known.destination
          : checked.details.destination,
        area: checked.details.stayArea ?? known?.area ?? ANYWHERE,
        nights: count,
      };
      if (known && changed.destination === known.destination && changed.nights === known.nights && changed.area === known.area) return refused(null);
      next = known ? stops.map((stop) => (stop === known ? changed! : stop)) : [...stops, changed];
      const crowded = tooManyNights(details, next);
      if (crowded) return refused(crowded);
    }

    if (booking?.running) return refused(this.lockedReason(null));
    const stopMapLocations = Object.fromEntries(Object.entries(this.state.stopMapLocations ?? {}).filter(([id, found]) =>
      next.some((stop) => stop.id === id && found.context === stopMapContext(details.destination, stop)),
    ));
    const after = { ...this.state, stops: next, stopMapLocations };
    for (const key of stayKeys(this.state).filter((candidate) => isHeld(booking, candidate))) {
      // What is booked keeps its place, area and nights.
      const [now, then] = [searchedStayDates(atStay(this.state, key)), stayDates(after, key)];
      const isSame = now && then && now.checkIn === then.checkIn && now.checkOut === then.checkOut;
      const isEdited = changed && stayKey(changed) === key && (changed.destination !== known?.destination || changed.area !== known?.area);
      if (!isSame || isEdited) return refused(this.lockedReason(key));
    }
    this.update(withFreshAlternatives(withoutOutdated(after)));
    if (!changed) return { done: true, text: `I removed ${known!.destination}.` };
    const dates = stayDates(this.state, stayKey(changed));
    const when = `${plural(changed.nights, "night")}${dates ? `, ${formatDateRange(dates.checkIn, dates.checkOut)}` : ""}`;
    if (known) return { done: true, text: `${changed.destination} now has ${when}.` };
    return { done: true, text: `I added ${changed.destination} for ${when}. ${stopsNote(details.destination!)}` };
  }

  private async addOption(request: Exclude<DateRequest, { action: "choose" }>): Promise<{ done: boolean; text: string }> {
    const refused = (text: string) => ({ done: false, text });
    const { departOn, returnOn } = this.state.details;
    if (!departOn || !returnOn) return refused("Tell me the dates of your trip first. Then I can compare them with others.");
    const locked = this.datesLocked();
    if (locked) return refused(locked);
    const letter = freeLetter(this.state);
    if (!letter) return refused(`I can compare ${MAX_DATE_OPTIONS} date options at a time. Remove one first.`);

    const asked =
      request.action === "add"
        ? { departOn: request.departOn, returnOn: request.returnOn }
        : { departOn: moveDate(departOn, request.days), returnOn: moveDate(returnOn, request.days) };
    const { details, problems } = mergeDetails(emptyDetails, asked, this.tripToday());
    if (problems.length > 0 || !details.departOn || !details.returnOn) {
      return refused(problems.join(" ") || "I couldn't use those dates.");
    }
    const dates = { departOn: details.departOn, returnOn: details.returnOn };
    const same = dateOptions(this.state).find(
      (option) => option.departOn === dates.departOn && option.returnOn === dates.returnOn,
    );
    if (same) return refused(`Option ${same.letter} already has those dates.`);
    const crowded = tooManyNights({ ...dates, destination: this.state.details.destination }, this.state.stops);
    if (crowded) return refused(crowded);
    const question = await this.findUnclearPlace();
    if (question) return refused(askForPlace(question));

    const id = crypto.randomUUID();
    const option: DateOption = { id, letter, ...dates, flights: noChoice, transport: noChoice, stays: noChoice };
    this.update({ ...withFreshAlternatives({ ...this.state, alternatives: [...this.state.alternatives, option] }), research: null });
    await this.priceOption(id);
    const { option: current } = this.state;
    const costs = describeCosts(this.alternative(id));
    return { done: true, text: `I added option ${letter}, ${optionDates(option)}. ${costs} Option ${current.letter} is still your trip.` };
  }

  /** Searches for what is missing or has expired in another date option. */
  private async priceOption(id: string): Promise<void> {
    const view = () => viewOf(this.state, id);
    const { details } = view();
    if (!hasBasics(details)) return;
    if (view().flights.status !== "ready" || costsOf(view()).expired) await this.findFlights(details, id);
    const dates = stayDates(view());
    if (view().flights.status !== "ready" || !hasStayWishes(details) || !dates || nights(dates) < 1) return;
    for (const key of stayKeys(this.state)) {
      // A new flight can land on another day than the one before it.
      const stays = stayOf(view(), key);
      if (stays.status !== "ready" || stays.inputs !== searchInputs("stays", view(), key)) await this.findStays(key, id);
    }
  }

  private chooseOption(id: string): { done: boolean; text: string } {
    const refused = (text: string) => ({ done: false, text });
    const { option: current } = this.state;
    if (id === current.id) return refused(`Option ${current.letter} is already your trip.`);
    const option = this.state.alternatives.find((candidate) => candidate.id === id);
    if (!option) return refused("That date option is no longer there.");
    const locked = this.datesLocked();
    if (locked) return refused(locked);
    if (option.departOn! <= this.tripToday()) return refused(`The dates of option ${option.letter} have passed.`);
    this.update({ ...swapped(this.state, option), research: null });
    return {
      done: true,
      text: `Your trip now uses option ${option.letter}, ${optionDates(option)}. Option ${current.letter} stays in the list.`,
    };
  }

  /** The date options in words, for the LLM. */
  private describeDates(): string[] {
    return dateOptions(this.state).map(
      (option) => `Option ${option.letter}, ${optionDates(option)}${option.id === this.state.option.id ? ", the trip now" : ""}. ${describeCosts(option)}`,
    );
  }

  /** Finds the date option at this place in the list, or says why there is none to choose. */
  private pickDates(number: number, kind: Reading["pickKind"], seen: string | null | undefined, before: TripState): DateRequest | string {
    if (kind) return `I'm comparing dates now, so I didn't select anything. To choose a ${kind}, use its list on the screen.`;
    if (seen !== undefined && seen !== shownListId(before)) return "The options have changed since you chose, so I didn't select one.";
    const option = dateOptions(before)[number - 1];
    return option ? { action: "choose", letter: option.letter } : `There is no option ${number}.`;
  }

  private openDiscovery(lead: (string | null)[]): void {
    const locked = this.datesLocked();
    if (locked) return this.refuse([...lead, locked].filter(Boolean).join(" "));
    this.update({ discovering: true, filling: false, discovery: null });
    this.say("assistant", [...lead, DISCOVER_OPEN].filter(Boolean).join(" "));
  }

  /** What a message about the open ideas needs no LLM for. Returns whether that was all. */
  private async talkAboutIdeas(message: string, lead: string | null, seen: string | null | undefined): Promise<boolean> {
    const { discovery, discovering } = this.state;
    if (discovering && asksToClose(message)) {
      this.update({ discovering: false });
      await this.continueTrip([lead]);
      return true;
    }
    if (discovery?.status !== "ready") return false;
    if (asksToClose(message)) await this.closeIdeas([lead]);
    else if (asksForOthers(message)) await this.findIdeas(discovery.request, discovery.seen, [lead]);
    else {
      const chosen = chosenIdea(message, discovery);
      if (!chosen) return false;
      await this.pickIdea(chosen.idea, chosen.isNumber, seen, [lead]);
    }
    return true;
  }

  private async closeIdeas(lead: (string | null)[]): Promise<void> {
    this.update({ discovery: null });
    await this.continueTrip([...lead, "I closed the ideas."]);
  }

  /** `isNumber` is true when only its position says which one is meant. */
  private async pickIdea(idea: Idea | undefined, isNumber: boolean, seen: string | null | undefined, lead: (string | null)[]): Promise<void> {
    const { discovery } = this.state;
    const refuse = (text: string) => this.refuse([...lead, text].filter(Boolean).join(" "));
    if (isNumber && seen !== undefined && seen !== discovery!.id) return refuse("The options have changed since you chose, so I didn't select one.");
    if (!idea) return refuse("There is no such idea.");
    if (idea.departOn <= this.tripToday()) return refuse("The departure date has to be after today.");
    const { origin, travellers } = discovery!.request;
    const { place: destination, departOn, returnOn } = idea;
    const chosen = { origin, destination, departOn, returnOn, travellers };
    const problems = this.applyDetails(chosen);
    const { details } = this.state;
    if ((Object.keys(chosen) as (keyof typeof chosen)[]).some((field) => details[field] !== chosen[field])) return refuse(problems.join(" ") || "I couldn't use this idea.");
    // It may be what the trip had already.
    this.update({ discovery: null });
    await this.continueTrip([...lead, ...problems, `Your trip now goes to ${destination}, ${formatDateRange(departOn, returnOn)}.`]);
  }

  /** Searches the web, lets the LLM choose from what it found, and checks each idea with the providers. */
  private async findIdeas(request: DiscoverRequest, seen: string[], lead: (string | null)[] = []): Promise<void> {
    const before = { discovery: this.state.discovery ?? null, discovering: this.state.discovering ?? false };
    /** The page shows it next to the button, and the questions stay open to change them. */
    const refuse = (text: string) => {
      this.update(before);
      this.refuse([...lead, text].filter(Boolean).join(" "));
    };
    const locked = this.datesLocked();
    if (locked) return refuse(locked);
    const { guide } = this;
    if (!guide) return refuse("Ideas need Workers AI, which isn't set up yet.");
    const today = this.tripToday();
    const { signal } = this.searches;
    const isOthers = seen.length > 0;
    if (!isOthers) {
      // Before anything is searched, because flights from or to an unclear place can't be priced.
      for (const place of [request.origin, request.place]) {
        const problem = place && (await this.whyUnclear(place, signal));
        if (problem) return refuse(problem);
      }
    }
    if (!(await this.mayUse("discoveries"))) return refuse(limitMessage("discoveries"));

    const discovery: Discovery = { id: crypto.randomUUID(), status: "searching", step: "web", request, ideas: [], seen };
    // Other ideas were asked for in the chat, or by a button that says it.
    if (!isOthers) this.say("user", describeRequest(request));
    this.update({ discovery, discovering: false });
    try {
      const pages = await webProvider(this.env).pages(request, signal);
      if (pages.length === 0) return refuse("The web search found nothing for that. Try another place or month.");
      const weather = request.place ? await this.weatherAt(request.place, signal) : null;
      this.update({ discovery: { ...discovery, step: "ideas" } });
      const months = request.place ? nextMonths(today).map((month) => ({ month, weather: weather?.[Number(month.slice(5)) - 1] ?? null })) : [];
      const suggestions = await guide.suggest({ request, pages, months, seen, language: this.state.language }, (use) => this.countAi(use));
      this.update({ discovery: { ...discovery, step: "checks" } });
      const clear = request.place ? suggestions.slice(0, MAX_IDEAS) : await this.clearSuggestions(suggestions, request.origin, signal);
      const ideas = await Promise.all(
        clear.map(async (suggestion, index): Promise<Idea> => {
          const place = request.place ?? suggestion.place!;
          const { departOn, returnOn } = request.departOn
            ? { departOn: request.departOn, returnOn: addDays(request.departOn, request.nights) }
            : datesIn(suggestion.month ?? request.month!, request.nights, today);
          const [flight, photo, own] = await Promise.all([
            this.cheapestFlight({ origin: request.origin, destination: place, departOn, returnOn, travellers: request.travellers }, signal),
            request.place ? null : this.photoOf(place, signal),
            request.place ? weather : this.weatherAt(place, signal),
          ]);
          const { title, why, todo } = suggestion;
          return {
            id: String(index + 1), place, departOn, returnOn, title, why, todo, flight, photo,
            sources: suggestion.pages.map((page) => ({ title: pages[page]!.title, url: pages[page]!.url })),
            weather: own?.[Number(departOn.slice(5, 7)) - 1] ?? null,
          };
        }),
      );
      if (this.state.cleared) return;
      if (ideas.length === 0) return refuse(isOthers ? "I found no other ideas. Choose one of these, or start again with something else." : "I found no ideas that fit. Try another month or another kind of place.");
      const done: Discovery = { ...discovery, status: "ready", ideas, seen: [...seen, ...ideas.map((idea) => (request.place ? idea.departOn.slice(0, 7) : idea.place))] };
      this.update({ discovery: done });
      this.say("assistant", [...lead, announceIdeas(done)].filter(Boolean).join(" "));
    } catch (error) {
      this.update(before);
      if (this.state.cleared || !(error instanceof ProviderError)) throw error;
      refuse(error.message);
    }
  }

  /** Why flights to or from this place can't be searched, or null. */
  private async whyUnclear(place: string, signal: AbortSignal): Promise<string | null> {
    try {
      const unclear = await placeProvider(this.env).choices(place, signal);
      if (!unclear) {
        this.clearPlaces.add(place);
        return null;
      }
      const names = new Intl.ListFormat("en", { type: "disjunction" }).format(unclear.options.slice(0, 5).map(({ name }) => `“${name}”`));
      return names ? `I need one city with an airport for “${place}”. You could use ${names}.` : `I couldn't find “${place}”, or an airport near it. Try a nearby city, by its English name.`;
    } catch (error) {
      if (this.state.cleared) throw error;
      // The flight search looks it up again. Without an answer, the ideas just have no price.
      console.warn("Could not check a place", error);
      return null;
    }
  }

  /** The first suggestions that flights can go to. */
  private async clearSuggestions(suggestions: Suggestion[], origin: string, signal: AbortSignal): Promise<Suggestion[]> {
    const clear: Suggestion[] = [];
    const others = suggestions.filter(({ place }) => cityOf(place!).toLowerCase() !== cityOf(origin).toLowerCase());
    for (let start = 0; start < others.length && clear.length < MAX_IDEAS; start += MAX_IDEAS) {
      const batch = others.slice(start, start + MAX_IDEAS);
      const problems = await Promise.all(batch.map(({ place }) => this.whyUnclear(place!, signal)));
      clear.push(...batch.filter((_, index) => problems[index] === null));
    }
    return clear.slice(0, MAX_IDEAS);
  }

  /** What an idea can do without. Only a deleted trip stops everything. */
  private async optional<T>(what: string, find: () => Promise<T>): Promise<T | null> {
    try {
      return await find();
    } catch (error) {
      if (this.state.cleared) throw error;
      console.warn(`An idea goes without ${what}`, error);
      return null;
    }
  }

  private weatherAt(place: string, signal: AbortSignal) {
    return this.optional("weather", async () => {
      const spot = await placeProvider(this.env).spot(place, signal);
      return spot && weatherProvider(this.env).months(spot.at, signal);
    });
  }

  private photoOf(place: string, signal: AbortSignal) {
    return this.optional("a photo", async () => (await placeProvider(this.env).find(place, AbortSignal.any([signal, AbortSignal.timeout(MAX_PHOTO_WAIT_MS)]))).photo);
  }

  private cheapestFlight(trip: Parameters<ReturnType<typeof flightProvider>["search"]>[0], signal: AbortSignal): Promise<Money | null> {
    return this.optional("a flight price", async () => cheapest(await flightProvider(this.env).search(trip, signal), ({ price }) => price.amount)?.price ?? null);
  }

  /** What a message about the comparison that is open needs no LLM for. Returns whether that was all. */
  private async talkAboutResearch(message: string, lead: string | null): Promise<boolean> {
    const { research } = this.state;
    if (!research) return false;
    const text = message.trim().replaceAll("’", "'");
    if (END_COMPARISON.test(text)) {
      this.update({ research: null });
      await this.continueTrip([lead, "I closed the comparison."]);
      return true;
    }
    if (research.status === "stopped" && COMPARE_AGAIN.test(text)) {
      this.update({ research: { ...research, status: "waiting", options: [] } });
      await this.continueTrip([lead]);
      return true;
    }
    if (research.status === "ready") {
      const named = namedDates(text, research.options);
      if (named) await this.takeDates(named.option, named.departOn, [lead]);
      return Boolean(named);
    }
    const asked = this.asksNights();
    const nights = asked && text.split(/\s+/).length <= 3 ? readNights(text, true) : null;
    if (!nights) return false;
    this.update({ research: { ...research, nights } });
    await this.continueTrip([lead]);
    return true;
  }

  private asksNights(): boolean {
    const { research } = this.state;
    return research?.status === "waiting" && !this.asked() && needsNights(research);
  }

  /** The dates of the comparison that a message means with "let's leave on the 18th". */
  private researchedDates({ departOn, returnOn }: DetailChanges): { departOn: string; returnOn: string } | null {
    const { research } = this.state;
    if (research?.status !== "ready" || typeof departOn !== "string") return null;
    const matches = research.options.flatMap(({ dates }) => dates.filter((one) => one.departOn === departOn && (!returnOn || one.returnOn === returnOn)));
    return matches.length === 1 ? matches[0]! : null;
  }

  /** Keeps a comparison until the trip has what it needs. Returns why there is none, or null. */
  private askToCompare({ options, nights: claimed }: CompareRequest, message: string): string | null {
    const locked = this.datesLocked();
    if (locked) return locked;
    const read = readWishes(options, this.tripToday());
    if ("problem" in read) return read.problem;
    const { departOn, returnOn } = this.state.details;
    // The LLM may fill in nights that nobody said.
    const said = readNights(message) ?? (/\b(?:nights?|days?|weeks?|weekend)\b/i.test(message) ? validNights(claimed) : null);
    const own = departOn && returnOn ? validNights(nights({ checkIn: departOn, checkOut: returnOn })) : null;
    this.update({
      research: { id: crypto.randomUUID(), status: "waiting", wishes: read.wishes, nights: said ?? own, trip: null, onlyFirst: false, options: [] },
    });
    return null;
  }

  /** Asks for what is missing, or sends an agent after each option and says what they found. */
  private async compareDates(research: DateResearch, lead: (string | null)[]): Promise<void> {
    const reply = (...text: (string | null)[]) => this.say("assistant", [...lead, ...text].filter(Boolean).join(" "));
    const end = (text: string) => {
      this.update({ research: null });
      reply(text);
    };
    const { details, stops } = this.state;
    const { unclear } = research;
    if (unclear && [details.origin, details.destination].includes(unclear.place)) return reply(unclear.problem);
    const missing = TO_COMPARE.find((field) => details[field] === null);
    if (missing) return reply(questionFor(missing));
    if (needsNights(research)) return reply(NIGHTS_QUESTION);
    const locked = this.datesLocked();
    if (locked) return end(locked);
    const today = this.tripToday();
    // Days can pass until the trip has everything.
    const still = readWishes(research.wishes, today);
    if ("problem" in still) return end(still.problem);
    if (!research.isPaid && !(await this.mayUse("comparisons"))) return end(limitMessage("comparisons"));

    await atMost(this.names, MAX_STAY_NAMES_WAIT_MS);
    if (this.state.cleared) return;
    const trip: ResearchTrip = {
      origin: details.origin!,
      destination: details.destination!,
      staysIn: staysIn(this.state) ?? undefined,
      travellers: details.travellers!,
      stayType: details.stayType ?? "hotel",
      stayArea: details.stayArea ?? ANYWHERE,
    };
    const options = planResearch(still.wishes, research.nights, today);
    this.update({ research: { ...research, status: "searching", trip, onlyFirst: stops.length > 0, options, unclear: null, isPaid: false } });
    await this.runResearchers(research.id, trip);
    const done = this.state.research;
    if (this.state.cleared || !done) return;

    if (done.unclear) {
      // Looking up the places costs something too, so only the next try is free.
      this.update({ research: { ...done, status: "waiting", options: [], isPaid: !research.isPaid } });
      return reply(done.unclear.problem);
    }
    if (foundNothing(done)) {
      const why = done.options.flatMap(({ dates }) => dates.flatMap(({ flights, stays }) => flights.problem ?? stays.problem ?? []))[0];
      return end(`I found no prices for any of these dates. ${why ?? ""}`.trim());
    }
    this.update({ research: { ...done, status: "ready" } });
    const partly = done.options.filter((option) => answered(option) < option.dates.length);
    const town = trip.staysIn ?? trip.destination;
    const where = trip.stayArea === ANYWHERE ? `anywhere in ${town}` : `in ${trip.stayArea}, ${town}`;
    reply(
      `I compared ${new Intl.ListFormat("en").format(done.options.map(({ label }) => label))} for ${plural(trip.travellers, "traveller")} from ${trip.origin} to ${trip.destination}, with ${trip.stayType}s ${where}.`,
      ...done.options.map(describeResearch),
      partly.length > 0 ? `Not every date had both prices: ${partly.map((option) => `${answered(option)} of ${option.dates.length} in ${option.label}`).join(", ")}.` : null,
      describeFees(done.options),
      done.onlyFirst ? `All nights count as nights in ${trip.destination}, without your other places.` : null,
      done.options.some(({ isMonth }) => isMonth) ? WHICH_DATES : "Which one would you like?",
    );
  }

  /** Runs one agent for each option at the same time, and deletes them afterwards. */
  private async runResearchers(researchId: string, trip: ResearchTrip): Promise<void> {
    const country = placeOf(this.state)?.country ?? null;
    const { signal } = this.searches;
    const stop = () => void this.dropResearchers();
    signal.addEventListener("abort", stop, { once: true });
    try {
      const runs = await Promise.allSettled(
        this.state.research!.options.map(async (option) => {
          const agent = await this.dynamicAgents.get(DateResearcher, `${researchId}-${option.id}`);
          await agent.research({ trip, option, country }, async (finding: Finding) => this.recordFinding(researchId, option.id, finding));
        }),
      );
      if (this.state.cleared) return;
      for (const run of runs) if (run.status === "rejected") console.error("An agent that compares dates stopped", run.reason);
      const { research } = this.state;
      if (!research || research.unclear) return;
      // What an agent did not finish has no answer.
      const settle = (task: DateResearch["options"][number]["dates"][number]["flights"]) =>
        task.status === "done" || task.status === "failed" ? task : { ...task, status: "failed" as const, problem: "The search stopped." };
      this.update({
        research: {
          ...research,
          options: research.options.map((option) => ({
            ...option,
            dates: option.dates.map((one) => (isDone(one) ? one : { ...one, flights: settle(one.flights), stays: settle(one.stays) })),
          })),
        },
      });
    } finally {
      signal.removeEventListener("abort", stop);
      await this.dropResearchers();
    }
  }

  /** Returns whether the agent should go on. */
  private recordFinding(researchId: string, optionId: string, { departOn, changes, unclear }: Finding): boolean {
    const { research } = this.state;
    if (this.state.cleared || research?.id !== researchId || research.status !== "searching" || research.unclear) return false;
    this.update({
      research: {
        ...research,
        ...(unclear && { unclear }),
        options: research.options.map((option) =>
          option.id === optionId ? { ...option, dates: option.dates.map((one) => (one.departOn === departOn ? { ...one, ...changes } : one)) } : option,
        ),
      },
    });
    return true;
  }

  /** Deletes the agents of a comparison, with what they stored. */
  private async dropResearchers(): Promise<void> {
    try {
      const agents = this.dynamicAgents.list(DateResearcher);
      await Promise.all(agents.map(({ name }) => this.dynamicAgents.delete(DateResearcher, name)));
    } catch (error) {
      // The trip goes on without this. The next start tries again.
      if (!this.state.cleared) console.error("Could not delete the agents of a comparison", error);
    }
  }

  /** Makes searched dates the ones of the trip. Dates that it had stay as another option. */
  private async takeDates(optionId: string, departOn: string | null, lead: (string | null)[]): Promise<void> {
    const { research } = this.state;
    const option = research?.options.find(({ id }) => id === optionId);
    const dates = option && (departOn ? option.dates.find((one) => one.departOn === departOn) : datesToTake(option));
    if (dates) return this.useDates(dates, lead);
    this.refuse([...lead, option ? `I have no price for ${option.label}. Choose another one.` : "Those dates are no longer there."].filter(Boolean).join(" "));
  }

  private async useDates(dates: { departOn: string; returnOn: string }, lead: (string | null)[]): Promise<void> {
    const { details } = this.state;
    const refuse = (text: string) => this.refuse([...lead, text].filter(Boolean).join(" "));
    const locked = this.datesLocked();
    if (locked) return refuse(locked);
    const chosen = { departOn: dates.departOn, returnOn: dates.returnOn };
    // Choosing closes the comparison anyway, so that is only worth saying when it fails.
    const done = lead.filter((text) => text !== CLOSED);
    const when = formatDateRange(chosen.departOn, chosen.returnOn);
    if (!details.departOn || !details.returnOn) {
      if (chosen.departOn <= this.tripToday()) return refuse("The departure date has to be after today.");
      const problems = this.applyDetails(chosen, { keepResearch: true });
      if (this.state.details.departOn !== chosen.departOn || this.state.details.returnOn !== chosen.returnOn) {
        return refuse(problems.join(" ") || "I couldn't use those dates.");
      }
      this.update({ research: null });
      return this.continueTrip([...done, ...problems, `Your trip is now from ${when}.`]);
    }
    const find = () => dateOptions(this.state).find((one) => one.departOn === chosen.departOn && one.returnOn === chosen.returnOn);
    const existing = find();
    if (!existing) {
      const added = await this.addOption({ action: "add", ...chosen });
      if (!added.done) return refuse(added.text);
    }
    const match = existing ?? find()!;
    // An existing search may have failed or its prices may have expired.
    const hasFailedStays = existing && stayKeys(this.state).some((key) => stayOf(viewOf(this.state, existing.id), key).status === "failed");
    if (existing && (existing.flights.status !== "ready" || hasFailedStays || costsOf(existing).expired)) await this.priceOption(existing.id);
    if (match.id === this.state.option.id) {
      this.update({ research: null });
      return this.continueTrip([...done, `Your trip already has these dates, ${when}.`]);
    }
    const choice = this.chooseOption(match.id);
    return choice.done ? this.continueTrip([...done, choice.text]) : refuse(choice.text);
  }

  /** `optionId` names the date option to search for. */
  private findFlights(details: TripBasics, optionId = this.state.option.id): Promise<void> {
    return this.search("flights", optionId, "The flight search didn't answer.", async () => {
      const offers = await flightProvider(this.env).search(details, this.searches.signal);
      const options = bestFlights(offers, details);
      if (options.length) return this.withEarlierPrices(options, offers, (flight) => flightQuoteKey(flight, details.travellers));
      throw new ProviderError(
        `I found no flights from ${details.origin} to ${details.destination} on ${formatDate(details.departOn)} and ${formatDate(details.returnOn)}. Try other dates or a nearby city.`,
      );
    });
  }

  private findTransport(from: string, airport: string, city: string): Promise<void> {
    return this.search("transport", this.state.option.id, "I couldn't look up airport transport.", async () => {
      const links = await transportProvider(this.env).search({ from, airport, city }, this.searches.signal);
      if (links.length) return links;
      throw new ProviderError("I found nothing about transport to the airport.");
    });
  }

  /** Looks for a stay at one place of the trip. */
  private findStays(key: string, optionId = this.state.option.id): Promise<void> {
    const trip = viewOf(this.state, optionId);
    const { details, stops } = trip;
    const dates = stayDates(trip, key);
    const stop = stops.find((candidate) => stayKey(candidate) === key);
    if (!hasBasics(details) || !hasStayWishes(details) || !dates) throw new Error("The trip is not ready for a stay search");
    return this.search("stays", optionId, "The stay search didn't answer.", async () => {
      // The lookup for the flag may still run, or have failed.
      const known = placeOf(this.state)?.country;
      const country = known ?? (await placeProvider(this.env).countryOf(details.destination, this.searches.signal));
      if (!stop) await atMost(this.names, MAX_STAY_NAMES_WAIT_MS);
      this.searches.signal.throwIfAborted();
      const wishes = { ...details, ...dates, destination: staysIn(this.state) ?? details.destination, ...(stop && { destination: stop.destination, stayArea: stop.area }) };
      if (!stop) this.searchedTowns.set(optionId, wishes.destination);
      const query: StayQuery = { ...wishes, ...(stop ? { near: country } : { country }) };
      const onPlaceCountry = stop && !stop.destination.includes(",") ? (resolvedCountry: string | null) => {
        const current = this.state.stops.find(({ id }) => id === stop.id);
        const context = stopMapContext(details.destination, stop);
        if (this.state.cleared || !current || stopMapContext(this.state.details.destination, current) !== context) return;
        const name = resolvedCountry ? withCountry(stop.destination, resolvedCountry) : null;
        this.update({ stopMapLocations: { ...this.state.stopMapLocations, [stop.id]: { context, name } } });
        this.findSpots();
      } : undefined;
      const offers = await stayProvider(this.env).search(query, this.searches.signal, onPlaceCountry);
      const prices = offers.flatMap((offer) =>
        offer.payAtStay ? [offer.price, offer.payAtStay, fullPrice(offer)] : [offer.price],
      );
      this.foundStayPrices.push(...prices);
      const { options, cheapest } = bestStays(offers, query);
      if (options.length) return this.withEarlierPrices(options, offers, (offer) => stayQuoteKey(offer, query));
      throw new ProviderError(
        cheapest
          ? `Nothing fits ${formatEuros(query.nightlyBudget)} per night. The cheapest ${query.stayType} is ${describeStayPrice(cheapest)} for the whole stay. You can raise the price per night or change the area.`
          : `I found no ${query.stayType} there for those dates. Try another area or type.`,
      );
    }, key);
  }

  /**
   * Remembers what a search found, and adds what the same flight or room cost
   * before. `keyOf` says what "the same" is, or null when that is not certain.
   * `found` is everything that the search returned, also what no list shows.
   */
  private withEarlierPrices<Option extends { price: Money; earlier?: EarlierPrice[] }>(options: Option[], found: Option[], keyOf: (option: Option) => string | null): Option[] {
    if (this.state.cleared) return options;
    this.sql`CREATE TABLE IF NOT EXISTS quotes (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL, at TEXT NOT NULL)`;
    this.sql`CREATE INDEX IF NOT EXISTS quotes_by_key ON quotes (key, id)`;
    const keys = found.map(keyOf);
    const at = new Date().toISOString();
    const result = options.map((option) => {
      const key = keyOf(option);
      // Two offers that look the same can't be told apart the next time.
      if (!key || keys.filter((other) => other === key).length > 1) return option;
      const known = this.sql<{ id: number; amount: number; currency: string; at: string }>`
        SELECT id, amount, currency, at FROM quotes WHERE key = ${key} ORDER BY id DESC LIMIT ${MAX_EARLIER + 1}`;
      const [last] = known;
      const isSame = last && samePrice(last, option.price);
      if (isSame) this.sql`UPDATE quotes SET at = ${at} WHERE id = ${last.id}`;
      else this.sql`INSERT INTO quotes (key, amount, currency, at) VALUES (${key}, ${option.price.amount}, ${option.price.currency}, ${at})`;
      const earlier = known.slice(isSame ? 1 : 0).slice(0, MAX_EARLIER).map(({ amount, currency, at: then }) => ({ price: { amount, currency }, at: then }));
      return earlier.length > 0 ? { ...option, earlier } : option;
    });
    this.sql`DELETE FROM quotes WHERE id <= (SELECT MAX(id) FROM quotes) - ${MAX_QUOTES}`;
    return result;
  }

  /** Runs one search and stores its options, or the reason why there are none. */
  private async search<Part extends keyof Searches>(
    part: Part,
    optionId: string,
    fallback: string,
    find: () => Promise<Searches[Part]["options"]>,
    key = FIRST_STAY,
  ): Promise<void> {
    const inputs = searchInputs(part, viewOf(this.state, optionId), key);
    const store = (choice: Choice<unknown>) => {
      const { option, alternatives, moreStays } = this.state;
      const changes = (before: TripState["moreStays"] = {}) =>
        part === "stays" && key !== FIRST_STAY ? { moreStays: { ...before, [key]: choice as Choice<StayOffer> } } : { [part]: choice };
      if (optionId === option.id) return this.update(changes(moreStays));
      this.update({ alternatives: alternatives.map((one) => (one.id === optionId ? { ...one, ...changes(one.moreStays) } : one)) });
    };
    store({ ...noChoice, status: "searching" });
    try {
      if (!(await this.mayUse(part))) throw new ProviderError(limitMessage(part));
      const options = await find();
      store({ ...noChoice, status: "ready", options, searchId: crypto.randomUUID(), inputs });
    } catch (error) {
      if (this.state.cleared) throw error;
      if (!(error instanceof ProviderError)) console.error(`Search failed: ${part}`, error);
      const unclear = error instanceof UnclearPlaceError ? { place: error.place, choices: error.choices } : null;
      store({ ...noChoice, status: "failed", inputs, problem: messageFor(error, fallback), ...(unclear && { unclear }) });
    }
  }

  /** The detail the user is being asked for, if any. */
  private asked(): DetailField | null {
    const { details, flights, research } = this.state;
    // It asks which idea, so "hello" is no destination.
    if (this.state.discovery?.status === "ready") return null;
    const question = openPlace(this.state);
    if (question) return question.field;
    if (research?.status === "waiting") return TO_COMPARE.find((field) => details[field] === null) ?? null;
    if (research?.status === "ready") return null;
    return missingForFlights(details) ?? (selected(flights) ? missingForStay(details) : null);
  }

  /** The open list as text for the LLM. */
  private openOptions(): string[] {
    const open = shownList(this.state);
    if (open === "ideas") return this.state.discovery!.ideas.map((idea) => describeIdea(this.state.discovery!.request, idea));
    if (open === "places") return openPlace(this.state)!.options.map(({ name }) => name);
    if (open === "research") return this.state.research!.options.map(describeResearch);
    if (open === "dates") return this.describeDates();
    if (open === "flights") return shownFlights(this.state).map(describeFlight);
    return open === "stays" ? shownStays(atOpenStay(this.state)).map(describeStay) : [];
  }

  /** Selects by position in the open list and returns what to tell the user. */
  private pickOption(
    number: number,
    kind: Reading["pickKind"],
    seen: string | null | undefined,
    before: TripState,
  ): string | null {
    const shown = openList(before);
    // The list of the place that waits for a choice, then and now.
    const [then, now] = [atOpenStay(before), atOpenStay(this.state)];
    if (shown && then[shown].searchId !== now[shown].searchId) {
      return `Your change needs a new search, so I didn't select option ${number}.`;
    }
    const open = openList(this.state);
    const found = foundExperiences(this.state);
    if (!open && !kind && found?.status === "ready") {
      if (seen !== undefined && seen !== shownListId(before)) return (this.refusal = "The list has changed since you chose, so I didn't add anything.");
      const experience = found.options[number - 1];
      return experience ? this.addFound(experience.id, found.searchId).text : `There is no experience ${number}.`;
    }
    if (!open) {
      const chosen = selected(this.state.flights) ?? selected<{ id: string }>(this.state.stays);
      return chosen ? "I didn't select anything. To swap an option, use its list on the screen." : null;
    }
    const openKind = open === "flights" ? "flight" : "stay";
    if (kind && kind !== openKind) {
      return `I'm asking about the ${openKind} now, so I didn't select anything. To choose a ${kind}, use its list on the screen.`;
    }
    // The number counts in the list as it was when the message came.
    if (seen !== undefined && seen !== shownListId(before)) {
      return (this.refusal = "The options have changed since you chose, so I didn't select one.");
    }
    const option = (open === "flights" ? shownFlights(before) : shownStays(then))[number - 1];
    return option ? this.select(open, option.id, now[open].searchId, openStay(this.state) ?? undefined) : `There is no option ${number}.`;
  }

  /** Sorts or filters the list that a request fits. Returns what to say when that list is not the open one. */
  private changeView({ list: named, sort, only = [], all }: ViewRequest): string | null {
    const open = openList(this.state);
    const ready = (["flights", "stays"] as const).filter((list) => this.state[list].status === "ready");
    const lists = named ? [named] : [...(open ? [open] : []), ...ready.toReversed(), "flights" as const, "stays" as const];
    const list = lists.find((candidate) => canView(candidate, { sort, only }));
    if (!list) return `I can't sort or filter ${named ? `the ${named}` : "one list"} by all of that.`;
    const before = this.state.views[list];
    const view = { sort: sort ?? before.sort, only: [...new Set([...(all ? [] : before.only), ...only])] };
    this.update({ views: { ...this.state.views, [list]: view } });
    if (list === open) return null;
    return `I'll show the ${sortSaid(list, view)} ${list}${filtersSaid(list, view)} first.`;
  }

  /** Why this item cannot change now, or null when it can. While a booking runs, nothing can. */
  private lockedReason(key: string | null): string | null {
    const { booking } = this.state;
    if (booking?.running) return "Finish or stop the booking before you change the trip.";
    const item = heldItems(booking).find((candidate) => itemKey(candidate) === key);
    if (!item) return null;
    return item.status === "unknown"
      ? `The ${itemName(item)} may be booked. ${UNKNOWN_RESULT} ${SETTLE_FIRST}`
      : `The ${itemName(item)} is already booked. Cancel it before you change that part of the trip.`;
  }

  /** Forgets what a search found. The transport links belong to the chosen flight, so they go with it. */
  private reset(part: keyof Searches, stay = FIRST_STAY): void {
    if (part === "stays") return this.update(this.stayChange(stay, noChoice));
    this.update({ [part]: noChoice, ...(part === "flights" && { transport: noChoice }) });
  }

  private select(part: "flights" | "stays", id: string, searchId: string | null, stay = FIRST_STAY): string {
    const choice = part === "flights" ? this.state.flights : stayOf(this.state, stay);
    // Kept for the page too. The caller says it in the chat with the next step.
    const refuse = (text: string) => (this.refusal = text);
    if (searchId !== choice.searchId) return refuse("The options have changed since you chose, so I didn't select one.");
    const option = choice.options.find((candidate: { id: string }) => candidate.id === id);
    if (!option) return refuse("That option is no longer in the list.");
    const locked = this.lockedReason(part === "flights" ? "flight" : stay);
    if (locked) return refuse(locked);
    if ("expiresAt" in option && Date.parse(option.expiresAt) <= Date.now()) {
      // The next step searches again, because nothing is found now.
      this.reset(part);
      return refuse("That offer has expired, so I looked for new ones.");
    }
    if (part === "stays") {
      this.update({ ...this.stayChange(stay, { ...choice, selectedId: id } as Choice<StayOffer>), research: null });
      return `${"name" in option ? option.name : ""} is in your trip.`;
    }
    const flights = { ...this.state.flights, selectedId: id };
    // A flight that lands on another day changes the first nights to book. The stops keep theirs.
    const [now, then] = [searchedStayDates(this.state), stayDates({ ...this.state, flights })];
    const otherNights = this.state.stays.status !== "idle" && (now?.checkIn !== then?.checkIn || now?.checkOut !== then?.checkOut);
    if (otherNights && isHeld(this.state.booking, FIRST_STAY)) {
      return refuse("That flight lands on another day than your booked stay starts, so I didn't select it.");
    }
    this.update({ flights, research: null });
    if (otherNights) this.reset("stays");
    // Another flight can leave from another airport.
    if (this.state.transport.inputs !== searchInputs("transport", this.state)) this.reset("transport");
    return `${"airline" in option ? option.airline : ""} is in your trip.`;
  }

  /** Resolve the owner at the point of each usage operation, in order with adoption. */
  private withUsage<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.usageQueue.then(operation);
    this.usageQueue = result.then(() => {}, () => {});
    return result;
  }

  private refund(what: Limited, day: string): Promise<void> {
    return this.withUsage(() => this.usage.giveBack(what, this.owner, day));
  }

  private async mayUse(what: Limited): Promise<boolean> {
    const day = this.today();
    const allowed = await this.withUsage(() => this.usage.take(what, this.owner, day));
    if (this.state.cleared) {
      // Nothing more leaves the agent, so what was just taken is free for others.
      if (allowed) await this.refund(what, day);
      throw new Error("This trip was cleared");
    }
    return allowed;
  }

  private get owner(): string {
    return this.savedOwner ?? this.name;
  }

  private get usage() {
    return this.ctx.exports.UsageLimits.getByName("all-visitors");
  }

  /** The day that the daily limits count. */
  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  /** The day where the user is, which decides whether a date has passed. */
  private tripToday(): string {
    return localDate(new Date(), this.state.timeZone);
  }

  private say(role: ChatMessage["role"], text: string, id: string = crypto.randomUUID(), error?: ChatMessage["error"]): void {
    const { language, busy } = this.state;
    const isForeign = role === "assistant" && language !== "en";
    const local = isForeign ? phraseIn(text, language) : null;
    const pending = isForeign && local === null && this.translator !== null;
    const message: ChatMessage = { id, role, text, ...(local && { local, localLanguage: language }), ...(pending && { pending }), ...(error && { error }) };
    this.update({ messages: [...this.state.messages, message].slice(-MAX_MESSAGES) });
    // An action translates what it said once it is done. Anything else has nobody waiting for it.
    if (pending && !busy) this.ctx.waitUntil(this.translateReplies());
  }

  private update(changes: Partial<TripState>): void {
    // A reply that was on its way when the user cleared the trip must not bring it back.
    if (this.state.cleared) return;
    const next = { ...this.state, ...changes };
    const at = new Date().toISOString();
    const events = activityBetween(this.state, next).map((event) => ({ id: crypto.randomUUID(), at, ...event }));
    this.setState(events.length > 0 ? { ...next, activity: [...next.activity, ...events].slice(-MAX_ACTIVITY) } : next);
  }

  /** Puts back what was there a moment ago. Nobody chose it again, so it is no event. */
  private restore(changes: Partial<TripState>): void {
    if (!this.state.cleared) this.setState({ ...this.state, ...changes });
  }
}
