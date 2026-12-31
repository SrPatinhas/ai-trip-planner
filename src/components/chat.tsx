import { Send } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef } from "react";
import { type ChatMessage, MAX_MESSAGE_LENGTH } from "../agent/state";
import { cn } from "@/lib/utils";
import { type UnsentMessage, useUnsent, withoutReceived } from "../lib/unsent";
import { Hint } from "./section";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface ChatProps {
  conversationId: string;
  messages: ChatMessage[];
  busy: boolean;
  /** Names the list that the user is choosing from. A choice only counts for that list. */
  listId: string | null;
  /** Resolves to false when the message could not be sent. */
  onSend: (text: string, listId: string | null, id: string) => Promise<boolean>;
  /** The voice controls, shown above the message box. */
  children?: ReactNode;
}

export function Chat({ conversationId, messages, busy, listId, onSend, children }: ChatProps) {
  const [{ draft, failed, returned }, changeUnsent] = useUnsent(conversationId);
  const list = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;

  useEffect(() => {
    if (lastId || failed.length) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lastId, failed.length]);

  useEffect(() => {
    if (failed.length || returned) changeUnsent((now) => withoutReceived(now, new Set(messages.map(({ id }) => id))));
  }, [messages, failed, returned, changeUnsent]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    changeUnsent((now) => ({ ...now, draft: "", returned: undefined }));
    await send(returned?.text === text ? returned : { id: crypto.randomUUID(), text, listId });
  }

  async function send(message: UnsentMessage) {
    if (await onSend(message.text, message.listId, message.id)) return;
    // The user may have typed the next one, or gone to another conversation and back.
    changeUnsent((now) =>
      now.draft ? { ...now, failed: [...now.failed, message] } : { ...now, draft: message.text, returned: message },
    );
  }

  const dismiss = ({ id }: UnsentMessage) =>
    changeUnsent((now) => ({ ...now, failed: now.failed.filter((message) => message.id !== id) }));

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Chat">
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain" ref={list}>
        <ol className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-5 sm:px-6" aria-live="polite">
          {messages.map(({ id, role, text }) => (
            <li
              key={id}
              className={cn(
                "max-w-[85%] rounded-xl px-4 py-2.5 wrap-anywhere",
                role === "user" ? "self-end bg-accent" : "self-start border bg-card",
              )}
            >
              <span className="sr-only">{role === "user" ? "You: " : "Planner: "}</span>
              {text}
            </li>
          ))}
          {busy && (
            <li className="self-start rounded-xl border bg-card px-4 py-2.5 text-muted-foreground">Working on it…</li>
          )}
        </ol>
        {failed.length > 0 && (
          <div className="mx-auto grid max-w-3xl gap-3 px-4 pb-5 sm:px-6">
            {failed.map((message) => (
              <div
                key={message.id}
                className="flex flex-wrap gap-2 rounded-xl border bg-card p-3"
                role="group"
                aria-label="Message not sent"
              >
                <p className="basis-full wrap-anywhere">
                  <strong>Not sent:</strong> {message.text}
                </p>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    dismiss(message);
                    void send(message);
                  }}
                >
                  Try again
                </Button>
                <Button variant="outline" onClick={() => dismiss(message)}>
                  Discard
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mx-auto grid w-full max-w-3xl gap-3 px-4 pb-4 sm:px-6">
        {children}
        <form className="flex gap-2" onSubmit={submit}>
          <label className="sr-only" htmlFor="message">
            Message
          </label>
          <Input
            id="message"
            className="h-11"
            value={draft}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder="Lisbon to Rome, 12 to 16 May, 2 people, €900"
            autoComplete="off"
            onChange={({ target }) => changeUnsent((now) => ({ ...now, draft: target.value }))}
          />
          <Button type="submit" size="lg" aria-disabled={busy || !draft.trim()}>
            <Send aria-hidden />
            Send
          </Button>
        </form>
        <Hint>Please leave out names, birth dates and contact details.</Hint>
      </div>
    </section>
  );
}
