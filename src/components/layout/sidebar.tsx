import { MessageSquareText, PanelLeftClose, PanelLeftOpen, Plane, Plus, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDateRange } from "../../domain/format";
import { type Conversation, MAX_CONVERSATIONS } from "../../lib/browser-id";
import { Flag } from "../flag";
import { Hint } from "../section";
import { Button } from "../ui/button";

export interface SidebarContent {
  conversations: Conversation[];
  openId: string;
  /** What the user wants to be called, or an empty text. */
  name: string;
  /** Both are left out when the open conversation isn't saved, because leaving would lose it. */
  onOpen?: (id: string) => void;
  onStart?: () => void;
  onSettings: () => void;
}

interface SidebarProps extends SidebarContent {
  expanded: boolean;
  /** Left out in the drawer of a small screen, which has its own close button. */
  onToggle?: () => void;
}

type Summary = Pick<Conversation, "destination" | "departOn" | "returnOn">;

export const tripTitle = ({ destination }: Pick<Summary, "destination">): string => destination ?? "New trip";

export const tripDates = ({ departOn, returnOn }: Pick<Summary, "departOn" | "returnOn">): string | null =>
  departOn && returnOn ? formatDateRange(departOn, returnOn) : null;

export const Logo = () => (
  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
    <Plane aria-hidden className="size-5" />
  </span>
);

/** The app's name and the conversations. Collapsed, it is a narrow bar of icons. */
export function Sidebar({ expanded, onToggle, conversations, openId, name, onOpen, onStart, onSettings }: SidebarProps) {
  const isFull = conversations.length >= MAX_CONVERSATIONS && !conversations.some(({ usedAt }) => usedAt === null);
  // Collapsed, the icons would all look the same, so only the open one is shown.
  const listed = expanded ? conversations : conversations.filter(({ id }) => id === openId);
  return (
    <div className={cn("flex h-full flex-col gap-5 py-4", expanded ? "px-4" : "items-center px-2")}>
      <div className={cn("flex items-center gap-3", !expanded && "flex-col")}>
        <Logo />
        {expanded && <span className="flex-1 text-lg font-semibold">TravelAgent AI</span>}
        {onToggle && (
          <Button
            variant="ghost"
            size="icon"
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse the sidebar" : "Expand the sidebar"}
            className="aria-expanded:bg-transparent"
            onClick={onToggle}
          >
            {expanded ? <PanelLeftClose /> : <PanelLeftOpen />}
          </Button>
        )}
      </div>
      {onStart && (
        <div className={cn(expanded && "grid gap-1.5")}>
          <Button size={expanded ? "lg" : "icon-lg"} aria-disabled={isFull} onClick={() => !isFull && onStart()}>
            <Plus aria-hidden />
            <span className={cn(!expanded && "sr-only")}>New chat</span>
          </Button>
          {isFull && expanded && <Hint>You have {MAX_CONVERSATIONS} trips. Delete one to start another.</Hint>}
        </div>
      )}
      <nav aria-label="Conversations" className={cn("relative min-h-0 flex-1 overflow-y-auto", expanded && "-mx-1 px-1")}>
        {expanded && <h2 className="pb-2 text-sm font-semibold">Your trips</h2>}
        {expanded && !onOpen && conversations.some(({ id }) => id !== openId) && (
          <Hint className="block pb-2">The open trip isn't saved. Delete it before you open another one.</Hint>
        )}
        <ul className="grid gap-1">
          {listed.map((conversation) => {
            const isOpen = conversation.id === openId;
            const title = tripTitle(conversation);
            return (
              <li key={conversation.id}>
                <button
                  type="button"
                  aria-current={isOpen ? "page" : undefined}
                  title={expanded ? undefined : title}
                  aria-disabled={!isOpen && !onOpen}
                  onClick={() => !isOpen && onOpen?.(conversation.id)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg text-left",
                    isOpen ? "bg-accent" : onOpen ? "hover:bg-muted" : "cursor-not-allowed",
                    expanded ? "w-full p-3" : "size-11 justify-center",
                  )}
                >
                  <Flag
                    country={conversation.country}
                    fallback={<MessageSquareText aria-hidden className="size-5 shrink-0" />}
                  />
                  <span className={cn(expanded ? "grid min-w-0" : "sr-only")}>
                    <span className="truncate font-medium">{title}</span>
                    <span className="truncate text-[0.8125rem] text-muted-foreground">
                      {tripDates(conversation) ?? "No dates yet"}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className={cn("flex items-center gap-2 border-t pt-3", expanded ? "justify-between" : "flex-col")}>
        {expanded && name.trim() && <span className="min-w-0 truncate font-medium">{name.trim()}</span>}
        <Button variant="ghost" size={expanded ? "default" : "icon"} onClick={onSettings}>
          <Settings aria-hidden />
          <span className={cn(!expanded && "sr-only")}>Settings</span>
        </Button>
      </div>
    </div>
  );
}
