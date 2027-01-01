import { type ComponentProps, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { usePreference } from "../../lib/preferences";
import type { PlannerTab } from "../../lib/stage";
import { useMediaQuery } from "../../lib/use-media-query";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Sidebar, type SidebarContent } from "./sidebar";
import { TripHeader } from "./trip-header";

interface AppShellProps {
  trip: ComponentProps<typeof TripHeader>["trip"];
  /** What the user calls this conversation. */
  name?: string;
  sidebar: SidebarContent;
  /** Whether the user just moved here from another conversation. */
  moved: boolean;
  /** True while nothing is known about the trip. The planner then stays closed until the user opens it. */
  isEmpty?: boolean;
  /** Changes each time that the planner sends the user to the chat. A sheet would cover it. */
  toChat?: number;
  /** Messages about the page as a whole, above the chat. */
  notices: ReactNode;
  /** Changes between chat and voice. Left out until the trip is there. */
  modes?: ReactNode;
  /** What is left of the daily limits. */
  usage?: ReactNode;
  /** Gets a function that opens a tab of the trip planner. */
  chat: (openPlanner: (tab: PlannerTab) => void) => ReactNode;
  /** Null until the trip is there. */
  planner: ReactNode;
  /** Shows a tab in the planner. The shell makes sure that the planner can be seen. */
  onTab: (tab: PlannerTab) => void;
}

/**
 * Three columns: conversations, chat and trip. Below 1024 px the trip opens in
 * a sheet, and below 640 px the conversations do too.
 */
export function AppShell({ trip, name, sidebar, moved, isEmpty = false, toChat = 0, notices, modes, usage, chat, planner, onTab }: AppShellProps) {
  const hasSidebar = useMediaQuery("(min-width: 40rem)");
  const hasPlanner = useMediaQuery("(min-width: 64rem)");
  const [expanded, setExpanded] = usePreference("sidebar", window.innerWidth >= 1280);
  const [pinned, setPinned] = usePreference("planner", true);
  const [openedEmpty, setOpenedEmpty] = useState(false);
  const isPinned = isEmpty ? openedEmpty : pinned;
  const pin = (open: boolean) => {
    setOpenedEmpty(open);
    setPinned(open);
  };
  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  useEffect(() => setSheet(false), [toChat]);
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
  const shown = hasPlanner ? isPinned : sheet;

  /** The button in the chat that opened the planner. It can be gone by the time that the sheet closes. */
  const opener = useRef<Element>(null);
  function openPlanner(tab: PlannerTab) {
    opener.current = document.activeElement;
    onTab(tab);
    if (!hasPlanner) return setSheet(true);
    flushSync(() => pin(true));
    // What the user asked for is there now.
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
              // Each of these opens a dialog, which takes the place of the drawer.
              onSettings={() => {
                setDrawer(false);
                sidebar.onSettings();
              }}
              onRename={
                sidebar.onRename &&
                ((id) => {
                  setDrawer(false);
                  sidebar.onRename?.(id);
                })
              }
              onDelete={
                sidebar.onDelete &&
                ((id) => {
                  setDrawer(false);
                  sidebar.onDelete?.(id);
                })
              }
            />
          </SheetContent>
        </Sheet>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <TripHeader
          trip={trip}
          name={name}
          onMenu={hasSidebar ? undefined : () => setDrawer(true)}
          menuButtonRef={menuButton}
          modes={modes}
          usage={usage}
          focus={moved}
          onDates={() => openPlanner("overview")}
          planner={
            planner
              ? { open: shown, toggle: () => (hasPlanner ? pin(!isPinned) : setSheet(!sheet)), buttonRef: plannerToggle }
              : undefined
          }
        />
        {notices}
        {chat(openPlanner)}
      </main>

      {planner === null ? null : hasPlanner ? (
        // Hidden and not removed, so that its forms keep what was typed.
        <aside
          ref={holdDesktopPanel}
          tabIndex={-1}
          hidden={!isPinned}
          aria-label="Trip planner"
          className="w-[25rem] shrink-0 border-l bg-secondary -outline-offset-2 xl:w-[27rem]"
        >
          <div ref={holdPlanner} className="h-full" />
        </aside>
      ) : (
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent
            keepMounted
            finalFocus={() => {
              // The form in the chat can have the focus before the sheet has finished closing.
              if (document.activeElement?.closest("[data-trip-form]")) return false;
              return opener.current?.isConnected === false ? plannerToggle.current : true;
            }}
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
