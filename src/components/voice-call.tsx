import { Mic, PhoneOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useVoiceAgent } from "agents/voice/react";
import { MAX_CALL_MINUTES } from "../domain/limits";
import { Hint } from "./section";
import { Button } from "./ui/button";

const STATUS = {
  idle: "",
  listening: "Listening",
  thinking: "Working on it",
  speaking: "Speaking. Talk to interrupt.",
};

/** Calls the same agent as the chat. What both sides say appears in the chat. */
export function VoiceCall({ browserId }: { browserId: string }) {
  /** Connects at the first call, because most visitors only type. */
  const [used, setUsed] = useState(false);
  const voice = useVoiceAgent({ agent: "TripAgent", name: browserId, enabled: used });
  const { status, error, connected, startCall, endCall } = voice;
  /** From the tap until the agent answers, for example while the browser asks for the microphone. */
  const [starting, setStarting] = useState(false);
  /** Whether a call was asked for before the connection was there. */
  const waiting = useRef(false);
  /** The error on the screen when that call was asked for. It is about an earlier try. */
  const earlierError = useRef<string | null>(null);
  const active = status !== "idle";
  const inCall = starting || active;

  useEffect(() => {
    if (!error) earlierError.current = null;
    const failed = error !== null && error !== earlierError.current;
    if (!starting || (!active && !failed)) return;
    // A call that could not start must not go on by itself later.
    if (failed) {
      waiting.current = false;
      endCall();
    }
    setStarting(false);
  }, [starting, active, error, endCall]);

  /** Starts the call that was asked for once the connection is there. */
  useEffect(() => {
    if (!connected || !waiting.current) return;
    waiting.current = false;
    void startCall();
  }, [connected, startCall]);

  function start() {
    setStarting(true);
    setUsed(true);
    if (connected) {
      void startCall();
      return;
    }
    waiting.current = true;
    earlierError.current = error;
  }

  function end() {
    setStarting(false);
    waiting.current = false;
    // This also works offline, where it frees the microphone.
    endCall();
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={inCall ? end : start}>
          {inCall ? <PhoneOff aria-hidden /> : <Mic aria-hidden />}
          {inCall ? "End call" : "Talk to the planner"}
        </Button>
        {active && (
          <Button variant="outline" aria-pressed={voice.isMuted} onClick={voice.toggleMute}>
            {voice.isMuted ? "Unmute" : "Mute"}
          </Button>
        )}
        <Hint role="status">
          {active
            ? voice.isMuted
              ? "Muted"
              : STATUS[status]
            : starting
              ? "Connecting…"
              : `In English, up to ${MAX_CALL_MINUTES} minutes. Bookings still need a tap.`}
        </Hint>
      </div>
      {voice.interimTranscript && <p className="text-muted-foreground italic">{voice.interimTranscript}</p>}
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
