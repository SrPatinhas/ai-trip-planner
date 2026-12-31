import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { CallState } from "../../lib/use-voice-call";
import { useMediaQuery } from "../../lib/use-media-query";

const LOOK: Record<CallState, string> = {
  idle: "from-accent to-accent-line",
  connecting: "from-accent-line to-primary",
  listening: "from-accent-line to-primary",
  working: "from-primary to-primary-strong",
  speaking: "from-primary to-info",
  muted: "from-muted to-input",
};

/** Speech rarely gets louder than this, measured from 0 to 1. */
const LOUD = 0.2;
const WAVES = [0.35, 0.7, 1.1];

/** Shows who is talking and how loud. The state is always written next to it too. */
export function Orb({ state, level, small }: { state: CallState; level: () => number; small: boolean }) {
  const orb = useRef<HTMLDivElement>(null);
  const isStill = useMediaQuery("(prefers-reduced-motion: reduce)");
  const moves = !isStill && (state === "listening" || state === "speaking");

  // The page itself doesn't render for this, because it changes with every frame.
  useEffect(() => {
    const { style } = orb.current!;
    if (!moves) return void style.setProperty("--level", "0");
    let shown = 0;
    let frame = 0;
    const draw = () => {
      shown += (Math.min(level() / LOUD, 1) - shown) * 0.25;
      style.setProperty("--level", shown.toFixed(3));
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [moves, level]);

  return (
    <div
      ref={orb}
      aria-hidden
      data-state={state}
      data-moves={moves}
      className={cn("relative grid shrink-0 place-items-center transition-[width,height]", small ? "size-24" : "size-56 max-sm:size-44")}
    >
      {WAVES.map((reach) => (
        <span
          key={reach}
          className="absolute size-[58%] rounded-full bg-accent-line/30"
          style={{ transform: `scale(calc(1.12 + var(--level, 0) * ${reach}))` }}
        />
      ))}
      <span
        className={cn("relative size-[58%] rounded-full bg-linear-to-br shadow-soft", LOOK[state])}
        style={{ transform: "scale(calc(1 + var(--level, 0) * 0.08))" }}
      />
      {(state === "working" || state === "connecting") && (
        <span className="absolute size-[72%] animate-spin rounded-full border-3 border-primary/25 border-t-primary-strong" />
      )}
    </div>
  );
}
