import { Agent, callable, type Connection } from "agents";
import { formatDate, formatEuros, plural } from "../domain/format";
import { type Limited, limitMessage } from "../domain/limits";
import { removePrivateDetails } from "../domain/private-details";
import {
  type DetailChanges,
  isComplete,
  mergeDetails,
  nextMissing,
  questionFor,
  withoutInventedPrices,
} from "../domain/trip";
import { type Assistant, LlmAssistant } from "./assistant";
import { DemoAssistant } from "./demo-assistant";
import {
  type ChatMessage,
  initialTripState,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES,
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

  /** Work does not survive a restart, so an agent that just started cannot be busy. */
  override onStart(): void {
    if (this.state.busy) this.update({ busy: false });
  }

  /**
   * Reads a chat message, updates the trip and replies. Over the daily limit,
   * it stores nothing and returns what to tell the user.
   */
  @callable()
  async sendMessage(text: string): Promise<string | null> {
    this.assertOpen();
    const typed = typeof text === "string" ? text.trim() : "";
    if (!typed || typed.length > MAX_MESSAGE_LENGTH) throw new Error("Invalid message");
    this.assertIdle();
    if (!(await this.mayUse("messages"))) return limitMessage("messages");
    this.assertIdle();

    // From here on, only the cleaned message is stored and sent to the LLM.
    const { text: message, removed } = removePrivateDetails(typed, this.today());
    const history = this.state.messages;
    this.say("user", message);
    this.update({ busy: true });
    try {
      const { changes, answer } = await this.assistant.read(message, {
        today: this.today(),
        details: this.state.details,
        asked: nextMissing(this.state.details),
        history,
      });
      const checked = withoutInventedPrices(changes, message);
      this.applyDetails(checked.changes, [removed ? PRIVATE : null, answer, ...checked.problems]);
    } catch (error) {
      if (this.state.cleared) return null;
      console.error("Could not read a message", error);
      this.say(
        "assistant",
        "Sorry, I couldn't read that just now. Please try again, or fill in the trip details form.",
      );
    } finally {
      this.update({ busy: false });
    }
    return null;
  }

  /** Saves changes made in the trip details form. */
  @callable()
  updateDetails(changes: DetailChanges): void {
    this.assertOpen();
    this.applyDetails(changes ?? {}, []);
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

  private assertOpen(): void {
    if (this.state.cleared) throw new Error("This trip was cleared");
  }

  private assertIdle(): void {
    if (this.state.busy) throw new Error("Still working on the last message");
  }

  private applyDetails(changes: DetailChanges, lead: (string | null)[]): void {
    const { details, problems } = mergeDetails(this.state.details, changes, this.today());
    this.update({ details });
    this.say("assistant", [...lead, ...problems, this.nextStep()].filter(Boolean).join(" "));
  }

  /** The planner's next line. Code picks it, so the order of steps never depends on the LLM. */
  private nextStep(): string {
    const { details } = this.state;
    if (!isComplete(details)) return questionFor(nextMissing(details)!);
    return `Got it: ${details.origin} to ${details.destination}, ${formatDate(details.departOn)} to ${formatDate(details.returnOn)}, ${plural(details.travellers, "traveller")}, up to ${formatEuros(details.budget)}. You can change anything here or in the form.`;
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
