import { type ReactNode, useState } from "react";
import { fitMap, type Frame, type MapView, type Point } from "../domain/geo";

export const share = (pixels: number, of: number): string => `${(pixels / of) * 100}%`;

interface MapFrameProps {
  points: Point[];
  /** Its size in the units of the map. On the page it is as wide as there is room. */
  frame: Frame;
  label: string;
  /** The demo asks no other service, so it has no picture. */
  demo: boolean;
  /** What is on the map, by where each point is in the frame. */
  children: (pins: MapView["pins"]) => ReactNode;
}

/** A map that shows all of these points. It stands still, because a moving map traps the finger on a phone. */
export function MapFrame({ points, frame, label, demo, children }: MapFrameProps) {
  const [broken, setBroken] = useState<string[]>([]);
  const { width, height } = frame;
  const { zoom, tiles, pins } = fitMap(points, frame);
  return (
    <div
      role="group"
      aria-label={label}
      className="relative isolate w-full overflow-hidden rounded-xl border bg-accent shadow-soft"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {!demo &&
        tiles.map(({ x, y, left, top }) => {
          const src = `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
          return broken.includes(src) ? null : (
            <img
              key={`${left} ${top}`}
              src={src}
              alt=""
              // A map in a tab that is not open loads nothing.
              loading="lazy"
              draggable={false}
              // OpenStreetMap asks to see which site uses its map. This sends the address of the site, and not of the page.
              referrerPolicy="strict-origin"
              onError={() => setBroken((before) => [...before, src])}
              className="absolute max-w-none select-none"
              // A little larger, so that no line shows between two of them.
              style={{ left: share(left, width), top: share(top, height), width: share(256.5, width), height: share(256.5, height) }}
            />
          );
        })}
      {children(pins)}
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
