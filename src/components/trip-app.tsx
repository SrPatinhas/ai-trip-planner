import { useAgent } from "agents/react";
import { useState } from "react";
import type { TripAgent } from "../agent/trip-agent";
import type { TripState } from "../agent/state";
import { getBrowserId } from "../lib/browser-id";

export function TripApp() {
  const [browserId] = useState(() => getBrowserId());
  const [state, setState] = useState<TripState>();
  useAgent<TripAgent, TripState>({
    agent: "TripAgent",
    name: browserId,
    onStateUpdate: setState,
  });

  return (
    <main>
      <p role="status">{state ? "Connected to your trip agent." : "Connecting…"}</p>
    </main>
  );
}
