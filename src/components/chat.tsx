import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type ChatMessage, MAX_MESSAGE_LENGTH } from "../agent/state";

interface ChatProps {
  messages: ChatMessage[];
  busy: boolean;
  /** Names the list that the user is choosing from. A choice only counts for that list. */
  listId: string | null;
  /** Resolves to false when the message could not be sent. */
  onSend: (text: string, listId: string | null, id: string) => Promise<boolean>;
  /** The voice controls, shown above the message box. */
  children?: ReactNode;
}

interface Message {
  /** Stays the same when it is sent again, so that the agent takes it once. */
  id: string;
  text: string;
  listId: string | null;
}

export function Chat({ messages, busy, listId, onSend, children }: ChatProps) {
  const [draft, setDraft] = useState("");
  /** Messages that failed while the user was already typing the next one. */
  const [failed, setFailed] = useState<Message[]>([]);
  /** A failed message that went back to the message box. */
  const returned = useRef<Message>(undefined);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const list = useRef<HTMLOListElement>(null);
  const lastId = messages.at(-1)?.id;

  useEffect(() => {
    if (lastId) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lastId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    await send(returned.current?.text === text ? returned.current : { id: crypto.randomUUID(), text, listId });
  }

  async function send(message: Message) {
    returned.current = undefined;
    if (await onSend(message.text, message.listId, message.id)) return;
    if (latestDraft.current) return setFailed((others) => [...others, message]);
    returned.current = message;
    setDraft(message.text);
  }

  const dismiss = (index: number) => setFailed((all) => all.filter((_message, at) => at !== index));

  return (
    <section className="chat" aria-label="Chat">
      <ol className="messages" ref={list} aria-live="polite">
        {messages.map((message) => (
          <li key={message.id} className={message.role}>
            <span className="visually-hidden">
              {message.role === "user" ? "You: " : "Planner: "}
            </span>
            {message.text}
          </li>
        ))}
        {busy && <li className="assistant pending">Working on it…</li>}
      </ol>
      {failed.map((message, index) => (
        <div key={index} className="failed" role="group" aria-label="Message not sent">
          <p>
            <strong>Not sent:</strong> {message.text}
          </p>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => {
              dismiss(index);
              void send(message);
            }}
          >
            Try again
          </button>
          <button type="button" className="quiet" onClick={() => dismiss(index)}>
            Discard
          </button>
        </div>
      ))}
      {children}
      <form className="composer" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="message">
          Message
        </label>
        <input
          id="message"
          value={draft}
          maxLength={MAX_MESSAGE_LENGTH}
          placeholder="Lisbon to Rome, 12 to 16 May, 2 people, €900"
          autoComplete="off"
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" aria-disabled={busy || !draft.trim()}>
          Send
        </button>
      </form>
      <small className="hint">Please leave out names, birth dates and contact details.</small>
    </section>
  );
}
