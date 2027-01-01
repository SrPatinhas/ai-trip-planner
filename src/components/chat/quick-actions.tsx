import { ArrowRight } from "lucide-react";
import type { RefObject } from "react";
import type { Searches } from "../../agent/state";
import type { QuickAction } from "../../lib/quick-actions";
import { useLanguage } from "../../lib/use-language";
import type { PlannerTab } from "../../lib/stage";
import { ActionButton } from "../action-button";
import { Button } from "../ui/button";

interface QuickActionsProps {
  actions: QuickAction[];
  busy: boolean;
  onSay: (text: string) => Promise<void>;
  /** Resolves to why nothing was done, or to null. */
  onSearch: (part: keyof Searches) => Promise<string | null>;
  /** Says which city was meant. Resolves to why nothing was done, or to null. */
  onPlace: (field: "origin" | "destination", name: string) => Promise<string | null>;
  onPlanner: (tab: PlannerTab) => void;
  /** Gets the focus once an action takes its button away. */
  next: RefObject<HTMLElement | null>;
}

/** Answers and next steps for one tap, above the message box. */
export function QuickActions({ actions, busy, onSay, onSearch, onPlace, onPlanner, next }: QuickActionsProps) {
  const { t } = useLanguage();
  if (actions.length === 0) return null;
  return (
    <div role="group" aria-label="Quick actions" className="flex flex-wrap items-center gap-2">
      {actions.map((action) =>
        action.kind === "planner" ? (
          <Button key={action.label} size="lg" onClick={() => onPlanner(action.tab)}>
            {t(action.label)}
            <ArrowRight aria-hidden />
          </Button>
        ) : (
          <ActionButton
            key={action.label}
            quiet
            blocked={busy}
            next={next}
            onAction={async () => {
              if (action.kind === "search") return onSearch(action.part);
              if (action.kind === "place") return onPlace(action.field, action.name);
              await onSay(t(action.text));
              return null;
            }}
          >
            {action.kind === "place" ? action.label : t(action.label)}
          </ActionButton>
        ),
      )}
    </div>
  );
}
