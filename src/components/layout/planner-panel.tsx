import { BriefcaseBusiness } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PlannerTab, Stage } from "../../lib/stage";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";

interface PlannerPanelProps {
  stage: Stage;
  /** The tab that the user asked for from outside the planner. Each request is a new object, so that the same tab opens again. */
  asked?: { tab: PlannerTab };
  /** Whether the trip has a destination. Without one, there is nothing to do there yet. */
  hasDestination?: boolean;
  /** What each tab shows. */
  overview: ReactNode;
  map: ReactNode;
  flights: ReactNode;
  stays: ReactNode;
  experiences: ReactNode;
}

const TABS: { value: PlannerTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "map", label: "Map" },
  { value: "flights", label: "Flights" },
  { value: "stays", label: "Stays" },
  { value: "experiences", label: "Experiences" },
];

/** The trip next to the chat. It opens the tab that the trip needs next, and the user can open any other. */
export function PlannerPanel({ stage, asked, hasDestination = true, ...content }: PlannerPanelProps) {
  const [tab, setTab] = useState(stage.tab);
  const panel = useRef<HTMLDivElement>(null);
  /** Whether the focus was in a tab that this component is about to hide. */
  const hadFocus = useRef(false);

  function open(next: PlannerTab) {
    // Only when the tab really changes, or a later click on a tab would move the focus.
    hadFocus.current = next !== tab && (panel.current?.contains(document.activeElement) ?? false);
    setTab(next);
  }
  // The action counts too: a flight to approve and then a stay to approve are two steps in one tab.
  useEffect(() => open(stage.tab), [stage.tab, stage.action]);
  useEffect(() => {
    if (asked) open(asked.tab);
  }, [asked]);

  // Hiding a tab would drop the keyboard focus, for example after "Choose this option".
  useEffect(() => {
    if (hadFocus.current) panel.current?.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.focus();
    hadFocus.current = false;
  }, [tab]);

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as PlannerTab)} className="h-full min-h-0 gap-0">
      <div className="grid gap-3 border-b px-5 pt-4">
        <h2 className="flex h-9 items-center gap-2 text-lg font-semibold">
          <BriefcaseBusiness aria-hidden className="size-5 text-primary-strong" />
          Trip planner
        </h2>
        <TabsList variant="line" className="w-full pb-1 group-data-horizontal/tabs:h-10">
          {TABS.map(({ value, label }) => (
            <TabsTrigger key={value} value={value} disabled={value === "experiences" && !hasDestination}>
              {label}
              {value === "experiences" && !hasDestination && <span className="sr-only">, once there is a destination</span>}
              {stage.action && stage.tab === value && (
                <>
                  <span aria-hidden className="size-2 rounded-full bg-primary" />
                  <span className="sr-only">: {stage.action}</span>
                </>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <div ref={panel} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {TABS.map(({ value }) => (
          // Kept in the page, so that a form keeps what was typed when another tab opens.
          <TabsContent key={value} value={value} keepMounted data-tab={value} className="grid gap-4 data-hidden:hidden">
            {content[value]}
          </TabsContent>
        ))}
      </div>
    </Tabs>
  );
}
