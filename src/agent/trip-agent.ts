import { Agent, callable, type Connection } from "agents";
import { bestFlights, type FlightOffer } from "../domain/flights";
import { formatDate, formatDuration, formatMoney, formatTime, plural } from "../domain/format";
import { type Limited, limitMessage } from "../domain/limits";
import { removePrivateDetails } from "../domain/private-details";
import {
  type CompleteDetails,
  type DetailChanges,
  isComplete,
  mergeDetails,
  nextMissing,
  questionFor,
  withoutInventedPrices,
} from "../domain/trip";
import { messageFor } from "../providers/errors";
import { flightProvider } from "../providers/flights";
import { type Assistant, LlmAssistant } from "./assistant";
import { DemoAssistant } from "./demo-assistant";
import {
  type ChatMessage,
  initialTripState,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES,
  noChoice,
  TRIP_DELETED,
  type TripState,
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

  /** Browsers can read the state but not write it. Every change goes through a method. */
  override validateStateChange(_next: TripState, source: Connection | "server"): void {
    if (source !== "server") throw new Error("The trip can only be changed by the agent");
  }

  /** Fills in fields that an older version did not have, and drops work that a restart cut off. */
  override onStart(): void {
    const { flights = noChoice, ...saved } = this.state;
    this.setState({
      ...this.initialState,
      ...saved,
      busy: false,
      flights: flights.status === "searching" ? noChoice : flights,
    });
  }

  /**
   * Reads a chat message, updates the trip and replies. Over the daily limit,
   * it stores nothing and returns what to tell the user.
   */
  @callable()
  async sendMessage(text: string): Promise<string | null> {
    const typed = typeof text === "string" ? text.trim() : "";
    if (!typed || typed.length > MAX_MESSAGE_LENGTH) throw new Error("Invalid message");
    this.assertReady();
    if (!(await this.mayUse("messages"))) return limitMessage("messages");

    await this.work(async () => {
      // From here on, only the cleaned message is stored and sent to the LLM.
      const { text: message, removed } = removePrivateDetails(typed, this.today());
      const history = this.state.messages;
      this.say("user", message);
      const { changes, pick, answer } = await this.assistant.read(message, {
        today: this.today(),
        details: this.state.details,
        asked: nextMissing(this.state.details),
        options: this.openOptions(),
        history,
      });
      const checked = withoutInventedPrices(changes, message);
      const problems = [...checked.problems, ...this.applyDetails(checked.changes)];
      if (pick !== null) this.pickOption(pick, problems);
      await this.continueTrip([removed ? PRIVATE : null, answer, ...problems]);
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
  async searchFlights(): Promise<void> {
    await this.work(() => {
      this.update({ flights: noChoice });
      return this.continueTrip([]);
    });
  }

  @callable()
  async selectFlight(id: string): Promise<void> {
    await this.work(() => {
      if (!this.state.flights.options.some((option) => option.id === id)) {
        throw new Error("Unknown flight");
      }
      this.update({ flights: { ...this.state.flights, selectedId: id } });
      return this.continueTrip([]);
    });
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
    if (JSON.stringify(details) !== JSON.stringify(before)) {
      // Results for the old details no longer apply.
      this.update({ details, flights: noChoice });
    }
    return problems;
  }

  /** Does the next step of the trip and tells the user. Code picks the step, never the LLM. */
  private async continueTrip(lead: (string | null)[]): Promise<void> {
    const reply = (text: string) => this.say("assistant", [...lead, text].filter(Boolean).join(" "));
    const { details } = this.state;
    if (!isComplete(details)) return reply(questionFor(nextMissing(details)!));

    if (this.state.flights.status === "idle") await this.findFlights(details);
    const { flights } = this.state;
    if (flights.status === "failed") return reply(flights.problem!);
    const selected = flights.options.find((option) => option.id === flights.selectedId);
    if (!selected) {
      const cheapest = formatMoney(flights.options[0]!.price);
      return reply(
        `I found ${plural(flights.options.length, "flight")} from ${details.origin} to ${details.destination}, from ${cheapest} for ${plural(details.travellers, "traveller")}. Which one would you like?`,
      );
    }
    return reply(`Your flight with ${selected.airline} is in the trip, for ${formatMoney(selected.price)}.`);
  }

  private async findFlights(details: CompleteDetails): Promise<void> {
    this.update({ flights: { ...noChoice, status: "searching" } });
    try {
      const offers = await flightProvider(this.env).search(details);
      const options = bestFlights(offers, details);
      this.update({
        flights: options.length
          ? { ...noChoice, status: "ready", options }
          : {
              ...noChoice,
              status: "failed",
              problem: `I found no flights from ${details.origin} to ${details.destination} on ${formatDate(details.departOn)} and ${formatDate(details.returnOn)}. Try other dates or a nearby city.`,
            },
      });
    } catch (error) {
      console.error("Flight search failed", error);
      const problem = messageFor(error, "The flight search didn't answer. Try again in a moment.");
      this.update({ flights: { ...noChoice, status: "failed", problem } });
    }
  }

  /** The list the user is choosing from, as text for the LLM. */
  private openOptions(): string[] {
    const { flights } = this.state;
    return flights.status === "ready" ? flights.options.map(describeFlight) : [];
  }

  private pickOption(number: number, problems: string[]): void {
    const { flights } = this.state;
    if (flights.status !== "ready") return;
    const picked = flights.options[number - 1];
    if (picked) this.update({ flights: { ...flights, selectedId: picked.id } });
    else problems.push(`There is no option ${number}.`);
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

function describeFlight({ airline, price, outbound, inbound }: FlightOffer): string {
  const legs = [outbound, inbound].map(
    ({ from, to, departAt, durationMinutes, stops }) =>
      `${from}-${to} at ${formatTime(departAt)}${durationMinutes ? `, ${formatDuration(durationMinutes)}` : ""}, ${stops ? plural(stops, "stop") : "direct"}`,
  );
  return `${airline}, ${formatMoney(price)}, ${legs.join("; ")}`;
}
