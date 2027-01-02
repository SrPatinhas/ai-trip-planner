import { Hand, Mic, MicOff, PhoneOff, Sparkles, Volume2, VolumeX } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { type Searches, shownList, shownListId, type TripState, WELCOME, shownMessages } from "../../agent/state";
import { DAILY_LIMITS, MAX_CALL_MINUTES } from "../../domain/limits";
import { hasOwnVoice, LANGUAGES } from "../../domain/language";
import { quickActions } from "../../lib/quick-actions";
import type { PlannerTab } from "../../lib/stage";
import { type Send, useUnsent } from "../../lib/unsent";
import { workingOn } from "../../lib/working";
import { ErrorLine, errorActions, unsentActions } from "../chat/message";
import { ResearchTasks } from "../chat/research-tasks";
import { ShownList } from "../chat/shown-list";
import { QuickActions } from "../chat/quick-actions";
import type { IdeaActions } from "../chat/idea-cards";
import type { DateActions } from "../date-options";
import type { OnView } from "../list-controls";
import { Hint } from "../section";
import { Button } from "../ui/button";
import { describeCall } from "./call-bar";
import { useCall } from "./call-provider";
import { Orb } from "./orb";
import { shownLanguage, shownText, useLanguage } from "../../lib/use-language";
import { useMoney } from "../../lib/use-money";

interface VoiceModeProps {
  conversationId: string;
  trip: TripState;
  onSend: Send;
  onChoose: (list: "flights" | "stays", id: string, searchId: string | null) => Promise<string | null>;
  onSearch: (part: keyof Searches) => Promise<string | null>;
  onPlace: (field: "origin" | "destination", name: string) => Promise<string | null>;
  onPlanner: (tab: PlannerTab) => void;
  dates: DateActions;
  /** For a surprise. Without it, the page offers none. */
  ideas?: IdeaActions;
  onView: OnView;
  /** The trip as a form, while the user fills it in. */
  form?: ReactNode;
  formRequest?: number;
}

/** How many of the last messages are shown. The chat has all of them. Cards need the room on a phone. */
const LINES = 4;
const LINES_WITH_CARDS = 1;

