import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type ChatMessage, MAX_MESSAGE_LENGTH } from "../agent/state";

interface ChatProps {
  messages: ChatMessage[];
  busy: boolean;
  /** Resolves to false when the message could not be sent. */
  onSend: (text: string) => Promise<boolean>;
  /** The voice controls, shown above the message box. */
  children?: ReactNode;
}

export function Chat({ messages, busy, onSend, children }: ChatProps) {
  const [draft, setDraft] = useState("");
  /** Messages that failed while the user was already typing the next one. */
  const [failed, setFailed] = useState<string[]>([]);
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
    await send(text);
  }

  async function send(text: string) {
    if (await onSend(text)) return;
    if (latestDraft.current) setFailed((others) => [...others, text]);
    else setDraft(text);
  }

  const dismiss = (index: number) => setFailed((all) => all.filter((_text, at) => at !== index));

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
      {failed.map((text, index) => (
        <div key={index} className="failed" role="group" aria-label="Message not sent">
          <p>
            <strong>Not sent:</strong> {text}
          </p>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => {
              dismiss(index);
              void send(text);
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
        <button type="submit" disabled={busy || !draft.trim()}>
          Send
        </button>
      </form>
      <small className="hint">Please leave out names, birth dates and contact details.</small>
    </section>
  );
}
