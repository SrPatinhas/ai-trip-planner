import { ChevronDown } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { type DailyUsage, FREE_NEURONS, neurons, nextReset } from "../domain/ai-use";
import { LIMIT_NAMES, type Limited } from "../domain/limits";
import { Hint } from "./section";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { useCall } from "./voice/call-provider";

/** From this share on, the line says that little is left. */
const LOW = 0.8;
/** The line next to the dates is short, so the messages left only show there when they matter. */
const FEW_MESSAGES = 10;
/** How often the numbers are read during a call, which uses the AI all the time. */
const CALL_REFRESH_MS = 20_000;

const SHOWN = ["messages", "translations", "calls", "flights", "stays", "comparisons", "discoveries", "experiences", "transport", "places", "prices", "manualPrices", "bookings"] as const satisfies Limited[];

const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const time = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" });
const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

interface UsageMeterProps {
  usage: DailyUsage | null;
  /** True while the planner works. What an answer cost is known once it is there. */
  busy: boolean;
  onRefresh: () => void;
}

/** What the free AI and the searches of the day have left, in a few words that open to everything. */
export function UsageMeter({ usage, busy, onRefresh }: UsageMeterProps) {
  const { inCall } = useCall();
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy) refresh.current();
    wasBusy.current = busy;
  }, [busy]);

  useEffect(() => {
    if (!inCall) return;
    const timer = setInterval(() => refresh.current(), CALL_REFRESH_MS);
    return () => {
      clearInterval(timer);
      refresh.current();
    };
  }, [inCall]);

  // TripApp fetches the first report after identifying the browser.
  const hasRetainedUsage = useRef(usage !== null);
  useEffect(() => {
    if (hasRetainedUsage.current) refresh.current();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const now = new Date();
      timer = setTimeout(() => {
        refresh.current();
        schedule();
      }, nextReset(now).getTime() - now.getTime());
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Someone else can have used something in the meantime, or a new day started.
    const look = () => document.visibilityState === "visible" && refresh.current();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);

  if (!usage) return null;
  const { ai, left } = usage;
  const resetsAt = time.format(nextReset(new Date()));
  const { chat, calls } = ai ? neurons(ai) : { chat: 0, calls: 0 };
  const used = chat + calls;
  const share = ai?.usedUp ? 1 : Math.min(1, used / FREE_NEURONS);
  const isLow = share >= LOW;
  const messages = left.messages === 1 ? "1 message left" : `${left.messages} messages left`;

  return (
    <Popover onOpenChange={(open) => open && onRefresh()}>
      <PopoverTrigger className="flex h-7 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-[0.8125rem] text-muted-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
        {ai && (
          <span aria-hidden className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-border sm:w-16">
            <span className={cn("block h-full rounded-full", isLow ? "bg-warning" : "bg-primary")} style={{ width: `${share * 100}%` }} />
          </span>
        )}
        <span>
          <span className="sr-only">Daily limits: </span>
          {ai && (
            <span className={cn(isLow && "font-semibold text-warning")}>
              {ai.usedUp
                ? `Free AI used up until ${resetsAt}`
                : `${isLow ? "Running low: " : ""}${number.format(used)} of ${number.format(FREE_NEURONS)} Neurons`}
            </span>
          )}
          {ai ? left.messages <= FEW_MESSAGES && ` · ${messages}` : `${messages} today`}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      </PopoverTrigger>
      <PopoverContent aria-label="Daily limits" className="grid gap-3 text-[0.8125rem]">
        {ai && !ai.usedUp && (
          <p>
            About {number.format(used)} of today's {number.format(FREE_NEURONS)} free Neurons are used.
          </p>
        )}
        {ai && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Chat</dt>
            <dd>
              {number.format(ai.read)} tokens read, {number.format(ai.written)} written: about {number.format(chat)} Neurons
            </dd>
            <dt className="text-muted-foreground">Calls</dt>
            <dd>
              {number.format(ai.listened / 60)} min heard, {number.format(ai.spoken)} characters spoken: about {number.format(calls)} Neurons
            </dd>
          </dl>
        )}
        <section aria-label="Left for you today" className="grid gap-1">
          <h3 className="font-semibold">Left for you today</h3>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
            {SHOWN.filter((what) => ai || (what !== "calls" && what !== "translations")).map((what) => (
              <div key={what} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{capital(LIMIT_NAMES[what])}</dt>
                <dd className={cn("font-semibold tabular-nums", left[what] === 0 && "text-warning")}>{left[what]}</dd>
              </div>
            ))}
          </dl>
        </section>
        <Hint>
          {ai &&
            "Neurons are Cloudflare's unit for AI work. The number is an estimate for everyone on this site, so the real one can be higher. "}
          Everything starts again at {resetsAt}.
        </Hint>
      </PopoverContent>
    </Popover>
  );
}