/** Talking to the planner. Opening it starts no call, because there are only a few a day. */
export function VoiceMode({ conversationId, trip, onSend, onChoose, onSearch, onPlace, onPlanner, onView, dates, ideas, form, formRequest = 0 }: VoiceModeProps) {
  const call = useCall();
  const { pricesIn } = useMoney();
  const { failed, send, discard, say } = useUnsent(conversationId, onSend, trip.messages);
  const view = useRef<HTMLDivElement>(null);
  const hasForm = Boolean(form);
  const hadForm = useRef(hasForm);
  const lastFormRequest = useRef(formRequest);
  useEffect(() => {
    if (hasForm && (!hadForm.current || lastFormRequest.current !== formRequest)) {
      const fields = view.current?.querySelector<HTMLElement>("[data-trip-form]");
      if (fields) {
        view.current!.scrollTo({ top: fields.offsetTop - 12 });
        fields.focus({ preventScroll: true });
      }
    }
    if (hadForm.current && !hasForm && document.activeElement === document.body) view.current?.focus({ preventScroll: true });
    hadForm.current = hasForm;
    lastFormRequest.current = formRequest;
  }, [hasForm, formRequest]);
  const list = shownList(trip);
  const messages = shownMessages(trip);
  const { t, language } = useLanguage();
  const doing = workingOn(trip);
  const working = doing && t(doing);
  const actions = { busy: trip.busy, onRetry: send, onDiscard: discard, next: view };
  const unsent = failed.filter(({ id }) => !trip.messages.some((message) => message.id === id));
  const lines = messages.slice(-(list || form ? LINES_WITH_CARDS : LINES));

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Voice">
      <div
        ref={view}
        // Gets the focus when a card or an answer that was pressed goes away.
        tabIndex={-1}
        role="group"
        aria-label="Conversation"
        className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain py-5 -outline-offset-2"
      >
        <div className="mx-auto my-auto flex w-full max-w-2xl flex-col items-center gap-4 px-4 sm:px-6">
          <Orb state={call.state} level={call.level} small={Boolean(list || form)} />
          <p role="status" className="text-lg font-semibold">
            {working && !call.inCall ? working : trip.demo ? "Calls are off in demo mode" : t(describeCall(call, working))}
          </p>
          {lines.length + unsent.length === 0 && !trip.busy && !form && <p className="max-w-md text-center text-balance text-muted-foreground">{t(WELCOME)}</p>}
          {lines.length + unsent.length === 0 && !trip.busy && !form && !list && ideas && (
            <Button variant="outline" onClick={ideas.onOpen}>
              <Sparkles aria-hidden />
              {t("Discover and surprise me")}
            </Button>
          )}
          {trip.research?.status === "searching" && <ResearchTasks research={trip.research} />}
          <ol className="grid w-full gap-2 text-center" aria-live="polite" aria-label="Last messages">
            {lines.map((message, index) =>
              message.error ? (
                <ErrorLine key={message.id} className="justify-self-center" {...errorActions(message, trip.messages, failed, actions)} />
              ) : (
                <li
                  key={message.id}
                  className={cn("wrap-anywhere", index === lines.length - 1 ? "text-lg" : "text-sm text-muted-foreground")}
                >
                  <span className="font-semibold">{message.role === "user" ? "You: " : "Planner: "}</span>
                  {message.role === "user" ? shownText(message) : (
                    <span lang={shownLanguage(message)}>{pricesIn(shownText(message))}</span>
                  )}
                </li>
              ),
            )}
            {unsent.map((message) => (
              <Fragment key={message.id}>
                <li className="text-lg wrap-anywhere">
                  <span className="font-semibold">You: </span>
                  {message.text}
                </li>
                <ErrorLine className="justify-self-center" {...unsentActions(message, actions)} />
              </Fragment>
            ))}
          </ol>
          {call.hearing && <p className="text-center text-muted-foreground italic">{call.hearing}</p>}
        </div>
        {form && <div className="pt-4">{form}</div>}
        {list && (
          <div className="pt-4">
            <ShownList trip={trip} onChoose={onChoose} onPlanner={onPlanner} onPlace={onPlace} onView={onView} dates={dates} ideas={ideas} next={view} />
          </div>
        )}
      </div>
      <div className="mx-auto grid w-full max-w-3xl justify-items-center gap-3 px-4 pt-1 pb-4 sm:px-6">
        <QuickActions
          actions={quickActions(trip)}
          busy={trip.busy}
          onSay={(text) => say(text, shownListId(trip))}
          onSearch={onSearch}
          onPlace={onPlace}
          onPlanner={onPlanner}
          next={view}
        />
        {call.error && (
          <p className="text-destructive" role="alert">
            {call.error}
          </p>
        )}
        {trip.demo ? (
          <Hint>Voice calls need Workers AI. Use the chat to try the demo.</Hint>
        ) : (
          <>
            <Controls />
            <Hint className="text-center">
              In <span lang={language}>{LANGUAGES[language]}</span>, up to {MAX_CALL_MINUTES} minutes and {DAILY_LIMITS.calls.browser} calls a
              day. Bookings still need a tap.{!hasOwnVoice(language) && " Your browser reads the answers aloud if it has a voice for this language."}
            </Hint>
          </>
        )}
      </div>
    </section>
  );
}

function Controls() {
  const { state, inCall, active, isMuted, hasSound, start, end, toggleMute, toggleSound, interrupt } = useCall();
  const { t } = useLanguage();
  const isSpeaking = state === "speaking";
  return (
    <div role="group" aria-label="Call" className="flex flex-wrap items-center justify-center gap-2">
      {/* One button for both, so that it keeps the focus. */}
      <Button size="lg" onClick={inCall ? end : start}>
        {inCall ? <PhoneOff aria-hidden /> : <Mic aria-hidden />}
        {t(inCall ? "End call" : "Start a call")}
      </Button>
      {active && (
        <>
          <Button size="lg" variant="outline" aria-pressed={isMuted} onClick={toggleMute}>
            {isMuted ? <MicOff aria-hidden /> : <Mic aria-hidden />}
            {t(isMuted ? "Unmute" : "Mute")}
          </Button>
          <Button size="lg" variant="outline" aria-disabled={!isSpeaking} onClick={() => isSpeaking && interrupt()}>
            <Hand aria-hidden />
            {t("Interrupt")}
          </Button>
          <Button size="lg" variant="outline" aria-pressed={!hasSound} onClick={toggleSound}>
            {hasSound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
            {t(hasSound ? "Sound off" : "Sound on")}
          </Button>
        </>
      )}
    </div>
  );
}
