import { MapPin, Plane } from "lucide-react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";
import { openPlace, type TripState } from "../agent/state";
import { formatDuration, plural } from "../domain/format";
import { kmBetween, type Frame, shortestWay } from "../domain/geo";
import { type FlightRoute, flightRoute, type MapPlace, stayPlaces } from "../lib/trip-map";
import { MapFrame, share } from "./map-frame";
import { Hint, Section } from "./section";

const ROUTE: Frame = { width: 400, height: 300, margin: 48, isRoute: true };
const CITY: Frame = { width: 400, height: 300, margin: 48, maxZoom: 11 };
/** Closer to the side than this, a name starts or ends at its point. */
const EDGE = 90;

const about = (km: number): string => `about ${new Intl.NumberFormat("en-GB").format(km < 100 ? Math.round(km) : Math.round(km / 10) * 10)} km`;
const largerMap = ({ at }: MapPlace): string => `https://www.openstreetmap.org/?mlat=${at.lat.toFixed(4)}&mlon=${at.lng.toFixed(4)}#map=12/${at.lat.toFixed(4)}/${at.lng.toFixed(4)}`;

/** The way to the destination and the places to stay, on two maps. */
export function TripMap({ trip }: { trip: TripState }) {
  const route = flightRoute(trip);
  const places = stayPlaces(trip);
  if (openPlace(trip)) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">First choose a place in the chat. Then the map appears here.</p>;
  }
  return (
    <>
      {route && <RouteMap route={route} demo={trip.demo} />}
      {places.length > 0 && <StayMap places={places} demo={trip.demo} />}
    </>
  );
}

function RouteMap({ route, demo }: { route: FlightRoute; demo: boolean }) {
  const { from, to, via, km, flight } = route;
  const stops = [from, ...via, to];
  const legs = stops.slice(1).map((stop, index) => ({ km: kmBetween(stops[index]!.at, stop.at), points: shortestWay(stops[index]!.at, stop.at) }));
  /** Where each leg starts in the list of all points. */
  const starts = legs.map((_, index) => legs.slice(0, index).reduce((sum, { points }) => sum + points.length, 0));
  // The plane is in the middle of the longest leg, away from the names.
  const longest = legs.reduce((best, leg, index) => (leg.km > legs[best]!.km ? index : best), 0);
  const name = ({ name, code }: MapPlace) => (code ? `${name} (${code})` : name);
  return (
    <Section title="Your flight">
      <MapFrame points={legs.flatMap(({ points }) => points)} frame={ROUTE} label={`Map of the flight from ${from.name} to ${to.name}`} demo={demo}>
        {(pins) => {
          const lines = legs.map(({ points }, index) => pins.slice(starts[index]!, starts[index]! + points.length));
          const [start, end] = [pins[0]!, pins.at(-1)!];
          const way = lines[longest]!;
          const middle = Math.floor((way.length - 1) / 2);
          const [plane, next] = [way[middle]!, way[middle + 1]!];
          const heading = (Math.atan2(next.top - plane.top, next.left - plane.left) * 180) / Math.PI;
          return (
            <>
              <svg aria-hidden viewBox={`0 0 ${ROUTE.width} ${ROUTE.height}`} className="absolute inset-0 size-full fill-none" strokeLinecap="round">
                {lines.map((line, index) => {
                  const points = line.map(({ left, top }) => `${left.toFixed(1)},${top.toFixed(1)}`).join(" ");
                  return (
                    <Fragment key={index}>
                      <polyline points={points} className="stroke-card" strokeWidth={5} />
                      <polyline points={points} className="stroke-primary-strong" strokeWidth={2.5} strokeDasharray={flight ? undefined : "6 6"} />
                    </Fragment>
                  );
                })}
              </svg>
              {via.map(({ code }, index) => {
                const pin = pins[starts[index + 1]!]!;
                return (
                  <Label key={code} pin={pin} above={pin.top > ROUTE.height / 2} small>
                    {code}
                  </Label>
                );
              })}
              <Label pin={start} above={start.top <= end.top}>
                {from.name}
              </Label>
              <Label pin={end} above={end.top < start.top}>
                {to.name}
              </Label>
              <span
                aria-hidden
                className="absolute grid size-8 -translate-1/2 place-items-center rounded-full border-2 border-card bg-primary-strong text-primary-foreground shadow-soft"
                style={{ left: share(plane.left, ROUTE.width), top: share(plane.top, ROUTE.height) }}
              >
                {/* The icon itself points to the top right. */}
                <Plane className="size-4" style={{ rotate: `${heading + 45}deg` }} />
              </span>
            </>
          );
        }}
      </MapFrame>
      <p>
        <strong className="font-semibold">
          {name(from)} to {name(to)}
        </strong>
        , {about(km)} in {via.length > 0 ? "straight lines" : "a straight line"}
      </p>
      {flight ? (
        <p>
          {flight.airline}
          {flight.outbound.durationMinutes !== null && `, ${formatDuration(flight.outbound.durationMinutes)}`}
          {", "}
          {flight.outbound.stops === 0 ? "direct" : plural(flight.outbound.stops, "stop")}
          {via.length > 0 && ` in ${via.map(({ code }) => code).join(" and ")}`}
        </p>
      ) : (
        <Hint>A preview. The airports and stops depend on the flight you choose.</Hint>
      )}
    </Section>
  );
}

