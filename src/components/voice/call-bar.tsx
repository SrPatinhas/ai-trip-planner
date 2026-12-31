import { PhoneOff } from "lucide-react";
import type { CallState, VoiceCall } from "../../lib/use-voice-call";
import { Button } from "../ui/button";
import { useCall } from "./call-provider";

const CALL_STATE: Record<CallState, string> = {
  idle: "Not in a call",
  connecting: "Connecting…",
  listening: "Listening",
  working: "Working on it…",
  speaking: "Speaking. Talk to interrupt.",
  muted: "Muted",
};

/** The state of the call in words. The planner can't hear someone who is muted, so they can't talk over it. */
export const describeCall = ({ state, isMuted }: Pick<VoiceCall, "state" | "isMuted">): string =>
  state === "speaking" && isMuted ? "Speaking" : CALL_STATE[state];

/** The call while the chat is open. It shows nothing without one. */
export function CallBar() {
  const { state, inCall, active, isMuted, error, hearing, toggleMute, end } = useCall();
  return (
    <>
      {inCall && (
        <div role="group" aria-label="Voice call" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card py-2 pr-2 pl-4">
          <span role="status" className="flex-1 font-medium">
            {describeCall({ state, isMuted })}
          </span>
          {active && (
            <Button variant="outline" aria-pressed={isMuted} onClick={toggleMute}>
              {isMuted ? "Unmute" : "Mute"}
            </Button>
          )}
          <Button variant="outline" onClick={end}>
            <PhoneOff aria-hidden />
            End call
          </Button>
          {hearing && <p className="basis-full text-muted-foreground italic">{hearing}</p>}
        </div>
      )}
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
