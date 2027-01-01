import { type ReactNode, useEffect, useRef } from "react";
import { type Searches, shownListId, type TripState } from "../agent/state";
import { quickActions } from "../lib/quick-actions";
import type { PlannerTab } from "../lib/stage";
import { type Send, useUnsent } from "../lib/unsent";
import { workingOn } from "../lib/working";
import { Composer } from "./chat/composer";
import { Message } from "./chat/message";
import { NotSent } from "./chat/not-sent";
import { ShownList } from "./chat/shown-list";
import { QuickActions } from "./chat/quick-actions";
import { ResearchTasks } from "./chat/research-tasks";
import { Working } from "./chat/working";
import type { DateActions } from "./date-options";
import type { OnView } from "./list-controls";

interface ChatProps {
  conversationId: string;
  trip: TripState;
  onSend: Send;
  /** Both resolve to why nothing was done, or to null. */
  onChoose: (list: "flights" | "stays", id: string, searchId: string | null) => Promise<string | null>;
  onSearch: (part: keyof Searches) => Promise<string | null>;
  onPlace: (field: "origin" | "destination", name: string) => Promise<string | null>;
  dates: DateActions;
  onView: OnView;
  /** Opens a tab of the trip planner. */
  onPlanner: (tab: PlannerTab) => void;
  /** The call that runs, shown above the message box. */
  children?: ReactNode;
}

export function Chat({ conversationId, trip, onSend, onChoose, onSearch, onPlace, onPlanner, onView, dates, children }: ChatProps) {
  const { messages, busy } = trip;
  const { draft, failed, inBox, change: changeUnsent, retry, discard, say } = useUnsent(conversationId, onSend, messages);
  const scroller = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;
  const listId = shownListId(trip);
  const working = workingOn(trip);
  const isWorking = working !== null;

  useEffect(() => {
    if (lastId || failed.length || isWorking) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [lastId, failed.length, listId, isWorking]);

  async function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    if (inBox) return retry(inBox);
    changeUnsent((now) => ({ ...now, draft: "", returned: undefined }));
    await say(text, listId);
  }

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
        </ol>
        <Working on={working}>{trip.research?.status === "searching" && <ResearchTasks research={trip.research} />}</Working>
        <ShownList trip={trip} onChoose={onChoose} onPlanner={onPlanner} onView={onView} dates={dates} next={scroller} />
        {failed.length > 0 && (
          <div className="mx-auto max-w-3xl px-4 pb-5 sm:px-6">
            <NotSent messages={failed} busy={busy} onRetry={retry} onDiscard={discard} next={scroller} />
          </div>
        )}
      </div>
      <div className="mx-auto grid w-full max-w-3xl gap-3 px-4 pt-1 pb-4 sm:px-6">
        <QuickActions
          actions={quickActions(trip)}
          busy={busy}
          onSay={(text) => say(text, listId)}
          onSearch={onSearch}
          onPlace={onPlace}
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
