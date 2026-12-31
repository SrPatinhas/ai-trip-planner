import { type ReactNode, type RefObject, useCallback, useRef, useState } from "react";
import { Button } from "./ui/button";

interface ActionButtonProps {
  /** True while the action can't be used. */
  blocked?: boolean;
  /** Resolves to why nothing was done, or to null. */
  onAction: () => Promise<string | null>;
  /** Gets the focus when the button had it and disappears. */
  next?: RefObject<HTMLElement | null>;
  /** For everything that is not the main action. */
  quiet?: boolean;
  label?: string;
  children: ReactNode;
}

/**
 * A button that waits for the agent. It ignores a second press, says next to
 * itself why something was not done, and never loses the keyboard focus: a
 * button with `disabled` would drop it each time the planner is busy.
 */
export function ActionButton({ blocked = false, onAction, next, quiet = false, label, children }: ActionButtonProps) {
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);
  const attach = useCallback(
    (node: HTMLButtonElement | null) => {
      if (!node) return;
      return () => {
        if (document.activeElement === node) queueMicrotask(() => next?.current?.focus());
      };
    },
    [next],
  );

  async function press() {
    if (blocked || running.current) return;
    running.current = true;
    setPending(true);
    setProblem(null);
    try {
      setProblem(await onAction());
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <Button
        ref={attach}
        variant={quiet ? "outline" : "default"}
        aria-label={label}
        aria-disabled={blocked || pending}
        aria-busy={pending}
        onClick={press}
      >
        {children}
      </Button>
      {problem && (
        <small className="text-destructive" role="alert">
          {problem}
        </small>
      )}
    </>
  );
}
