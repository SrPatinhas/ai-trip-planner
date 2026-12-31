import { useCallback, useSyncExternalStore } from "react";

export interface UnsentMessage {
  /** Stays the same when it is sent again, so that the agent takes it once. */
  id: string;
  text: string;
  listId: string | null;
}

export interface Unsent {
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

/**
 * Takes out what the agent has after all. A request can fail after the agent
 * stored its message, for example when the user opens another conversation.
 */
export function withoutReceived(now: Unsent, received: ReadonlySet<string>): Unsent {
  const failed = now.failed.filter(({ id }) => !received.has(id));
  const { returned } = now;
  if (!returned || !received.has(returned.id)) return failed.length < now.failed.length ? { ...now, failed } : now;
  // A text that the user has changed since is a new message.
  return { failed, draft: now.draft.trim() === returned.text ? "" : now.draft };
}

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
