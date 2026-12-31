import { MessageSquareText, PanelLeftClose, PanelLeftOpen, Plane } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";

interface SidebarProps {
  expanded: boolean;
  /** Left out in the drawer of a small screen, which has its own close button. */
  onToggle?: () => void;
  trip: { title: string; subtitle: string };
}

export const Logo = () => (
  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
    <Plane aria-hidden className="size-5" />
  </span>
);

/** The app's name and the open conversation. Collapsed, it is a narrow bar of icons. */
export function Sidebar({ expanded, onToggle, trip }: SidebarProps) {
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
      <nav aria-label="Conversations" className={cn(expanded && "grid gap-2")}>
        {expanded && <h2 className="text-sm font-semibold">Your trip</h2>}
        <div
          aria-current="page"
          title={expanded ? undefined : trip.title}
          className={cn("flex items-center gap-3 rounded-lg bg-accent", expanded ? "p-3" : "size-11 justify-center")}
        >
          <MessageSquareText aria-hidden className="size-5 shrink-0" />
          {expanded ? (
            <span className="grid min-w-0">
              <span className="truncate font-medium">{trip.title}</span>
              <span className="truncate text-[0.8125rem] text-muted-foreground">{trip.subtitle}</span>
            </span>
          ) : (
            <span className="sr-only">{trip.title}</span>
          )}
        </div>
      </nav>
    </div>
  );
}
