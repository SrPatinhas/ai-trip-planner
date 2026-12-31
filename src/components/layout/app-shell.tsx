import { ArrowRight } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { TripState } from "../../agent/state";
import { usePreference } from "../../lib/preferences";
import type { Stage } from "../../lib/stage";
import { useMediaQuery } from "../../lib/use-media-query";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Sidebar, type SidebarContent } from "./sidebar";
import { TripHeader } from "./trip-header";

interface AppShellProps {
  trip: Pick<TripState, "details" | "demo">;
  stage: Stage;
  sidebar: SidebarContent;
  /** Whether the user just moved here from another conversation. */
  moved: boolean;
  /** Messages about the page as a whole, above the chat. */
  notices: ReactNode;
  chat: ReactNode;
  /** Null until the trip is there. */
  planner: ReactNode;
}

/**
 * Three columns: conversations, chat and trip. Below 1024 px the trip opens in
 * a sheet, and below 640 px the conversations do too.
 */
export function AppShell({ trip, stage, sidebar, moved, notices, chat, planner }: AppShellProps) {
  const hasSidebar = useMediaQuery("(min-width: 40rem)");
  const hasPlanner = useMediaQuery("(min-width: 64rem)");
  const [expanded, setExpanded] = usePreference("sidebar", window.innerWidth >= 1280);
  const [pinned, setPinned] = usePreference("planner", true);
  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const shown = hasPlanner ? pinned : sheet;

  function openPlanner() {
    if (!hasPlanner) return setSheet(true);
    flushSync(() => setPinned(true));
    // The button that called this is gone now.
    panel.current?.focus();
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      {hasSidebar ? (
        <aside className={`relative shrink-0 overflow-y-auto border-r bg-secondary ${expanded ? "w-72" : "w-16"}`}>
          <Sidebar expanded={expanded} onToggle={() => setExpanded(!expanded)} {...sidebar} />
        </aside>
      ) : (
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent side="left">
            <SheetTitle className="sr-only">Conversations</SheetTitle>
            <Sidebar
              expanded
              {...sidebar}
              onSettings={() => {
                setDrawer(false);
                sidebar.onSettings();
              }}
            />
          </SheetContent>
        </Sheet>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <TripHeader
          trip={trip}
          onMenu={hasSidebar ? undefined : () => setDrawer(true)}
          focus={moved}
          planner={
            planner
              ? { open: shown, toggle: () => (hasPlanner ? setPinned(!pinned) : setSheet(!sheet)) }
              : undefined
          }
        />
        {notices}
        {chat}
        {/* It stays while the sheet covers it, because the focus comes back to it. */}
        {!(hasPlanner && pinned) && stage.action && (
          <div className="flex justify-center px-4 pb-4">
            <Button size="lg" onClick={openPlanner}>
              {stage.action}
              <ArrowRight />
            </Button>
          </div>
        )}
      </main>

      {planner === null ? null : hasPlanner ? (
        // Hidden and not removed, so that its forms keep what was typed.
        <aside
          ref={panel}
          tabIndex={-1}
          hidden={!pinned}
          aria-label="Trip planner"
          className="w-[25rem] shrink-0 border-l bg-secondary outline-none xl:w-[27rem]"
        >
          {planner}
        </aside>
      ) : (
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent
            keepMounted
            side={hasSidebar ? "right" : "bottom"}
            className="gap-0 bg-secondary data-[side=bottom]:h-[88dvh] data-[side=bottom]:rounded-t-2xl data-[side=right]:w-[26rem] data-[side=right]:max-w-[90vw]"
          >
            <SheetTitle className="sr-only">Trip planner</SheetTitle>
            {planner}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
