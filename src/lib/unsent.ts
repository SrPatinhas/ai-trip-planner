import { useCallback, useSyncExternalStore } from "react";

export interface UnsentMessage {
  /** Stays the same when it is sent again, so that the agent takes it once. */
  id: string;
  text: string;
  listId: string | null;
}

interface Unsent {
  draft: string;
  /** Messages that failed while the user was already typing the next one. */
  failed: UnsentMessage[];
  /** A failed message that went back to the message box. */
  returned?: UnsentMessage;
}

type Change = (now: Unsent) => Unsent;

const NOTHING: Unsent = { draft: "", failed: [] };
/** By conversation, outside the page's components, because a message can fail while another one is open. */
const unsent = new Map<string, Unsent>();
const listeners = new Set<() => void>();

const read = (id: string): Unsent => unsent.get(id) ?? NOTHING;
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** What was not sent yet in one conversation, and how to change it. It is lost with the page. */
export function useUnsent(id: string): [Unsent, (change: Change) => void] {
  const now = useSyncExternalStore(listen, () => read(id), () => NOTHING);
  const change = useCallback(
    (change: Change) => {
      unsent.set(id, change(read(id)));
      listeners.forEach((listener) => listener());
    },
    [id],
  );
  return [now, change];
}
