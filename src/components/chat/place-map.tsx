import { useState } from "react";
import { cn } from "@/lib/utils";
import { fitMap } from "../../domain/geo";
import { placeLabel, type PlaceQuestion } from "../../domain/place-choice";

const FRAME = { width: 640, height: 272, margin: 40 };
const share = (pixels: number, of: number): string => `${(pixels / of) * 100}%`;

interface PlaceMapProps {
  question: PlaceQuestion;
  /** The name of the place whose card is marked. */
  active: string | null;
  demo: boolean;
  onPick: (name: string) => void;
}

/** Where the places are. It stands still, because it always shows all of them, and a moving map traps the finger on a phone. */
export function PlaceMap({ question, active, demo, onPick }: PlaceMapProps) {
  const [broken, setBroken] = useState<string[]>([]);
  const shown = question.options.flatMap((option, index) => (option.at ? [{ option, number: index + 1, at: option.at }] : []));
  if (shown.length === 0) return null;
  const { zoom, tiles, pins } = fitMap([...shown.map(({ at }) => at), ...(question.at ? [question.at] : [])], FRAME);
  const asked = question.at && pins.at(-1)!;
  return (
    <div role="group" aria-label="Map of the places" className="relative isolate aspect-640/272 w-full overflow-hidden rounded-xl border bg-accent shadow-soft">
      {!demo &&
        tiles.map(({ x, y, left, top }) => {
          const src = `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
          return broken.includes(src) ? null : (
            <img
              key={`${left} ${top}`}
              src={src}
              alt=""
              draggable={false}
              // OpenStreetMap asks to see which site uses its map. This sends the address of the site, and not of the page.
              referrerPolicy="strict-origin"
              onError={() => setBroken((before) => [...before, src])}
              className="absolute max-w-none select-none"
              // A little larger, so that no line shows between two of them.
              style={{ left: share(left, FRAME.width), top: share(top, FRAME.height), width: share(256.5, FRAME.width), height: share(256.5, FRAME.height) }}
            />
          );
        })}
      {asked && (
        <span
          className="absolute flex -translate-x-1.5 -translate-y-1/2 items-center gap-1 text-xs font-semibold"
          style={{ left: share(asked.left, FRAME.width), top: share(asked.top, FRAME.height) }}
        >
          <span aria-hidden className="size-3 shrink-0 rounded-full border-2 border-card bg-foreground" />
          <span className="rounded bg-card/90 px-1">{question.place}</span>
        </span>
      )}
      {shown.map(({ option, number }, index) => {
        const isActive = option.name === active;
        return (
          <button
            key={option.name}
            type="button"
            aria-label={`${number}. ${placeLabel(option)}`}
            aria-pressed={isActive}
            onClick={() => onPick(option.name)}
            className={cn(
              "absolute grid size-6 -translate-1/2 place-items-center rounded-full border-2 border-card text-xs font-semibold shadow-soft outline-none sm:size-8 sm:text-sm focus-visible:z-20 focus-visible:ring-3 focus-visible:ring-ring",
              isActive ? "z-10 scale-110 bg-foreground text-background" : "bg-primary text-primary-foreground hover:bg-primary-strong",
            )}
            style={{ left: share(pins[index]!.left, FRAME.width), top: share(pins[index]!.top, FRAME.height) }}
          >
            {number}
          </button>
        );
      })}
      <small className="absolute right-0 bottom-0 rounded-tl-md bg-card/90 px-1.5 py-0.5 text-[0.6875rem]">
        {demo ? (
          "The demo has no map picture"
        ) : (
          <>
            ©{" "}
            <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap contributors
            </a>
          </>
        )}
      </small>
    </div>
  );
}
