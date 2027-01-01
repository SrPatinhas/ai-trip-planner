import { CircleAlert, Plane } from "lucide-react";
import type { RefObject } from "react";
import { cn } from "@/lib/utils";
import { type ChatMessage, errorOf } from "../../agent/state";
import type { FailedMessage, UnsentMessage } from "../../lib/unsent";
import { Button } from "../ui/button";
import { CopyButton } from "./copy-button";
import { shownLanguage, shownText, useLanguage } from "../../lib/use-language";
import { useMoney } from "../../lib/use-money";

const AgentIcon = () => (
  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
    <Plane className="size-4" />
  </span>
);

const FromAgent = ({ text, lang }: { text: string; lang?: string }) => (
  <li className="group/message flex max-w-[92%] items-start gap-3 self-start sm:max-w-[85%]">
    <AgentIcon />
    <div className="min-w-0 rounded-2xl rounded-tl-sm border bg-card px-4 py-2.5 shadow-soft wrap-anywhere">
      <span className="sr-only">Planner: </span>
      <span lang={lang}>{text}</span>
    </div>
    <CopyButton text={text} className="-ml-2" />
  </li>
);

/** A message of the user. One that got no answer looks like it, and the reason is below. */
const FromUser = ({ text, hasFailed }: { text: string; hasFailed: boolean }) => (
  <li className={cn("group/message flex max-w-[92%] items-start self-end sm:max-w-[85%]", hasFailed ? "gap-3" : "gap-1")}>
    <CopyButton text={text} />
    <div
      className={cn(
        "relative min-w-0 rounded-2xl rounded-br-sm px-4 py-2.5 whitespace-pre-wrap wrap-anywhere",
        hasFailed ? "border border-destructive bg-destructive-soft" : "bg-accent",
      )}
    >
      {hasFailed && (
        <span aria-hidden className="absolute -top-2 -left-2 grid size-6 place-items-center rounded-full bg-destructive text-card">
          <CircleAlert className="size-4" />
        </span>
      )}
      <span className="sr-only">{hasFailed ? "You, without an answer: " : "You: "}</span>
      {text}
    </div>
  </li>
);

interface MessagesProps {
  messages: ChatMessage[];
  /** Messages that the agent doesn't have. */
  failed: FailedMessage[];
  busy: boolean;
  onRetry: (message: UnsentMessage) => Promise<void>;
  onDiscard: (message: UnsentMessage) => void;
  /** Gets the focus when a message goes away with its buttons. */
  next: RefObject<HTMLElement | null>;
}

/** The conversation, with what was not sent at the end. */
export function Messages({ messages, failed, ...actions }: MessagesProps) {
  const { pricesIn } = useMoney();
  const known = new Set(messages.map(({ id }) => id));
  return (
    <>
      {messages.map((message) =>
        message.error ? (
          <ErrorLine key={message.id} className="self-center" {...errorActions(message, messages, failed, actions)} />
        ) : message.role === "user" ? (
          <FromUser key={message.id} text={shownText(message)} hasFailed={errorOf(messages, message.id) !== null} />
        ) : (
          <FromAgent key={message.id} text={pricesIn(shownText(message))} lang={shownLanguage(message)} />
        ),
      )}
      {failed
        .filter(({ id }) => !known.has(id))
        .flatMap((message) => [
          <FromUser key={message.id} text={message.text} hasFailed />,
          <ErrorLine key={`${message.id} error`} className="self-center" {...unsentActions(message, actions)} />,
        ])}
    </>
  );
}

type Actions = Pick<MessagesProps, "busy" | "onRetry" | "onDiscard" | "next">;

/** What an error in the conversation says and can do. */
export function errorActions({ text, local, localLanguage, error }: ChatMessage, messages: ChatMessage[], failed: FailedMessage[], { busy, onRetry, next }: Actions): ErrorLineProps {
  const about = messages.find(({ id }) => id === error?.messageId);
  // Another try can fail on the way, and then that is the latest reason.
  const latest = failed.find(({ id }) => id === about?.id);
  return { text: latest?.problem ?? local ?? text, lang: latest ? undefined : localLanguage, busy, next, onRetry: about && (() => onRetry({ id: about.id, text: shownText(about), listId: error!.seen })) };
}

export const unsentActions = (message: FailedMessage, { busy, onRetry, onDiscard, next }: Actions): ErrorLineProps => ({
  text: message.problem,
  busy,
  next,
  onRetry: () => onRetry(message),
  onDiscard: () => onDiscard(message),
});

interface ErrorLineProps {
  text: string;
  lang?: string;
  busy: boolean;
  next: RefObject<HTMLElement | null>;
  onRetry?: () => Promise<void>;
  onDiscard?: () => void;
  className?: string;
}

/** Why there is no answer, in the middle of the chat like what the planner is doing. */
export function ErrorLine({ text, lang, busy, next, onRetry, onDiscard, className }: ErrorLineProps) {
  const { t } = useLanguage();
  const leave = (action: () => unknown) => () => {
    next.current?.focus();
    void action();
  };
  return (
    <li data-error className={cn("flex max-w-lg flex-col items-center gap-2 text-center text-sm", className)}>
      <p className="wrap-anywhere text-destructive">
        <span className="sr-only">Error: </span>
        <span lang={lang}>{lang ? text : t(text)}</span>
      </p>
      {(onRetry || onDiscard) && (
        <span className="flex flex-wrap justify-center gap-2">
          {onRetry && (
            <Button variant="outline" aria-disabled={busy} onClick={leave(() => !busy && onRetry())}>
              {t("Try again")}
            </Button>
          )}
          {onDiscard && (
            <Button variant="ghost" onClick={leave(onDiscard)}>
              {t("Discard")}
            </Button>
          )}
        </span>
      )}
    </li>
  );
}