/** A dot with a name. The name stays inside the map. */
function Label({ pin, above, small, children }: { pin: { left: number; top: number }; above: boolean; small?: boolean; children: string }) {
  const side = pin.left < EDGE ? "start" : pin.left > ROUTE.width - EDGE ? "end" : "middle";
  return (
    <span className="absolute" style={{ left: share(pin.left, ROUTE.width), top: share(pin.top, ROUTE.height) }}>
      <span aria-hidden className={cn("absolute -translate-1/2 rounded-full border-2 border-card", small ? "size-2.5 bg-primary" : "size-4 bg-foreground")} />
      <span
        className={cn(
          "absolute max-w-40 truncate rounded bg-card/90 px-1.5",
          small ? "text-xs" : "text-sm font-semibold",
          above ? "bottom-2.5" : "top-2.5",
          { start: "-left-2", middle: "-translate-x-1/2", end: "-right-2" }[side],
        )}
      >
        {children}
      </span>
    </span>
  );
}

function StayMap({ places, demo }: { places: MapPlace[]; demo: boolean }) {
  const [first] = places;
  const isOne = places.length === 1;
  return (
    <Section title={isOne ? first!.name : "Where you stay"}>
      <MapFrame points={places.map(({ at }) => at)} frame={CITY} label={`Map of ${places.map(({ name }) => name).join(", ")}`} demo={demo}>
        {(pins) =>
          places.map(({ name }, index) => (
            <span
              key={`${index} ${name}`}
              aria-hidden
              className="absolute grid size-8 -translate-1/2 place-items-center rounded-full border-2 border-card bg-primary-strong text-sm font-semibold text-primary-foreground shadow-soft"
              style={{ left: share(pins[index]!.left, CITY.width), top: share(pins[index]!.top, CITY.height) }}
            >
              {isOne ? <MapPin className="size-4" /> : index + 1}
            </span>
          ))
        }
      </MapFrame>
      <ol className="grid gap-1">
        {places.map((place, index) => (
          <li key={`${index} ${place.name}`}>
            {!isOne && `${index + 1}. ${place.name}${index > 0 ? `, ${about(kmBetween(places[index - 1]!.at, place.at))} from ${places[index - 1]!.name}` : ""}: `}
            <a className="inline-flex min-h-6 items-center text-primary-strong underline" href={largerMap(place)} target="_blank" rel="noreferrer">
              {isOne ? "Open a larger map" : "larger map"}
              <span className="sr-only"> of {place.name} in a new tab</span>
            </a>
          </li>
        ))}
      </ol>
    </Section>
  );
}
