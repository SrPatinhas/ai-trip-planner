import { AudioLines, MessageSquareText } from "lucide-react";
import { cn } from "@/lib/utils";

export type Mode = "chat" | "voice";

const MODES = [
  { mode: "chat", label: "Chat", Icon: MessageSquareText },
  { mode: "voice", label: "Voice", Icon: AudioLines },
] as const;

/** Changes how the user talks to the planner. A call that runs goes on in both. */
export const ModeSwitch = ({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) => (
  <div role="group" aria-label="Talk to the planner by" className="flex rounded-lg border bg-secondary p-0.5">
    {MODES.map(({ mode: value, label, Icon }) => (
      <button
        key={value}
        type="button"
        aria-pressed={mode === value}
        onClick={() => onMode(value)}
        className={cn(
          "flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium sm:px-3",
          mode === value ? "bg-primary text-primary-foreground" : "hover:bg-muted",
        )}
      >
        <Icon aria-hidden className="size-4" />
        <span className="max-sm:sr-only">{label}</span>
      </button>
    ))}
  </div>
);
