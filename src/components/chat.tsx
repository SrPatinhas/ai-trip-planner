import { type ReactNode, useEffect, useRef } from "react";
import { type Searches, shownList, shownListId, type TripState, withoutWelcome } from "../agent/state";
import { quickActions } from "../lib/quick-actions";
import type { PlannerTab } from "../lib/stage";
import { type Send, useUnsent } from "../lib/unsent";
import { workingOn } from "../lib/working";
import { Composer } from "./chat/composer";
import { Messages } from "./chat/message";
import { ShownList } from "./chat/shown-list";
import { QuickActions } from "./chat/quick-actions";
import { ResearchTasks } from "./chat/research-tasks";
import { Welcome } from "./chat/welcome";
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
  /** The trip as a form, while the user fills it in. */
  form?: ReactNode;
  onForm?: () => void;
}

export function Chat({ conversationId, trip, onSend, onChoose, onSearch, onPlace, onPlanner, onView, dates, children, form, onForm }: ChatProps) {
  const { busy } = trip;
  const messages = withoutWelcome(trip.messages);
  const { draft, failed, change: changeUnsent, send, discard, say } = useUnsent(conversationId, onSend, messages);
  const scroller = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;
  const listId = shownListId(trip);
  const hasPlaces = shownList(trip) === "places";
  const working = workingOn(trip);
  const isWorking = working !== null;
  const hasForm = Boolean(form);
  const isEmpty = messages.length + failed.length === 0 && !isWorking && !hasForm && !shownList(trip);

  useEffect(() => {
    const view = scroller.current;
    if (!view || !(lastId || failed.length || isWorking || hasForm)) return;
    const fields = view.querySelector<HTMLElement>("[data-trip-form]");
    if (fields && !isWorking) {
      view.scrollTo({ top: fields.offsetTop - 12 });
      return;
    }
    // A map with cards can be higher than the chat, so start with the question and not with the buttons below.
    const question = hasPlaces && !isWorking && failed.length === 0 ? view.querySelector<HTMLElement>("ol > li:last-child") : null;
    view.scrollTo({ top: question ? question.offsetTop - 12 : view.scrollHeight });
  }, [lastId, failed.length, listId, isWorking, hasPlaces, hasForm]);

  const hadForm = useRef(hasForm);
  useEffect(() => {
    // A form appearing during this chat is an open request, even if its opener disappeared.
    if (!hadForm.current && hasForm) scroller.current?.querySelector<HTMLElement>("[data-trip-form]")?.focus({ preventScroll: true });
    // The button that closed it went with it.
    if (hadForm.current && !hasForm && document.activeElement === document.body) scroller.current?.focus({ preventScroll: true });
    hadForm.current = hasForm;
  }, [hasForm]);

  async function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    changeUnsent((now) => ({ ...now, draft: "" }));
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
          <Messages messages={messages} failed={failed} busy={busy} onRetry={send} onDiscard={discard} next={scroller} />
        </ol>
        <Working on={working}>{trip.research?.status === "searching" && <ResearchTasks research={trip.research} />}</Working>
        {isEmpty && (
          <div className="absolute inset-0 grid place-items-center overflow-y-auto p-6">
            <Welcome />
          </div>
        )}
        {form}
        <ShownList trip={trip} onChoose={onChoose} onPlanner={onPlanner} onPlace={onPlace} onView={onView} dates={dates} next={scroller} />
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
          onForm={hasForm ? undefined : onForm}
        />
      </div>
    </section>
  );
}
