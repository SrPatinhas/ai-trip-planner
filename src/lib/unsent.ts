import { useCallback, useEffect, useSyncExternalStore } from "react";
import { type ChatMessage, errorOf } from "../agent/state";

export interface UnsentMessage {
  /** Stays the same when it is sent again, so that the agent takes it once. */
  id: string;
  text: string;
  listId: string | null;
}

export interface FailedMessage extends UnsentMessage {
  /** Why it was not sent, for the user. */
  problem: string;
  /** Which planner error the send followed, if any. */
  afterErrorId: string | null;
}

export interface Unsent {
  draft: string;
  failed: FailedMessage[];
}

type Change = (now: Unsent) => Unsent;
/** Resolves to why the message could not be sent, or to null. `listId` names the open list, because a choice only counts for that one. */
export type Send = (text: string, listId: string | null, id: string) => Promise<string | null>;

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
export function withoutReceived(now: Unsent, received: ReadonlySet<string>, errors: ReadonlyMap<string, string> = new Map()): Unsent {
  const failed = now.failed.filter(({ id, afterErrorId }) => !received.has(id) && (!errors.has(id) || errors.get(id) === afterErrorId));
  return failed.length < now.failed.length ? { ...now, failed } : now;
}

/** What was not sent yet in one conversation, and how to change and send it. It is lost with the page. */
export function useUnsent(id: string, onSend: Send, messages: ChatMessage[]) {
  const now = useSyncExternalStore(listen, () => read(id), () => NOTHING);
  const change = useCallback(
    (change: Change) => {
      unsent.set(id, change(read(id)));
      listeners.forEach((listener) => listener());
    },
    [id],
  );
  const { draft, failed } = now;

  useEffect(() => {
    // The agent can have a message that ended in an error, and then another try fails on the way.
    const received = messages.filter((message) => !errorOf(messages, message.id)).map((message) => message.id);
    const errors = new Map(messages.flatMap(({ id, error }) => error?.messageId ? [[error.messageId, id] as const] : []));
    if (failed.length) change((now) => withoutReceived(now, new Set(received), errors));
  }, [messages, failed, change]);

  const discard = ({ id }: Pick<UnsentMessage, "id">) => change((now) => ({ ...now, failed: now.failed.filter((message) => message.id !== id) }));
  /** Sends a message, for the first time or again. */
  const send = async (message: UnsentMessage): Promise<void> => {
    discard(message);
    const { id, text, listId } = message;
    const afterErrorId = errorOf(messages, id)?.id ?? null;
    const problem = await onSend(text, listId, id);
    if (problem !== null) change((now) => ({ ...now, failed: [...now.failed.filter((other) => other.id !== id), { id, text, listId, problem, afterErrorId }] }));
  };
  /** Sends a text. The same one that failed before keeps its ID, because the agent may have it after all. */
  const say = (text: string, listId: string | null) =>
    send(failed.find((message) => message.text === text && message.listId === listId) ?? { id: crypto.randomUUID(), text, listId });

  return { draft, failed, change, send, discard, say };
}
