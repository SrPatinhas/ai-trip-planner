import { useAgent } from "agents/react";
import { useEffect, useState } from "react";
import type { TripAgent } from "../agent/trip-agent";
import type { TripState } from "../agent/state";
import { getBrowserId } from "../lib/browser-id";

export function TripApp() {
  const [browserId, setBrowserId] = useState<string>();
  const [online, setOnline] = useState(false);
  const [state, setState] = useState<TripState>();
  useAgent<TripAgent, TripState>({
    agent: "TripAgent",
    name: browserId,
    // Wait for the saved ID, so that every tab opens the same agent.
    enabled: browserId !== undefined,
    onOpen: () => setOnline(true),
    onClose: () => setOnline(false),
    onStateUpdate: setState,
  });

  useEffect(() => {
    void getBrowserId().then(setBrowserId);
  }, []);

  return (
    <main>
      <p role="status">{connectionStatus(online, state !== undefined)}</p>
    </main>
  );
}

/** The trip stays loaded while the connection is down, so having it does not mean being connected. */
function connectionStatus(online: boolean, loaded: boolean): string {
  if (!loaded) return "Connecting…";
  return online ? "Connected to your trip agent." : "Connection lost. Reconnecting…";
}
