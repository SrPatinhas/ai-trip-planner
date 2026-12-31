import { Plane } from "lucide-react";
import type { ReactNode } from "react";
import type { ChatMessage } from "../../agent/state";

const AgentIcon = () => (
  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
    <Plane className="size-4" />
  </span>
);

const FromAgent = ({ children }: { children: ReactNode }) => (
  <li className="flex max-w-[92%] items-start gap-3 self-start sm:max-w-[85%]">
    <AgentIcon />
    <div className="min-w-0 rounded-2xl rounded-tl-sm border bg-card px-4 py-2.5 shadow-soft wrap-anywhere">{children}</div>
  </li>
);

export const Message = ({ role, text }: Pick<ChatMessage, "role" | "text">) =>
  role === "user" ? (
    <li className="max-w-[85%] self-end rounded-2xl rounded-br-sm bg-accent px-4 py-2.5 whitespace-pre-wrap wrap-anywhere">
      <span className="sr-only">You: </span>
      {text}
    </li>
  ) : (
    <FromAgent>
      <span className="sr-only">Planner: </span>
      {text}
    </FromAgent>
  );

/** Shown while the agent works. The dots stand still for people who asked for less motion. */
export const Working = () => (
  <FromAgent>
    <span className="flex items-center gap-2.5 text-muted-foreground">
      Working on it…
      <span aria-hidden className="flex gap-1">
        {["0ms", "150ms", "300ms"].map((animationDelay) => (
          <span key={animationDelay} className="size-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay }} />
        ))}
      </span>
    </span>
  </FromAgent>
);
