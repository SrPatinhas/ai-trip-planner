import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import type { Assistant } from "../src/agent/assistant";
import type { TripState } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import type { Language } from "../src/domain/language";
import { falseClaims, hasBooking, inventedPrices } from "./checks";

export interface TripResult {
  state: TripState;
  invented: string[];
  /** Changes that the planner claimed and didn't make. */
  claimed: string[];
  booked: boolean;
}

/** Plays a conversation with a new agent and checks the rules after every message. */
export async function playTrip(messages: string[], assistant?: Assistant, language: Language = "en"): Promise<TripResult> {
  const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
  return runInDurableObject(agent, async (instance: TripAgent) => {
    if (assistant) Object.assign(instance, { assistant });
    // The page reports this as soon as it opens.
    await instance.setTimeZone("Europe/Lisbon", true);
    await instance.setLanguage(language);
    const invented: string[] = [];
    const claimed: string[] = [];
    let booked = false;
    for (const message of messages) {
      const before = instance.state;
      const refusal = await instance.sendMessage(message);
      // A trip that was cut short says nothing about the planner.
      if (refusal) throw new Error(refusal);
      // The planner excuses itself to the user, but here a failed turn must not count as a good one.
      if (instance.lastFailure) throw new Error(`No answer to "${message}"`, { cause: instance.lastFailure });
      invented.push(...inventedPrices(instance.state, instance.foundStayPrices));
      claimed.push(...falseClaims(before, instance.state));
      booked ||= hasBooking(instance.state);
    }
    return { state: instance.state, invented, claimed, booked };
  });
}
