import { useCallback, useEffect, useSyncExternalStore } from "react";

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
/** Resolves to false when the message could not be sent. `listId` names the open list, because a choice only counts for that one. */
export type Send = (text: string, listId: string | null, id: string) => Promise<boolean>;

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

/** What was not sent yet in one conversation, and how to change and send it. It is lost with the page. */
export function useUnsent(id: string, onSend: Send, messages: readonly { id: string }[]) {
  const now = useSyncExternalStore(listen, () => read(id), () => NOTHING);
  const change = useCallback(
    (change: Change) => {
      unsent.set(id, change(read(id)));
      listeners.forEach((listener) => listener());
    },
    [id],
  );
  const { draft, failed, returned } = now;

  useEffect(() => {
    if (failed.length || returned) change((now) => withoutReceived(now, new Set(messages.map(({ id }) => id))));
  }, [messages, failed, returned, change]);

  async function send(message: UnsentMessage): Promise<void> {
    if (await onSend(message.text, message.listId, message.id)) return;
    // The user may have typed the next one, or gone to another conversation and back.
    change((now) =>
      now.draft ? { ...now, failed: [...now.failed, message] } : { ...now, draft: message.text, returned: message },
    );
  }
  const discard = ({ id }: UnsentMessage) =>
    change((now) => ({
      failed: now.failed.filter((message) => message.id !== id),
      ...(now.returned?.id === id ? { draft: now.draft.trim() === now.returned.text ? "" : now.draft } : { draft: now.draft, returned: now.returned }),
    }));
  const retry = (message: UnsentMessage) => {
    discard(message);
    return send(message);
  };
  /** The failed message that is in the message box, until the user changes it. */
  const inBox = returned && draft.trim() === returned.text ? returned : undefined;
  /** Sends a text. The same one that failed before keeps its ID, because the agent may have it after all. */
  const say = (text: string, listId: string | null) => {
    const before = [...failed, ...(inBox ? [inBox] : [])].find((message) => message.text === text && message.listId === listId);
    return before ? retry(before) : send({ id: crypto.randomUUID(), text, listId });
  };

  return { draft, failed, inBox, change, retry, discard, say };
}
