import { AgentClient } from "agents/client";
import { TRIP_DELETED, type TripState } from "../agent/state";

const PATIENCE_MS = 20_000;

export interface ConnectedTrip {
  id: string;
  state: TripState;
  /** Resolves once the server has confirmed that nothing of the trip is left. */
  delete: (released: string[], everything?: boolean) => Promise<void>;
  close: () => void;
}

/** Connects to a trip that may not be on screen, so that it can be deleted. `everything` also forgets the browser's daily counts. */
export async function connectTrip(id: string): Promise<ConnectedTrip> {
  const opened = Promise.withResolvers<TripState>();
  const deleted = Promise.withResolvers<void>();
  const client = new AgentClient<unknown, TripState>({
    agent: "TripAgent",
    name: id,
    host: location.host,
    onStateUpdate: (state) => opened.resolve(state as TripState),
  });
  client.addEventListener("message", ({ data }) => {
    if (typeof data !== "string" || JSON.parse(data).type !== TRIP_DELETED) return;
    // Reconnecting would create an empty agent.
    client.close();
    deleted.resolve();
  });
  try {
    const state = await inTime(opened.promise);
    return {
      id,
      state,
      delete: async (released, everything = false) => {
        // The confirmation can arrive before the answer to the request.
        const request = client.call("clearData", [state.tripId, released, everything]);
        await inTime(Promise.race([deleted.promise, request.then(() => deleted.promise)]));
      },
      close: () => client.close(),
    };
  } catch (error) {
    client.close();
    throw error;
  }
}

function inTime<Result>(work: Promise<Result>): Promise<Result> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("No answer in time")), PATIENCE_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
