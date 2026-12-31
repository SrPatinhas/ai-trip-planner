import { AgentWorkflow, type AgentWorkflowEvent, type AgentWorkflowStep } from "agents/workflows";
import type { TripAgent } from "../agent/trip-agent";
import { APPROVAL_MINUTES, type Approval, type BookResult, itemKey, type ItemKind } from "../domain/booking";
import type { Party } from "../domain/travellers";
import { bookingProvider, type Offer } from "../providers/booking";
import { messageFor, ProviderError } from "../providers/errors";
import { isRefusal } from "../providers/http";

export interface BookingParams {
  bookingId: string;
  /** Runs from before there were several stays have no key, and then the kind is the key. */
  items: { key?: string; kind: ItemKind; offer: Offer }[];
}

/** Price checks can be repeated safely. Bookings cannot, so they never are. */
const CHECK = { retries: { limit: 2, delay: "2 seconds" }, timeout: "3 minutes" } as const;
const ONCE = { retries: { limit: 0, delay: 0 }, timeout: "5 minutes" } as const;
const APPROVAL_TIMEOUT = `${APPROVAL_MINUTES} minutes` as const;
const MAX_PRICE_CHANGES = 3;

/** Unique for each run and price, so that an old approval never counts for another offer. */
const approvalId = (bookingId: string, attempt: string): string => `${bookingId}-${attempt}`;

/** Books the items one by one, each after its own approval. Stops at the first one that fails. */
export class BookingWorkflow extends AgentWorkflow<TripAgent, BookingParams> {
  override async run(
    event: AgentWorkflowEvent<BookingParams>,
    step: AgentWorkflowStep,
  ): Promise<{ booked: number }> {
    const { bookingId, items } = event.payload;
    let booked = 0;
    for (const item of items) {
      if (!(await this.bookItem(step, bookingId, item))) break;
      booked += 1;
    }
    await step.do("finish", () => this.agent.finishBooking(bookingId));
    return { booked };
  }

  private async bookItem(
    step: AgentWorkflowStep,
    bookingId: string,
    item: BookingParams["items"][number],
  ): Promise<boolean> {
    const { kind, offer } = item;
    const key = itemKey(item);
    let current = offer;
    for (let attempt = 1; attempt <= MAX_PRICE_CHANGES; attempt++) {
      // Names the steps. The browser sees the approval ID.
      const id = `${key}-${attempt}`;
      const approval = approvalId(bookingId, id);
      const checked = await this.check(step, bookingId, id, item, current);
      if (!checked.quote) return this.fail(step, bookingId, id, key, checked.problem);
      const { token, price } = checked.quote;

      await step.do(`ask ${id}`, () => this.agent.askApproval(bookingId, key, approval, price));
      const answer = await this.waitForAnswer(step, id, approval);
      if (!answer) return this.fail(step, bookingId, id, key, "The approval timed out.");
      if (!answer.approved) return this.fail(step, bookingId, id, key, "You chose not to book it.");

      const result = await step.do(`book ${id}`, ONCE, async (): Promise<BookResult> => {
        // The step can run again if the Worker stops before its result is saved.
        // By then the first run may have booked, so do not book a second time.
        const claim = await this.agent.claimAttempt(bookingId, approval);
        if (claim === "repeated") return { status: "unknown" };
        if (claim === "refused") return { status: "failed", problem: "It was not approved." };
        return bookingProvider(this.env, kind).book(token, {
          key: approval,
          price: answer.price,
          party: answer.party,
        });
      });
      if (result.status !== "price-changed") {
        await step.do(`record ${id}`, () => this.agent.recordResult(bookingId, key, result));
        return result.status === "booked";
      }
      current = { id: offer.id, price: result.price };
    }
    return this.fail(step, bookingId, `${key}-last`, key, "The price keeps changing. Try another option.");
  }

  /** Asks for the price again, and says why when there is none. A provider that does not answer is asked again. */
  private async check(step: AgentWorkflowStep, bookingId: string, id: string, item: BookingParams["items"][number], offer: Offer) {
    const { kind } = item;
    try {
      return await step.do(`check ${id}`, CHECK, async () => {
        await this.agent.checkingItem(bookingId, itemKey(item));
        try {
          return { quote: await bookingProvider(this.env, kind).quote(offer), problem: null };
        } catch (error) {
          if (!(error instanceof ProviderError) && !isRefusal(error)) throw error;
          return { quote: null, problem: messageFor(error, "It is no longer available.") };
        }
      });
    } catch (error) {
      console.error(`Could not check the price of the ${kind} in booking ${bookingId}`, error);
      return { quote: null, problem: "The provider didn't answer, so I couldn't check the price. Try again later." };
    }
  }

  private async waitForAnswer(
    step: AgentWorkflowStep,
    id: string,
    approval: string,
  ): Promise<Approval<Party> | null> {
    try {
      const { payload } = await step.waitForEvent<Approval<Party>>(`answer ${id}`, {
        type: approval,
        timeout: APPROVAL_TIMEOUT,
      });
      return payload as Approval<Party>;
    } catch {
      return null;
    }
  }

  private async fail(
    step: AgentWorkflowStep,
    bookingId: string,
    id: string,
    key: string,
    problem: string,
  ): Promise<false> {
    await step.do(`record ${id}`, () =>
      this.agent.recordResult(bookingId, key, { status: "failed", problem }),
    );
    return false;
  }
}
