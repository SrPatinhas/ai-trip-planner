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
  const voice = useVoiceAgent({ agent: "TripAgent", name: browserId });
  const inCall = voice.status !== "idle";

  return (
    <div className="voice">
      <div className="actions">
        <button
          type="button"
          className={inCall ? "quiet" : undefined}
          disabled={!voice.connected}
          onClick={() => (inCall ? voice.endCall() : void voice.startCall())}
        >
          {inCall ? "End call" : "Talk to the planner"}
        </button>
        {inCall && (
          <button type="button" className="quiet" aria-pressed={voice.isMuted} onClick={voice.toggleMute}>
            {voice.isMuted ? "Unmute" : "Mute"}
          </button>
        )}
        <small role="status">
          {inCall
            ? voice.isMuted
              ? "Muted"
              : STATUS[voice.status]
            : `In English, up to ${MAX_CALL_MINUTES} minutes. Bookings still need a tap.`}
        </small>
      </div>
      {voice.interimTranscript && <p className="interim">{voice.interimTranscript}</p>}
      {voice.error && (
        <p className="error" role="alert">
          {voice.error}
        </p>
      )}
    </div>
  );
}
