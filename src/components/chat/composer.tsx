import { Send } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useId } from "react";
import { MAX_MESSAGE_LENGTH } from "../../agent/state";
import { Hint } from "../section";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

interface ComposerProps {
  draft: string;
  busy: boolean;
  onDraft: (draft: string) => void;
  onSubmit: () => void;
}

/** The message box. It grows with its text, up to a limit. */
export function Composer({ draft, busy, onDraft, onSubmit }: ComposerProps) {
  const id = useId();
  const hint = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  function press(event: KeyboardEvent) {
    // Enter also ends a word in some languages, and must not send it then.
    // Safari has already ended the word by now, so only its old key code tells.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    submit(event);
  }

  return (
    <>
      <form className="flex items-end gap-2" onSubmit={submit}>
        <label className="sr-only" htmlFor={id}>
          Message
        </label>
        <Textarea
          id={id}
          rows={1}
          className="max-h-40 min-h-11 py-2.5"
          value={draft}
          maxLength={MAX_MESSAGE_LENGTH}
          placeholder="Lisbon to Rome, 12 to 16 May, 2 people, €900"
          autoComplete="off"
          enterKeyHint="send"
          aria-describedby={hint}
          onKeyDown={press}
          onChange={({ target }) => onDraft(target.value)}
        />
        <Button type="submit" size="lg" aria-disabled={busy || !draft.trim()}>
          <Send aria-hidden />
          Send
        </Button>
      </form>
      <Hint id={hint}>Please leave out names, birth dates and contact details.</Hint>
    </>
  );
}
