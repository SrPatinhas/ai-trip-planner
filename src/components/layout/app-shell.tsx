import { ArrowRight } from "lucide-react";
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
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
  /** The user pressed the button for the next step. */
  onNextStep: () => void;
}

/**
 * Three columns: conversations, chat and trip. Below 1024 px the trip opens in
 * a sheet, and below 640 px the conversations do too.
 */
export function AppShell({ trip, stage, sidebar, moved, notices, chat, planner, onNextStep }: AppShellProps) {
  const hasSidebar = useMediaQuery("(min-width: 40rem)");
  const hasPlanner = useMediaQuery("(min-width: 64rem)");
  const [expanded, setExpanded] = usePreference("sidebar", window.innerWidth >= 1280);
  const [pinned, setPinned] = usePreference("planner", true);
  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebarHadFocus = useRef(false);
  const holdSidebar = useCallback((node: HTMLElement | null) => {
    sidebarHadFocus.current = false;
    if (node) {
      // Check before the sidebar is removed and the browser drops focus.
      return () => {
        sidebarHadFocus.current = node.contains(document.activeElement);
      };
    }
  }, []);
  useLayoutEffect(() => {
    if (!hasSidebar && !drawer && !sheet && sidebarHadFocus.current && document.activeElement === document.body) {
      menuButton.current?.focus();
    }
    sidebarHadFocus.current = false;
  }, [hasSidebar, drawer, sheet]);
  const panel = useRef<HTMLElement>(null);
  const plannerToggle = useRef<HTMLButtonElement>(null);
  const desktopHadFocus = useRef(false);
  const holdDesktopPanel = useCallback((node: HTMLElement | null) => {
    // Capture focus before React removes the desktop panel from the document.
    desktopHadFocus.current = !node && (panel.current?.contains(document.activeElement) ?? false);
    panel.current = node;
  }, []);
  useLayoutEffect(() => {
    if (!hasPlanner && !sheet && desktopHadFocus.current && document.activeElement === document.body) {
      plannerToggle.current?.focus();
    }
    desktopHadFocus.current = false;
  }, [hasPlanner, sheet]);
  /**
   * The planner is rendered once, into this element, and the element moves
   * between the column and the sheet. Its forms would lose what was typed if
   * each had its own planner, for example when a tablet is turned.
   */
  const [plannerHost] = useState(() => {
    const host = document.createElement("div");
    host.className = "h-full min-h-0";
    return host;
  });
  const holdPlanner = useCallback((slot: HTMLDivElement | null) => void slot?.appendChild(plannerHost), [plannerHost]);
  const shown = hasPlanner ? pinned : sheet;

  function openPlanner() {
    onNextStep();
    if (!hasPlanner) return setSheet(true);
    flushSync(() => setPinned(true));
    // The button that called this is gone now.
    panel.current?.focus();
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      {hasSidebar ? (
        <aside ref={holdSidebar} className={`relative shrink-0 overflow-y-auto border-r bg-secondary ${expanded ? "w-72" : "w-16"}`}>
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
          menuButtonRef={menuButton}
          focus={moved}
          planner={
            planner
              ? { open: shown, toggle: () => (hasPlanner ? setPinned(!pinned) : setSheet(!sheet)), buttonRef: plannerToggle }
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
          ref={holdDesktopPanel}
          tabIndex={-1}
          hidden={!pinned}
          aria-label="Trip planner"
          className="w-[25rem] shrink-0 border-l bg-secondary -outline-offset-2 xl:w-[27rem]"
        >
          <div ref={holdPlanner} className="h-full" />
        </aside>
      ) : (
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent
            keepMounted
            side={hasSidebar ? "right" : "bottom"}
            className="gap-0 bg-secondary data-[side=bottom]:h-[88dvh] data-[side=bottom]:rounded-t-2xl data-[side=right]:w-[26rem] data-[side=right]:max-w-[90vw]"
          >
            <SheetTitle className="sr-only">Trip planner</SheetTitle>
            <div ref={holdPlanner} className="h-full min-h-0" />
          </SheetContent>
        </Sheet>
      )}
      {createPortal(planner, plannerHost)}
    </div>
  );
}
