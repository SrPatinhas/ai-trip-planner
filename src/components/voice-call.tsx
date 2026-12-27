import { useEffect, useRef, useState } from "react";
import { useVoiceAgent } from "agents/voice/react";
import { MAX_CALL_MINUTES } from "../domain/limits";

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
  const active = status !== "idle";
  const inCall = starting || active;

  useEffect(() => {
    if (!starting || (!active && !error)) return;
    // A call that could not start must not go on by itself later.
    if (error) endCall();
    setStarting(false);
  }, [starting, active, error, endCall]);

  /** Waits for the connection, then starts the call that was asked for. */
  const waiting = useRef(false);
  useEffect(() => {
    if (!connected || !waiting.current) return;
    waiting.current = false;
    void startCall();
  }, [connected, startCall]);

  function start() {
    setStarting(true);
    setUsed(true);
    if (connected) void startCall();
    else waiting.current = true;
  }

  function end() {
    setStarting(false);
    waiting.current = false;
    // This also works offline, where it frees the microphone.
    endCall();
  }

  return (
    <div className="voice">
      <div className="actions">
        <button
          type="button"
          className={inCall ? "quiet" : undefined}
          onClick={inCall ? end : start}
        >
          {inCall ? "End call" : "Talk to the planner"}
        </button>
        {active && (
          <button type="button" className="quiet" aria-pressed={voice.isMuted} onClick={voice.toggleMute}>
            {voice.isMuted ? "Unmute" : "Mute"}
          </button>
        )}
        <small role="status">
          {active
            ? voice.isMuted
              ? "Muted"
              : STATUS[status]
            : starting
              ? "Connecting…"
              : `In English, up to ${MAX_CALL_MINUTES} minutes. Bookings still need a tap.`}
        </small>
      </div>
      {voice.interimTranscript && <p className="interim">{voice.interimTranscript}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
