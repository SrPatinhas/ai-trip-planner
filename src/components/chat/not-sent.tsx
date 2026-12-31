import type { RefObject } from "react";
import type { UnsentMessage } from "../../lib/unsent";
import { Button } from "../ui/button";

interface NotSentProps {
  messages: UnsentMessage[];
  busy: boolean;
  onRetry: (message: UnsentMessage) => Promise<void>;
  onDiscard: (message: UnsentMessage) => void;
  /** Gets the focus when a message goes away with its buttons. */
  next: RefObject<HTMLElement | null>;
}

/** Messages that failed, each with a way to send it again. */
export function NotSent({ messages, busy, onRetry, onDiscard, next }: NotSentProps) {
  return (
    <div className="grid gap-3">
      {messages.map((message) => (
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
              next.current?.focus();
              void onRetry(message);
            }}
          >
            Try again
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              next.current?.focus();
              onDiscard(message);
            }}
          >
            Discard
          </Button>
        </div>
      ))}
    </div>
  );
}
