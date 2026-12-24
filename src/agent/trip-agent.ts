import { Agent, callable, type Connection } from "agents";
import { bestFlights } from "../domain/flights";
import { formatDate, formatEuros, formatMoney, plural } from "../domain/format";
import { type Limited, limitMessage } from "../domain/limits";
import { removePrivateDetails } from "../domain/private-details";
import { bestStays, type StayQuery } from "../domain/stays";
import { summarise } from "../domain/summary";
import {
  type DetailChanges,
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
import { messageFor, ProviderError } from "../providers/errors";
import { flightProvider } from "../providers/flights";
import { stayProvider } from "../providers/stays";
import { transportProvider } from "../providers/transport";
import { type Assistant, LlmAssistant, type Reading } from "./assistant";
import { DemoAssistant } from "./demo-assistant";
import { describeFlight, describeStay, describeSummary } from "./replies";
import {
  type ChatMessage,
  type Choice,
  initialTripState,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES,
  noChoice,
  openList,
  type Searches,
  searchInputs,
  selected,
  TRIP_DELETED,
  type TripState,
  withoutOutdated,
} from "./state";

const PRIVATE =
  "I removed personal details from your message. You don't need to share them in the chat.";

export function chooseAssistant({ AI, DEMO }: Env): Assistant {
  if (DEMO === "true") return new DemoAssistant();
  if (AI) return LlmAssistant.onWorkersAI(AI);
  // Never answer with the demo's stand-in without saying so. The form still works.
  return { read: () => Promise.reject(new Error("The AI binding is missing")) };
}

/** One agent per browser. It owns the trip and is the only writer of its state. */
export class TripAgent extends Agent<Env, TripState> {
  override initialState: TripState = {
    ...initialTripState,
    tripId: crypto.randomUUID(),
    demo: this.env.DEMO === "true",
  };

  private readonly assistant: Assistant = chooseAssistant(this.env);
  /** Stops searches that are still running when the trip is cleared. */
  private readonly searches = new AbortController();

  /** Browsers can read the state but not write it. Every change goes through a method. */
  override validateStateChange(_next: TripState, source: Connection | "server"): void {
    if (source !== "server") throw new Error("The trip can only be changed by the agent");
  }

  /** Fills in fields that an older version did not have, and drops work that a restart cut off. */
  override onStart(): void {
    const saved: TripState = { ...this.initialState, ...this.state };
    const resume = <Option>(choice: Choice<Option>) =>
      choice.status === "searching" ? noChoice : choice;
    // A version of the app that did not know a part may have changed the trip around it.
    this.setState(
      withoutOutdated({
        ...saved,
        busy: false,
        details: { ...this.initialState.details, ...saved.details },
        flights: resume(saved.flights),
        transport: resume(saved.transport),
        stays: resume(saved.stays),
      }),
    );
  }

  /**
   * Reads a chat message, updates the trip and replies. Over the daily limit,
   * it stores nothing and returns what to tell the user. `seen` is the search
   * whose open list the user had on screen. Callers without a screen leave it out.
   */
  @callable()
  async sendMessage(text: string, seen?: string | null): Promise<string | null> {
    const typed = typeof text === "string" ? text.trim() : "";
    if (!typed || typed.length > MAX_MESSAGE_LENGTH) throw new Error("Invalid message");
    this.assertReady();
    if (!(await this.mayUse("messages"))) return limitMessage("messages");

    await this.work(async () => {
      // From here on, only the cleaned message is stored and sent to the LLM.
      const { text: message, removed } = removePrivateDetails(typed, this.today());
      const history = this.state.messages;
      this.say("user", message);
      const { changes, pick, pickKind, answer } = await this.assistant.read(message, {
        today: this.today(),
        details: this.state.details,
        asked: this.asked(),
        options: this.openOptions(),
        history,
      });
      const checked = withoutInventedPrices(changes, message);
      const problems = [...checked.problems, ...this.applyDetails(checked.changes)];
      const picked = pick === null ? null : this.pickOption(pick, pickKind, seen);
      await this.continueTrip([removed ? PRIVATE : null, answer, ...problems, picked]);
    });
    return null;
  }

  /** Saves changes made in the trip details form. */
  @callable()
  async updateDetails(changes: DetailChanges): Promise<void> {
    await this.work(() => this.continueTrip(this.applyDetails(changes ?? {})));
  }

  /** Searches again, for example after a failure or when offers have expired. */
  @callable()
  async searchAgain(part: keyof Searches): Promise<void> {
    if (!["flights", "transport", "stays"].includes(part)) throw new Error("Unknown search");
    await this.work(() => {
      this.reset(part);
      return this.continueTrip([]);
    });
  }

  @callable()
  async selectFlight(id: string, searchId: string | null): Promise<void> {
    await this.work(() => this.continueTrip([this.select("flights", id, searchId)]));
  }

  @callable()
  async selectStay(id: string, searchId: string | null): Promise<void> {
    await this.work(() => this.continueTrip([this.select("stays", id, searchId)]));
  }

  /**
   * Closes the trip for good and starts deleting it. The browser waits for
   * TRIP_DELETED before it says that the trip is gone. Calling this again
   * repeats a deletion that failed. A repeat that arrives after the deletion
   * finds another trip under the same browser ID, and leaves it alone.
   */
  @callable()
  async clearData(tripId: string): Promise<void> {
    if (tripId !== this.state.tripId) return;
    this.setState({ ...this.initialState, tripId, cleared: true });
    this.searches.abort();
    await this.schedule(0, "deleteEverything", undefined, { idempotent: true });
  }

  /** Runs from an alarm, because destroying an agent during a call would cut off the reply. */
  async deleteEverything(): Promise<void> {
    await this.usage.forget(this.name);
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.sync();
    this.broadcast(JSON.stringify({ type: TRIP_DELETED }));
    // Nothing is stored now. This closes the connections and stops the empty agent.
    await this.destroy();
  }

  private assertReady(): void {
    if (this.state.cleared) throw new Error("This trip was cleared");
    if (this.state.busy) throw new Error("Still working on the last request");
  }

  /** Runs one action at a time, so two of them can never change the trip at once. */
  private async work(action: () => Promise<void>): Promise<void> {
    this.assertReady();
    this.update({ busy: true });
    try {
      await action();
    } catch (error) {
      if (this.state.cleared) return;
      console.error("An action failed", error);
      this.say("assistant", "Sorry, something went wrong just now. Please try that again.");
    } finally {
      this.update({ busy: false });
    }
  }

  private applyDetails(changes: DetailChanges): string[] {
    const before = this.state.details;
    const { details, problems } = mergeDetails(before, changes, this.today());
    const outdated = outdatedBy(before, details);
    this.update({
      details,
      ...(outdated.flights && { flights: noChoice }),
      ...(outdated.transport && { transport: noChoice }),
      ...(outdated.stays && { stays: noChoice }),
    });
    return problems;
  }

  /** Does the next step of the trip and tells the user. Code picks the step, never the LLM. */
  private async continueTrip(lead: (string | null)[]): Promise<void> {
    const reply = (text: string | null) =>
      this.say("assistant", [...lead, text].filter(Boolean).join(" "));

    const { details } = this.state;
    const missing = missingForFlights(details);
    if (missing || !hasBasics(details)) return reply(questionFor(missing!));

    if (this.state.flights.status === "idle") await this.findFlights(details);
    const { flights } = this.state;
    if (flights.status === "failed") return reply(flights.problem);
    const flight = selected(flights);
    if (!flight) {
      const cheapest = formatMoney(flights.options[0]!.price);
      return reply(
        `I found ${plural(flights.options.length, "flight")} from ${details.origin} to ${details.destination}, from ${cheapest} for ${plural(details.travellers, "traveller")}. Which one would you like?`,
      );
    }

    // Missing transport links should not hold up the rest of the trip.
    if (details.needsTransport && this.state.transport.status === "idle") {
      await this.findTransport(details.transportFrom!, flight.outbound.from, details.origin);
      lead.push(this.state.transport.problem ?? "I added ways to get to the airport.");
    }

    if (!hasStayWishes(details)) return reply(questionFor(missingForStay(details)!));
    if (this.state.stays.status === "idle") await this.findStays(details);
    const { stays } = this.state;
    if (stays.status === "failed") return reply(stays.problem);
    const stay = selected(stays);
    if (!stay) {
      const cheapest = formatMoney(stays.options[0]!.price);
      return reply(
        `I found ${plural(stays.options.length, `${details.stayType} option`)}, from ${cheapest} for ${plural(nights(details), "night")}. Which one would you like?`,
      );
    }
    return reply(describeSummary(summarise({ flight, stay, budget: details.budget })));
  }

  private findFlights(details: TripBasics): Promise<void> {
    return this.search("flights", "The flight search didn't answer.", async () => {
      const options = bestFlights(await flightProvider(this.env).search(details, this.searches.signal), details);
      if (options.length) return options;
      throw new ProviderError(
        `I found no flights from ${details.origin} to ${details.destination} on ${formatDate(details.departOn)} and ${formatDate(details.returnOn)}. Try other dates or a nearby city.`,
      );
    });
  }

  private findTransport(from: string, airport: string, city: string): Promise<void> {
    return this.search("transport", "I couldn't look up airport transport.", async () => {
      const links = await transportProvider(this.env).search({ from, airport, city }, this.searches.signal);
      if (links.length) return links;
      throw new ProviderError("I found nothing about transport to the airport.");
    });
  }

  private findStays(query: StayQuery): Promise<void> {
    return this.search("stays", "The stay search didn't answer.", async () => {
      const { options, cheapest } = bestStays(await stayProvider(this.env).search(query, this.searches.signal), query);
      if (options.length) return options;
      throw new ProviderError(
        cheapest
          ? `Nothing fits ${formatEuros(query.nightlyBudget)} per night. The cheapest ${query.stayType} is ${formatMoney(cheapest.price)} in total. You can raise the price per night or change the area.`
          : `I found no ${query.stayType} there for those dates. Try another area or type.`,
      );
    });
  }

  /** Runs one search and stores its options, or the reason why there are none. */
  private async search<Part extends keyof Searches>(
    part: Part,
    fallback: string,
    find: () => Promise<Searches[Part]["options"]>,
  ): Promise<void> {
    const inputs = searchInputs(part, this.state);
    this.update({ [part]: { ...noChoice, status: "searching" } });
    try {
      if (!(await this.mayUse(part))) throw new ProviderError(limitMessage(part));
      const options = await find();
      this.update({ [part]: { ...noChoice, status: "ready", options, searchId: crypto.randomUUID(), inputs } });
    } catch (error) {
      if (this.state.cleared) throw error;
      if (!(error instanceof ProviderError)) console.error(`Search failed: ${part}`, error);
      this.update({ [part]: { ...noChoice, status: "failed", inputs, problem: messageFor(error, fallback) } });
    }
  }

  /** The detail the user is being asked for, if any. */
  private asked() {
    const { details, flights } = this.state;
    return missingForFlights(details) ?? (selected(flights) ? missingForStay(details) : null);
  }

  /** The open list as text for the LLM. */
  private openOptions(): string[] {
    const { flights, stays } = this.state;
    const open = openList(this.state);
    if (open === "flights") return flights.options.map(describeFlight);
    return open === "stays" ? stays.options.map(describeStay) : [];
  }

  /** Selects by position in the open list and returns what to tell the user. */
  private pickOption(
    number: number,
    kind: Reading["pickKind"],
    seen: string | null | undefined,
  ): string | null {
    const open = openList(this.state);
    if (!open) return null;
    const openKind = open === "flights" ? "flight" : "stay";
    if (kind && kind !== openKind) {
      return `I'm asking about the ${openKind} now, so I didn't select anything. To choose a ${kind}, use its list on the screen.`;
    }
    const { options, searchId } = this.state[open];
    const option = options[number - 1];
    return option ? this.select(open, option.id, seen === undefined ? searchId : seen) : `There is no option ${number}.`;
  }

  /** Forgets what a search found. The transport links belong to the chosen flight, so they go with it. */
  private reset(part: keyof Searches): void {
    this.update({ [part]: noChoice, ...(part === "flights" && { transport: noChoice }) });
  }

  private select(part: "flights" | "stays", id: string, searchId: string | null): string {
    const choice = this.state[part];
    if (searchId !== choice.searchId) return "The options have changed since you chose, so I didn't select one.";
    const option = choice.options.find((candidate) => candidate.id === id);
    if (!option) return "That option is no longer in the list.";
    if ("expiresAt" in option && Date.parse(option.expiresAt) <= Date.now()) {
      // The next step searches again, because nothing is found now.
      this.reset(part);
      return "That offer has expired, so I looked for new ones.";
    }
    this.update({ [part]: { ...choice, selectedId: id } });
    // Another flight can leave from another airport.
    if (this.state.transport.inputs !== searchInputs("transport", this.state)) this.reset("transport");
    return `${"airline" in option ? option.airline : option.name} is in your trip.`;
  }

  private get usage() {
    return this.ctx.exports.UsageLimits.getByName("all-visitors");
  }

  private async mayUse(what: Limited): Promise<boolean> {
    const allowed = await this.usage.take(what, this.name);
    // Nothing more leaves the agent once the trip is cleared.
    if (this.state.cleared) throw new Error("This trip was cleared");
    return allowed;
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private say(role: ChatMessage["role"], text: string): void {
    const message: ChatMessage = { id: crypto.randomUUID(), role, text };
    this.update({ messages: [...this.state.messages, message].slice(-MAX_MESSAGES) });
  }

  private update(changes: Partial<TripState>): void {
    // A reply that was on its way when the user cleared the trip must not bring it back.
    if (this.state.cleared) return;
    this.setState({ ...this.state, ...changes });
  }
}
