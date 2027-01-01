import { BedDouble, Check, Ellipsis, MessageSquareText, PanelLeftClose, PanelLeftOpen, PencilLine, Pin, PinOff, Plane, Plus, Settings, Ticket, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatDateRange } from "../../domain/format";
import { type Conversation, MAX_CONVERSATIONS, type TripMarks } from "../../lib/browser-id";
import { Flag } from "../flag";
import { Hint } from "../section";
import { Button } from "../ui/button";
import { ContextMenu, ContextMenuTrigger, Menu, MenuContent, MenuGroup, MenuItem, MenuLabel, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";

export interface SidebarContent {
  conversations: Conversation[];
  openId: string;
  /** What the user wants to be called, or an empty text. */
  name: string;
  /** Both are left out when the open conversation isn't saved, because leaving would lose it. */
  onOpen?: (id: string) => void;
  onStart?: () => void;
  onPin?: (id: string, pinned: boolean) => void;
  onRename?: (id: string) => void;
  onDelete?: (id: string) => void;
  onSettings: () => void;
}

interface SidebarProps extends SidebarContent {
  expanded: boolean;
  /** Left out in the drawer of a small screen, which has its own close button. */
  onToggle?: () => void;
}

type Summary = Pick<Conversation, "destination" | "departOn" | "returnOn">;

/** The name of a trip that the user gave none. */
export const autoTitle = ({ destination }: Pick<Summary, "destination">): string => destination ?? "New trip";
export const tripTitle = ({ name, destination }: Pick<Conversation, "name" | "destination">): string => name ?? autoTitle({ destination });

export const tripDates = ({ departOn, returnOn }: Pick<Summary, "departOn" | "returnOn">): string | null =>
  departOn && returnOn ? formatDateRange(departOn, returnOn) : null;

export const Logo = () => (
  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
    <Plane aria-hidden className="size-5" />
  </span>
);

/** The app's name and the conversations. Collapsed, it is a narrow bar of icons. */
export function Sidebar({ expanded, onToggle, conversations, openId, name, onOpen, onStart, onPin, onRename, onDelete, onSettings }: SidebarProps) {
  const isFull = conversations.length >= MAX_CONVERSATIONS && !conversations.some(({ usedAt }) => usedAt === null);
  // One that nobody has used yet is no trip. It appears with its first message.
  const used = conversations.filter(({ usedAt }) => usedAt !== null);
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
        {expanded && used.length === 0 && <Hint className="block">A trip appears here with your first message.</Hint>}
        {expanded && !onOpen && used.some(({ id }) => id !== openId) && (
          <Hint className="block pb-2">The open trip isn't saved. Delete it before you open another one.</Hint>
        )}
        <TooltipProvider>
          <ul className={cn("grid gap-1", !expanded && "justify-items-center")}>
            {used.map((conversation) => (
              <Trip
                key={conversation.id}
                conversation={conversation}
                expanded={expanded}
                isOpen={conversation.id === openId}
                onOpen={onOpen}
                onPin={onPin}
                onRename={onRename}
                onDelete={onDelete}
              />
            ))}
          </ul>
        </TooltipProvider>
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

interface TripProps extends Pick<SidebarContent, "onOpen" | "onPin" | "onRename" | "onDelete"> {
  conversation: Conversation;
  expanded: boolean;
  isOpen: boolean;
}

/** One conversation. Its menu opens with a right click, a long press, the menu key or the button with the dots. */
function Trip({ conversation, expanded, isOpen, onOpen, onPin, onRename, onDelete }: TripProps) {
  const { id, country, pinned = false } = conversation;
  const title = tripTitle(conversation);
  const dates = tripDates(conversation) ?? "No dates yet";
  const row = {
    "aria-current": isOpen ? ("page" as const) : undefined,
    "aria-disabled": !isOpen && !onOpen,
    onClick: () => !isOpen && onOpen?.(id),
    className: cn(
      "flex items-center gap-3 rounded-lg text-left",
      isOpen ? "bg-accent" : onOpen ? "hover:bg-muted" : "cursor-not-allowed",
      expanded ? cn("w-full p-3", onPin && "pr-11") : "relative size-11 justify-center",
    ),
  };
  const icon = <Flag country={country} fallback={<MessageSquareText aria-hidden className="size-5 shrink-0" />} />;
  const menu = onPin && onRename && onDelete && (
    <MenuContent>
      <MenuGroup>
        <MenuLabel>{title}</MenuLabel>
        <MenuItem onClick={() => onPin(id, !pinned)}>
          {pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
          {pinned ? "Unpin" : "Pin to the top"}
        </MenuItem>
        <MenuItem onClick={() => onRename(id)}>
          <PencilLine aria-hidden />
          Rename
        </MenuItem>
        <MenuItem className="text-destructive" onClick={() => onDelete(id)}>
          <Trash2 aria-hidden />
          Delete
        </MenuItem>
      </MenuGroup>
    </MenuContent>
  );

  const item = expanded ? (
    <>
      <button type="button" {...row}>
        {icon}
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5 font-medium">
            <span className="truncate">{title}</span>
            {pinned && <Mark icon={<Pin />}>Pinned</Mark>}
          </span>
          <span className="text-[0.8125rem] text-muted-foreground">{dates}</span>
          <Marks trip={conversation} />
        </span>
      </button>
      {menu && (
        <Menu>
          <MenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Options for ${title}`}
                className="absolute top-2 right-1.5 opacity-0 group-focus-within/trip:opacity-100 group-hover/trip:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
              />
            }
          >
            <Ellipsis />
          </MenuTrigger>
          {menu}
        </Menu>
      )}
    </>
  ) : (
    <Tooltip>
      <TooltipTrigger render={<button type="button" {...row} />} delay={200} closeOnClick={false}>
        {icon}
        {conversation.isBooked && (
          <span aria-hidden className="absolute right-0.5 bottom-0.5 grid size-4 place-items-center rounded-full bg-success text-card">
            <Check className="size-3" />
          </span>
        )}
        {pinned && <Pin aria-hidden className="absolute top-0.5 right-0.5 size-3 fill-current text-primary-strong" />}
        <span className="sr-only">
          {title}, {[dates, ...(pinned ? ["pinned"] : []), ...marksOf(conversation).map(({ text }) => text.toLowerCase())].join(", ")}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" className="grid gap-0.5">
        <strong className="font-medium">{title}</strong>
        <span className="text-muted-foreground">{dates}</span>
        <Marks trip={conversation} />
      </TooltipContent>
    </Tooltip>
  );

  if (!menu) return <li>{item}</li>;
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<li className="group/trip relative" />}>{item}</ContextMenuTrigger>
      {menu}
    </ContextMenu>
  );
}

/** What is chosen or booked. */
const marksOf = ({ hasFlight, hasStay, hasExperiences, isBooked }: TripMarks) => [
  ...(hasFlight ? [{ text: "Flight chosen", icon: <Plane /> }] : []),
  ...(hasStay ? [{ text: "Stay chosen", icon: <BedDouble /> }] : []),
  ...(hasExperiences ? [{ text: "Experiences added", icon: <Ticket /> }] : []),
  ...(isBooked ? [{ text: "Booked", icon: <Check /> }] : []),
];

const Marks = ({ trip }: { trip: TripMarks }) => {
  const marks = marksOf(trip).filter(({ text }) => text !== "Booked");
  if (marks.length === 0 && !trip.isBooked) return null;
  return (
    <span className="mt-0.5 flex items-center gap-2 text-primary-strong">
      {marks.map(({ text, icon }) => (
        <Mark key={text} icon={icon}>{text}</Mark>
      ))}
      {trip.isBooked && (
        <span className="flex items-center gap-1 rounded-md bg-success-soft px-1.5 text-xs font-medium text-success">
          <Check aria-hidden className="size-3" />
          Booked
        </span>
      )}
    </span>
  );
};

const Mark = ({ icon, children }: { icon: ReactNode; children: string }) => (
  <span title={children} className="shrink-0 [&_svg]:size-3.5">
    <span aria-hidden>{icon}</span>
    <span className="sr-only">{children}</span>
  </span>
);
