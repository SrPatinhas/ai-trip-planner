import { Send } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type ChatMessage, MAX_MESSAGE_LENGTH } from "../agent/state";
import { cn } from "@/lib/utils";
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

interface Message {
  /** Stays the same when it is sent again, so that the agent takes it once. */
  id: string;
  text: string;
  listId: string | null;
}

interface Unsent {
  draft: string;
  failed: Message[];
}

/** What was not sent yet in each conversation, kept while another one is open. */
const unsent = new Map<string, Unsent>();

export function Chat({ conversationId, messages, busy, listId, onSend, children }: ChatProps) {
  const [draft, setDraft] = useState(() => unsent.get(conversationId)?.draft ?? "");
  /** Messages that failed while the user was already typing the next one. */
  const [failed, setFailed] = useState<Message[]>(() => unsent.get(conversationId)?.failed ?? []);
  /** A failed message that went back to the message box. */
  const returned = useRef<Message>(undefined);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const list = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;

  useEffect(() => {
    if (lastId || failed.length) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lastId, failed.length]);

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  useEffect(() => void unsent.set(conversationId, { draft, failed }), [conversationId, draft, failed]);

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
    if (!open.current) {
      // The user went to another conversation in the meantime.
      const { draft = "", failed = [] } = unsent.get(conversationId) ?? {};
      return void unsent.set(conversationId, { draft, failed: [...failed, message] });
    }
    if (latestDraft.current) return setFailed((others) => [...others, message]);
    returned.current = message;
    setDraft(message.text);
  }

  const dismiss = (index: number) => setFailed((all) => all.filter((_message, at) => at !== index));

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
            {failed.map((message, index) => (
              <div
                key={index}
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
                    dismiss(index);
                    void send(message);
                  }}
                >
                  Try again
                </Button>
                <Button variant="outline" onClick={() => dismiss(index)}>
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
            onChange={(event) => setDraft(event.target.value)}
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
