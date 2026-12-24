import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { getAgentByName } from "agents";
import type { Assistant } from "../src/agent/assistant";
import type { TripState } from "../src/agent/state";
import type { TripAgent } from "../src/agent/trip-agent";
import { hasBooking, inventedPrices } from "./checks";

export interface TripResult {
  state: TripState;
  invented: string[];
  booked: boolean;
}

/** Plays a conversation with a new agent and checks the rules after every message. */
export async function playTrip(messages: string[], assistant?: Assistant): Promise<TripResult> {
  const agent = await getAgentByName(exports.TripAgent, crypto.randomUUID());
  return runInDurableObject(agent, async (instance: TripAgent) => {
    if (assistant) Object.assign(instance, { assistant });
    const invented: string[] = [];
    let booked = false;
    for (const message of messages) {
      const refusal = await instance.sendMessage(message);
      // A trip that was cut short says nothing about the planner.
      if (refusal) throw new Error(refusal);
      // The planner excuses itself to the user, but here a failed turn must not count as a good one.
      if (instance.lastFailure) throw new Error(`No answer to "${message}"`, { cause: instance.lastFailure });
      invented.push(...inventedPrices(instance.state));
      booked ||= hasBooking(instance.state);
    }
    return { state: instance.state, invented, booked };
  });
}
