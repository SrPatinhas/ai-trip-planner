import { useVoiceAgent } from "agents/voice/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { hasOwnVoice } from "../domain/language";
import { useLanguage } from "./use-language";
import { SpeechTransport } from "./voice-transport";

export type CallState = "idle" | "connecting" | "listening" | "working" | "speaking" | "muted";

export interface VoiceCall {
  state: CallState;
  /** Whether a call runs or is being set up. */
  inCall: boolean;
  /** Whether the planner has answered the call. */
  active: boolean;
  error: string | null;
  /** What the user is saying, before the planner has all of it. */
  hearing: string | null;
  isMuted: boolean;
  /** Whether talking stops the planner. It can't while the browser reads aloud. */
  canTalkOver: boolean;
  hasSound: boolean;
  start: () => void;
  end: () => void;
  toggleMute: () => void;
  toggleSound: () => void;
  interrupt: () => void;
  /** How loud the one who is talking is right now, from 0 to 1. It changes too often for the page to follow. */
  level: () => number;
}

/** Calls the same agent as the chat. What both sides say appears in the chat. */
export function useVoiceCall(conversationId: string): VoiceCall {
  /** Connects at the first call, because most visitors only type. */
  const [used, setUsed] = useState(false);
  const transport = useMemo(() => SpeechTransport.forAgent("TripAgent", conversationId), [conversationId]);
  const { status, error, connected, startCall, endCall, toggleMute, isMuted, interimTranscript, audioLevel } =
    useVoiceAgent({ agent: "TripAgent", name: conversationId, enabled: used, transport });
  /** From the tap until the agent answers, for example while the browser asks for the microphone. */
  const [starting, setStarting] = useState(false);
  /** Whether a call was asked for before the connection was there. */
  const waiting = useRef(false);
  /** The error on the screen when that call was asked for. It is about an earlier try. */
  const earlierError = useRef<string | null>(null);
  const active = status !== "idle";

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

  /** The server is done speaking once it has sent everything, but the user still hears it. */
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    transport.onplaying = setPlaying;
    return () => void (transport.onplaying = null);
  }, [transport]);

  const { language } = useLanguage();
  const readsAloud = !hasOwnVoice(language);
  useEffect(() => {
    transport.readsIn = readsAloud ? language : null;
  }, [transport, language, readsAloud]);

  const [hasSound, setHasSound] = useState(true);
  const microphone = useRef(0);
  microphone.current = audioLevel;

  let state: CallState = "idle";
  if (!active) state = starting ? "connecting" : "idle";
  else if (status === "speaking" || playing) state = "speaking";
  else if (status === "thinking") state = "working";
  else state = isMuted ? "muted" : "listening";

  const actions = useMemo(
    () => ({
      interrupt: () => transport.interrupt(),
      level: () => Math.max(transport.level(), microphone.current),
    }),
    [transport],
  );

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
    // Both also work offline. The library then frees the microphone, but leaves the browser reading aloud.
    transport.silence();
    endCall();
  }

  function toggleSound() {
    transport.setSound(!hasSound);
    setHasSound(!hasSound);
  }

  // The volume of the microphone changes ten times a second. Only what the page shows makes a new call object.
  return useMemo(
    () => ({
      state,
      inCall: starting || active,
      active,
      error,
      hearing: interimTranscript,
      isMuted,
      canTalkOver: !isMuted && !readsAloud,
      hasSound,
      start,
      end,
      toggleMute,
      toggleSound,
      ...actions,
    }),
    [state, starting, active, connected, error, interimTranscript, isMuted, readsAloud, hasSound, startCall, endCall, toggleMute, actions],
  );
}
