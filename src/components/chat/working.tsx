import type { ReactNode } from "react";

/**
 * What the planner is doing, in the middle of the chat. It is no message, and it
 * is gone when the answer is there. The element itself stays, because screen
 * readers only announce what changes inside one. The dots stand still for people
 * who asked for less motion.
 */
export const Working = ({ on, children }: { on: string | null; children?: ReactNode }) => (
  <div aria-live="polite" className="mx-auto max-w-3xl px-4 text-sm text-muted-foreground sm:px-6">
    {on && (
      <div className="flex flex-col items-center gap-2 pb-5">
        <p data-working className="flex max-w-full items-center gap-2.5 text-center wrap-anywhere">
          {on}
          <span aria-hidden className="flex shrink-0 gap-1">
            {["0ms", "150ms", "300ms"].map((animationDelay) => (
              <span key={animationDelay} className="size-1.5 animate-bounce rounded-full bg-primary/70" style={{ animationDelay }} />
            ))}
          </span>
        </p>
        {children}
      </div>
    )}
  </div>
);
