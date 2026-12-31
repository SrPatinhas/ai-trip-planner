import { createContext, type ReactNode, useContext } from "react";
import { useVoiceCall, type VoiceCall } from "../../lib/use-voice-call";

const CallContext = createContext<VoiceCall | null>(null);

/**
 * Keeps the call above the chat and the voice view, so that it goes on when
 * the user switches between them. What is inside only renders again when it
 * uses the call and that changes.
 */
export const CallProvider = ({ conversationId, children }: { conversationId: string; children: ReactNode }) => (
  <CallContext value={useVoiceCall(conversationId)}>{children}</CallContext>
);

export function useCall(): VoiceCall {
  const call = useContext(CallContext);
  if (!call) throw new Error("There is no CallProvider");
  return call;
}
