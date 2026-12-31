import { type ReactNode, useEffect, useRef } from "react";
import { openList, type Searches, type TripState } from "../agent/state";
import { quickActions } from "../lib/quick-actions";
import type { PlannerTab } from "../lib/stage";
import { type UnsentMessage, useUnsent, withoutReceived } from "../lib/unsent";
import { Composer } from "./chat/composer";
import { Message, Working } from "./chat/message";
import { OptionCards } from "./chat/option-cards";
import { QuickActions } from "./chat/quick-actions";
import { Button } from "./ui/button";

interface ChatProps {
  conversationId: string;
  trip: TripState;
  /** Resolves to false when the message could not be sent. `listId` names the open list, because a choice only counts for that one. */
  onSend: (text: string, listId: string | null, id: string) => Promise<boolean>;
  /** Both resolve to why nothing was done, or to null. */
  onChoose: (list: "flights" | "stays", id: string, searchId: string | null) => Promise<string | null>;
  onSearch: (part: keyof Searches) => Promise<string | null>;
  /** Opens a tab of the trip planner. */
  onPlanner: (tab: PlannerTab) => void;
  /** The voice controls, shown above the message box. */
  children?: ReactNode;
}

export function Chat({ conversationId, trip, onSend, onChoose, onSearch, onPlanner, children }: ChatProps) {
  const { messages, busy } = trip;
  const [{ draft, failed, returned }, changeUnsent] = useUnsent(conversationId);
  const scroller = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;
  const list = openList(trip);
  const listId = list && trip[list].searchId;

  useEffect(() => {
    if (lastId || failed.length) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [lastId, failed.length, listId]);

  useEffect(() => {
    if (failed.length || returned) changeUnsent((now) => withoutReceived(now, new Set(messages.map(({ id }) => id))));
  }, [messages, failed, returned, changeUnsent]);

  async function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    changeUnsent((now) => ({ ...now, draft: "", returned: undefined }));
    await send(returned?.text === text ? returned : newMessage(text));
  }

  const newMessage = (text: string): UnsentMessage => ({ id: crypto.randomUUID(), text, listId });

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
      <div
        ref={scroller}
        // Gets the focus when a button in the chat goes away. The message box would open the keyboard of a phone.
        tabIndex={-1}
        role="group"
        aria-label="Messages"
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain -outline-offset-2"
      >
        <ol className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5 sm:px-6" aria-live="polite">
          {messages.map(({ id, role, text }) => (
            <Message key={id} role={role} text={text} />
          ))}
          {busy && <Working />}
        </ol>
        {list && <OptionCards trip={trip} list={list} onChoose={onChoose} onDetails={() => onPlanner(list)} next={scroller} />}
        {failed.length > 0 && (
          <div className="mx-auto grid max-w-3xl gap-3 px-4 pb-5 sm:px-6">
            {failed.map((message) => (
              <div
                key={message.id}
                className="flex flex-wrap gap-2 rounded-xl border bg-card p-3"
                role="group"
                aria-label="Message not sent"
              >
                <p className="basis-full whitespace-pre-wrap wrap-anywhere">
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
      <div className="mx-auto grid w-full max-w-3xl gap-3 px-4 pt-1 pb-4 sm:px-6">
        <QuickActions
          actions={quickActions(trip)}
          busy={busy}
          onSay={(text) => send(newMessage(text))}
          onSearch={onSearch}
          onPlanner={onPlanner}
          next={scroller}
        />
        {children}
        <Composer
          draft={draft}
          busy={busy}
          onDraft={(text) => changeUnsent((now) => ({ ...now, draft: text }))}
          onSubmit={submit}
        />
      </div>
    </section>
  );
}
