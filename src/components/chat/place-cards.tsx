import { ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { placeLabel, type PlaceOption, type PlaceQuestion, type Sight } from "../../domain/place-choice";
import { ActionButton } from "../action-button";
import { Picture } from "../picture";
import { Hint, SourceNote } from "../section";
import { Button } from "../ui/button";
import { PlaceMap } from "./place-map";

export type OnPlace = (field: "origin" | "destination", name: string) => Promise<string | null>;

interface PlaceCardsProps {
  question: PlaceQuestion;
  busy: boolean;
  demo: boolean;
  onPlace: OnPlace;
  /** Gets the focus when a pressed button goes away. */
  next: RefObject<HTMLElement | null>;
}

/** Where the trip can go when the name was not clear: a map, and a card for each place. The numbers can be said or typed. */
export function PlaceCards({ question, busy, demo, onPlace, next }: PlaceCardsProps) {
  const [active, setActive] = useState<string | null>(null);
  const cards = useRef(new Map<string, HTMLLIElement>());

  function show(name: string) {
    setActive(name);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    cards.current.get(name)?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest", inline: "center" });
  }

  return (
    <section aria-label="Places to choose from">
      <div className="mx-auto w-full max-w-3xl px-4 pt-1 pb-3 sm:px-6">
        <PlaceMap question={question} active={active} demo={demo} onPick={show} />
        {/* One for all cards, so that a screen reader doesn't hear the same for each of them. */}
        <p role="status" className="sr-only">
          {question.loading ? "Looking for what to see…" : "The cards are ready."}
        </p>
      </div>
      <ol className="mx-auto flex w-full max-w-3xl snap-x scroll-px-4 items-stretch gap-3 overflow-x-auto [scrollbar-width:thin] px-4 pt-1 pb-4 sm:scroll-px-6 sm:px-6">
        {question.options.map((option, index) => (
          <li
            key={option.name}
            ref={(node) => {
              if (node) cards.current.set(option.name, node);
              return () => void cards.current.delete(option.name);
            }}
            aria-label={placeLabel(option)}
            className={cn("flex w-[min(18rem,80vw)] shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-card shadow-soft", option.name === active && "border-primary-strong ring-2 ring-primary-strong")}
          >
            <Sights option={option} loading={question.loading} />
            <div className="flex flex-1 flex-col items-start gap-2 p-4 pt-3 text-sm">
              <div className="flex items-center gap-2">
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold">
                  {index + 1}
                </span>
                <strong className="text-base">{placeLabel(option)}</strong>
              </div>
              <Hint>
                {option.airport}
                {option.airport.includes(option.code) ? "" : ` (${option.code})`}
                {option.km !== null && `, ${option.km} km from ${question.place}`}
              </Hint>
              {option.about && (
                <p>
                  {option.about}{" "}
                  {option.guide && (
                    <a className="text-[0.8125rem] whitespace-nowrap text-muted-foreground underline" href={option.guide} target="_blank" rel="noreferrer" aria-label={`Wikivoyage about ${placeLabel(option)}, CC BY-SA 4.0`}>
                      Wikivoyage, CC BY-SA
                    </a>
                  )}
                </p>
              )}
              {demo && <SourceNote>Demo text</SourceNote>}
              <div className="mt-auto grid justify-items-start gap-1 pt-1">
                <ActionButton blocked={busy} next={next} label={`Choose ${placeLabel(option)}`} onAction={() => onPlace(question.field, option.name)}>
                  Choose
                </ActionButton>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const BOX = "grid h-36 w-full place-items-center bg-muted";

/** What there is to see, one at a time. Buttons turn the pages, because swiping already moves the cards. */
function Sights({ option: { sights, ...option }, loading }: { option: PlaceOption; loading: boolean }) {
  const [page, setPage] = useState(0);
  const index = Math.min(page, sights.length - 1);
  const sight = sights[index];
  if (!sight) return <div className={BOX}>{loading ? <Hint>Looking for what to see…</Hint> : <MapPin aria-hidden className="size-8 text-muted-foreground" />}</div>;
  const turn = (by: number) => setPage((index + by + sights.length) % sights.length);
  const label = placeLabel(option);
  return (
    <div role="group" aria-roledescription="carousel" aria-label={`What to see in ${label}`}>
      <div className="relative">
        <Picture src={sight.photo?.url} alt={sight.name} className="h-36 w-full bg-muted object-cover" fallback={<div className={BOX}><MapPin aria-hidden className="size-8 text-muted-foreground" /></div>} />
        {sights.length > 1 && (
          <>
            <Turn label={`Previous sight in ${label}`} className="left-2" onClick={() => turn(-1)}>
              <ChevronLeft aria-hidden />
            </Turn>
            <Turn label={`Next sight in ${label}`} className="right-2" onClick={() => turn(1)}>
              <ChevronRight aria-hidden />
            </Turn>
          </>
        )}
      </div>
      <div className="grid min-h-21 content-start gap-0.5 border-b px-4 py-2 text-sm" aria-live="polite">
        <span className="flex items-baseline justify-between gap-2">
          <strong className="line-clamp-1">{sight.name}</strong>
          {sights.length > 1 && (
            <Hint className="shrink-0 tabular-nums">
              {index + 1} of {sights.length}
            </Hint>
          )}
        </span>
        {sight.text && <Hint className="line-clamp-1">{sight.text}</Hint>}
        {sight.photo && <Credit photo={sight.photo} />}
      </div>
    </div>
  );
}

const Credit = ({ photo: { author, license, page } }: { photo: NonNullable<Sight["photo"]> }) => (
  <Hint className="line-clamp-1 text-xs">
    Photo:{" "}
    <a className="underline" href={page} target="_blank" rel="noreferrer">
      {author}, {license}
    </a>
  </Hint>
);

const Turn = ({ label, className, children, onClick }: { label: string; className: string; children: ReactNode; onClick: () => void }) => (
  <Button variant="outline" size="icon" aria-label={label} onClick={onClick} className={cn("absolute top-1/2 -translate-y-1/2 rounded-full bg-card/90 shadow-soft active:not-aria-[haspopup]:-translate-y-1/2", className)}>
    {children}
  </Button>
);
