import { CalendarDays, Moon, Users } from "lucide-react";
import { useState } from "react";
import { placeOf, tripNights, type TripState } from "../agent/state";
import { endsWithCountry } from "../domain/cities";
import { countryName, formatDateRange, plural } from "../domain/format";
import { nights } from "../domain/trip";
import { Flag } from "./flag";

/** Where the trip goes, when and with how many. */
export function TripOverview({ trip }: { trip: TripState }) {
  const [broken, setBroken] = useState<string>();
  const { details, option, alternatives, stops } = trip;
  const { destination, departOn, returnOn, travellers } = details;
  if (!destination) return null;
  const { country, photo } = placeOf(trip) ?? { country: null, photo: null };
  const dates = departOn && returnOn ? { checkIn: departOn, checkOut: returnOn } : null;
  return (
    <section aria-label="Your trip" className="overflow-hidden rounded-xl border bg-card shadow-soft">
      {photo && photo.url !== broken && (
        <figure className="relative">
          <img
            src={photo.url}
            alt={`${destination}, a photo of the city`}
            referrerPolicy="no-referrer"
            className="h-36 w-full bg-muted object-cover"
            onError={() => setBroken(photo.url)}
          />
          <figcaption className="px-4 pt-1.5 text-xs wrap-anywhere text-muted-foreground">
            Photo:{" "}
            <a className="underline" href={photo.page} target="_blank" rel="noreferrer">
              {photo.author}, {photo.license}, Wikimedia Commons
            </a>
          </figcaption>
        </figure>
      )}
      <div className="grid gap-2 p-4">
        <h2 className="flex items-center gap-2.5 text-lg font-semibold">
          <Flag country={country} />
          <span className="min-w-0 wrap-anywhere">
            {destination}
            {country && !endsWithCountry(destination, country) && <span className="font-normal text-muted-foreground">, {countryName(country)}</span>}
          </span>
        </h2>
        {stops.length > 0 && <p>Then {stops.map((stop) => stop.destination).join(", then ")}</p>}
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm [&_svg]:size-4 [&_svg]:text-primary-strong [&>li]:flex [&>li]:items-center [&>li]:gap-1.5">
          <li>
            <CalendarDays aria-hidden />
            {dates ? formatDateRange(dates.checkIn, dates.checkOut) : "No dates yet"}
            {dates && alternatives.length > 0 && ` (option ${option.letter})`}
          </li>
          {dates && (
            <li>
              <Moon aria-hidden />
              {plural(tripNights(trip) ?? nights(dates), "night")}
            </li>
          )}
          {travellers && (
            <li>
              <Users aria-hidden />
              {plural(travellers, "traveller")}
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}
