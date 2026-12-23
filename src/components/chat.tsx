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
    if (!(await onSend(text))) setDraft(text);
  }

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
    </section>
  );
}
