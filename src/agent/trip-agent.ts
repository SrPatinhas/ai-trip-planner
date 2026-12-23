import { Agent, type Connection } from "agents";
import { initialTripState, type TripState } from "./state";

/** One agent per browser. It owns the trip and is the only writer of its state. */
export class TripAgent extends Agent<Env, TripState> {
  override initialState: TripState = initialTripState;

  /** Browsers can read the state but not write it. Every change goes through a method. */
  override validateStateChange(_next: TripState, source: Connection | "server"): void {
    if (source !== "server") throw new Error("The trip can only be changed by the agent");
  }
}
